import {
  MEDIA_CATEGORIES,
  type MediaCategory,
  type Package,
  type PackageInput,
} from '@siqraft/core';
import type { MediaInfo, PackageJson, Snapshot } from '@siqraft/protocol';

import type { DocHandle } from '../documents/index.js';

/**
 * Converts the in-memory model to the transport shape from S01: media becomes
 * `{name, size}` summaries and raw ZIP entries are dropped.
 */
export function toPackageJson(pkg: Package): PackageJson {
  const media = {} as Record<MediaCategory, MediaInfo[]>;
  for (const category of MEDIA_CATEGORIES) {
    media[category] = pkg.media[category].map((entry) => ({
      name: entry.name,
      size: entry.size,
    }));
  }

  // `Package` adds media bytes and unknown ZIP entries on top of `PackageInput`.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { media: _media, unknownEntries: _unknownEntries, ...rest } = pkg;
  const input: PackageInput = rest;

  return { ...input, media };
}

export function toSnapshot(handle: DocHandle): Snapshot {
  return {
    seq: handle.doc.seq,
    package: toPackageJson(handle.doc.pkg),
  };
}
