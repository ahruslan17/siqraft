/**
 * Renders the PNG icon set from `design/icon.svg` (P02).
 *
 * electron-builder wants one PNG per size for Linux targets. The renderer
 * understands the small SVG subset that `design/icon.svg` uses — `<rect>` with
 * `rx`, `<circle>` and `<polygon>` with a solid `fill` — so the build has no
 * image dependency and still keeps a single vector source of truth.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = resolve(HERE, '..');
const SVG_PATH = resolve(APP_ROOT, '../../design/icon.svg');
const OUT_DIR = join(APP_ROOT, 'build/icons');

/** Sizes electron-builder copies into `/usr/share/icons/hicolor`. */
const SIZES = [16, 32, 48, 64, 128, 256, 512];

const CORNER_SEGMENTS = 32;
const CIRCLE_SEGMENTS = 180;

/** @typedef {{ points: Array<[number, number]>, fill: string }} Shape */
/** @typedef {[number, number, number, number]} Rgba */

function parseAttributes(text) {
  /** @type {Record<string, string>} */
  const attributes = {};
  for (const match of text.matchAll(/([a-zA-Z-]+)\s*=\s*"([^"]*)"/g)) {
    attributes[match[1]] = match[2];
  }
  return attributes;
}

function numberAttribute(attributes, name, fallback) {
  const raw = attributes[name];
  if (raw === undefined) {
    if (fallback === undefined) {
      throw new Error(`Missing "${name}" attribute in ${SVG_PATH}`);
    }
    return fallback;
  }
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Attribute "${name}" is not a number: ${raw}`);
  }
  return value;
}

function roundedRectPoints(x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  /** @type {Array<[number, number]>} */
  const points = [];
  const corners = [
    { cx: x + width - r, cy: y + r, start: -Math.PI / 2 },
    { cx: x + width - r, cy: y + height - r, start: 0 },
    { cx: x + r, cy: y + height - r, start: Math.PI / 2 },
    { cx: x + r, cy: y + r, start: Math.PI },
  ];
  for (const corner of corners) {
    for (let step = 0; step <= CORNER_SEGMENTS; step += 1) {
      const angle = corner.start + (Math.PI / 2) * (step / CORNER_SEGMENTS);
      points.push([corner.cx + r * Math.cos(angle), corner.cy + r * Math.sin(angle)]);
    }
  }
  return points;
}

function circlePoints(cx, cy, r) {
  /** @type {Array<[number, number]>} */
  const points = [];
  for (let step = 0; step < CIRCLE_SEGMENTS; step += 1) {
    const angle = (2 * Math.PI * step) / CIRCLE_SEGMENTS;
    points.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
  }
  return points;
}

/** @returns {Array<Shape>} */
function parseSvg(text) {
  const root = /<svg\b([^>]*)>/i.exec(text);
  if (root === null) {
    throw new Error(`Not an SVG document: ${SVG_PATH}`);
  }
  const rootAttributes = parseAttributes(root[1]);
  const width = numberAttribute(rootAttributes, 'width');
  const height = numberAttribute(rootAttributes, 'height');
  const viewBox = rootAttributes['viewBox'];
  if (viewBox !== undefined) {
    const parts = viewBox.trim().split(/\s+/).map(Number);
    const [minX, minY, boxWidth, boxHeight] = parts;
    if (
      parts.length !== 4 ||
      parts.some((part) => !Number.isFinite(part)) ||
      boxWidth !== width ||
      boxHeight !== height ||
      minX !== 0 ||
      minY !== 0
    ) {
      throw new Error(`Unsupported viewBox: ${viewBox}`);
    }
  }

  /** @type {Array<Shape>} */
  const shapes = [];
  const body = text.replaceAll(/<!--[\s\S]*?-->/g, '');
  for (const match of body.matchAll(/<(rect|circle|polygon)\b([^>]*)>/gi)) {
    const tag = match[1].toLowerCase();
    const attributes = parseAttributes(match[2]);
    const fill = (attributes['fill'] ?? '#000000').toLowerCase();
    if (tag === 'rect') {
      shapes.push({
        points: roundedRectPoints(
          numberAttribute(attributes, 'x', 0),
          numberAttribute(attributes, 'y', 0),
          numberAttribute(attributes, 'width'),
          numberAttribute(attributes, 'height'),
          numberAttribute(attributes, 'rx', 0),
        ),
        fill,
      });
      continue;
    }
    if (tag === 'circle') {
      shapes.push({
        points: circlePoints(
          numberAttribute(attributes, 'cx'),
          numberAttribute(attributes, 'cy'),
          numberAttribute(attributes, 'r'),
        ),
        fill,
      });
      continue;
    }
    const rawPoints = attributes['points'];
    if (rawPoints === undefined) {
      throw new Error('<polygon> without "points"');
    }
    const numbers = rawPoints
      .trim()
      .split(/[\s,]+/)
      .map((part) => Number.parseFloat(part));
    if (
      numbers.length < 6 ||
      numbers.length % 2 !== 0 ||
      numbers.some((n) => !Number.isFinite(n))
    ) {
      throw new Error(`Unsupported polygon points: ${rawPoints}`);
    }
    /** @type {Array<[number, number]>} */
    const points = [];
    for (let index = 0; index < numbers.length; index += 2) {
      points.push([numbers[index], numbers[index + 1]]);
    }
    shapes.push({ points, fill });
  }
  if (shapes.length === 0) {
    throw new Error(`No supported shapes in ${SVG_PATH}`);
  }
  return shapes;
}

/** @returns {Rgba} */
function hexToRgb(hex) {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (match === null) {
    throw new Error(`Only #rrggbb fills are supported, got: ${hex}`);
  }
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff, 255];
}

