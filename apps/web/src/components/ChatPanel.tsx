import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import type { JournalEntry, TreeNode } from '@siqraft/core';
import { opNameFromToolName } from '@siqraft/protocol';

import { useT } from '../i18n/index.js';
import type { SelectedNode } from '../store/nodes.js';
import ui from '../styles/ui.module.css';
import { buildIndex, type TreeRow } from '../tree/model.js';
import { Icon } from './Icon.js';
import { Markdown } from '../chat/markdown.js';
import { useChatState, type ChatStore } from '../chat/chat-store.js';
import type {
  ChatItem,
  ChatNodeRef,
  PlanChatItem,
  PlanStatus,
  ToolChatItem,
  ToolStatus,
} from '../chat/types.js';
import styles from './ChatPanel.module.css';

export interface ChatPanelProps {
  readonly open: boolean;
  readonly node: SelectedNode | null;
  readonly onToggle: () => void;
  readonly store: ChatStore;
  readonly docId: string | null;
  readonly tree: TreeNode | null;
  readonly history: readonly JournalEntry[];
  readonly onSelectNode: (id: string) => void;
  readonly onRevertTurn: (group: string) => Promise<boolean>;
}

function nodeLabel(index: ReturnType<typeof buildIndex>, row: TreeRow): string {
  const parts = [row.node.title];
  let parentId = row.parentId;
  while (parentId !== null) {
    const parent = index.byId.get(parentId);
    if (parent === undefined) {
      break;
    }
    if (parent.node.kind !== 'package') {
      parts.unshift(parent.node.title);
    }
    parentId = parent.parentId;
  }
  return parts.join(' / ');
}

function findRow(
  index: ReturnType<typeof buildIndex>,
  target: ChatNodeRef | null,
): TreeRow | undefined {
  if (target === null) {
    return undefined;
  }
  if (target.id !== undefined) {
    return index.byId.get(target.id);
  }
  return target.path === undefined ? undefined : index.byPath.get(target.path);
}

function planIcon(status: PlanStatus): 'check' | 'clock' | 'x' | 'list' {
  switch (status) {
    case 'completed':
      return 'check';
    case 'in_progress':
      return 'clock';
    case 'cancelled':
      return 'x';
    case 'pending':
      return 'list';
  }
}

function toolStatusClass(status: ToolStatus): string {
  switch (status) {
    case 'completed':
      return styles.toolDone ?? '';
    case 'failed':
      return styles.toolFailed ?? '';
    case 'in_progress':
      return styles.toolActive ?? '';
    case 'pending':
      return styles.toolPending ?? '';
  }
}

function toolStatusIcon(status: ToolStatus): 'check' | 'alertCircle' | 'clock' {
  switch (status) {
    case 'completed':
      return 'check';
    case 'failed':
      return 'alertCircle';
    case 'in_progress':
    case 'pending':
      return 'clock';
  }
}

/** Prompt text as AgentManager stores it in the journal group label. */
function turnLabel(text: string): string {
  return text.trim().slice(0, 120);
}

/**
 * Links user messages to completed agent turns by their prompt label. The
 * journal keeps the group when a turn is reverted, so the UI owns that state.
 */
function turnGroups(
  items: readonly ChatItem[],
  history: readonly JournalEntry[],
): ReadonlyMap<number, string> {
  const byLabel = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const entry of history) {
    if (!entry.author.startsWith('agent:') || entry.label === undefined || seen.has(entry.group)) {
      continue;
    }
    seen.add(entry.group);
    const group = entry.label;
    const list = byLabel.get(group);
    if (list === undefined) {
      byLabel.set(group, [entry.group]);
    } else {
      list.push(entry.group);
    }
  }

  const used = new Set<string>();
  const links = new Map<number, string>();
  items.forEach((item, index) => {
    if (item.kind !== 'user') {
      return;
    }
    const candidates = byLabel.get(turnLabel(item.text));
    const group = candidates?.find((candidate) => !used.has(candidate));
    if (group !== undefined) {
      used.add(group);
      links.set(index, group);
    }
  });
  return links;
}

