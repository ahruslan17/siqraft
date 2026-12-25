import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { OpCall, SearchMatch } from '@siqraft/core';

import { AboutDialog } from './about/AboutDialog.js';
import { createBackend } from './backend/index.js';
import type { UiBackend } from './backend/types.js';
import { ChatStore } from './chat/chat-store.js';
import { AppHeader, type PreviewStart } from './components/AppHeader.js';
import { ChatPanel } from './components/ChatPanel.js';
import { EmptyState } from './components/EmptyState.js';
import { Icon } from './components/Icon.js';
import { RecoveryBanner } from './components/RecoveryBanner.js';
import styles from './components/App.module.css';
import { EditorPane } from './editor/EditorPane.js';
import { HistoryPanel } from './history/HistoryPanel.js';
import { useHistoryHotkeys } from './history/hotkeys.js';
import { useT } from './i18n/index.js';
import { nodeIdAtPath } from './issues/path.js';
import { ValidationPanel } from './issues/ValidationPanel.js';
import { connectDesktop, fileNameOf, getDesktopApi } from './lib/desktop.js';
import { addRecent, listRecent, type RecentPack } from './lib/recent.js';
import { MediaPanel } from './media/MediaPanel.js';
import { PreviewOverlay } from './preview/PreviewOverlay.js';
import { SaveDialogs } from './save/SaveDialogs.js';
import { useSaveFlow } from './save/useSaveFlow.js';
import { SettingsDialog } from './settings/SettingsDialog.js';
import { docStore, useDocState } from './store/instance.js';
import { selectedNode } from './store/store.js';
import ui from './styles/ui.module.css';
import { TreePanel } from './tree/TreePanel.js';
import { nextThemeMode } from './theme/theme.js';
import { useThemeMode } from './theme/useTheme.js';

