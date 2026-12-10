import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { CreditOptOutStore } from './credit-optout.js';

const roots: string[] = [];

afterEach(async () => {
  while (roots.length > 0) {
    await rm(roots.pop() ?? '', { recursive: true, force: true });
  }
});

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'siqraft-credit-optout-'));
  roots.push(root);
  return root;
}

describe('CreditOptOutStore', () => {
  it('treats a missing file as nothing opted out', async () => {
    const store = new CreditOptOutStore({ dataDir: await tempRoot() });
    expect(await store.has('id:n1')).toBe(false);
  });

  it('persists and clears one package key', async () => {
    const dataDir = await tempRoot();
    const store = new CreditOptOutStore({ dataDir });

    await store.set('id:abc', true);
    await store.set('path:/tmp/a.siq', true);
    expect(await store.has('id:abc')).toBe(true);
    expect(await store.has('path:/tmp/a.siq')).toBe(true);

    const restarted = new CreditOptOutStore({ dataDir });
    expect(await restarted.has('id:abc')).toBe(true);

    await restarted.set('id:abc', false);
    expect(await restarted.has('id:abc')).toBe(false);
    expect(await new CreditOptOutStore({ dataDir }).has('path:/tmp/a.siq')).toBe(true);

    const raw: unknown = JSON.parse(
      await readFile(join(dataDir, 'agent', 'credit-opt-out.json'), 'utf8'),
    );
    expect(raw).toEqual({ optOut: ['path:/tmp/a.siq'] });
  });

  it('drops malformed keys and survives a damaged file', async () => {
    const dataDir = await tempRoot();
    await mkdir(join(dataDir, 'agent'), { recursive: true });
    const file = join(dataDir, 'agent', 'credit-opt-out.json');

    await writeFile(file, JSON.stringify({ optOut: ['id:ok', 42, '', null] }), 'utf8');
    expect(await new CreditOptOutStore({ dataDir }).has('id:ok')).toBe(true);

    await writeFile(file, '{oops', 'utf8');
    expect(await new CreditOptOutStore({ dataDir }).has('id:ok')).toBe(false);
  });

  it('serializes concurrent changes without losing either key', async () => {
    const store = new CreditOptOutStore({ dataDir: await tempRoot() });
    await Promise.all([store.set('id:a', true), store.set('id:b', true)]);
    expect(await store.has('id:a')).toBe(true);
    expect(await store.has('id:b')).toBe(true);
  });
});
