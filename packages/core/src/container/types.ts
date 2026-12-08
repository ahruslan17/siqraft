export const MEDIA_CATEGORIES = ['Images', 'Audio', 'Video', 'Html'] as const;

export type MediaCategory = (typeof MEDIA_CATEGORIES)[number];

/** Archive entry exactly as stored in the ZIP central directory. */
export interface RawEntry {
  /** Full entry name after decoding the ZIP name field (UTF-8 or CP437). */
  name: string;
  /** 0 = stored, 8 = deflate. */
  method: 0 | 8;
  /** Compressed bytes as stored in the archive. */
  compressed: Uint8Array;
  crc32: number;
  /** Uncompressed size declared by the archive. */
  size: number;
}

export interface MediaFile {
  category: MediaCategory;
  /** Decoded name (`unescapeDataString`) — the value referenced from content.xml. */
  name: string;
  entry: RawEntry;
  /** Decompress on demand and cache the result. */
  data(): Uint8Array;
}

export type ContainerWarningCode = 'media.duplicateEntry' | 'entry.unsafeName' | 'entry.nested';

export interface ContainerWarning {
  code: ContainerWarningCode;
  entry: string;
}

export type SiqReadErrorCode =
  | 'siq.notZip'
  | 'siq.notAPackage'
  | 'siq.zip64Unsupported'
  | 'siq.encrypted'
  | 'siq.unsupportedMethod'
  | 'siq.limitTotal'
  | 'siq.limitEntry'
  | 'siq.limitEntries'
  | 'siq.limitRatio'
  | 'siq.crcMismatch'
  | 'siq.corrupt'
  | 'siq.dtdForbidden'
  | 'siq.badEncoding'
  | 'siq.unsupportedVersion'
  | 'siq.v4NotImplemented';

export interface RawPackage {
  /** Uncompressed content.xml bytes verbatim (BOM is preserved). */
  contentXml: Uint8Array;
  /** Texts/authors.xml (v4). */
  authorsXml?: Uint8Array;
  /** Texts/sources.xml (v4). */
  sourcesXml?: Uint8Array;
  /** True when quality.marker exists. */
  quality: boolean;
  media: Map<MediaCategory, Map<string, MediaFile>>;
  /** Unknown entries in archive order. */
  unknown: RawEntry[];
  warnings: ContainerWarning[];
}

export interface ReadLimits {
  maxTotalBytes: number;
  maxEntryBytes: number;
  maxEntries: number;
  maxRatio: number;
  /** Ratio limit applies only to entries larger than this many bytes. */
  ratioMinBytes: number;
}

/** docs/format/container.md §10 item 7. */
export const DEFAULT_LIMITS: ReadLimits = {
  maxTotalBytes: 1024 * 1024 * 1024,
  maxEntryBytes: 256 * 1024 * 1024,
  maxEntries: 10_000,
  maxRatio: 100,
  ratioMinBytes: 1024 * 1024,
};

export class SiqReadError extends Error {
  readonly code: SiqReadErrorCode;
  readonly entry?: string;

  constructor(code: SiqReadErrorCode, message: string, entry?: string) {
    super(message);
    this.name = 'SiqReadError';
    this.code = code;
    if (entry !== undefined) {
      this.entry = entry;
    }
  }
}
