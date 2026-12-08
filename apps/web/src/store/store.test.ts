import { describe, expect, it } from 'vitest';

import { InProcessBackend } from '../backend/in-process.js';
import { BackendDocStore } from './store.js';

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
