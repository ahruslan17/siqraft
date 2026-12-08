/**
 * Temporary mirrors of the container types owned by C05 (`container/`).
 *
 * The ticket scope for C01 must not touch `container/`, so `MediaCategory` and
 * `RawEntry` are declared here for now. When C05 lands, model should import them
 * from `../container/index.js` and this file must be deleted.
 */

/** Archive folders that hold media, in canonical dump order (container.md §2). */
export const MEDIA_CATEGORIES = ['Images', 'Audio', 'Video', 'Html'] as const;

export type MediaCategory = (typeof MEDIA_CATEGORIES)[number];

/** A ZIP entry exactly as it is stored in the archive (C05 `RawEntry`). */
export interface RawEntry {
  /** Full entry name as stored in the ZIP. */
  readonly name: string;
  /** 0 = stored, 8 = deflate. */
  readonly method: 0 | 8;
  /** Compressed bytes as they appear in the archive. */
  readonly compressed: Uint8Array;
  readonly crc32: number;
  /** Uncompressed size. */
  readonly size: number;
}

/** Media attached to the package; `name` is the reference used in content.xml. */
export interface MediaEntry {
  readonly name: string;
  readonly size: number;
  data(): Uint8Array;
}
