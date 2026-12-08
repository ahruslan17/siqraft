import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';

import {
  MEDIA_CATEGORIES,
  PackageSchema,
  entryName,
  readPackage,
  unescapeDataString,
  writePackage,
  type MediaCategory,
  type MediaEntry,
  type Package,
  type PackageInput,
} from '@siqraft/core';
import { z } from 'zod';

import { CliError } from './errors.js';
import { atomicWrite } from './fs.js';

const MediaPathsSchema = z.record(z.enum(MEDIA_CATEGORIES), z.array(z.string()));

function toPosix(path: string): string {
  return path.replaceAll('\\', '/');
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
    throw new CliError('entry.unsafeName', `Unsafe media name: ${name}`, 3);
  }
}

function mediaDirectory(jsonFile: string): string {
  const extension = extname(jsonFile);
  const base = basename(jsonFile, extension);
  return join(dirname(jsonFile), `${base}.media`);
}

interface ExportMedia {
  readonly category: MediaCategory;
  readonly path: string;
  readonly data: Uint8Array;
}

function exportedMedia(pkg: Package, mediaRoot: string, jsonFile: string): ExportMedia[] {
  const files: ExportMedia[] = [];
  const targets = new Set<string>();

  for (const category of MEDIA_CATEGORIES) {
    for (const entry of pkg.media[category]) {
      const name = entryName(category, entry.name);
      requireSafeName(name);
      const target = resolve(mediaRoot, name);
      const inside = relative(resolve(mediaRoot), target);
      if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
        throw new CliError(
          'entry.unsafeName',
          `Media entry escapes the export directory: ${name}`,
          3,
        );
      }
      if (targets.has(target)) {
        throw new CliError('export.duplicateMedia', `Duplicate media entry: ${name}`, 3);
      }
      targets.add(target);
      files.push({
        category,
        path: toPosix(relative(dirname(jsonFile), target)),
        data: entry.data(),
      });
    }
  }
  return files;
}

export interface ExportResult {
  readonly media: number;
}

/** Exports `PackageInput` plus media files in a sibling `<name>.media` folder. */
export function exportPackageJson(file: string, jsonFile: string): ExportResult {
  const pkg = readPackage(readFileSync(file)).package;
  const mediaRoot = mediaDirectory(jsonFile);
  const files = exportedMedia(pkg, mediaRoot, jsonFile);

  for (const media of files) {
    const target = resolve(dirname(jsonFile), media.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, media.data);
  }

  const paths: Record<MediaCategory, string[]> = {
    Images: [],
    Audio: [],
    Video: [],
    Html: [],
  };
  for (const media of files) {
    paths[media.category].push(media.path);
  }

  const { media, unknownEntries, ...input } = pkg;
  void media;
  void unknownEntries;
  const json = JSON.stringify({ ...input, media: paths }, null, 2) + '\n';
  atomicWrite(jsonFile, json);
  return { media: files.length };
}

export interface ImportResult {
  readonly name: string;
  readonly media: number;
}

/** Imports the export format and writes a `.siq` through core. */
export function importPackageJson(jsonFile: string, file: string): ImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(jsonFile, 'utf8'));
  } catch (error) {
    throw new CliError(
      'import.invalidJson',
      `Cannot parse package JSON: ${error instanceof Error ? error.message : String(error)}`,
      2,
    );
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new CliError('import.invalidJson', 'Package JSON must be an object', 2);
  }

  const record = raw as Record<string, unknown>;
  const mediaPaths = record['media'];
  const { media: _media, ...packagePart } = record;
  void _media;

  let input: PackageInput;
  let paths: Record<MediaCategory, string[]>;
  try {
    input = PackageSchema.parse(packagePart);
    paths = MediaPathsSchema.parse(mediaPaths);
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw new CliError('import.invalidJson', `Invalid package JSON: ${error.message}`, 2);
    }
    throw error;
  }

  const media: Record<MediaCategory, MediaEntry[]> = {
    Images: [],
    Audio: [],
    Video: [],
    Html: [],
  };
  const root = dirname(jsonFile);
  let count = 0;

  for (const category of MEDIA_CATEGORIES) {
    const maps = new Map<string, MediaEntry>();
    for (const relativePath of paths[category] ?? []) {
      const lastSegment = relativePath.split(/[\\/]/u).at(-1) ?? '';
      const name = unescapeDataString(lastSegment);
      requireSafeName(entryName(category, name));
      const data = new Uint8Array(readFileSync(resolve(root, relativePath)));
      maps.set(name, { name, size: data.length, data: () => data });
      count += 1;
    }
    media[category] = [...maps.values()];
  }

  const pkg: Package = { ...input, media, unknownEntries: [] };
  atomicWrite(file, writePackage(pkg));
  return { name: pkg.name, media: count };
}
