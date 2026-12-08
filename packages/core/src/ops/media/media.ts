import { z } from 'zod';

import { MEDIA_CATEGORIES, type MediaCategory } from '../../container/index.js';
import { sanitizeMediaName } from '../../container/uri.js';
import type { MediaEntry, Package } from '../../model/types.js';
import type { NodeRef } from '../../model/refs.js';
import { OpError } from '../errors.js';
import { insertAt, removeAt, replaceAt } from '../mutate.js';
import { insertionIndex, nodeRef } from '../refs.js';
import { defineOp } from '../types.js';
import { collectMediaUsagePaths, rewritePackageMediaRefs } from './media-refs.js';

const CategorySchema = z.enum(MEDIA_CATEGORIES);
const DataSchema = z.instanceof(Uint8Array);
const IndexSchema = z.number().int().min(0);

function withCategory(
  pkg: Package,
  category: MediaCategory,
  entries: readonly MediaEntry[],
): Package {
  const media = { ...pkg.media };
  media[category] = entries;
  return { ...pkg, media };
}

function mediaPath(category: MediaCategory, name: string): string {
  return `${category}/${name}`;
}

function requireEntry(pkg: Package, category: MediaCategory, name: string): MediaEntry {
  const entry = pkg.media[category].find((candidate) => candidate.name === name);
  if (entry === undefined) {
    throw new OpError(
      'media.notFound',
      `Media file not found: ${mediaPath(category, name)}`,
      mediaPath(category, name),
    );
  }
  return entry;
}

/** Stores bytes immutably: `data()` always returns the same private copy. */
function createEntry(name: string, data: Uint8Array): MediaEntry {
  const stored = data.slice();
  return { name, size: stored.length, data: () => stored };
}

/**
 * Renames a media entry and rewrites every reference to it, including `logo`.
 * The caller is responsible for sanitizing `to`.
 */
export function renameMediaEntry(
  pkg: Package,
  category: MediaCategory,
  from: string,
  to: string,
): { readonly pkg: Package; readonly changed: NodeRef[] } {
  const entries = pkg.media[category];
  const index = entries.findIndex((entry) => entry.name === from);
  const entry = entries[index];
  if (entry === undefined) {
    throw new OpError(
      'media.notFound',
      `Media file not found: ${mediaPath(category, from)}`,
      mediaPath(category, from),
    );
  }

  let next = withCategory(pkg, category, replaceAt(entries, index, { ...entry, name: to }));

  if (category === 'Images' && next.logo === `@${from}`) {
    next = { ...next, logo: `@${to}` };
  }

  const rewritten = rewritePackageMediaRefs(next, category, from, to);
  next = rewritten.pkg;

  return { pkg: next, changed: [nodeRef(next), ...rewritten.changedQuestions] };
}

const MediaAddParams = z.strictObject({
  category: CategorySchema,
  name: z.string(),
  data: DataSchema,
});

export const mediaAddOp = defineOp({
  name: 'media.add',
  description:
    'Add a media file to a category. The name is sanitized and uniquified within the category; the resulting name is returned in `created`.',
  params: MediaAddParams,
  apply(pkg, params) {
    const entries = pkg.media[params.category];
    const taken = new Set(entries.map((entry) => entry.name));
    const name = sanitizeMediaName(params.name, taken);
    const entry = createEntry(name, params.data);
    return {
      pkg: withCategory(pkg, params.category, [...entries, entry]),
      inverse: { op: '_media.delete', params: { category: params.category, name } },
      changed: [nodeRef(pkg)],
      created: { category: params.category, name },
    };
  },
});

const MediaRemoveParams = z.strictObject({
  category: CategorySchema,
  name: z.string(),
  force: z.boolean().optional(),
});

export const mediaRemoveOp = defineOp({
  name: 'media.remove',
  description:
    'Remove a media file. Fails with `media.inUse` when nodes reference it unless `force` is true; forced removal leaves dangling references for the validator.',
  params: MediaRemoveParams,
  apply(pkg, params) {
    const entries = pkg.media[params.category];
    const index = entries.findIndex((entry) => entry.name === params.name);
    const entry = entries[index];
    if (entry === undefined) {
      throw new OpError(
        'media.notFound',
        `Media file not found: ${mediaPath(params.category, params.name)}`,
        mediaPath(params.category, params.name),
      );
    }

    if (params.force !== true) {
      const used = collectMediaUsagePaths(pkg, params.category, params.name);
      if (used.length > 0) {
        const paths = used.map((path) => (path === '' ? 'package.logo' : path));
        throw new OpError(
          'media.inUse',
          `Media file ${mediaPath(params.category, params.name)} is used by: ${paths.join(', ')}`,
          mediaPath(params.category, params.name),
        );
      }
    }

    return {
      pkg: withCategory(pkg, params.category, removeAt(entries, index)),
      inverse: {
        op: '_media.insert',
        params: {
          category: params.category,
          name: entry.name,
          data: entry.data().slice(),
          index,
        },
      },
      changed: [nodeRef(pkg)],
    };
  },
});