function PlanCard({ item }: { readonly item: PlanChatItem }) {
  const { t } = useT();
  return (
    <div className={styles.plan}>
      <div className={styles.planHead}>
        <Icon name="list" size={12} />
        {t('chatPlanTitle')}
      </div>
      <ol className={styles.planList}>
        {item.entries.map((entry, index) => (
          <li key={index} className={`${styles.planItem} ${styles[`plan_${entry.status}`] ?? ''}`}>
            <span className={styles.planStatus}>
              <Icon name={planIcon(entry.status)} size={12} />
            </span>
            <span>{entry.content}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

interface ToolCardProps {
  readonly item: ToolChatItem;
  readonly index: ReturnType<typeof buildIndex>;
  readonly onSelectNode: (id: string) => void;
}

function ToolCard({ item, index, onSelectNode }: ToolCardProps) {
  const { t } = useT();
  const row = findRow(index, item.target);
  const label =
    row === undefined
      ? (item.target?.path ?? item.target?.id ?? item.input)
      : nodeLabel(index, row);
  const statusLabel = t(
    item.status === 'completed'
      ? 'chatToolDone'
      : item.status === 'failed'
        ? 'chatToolFailed'
        : item.status === 'in_progress'
          ? 'chatToolRunning'
          : 'chatToolPending',
  );

  return (
    <div className={`${styles.tool} ${toolStatusClass(item.status)}`}>
      <span className={styles.toolIcon}>
        <Icon name="layers" size={12} />
      </span>
      <span className={styles.toolName}>{opNameFromToolName(item.name)}</span>
      {label === null ? null : row === undefined ? (
        <span className={styles.toolArg}>→ {label}</span>
      ) : (
        <button
          type="button"
          className={styles.toolArgButton}
          onClick={() => onSelectNode(row.node.id)}
          title={t('chatOpenNode')}
        >
          → {label}
        </button>
      )}
      <span className={styles.toolStatus} title={statusLabel}>
        <Icon name={toolStatusIcon(item.status)} size={12} />
      </span>
    </div>
  );
}

function MessageItem({
  item,
  index,
  onSelectNode,
  agentName,
}: {
  readonly item: ChatItem;
  readonly index: ReturnType<typeof buildIndex>;
  readonly onSelectNode: (id: string) => void;
  readonly agentName: string;
}) {
  const { t } = useT();

  switch (item.kind) {
    case 'user':
      return (
        <div className={`${styles.msg} ${styles.userMsg}`}>
          <div className={styles.who}>{t('chatYou')}</div>
          <div className={`${styles.bubble} ${styles.userBubble}`}>{item.text}</div>
        </div>
      );
    case 'agent':
      return (
        <div className={styles.msg}>
          <div className={styles.who}>
            <Icon name="sparkle" size={12} />
            {agentName}
          </div>
          <div className={styles.bubble}>
            <Markdown text={item.text} />
          </div>
        </div>
      );
    case 'thought':
      return (
        <details className={styles.thought}>
          <summary>{t('chatThought')}</summary>
          <div className={styles.thoughtText}>{item.text}</div>
        </details>
      );
    case 'plan':
      return <PlanCard item={item} />;
    case 'tool':
      return <ToolCard item={item} index={index} onSelectNode={onSelectNode} />;
    case 'notice':
      return (
        <div className={styles.notice} role="status">
          <Icon name="info" size={12} />
          {t(item.text)}
        </div>
      );
  }
}

export function ChatPanel({
  open,
  node,
  onToggle,
  store,
  docId,
  tree,
  history,
  onSelectNode,
  onRevertTurn,
}: ChatPanelProps) {
  const { t, lang } = useT();
  const state = useChatState(store);
  const [draft, setDraft] = useState('');
  const [reverting, setReverting] = useState<string | null>(null);
  const [reverted, setReverted] = useState<ReadonlySet<string>>(() => new Set());
  const index = useMemo(() => buildIndex(tree), [tree]);
  const profile = state.profiles.find((candidate) => candidate.id === state.selectedProfileId);
  const canStart = docId !== null && profile !== undefined && profile.installed;
  const turns = useMemo(() => turnGroups(state.items, history), [history, state.items]);
  const currentTurn = state.status === 'thinking' ? [...turns.values()].at(-1) : undefined;
  const turnEnds = useMemo(() => {
    const ends = new Map<number, string>();
    for (const [start, group] of turns) {
      let end = state.items.length - 1;
      for (let next = start + 1; next < state.items.length; next += 1) {
        if (state.items[next]?.kind === 'user') {
          end = next - 1;
          break;
        }
      }
      ends.set(end, group);
    }
    return ends;
  }, [state.items, turns]);

  const revertTurn = async (group: string): Promise<void> => {
    if (reverting !== null || reverted.has(group)) {
      return;
    }
    setReverting(group);
    const ok = await onRevertTurn(group);
    setReverting(null);
    if (ok) {
      setReverted((current) => new Set(current).add(group));
    }
  };

  useEffect(() => {
    void store.loadProfiles();
  }, [store]);

  const submit = useCallback((): void => {
    const text = draft;
    setDraft('');
    void store.send(text);
  }, [draft, store]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && store.getState().status === 'thinking') {
        event.preventDefault();
        void store.cancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, store]);

  if (!open) {
    return (
      <aside className={`${ui.pane} ${styles.chat} ${styles.chatCollapsed}`}>
        <div className={styles.rail}>
          <button
            type="button"
            className={ui.iconBtn}
            onClick={onToggle}
            title={t('expand')}
            aria-label={t('expand')}
          >
            <Icon name="chat" size={15} />
          </button>
          <span className={styles.railLabel}>{t('chat')}</span>
        </div>
      </aside>
    );
  }

  const installHint =
    profile !== undefined && !profile.installed && !state.unavailable
      ? lang === 'ru'
        ? profile.install.ru
        : profile.install.en
      : null;

  return (
    <aside className={`${ui.pane} ${styles.chat}`}>
      <div className={styles.head}>
        <div className={styles.grow}>
          <div className={styles.agent}>
            <Icon name="sparkle" size={15} />
            <select
              className={styles.agentSelect}
              value={state.selectedProfileId ?? ''}
              disabled={state.unavailable || !state.profilesLoaded || state.profiles.length === 0}
              onChange={(event) => store.selectProfile(event.target.value)}
              aria-label={t('agent')}
            >
              {state.profiles.length === 0 ? (
                <option value="">
                  {state.profilesLoaded ? t('chatNoProfiles') : t('chatLoading')}
                </option>
              ) : (
                state.profiles.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.installed
                      ? candidate.title
                      : `${candidate.title} · ${t('chatNotInstalled')}`}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {state.sessionId === null ? null : (
          <span className={styles.connected} title={t('chatConnected')}>
            <span className={styles.connectedDot} />
          </span>
        )}

        <button
          type="button"
          className={ui.iconBtn}
          onClick={() => void store.newChat(docId)}
          disabled={!canStart || state.status === 'starting' || state.status === 'thinking'}
          title={t('chatNew')}
          aria-label={t('chatNew')}
        >
          <Icon name="plus" size={15} />
        </button>
        <button
          type="button"
          className={`${ui.iconBtn} ${styles.stop}`}
          onClick={() => void store.cancel()}
          disabled={state.status !== 'thinking'}
          title={t('chatCancel')}
          aria-label={t('chatCancel')}
        >
          <Icon name="stop" size={14} />
        </button>
        <button
          type="button"
          className={ui.iconBtn}
          onClick={onToggle}
          title={t('collapse')}
          aria-label={t('collapse')}
        >
          <Icon name="x" size={15} />
        </button>
      </div>

      {installHint === null ? null : (
        <div className={styles.installHint} role="note">
          <Icon name="info" size={13} />
          <span>{installHint}</span>
        </div>
      )}

      {state.error === null ? null : (
        <div className={styles.error} role="alert">
          <Icon name="alertCircle" size={13} />
          <span>
            {t(state.error.text)}
            {state.error.detail === null ? '' : `: ${state.error.detail}`}
          </span>
        </div>
      )}

      <div className={styles.messages}>
        {state.unavailable ? (
          <div className={styles.placeholder}>
            <div className={styles.placeholderLogo}>
              <Icon name="sparkle" size={18} />
            </div>
            <div className={styles.placeholderTitle}>{t('chatInProcessTitle')}</div>
            <div className={styles.placeholderText}>{t('chatInProcess')}</div>
          </div>
        ) : state.items.length === 0 ? (
          <div className={styles.placeholder}>
            <div className={styles.placeholderLogo}>
              <Icon name="sparkle" size={18} />
            </div>
            <div className={styles.placeholderTitle}>{profile?.title ?? t('agent')}</div>
            <div className={styles.placeholderText}>
              {profile === undefined || profile.installed
                ? t('chatEmpty')
                : t('chatProfileNotInstalled')}
            </div>
          </div>
        ) : (
          state.items.map((item, itemIndex) => {
            const group = turnEnds.get(itemIndex);
            const done = group !== undefined && reverted.has(group);
            return (
              <Fragment key={item.id}>
                <MessageItem
                  item={item}
                  index={index}
                  onSelectNode={onSelectNode}
                  agentName={profile?.title ?? t('agent')}
                />
                {group === undefined || group === currentTurn ? null : (
                  <div className={styles.turnRevert}>
                    <button
                      type="button"
                      className={`${ui.btnSmall} ${ui.btnGhost}`}
                      disabled={reverting === group || done}
                      onClick={() => void revertTurn(group)}
                      data-testid={`chat-revert-${group}`}
                    >
                      <Icon name="undo" size={12} />
                      {done ? t('historyReverted') : t('historyRevertTurn')}
                    </button>
                  </div>
                )}
              </Fragment>
            );
          })
        )}

        {state.status === 'starting' ? (
          <div className={styles.thinking} role="status">
            <span className={styles.dots} />
            {t('chatStarting')}
          </div>
        ) : null}

        {state.status === 'thinking' ? (
          <div className={styles.thinking} role="status">
            <span className={styles.dots} />
            {t('chatThinking')}
          </div>
        ) : null}
      </div>

      <div className={styles.foot}>
        <div className={styles.tasks} aria-label={t('quickTasks')}>
          <button
            type="button"
            className={ui.chip}
            disabled={state.sessionId === null || state.status === 'thinking'}
            onClick={() => setDraft(t('qtTheme'))}
          >
            {t('qtTheme')}
          </button>
          <button
            type="button"
            className={ui.chip}
            disabled={state.sessionId === null || state.status === 'thinking'}
            onClick={() => setDraft(t('qtFacts'))}
          >
            {t('qtFacts')}
          </button>
          <button
            type="button"
            className={`${ui.chip} ${styles.multiTask}`}
            disabled={state.sessionId === null || state.status === 'thinking'}
            onClick={() => setDraft(t('qtDupes'))}
          >
            {t('qtDupes')}
          </button>
        </div>

        <div className={styles.composer}>
          <div className={styles.composerRow}>
            <textarea
              value={draft}
              placeholder={t('composerPlaceholder')}
              disabled={
                state.unavailable || state.sessionId === null || state.status === 'thinking'
              }
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  submit();
                }
              }}
              aria-label={t('composerPlaceholder')}
            />
            <button
              type="button"
              className={styles.send}
              onClick={submit}
              disabled={
                state.unavailable ||
                state.sessionId === null ||
                state.status === 'thinking' ||
                draft.trim() === ''
              }
              title={t('send')}
              aria-label={t('send')}
            >
              <Icon name="send" size={14} />
            </button>
          </div>
          <div className={styles.composerTools}>
            <span className={`${ui.chipAccent} ${styles.mention}`}>
              <Icon name="list" size={10} />@
              {node === null || node.title === '' ? t('chat') : node.title}
            </span>
            <span className={styles.mentionHint}>{t('mention')} · @</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
