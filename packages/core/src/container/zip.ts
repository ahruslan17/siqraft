import { inflateSync } from 'fflate';

import { decodeCp437 } from './cp437.js';
import { crc32 } from './crc32.js';
import { SiqReadError, type RawEntry, type ReadLimits } from './types.js';
import { decodeUtf8 } from './utf8.js';

const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_EXTRA_ID = 0x0001;

const EOCD_SIZE = 22;
const MAX_COMMENT_SIZE = 0xffff;
const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;

function dataView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function findEndOfCentralDirectory(view: DataView): number | undefined {
  if (view.byteLength < EOCD_SIZE) {
    return undefined;
  }
  const first = Math.max(0, view.byteLength - EOCD_SIZE - MAX_COMMENT_SIZE);
  for (let offset = view.byteLength - EOCD_SIZE; offset >= first; offset--) {
    if (view.getUint32(offset, true) === END_OF_CENTRAL_DIRECTORY_SIGNATURE) {
      return offset;
    }
  }
  return undefined;
}

function hasZip64Extra(view: DataView, offset: number, length: number): boolean {
  let position = offset;
  const end = offset + length;
  while (position + 4 <= end) {
    const id = view.getUint16(position, true);
    const size = view.getUint16(position + 2, true);
    if (id === ZIP64_EXTRA_ID) {
      return true;
    }
    position += 4 + size;
  }
  return false;
}

function decodeEntryName(bytes: Uint8Array, flags: number): string {
  if ((flags & 0x0800) !== 0) {
    return decodeUtf8(bytes, false);
  }
  return decodeCp437(bytes);
}

function checkLimits(
  entry: { name: string; size: number; compressedSize: number },
  totalSize: number,
  limits: ReadLimits,
): void {
  if (entry.size > limits.maxEntryBytes) {
    throw new SiqReadError(
      'siq.limitEntry',
      `Entry exceeds ${limits.maxEntryBytes} bytes`,
      entry.name,
    );
  }
  if (totalSize + entry.size > limits.maxTotalBytes) {
    throw new SiqReadError(
      'siq.limitTotal',
      `Package exceeds ${limits.maxTotalBytes} uncompressed bytes`,
      entry.name,
    );
  }
  if (entry.size > limits.ratioMinBytes) {
    const ratio =
      entry.compressedSize === 0 ? Number.POSITIVE_INFINITY : entry.size / entry.compressedSize;
    if (ratio > limits.maxRatio) {
      throw new SiqReadError(
        'siq.limitRatio',
        `Entry compression ratio ${ratio} exceeds ${limits.maxRatio}`,
        entry.name,
      );
    }
  }
}

/**
 * Parse the ZIP central directory and locate every entry's compressed bytes.
 * All size and ratio limits are applied before any decompression.
 */
