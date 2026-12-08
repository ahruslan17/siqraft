import {
  GlobalDataSchema,
  InfoSchema,
  NodeIdSchema,
  RoundSchema,
  type MediaCategory,
  type PackageInput,
} from '@siqraft/core';
import { z } from 'zod';

import { MediaCategorySchema, SeqSchema } from './schemas.js';

/** Media file as JSON: the reference name and the size, never the bytes. */
export interface MediaInfo {
  readonly name: string;
  readonly size: number;
}

export const MediaInfoSchema: z.ZodType<MediaInfo> = z.strictObject({
  name: z.string().min(1),
  size: z.number().int().nonnegative(),
});

/**
 * Package model without functions and bytes (C01): media becomes a summary and
 * `unknownEntries` (raw ZIP entries) is dropped.
 */
export type PackageJson = PackageInput & {
  readonly media: Record<MediaCategory, readonly MediaInfo[]>;
};

/**
 * Mirrors `PackageInput` field by field; field schemas come from `core`. The
 * `PackageJson` annotation is the drift guard: a model field missing here makes
 * `tsc -b` fail, and `package-json.test.ts` parses a full fixture.
 */
export const PackageJsonSchema: z.ZodType<PackageJson> = z.strictObject({
  id: NodeIdSchema,
  name: z.string(),
  version: z.literal(5),
  packageId: z.string(),
  restriction: z.string(),
  date: z.string(),
  publisher: z.string(),
  contactUri: z.string(),
  difficulty: z.number().int(),
  logo: z.string(),
  language: z.string(),
  tags: z.array(z.string()),
  global: GlobalDataSchema,
  info: InfoSchema,
  rounds: z.array(RoundSchema),
  quality: z.boolean(),
  media: z.record(MediaCategorySchema, z.array(MediaInfoSchema)),
});

/** Document state at a revision: the model plus the journal position. */
export interface Snapshot {
  readonly seq: number;
  readonly package: PackageJson;
}

export const SnapshotSchema: z.ZodType<Snapshot> = z.strictObject({
  seq: SeqSchema,
  package: PackageJsonSchema,
});

/** Document descriptor returned by `doc.new`. */
export interface OpenedDocument {
  readonly docId: string;
  readonly snapshot: Snapshot;
}

export const OpenedDocumentSchema: z.ZodType<OpenedDocument> = z.strictObject({
  docId: z.string().min(1),
  snapshot: SnapshotSchema,
});