const MediaRenameParams = z.strictObject({
  category: CategorySchema,
  name: z.string(),
  newName: z.string(),
});

export const mediaRenameOp = defineOp({
  name: 'media.rename',
  description:
    'Rename a media file, sanitizing the new name and rewriting every reference to it in question content, scripts and the package logo.',
  params: MediaRenameParams,
  apply(pkg, params) {
    requireEntry(pkg, params.category, params.name);
    const taken = new Set(pkg.media[params.category].map((entry) => entry.name));
    taken.delete(params.name);
    const newName = sanitizeMediaName(params.newName, taken);

    if (newName === params.name) {
      return {
        pkg,
        inverse: { op: 'media.rename', params: { ...params } },
        changed: [],
      };
    }

    const result = renameMediaEntry(pkg, params.category, params.name, newName);
    return {
      pkg: result.pkg,
      inverse: {
        op: '_media.rename',
        params: { category: params.category, name: newName, newName: params.name },
      },
      changed: result.changed,
    };
  },
});

const MediaDeleteParams = z.strictObject({
  category: CategorySchema,
  name: z.string(),
});

const deleteMediaOp = defineOp({
  name: '_media.delete',
  description: 'Internal: remove a media file by exact name. Reversible through `_media.insert`.',
  internal: true,
  params: MediaDeleteParams,
  apply(pkg, params) {
    const entries = pkg.media[params.category];
    const index = entries.findIndex((entry) => entry.name === params.name);
    const entry = entries[index];
    if (entry === undefined) {
      throw new OpError(
        'media.notFound',
        `Media file not found: ${mediaPath(params.category, params.name)}`,
        mediaPath(params.category, params.name),
      );
    }

    return {
      pkg: withCategory(pkg, params.category, removeAt(entries, index)),
      inverse: {
        op: '_media.insert',
        params: {
          category: params.category,
          name: entry.name,
          data: entry.data().slice(),
          index,
        },
      },
      changed: [nodeRef(pkg)],
    };
  },
});

const MediaInsertParams = z.strictObject({
  category: CategorySchema,
  name: z.string(),
  data: DataSchema,
  index: IndexSchema,
});

const insertMediaOp = defineOp({
  name: '_media.insert',
  description:
    'Internal: insert media bytes at an exact position. Reversible through `_media.delete`.',
  internal: true,
  params: MediaInsertParams,
  apply(pkg, params) {
    const entries = pkg.media[params.category];
    insertionIndex(params.index, entries.length);
    const entry = createEntry(params.name, params.data);
    return {
      pkg: withCategory(pkg, params.category, insertAt(entries, params.index, entry)),
      inverse: {
        op: '_media.delete',
        params: { category: params.category, name: params.name },
      },
      changed: [nodeRef(pkg)],
    };
  },
});

const RawMediaRenameParams = z.strictObject({
  category: CategorySchema,
  name: z.string(),
  newName: z.string(),
});

const rawMediaRenameOp = defineOp({
  name: '_media.rename',
  description: 'Internal: rename a media file without sanitizing the new name.',
  internal: true,
  params: RawMediaRenameParams,
  apply(pkg, params) {
    if (params.newName === params.name) {
      return {
        pkg,
        inverse: { op: '_media.rename', params: { ...params } },
        changed: [],
      };
    }
    const result = renameMediaEntry(pkg, params.category, params.name, params.newName);
    return {
      pkg: result.pkg,
      inverse: {
        op: '_media.rename',
        params: { category: params.category, name: params.newName, newName: params.name },
      },
      changed: result.changed,
    };
  },
});

export const mediaOps = [mediaAddOp, mediaRemoveOp, mediaRenameOp];

export const internalMediaOps = [deleteMediaOp, insertMediaOp, rawMediaRenameOp];
