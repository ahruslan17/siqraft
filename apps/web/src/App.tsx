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
import { HistoryPanel } from './history/HistoryPanel.js';
import { useHistoryHotkeys } from './history/hotkeys.js';
import { useT } from './i18n/index.js';
import { downloadBase64 } from './lib/download.js';
import { addRecent, listRecent, type RecentPack } from './lib/recent.js';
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
  const [historyOpen, setHistoryOpen] = useState(false);
  const [recents, setRecents] = useState<readonly RecentPack[]>(listRecent);
  const state = useDocState();
  const fileInput = useRef<HTMLInputElement>(null);
  const canOpenFile = backend.kind === 'inprocess';
  const node = selectedNode(state);
  const applyOp = useCallback((call: OpCall) => docStore.applyOp(call), []);
  const searchTree = useCallback(
    (text: string): Promise<readonly SearchMatch[]> => docStore.search(text),
    [],
  );
  const undo = useCallback(() => {
    void docStore.undo();
  }, []);
  const redo = useCallback(() => {
    void docStore.redo();
  }, []);
  const revertGroup = useCallback((group: string) => docStore.revertGroup(group), []);

  useHistoryHotkeys(undo, redo, state.docId !== null);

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

  const handleSave = (): void => {
    void (async () => {
      const result = await docStore.save();
      if (result !== null && typeof result.bytes === 'string' && result.bytes !== '') {
        downloadBase64(result.path, result.bytes);
      }
    })();
  };

  return (
    <div className={styles.stage}>
      <div className={styles.app}>
        <AppHeader
          doc={state.snapshot === null ? null : state}
          themeMode={themeMode}
          canOpenFile={canOpenFile}
          historyOpen={historyOpen}
          onOpenFile={() => fileInput.current?.click()}
          onSave={handleSave}
          onUndo={undo}
          onRedo={redo}
          onToggleHistory={() => setHistoryOpen((open) => !open)}
          onValidate={() => void docStore.validate()}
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
              {historyOpen ? (
                <HistoryPanel
                  pkg={state.snapshot}
                  history={state.history}
                  selectedId={state.selectedId}
                  onSelect={(id) => docStore.select(id)}
                  onRevertGroup={revertGroup}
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
      </div>
    </div>
  );
}
