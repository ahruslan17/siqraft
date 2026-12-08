import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';

import {
  MEDIA_CATEGORIES,
  createIdGenerator,
  entryName,
  readContentXml,
  readSiq,
  unescapeDataString,
  writePackage,
  type MediaCategory,
  type MediaEntry,
  type Package,
  type RawEntry,
} from '@siqraft/core';

import { CliError } from './errors.js';
import { atomicWrite } from './fs.js';

function isMediaCategory(value: string): value is MediaCategory {
  return (MEDIA_CATEGORIES as readonly string[]).includes(value);
}

function isUnsafeName(name: string): boolean {
  if (
    name === '' ||
    name.startsWith('/') ||
    name.endsWith('/') ||
    name.includes('\\') ||
    /^[A-Za-z]:/u.test(name)
  ) {
    return true;
  }

  return name.split('/').some((segment) => segment === '' || segment === '.' || segment === '..');
}

function requireSafeName(name: string): void {
  if (isUnsafeName(name)) {
    throw new CliError('entry.unsafeName', `Unsafe archive entry name: ${name}`, 3);
  }
}

function toPosix(path: string): string {
  return path.replaceAll('\\', '/');
}

function writeEntry(root: string, name: string, data: Uint8Array): void {
  requireSafeName(name);
  const target = resolve(root, name);
  const inside = relative(resolve(root), target);
  if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
    throw new CliError(
      'entry.unsafeName',
      `Archive entry escapes the target directory: ${name}`,
      3,
    );
  }

  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
}

function decompress(entry: RawEntry): Uint8Array {
  return entry.method === 0 ? entry.compressed : new Uint8Array(inflateRawSync(entry.compressed));
}

export interface UnpackResult {
  readonly entries: number;
}

/** Writes every archive entry unchanged, including unknown ones (INV-S2). */
export function unpackPackage(file: string, directory: string): UnpackResult {
  const raw = readSiq(readFileSync(file));
  const entries: { name: string; data: Uint8Array }[] = [
    { name: 'content.xml', data: raw.contentXml },
  ];

  if (raw.authorsXml !== undefined) {
    entries.push({ name: 'Texts/authors.xml', data: raw.authorsXml });
  }
  if (raw.sourcesXml !== undefined) {
    entries.push({ name: 'Texts/sources.xml', data: raw.sourcesXml });
  }
  if (raw.quality) {
    entries.push({ name: 'quality.marker', data: new Uint8Array(0) });
  }
  for (const category of MEDIA_CATEGORIES) {
    for (const media of raw.media.get(category)?.values() ?? []) {
      entries.push({ name: media.entry.name, data: media.data() });
    }
  }
  for (const unknown of raw.unknown) {
    entries.push({ name: unknown.name, data: decompress(unknown) });
  }

  const names = new Set<string>();
  for (const entry of entries) {
    requireSafeName(entry.name);
    if (names.has(entry.name)) {
      throw new CliError('entry.duplicateName', `Duplicate archive entry: ${entry.name}`, 3);
    }
    names.add(entry.name);
  }

  for (const entry of entries) {
    writeEntry(directory, entry.name, entry.data);
  }
  return { entries: entries.length };
}

interface FolderFile {
  readonly name: string;
  readonly data: Uint8Array;
}

function collectFiles(root: string, current = root): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(root, full));
    } else if (entry.isFile()) {
      files.push(toPosix(relative(root, full)));
    } else {
      throw new CliError('pack.unsupportedEntry', `Unsupported directory entry: ${full}`, 3);
    }
  }
  return files;
}

function readFolder(directory: string): Map<string, FolderFile> {
  const files = new Map<string, FolderFile>();
  for (const name of collectFiles(directory).sort()) {
    requireSafeName(name);
    files.set(name, { name, data: readFileSync(join(directory, ...name.split('/'))) });
  }
  return files;
}

function knownServiceFile(name: string): boolean {
  return (
    name === 'content.xml' ||
    name === 'Texts/authors.xml' ||
    name === 'Texts/sources.xml' ||
    name === 'quality.marker'
  );
}

/** Packs an unpacked directory through the same model path as `readSiq`. */
export function packPackage(directory: string, file: string): UnpackResult {
  const files = readFolder(directory);
  const contentXml = files.get('content.xml');
  if (contentXml === undefined) {
    throw new CliError('pack.noContent', `content.xml is missing in ${directory}`, 3);
  }

  const xmlInput: {
    contentXml: Uint8Array;
    authorsXml?: Uint8Array;
    sourcesXml?: Uint8Array;
  } = { contentXml: contentXml.data };
  const authorsXml = files.get('Texts/authors.xml');
  if (authorsXml !== undefined) {
    xmlInput.authorsXml = authorsXml.data;
  }
  const sourcesXml = files.get('Texts/sources.xml');
  if (sourcesXml !== undefined) {
    xmlInput.sourcesXml = sourcesXml.data;
  }

  const xml = readContentXml(xmlInput, { newId: createIdGenerator() });
  const mediaMaps: Record<MediaCategory, Map<string, MediaEntry>> = {
    Images: new Map(),
    Audio: new Map(),
    Video: new Map(),
    Html: new Map(),
  };
  const unknownEntries: RawEntry[] = [];

  for (const entry of files.values()) {
    const segments = entry.name.split('/');
    const category = segments[0] ?? '';
    if (segments.length === 2 && isMediaCategory(category)) {
      const data = entry.data;
      const name = unescapeDataString(segments[1] ?? '');
      requireSafeName(entryName(category, name));
      mediaMaps[category].set(name, {
        name,
        size: data.length,
        data: () => data,
      });
      continue;
    }
    if (knownServiceFile(entry.name)) {
      continue;
    }
    unknownEntries.push({
      name: entry.name,
      method: 0,
      compressed: entry.data,
      crc32: crc32(entry.data),
      size: entry.data.length,
    });
  }

  const media: Record<MediaCategory, MediaEntry[]> = {
    Images: [...mediaMaps.Images.values()],
    Audio: [...mediaMaps.Audio.values()],
    Video: [...mediaMaps.Video.values()],
    Html: [...mediaMaps.Html.values()],
  };

  const pkg: Package = {
    ...xml.package,
    quality: files.has('quality.marker'),
    media,
    unknownEntries,
  };
  atomicWrite(file, writePackage(pkg));
  return { entries: files.size };
}
