import { inflateEntry, parseZip } from './zip.js';
import {
  DEFAULT_LIMITS,
  MEDIA_CATEGORIES,
  SiqReadError,
  type ContainerWarning,
  type MediaCategory,
  type MediaFile,
  type RawEntry,
  type RawPackage,
  type ReadLimits,
} from './types.js';
import { unescapeDataString } from './uri.js';

type Classified =
  | { kind: 'content' }
  | { kind: 'authors' }
  | { kind: 'sources' }
  | { kind: 'quality' }
  | { kind: 'media'; category: MediaCategory; key: string }
  | { kind: 'unknown'; warning?: ContainerWarning['code'] };

function isUnsafeName(name: string, segments: readonly string[]): boolean {
  return (
    name.startsWith('/') ||
    name.endsWith('/') ||
    name.includes('\\') ||
    segments.includes('..') ||
    /^[A-Za-z]:/.test(name)
  );
}

function isMediaCategory(value: string): value is MediaCategory {
  return (MEDIA_CATEGORIES as readonly string[]).includes(value);
}

/** Classify an entry name according to docs/format/container.md §2 and §10. */
function classify(name: string): Classified {
  if (name === 'content.xml') {
    return { kind: 'content' };
  }
  if (name === 'quality.marker') {
    return { kind: 'quality' };
  }
  if (name === 'Texts/authors.xml') {
    return { kind: 'authors' };
  }
  if (name === 'Texts/sources.xml') {
    return { kind: 'sources' };
  }

  const segments = name.split('/');
  const unsafe = isUnsafeName(name, segments);
  if (unsafe) {
    return { kind: 'unknown', warning: 'entry.unsafeName' };
  }

  if (segments.length === 2) {
    const category = segments[0] ?? '';
    const key = segments[1] ?? '';
    if (isMediaCategory(category) && key !== '') {
      return { kind: 'media', category, key: unescapeDataString(key) };
    }
    return { kind: 'unknown' };
  }

  if (segments.length > 2) {
    return { kind: 'unknown', warning: 'entry.nested' };
  }
  return { kind: 'unknown' };
}

/**
 * Read a `.siq` archive into a raw package without parsing XML.
 *
 * @throws {SiqReadError} when the archive is not a supported ZIP or violates a
 * read limit.
 */
export function readSiq(bytes: Uint8Array, limits?: Partial<ReadLimits>): RawPackage {
  const effectiveLimits: ReadLimits = { ...DEFAULT_LIMITS, ...limits };
  const entries = parseZip(bytes, effectiveLimits);

  const media = new Map<MediaCategory, Map<string, MediaFile>>();
  for (const category of MEDIA_CATEGORIES) {
    media.set(category, new Map<string, MediaFile>());
  }

  const unknown: RawEntry[] = [];
  const warnings: ContainerWarning[] = [];
  let contentEntry: RawEntry | undefined;
  let authorsEntry: RawEntry | undefined;
  let sourcesEntry: RawEntry | undefined;
  let quality = false;

  for (const entry of entries) {
    const classified = classify(entry.name);
    switch (classified.kind) {
      case 'content':
        contentEntry = entry;
        break;
      case 'authors':
        authorsEntry = entry;
        break;
      case 'sources':
        sourcesEntry = entry;
        break;
      case 'quality':
        quality = true;
        break;
      case 'media': {
        const categoryMedia = media.get(classified.category);
        if (categoryMedia === undefined) {
          break;
        }
        if (categoryMedia.has(classified.key)) {
          warnings.push({ code: 'media.duplicateEntry', entry: entry.name });
        }
        const mediaFile = createMediaFile(classified.category, classified.key, entry);
        categoryMedia.set(classified.key, mediaFile);
        break;
      }
      case 'unknown':
        unknown.push(entry);
        if (classified.warning !== undefined) {
          warnings.push({ code: classified.warning, entry: entry.name });
        }
        break;
    }
  }

  if (contentEntry === undefined) {
    throw new SiqReadError('siq.notAPackage', 'content.xml is missing');
  }

  const rawPackage: RawPackage = {
    contentXml: inflateEntry(contentEntry),
    quality,
    media,
    unknown,
    warnings,
  };
  if (authorsEntry !== undefined) {
    rawPackage.authorsXml = inflateEntry(authorsEntry);
  }
  if (sourcesEntry !== undefined) {
    rawPackage.sourcesXml = inflateEntry(sourcesEntry);
  }
  return rawPackage;
}

function createMediaFile(category: MediaCategory, name: string, entry: RawEntry): MediaFile {
  let cached: Uint8Array | undefined;
  return {
    category,
    name,
    entry,
    data(): Uint8Array {
      cached ??= inflateEntry(entry);
      return cached;
    },
  };
}
