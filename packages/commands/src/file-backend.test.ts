import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CREDIT_BLOCK_EN } from '@siqraft/core';

import { FileBackend } from './backend.js';
import { CommandError } from './errors.js';
import { createPackage } from './package-file.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/si/test.siq', import.meta.url));

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'siqraft-commands-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function fixtureCopy(name: string): Promise<string> {
  const file = join(dir, name);
  await copyFile(FIXTURE, file);
  return file;
}

describe('FileBackend', () => {
  it('reads queries and validation results', () => {
    const backend = FileBackend.open({ file: FIXTURE });
    const info = backend.query({ query: 'package.info', params: {} }) as { name: string };
    expect(info.name).toBe('test');
    expect(backend.validate()).toEqual(expect.any(Array));
  });

  it('creates packages with the EN credit block', () => {
    const file = join(dir, 'credit.siq');
    createPackage(file, 'credit', { force: true });

    const backend = FileBackend.open({ file });
    expect(backend.pkg.info.comments).toBe(CREDIT_BLOCK_EN);
  });

  it('seeds the credit block when --create builds a new package', () => {
    const file = join(dir, 'created.siq');

    const backend = FileBackend.open({ file, create: true });

    expect(backend.pkg.info.comments).toBe(CREDIT_BLOCK_EN);
  });

  it('does not change a package without the credit block when opened', async () => {
    const file = await fixtureCopy('no-credit.siq');
    const before = await readFile(file);

    const backend = FileBackend.open({ file });

    expect(backend.pkg.info.comments).toBe('');
    expect(await readFile(file)).toEqual(before);
  });

  it('writes a mutation atomically and reports changed paths', async () => {
    const file = await fixtureCopy('write.siq');
    const backend = FileBackend.open({ file });
    const report = backend.apply({
      op: 'package.setMeta',
      params: { name: 'renamed' },
    });

    expect(report.changed.length).toBeGreaterThan(0);
    expect(report.changed[0]?.path).toBe('');
    const reopened = FileBackend.open({ file });
    const info = reopened.query({ query: 'package.info', params: {} }) as {
      name: string;
    };
    expect(info.name).toBe('renamed');
  });

  it('does not write with dry-run', async () => {
    const file = await fixtureCopy('dry.siq');
    const before = await readFile(file);
    const backend = FileBackend.open({ file, dryRun: true });
    backend.apply({ op: 'package.setMeta', params: { name: 'dry' } });
    expect(await readFile(file)).toEqual(before);
    expect(backend.pkg.name).toBe('dry');
  });

  it('does not write validation-breaking changes with strict', async () => {
    const file = join(dir, 'strict.siq');
    createPackage(file, 'empty', { force: true });
    const before = await readFile(file);

    const strict = FileBackend.open({ file, strict: true });
    const report = strict.apply({ op: 'package.setMeta', params: { name: 'strict' } });
    expect(report.changed.length).toBeGreaterThan(0);
    expect(await readFile(file)).toEqual(before);

    const relaxed = FileBackend.open({ file });
    relaxed.apply({ op: 'package.setMeta', params: { name: 'relaxed' } });
    expect(await readFile(file)).not.toEqual(before);
  });

  it('leaves the file untouched when a batch fails', async () => {
    const file = await fixtureCopy('batch.siq');
    const before = await readFile(file);
    const backend = FileBackend.open({ file });

    expect(() =>
      backend.apply([
        { op: 'package.setMeta', params: { name: 'should-not-stick' } },
        { op: 'round.rename', params: { round: { path: 'missing' }, name: 'x' } },
      ]),
    ).toThrow(CommandError);

    expect(await readFile(file)).toEqual(before);
    expect(backend.pkg.name).toBe('test');
  });

  it('returns node.notFound with hint, see and nearby paths', () => {
    const backend = FileBackend.open({ file: FIXTURE });
    let error: unknown;
    try {
      backend.query({ query: 'node.get', params: { node: { path: 'r9' } } });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(CommandError);
    const commandError = error as CommandError;
    expect(commandError.code).toBe('node.notFound');
    expect(commandError.see).toBe('siqraft help show');
    expect(commandError.nearby).toContain('r1');
  });

  it('maps core operation errors to command errors', () => {
    const backend = FileBackend.open({ file: FIXTURE });
    expect(() => backend.apply({ op: 'nope', params: {} })).toThrow(
      expect.objectContaining({ code: 'op.unknown' }) as Error,
    );
    expect(() => backend.history()).toThrow(
      expect.objectContaining({ code: 'history.fileMode' }) as Error,
    );
  });
});
