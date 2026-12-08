import { deflateSync } from 'fflate';

import type { MediaCategory, RawEntry } from './types.js';
import { MEDIA_CATEGORIES } from './types.js';
import { crc32 } from './crc32.js';
import { sha256Hex } from './sha256.js';
import { entryName } from './uri.js';
import { encodeUtf8 } from './utf8.js';
import type { MediaEntry, Package } from '../model/types.js';
import { SiqWriteError } from '../xml/errors.js';
import { writeContentXml } from '../xml/write.js';

const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;

const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const EOCD_SIZE = 22;
const ZIP_VERSION = 20;
/** docs/format/container.md §10 item 2: fixed DOS timestamp 1980-01-01 00:00:00. */
const DOS_TIME = 0;
const DOS_DATE = 0x0021;
const UTF8_NAME_FLAG = 0x0800;
const DEFLATE_LEVEL = 6;
/** ZIP32 limits: no ZIP64 records are written (docs/tickets/C06.md). */
const MAX_ENTRIES = 0xffff;
const MAX_UINT32 = 0xffffffff;

interface PreparedEntry {
  readonly nameBytes: Uint8Array;
  readonly method: 0 | 8;
  readonly compressed: Uint8Array;
  readonly crc: number;
  /** Uncompressed size declared in the headers. */
  readonly size: number;
  readonly flags: number;
}

/** Ordinal (code unit) comparison, matching `StringComparer.Ordinal`. */
function ordinalCompare(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  return left > right ? 1 : 0;
}

/** `<files>` entries: every media file, key `Category/name`, ordinal order (INV-F12). */
export function computeFileHashes(pkg: Package): { key: string; sha256: string }[] {
  const hashes: { key: string; sha256: string }[] = [];
  for (const category of MEDIA_CATEGORIES) {
    for (const entry of pkg.media[category]) {
      hashes.push({ key: `${category}/${entry.name}`, sha256: sha256Hex(entry.data()) });
    }
  }
  return hashes.sort((left, right) => ordinalCompare(left.key, right.key));
}

function isAscii(name: string): boolean {
  for (let index = 0; index < name.length; index++) {
    if ((name.charCodeAt(index) ?? 0) > 0x7f) {
      return false;
    }
  }
  return true;
}

function prepare(
  name: string,
  method: 0 | 8,
  compressed: Uint8Array,
  crc: number,
  size: number,
): PreparedEntry {
  return {
    nameBytes: encodeUtf8(name),
    method,
    compressed,
    crc,
    size,
    // docs/format/container.md §10 item 2: bit 11 only for non-ASCII names.
    flags: isAscii(name) ? 0 : UTF8_NAME_FLAG,
  };
}

function deflate(data: Uint8Array): Uint8Array {
  return deflateSync(data, { level: DEFLATE_LEVEL });
}

function serviceEntry(name: string, data: Uint8Array): PreparedEntry {
  return prepare(name, 8, deflate(data), crc32(data), data.byteLength);
}

function mediaEntry(category: MediaCategory, entry: MediaEntry): PreparedEntry {
  const data = entry.data();
  // INV-F4: media is always stored, never recompressed (docs/format/container.md §10 item 3).
  return prepare(entryName(category, entry.name), 0, data, crc32(data), data.byteLength);
}

function unknownEntry(raw: RawEntry): PreparedEntry {
  // INV-F3: keep the original method, compressed bytes, CRC and sizes.
  return prepare(raw.name, raw.method, raw.compressed, raw.crc32, raw.size);
}

/** Media order: categories as listed above, then entry name ordinal (§10 item 2). */
function orderedMedia(pkg: Package): PreparedEntry[] {
  const entries: PreparedEntry[] = [];
  for (const category of MEDIA_CATEGORIES) {
    const files = [...pkg.media[category]].sort((left, right) =>
      ordinalCompare(entryName(category, left.name), entryName(category, right.name)),
    );
    for (const file of files) {
      entries.push(mediaEntry(category, file));
    }
  }
  return entries;
}

function zipSize(entries: readonly PreparedEntry[]): number {
  let localSize = 0;
  let centralSize = 0;
  for (const entry of entries) {
    localSize += LOCAL_HEADER_SIZE + entry.nameBytes.byteLength + entry.compressed.byteLength;
    centralSize += CENTRAL_HEADER_SIZE + entry.nameBytes.byteLength;
  }
  return localSize + centralSize + EOCD_SIZE;
}

/**
 * Serialize the package model to `.siq` bytes (docs/tickets/C06.md).
 *
 * Entry order, DOS timestamp and absence of comments/extra fields follow
 * docs/format/container.md §10 item 2 so that two calls produce equal bytes
 * (INV-F9). Service entries are deflated at level 6, media is stored, unknown
 * entries keep their original compression (§10 items 3, 5).
 *
 * @throws {SiqWriteError} with code `siq.tooLargeForZip` when the archive would
 * exceed ZIP32 limits.
 */
