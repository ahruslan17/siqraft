/**
 * Synchronous SHA-256 (FIPS 180-4) in pure TypeScript.
 *
 * Used for the `<files>` section of `content.xml` (docs/format/container.md §6).
 * `node:crypto` is unavailable: INV-M6 keeps `packages/core` platform
 * independent, and WebCrypto is asynchronous while the writer is not.
 */

const INITIAL_STATE = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
] as const;

// prettier-ignore
const ROUND_CONSTANTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
] as const;

const BLOCK_SIZE = 64;

function rotateRight(value: number, shift: number): number {
  return (value >>> shift) | (value << (32 - shift));
}

function writeUint32BigEndian(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function padMessage(data: Uint8Array): Uint8Array {
  const paddedLength = Math.ceil((data.byteLength + 9) / BLOCK_SIZE) * BLOCK_SIZE;
  const padded = new Uint8Array(paddedLength);
  padded.set(data);
  padded[data.byteLength] = 0x80;

  const bitLength = data.byteLength * 8;
  writeUint32BigEndian(padded, paddedLength - 8, Math.floor(bitLength / 0x100000000));
  writeUint32BigEndian(padded, paddedLength - 4, bitLength >>> 0);
  return padded;
}

function compress(state: Uint32Array, block: Uint8Array, offset: number): void {
  const schedule = new Uint32Array(64);
  for (let index = 0; index < 16; index++) {
    schedule[index] =
      ((block[offset + index * 4] ?? 0) << 24) |
      ((block[offset + index * 4 + 1] ?? 0) << 16) |
      ((block[offset + index * 4 + 2] ?? 0) << 8) |
      (block[offset + index * 4 + 3] ?? 0);
  }
  for (let index = 16; index < 64; index++) {
    const s0 =
      rotateRight(schedule[index - 15] ?? 0, 7) ^
      rotateRight(schedule[index - 15] ?? 0, 18) ^
      ((schedule[index - 15] ?? 0) >>> 3);
    const s1 =
      rotateRight(schedule[index - 2] ?? 0, 17) ^
      rotateRight(schedule[index - 2] ?? 0, 19) ^
      ((schedule[index - 2] ?? 0) >>> 10);
    schedule[index] = ((schedule[index - 16] ?? 0) + s0 + (schedule[index - 7] ?? 0) + s1) >>> 0;
  }

  let a = state[0] ?? 0;
  let b = state[1] ?? 0;
  let c = state[2] ?? 0;
  let d = state[3] ?? 0;
  let e = state[4] ?? 0;
  let f = state[5] ?? 0;
  let g = state[6] ?? 0;
  let h = state[7] ?? 0;
  for (let index = 0; index < 64; index++) {
    const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
    const choice = (e & f) ^ (~e & g);
    const temp1 = (h + sum1 + choice + (ROUND_CONSTANTS[index] ?? 0) + (schedule[index] ?? 0)) | 0;
    const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
    const majority = (a & b) ^ (a & c) ^ (b & c);
    const temp2 = (sum0 + majority) | 0;

    h = g;
    g = f;
    f = e;
    e = (d + temp1) | 0;
    d = c;
    c = b;
    b = a;
    a = (temp1 + temp2) | 0;
  }

  state[0] = ((state[0] ?? 0) + a) >>> 0;
  state[1] = ((state[1] ?? 0) + b) >>> 0;
  state[2] = ((state[2] ?? 0) + c) >>> 0;
  state[3] = ((state[3] ?? 0) + d) >>> 0;
  state[4] = ((state[4] ?? 0) + e) >>> 0;
  state[5] = ((state[5] ?? 0) + f) >>> 0;
  state[6] = ((state[6] ?? 0) + g) >>> 0;
  state[7] = ((state[7] ?? 0) + h) >>> 0;
}

/** SHA-256 digest of `data`. */
export function sha256(data: Uint8Array): Uint8Array {
  const state = Uint32Array.from(INITIAL_STATE);
  const padded = padMessage(data);
  for (let offset = 0; offset < padded.length; offset += BLOCK_SIZE) {
    compress(state, padded, offset);
  }

  const digest = new Uint8Array(32);
  for (let index = 0; index < 8; index++) {
    writeUint32BigEndian(digest, index * 4, state[index] ?? 0);
  }
  return digest;
}

const HEX = '0123456789ABCDEF';

/**
 * SHA-256 of `data` as upper-case hex, as SIPackages writes it in `<files>`
 * (docs/format/container.md §6).
 */
export function sha256Hex(data: Uint8Array): string {
  let result = '';
  for (const byte of sha256(data)) {
    result += HEX[(byte >> 4) & 0x0f];
    result += HEX[byte & 0x0f];
  }
  return result;
}
