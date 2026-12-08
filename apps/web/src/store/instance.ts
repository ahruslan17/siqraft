import { useSyncExternalStore } from 'react';

import { BackendDocStore, type DocState } from './store.js';

/** One document store per page; the backend is attached before rendering. */
export const docStore = new BackendDocStore();

export function useDocState(): DocState {
  return useSyncExternalStore(docStore.subscribe, docStore.getState);
}
