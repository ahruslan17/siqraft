import { useMemo, useRef, useState } from 'react';
import type { JournalEntry } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import { Icon } from '../components/Icon.js';
import { useT } from '../i18n/index.js';
import ui from '../styles/ui.module.css';
import styles from './HistoryPanel.module.css';
import {
  agentName,
  changeSummary,
  changedLabels,
  groupHistory,
  opTitleKey,
  refNodeId,
  type HistoryGroup,
} from './model.js';

export interface HistoryPanelProps {
  readonly pkg: PackageJson;
  readonly history: readonly JournalEntry[];
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
  readonly onRevertGroup: (group: string) => Promise<boolean>;
}

interface FilterOption {
  readonly key: string;
  readonly label: string;
  readonly test: (group: HistoryGroup) => boolean;
}

function firstNodeId(pkg: PackageJson, group: HistoryGroup): string | null {
  for (const entry of group.entries) {
    for (const ref of entry.changed) {
      const id = refNodeId(pkg, ref);
      if (id !== undefined) {
        return id;
      }
    }
  }
  return null;
}

function authorLabel(author: string, user: string): string {
  return author === 'user' ? user : author === 'cli' ? 'CLI' : agentName(author);
}

type Translate = ReturnType<typeof useT>['t'];

function entryTitle(t: Translate, entry: JournalEntry): string {
  const key = opTitleKey(entry.call.op);
  return key === null ? entry.call.op : t(key);
}

function entryLine(t: Translate, pkg: PackageJson, entry: JournalEntry): string {
  const labels = changedLabels(pkg, entry);
  const title = entryTitle(t, entry);
  return labels.length === 0 ? title : `${title} · ${labels.join(', ')}`;
}

export function HistoryPanel({
  pkg,
  history,
  selectedId,
  onSelect,
  onRevertGroup,
}: HistoryPanelProps) {
  const { t, lang } = useT();
  const [filter, setFilter] = useState('all');
  const [reverted, setReverted] = useState<ReadonlySet<string>>(() => new Set());
  const [pending, setPending] = useState<string | null>(null);
  const times = useRef(new Map<number, string>());
  const groups = useMemo(() => groupHistory(history), [history]);
  const filters = useMemo<readonly FilterOption[]>(() => {
    const agents = [
      ...new Set(groups.filter((group) => group.kind === 'agent').map((group) => group.author)),
    ];
    return [
      { key: 'all', label: t('historyAllAuthors'), test: () => true },
      ...agents.map((author) => ({
        key: `agent:${author}`,
        label: agentName(author),
        test: (group: HistoryGroup) => group.author === author,
      })),
      { key: 'cli', label: 'CLI', test: (group: HistoryGroup) => group.kind === 'cli' },
    ];
  }, [groups, t]);
  const visible = useMemo(() => {
    const selected = filters.find((option) => option.key === filter) ?? filters[0];
    return selected === undefined ? groups : groups.filter(selected.test);
  }, [filter, filters, groups]);

  const timeOf = (seq: number): string => {
    const known = times.current.get(seq);
    if (known !== undefined) {
      return known;
    }
    const formatted = new Date().toLocaleTimeString(lang === 'ru' ? 'ru-RU' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
    times.current.set(seq, formatted);
    return formatted;
  };

  const revert = async (group: HistoryGroup): Promise<void> => {
    if (pending !== null || reverted.has(group.id)) {
      return;
    }
    setPending(group.id);
    const ok = await onRevertGroup(group.id);
    setPending(null);
    if (ok) {
      setReverted((current) => new Set(current).add(group.id));
    }
  };

  const date = new Date().toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US');

  return (
    <section className={`${ui.pane} ${styles.pane}`} data-testid="history-panel">
      <div className={ui.paneHead}>
        <div className={styles.heading}>
          <Icon name="clock" size={15} />
          <span className={styles.title}>{t('historyTitle')}</span>
          <span className={styles.date}>{date}</span>
        </div>
        <div className={ui.seg} role="group" aria-label={t('historyFilter')}>
          {filters.map((option) => (
            <button
              key={option.key}
              type="button"
              className={filter === option.key ? ui.isActive : ''}
              aria-pressed={filter === option.key}
              onClick={() => setFilter(option.key)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.body}>
        {visible.length === 0 ? (
          <p className={styles.empty}>{t('historyEmpty')}</p>
        ) : (
          <div className={styles.list} role="list">
            {visible.map((group) => {
              const selectable = firstNodeId(pkg, group);
              const isSelected =
                selectable !== null &&
                (selectable === selectedId ||
                  group.entries.some((entry) =>
                    entry.changed.some((ref) => refNodeId(pkg, ref) === selectedId),
                  ));
              const isAgent = group.kind === 'agent';
              const first = group.entries[0];
              const title =
                first === undefined
                  ? ''
                  : isAgent && group.label !== undefined
                    ? t('historyAgentTurnLabel', { label: group.label })
                    : group.entries.length > 1
                      ? isAgent
                        ? t('historyAgentTurn')
                        : t('historyGroup', { count: group.entries.length })
                      : entryTitle(t, first);
              const labels = first === undefined ? [] : changedLabels(pkg, first);
              const summary = first === undefined ? null : changeSummary(first);
              const nodeLine = group.entries.length === 1 ? labels.join(', ') : '';
              const detail =
                group.entries.length > 1
                  ? t('historyChanges', { count: group.entries.length })
                  : (summary ?? t('historyChanges', { count: 1 }));
              const isReverted = reverted.has(group.id);
              const select = (): void => {
                if (selectable !== null) {
                  onSelect(selectable);
                }
              };
              return (
                <article
                  key={group.id}
                  className={`${styles.row} ${isAgent ? styles.rowAgent : ''} ${
                    isSelected ? styles.rowSelected : ''
                  }`}
                  role="listitem"
                  data-testid={`history-group-${group.id}`}
                >
                  <span className={styles.time}>{timeOf(group.lastSeq)}</span>
                  <div
                    className={styles.main}
                    role="button"
                    tabIndex={0}
                    aria-label={title}
                    onClick={select}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        select();
                      }
                    }}
                  >
                    <span className={`${styles.who} ${styles[group.kind]}`}>
                      {authorLabel(group.author, t('historyUser'))}
                    </span>
                    <span className={styles.text}>
                      <span className={styles.entryTitle}>{title}</span>
                      {group.entries.length > 1 ? (
                        <ul className={styles.ops}>
                          {group.entries.map((entry) => (
                            <li key={entry.seq}>
                              <span className={styles.dot}>·</span>
                              <span>{entryLine(t, pkg, entry)}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <>
                          {nodeLine === '' ? null : <span className={styles.sub}>{nodeLine}</span>}
                          <span className={styles.sub}>{detail}</span>
                        </>
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`${ui.btnSmall} ${ui.btnGhost}`}
                    disabled={isReverted || pending === group.id}
                    onClick={() => void revert(group)}
                    data-testid={`history-revert-${group.id}`}
                  >
                    <Icon name="undo" size={12} />
                    {isReverted
                      ? t('historyReverted')
                      : isAgent
                        ? t('historyRevertTurn')
                        : t('historyRevert')}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <div className={styles.footer}>
        <div className={ui.hint}>
          <Icon name="info" size={14} />
          <span>{t('historyHint')}</span>
        </div>
      </div>
    </section>
  );
}
