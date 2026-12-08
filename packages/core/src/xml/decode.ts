import { decodeUtf8 } from '../container/utf8.js';
import { xmlError } from './errors.js';

interface Decoder {
  decode(input: Uint8Array): string;
}

type DecoderConstructor = new (label?: string, options?: { fatal?: boolean }) => Decoder;

const TextDecoderCtor = (globalThis as { TextDecoder?: DecoderConstructor }).TextDecoder;

const UTF8_BOM = [0xef, 0xbb, 0xbf] as const;
const UTF16_LE_BOM = [0xff, 0xfe] as const;
const UTF16_BE_BOM = [0xfe, 0xff] as const;

function startsWith(bytes: Uint8Array, prefix: readonly number[]): boolean {
  if (bytes.length < prefix.length) {
    return false;
  }
  return prefix.every((value, index) => bytes[index] === value);
}

function withoutPrefix(bytes: Uint8Array, length: number): Uint8Array {
  return bytes.subarray(length);
}

function decodeWithTextDecoder(bytes: Uint8Array, label: string): string {
  if (TextDecoderCtor === undefined) {
    throw xmlError('siq.badEncoding', `Encoding "${label}" is not supported`);
  }

  try {
    return new TextDecoderCtor(label, { fatal: true }).decode(bytes);
  } catch {
    throw xmlError('siq.badEncoding', `Unable to decode XML as "${label}"`);
  }
}

function asciiPrefix(bytes: Uint8Array, length = 512): string {
  let result = '';
  const end = Math.min(bytes.length, length);
  for (let index = 0; index < end; index += 1) {
    result += String.fromCharCode(bytes[index] ?? 0);
  }
  return result;
}

function declaredEncoding(bytes: Uint8Array): string | undefined {
  const match = /^\s*<\?xml\b[^>]*\bencoding\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(
    asciiPrefix(bytes),
  );
  return match?.[1] ?? match?.[2];
}

/**
 * True for a file that holds no XML document: zero bytes, a UTF-8 BOM, or only
 * ASCII whitespace. Such `Texts/*.xml` files are treated as absent by C02.
 */
export function isBlankXmlBytes(bytes: Uint8Array): boolean {
  const start = startsWith(bytes, UTF8_BOM) ? UTF8_BOM.length : 0;
  for (let index = start; index < bytes.length; index += 1) {
    const byte = bytes[index] ?? 0;
    if (byte !== 0x09 && byte !== 0x0a && byte !== 0x0d && byte !== 0x20) {
      return false;
    }
  }
  return true;
}

/**
 * Decode XML bytes honouring the BOM and the declaration encoding
 * (docs/tickets/C02.md). UTF-8 uses the dependency-free decoder from
 * `container/utf8.ts`; other labels go through `TextDecoder` when available.
 */
export function decodeXmlBytes(bytes: Uint8Array): string {
  if (startsWith(bytes, UTF8_BOM)) {
    const decoded = decodeUtf8(withoutPrefix(bytes, UTF8_BOM.length), true);
    if (decoded === undefined) {
      throw xmlError('siq.badEncoding', 'Invalid UTF-8 sequence');
    }
    return decoded;
  }

  if (startsWith(bytes, UTF16_LE_BOM)) {
    return decodeWithTextDecoder(withoutPrefix(bytes, UTF16_LE_BOM.length), 'utf-16le');
  }

  if (startsWith(bytes, UTF16_BE_BOM)) {
    return decodeWithTextDecoder(withoutPrefix(bytes, UTF16_BE_BOM.length), 'utf-16be');
  }

  const encoding = declaredEncoding(bytes)?.trim().toLowerCase();
  if (encoding === undefined || encoding === '' || encoding === 'utf-8' || encoding === 'utf8') {
    const decoded = decodeUtf8(bytes, true);
    if (decoded === undefined) {
      throw xmlError('siq.badEncoding', 'Invalid UTF-8 sequence');
    }
    return decoded;
  }

  return decodeWithTextDecoder(bytes, encoding);
}
