import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { SessionIndex, type SessionIndexRecord } from './session-index.js';

const opened: string[] = [];

/** Record keys in the order `Object.keys(...).sort()` returns them. */
const KEYS = ['acpSessionId', 'createdAt', 'name', 'path', 'sessionId', 'title', 'updatedAt'];

afterEach(async () => {
  while (opened.length > 0) {
    const dataDir = opened.pop();
    if (dataDir !== undefined) {
      await rm(dataDir, { recursive: true, force: true });
    }
  }
});

async function makeIndex(): Promise<{ dataDir: string; index: SessionIndex }> {
  const dataDir = await mkdtemp(join(tmpdir(), 'siqraft-session-index-'));
  opened.push(dataDir);
  return { dataDir, index: new SessionIndex({ dataDir }) };
}

function record(overrides: Partial<SessionIndexRecord> = {}): SessionIndexRecord {
  return {
    sessionId: 'session-a',
    acpSessionId: 'ses_a',
    path: '/packages/a.siq',
    name: 'Package A',
    title: '',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('SessionIndex', () => {
  it('writes one atomic file per session and replaces it on update', async () => {
    const { dataDir, index } = await makeIndex();
    const directory = join(dataDir, 'agent-sessions');
    const file = join(directory, 'session-a.json');

    await index.write(record());
    // No temporary file is left behind: rename replaced the target.
    expect(await readdir(directory)).toEqual(['session-a.json']);
    expect(Object.keys(JSON.parse(await readFile(file, 'utf8')) as object).sort()).toEqual(KEYS);

    const updated = record({
      path: '/packages/b.siq',
      name: 'Package B',
      title: 'Первый вопрос',
      updatedAt: '2026-01-01T11:00:00.000Z',
    });
    await index.write(updated);

    expect(await readdir(directory)).toEqual(['session-a.json']);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(updated);
  });

  it('lists one path newest first and skips broken files', async () => {
    const { dataDir, index } = await makeIndex();
    await index.write(record({ sessionId: 'old', updatedAt: '2026-01-01T10:00:00.000Z' }));
    await index.write(record({ sessionId: 'new', updatedAt: '2026-01-02T10:00:00.000Z' }));
    await index.write(
      record({
        sessionId: 'other',
        path: '/packages/b.siq',
        updatedAt: '2026-01-03T10:00:00.000Z',
      }),
    );

    const directory = join(dataDir, 'agent-sessions');
    await writeFile(join(directory, 'broken.json'), '{ not json');
    await writeFile(join(directory, 'shape.json'), JSON.stringify({ sessionId: 42 }));
    await writeFile(join(directory, 'ignored.txt'), 'not a record');

    const listed = await index.listByPath('/packages/a.siq');
    expect(listed.map((entry) => entry.sessionId)).toEqual(['new', 'old']);
    expect(await index.listByPath('/packages/b.siq')).toHaveLength(1);
    expect(await index.listByPath('/packages/missing.siq')).toEqual([]);
  });

  it('returns an empty list before the registry exists', async () => {
    const { index } = await makeIndex();
    expect(await index.listByPath('/packages/a.siq')).toEqual([]);
  });

  it('writes no keys and no package content even if the caller passes them', async () => {
    const { dataDir, index } = await makeIndex();
    const leaky = {
      ...record(),
      apiKey: 'sk-secret-value',
      rounds: [{ name: 'Round 1', questions: ['secret question'] }],
    } as SessionIndexRecord;
    await index.write(leaky);

    const raw = await readFile(join(dataDir, 'agent-sessions', 'session-a.json'), 'utf8');
    expect(raw).not.toContain('sk-secret-value');
    expect(raw).not.toContain('secret question');
    expect(Object.keys(JSON.parse(raw) as object).sort()).toEqual(KEYS);
  });
});
