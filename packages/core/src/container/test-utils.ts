import { deflateSync } from 'fflate';

import { encodeCp437 } from './cp437.js';
import { crc32 } from './crc32.js';
import { encodeUtf8 } from './utf8.js';

/**
 * Minimal ZIP writer for container tests. Builds stored/deflate entries in
 * memory; no binary fixtures are kept in the repository.
 */
export interface ZipEntrySpec {
  name: string;
  /** Uncompressed payload (defaults to empty). */
  data?: Uint8Array;
  /** Raw compressed bytes; overrides deflateSync(data). */
  compressed?: Uint8Array;
  /** 0 = stored, 8 = deflate (default), any other value is written verbatim. */
  method?: number;
  /** Raw general-purpose flag bits; overrides `utf8`. */
  flags?: number;
  /** Encode the name as UTF-8 and set bit 11; default false (CP437). */
  utf8?: boolean;
  /** Declared uncompressed size; defaults to data.byteLength. */
  size?: number;
  /** Declared compressed size; defaults to the actual compressed length. */
  compressedSize?: number;
  /** Declared CRC-32; defaults to crc32(data). */
  crc?: number;
}

interface PreparedEntry extends ZipEntrySpec {
  nameBytes: Uint8Array;
  compressedBytes: Uint8Array;
  payload: Uint8Array;
  entryFlags: number;
  entryMethod: number;
  entrySize: number;
  entryCompressedSize: number;
  entryCrc: number;
  localOffset: number;
}

const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
const VERSION = 20;
const DOS_TIME = 0;
const DOS_DATE = 0x0021; // 1980-01-01

function u16(value: number): Uint8Array {
  const bytes = new Uint8Array(2);
  new DataView(bytes.buffer).setUint16(0, value & 0xffff, true);
  return bytes;
}

function u32(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value >>> 0, true);
  return bytes;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

function prepare(spec: ZipEntrySpec, localOffset: number): PreparedEntry {
  const payload = spec.data ?? new Uint8Array(0);
  const entryMethod = spec.method ?? 8;
  const compressedBytes = spec.compressed ?? (entryMethod === 8 ? deflateSync(payload) : payload);
  const nameBytes = spec.utf8 === true ? encodeUtf8(spec.name) : encodeCp437(spec.name);
  const entryFlags = spec.flags ?? (spec.utf8 === true ? 0x0800 : 0);
  return {
    ...spec,
    nameBytes,
    compressedBytes,
    payload,
    entryFlags,
    entryMethod,
    entrySize: spec.size ?? payload.byteLength,
    entryCompressedSize: spec.compressedSize ?? compressedBytes.byteLength,
    entryCrc: spec.crc ?? crc32(payload),
    localOffset,
  };
}

function localHeader(entry: PreparedEntry): Uint8Array {
  return concat([
    u32(LOCAL_HEADER_SIGNATURE),
    u16(VERSION),
    u16(entry.entryFlags),
    u16(entry.entryMethod),
    u16(DOS_TIME),
    u16(DOS_DATE),
    u32(entry.entryCrc),
    u32(entry.entryCompressedSize),
    u32(entry.entrySize),
    u16(entry.nameBytes.byteLength),
    u16(0),
    entry.nameBytes,
    entry.compressedBytes,
  ]);
}

function centralHeader(entry: PreparedEntry): Uint8Array {
  return concat([
    u32(CENTRAL_DIRECTORY_SIGNATURE),
    u16(VERSION),
    u16(VERSION),
    u16(entry.entryFlags),
    u16(entry.entryMethod),
    u16(DOS_TIME),
    u16(DOS_DATE),
    u32(entry.entryCrc),
    u32(entry.entryCompressedSize),
    u32(entry.entrySize),
    u16(entry.nameBytes.byteLength),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    u32(0),
    u32(entry.localOffset),
    entry.nameBytes,
  ]);
}

export function buildZip(specs: readonly ZipEntrySpec[]): Uint8Array {
  const entries: PreparedEntry[] = [];
  let offset = 0;
  for (const spec of specs) {
    const entry = prepare(spec, offset);
    entries.push(entry);
    offset += localHeader(entry).byteLength;
  }

  const localParts = entries.map(localHeader);
  const centralParts = entries.map(centralHeader);
  const centralDirectory = concat(centralParts);
  const centralOffset = offset;
  const eocd = concat([
    u32(END_OF_CENTRAL_DIRECTORY_SIGNATURE),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(centralDirectory.byteLength),
    u32(centralOffset),
    u16(0),
  ]);

  return concat([...localParts, centralDirectory, eocd]);
}

/** Replace the EOCD entry count with the ZIP64 sentinel (0xFFFF). */
export function markAsZip64(zip: Uint8Array): Uint8Array {
  const result = zip.slice();
  const view = new DataView(result.buffer, result.byteOffset, result.byteLength);
  const eocd = result.byteLength - 22;
  view.setUint16(eocd + 8, 0xffff, true);
  view.setUint16(eocd + 10, 0xffff, true);
  return result;
}