export function parseZip(bytes: Uint8Array, limits: ReadLimits): RawEntry[] {
  const view = dataView(bytes);
  const eocd = findEndOfCentralDirectory(view);
  if (eocd === undefined) {
    throw new SiqReadError('siq.notZip', 'End of central directory not found');
  }

  if (eocd >= 20 && view.getUint32(eocd - 20, true) === ZIP64_LOCATOR_SIGNATURE) {
    throw new SiqReadError('siq.zip64Unsupported', 'ZIP64 archives are not supported');
  }

  const diskNumber = view.getUint16(eocd + 4, true);
  const centralDirectoryDisk = view.getUint16(eocd + 6, true);
  const entriesOnDisk = view.getUint16(eocd + 8, true);
  const totalEntries = view.getUint16(eocd + 10, true);
  const centralDirectorySize = view.getUint32(eocd + 12, true);
  const centralDirectoryOffset = view.getUint32(eocd + 16, true);

  if (
    totalEntries === 0xffff ||
    centralDirectorySize === 0xffffffff ||
    centralDirectoryOffset === 0xffffffff
  ) {
    throw new SiqReadError('siq.zip64Unsupported', 'ZIP64 archives are not supported');
  }
  if (diskNumber !== 0 || centralDirectoryDisk !== 0 || entriesOnDisk !== totalEntries) {
    throw new SiqReadError('siq.corrupt', 'Multi-disk archives are not supported');
  }
  if (totalEntries > limits.maxEntries) {
    throw new SiqReadError(
      'siq.limitEntries',
      `Archive contains ${totalEntries} entries, limit is ${limits.maxEntries}`,
    );
  }
  if (centralDirectoryOffset + centralDirectorySize > view.byteLength) {
    throw new SiqReadError('siq.corrupt', 'Central directory is out of bounds');
  }

  const entries: RawEntry[] = [];
  let totalSize = 0;
  let offset = centralDirectoryOffset;

  for (let index = 0; index < totalEntries; index++) {
    if (
      offset + CENTRAL_HEADER_SIZE > view.byteLength ||
      view.getUint32(offset, true) !== CENTRAL_DIRECTORY_SIGNATURE
    ) {
      throw new SiqReadError('siq.corrupt', 'Central directory entry is malformed');
    }

    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const crc = view.getUint32(offset + 16, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const diskStart = view.getUint16(offset + 34, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);

    const nameOffset = offset + CENTRAL_HEADER_SIZE;
    const nextOffset = nameOffset + nameLength + extraLength + commentLength;
    if (nextOffset > view.byteLength) {
      throw new SiqReadError('siq.corrupt', 'Central directory entry is out of bounds');
    }
    const name = decodeEntryName(bytes.subarray(nameOffset, nameOffset + nameLength), flags);

    if ((flags & 0x0001) !== 0) {
      throw new SiqReadError('siq.encrypted', 'Encrypted entries are not supported', name);
    }
    if (
      diskStart === 0xffff ||
      compressedSize === 0xffffffff ||
      size === 0xffffffff ||
      localHeaderOffset === 0xffffffff ||
      hasZip64Extra(view, nameOffset + nameLength, extraLength)
    ) {
      throw new SiqReadError('siq.zip64Unsupported', 'ZIP64 archives are not supported', name);
    }
    if (method !== 0 && method !== 8) {
      throw new SiqReadError('siq.unsupportedMethod', `Unsupported method ${method}`, name);
    }

    checkLimits({ name, size, compressedSize }, totalSize, limits);
    totalSize += size;

    const dataOffset = readLocalDataOffset(view, localHeaderOffset, name);
    if (dataOffset + compressedSize > view.byteLength) {
      throw new SiqReadError('siq.corrupt', 'Entry data is out of bounds', name);
    }

    entries.push({
      name,
      method,
      compressed: bytes.subarray(dataOffset, dataOffset + compressedSize),
      crc32: crc,
      size,
    });

    offset = nextOffset;
  }

  return entries;
}

function readLocalDataOffset(view: DataView, offset: number, entry: string): number {
  if (offset + LOCAL_HEADER_SIZE > view.byteLength) {
    throw new SiqReadError('siq.corrupt', 'Local header is out of bounds', entry);
  }
  if (view.getUint32(offset, true) !== LOCAL_HEADER_SIGNATURE) {
    throw new SiqReadError('siq.corrupt', 'Local header signature is invalid', entry);
  }
  const nameLength = view.getUint16(offset + 26, true);
  const extraLength = view.getUint16(offset + 28, true);
  return offset + LOCAL_HEADER_SIZE + nameLength + extraLength;
}

/** Decompress one entry, verify its CRC-32 and return the bytes. */
export function inflateEntry(entry: RawEntry): Uint8Array {
  let data: Uint8Array;
  if (entry.method === 0) {
    if (entry.compressed.byteLength !== entry.size) {
      throw new SiqReadError('siq.corrupt', 'Stored entry size does not match', entry.name);
    }
    data = entry.compressed;
  } else {
    // INV-S1: decompress into a fixed buffer of the declared size plus one
    // sentinel byte. In fflate 0.8.4, `esm/index.mjs:244` sets
    // `resize = noBuf || fst != 2`; passing `out` makes `noBuf` false and
    // `inflateSync` starts with `st.i === 2`, so `resize` is false and
    // `cbuf()` (`:254-264`) never grows the buffer. Writes past the end are
    // dropped by Uint8Array, and the result (`:414`) is a subarray clamped to
    // the buffer length, so the sentinel byte reveals an overflow without
    // allocating the real output.
    const out = new Uint8Array(entry.size + 1);
    try {
      data = inflateSync(entry.compressed, { out });
    } catch {
      throw new SiqReadError('siq.corrupt', 'Entry cannot be inflated', entry.name);
    }
    if (data.byteLength > entry.size) {
      throw new SiqReadError('siq.corrupt', 'Uncompressed data exceeds declared size', entry.name);
    }
  }
  if (data.byteLength !== entry.size) {
    throw new SiqReadError('siq.corrupt', 'Uncompressed size does not match', entry.name);
  }
  if (crc32(data) >>> 0 !== entry.crc32 >>> 0) {
    throw new SiqReadError('siq.crcMismatch', 'CRC-32 check failed', entry.name);
  }
  return data;
}
