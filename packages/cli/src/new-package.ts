import { existsSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

import { CliError } from './errors.js';

const XML_NAMESPACE = 'https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd';
const CONTENT_ENTRY = new TextEncoder().encode('content.xml');
const ZIP_VERSION = 20;
const ZIP_DOS_DATE = (1 << 5) | 1; // 1980-01-01

function escapeXmlAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\n', '&#xA;')
    .replaceAll('\r', '&#xD;')
    .replaceAll('\t', '&#x9;');
}

function emptyPackageXml(name: string): Uint8Array {
  const xml = `\uFEFF<?xml version="1.0" encoding="utf-8"?><package name="${escapeXmlAttribute(name)}" version="5" difficulty="5" xmlns="${XML_NAMESPACE}" />`;
  return new TextEncoder().encode(xml);
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Writes a minimal valid `.siq` with one empty package.
 *
 * C06 (`writePackage`) is not merged yet, so `new` stores `content.xml` without
 * compression, which the core ZIP reader accepts. Replace this function with
 * `writePackage(createEmptyPackage(...))` once C06 lands.
 */
function emptyPackageSiq(name: string): Uint8Array {
  const data = emptyPackageXml(name);
  const compressed = new Uint8Array(deflateRawSync(data));
  const nameLength = CONTENT_ENTRY.byteLength;
  const localSize = 30 + nameLength;
  const centralSize = 46 + nameLength;
  const dataOffset = localSize;
  const centralOffset = dataOffset + compressed.byteLength;
  const endOffset = centralOffset + centralSize;
  const out = new Uint8Array(endOffset + 22);
  const view = new DataView(out.buffer);
  const crc = crc32(data);

  const writeU16 = (offset: number, value: number): void => {
    view.setUint16(offset, value, true);
  };
  const writeU32 = (offset: number, value: number): void => {
    view.setUint32(offset, value, true);
  };

  writeU32(0, 0x04034b50);
  writeU16(4, ZIP_VERSION);
  writeU16(6, 0);
  writeU16(8, 8);
  writeU16(10, 0);
  writeU16(12, ZIP_DOS_DATE);
  writeU32(14, crc);
  writeU32(18, compressed.byteLength);
  writeU32(22, data.byteLength);
  writeU16(26, nameLength);
  writeU16(28, 0);
  out.set(CONTENT_ENTRY, 30);
  out.set(compressed, dataOffset);

  writeU32(centralOffset, 0x02014b50);
  writeU16(centralOffset + 4, ZIP_VERSION);
  writeU16(centralOffset + 6, ZIP_VERSION);
  writeU16(centralOffset + 8, 0);
  writeU16(centralOffset + 10, 8);
  writeU16(centralOffset + 12, 0);
  writeU16(centralOffset + 14, ZIP_DOS_DATE);
  writeU32(centralOffset + 16, crc);
  writeU32(centralOffset + 20, compressed.byteLength);
  writeU32(centralOffset + 24, data.byteLength);
  writeU16(centralOffset + 28, nameLength);
  writeU16(centralOffset + 30, 0);
  writeU16(centralOffset + 32, 0);
  writeU16(centralOffset + 34, 0);
  writeU16(centralOffset + 36, 0);
  writeU32(centralOffset + 38, 0);
  writeU32(centralOffset + 42, 0);
  out.set(CONTENT_ENTRY, centralOffset + 46);

  writeU32(endOffset, 0x06054b50);
  writeU16(endOffset + 4, 0);
  writeU16(endOffset + 6, 0);
  writeU16(endOffset + 8, 1);
  writeU16(endOffset + 10, 1);
  writeU32(endOffset + 12, centralSize);
  writeU32(endOffset + 16, centralOffset);
  writeU16(endOffset + 20, 0);

  return out;
}

export interface CreatePackageOptions {
  readonly force: boolean;
}

/** Creates a new `.siq`; an existing file needs `--force`. */
export function createPackage(file: string, name: string, options: CreatePackageOptions): void {
  if (!options.force && existsSync(file)) {
    throw new CliError('output.exists', `File already exists: ${file}`, 2);
  }

  try {
    writeFileSync(file, emptyPackageSiq(name), options.force ? undefined : { flag: 'wx' });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      throw new CliError('output.exists', `File already exists: ${file}`, 2);
    }
    throw error;
  }
}
