import { execFile, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const CLI = fileURLToPath(new URL('../dist/main.js', import.meta.url));
const FIXTURE = fileURLToPath(new URL('../../../fixtures/si/test.siq', import.meta.url));
const ORACLE_DLL = join(process.cwd(), 'tools/oracle/bin/Release/net10.0/oracle.dll');

interface RunResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

interface RunOptions {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
}

function run(args: readonly string[], options: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI, ...args],
      {
        cwd: options.cwd,
        env: { ...process.env, LANG: 'C.UTF-8', ...options.env },
        encoding: 'utf8',
      },
      (error, stdout, stderr) => {
        resolve({
          code: error === null ? 0 : typeof error.code === 'number' ? error.code : 1,
          stdout,
          stderr,
        });
      },
    );
  });
}

function parseJson<T>(result: RunResult): T {
  return JSON.parse(result.stdout) as T;
}

function resolveOracle(): { dotnet: string; dll: string } | undefined {
  if (!existsSync(ORACLE_DLL)) {
    return undefined;
  }
  const local = join(homedir(), '.dotnet/dotnet');
  const dotnet = existsSync(local) ? local : 'dotnet';
  try {
    execFileSync(dotnet, ['--version'], { stdio: 'ignore' });
  } catch {
    return undefined;
  }
  return { dotnet, dll: ORACLE_DLL };
}

const oracle = resolveOracle();

