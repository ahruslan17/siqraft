import { describe, expect, it } from 'vitest';

import { CREDIT_BLOCK_EN } from '@siqraft/core';

import { InProcessBackend } from './in-process.js';
import { tokenFromHash } from './remote.js';

describe('InProcessBackend', () => {
  it('creates a document, applies an operation and reports it through events', async () => {
    const backend = new InProcessBackend();
    const opened = await backend['doc.new']({ name: 'Pack' });
    expect(opened.snapshot.package.name).toBe('Pack');
    expect(opened.snapshot.package.rounds).toHaveLength(0);

    const events: number[] = [];
    backend.on('doc.changed', (event) => {
      events.push(event.seq);
    });

    const applied = await backend['doc.apply']({
      docId: opened.docId,
      call: { op: 'round.add', params: { name: 'Round 1' } },
    });
    expect(applied.seq).toBe(1);
    expect(applied.changed).toHaveLength(1);
    expect(events).toEqual([1]);

    const snapshot = await backend['doc.snapshot']({ docId: opened.docId });
    expect(snapshot.package.rounds).toHaveLength(1);

    await backend['doc.undo']({ docId: opened.docId });
    expect((await backend['doc.snapshot']({ docId: opened.docId })).package.rounds).toHaveLength(0);

    await backend['doc.redo']({ docId: opened.docId });
    expect((await backend['doc.snapshot']({ docId: opened.docId })).package.rounds).toHaveLength(1);

    backend.dispose();
  });

  it('validates the document with core rules', async () => {
    const backend = new InProcessBackend();
    const opened = await backend['doc.new']({ name: 'Empty' });
    const issues = await backend['doc.validate']({ docId: opened.docId });
    expect(issues.map((issue) => issue.code)).toContain('package.noPlayableQuestions');
    backend.dispose();
  });

  it('starts a new document with the credit block', async () => {
    const backend = new InProcessBackend();
    const opened = await backend['doc.new']({ name: 'Credit' });

    expect(opened.snapshot.package.info.comments).toBe(CREDIT_BLOCK_EN);
    backend.dispose();
  });

  it('rejects agent methods in the browser mode', async () => {
    const backend = new InProcessBackend();
    await expect(backend['agent.list']()).rejects.toMatchObject({
      code: 'agent.unsupported',
    });
    backend.dispose();
  });
});

describe('tokenFromHash', () => {
  it('reads the token from the fragment only', () => {
    expect(tokenFromHash('#token=abc')).toBe('abc');
    expect(tokenFromHash('#foo=1&token=abc')).toBe('abc');
    expect(tokenFromHash('#token=')).toBeNull();
    expect(tokenFromHash('')).toBeNull();
  });
});
