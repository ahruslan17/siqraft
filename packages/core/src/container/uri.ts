import type { MediaCategory } from './types.js';
import { decodeUtf8 } from './utf8.js';

/**
 * Characters that .NET's `Uri.EscapeUriString` leaves untouched.
 *
 * Source: dotnet/runtime @ 96959a64df6ba4e5c62c4c68d9b91881f8141e79,
 * `src/libraries/System.Private.Uri/src/System/UriHelper.cs:541-546`, field
 * `UnreservedReserved` (RFC 3986 reserved + unreserved marks), used by
 * `EscapeStringToBuilder` (`:249-305`). `%` is not in the table: it is
 * percent-encoded as `%25` because `EscapeUriString`
 * (`src/libraries/System.Private.Uri/src/System/UriExt.cs:621-623`) calls
 * `EscapeString(..., checkExistingEscaped: false, ...)`.
 *
 * `Uri.UnescapeDataString` is `UriExt.cs:506-543` and
 * `UriHelper.Unescape` is `UriHelper.cs:319-365`.
 */
const UNRESERVED_RESERVED =
  "!#$&'()*+,-./0123456789:;=?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[]_abcdefghijklmnopqrstuvwxyz~";

const HEX_DIGITS = '0123456789ABCDEF';

function isHexDigit(ch: string): boolean {
  return /^[0-9A-Fa-f]$/.test(ch);
}

function percentEncodeByte(byte: number): string {
  return `%${HEX_DIGITS[(byte >> 4) & 0x0f]}${HEX_DIGITS[byte & 0x0f]}`;
}

/** UTF-8 encode one code point. Unpaired surrogates become U+FFFD like .NET Rune. */
function utf8Bytes(codePoint: number): number[] {
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
    codePoint = 0xfffd;
  }
  if (codePoint < 0x80) {
    return [codePoint];
  }
  if (codePoint < 0x800) {
    return [0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f)];
  }
  if (codePoint < 0x10000) {
    return [0xe0 | (codePoint >> 12), 0x80 | ((codePoint >> 6) & 0x3f), 0x80 | (codePoint & 0x3f)];
  }
  return [
    0xf0 | (codePoint >> 18),
    0x80 | ((codePoint >> 12) & 0x3f),
    0x80 | ((codePoint >> 6) & 0x3f),
    0x80 | (codePoint & 0x3f),
  ];
}

/**
 * Reproduces .NET `Uri.EscapeUriString`.
 *
 * `%` is always escaped (`%25`); non-ASCII is UTF-8 percent-encoded in upper
 * case; everything outside the RFC 3986 reserved + unreserved set is escaped.
 */
export function escapeUriString(name: string): string {
  let result = '';
  for (let i = 0; i < name.length; i++) {
    const codePoint = name.codePointAt(i) ?? 0;
    if (codePoint > 0xffff) {
      i++;
    }
    const char = name[i] ?? '';
    if (codePoint < 0x80 && UNRESERVED_RESERVED.includes(char)) {
      result += char;
      continue;
    }
    for (const byte of utf8Bytes(codePoint)) {
      result += percentEncodeByte(byte);
    }
  }
  return result;
}

function decodeUtf8Bytes(bytes: number[]): string | undefined {
  return decodeUtf8(new Uint8Array(bytes), true);
}

/**
 * Reproduces .NET `Uri.UnescapeDataString`.
 *
 * Valid `%XX` escapes are decoded as UTF-8; invalid escapes and invalid UTF-8
 * sequences are kept verbatim, as .NET does.
 */
export function unescapeDataString(value: string): string {
  let result = '';
  let i = 0;
  while (i < value.length) {
    if (
      value[i] === '%' &&
      i + 2 < value.length &&
      isHexDigit(value[i + 1] ?? '') &&
      isHexDigit(value[i + 2] ?? '')
    ) {
      const first = Number.parseInt((value[i + 1] ?? '') + (value[i + 2] ?? ''), 16);
      if (first < 0x80) {
        result += String.fromCharCode(first);
        i += 3;
        continue;
      }

      // .NET groups up to four percent-encoded bytes >= 0x80 and decodes the
      // longest valid UTF-8 prefix (UriHelper.Unescape).
      const bytes: number[] = [];
      let j = i;
      while (bytes.length < 4 && j + 2 < value.length && value[j] === '%') {
        const hi = value[j + 1] ?? '';
        const lo = value[j + 2] ?? '';
        if (!isHexDigit(hi) || !isHexDigit(lo)) {
          break;
        }
        const byte = Number.parseInt(hi + lo, 16);
        if (byte < 0x80) {
          break;
        }
        bytes.push(byte);
        j += 3;
      }

      let decoded: string | undefined;
      let consumed = 0;
      for (let length = bytes.length; length >= 2; length--) {
        decoded = decodeUtf8Bytes(bytes.slice(0, length));
        if (decoded !== undefined) {
          consumed = length;
          break;
        }
      }

      if (decoded !== undefined && consumed > 0) {
        result += decoded;
        i += consumed * 3;
      } else {
        result += value.slice(i, i + 3);
        i += 3;
      }
      continue;
    }

    result += value[i];
    i++;
  }
  return result;
}

/** INV-F5: the only function that turns a media name into a ZIP entry name. */
export function entryName(category: MediaCategory, name: string): string {
  return `${category}/${escapeUriString(name)}`;
}

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;

/**
 * docs/format/container.md §10 item 1: `%` is removed (like SIQuester), `/`,
 * `\` and control characters become `_`, an empty name becomes `file`, and
 * collisions get an `_0`, `_1`, ... suffix before the extension.
 */
export function sanitizeMediaName(name: string, taken: ReadonlySet<string>): string {
  let sanitized = name.replace(/%/g, '').replace(/[/\\]/g, '_').replace(CONTROL_CHARACTERS, '_');
  if (sanitized === '') {
    sanitized = 'file';
  }

  if (!taken.has(sanitized)) {
    return sanitized;
  }

  const dot = sanitized.lastIndexOf('.');
  const base = dot > 0 ? sanitized.slice(0, dot) : sanitized;
  const extension = dot > 0 ? sanitized.slice(dot) : '';
  for (let counter = 0; ; counter++) {
    const candidate = `${base}_${counter}${extension}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
}
