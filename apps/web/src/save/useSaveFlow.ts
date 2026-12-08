import { useCallback, useRef, useState } from 'react';
import type { Issue } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import type { BackendKind } from '../backend/types.js';
import { downloadBase64 } from '../lib/download.js';
import type { DocState, DocStore, SaveOptions } from '../store/store.js';

export type SaveDialog =
  | {
      readonly kind: 'path';
      readonly value: string;
      readonly invalid: boolean;
      readonly force: boolean;
    }
  | { readonly kind: 'validation'; readonly issues: readonly Issue[] }
  | { readonly kind: 'changedOnDisk'; readonly path: string | null };

/** Absolute draft path; the Web UI cannot see the server home directory. */
function suggestedPath(pkg: PackageJson | null): string {
  const stem = (pkg?.name.trim() || 'package').replace(/[\\/]/g, '_');
  return `/${stem.toLowerCase().endsWith('.siq') ? stem : `${stem}.siq`}`;
}

export interface SaveFlow {
  readonly dialog: SaveDialog | null;
  /** Opens the path dialog for a remote document or saves straight away. */
  readonly requestSave: (force?: boolean) => void;
  readonly closeDialog: () => void;
  readonly updatePath: (value: string) => void;
  readonly submitPath: () => void;
  readonly confirmErrors: () => void;
  readonly confirmOverwrite: () => void;
}

/**
 * Save flow shared by the header button, Ctrl+S and the validation panel.
 * Errors stop the normal save (INV-G3); the caller must confirm the dialog.
 */
export function useSaveFlow(store: DocStore, kind: BackendKind, state: DocState): SaveFlow {
  const [dialog, setDialog] = useState<SaveDialog | null>(null);
  const pendingPath = useRef<string | undefined>(undefined);

  const run = useCallback(
    async (options: SaveOptions): Promise<void> => {
      pendingPath.current = options.path;
      const outcome = await store.saveChecked(options);
      switch (outcome.kind) {
        case 'saved': {
          const bytes = outcome.result.bytes;
          if (typeof bytes === 'string' && bytes !== '') {
            downloadBase64(outcome.result.path, bytes);
          }
          setDialog(null);
          pendingPath.current = undefined;
          return;
        }
        case 'validation':
          setDialog({ kind: 'validation', issues: outcome.issues });
          return;
        case 'changedOnDisk':
          setDialog({ kind: 'changedOnDisk', path: state.path });
          return;
        case 'failed':
          setDialog(null);
          pendingPath.current = undefined;
          return;
      }
    },
    [store, state.path],
  );

  const requestSave = useCallback(
    (force = false): void => {
      if (state.snapshot === null || state.busy) {
        return;
      }
      if (kind === 'remote' && state.path === null) {
        setDialog({ kind: 'path', value: suggestedPath(state.snapshot), invalid: false, force });
        return;
      }
      void run(force ? { force: true } : {});
    },
    [kind, run, state.busy, state.path, state.snapshot],
  );

  const closeDialog = useCallback((): void => {
    setDialog(null);
    pendingPath.current = undefined;
  }, []);

  const updatePath = useCallback((value: string): void => {
    setDialog((current) =>
      current?.kind === 'path' ? { ...current, value, invalid: false } : current,
    );
  }, []);

  const submitPath = useCallback((): void => {
    if (dialog?.kind !== 'path') {
      return;
    }
    const value = dialog.value.trim();
    if (!value.startsWith('/')) {
      setDialog({ ...dialog, invalid: true });
      return;
    }
    void run({ path: value, ...(dialog.force ? { force: true } : {}) });
  }, [dialog, run]);

  const confirmErrors = useCallback((): void => {
    const path = pendingPath.current;
    void run({ ...(path === undefined ? {} : { path }), force: true });
  }, [run]);

  const confirmOverwrite = useCallback((): void => {
    const path = pendingPath.current;
    void run({ ...(path === undefined ? {} : { path }), force: true });
  }, [run]);

  return {
    dialog,
    requestSave,
    closeDialog,
    updatePath,
    submitPath,
    confirmErrors,
    confirmOverwrite,
  };
}