export function writePackage(pkg: Package): Uint8Array {
  const fileHashes = computeFileHashes(pkg);
  const contentXml = writeContentXml(pkg, { fileHashes });

  const entries: PreparedEntry[] = [serviceEntry('content.xml', contentXml)];
  if (pkg.quality) {
    entries.push(serviceEntry('quality.marker', new Uint8Array(0)));
  }
  entries.push(...orderedMedia(pkg));
  for (const raw of pkg.unknownEntries) {
    entries.push(unknownEntry(raw));
  }

  const totalSize = zipSize(entries);
  const totalSourceSize = entries.reduce((sum, entry) => sum + entry.size, 0);
  // The reader treats an EOCD entry count of 0xffff as a ZIP64 marker
  // (container/zip.ts), so 0xffff entries are already unreadable.
  if (entries.length >= MAX_ENTRIES || totalSize > MAX_UINT32 || totalSourceSize > MAX_UINT32) {
    throw new SiqWriteError(
      'siq.tooLargeForZip',
      'Package exceeds ZIP32 limits (must stay below 65535 entries and 4 GiB)',
    );
  }

  return assemble(entries);
}

function assemble(entries: readonly PreparedEntry[]): Uint8Array {
  let localSize = 0;
  let centralSize = 0;
  for (const entry of entries) {
    localSize += LOCAL_HEADER_SIZE + entry.nameBytes.byteLength + entry.compressed.byteLength;
    centralSize += CENTRAL_HEADER_SIZE + entry.nameBytes.byteLength;
  }

  const output = new Uint8Array(localSize + centralSize + EOCD_SIZE);
  const view = new DataView(output.buffer);
  const centralOffset = localSize;

  let offset = 0;
  const localOffsets: number[] = [];
  for (const entry of entries) {
    localOffsets.push(offset);
    offset = writeLocalHeader(output, view, offset, entry);
  }

  offset = centralOffset;
  for (const [index, entry] of entries.entries()) {
    offset = writeCentralHeader(output, view, offset, entry, localOffsets[index] ?? 0);
  }

  writeEocd(view, offset, centralSize, centralOffset, entries.length);
  return output;
}

function writeUint16(view: DataView, offset: number, value: number): number {
  view.setUint16(offset, value & 0xffff, true);
  return offset + 2;
}

function writeUint32(view: DataView, offset: number, value: number): number {
  view.setUint32(offset, value >>> 0, true);
  return offset + 4;
}

function writeLocalHeader(
  output: Uint8Array,
  view: DataView,
  offset: number,
  entry: PreparedEntry,
): number {
  let position = offset;
  position = writeUint32(view, position, LOCAL_HEADER_SIGNATURE);
  position = writeUint16(view, position, ZIP_VERSION);
  position = writeUint16(view, position, entry.flags);
  position = writeUint16(view, position, entry.method);
  position = writeUint16(view, position, DOS_TIME);
  position = writeUint16(view, position, DOS_DATE);
  position = writeUint32(view, position, entry.crc);
  position = writeUint32(view, position, entry.compressed.byteLength);
  position = writeUint32(view, position, entry.size);
  position = writeUint16(view, position, entry.nameBytes.byteLength);
  position = writeUint16(view, position, 0);
  output.set(entry.nameBytes, position);
  position += entry.nameBytes.byteLength;
  output.set(entry.compressed, position);
  return position + entry.compressed.byteLength;
}

function writeCentralHeader(
  output: Uint8Array,
  view: DataView,
  offset: number,
  entry: PreparedEntry,
  localOffset: number,
): number {
  let position = offset;
  position = writeUint32(view, position, CENTRAL_DIRECTORY_SIGNATURE);
  position = writeUint16(view, position, ZIP_VERSION);
  position = writeUint16(view, position, ZIP_VERSION);
  position = writeUint16(view, position, entry.flags);
  position = writeUint16(view, position, entry.method);
  position = writeUint16(view, position, DOS_TIME);
  position = writeUint16(view, position, DOS_DATE);
  position = writeUint32(view, position, entry.crc);
  position = writeUint32(view, position, entry.compressed.byteLength);
  position = writeUint32(view, position, entry.size);
  position = writeUint16(view, position, entry.nameBytes.byteLength);
  position = writeUint16(view, position, 0);
  position = writeUint16(view, position, 0);
  position = writeUint16(view, position, 0);
  position = writeUint16(view, position, 0);
  position = writeUint32(view, position, 0);
  position = writeUint32(view, position, localOffset);
  output.set(entry.nameBytes, position);
  return position + entry.nameBytes.byteLength;
}

function writeEocd(
  view: DataView,
  offset: number,
  centralSize: number,
  centralOffset: number,
  entryCount: number,
): void {
  let position = offset;
  position = writeUint32(view, position, END_OF_CENTRAL_DIRECTORY_SIGNATURE);
  position = writeUint16(view, position, 0);
  position = writeUint16(view, position, 0);
  position = writeUint16(view, position, entryCount);
  position = writeUint16(view, position, entryCount);
  position = writeUint32(view, position, centralSize);
  position = writeUint32(view, position, centralOffset);
  writeUint16(view, position, 0);
}
