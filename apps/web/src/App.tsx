import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { OpCall, SearchMatch } from '@siqraft/core';

import { createBackend } from './backend/index.js';
import type { UiBackend } from './backend/types.js';
import { AppHeader } from './components/AppHeader.js';
import { ChatPanel } from './components/ChatPanel.js';
import { EmptyState } from './components/EmptyState.js';
import { Icon } from './components/Icon.js';
import styles from './components/App.module.css';
import { EditorPane } from './editor/EditorPane.js';
import { useT } from './i18n/index.js';
import { nodeIdAtPath } from './issues/path.js';
import { ValidationPanel } from './issues/ValidationPanel.js';
import { addRecent, listRecent, type RecentPack } from './lib/recent.js';
import { SaveDialogs } from './save/SaveDialogs.js';
import { useSaveFlow } from './save/useSaveFlow.js';
import { docStore, useDocState } from './store/instance.js';
import { selectedNode } from './store/store.js';
import ui from './styles/ui.module.css';
import { TreePanel } from './tree/TreePanel.js';
import { nextThemeMode } from './theme/theme.js';
import { useThemeMode } from './theme/useTheme.js';

export function App() {
  const { t } = useT();
  const [backend] = useState<UiBackend>(createBackend);
  const [themeMode, setThemeMode] = useThemeMode();
  const [chatOpen, setChatOpen] = useState(true);
  const [checkOpen, setCheckOpen] = useState(false);
  const [recents, setRecents] = useState<readonly RecentPack[]>(listRecent);
  const state = useDocState();
  const saveFlow = useSaveFlow(docStore, backend.kind, state);
  const fileInput = useRef<HTMLInputElement>(null);
  const canOpenFile = backend.kind === 'inprocess';
  const node = selectedNode(state);
  const applyOp = useCallback((call: OpCall) => docStore.applyOp(call), []);
  const searchTree = useCallback(
    (text: string): Promise<readonly SearchMatch[]> => docStore.search(text),
    [],
  );

  useEffect(() => {
    docStore.attach(backend);
    if (backend.kind === 'remote') {
      void docStore.openListed();
    }
  }, [backend]);

  const handleFile = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file === undefined) {
      return;
    }
    void (async () => {
      const opened = await docStore.openBytes(new Uint8Array(await file.arrayBuffer()), file.name);
      if (opened) {
        addRecent(file.name);
        setRecents(listRecent());
      }
    })();
  };

  const { requestSave } = saveFlow;
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        requestSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [requestSave]);

  const handleValidate = (): void => {
    setCheckOpen(true);
    void docStore.validate();
  };

  const handleIssuePath = (path: string): void => {
    const pkg = state.snapshot;
    if (pkg === null) {
      return;
    }
    const id = nodeIdAtPath(pkg, path);
    if (id !== null) {
      docStore.select(id);
      setCheckOpen(false);
    }
  };

  return (
    <div className={styles.stage}>
      <div className={styles.app}>
        <AppHeader
          doc={state.snapshot === null ? null : state}
          themeMode={themeMode}
          canOpenFile={canOpenFile}
          onOpenFile={() => fileInput.current?.click()}
          onSave={() => requestSave()}
          onValidate={handleValidate}
          onToggleTheme={() => setThemeMode(nextThemeMode(themeMode))}
        />

        {state.error !== null ? (
          <div className={styles.alert} role="alert">
            <Icon name="alertCircle" size={14} />
            <span className={styles.alertText}>{state.error}</span>
            <button
              type="button"
              className={`${ui.iconBtn} ${styles.alertClose}`}
              onClick={() => docStore.clearError()}
              title={t('close')}
              aria-label={t('close')}
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        ) : null}

        {state.snapshot === null ? (
          <EmptyState
            canOpenFile={canOpenFile}
            recents={recents}
            onNew={() => void docStore.newPackage()}
            onOpenFile={() => fileInput.current?.click()}
          />
        ) : (
          <div className={styles.body}>
            <TreePanel
              pkg={state.snapshot}
              tree={state.tree}
              selectedId={state.selectedId}
              issues={state.issues}
              onSelect={(id) => docStore.select(id)}
              onApply={applyOp}
              onSearch={searchTree}
            />
            <div data-testid="editor-pane" className={styles.editorPane}>
              {checkOpen ? (
                <ValidationPanel
                  pkg={state.snapshot}
                  issues={state.issues}
                  validatedAt={state.validatedAt}
                  onRevalidate={() => void docStore.validate()}
                  onSelectPath={handleIssuePath}
                  onSaveAnyway={() => requestSave(true)}
                  onClose={() => setCheckOpen(false)}
                />
              ) : (
                <EditorPane store={docStore} />
              )}
            </div>
            <ChatPanel open={chatOpen} node={node} onToggle={() => setChatOpen((open) => !open)} />
          </div>
        )}

        <input
          ref={fileInput}
          type="file"
          accept=".siq,application/x-siq"
          className={ui.visuallyHidden}
          data-testid="open-file"
          onChange={handleFile}
        />

        <SaveDialogs flow={saveFlow} />
      </div>
    </div>
  );
}
