import { describe, expect, it } from 'vitest';
import type { MethodParams, MethodResult } from '@siqraft/protocol';

import { InProcessBackend } from '../backend/in-process.js';
import { BackendError } from '../backend/types.js';
import { BackendDocStore, type RecoveryInfo } from './store.js';

describe('BackendDocStore.openListed', () => {
  it('opens the only document the backend lists', async () => {
    const backend = new InProcessBackend();
    const created = await backend['doc.new']({ name: 'Only' });
    const store = new BackendDocStore();
    store.attach(backend);

    expect(await store.openListed()).toBe(true);
    expect(store.getState().docId).toBe(created.docId);
    expect(store.getState().snapshot?.name).toBe('Only');

    backend.dispose();
  });

  it('keeps the empty state when there are zero or several documents', async () => {
    const backend = new InProcessBackend();
    const store = new BackendDocStore();
    store.attach(backend);

    expect(await store.openListed()).toBe(false);
    expect(store.getState().docId).toBeNull();

    await backend['doc.new']({ name: 'One' });
    await backend['doc.new']({ name: 'Two' });
    expect(await store.openListed()).toBe(false);
    expect(store.getState().docId).toBeNull();

    backend.dispose();
  });
});

class RecoveryBackend extends InProcessBackend {
  recoveries: RecoveryInfo[] = [
    {
      docId: 'journal-1',
      name: 'draft.siq',
      path: '/tmp/draft.siq',
      ops: 2,
      updatedAt: '2026-01-02T03:04:05.000Z',
    },
  ];
  changed = false;
  discarded: string | null = null;

  override 'doc.recoveries'(): Promise<MethodResult<'doc.recoveries'>> {
    return Promise.resolve({ recoveries: this.recoveries });
  }

  override async 'doc.recover'(
    params: MethodParams<'doc.recover'>,
  ): Promise<MethodResult<'doc.recover'>> {
    if (this.changed) {
      throw new BackendError('recovery.sourceChanged', 'Source changed');
    }
    const opened = await this['doc.new']({ name: 'Restored' });
    this.recoveries = [];
    return {
      docId: opened.docId,
      snapshot: opened.snapshot,
      warnings: [],
      replayed: params.docId === 'journal-1' ? 2 : 0,
      path: '/tmp/draft.siq',
    };
  }

  override 'doc.discardRecovery'(
    params: MethodParams<'doc.discardRecovery'>,
  ): Promise<MethodResult<'doc.discardRecovery'>> {
    this.discarded = params.docId;
    this.recoveries = [];
    return Promise.resolve({});
  }
}

describe('BackendDocStore recovery journals', () => {
  it('loads the journal list at startup and restores a dirty document', async () => {
    const backend = new RecoveryBackend();
    const store = new BackendDocStore();
    store.attach(backend);

    await store.refreshRecoveries();
    expect(store.getState().recoveries).toHaveLength(1);

    expect(await store.recoverRecovery('journal-1')).toBe('restored');
    expect(store.getState().snapshot?.name).toBe('Restored');
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().path).toBe('/tmp/draft.siq');
    expect(store.getState().recoveries).toEqual([]);

    backend.dispose();
  });

  it('reports a file changed after the crash without opening anything', async () => {
    const backend = new RecoveryBackend();
    backend.changed = true;
    const store = new BackendDocStore();
    store.attach(backend);
    await store.refreshRecoveries();

    expect(await store.recoverRecovery('journal-1')).toBe('sourceChanged');
    expect(store.getState().docId).toBeNull();
    expect(store.getState().recoveries).toHaveLength(1);

    backend.dispose();
  });

  it('discards a journal through the backend', async () => {
    const backend = new RecoveryBackend();
    const store = new BackendDocStore();
    store.attach(backend);

    expect(await store.discardRecovery('journal-1')).toBe(true);
    expect(backend.discarded).toBe('journal-1');
    expect(store.getState().recoveries).toEqual([]);

    backend.dispose();
  });
});