function oracleDump(file: string): string {
  if (oracle === undefined) {
    throw new Error('Oracle is not available');
  }
  return execFileSync(oracle.dotnet, [oracle.dll, 'dump', file], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
}

function oracleCheck(file: string): boolean {
  if (oracle === undefined) {
    throw new Error('Oracle is not available');
  }
  try {
    execFileSync(oracle.dotnet, [oracle.dll, 'check', file], {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    });
    return true;
  } catch {
    return false;
  }
}

interface ZipEntry {
  readonly name: string;
  readonly data: Uint8Array;
}

function storedZip(entries: readonly ZipEntry[]): Uint8Array {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const crc = crc32(entry.data);
    const local = Buffer.alloc(30 + name.length + entry.data.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x0021, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(entry.data.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    Buffer.from(entry.data).copy(local, 30 + name.length);
    localParts.push(local);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x0021, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(entry.data.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const central = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, central, eocd]);
}

const CONTENT_XML = `\uFEFF<?xml version="1.0" encoding="utf-8"?><package name="evil" version="5" difficulty="5" xmlns="https://github.com/VladimirKhil/SI/blob/master/assets/siq_5.xsd" />`;

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'siqraft-cli-commands-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('operation commands', () => {
  it('lists operations with JSON Schema parameters', async () => {
    const result = await run(['ops', '--json']);
    expect(result.code).toBe(0);
    const ops = parseJson<Array<{ name: string; description: string; params: unknown }>>(result);
    expect(ops.length).toBeGreaterThan(0);

    const mediaAdd = ops.find((op) => op.name === 'media.add');
    expect(mediaAdd?.params).toMatchObject({
      type: 'object',
      properties: {
        category: { enum: ['Images', 'Audio', 'Video', 'Html'] },
        path: { type: 'string' },
      },
      required: ['category', 'name', 'path'],
    });
    expect(JSON.stringify(mediaAdd?.params)).not.toContain('data');
  });

  it('applies a single operation and writes the package', async () => {
    await copyFile(FIXTURE, join(dir, 'single.siq'));
    const result = await run(
      [
        'op',
        'single.siq',
        '--ops',
        '{"op":"package.setMeta","params":{"name":"single-renamed"}}',
        '--json',
      ],
      { cwd: dir },
    );
    expect(result.code).toBe(0);
    const body = parseJson<{ ok: boolean; results: unknown[]; issues: unknown[] }>(result);
    expect(body.ok).toBe(true);
    expect(body.results).toHaveLength(1);

    const info = await run(['info', 'single.siq', '--json'], { cwd: dir });
    expect(parseJson<{ name: string }>(info).name).toBe('single-renamed');
  });

  it('rejects internal operations with op.internal', async () => {
    const file = join(dir, 'internal.siq');
    await copyFile(FIXTURE, file);
    const before = await readFile(file);

    const result = await run(
      [
        'op',
        'internal.siq',
        '--ops',
        JSON.stringify({
          op: '_media.rename',
          params: { category: 'Images', name: 'a.png', newName: 'b.png' },
        }),
        '--json',
      ],
      { cwd: dir },
    );
    expect(result.code).toBe(2);
    expect(parseJson<{ error: { code: string } }>(result).error.code).toBe('op.internal');
    expect(await readFile(file)).toEqual(before);
  });

  it('applies an array atomically and leaves the file unchanged on failure', async () => {
    const file = join(dir, 'atomic.siq');
    await copyFile(FIXTURE, file);
    const before = await readFile(file);

    const result = await run(
      [
        'op',
        'atomic.siq',
        '--ops',
        JSON.stringify([
          { op: 'package.setMeta', params: { name: 'should-not-stick' } },
          { op: 'round.rename', params: { round: { path: 'missing' }, name: 'x' } },
        ]),
        '--json',
      ],
      { cwd: dir },
    );
    expect(result.code).toBe(2);
    expect(await readFile(file)).toEqual(before);
  });

  it('block validation errors and bypass them with --force', async () => {
    const created = await run(['new', 'blocked.siq', '--json'], { cwd: dir });
    expect(created.code).toBe(0);
    const file = join(dir, 'blocked.siq');
    const before = await readFile(file);

    const blocked = await run(
      [
        'op',
        'blocked.siq',
        '--ops',
        '{"op":"package.setMeta","params":{"name":"blocked-renamed"}}',
        '--json',
      ],
      { cwd: dir },
    );
    expect(blocked.code).toBe(1);
    const body = parseJson<{
      ok: boolean;
      issues: Array<{ code: string; severity: string }>;
    }>(blocked);
    expect(body.ok).toBe(false);
    expect(body.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'package.noPlayableQuestions', severity: 'error' }),
      ]),
    );
    expect(await readFile(file)).toEqual(before);

    const forced = await run(
      [
        'op',
        'blocked.siq',
        '--ops',
        '{"op":"package.setMeta","params":{"name":"blocked-renamed"}}',
        '--force',
        '--json',
      ],
      { cwd: dir },
    );
    expect(forced.code).toBe(0);
    expect(parseJson<{ ok: boolean }>(forced).ok).toBe(true);
    expect(await readFile(file)).not.toEqual(before);
  });

  it('media.add reads a path instead of bytes', async () => {
    await copyFile(FIXTURE, join(dir, 'media.siq'));
    const data = Buffer.from('not really a png');
    await writeFile(join(dir, 'added.png'), data);

    const result = await run(
      [
        'op',
        'media.siq',
        '--ops',
        JSON.stringify({
          op: 'media.add',
          params: { category: 'Images', name: 'added.png', path: 'added.png' },
        }),
        '--json',
      ],
      { cwd: dir },
    );
    expect(result.code).toBe(0);
    const body = parseJson<{
      results: Array<{ created?: { category: string; name: string } }>;
    }>(result);
    expect(body.results[0]?.created).toEqual({ category: 'Images', name: 'added.png' });

    const media = await run(['media', 'media.siq', '--json'], { cwd: dir });
    expect(parseJson<Array<{ category: string; name: string; size: number }>>(media)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ category: 'Images', name: 'added.png', size: data.length }),
      ]),
    );
  });
});

