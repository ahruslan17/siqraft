#!/usr/bin/env node
/**
 * Builds `fixtures/examples/example.siq` with the public CLI, exactly the way a
 * person or an agent would. The result is committed; rerun this script after a
 * command change that affects the fixture layout.
 *
 * Requirements: `npm run typecheck` first (the script drives `dist/main.js`),
 * plus ffmpeg only when the media sources are not yet present.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MEDIA = join(ROOT, 'fixtures/examples/media');
const FIXTURE = join(ROOT, 'fixtures/examples/example.siq');
const CLI = join(ROOT, 'packages/cli/dist/main.js');

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const name = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}

/** A tiny valid RGB PNG: white field with one coloured diagonal. */
function png(size, colour) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 2;

  const rows = [];
  for (let y = 0; y < size; y += 1) {
    const row = Buffer.alloc(1 + size * 3);
    for (let x = 0; x < size; x += 1) {
      const coloured = x === y || x === y + 1;
      const [red, green, blue] = coloured ? colour : [255, 255, 255];
      row[1 + x * 3] = red;
      row[2 + x * 3] = green;
      row[3 + x * 3] = blue;
    }
    rows.push(row);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function writeIfMissing(file, bytes) {
  if (!existsSync(file)) {
    writeFileSync(file, bytes);
  }
}

function makeMp3() {
  const target = join(MEDIA, 'anthem.mp3');
  if (existsSync(target)) {
    return;
  }
  const result = spawnSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=0.6',
      '-codec:a',
      'libmp3lame',
      '-b:a',
      '64k',
      '-y',
      target,
    ],
    { stdio: 'inherit' },
  );
  if (result.status !== 0) {
    throw new Error('ffmpeg is required once to create fixtures/examples/media/anthem.mp3');
  }
}

function cli(args) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    process.stderr.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    throw new Error(`siqraft ${args.join(' ')} failed with ${String(result.status)}`);
  }
}

function main() {
  if (!existsSync(CLI)) {
    throw new Error('Build the CLI first: npm run typecheck');
  }
  mkdirSync(MEDIA, { recursive: true });
  writeIfMissing(join(MEDIA, 'flag.png'), png(16, [0, 48, 160]));
  writeIfMissing(join(MEDIA, 'coat-of-arms.png'), png(16, [200, 40, 40]));
  makeMp3();

  rmSync(FIXTURE, { force: true });
  const file = ['--file', FIXTURE];

  cli(['new', FIXTURE, '--name', 'Пример пакета']);
  cli(['package', 'set', '--difficulty', '3', '--language', 'ru-RU', '--tag', 'пример', ...file]);
  cli([
    'package',
    'set-info',
    '--author',
    'Руслан',
    '--comment',
    'Учебный пакет для примеров справки.',
    ...file,
  ]);

  cli(['media', 'add', 'fixtures/examples/media/flag.png', '--category', 'Images', ...file]);
  cli(['media', 'add', 'fixtures/examples/media/anthem.mp3', '--category', 'Audio', ...file]);
  cli(['package', 'set', '--logo', 'flag.png', ...file]);

  cli(['round', 'add', 'Разминка', ...file]);
  cli(['theme', 'add', 'r1', 'Столицы', ...file]);
  cli([
    'question',
    'add',
    'r1.t1',
    '--price',
    '100',
    '--text',
    'Столица Франции?',
    '--answer',
    'Париж',
    ...file,
  ]);
  cli([
    'question',
    'add',
    'r1.t1',
    '--price',
    '200',
    '--text',
    'Флаг какой страны изображён?',
    '--answer',
    'Франция',
    ...file,
  ]);
  cli([
    'question',
    'set-content',
    'r1.t1.q2',
    '--text',
    'Флаг какой страны изображён?',
    '--image',
    'flag.png',
    ...file,
  ]);

  cli(['theme', 'add', 'r1', 'Музыка', ...file]);
  cli([
    'question',
    'add',
    'r1.t2',
    '--price',
    '300',
    '--text',
    'Гимн какой страны звучит?',
    '--answer',
    'Франция',
    ...file,
  ]);
  cli([
    'question',
    'set-content',
    'r1.t2.q1',
    '--text',
    'Гимн какой страны звучит?',
    '--audio',
    'anthem.mp3',
    ...file,
  ]);

  cli(['round', 'add', 'Эрудиция', ...file]);
  cli(['theme', 'add', 'r2', 'История', ...file]);
  cli([
    'question',
    'add',
    'r2.t1',
    '--price',
    '400',
    '--text',
    'В каком году человек впервые полетел в космос?',
    '--answer',
    '1961',
    ...file,
  ]);
  cli([
    'question',
    'add',
    'r2.t1',
    '--price',
    '500',
    '--text',
    'Кто написал «Войну и мир»?',
    '--answer',
    'Лев Толстой',
    ...file,
  ]);

  cli(['round', 'add', 'Финал', '--final', ...file]);
  cli(['theme', 'add', 'final', 'Решающий вопрос', ...file]);
  cli([
    'question',
    'add',
    'final.t1',
    '--price',
    '1000',
    '--text',
    'Самая длинная река мира?',
    '--answer',
    'Амазонка',
    ...file,
  ]);

  const bytes = readFileSync(FIXTURE).byteLength;
  process.stdout.write(`example.siq: ${String(bytes)} bytes\n`);
}

main();
