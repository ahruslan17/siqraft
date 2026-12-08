/** UTF-8 helpers without relying on DOM/Node globals (INV-M6). */

export function encodeUtf8(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const char of text) {
    const codePoint = char.codePointAt(0) ?? 0;
    if (codePoint < 0x80) {
      bytes.push(codePoint);
    } else if (codePoint < 0x800) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint < 0x10000) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

function continuation(byte: number): boolean {
  return (byte & 0xc0) === 0x80;
}

/**
 * Decode UTF-8. With `fatal` the function returns `undefined` on any invalid
 * sequence; otherwise invalid bytes become U+FFFD.
 */
export function decodeUtf8(bytes: Uint8Array, fatal: true): string | undefined;
export function decodeUtf8(bytes: Uint8Array, fatal: false): string;
export function decodeUtf8(bytes: Uint8Array, fatal: boolean): string | undefined {
  let result = '';
  let i = 0;
  while (i < bytes.length) {
    const first = bytes[i] ?? 0;
    if (first < 0x80) {
      result += String.fromCharCode(first);
      i++;
      continue;
    }

    let length = 0;
    let codePoint = 0;
    if (first >= 0xc2 && first <= 0xdf) {
      length = 2;
      codePoint = first & 0x1f;
    } else if (first >= 0xe0 && first <= 0xef) {
      length = 3;
      codePoint = first & 0x0f;
    } else if (first >= 0xf0 && first <= 0xf4) {
      length = 4;
      codePoint = first & 0x07;
    }

    let valid = length > 0 && i + length <= bytes.length;
    for (let offset = 1; valid && offset < length; offset++) {
      const byte = bytes[i + offset] ?? 0;
      if (!continuation(byte)) {
        valid = false;
        break;
      }
      codePoint = (codePoint << 6) | (byte & 0x3f);
    }

    if (valid) {
      if (
        (length === 3 && codePoint < 0x800) ||
        (length === 4 && codePoint < 0x10000) ||
        (codePoint >= 0xd800 && codePoint <= 0xdfff) ||
        codePoint > 0x10ffff
      ) {
        valid = false;
      }
    }

    if (!valid) {
      if (fatal) {
        return undefined;
      }
      result += '\uFFFD';
      i++;
      continue;
    }

    result += String.fromCodePoint(codePoint);
    i += length;
  }
  return result;
}