export function App() {
  const { t, lang } = useT();
  const [backend] = useState<UiBackend>(createBackend);
  const [chatStore] = useState(() => new ChatStore(backend));
  const [themeMode, setThemeMode] = useThemeMode();
  const [chatOpen, setChatOpen] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewStart, setPreviewStart] = useState<PreviewStart | null>(null);
  const [view, setView] = useState<'editor' | 'media'>('editor');
  const [recents, setRecents] = useState<readonly RecentPack[]>(listRecent);
  const state = useDocState();
  const saveFlow = useSaveFlow(docStore, backend.kind, state);
  const { requestSave } = saveFlow;
  const fileInput = useRef<HTMLInputElement>(null);
  const desktop = getDesktopApi();
  const canOpenFile = backend.kind === 'inprocess' || desktop !== null;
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
    // X20b: a server may hold journals from a previous run; show them right
    // away, even before any document is open.
    void docStore.refreshRecoveries();
    if (backend.kind === 'remote') {
      void docStore.openListed();
    }
  }, [backend]);

  useEffect(() => () => chatStore.dispose(), [chatStore]);

  useEffect(() => {
    desktop?.setDirty(state.dirty);
  }, [desktop, state.dirty]);

  const remember = (name: string): void => {
    addRecent(name);
    setRecents(listRecent());
  };

  const openPath = async (path: string): Promise<void> => {
    const opened = await docStore.openPath(path);
    if (opened) {
      remember(fileNameOf(path));
    }
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file === undefined) {
      return;
    }
    void (async () => {
      const opened = await docStore.openBytes(new Uint8Array(await file.arrayBuffer()), file.name);
      if (opened) {
        remember(file.name);
      }
    })();
  };

  const handleOpen = (): void => {
    if (desktop === null) {
      fileInput.current?.click();
      return;
    }
    void (async () => {
      const path = await desktop.openDialog();
      if (path !== null) {
        await openPath(path);
      }
    })();
  };

  const handleSaveAs = (): void => {
    if (desktop === null) {
      return;
    }
    void (async () => {
      const fallback = `${state.snapshot?.name.trim() ?? ''}`;
      const defaultName =
        state.path !== null ? state.path : `${fallback === '' ? 'package' : fallback}.siq`;
      const path = await desktop.saveDialog(defaultName);
      if (path === null) {
        desktop.cancelPendingClose();
        return;
      }
      const result = await docStore.saveTo(path);
      if (result === null) {
        desktop.cancelPendingClose();
      }
    })();
  };

  const handleSave = (): void => {
    if (desktop !== null && state.path === null) {
      handleSaveAs();
      return;
    }
    requestSave();
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [handleSave]);

  const handleValidate = (): void => {
    setHistoryOpen(false);
    setView('editor');
    setCheckOpen(true);
    void docStore.validate();
  };

  const toggleHistory = (): void => {
    setCheckOpen(false);
    setView('editor');
    setHistoryOpen((open) => !open);
  };

  const toggleMedia = (): void => {
    setCheckOpen(false);
    setHistoryOpen(false);
    setView((current) => (current === 'media' ? 'editor' : 'media'));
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

  useEffect(() => {
    if (desktop === null) {
      return;
    }
    return connectDesktop({
      onNew: () => void docStore.newPackage(lang),
      onOpen: handleOpen,
      onSave: handleSave,
      onSaveAs: handleSaveAs,
      onUndo: () => void docStore.undo(),
      onRedo: () => void docStore.redo(),
      onAbout: () => setAboutOpen(true),
      onOpenFile: (path) => void openPath(path),
    });
  }, [desktop, state.path, state.snapshot?.name, lang]);

  return (
    <div className={styles.stage}>
      <div className={styles.app}>
        <AppHeader
          doc={state.snapshot === null ? null : state}
          themeMode={themeMode}
          canOpenFile={canOpenFile}
          historyOpen={historyOpen}
          autosaveAvailable={backend.kind === 'remote'}
          onOpenFile={handleOpen}
          onSave={handleSave}
          onUndo={undo}
          onRedo={redo}
          onToggleHistory={toggleHistory}
          chatOpen={chatOpen}
          onToggleChat={() => setChatOpen((open) => !open)}
          onValidate={handleValidate}
          onPreview={setPreviewStart}
          onToggleTheme={() => setThemeMode(nextThemeMode(themeMode))}
          mediaActive={view === 'media'}
          onMedia={toggleMedia}
          onAbout={() => setAboutOpen(true)}
          onSettings={() => setSettingsOpen(true)}
        />

        <RecoveryBanner
          recoveries={state.recoveries}
          onRecover={(docId, overwrite) => docStore.recoverRecovery(docId, overwrite)}
          onDiscard={(docId) => docStore.discardRecovery(docId)}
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
            onNew={() => void docStore.newPackage(lang)}
            onOpenFile={handleOpen}
          />
        ) : (
          <div className={styles.body}>
            <TreePanel
              pkg={state.snapshot}
              tree={state.tree}
              selectedId={state.selectedId}
              issues={state.issues}
              agentChangedIds={state.agentChangedIds}
              onSelect={(id) => {
                docStore.select(id);
                setView('editor');
                setCheckOpen(false);
                setHistoryOpen(false);
              }}
              onApply={applyOp}
              onSearch={searchTree}
              onVerifyAll={() => docStore.verifyAllAgentChanges()}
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
              ) : historyOpen ? (
                <HistoryPanel
                  pkg={state.snapshot}
                  history={state.history}
                  selectedId={state.selectedId}
                  onSelect={(id) => docStore.select(id)}
                  onRevertGroup={revertGroup}
                  onClose={() => setHistoryOpen(false)}
                />
              ) : view === 'media' && state.docId !== null ? (
                <MediaPanel
                  backend={backend}
                  docId={state.docId}
                  snapshot={state.snapshot}
                  issues={state.issues}
                  seq={state.seq}
                  onApply={(call, group) => docStore.apply(call, group)}
                />
              ) : (
                <EditorPane store={docStore} backend={backend} />
              )}
            </div>
            <ChatPanel
              open={chatOpen}
              node={node}
              onToggle={() => setChatOpen((open) => !open)}
              store={chatStore}
              docId={state.docId}
              tree={state.tree}
              onSelectNode={(id) => docStore.select(id)}
              onRevertTurn={revertGroup}
              onOpenSettings={() => setSettingsOpen(true)}
            />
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
        <SettingsDialog
          open={settingsOpen}
          backend={backend}
          onChanged={() => void chatStore.loadSettings(true)}
          onClose={() => {
            setSettingsOpen(false);
            void chatStore.loadSettings(true);
          }}
        />
        <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      </div>

      {previewStart !== null && state.snapshot !== null ? (
        <PreviewOverlay
          pkg={state.snapshot}
          backend={backend}
          docId={state.docId ?? ''}
          issues={state.issues}
          startNodeId={
            previewStart === 'node'
              ? state.selectedId === null
                ? undefined
                : state.selectedId
              : undefined
          }
          onGoToNode={(id) => {
            setPreviewStart(null);
            docStore.select(id);
          }}
          onClose={() => setPreviewStart(null)}
        />
      ) : null}
    </div>
  );
}