/** Converts one convex shape to pixel space with outward edge normals. */
function prepareShape(shape, scale) {
  const points = shape.points.map(([x, y]) => [x * scale, y * scale]);
  /** @type {Array<{ ax: number, ay: number, nx: number, ny: number }>} */
  const edges = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let index = 0; index < points.length; index += 1) {
    const [ax, ay] = points[index];
    const [bx, by] = points[(index + 1) % points.length];
    const length = Math.hypot(bx - ax, by - ay);
    if (length > 0) {
      edges.push({ ax, ay, nx: (by - ay) / length, ny: (ax - bx) / length });
    }
    minX = Math.min(minX, ax);
    minY = Math.min(minY, ay);
    maxX = Math.max(maxX, ax);
    maxY = Math.max(maxY, ay);
  }
  return { fill: hexToRgb(shape.fill), edges, minX, minY, maxX, maxY };
}

function render(shapes, size, sourceSize) {
  const scale = size / sourceSize;
  const scaled = shapes.map((shape) => prepareShape(shape, scale));

  const pixels = new Uint8Array(size * size * 4);
  for (let row = 0; row < size; row += 1) {
    const y = row + 0.5;
    for (let column = 0; column < size; column += 1) {
      const x = column + 0.5;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (const shape of scaled) {
        if (x < shape.minX - 1 || x > shape.maxX + 1 || y < shape.minY - 1 || y > shape.maxY + 1) {
          continue;
        }
        let distance = -Infinity;
        for (const edge of shape.edges) {
          const edgeDistance = edge.nx * (x - edge.ax) + edge.ny * (y - edge.ay);
          if (edgeDistance > distance) {
            distance = edgeDistance;
          }
        }
        const coverage = Math.min(1, Math.max(0, 0.5 - distance));
        if (coverage <= 0) {
          continue;
        }
        const [sr, sg, sb] = shape.fill;
        const nextAlpha = coverage + a * (1 - coverage);
        r = (sr * coverage + r * a * (1 - coverage)) / nextAlpha;
        g = (sg * coverage + g * a * (1 - coverage)) / nextAlpha;
        b = (sb * coverage + b * a * (1 - coverage)) / nextAlpha;
        a = nextAlpha;
      }
      const offset = (row * size + column) * 4;
      pixels[offset] = Math.round(r);
      pixels[offset + 1] = Math.round(g);
      pixels[offset + 2] = Math.round(b);
      pixels[offset + 3] = Math.round(a * 255);
    }
  }
  return pixels;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(pixels, size) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let row = 0; row < size; row += 1) {
    raw[row * (stride + 1)] = 0; // filter: none
    Buffer.from(pixels.buffer, row * stride, stride).copy(raw, row * (stride + 1) + 1);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const svg = readFileSync(SVG_PATH, 'utf8');
const root = /<svg\b([^>]*)>/i.exec(svg);
const sourceSize = numberAttribute(parseAttributes(root?.[1] ?? ''), 'height');
const shapes = parseSvg(svg);

mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const file = join(OUT_DIR, `${size}x${size}.png`);
  writeFileSync(file, encodePng(render(shapes, size, sourceSize), size));
  process.stdout.write(`icons: ${file}\n`);
}