describe('folder commands', () => {
  it('unpacks every entry and packs it back without losing content', async () => {
    const unpacked = join(dir, 'unpacked');
    const packed = join(dir, 'packed.siq');

    const unpack = await run(['unpack', FIXTURE, unpacked, '--json'], { cwd: dir });
    expect(unpack.code).toBe(0);
    expect(existsSync(join(unpacked, 'content.xml'))).toBe(true);
    expect(existsSync(join(unpacked, '[Content_Types].xml'))).toBe(true);
    expect(
      existsSync(
        join(
          unpacked,
          'Images/[alliance]%20%20King%20of%20Baking%20Kim%20Tak%20Goo%20E17-0-47-21-574.jpg',
        ),
      ),
    ).toBe(true);

    const pack = await run(['pack', unpacked, packed, '--json'], { cwd: dir });
    expect(pack.code).toBe(0);

    const original = await run(['info', FIXTURE, '--json']);
    const roundTrip = await run(['info', packed, '--json'], { cwd: dir });
    expect(parseJson(roundTrip)).toEqual(parseJson(original));
  });

  it('refuses unsafe entry names during unpack (zip-slip)', async () => {
    const archive = join(dir, 'slip.siq');
    await writeFile(
      archive,
      storedZip([
        { name: 'content.xml', data: new Uint8Array(Buffer.from(CONTENT_XML)) },
        { name: '../evil.txt', data: new Uint8Array(Buffer.from('escaped')) },
      ]),
    );

    const result = await run(['unpack', archive, join(dir, 'slip'), '--json'], { cwd: dir });
    expect(result.code).toBe(3);
    expect(parseJson<{ error: { code: string } }>(result).error.code).toBe('entry.unsafeName');
    expect(existsSync(join(dir, 'evil.txt'))).toBe(false);
  });

  it.skipIf(oracle === undefined)(
    'packs a package whose oracle dump equals the original',
    async () => {
      const unpacked = join(dir, 'oracle-unpacked');
      const packed = join(dir, 'oracle-packed.siq');
      expect((await run(['unpack', FIXTURE, unpacked])).code).toBe(0);
      expect((await run(['pack', unpacked, packed], { cwd: dir })).code).toBe(0);
      expect(oracleDump(packed)).toBe(oracleDump(FIXTURE));
    },
  );

  it.skipIf(oracle === undefined)('creates a package accepted by oracle check', async () => {
    const file = join(dir, 'oracle-new.siq');
    expect((await run(['new', file, '--json'])).code).toBe(0);
    expect(oracleCheck(file)).toBe(true);
  });
});

describe('JSON commands', () => {
  it('exports and imports the package with its media files', async () => {
    const jsonFile = join(dir, 'roundtrip.json');
    const imported = join(dir, 'roundtrip.siq');

    const exported = await run(['export-json', FIXTURE, '--out', jsonFile, '--json'], { cwd: dir });
    expect(exported.code).toBe(0);
    expect(parseJson<{ media: number }>(exported).media).toBe(2);

    const document = JSON.parse(await readFile(jsonFile, 'utf8')) as {
      name: string;
      media: Record<string, string[]>;
    };
    expect(document.name).toBe('test');
    expect(document.media.Images).toHaveLength(1);
    expect(document.media.Video).toHaveLength(1);
    expect(existsSync(join(dir, document.media.Images?.[0] ?? ''))).toBe(true);

    const result = await run(['import-json', jsonFile, imported, '--json'], { cwd: dir });
    expect(result.code).toBe(0);

    const original = await run(['info', FIXTURE, '--json']);
    const roundTrip = await run(['info', imported, '--json'], { cwd: dir });
    expect(parseJson(roundTrip)).toEqual(parseJson(original));
  });

  it.skipIf(oracle === undefined)('exports and imports with an equal oracle dump', async () => {
    const jsonFile = join(dir, 'oracle.json');
    const imported = join(dir, 'oracle-imported.siq');
    expect((await run(['export-json', FIXTURE, '--out', jsonFile])).code).toBe(0);
    expect((await run(['import-json', jsonFile, imported], { cwd: dir })).code).toBe(0);
    expect(oracleDump(imported)).toBe(oracleDump(FIXTURE));
  });
});
