import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { Issue, OpCall, SearchMatch, TreeNode } from '@siqraft/core';
import type { MethodResult, PackageJson } from '@siqraft/protocol';

import { Icon } from '../components/Icon.js';
import { Menu, type MenuEntry } from '../components/Menu.js';
import { useT } from '../i18n/index.js';
import { opErrorText } from '../i18n/op-errors.js';
import ui from '../styles/ui.module.css';
import { Tree } from './Tree.js';
import styles from './TreePanel.module.css';
import {
  buildIndex,
  directMatches,
  duplicateCalls,
  findQuestion,
  issueCounts,
  packageLabel,
  visibleRows,
} from './model.js';

export interface TreePanelProps {
  readonly pkg: PackageJson;
  readonly tree: TreeNode | null;
  readonly selectedId: string | null;
  readonly issues: readonly Issue[];
  readonly agentChangedIds: ReadonlySet<string>;
  readonly onSelect: (id: string) => void;
  readonly onApply: (call: OpCall) => Promise<MethodResult<'doc.apply'>>;
  readonly onSearch: (text: string) => Promise<readonly SearchMatch[]>;
  readonly onVerifyAll: () => void;
}

interface MenuState {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

const SEARCH_DELAY_MS = 120;
const TOAST_MS = 4000;

function nodeRef(id: string): { id: string } {
  return { id };
}

function createdId(result: MethodResult<'doc.apply'> | null): string | null {
  if (result === null || result.created === undefined) {
    return null;
  }
  return 'id' in result.created ? result.created.id : null;
}

export function TreePanel({
  pkg,
  tree,
  selectedId,
  issues,
  agentChangedIds,
  onSelect,
  onApply,
  onSearch,
  onVerifyAll,
}: TreePanelProps) {
  const { t } = useT();
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [searchIds, setSearchIds] = useState<ReadonlySet<string> | null>(null);
  const [cursor, setCursor] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const normalized = query.trim().toLowerCase();

  const index = useMemo(() => buildIndex(tree), [tree]);
  const counts = useMemo(() => issueCounts(issues, index), [issues, index]);

  const titleMatches = useMemo(() => {
    if (normalized === '') {
      return new Set<string>();
    }
    return new Set(
      index.rows
        .filter((row) => row.node.title.toLowerCase().includes(normalized))
        .map((row) => row.node.id),
    );
  }, [index, normalized]);

  const matchedIds = useMemo(() => {
    if (normalized === '') {
      return null;
    }
    return new Set([...titleMatches, ...(searchIds ?? [])]);
  }, [normalized, searchIds, titleMatches]);

  const rows = useMemo(
    () => visibleRows(index, collapsed, matchedIds),
    [index, collapsed, matchedIds],
  );
  const matches = useMemo(() => directMatches(index, matchedIds, rows), [index, matchedIds, rows]);

  useEffect(() => {
    setCollapsed(new Set());
  }, [tree?.id]);

  useEffect(() => {
    if (normalized === '') {
      setSearchIds(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void onSearch(query.trim())
        .then((found) => {
          if (!cancelled) {
            setSearchIds(new Set(found.map((match) => match.id)));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSearchIds(new Set());
          }
        });
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [normalized, query, onSearch]);

  useEffect(() => {
    setCursor(0);
  }, [normalized]);

  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) {
        clearTimeout(toastTimer.current);
      }
    };
  }, []);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) {
      clearTimeout(toastTimer.current);
    }
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  const run = useCallback(
    async (call: OpCall): Promise<MethodResult<'doc.apply'> | null> => {
      try {
        return await onApply(call);
      } catch (error) {
        notify(opErrorText(t, error));
        return null;
      }
    },
    [notify, onApply, t],
  );

  useEffect(() => {
    if (!searchOpen) {
      return;
    }
    searchInputRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f') {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      if (searchOpen) {
        searchInputRef.current?.focus();
      } else {
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen]);

  const selected = selectedId === null ? undefined : index.byId.get(selectedId);
  const targetRoundId =
    selected === undefined
      ? null
      : selected.node.kind === 'round'
        ? selected.node.id
        : selected.roundId;
  const targetThemeId =
    selected === undefined
      ? null
      : selected.node.kind === 'theme'
        ? selected.node.id
        : selected.themeId;

  const toggle = (id: string): void => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const addRound = async (): Promise<void> => {
    const name = t('newRoundName', { n: (index.children.get(tree?.id ?? '') ?? []).length + 1 });
    const result = await run({ op: 'round.add', params: { name } });
    const id = createdId(result);
    if (id !== null) {
      onSelect(id);
    }
  };

  const addTheme = async (roundId: string | null = targetRoundId): Promise<void> => {
    if (roundId === null) {
      notify(t('needRound'));
      return;
    }
    const count = (index.children.get(roundId) ?? []).length;
    const name = t('newThemeName', { n: count + 1 });
    const result = await run({
      op: 'theme.add',
      params: { round: nodeRef(roundId), name },
    });
    const id = createdId(result);
    if (id !== null) {
      onSelect(id);
    }
  };

  const addQuestion = async (themeId: string | null = targetThemeId): Promise<void> => {
    if (themeId === null) {
      notify(t('needTheme'));
      return;
    }
    const result = await run({
      op: 'question.add',
      params: { theme: nodeRef(themeId) },
    });
    const id = createdId(result);
    if (id !== null) {
      onSelect(id);
    }
  };

  const commitRename = async (id: string, name: string): Promise<void> => {
    const row = index.byId.get(id);
    setRenamingId(null);
    if (row === undefined) {
      return;
    }
    if (row.node.kind === 'round') {
      await run({ op: 'round.rename', params: { round: nodeRef(id), name } });
    } else if (row.node.kind === 'theme') {
      await run({ op: 'theme.rename', params: { theme: nodeRef(id), name } });
    }
  };

  const remove = async (id: string): Promise<void> => {
    const row = index.byId.get(id);
    setConfirmId(null);
    if (row === undefined) {
      return;
    }
    switch (row.node.kind) {
      case 'round':
        await run({ op: 'round.remove', params: { round: nodeRef(id) } });
        break;
      case 'theme':
        await run({ op: 'theme.remove', params: { theme: nodeRef(id) } });
        break;
      case 'question':
        await run({ op: 'question.remove', params: { question: nodeRef(id) } });
        break;
      case 'package':
        break;
    }
  };

  const requestDelete = (id: string): void => {
    const row = index.byId.get(id);
    if (row === undefined) {
      return;
    }
    if (row.node.children.length > 0) {
      setConfirmId(id);
    } else {
      void remove(id);
    }
  };

  const move = async (id: string, delta: -1 | 1): Promise<void> => {
    const row = index.byId.get(id);
    if (row === undefined) {
      return;
    }
    const toIndex = row.index + delta;
    if (toIndex < 0 || toIndex >= row.siblings) {
      return;
    }
    if (row.node.kind === 'round') {
      await run({ op: 'round.move', params: { round: nodeRef(id), toIndex } });
    } else if (row.node.kind === 'theme') {
      await run({ op: 'theme.move', params: { theme: nodeRef(id), toIndex } });
    } else if (row.node.kind === 'question') {
      await run({ op: 'question.move', params: { question: nodeRef(id), toIndex } });
    }
  };

  const duplicate = async (id: string): Promise<void> => {
    const row = index.byId.get(id);
    const question = findQuestion(pkg, id);
    if (row === undefined || question === null || row.themeId === null) {
      return;
    }
    const params: Record<string, unknown> = {
      theme: nodeRef(row.themeId),
      index: row.index + 1,
      price: question.price,
      type: question.type,
    };
    if (question.right.length > 0) {
      params['answers'] = [...question.right];
    }
    const result = await run({ op: 'question.add', params });
    const newId = createdId(result);
    if (newId === null) {
      return;
    }
    const copy = duplicateCalls(question, newId);
    if (copy.length > 0) {
      const copied = await run({ op: 'batch', params: { ops: copy } });
      if (copied === null) {
        // The add already happened; drop it so a failed copy leaves no half-question.
        try {
          await onApply({ op: 'question.remove', params: { question: nodeRef(newId) } });
        } catch {
          // The error toast already reports the failed copy.
        }
        return;
      }
    }
    onSelect(newId);
  };

  const openMenu = (event: MouseEvent<HTMLElement>, id: string): void => {
    event.preventDefault();
    onSelect(id);
    setMenu({ id, x: event.clientX, y: event.clientY });
  };

  const nextMatch = (): void => {
    const order = matches.length > 0 ? matches : rows;
    if (order.length === 0) {
      return;
    }
    const row = order[cursor % order.length];
    if (row === undefined) {
      return;
    }
    onSelect(row.node.id);
    setCursor((current) => current + 1);
    const element = document.querySelector(`[data-node-id="${row.node.id}"]`);
    if (element instanceof HTMLElement) {
      element.focus();
      if (typeof element.scrollIntoView === 'function') {
        element.scrollIntoView({ block: 'nearest' });
      }
    }
  };

  const menuRow = menu === null ? undefined : index.byId.get(menu.id);
  const confirmRow = confirmId === null ? undefined : index.byId.get(confirmId);
  const packageTitle = packageLabel(tree?.title ?? pkg.name, t('untitledPack'));
  const addEntries: readonly MenuEntry[] = [
    {
      id: 'add-round',
      label: t('addRound'),
      testId: 'tree-add-round',
      onSelect: () => void addRound(),
    },
    {
      id: 'add-theme',
      label: t('addTheme'),
      testId: 'tree-add-theme',
      disabled: targetRoundId === null,
      title: targetRoundId === null ? t('needRound') : undefined,
      onSelect: () => void addTheme(),
    },
    {
      id: 'add-question',
      label: t('addQuestion'),
      testId: 'tree-add-question',
      disabled: targetThemeId === null,
      title: targetThemeId === null ? t('needTheme') : undefined,
      onSelect: () => void addQuestion(),
    },
  ];
  const rowMenuEntries: readonly MenuEntry[] =
    menu === null || menuRow === undefined
      ? []
      : [
          ...(menuRow.node.kind === 'round' || menuRow.node.kind === 'theme'
            ? [
                {
                  id: 'rename',
                  label: t('rename'),
                  onSelect: () => setRenamingId(menu.id),
                } satisfies MenuEntry,
              ]
            : []),
          ...(menuRow.node.kind === 'round'
            ? [
                {
                  id: 'add-theme',
                  label: t('addTheme'),
                  icon: 'plus',
                  onSelect: () => void addTheme(menu.id),
                } satisfies MenuEntry,
              ]
            : []),
          ...(menuRow.node.kind === 'theme'
            ? [
                {
                  id: 'add-question',
                  label: t('addQuestion'),
                  icon: 'plus',
                  onSelect: () => void addQuestion(menu.id),
                } satisfies MenuEntry,
              ]
            : []),
          ...(menuRow.node.kind === 'question'
            ? [
                {
                  id: 'duplicate',
                  label: t('duplicate'),
                  onSelect: () => void duplicate(menu.id),
                } satisfies MenuEntry,
              ]
            : []),
          {
            id: 'move-up',
            label: t('moveUp'),
            disabled: menuRow.index === 0,
            onSelect: () => void move(menu.id, -1),
          },
          {
            id: 'move-down',
            label: t('moveDown'),
            disabled: menuRow.index >= menuRow.siblings - 1,
            onSelect: () => void move(menu.id, 1),
          },
          {
            id: 'remove',
            label: t('remove'),
            danger: true,
            onSelect: () => requestDelete(menu.id),
          },
        ];

  return (
    <aside className={`${ui.pane} ${styles.panel}`} data-testid="tree-panel">
      <div className={styles.head}>
        <div className={styles.headRow}>
          {searchOpen ? (
            <div className={`${ui.searchField} ${styles.searchField}`}>
              <Icon name="search" size={14} />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                autoFocus
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    nextMatch();
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    setQuery('');
                    setSearchOpen(false);
                  }
                }}
                placeholder={t('treeSearch')}
                aria-label={t('treeSearch')}
              />
            </div>
          ) : (
            <>
              <button
                type="button"
                className={styles.packageButton}
                onClick={() => {
                  if (tree !== null) {
                    onSelect(tree.id);
                  }
                }}
                title={packageTitle}
                data-testid="tree-package"
              >
                {packageTitle}
              </button>
              <button
                type="button"
                className={ui.iconBtn}
                onClick={() => setSearchOpen(true)}
                title={t('treeSearch')}
                aria-label={t('treeSearch')}
                data-testid="tree-search-open"
              >
                <Icon name="search" size={16} />
              </button>
              <button
                type="button"
                className={ui.iconBtn}
                ref={addButtonRef}
                onClick={() => setAddMenuOpen((open) => !open)}
                title={t('add')}
                aria-label={t('add')}
                aria-haspopup="menu"
                aria-expanded={addMenuOpen}
                data-testid="tree-add"
              >
                <Icon name="plus" size={16} />
              </button>
              <Menu
                open={addMenuOpen}
                anchorRef={addButtonRef}
                items={addEntries}
                onClose={() => setAddMenuOpen(false)}
                ariaLabel={t('add')}
                testId="tree-add-menu"
              />
            </>
          )}
        </div>
        {searchOpen && matchedIds !== null ? (
          <div className={styles.searchMeta}>{t('treeMatchCount', { count: matchedIds.size })}</div>
        ) : null}
      </div>

      {agentChangedIds.size > 0 ? (
        <button
          type="button"
          className={`${ui.btnSmall} ${styles.verifyAll}`}
          onClick={onVerifyAll}
          title={t('agentVerifyAllTitle')}
          data-testid="agent-verify-all"
        >
          <Icon name="check" size={12} />
          {t('agentVerifyAll', { count: agentChangedIds.size })}
        </button>
      ) : null}

      <div className={`${ui.paneBody} ${styles.list}`}>
        {tree === null ? null : rows.length === 0 ? (
          <p className={styles.empty}>
            {tree.children.length === 0 ? t('treeEmpty') : t('treeNoMatches')}
          </p>
        ) : (
          <Tree
            rows={rows}
            index={index}
            selectedId={selectedId}
            collapsed={collapsed}
            query={normalized}
            counts={counts}
            agentChangedIds={agentChangedIds}
            renamingId={renamingId}
            onSelect={onSelect}
            onToggle={toggle}
            onStartRename={setRenamingId}
            onCommitRename={(id, name) => void commitRename(id, name)}
            onCancelRename={() => setRenamingId(null)}
            onDelete={requestDelete}
            onContextMenu={openMenu}
          />
        )}
      </div>

      <Menu
        open={menu !== null && menuRow !== undefined}
        anchorPoint={menu === null ? { x: 0, y: 0 } : { x: menu.x, y: menu.y }}
        items={rowMenuEntries}
        onClose={() => setMenu(null)}
        ariaLabel={t('treeMenu')}
      />

      {confirmRow !== undefined ? (
        <div
          className={ui.overlay}
          role="presentation"
          onClick={() => setConfirmId(null)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setConfirmId(null);
            }
          }}
        >
          <div
            className={ui.dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="tree-delete-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div id="tree-delete-title" className={ui.dialogTitle}>
              <Icon name="alertCircle" size={16} className={styles.titleIcon ?? ''} />
              {t('deleteTitle')}
            </div>
            <p className={ui.dialogBody}>
              {confirmRow.node.kind === 'round'
                ? t('deleteRoundBody', {
                    name: confirmRow.node.title,
                    count: confirmRow.node.children.length,
                  })
                : t('deleteThemeBody', {
                    name: confirmRow.node.title,
                    count: confirmRow.node.children.length,
                  })}
            </p>
            <div className={ui.dialogActions}>
              <button
                type="button"
                className={ui.btnGhost}
                autoFocus
                onClick={() => setConfirmId(null)}
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                className={ui.btnDanger}
                onClick={() => void remove(confirmRow.node.id)}
              >
                {t('deleteConfirm')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {toast !== null ? (
        <div className={styles.toast} role="status" aria-live="polite">
          <Icon name="alertCircle" size={13} />
          {toast}
        </div>
      ) : null}
    </aside>
  );
}
