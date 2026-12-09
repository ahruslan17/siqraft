import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { Issue, OpCall, SearchMatch, TreeNode } from '@siqraft/core';
import type { MethodResult, PackageJson } from '@siqraft/protocol';

import { Icon } from '../components/Icon.js';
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
const MENU_WIDTH = 196;
const MENU_HEIGHT = 196;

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
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [searchIds, setSearchIds] = useState<ReadonlySet<string> | null>(null);
  const [cursor, setCursor] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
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
    if (menu === null) {
      return;
    }
    const close = (): void => setMenu(null);
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        close();
      }
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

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
    const x = Math.max(8, Math.min(event.clientX, window.innerWidth - MENU_WIDTH - 8));
    const y = Math.max(8, Math.min(event.clientY, window.innerHeight - MENU_HEIGHT - 8));
    setMenu({ id, x, y });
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

  return (
    <aside className={`${ui.pane} ${styles.panel}`} data-testid="tree-panel">
      <div className={styles.search}>
        <div className={ui.searchField}>
          <Icon name="search" size={13} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                nextMatch();
              } else if (event.key === 'Escape') {
                setQuery('');
              }
            }}
            placeholder={t('treeSearch')}
            aria-label={t('treeSearch')}
          />
        </div>
        {matchedIds !== null ? (
          <div className={styles.searchMeta}>{t('treeMatchCount', { count: matchedIds.size })}</div>
        ) : null}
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
      </div>

      <div className={`${ui.paneBody} ${styles.list}`}>
        {tree === null ? null : rows.length === 0 ? (
          <p className={styles.empty}>{t('treeNoMatches')}</p>
        ) : (
          <>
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
            {tree.children.length === 0 ? <p className={styles.empty}>{t('treeEmpty')}</p> : null}
          </>
        )}
      </div>

      <div className={styles.foot}>
        <button type="button" className={ui.btnSmall} onClick={() => void addRound()}>
          <Icon name="plus" size={12} />
          {t('addRound')}
        </button>
        <button
          type="button"
          className={ui.btnSmall}
          onClick={() => void addTheme()}
          disabled={targetRoundId === null}
          title={targetRoundId === null ? t('needRound') : undefined}
        >
          <Icon name="plus" size={12} />
          {t('addTheme')}
        </button>
        <button
          type="button"
          className={ui.btnSmall}
          onClick={() => void addQuestion()}
          disabled={targetThemeId === null}
          title={targetThemeId === null ? t('needTheme') : undefined}
        >
          <Icon name="plus" size={12} />
          {t('addQuestion')}
        </button>
      </div>

      {menu !== null && menuRow !== undefined ? (
        <div
          ref={menuRef}
          className={styles.menu}
          role="menu"
          aria-label={t('treeMenu')}
          style={{ left: menu.x, top: menu.y }}
        >
          {menuRow.node.kind === 'round' || menuRow.node.kind === 'theme' ? (
            <button
              type="button"
              role="menuitem"
              className={styles.menuItem}
              onClick={() => setRenamingId(menu.id)}
            >
              {t('rename')}
            </button>
          ) : null}
          {menuRow.node.kind === 'round' ? (
            <button
              type="button"
              role="menuitem"
              className={styles.menuItem}
              onClick={() => void addTheme(menu.id)}
            >
              <Icon name="plus" size={12} />
              {t('addTheme')}
            </button>
          ) : null}
          {menuRow.node.kind === 'theme' ? (
            <button
              type="button"
              role="menuitem"
              className={styles.menuItem}
              onClick={() => void addQuestion(menu.id)}
            >
              <Icon name="plus" size={12} />
              {t('addQuestion')}
            </button>
          ) : null}
          {menuRow.node.kind === 'question' ? (
            <button
              type="button"
              role="menuitem"
              className={styles.menuItem}
              onClick={() => void duplicate(menu.id)}
            >
              {t('duplicate')}
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            className={styles.menuItem}
            disabled={menuRow.index === 0}
            onClick={() => void move(menu.id, -1)}
          >
            {t('moveUp')}
          </button>
          <button
            type="button"
            role="menuitem"
            className={styles.menuItem}
            disabled={menuRow.index >= menuRow.siblings - 1}
            onClick={() => void move(menu.id, 1)}
          >
            {t('moveDown')}
          </button>
          <button
            type="button"
            role="menuitem"
            className={`${styles.menuItem} ${styles.menuDanger}`}
            onClick={() => requestDelete(menu.id)}
          >
            {t('remove')}
          </button>
        </div>
      ) : null}

      {confirmRow !== undefined ? (
        <div
          className={styles.overlay}
          role="presentation"
          onClick={() => setConfirmId(null)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setConfirmId(null);
            }
          }}
        >
          <div
            className={styles.dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="tree-delete-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div id="tree-delete-title" className={styles.dialogTitle}>
              {t('deleteTitle')}
            </div>
            <p className={styles.dialogBody}>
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
            <div className={styles.dialogActions}>
              <button
                type="button"
                className={ui.btnSmall}
                autoFocus
                onClick={() => setConfirmId(null)}
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                className={`${ui.btnSmall} ${ui.btnDanger}`}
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
