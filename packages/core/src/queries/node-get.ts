import { z } from 'zod';

import { MEDIA_CATEGORIES, type MediaCategory } from '../container/index.js';
import {
  NodeRefSchema,
  resolveRef,
  InvalidPathError,
  type NodeId,
  type NodeKind,
  type Package,
  type Question,
  type ResolvedNode,
  type Round,
  type Theme,
} from '../model/index.js';
import { defineQuery, QueryError } from './registry.js';

export interface MediaFileView {
  readonly name: string;
  readonly size: number;
}

export interface UnknownEntryView {
  readonly name: string;
  readonly method: 0 | 8;
  readonly size: number;
  readonly crc32: number;
}

/**
 * JSON-safe view of the package node. Media is reduced to name/size and raw
 * ZIP entries to their metadata: functions and `Uint8Array` cannot be serialized.
 */
export interface PackageSnapshot {
  readonly id: NodeId;
  readonly name: string;
  readonly version: 5;
  readonly packageId: string;
  readonly restriction: string;
  readonly date: string;
  readonly publisher: string;
  readonly contactUri: string;
  readonly difficulty: number;
  readonly logo: string;
  readonly language: string;
  readonly tags: readonly string[];
  readonly global: Package['global'];
  readonly info: Package['info'];
  readonly rounds: readonly Round[];
  readonly quality: boolean;
  readonly media: Record<MediaCategory, readonly MediaFileView[]>;
  readonly unknownEntries: readonly UnknownEntryView[];
}

export interface NodeGetResultBase<K extends NodeKind, N> {
  readonly kind: K;
  readonly id: NodeId;
  readonly path: string;
  readonly node: N;
}

export type NodeGetResult =
  | NodeGetResultBase<'package', PackageSnapshot>
  | NodeGetResultBase<'round', Round>
  | NodeGetResultBase<'theme', Theme>
  | NodeGetResultBase<'question', Question>;

function packageSnapshot(pkg: Package): PackageSnapshot {
  const media = Object.fromEntries(
    MEDIA_CATEGORIES.map((category) => [
      category,
      pkg.media[category].map((entry) => ({ name: entry.name, size: entry.size })),
    ]),
  ) as Record<MediaCategory, MediaFileView[]>;

  return {
    id: pkg.id,
    name: pkg.name,
    version: pkg.version,
    packageId: pkg.packageId,
    restriction: pkg.restriction,
    date: pkg.date,
    publisher: pkg.publisher,
    contactUri: pkg.contactUri,
    difficulty: pkg.difficulty,
    logo: pkg.logo,
    language: pkg.language,
    tags: pkg.tags,
    global: pkg.global,
    info: pkg.info,
    rounds: pkg.rounds,
    quality: pkg.quality,
    media,
    unknownEntries: pkg.unknownEntries.map((entry) => ({
      name: entry.name,
      method: entry.method,
      size: entry.size,
      crc32: entry.crc32,
    })),
  };
}

export const nodeGetQuery = defineQuery({
  name: 'node.get',
  description: 'Return one node in full, with its id and canonical path',
  params: z.strictObject({ node: NodeRefSchema }),
  run(pkg, { node: ref }): NodeGetResult {
    let resolved: ResolvedNode | undefined;
    try {
      resolved = resolveRef(pkg, ref);
    } catch (error) {
      if (error instanceof InvalidPathError) {
        throw new QueryError('node.notFound', error.message);
      }
      throw error;
    }

    if (resolved === undefined) {
      throw new QueryError('node.notFound', `Node not found: ${JSON.stringify(ref)}`);
    }

    switch (resolved.kind) {
      case 'package':
        return {
          kind: resolved.kind,
          id: resolved.node.id,
          path: resolved.path,
          node: packageSnapshot(resolved.node),
        };
      case 'round':
        return {
          kind: resolved.kind,
          id: resolved.node.id,
          path: resolved.path,
          node: resolved.node,
        };
      case 'theme':
        return {
          kind: resolved.kind,
          id: resolved.node.id,
          path: resolved.path,
          node: resolved.node,
        };
      case 'question':
        return {
          kind: resolved.kind,
          id: resolved.node.id,
          path: resolved.path,
          node: resolved.node,
        };
    }
  },
});
