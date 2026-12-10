import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { CREDIT_BLOCK_EN } from '@siqraft/core';

import { FileBackend } from './backend.js';
import type { CommandResult } from './command.js';
import type { CommandError } from './errors.js';
import { commandRegistry } from './registry.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/si/test.siq', import.meta.url));

const directories: string[] = [];

function workspace(): string {
  const directory = mkdtempSync(join(tmpdir(), 'siqraft-package-'));
  directories.push(directory);
  const file = join(directory, 'pack.siq');
  copyFileSync(FIXTURE, file);
  return file;
}

afterEach(() => {
  while (directories.length > 0) {
    const directory = directories.pop();
    if (directory !== undefined) {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

function backend(file: string): FileBackend {
  return FileBackend.open({ file });
}

async function mutate(file: string, id: string, params: unknown): Promise<CommandResult> {
  const definition = commandRegistry.get(id);
  expect(definition, id).toBeDefined();
  return commandRegistry.run(definition!, backend(file), params);
}

async function failure(file: string, id: string, params: unknown): Promise<CommandError> {
  const definition = commandRegistry.get(id);
  expect(definition, id).toBeDefined();
  return (await commandRegistry
    .run(definition!, backend(file), params)
    .catch((caught: unknown) => caught)) as CommandError;
}

describe('package set', () => {
  it('writes metadata, quality and global data in one batch', async () => {
    const file = workspace();
    const result = await mutate(file, 'package set', {
      name: 'Новый пакет',
      difficulty: 7,
      language: 'ru-RU',
      tags: ['тег'],
      quality: true,
      globalAuthor: ['Автор'],
      globalSource: [
        JSON.stringify({
          id: 's1',
          author: 'Автор',
          title: 'Книга',
          year: 2020,
          publish: '',
          city: '',
        }),
      ],
    });

    expect(result.kind).toBe('mutation');
    if (result.kind === 'mutation') {
      expect(result.changed.length).toBeGreaterThan(0);
    }

    const pkg = backend(file).pkg;
    expect(pkg).toMatchObject({
      name: 'Новый пакет',
      difficulty: 7,
      language: 'ru-RU',
      tags: ['тег'],
      quality: true,
    });
    expect(pkg.global.authors).toEqual([
      { id: 'a1', name: 'Автор', secondName: '', surname: '', country: '', city: '' },
    ]);
    expect(pkg.global.sources[0]).toMatchObject({ title: 'Книга', year: 2020 });
  });

  it('replaces the tag list and clears it', async () => {
    const file = workspace();
    await mutate(file, 'package set', { tags: ['один', 'два'] });
    expect(backend(file).pkg.tags).toEqual(['один', 'два']);

    await mutate(file, 'package set', { tags: ['три'] });
    expect(backend(file).pkg.tags).toEqual(['три']);

    await mutate(file, 'package set', { clearTag: true });
    expect(backend(file).pkg.tags).toEqual([]);
  });

  it('clears the logo', async () => {
    const file = workspace();
    await mutate(file, 'package set', { logo: 'https://example.com/logo.png' });
    expect(backend(file).pkg.logo).toBe('https://example.com/logo.png');

    await mutate(file, 'package set', { clearLogo: true });
    expect(backend(file).pkg.logo).toBe('');
  });

  it('rejects conflicting list and clear flags', async () => {
    const file = workspace();
    const error = await failure(file, 'package set', { tags: ['x'], clearTag: true });
    expect(error).toMatchObject({ code: 'args.conflict' });
  });

  it('rejects an empty update', async () => {
    const file = workspace();
    const error = await failure(file, 'package set', {});
    expect(error).toMatchObject({ code: 'args.empty' });
  });
});

describe('package set-info', () => {
  it('updates and clears authors, sources and comments', async () => {
    const file = workspace();
    await mutate(file, 'package set-info', {
      author: ['Автор'],
      source: ['Источник'],
      comment: 'Комментарий',
    });
    expect(backend(file).pkg.info).toMatchObject({
      authors: ['Автор'],
      sources: ['Источник'],
      comments: 'Комментарий',
    });

    await mutate(file, 'package set-info', { clearAuthor: true, clearSource: true });
    expect(backend(file).pkg.info).toMatchObject({ authors: [], sources: [] });
  });
});

describe('package set-credit', () => {
  it('adds the block idempotently and removes only the block', async () => {
    const file = workspace();
    await mutate(file, 'package set-info', { comment: 'Авторский текст' });

    await mutate(file, 'package set-credit', { enabled: true });
    expect(backend(file).pkg.info.comments).toBe(`Авторский текст\n\n${CREDIT_BLOCK_EN}`);

    await mutate(file, 'package set-credit', { enabled: true });
    expect(backend(file).pkg.info.comments).toBe(`Авторский текст\n\n${CREDIT_BLOCK_EN}`);

    await mutate(file, 'package set-credit', { enabled: false });
    expect(backend(file).pkg.info.comments).toBe('Авторский текст');
  });
});
