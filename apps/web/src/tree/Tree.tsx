import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { QuestionFlag } from '@siqraft/core';

import { useT } from '../i18n/index.js';
import type { MessageKey } from '../i18n/index.js';
import { Icon, type IconName } from '../components/Icon.js';
import styles from './TreePanel.module.css';
import { highlightParts, type IssueCount, type TreeIndex, type TreeRow } from './model.js';

export interface TreeProps {
  readonly rows: readonly TreeRow[];
  readonly index: TreeIndex;
  readonly selectedId: string | null;
  readonly collapsed: ReadonlySet<string>;
  readonly query: string;
  readonly counts: ReadonlyMap<string, IssueCount>;
  readonly agentChangedIds: ReadonlySet<string>;
  readonly renamingId: string | null;
  readonly onSelect: (id: string) => void;
  readonly onToggle: (id: string) => void;
  readonly onStartRename: (id: string) => void;
  readonly onCommitRename: (id: string, name: string) => void;
  readonly onCancelRename: () => void;
  readonly onDelete: (id: string) => void;
  readonly onContextMenu: (event: MouseEvent<HTMLElement>, id: string) => void;
}

const FLAG_ICON: Partial<Record<QuestionFlag, { icon: IconName; label: MessageKey }>> = {
  hasImage: { icon: 'image', label: 'image' },
  hasAudio: { icon: 'sound', label: 'sound' },
  hasVideo: { icon: 'video', label: 'video' },
  hasHtml: { icon: 'text', label: 'text' },
};

const TYPE_ICON: Record<string, IconName> = {
  stake: 'layers',
  stakeAll: 'layers',
  secret: 'lock',
  secretPublicPrice: 'lock',
  secretNoQuestion: 'lock',
  noRisk: 'shieldCheck',
  forAll: 'globe',
};

const TYPE_LABEL: Record<string, MessageKey> = {
  stake: 'typeStake',
  stakeAll: 'typeStakeAll',
  secret: 'typeSecret',
  secretPublicPrice: 'typeSecret',
  secretNoQuestion: 'typeSecret',
  noRisk: 'typeNoRisk',
  forAll: 'typeForAll',
};

function questionCount(row: TreeRow): number {
  if (row.node.kind === 'theme') {
    return row.node.children.length;
  }
  return row.node.children.reduce((total, theme) => total + theme.children.length, 0);
}

export function Tree({
  rows,
  index,
  selectedId,
  collapsed,
  query,
  counts,
  agentChangedIds,
  renamingId,
  onSelect,
  onToggle,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onDelete,
  onContextMenu,
}: TreeProps) {
  const { t } = useT();
  const refs = useRef(new Map<string, HTMLDivElement>());
  const selectedRow = selectedId === null ? undefined : index.byId.get(selectedId);
  const activeId = selectedRow?.node.id ?? rows[0]?.node.id ?? null;

  const focusRow = (id: string): void => {
    onSelect(id);
    refs.current.get(id)?.focus();
  };

  const move = (fromId: string, delta: number): void => {
    const current = rows.findIndex((row) => row.node.id === fromId);
    const nextIndex = current < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, current + delta));
    const next = rows[nextIndex];
    if (next !== undefined) {
      focusRow(next.node.id);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.target instanceof HTMLInputElement || activeId === null) {
      return;
    }

    const row = index.byId.get(activeId);
    if (row === undefined) {
      return;
    }

    const isContainer = row.node.children.length > 0;
    const isOpen = isContainer && !collapsed.has(row.node.id);

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(activeId, 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        move(activeId, -1);
        break;
      case 'ArrowRight':
        event.preventDefault();
        if (isContainer && !isOpen) {
          onToggle(row.node.id);
        } else {
          const first = row.node.children[0];
          if (first !== undefined) {
            focusRow(first.id);
          }
        }
        break;
      case 'ArrowLeft':
        event.preventDefault();
        if (row.node.kind === 'package') {
          break;
        }
        if (isOpen) {
          onToggle(row.node.id);
        } else if (row.parentId !== null && index.byId.has(row.parentId)) {
          focusRow(row.parentId);
        }
        break;
      case 'Home': {
        event.preventDefault();
        const first = rows[0];
        if (first !== undefined) {
          focusRow(first.node.id);
        }
        break;
      }
      case 'End': {
        event.preventDefault();
        const last = rows[rows.length - 1];
        if (last !== undefined) {
          focusRow(last.node.id);
        }
        break;
      }
      case 'Enter':
        if (row.node.kind === 'round' || row.node.kind === 'theme') {
          event.preventDefault();
          onStartRename(row.node.id);
        }
        break;
      case 'F2':
        if (row.node.kind === 'round' || row.node.kind === 'theme') {
          event.preventDefault();
          onStartRename(row.node.id);
        }
        break;
      case 'Delete':
        event.preventDefault();
        if (row.node.kind !== 'package') {
          onDelete(row.node.id);
        }
        break;
      default:
        break;
    }
  };

  return (
    <div className={styles.tree} role="tree" aria-label={t('treeLabel')} onKeyDown={handleKeyDown}>
      {rows.map((row) => {
        const { node } = row;
        const isContainer = node.children.length > 0;
        const isOpen = isContainer && !collapsed.has(node.id);
        const isSelected = node.id === activeId;
        const count = counts.get(node.path);
        const title = node.title;
        const childCount = questionCount(row);
        const hasFlags =
          node.kind === 'question' &&
          node.flags.some((flag) =>
            flag === 'special'
              ? node.type !== undefined &&
                TYPE_ICON[node.type] !== undefined &&
                TYPE_LABEL[node.type] !== undefined
              : FLAG_ICON[flag] !== undefined,
          );
        const hasBadges = agentChangedIds.has(node.id) || count !== undefined || hasFlags;

        return (
          <div
            key={node.id}
            ref={(element) => {
              if (element === null) {
                refs.current.delete(node.id);
              } else {
                refs.current.set(node.id, element);
              }
            }}
            role="treeitem"
            aria-level={row.level}
            aria-selected={isSelected}
            {...(isContainer ? { 'aria-expanded': isOpen } : {})}
            tabIndex={isSelected ? 0 : -1}
            data-node-id={node.id}
            data-kind={node.kind}
            data-testid={`tree-${node.kind}-${node.path}`}
            className={[
              styles.node,
              styles[
                `node${capitalize(node.kind)}` as
                  'nodePackage' | 'nodeRound' | 'nodeTheme' | 'nodeQuestion'
              ],
              isSelected ? styles.nodeSelected : '',
            ].join(' ')}
            onClick={() => onSelect(node.id)}
            onContextMenu={(event) => onContextMenu(event, node.id)}
          >
            {isContainer ? (
              <span
                className={isOpen ? `${styles.caret} ${styles.caretOpen}` : styles.caret}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggle(node.id);
                }}
                aria-hidden="true"
              >
                <Icon name="chevron" size={14} />
              </span>
            ) : (
              <span className={styles.caret} aria-hidden="true" />
            )}

            {node.kind === 'question' ? (
              <span
                className={
                  row.roundId !== null && index.byId.get(row.roundId)?.node.type === 'final'
                    ? `${styles.price} ${styles.priceFinal}`
                    : styles.price
                }
              >
                {row.roundId !== null && index.byId.get(row.roundId)?.node.type === 'final'
                  ? t('final')
                  : node.price}
              </span>
            ) : null}

            {renamingId === node.id ? (
              <RenameInput
                initial={node.title}
                onCommit={(name) => onCommitRename(node.id, name)}
                onCancel={onCancelRename}
              />
            ) : node.kind === 'question' && node.title === '' ? (
              <span className={`${styles.text} ${styles.placeholder}`} title={t('noQuestionText')}>
                {t('noQuestionText')}
              </span>
            ) : (
              <span className={styles.text} title={title}>
                {highlightParts(title, query).map((part, partIndex) =>
                  part.match ? (
                    <mark key={partIndex} className={styles.mark}>
                      {part.text}
                    </mark>
                  ) : (
                    <span key={partIndex}>{part.text}</span>
                  ),
                )}
              </span>
            )}

            {node.kind === 'round' ? (
              <>
                {childCount > 0 ? <span className={styles.count}>{childCount}</span> : null}
                {node.type === 'final' ? (
                  <span className={styles.finalBadge}>{t('final')}</span>
                ) : null}
              </>
            ) : null}

            {node.kind === 'theme' && childCount > 0 ? (
              <span className={styles.count}>{childCount}</span>
            ) : null}

            {hasBadges ? (
              <span className={styles.badges}>
                {agentChangedIds.has(node.id) ? (
                  <span
                    className={styles.agentBadge}
                    title={t('agentBadgeTitle')}
                    data-testid={`agent-badge-${node.path}`}
                  >
                    {t('agentBadge')}
                  </span>
                ) : null}

                {count !== undefined ? (
                  <span
                    className={
                      count.errors > 0
                        ? `${styles.issueCount} ${styles.issueError}`
                        : `${styles.issueCount} ${styles.issueWarn}`
                    }
                    title={t('issueBadge', { count: count.errors + count.warnings })}
                  >
                    {count.errors + count.warnings}
                  </span>
                ) : null}

                {node.kind === 'question'
                  ? node.flags.map((flag) => {
                      if (flag === 'special') {
                        const typeIcon = node.type === undefined ? undefined : TYPE_ICON[node.type];
                        const typeLabel =
                          node.type === undefined ? undefined : TYPE_LABEL[node.type];
                        return typeIcon === undefined || typeLabel === undefined ? null : (
                          <span key={flag} title={t(typeLabel)}>
                            <Icon name={typeIcon} size={14} />
                          </span>
                        );
                      }
                      const mapped = FLAG_ICON[flag];
                      return mapped === undefined ? null : (
                        <span key={flag} title={t(mapped.label)}>
                          <Icon name={mapped.icon} size={14} />
                        </span>
                      );
                    })
                  : null}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function capitalize(kind: string): string {
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

interface RenameInputProps {
  readonly initial: string;
  readonly onCommit: (name: string) => void;
  readonly onCancel: () => void;
}

function RenameInput({ initial, onCommit, onCancel }: RenameInputProps) {
  const [value, setValue] = useState(initial);
  const finished = useRef(false);

  useEffect(() => {
    finished.current = false;
  }, [initial]);

  const finish = (commit: boolean): void => {
    if (finished.current) {
      return;
    }
    finished.current = true;
    const next = value.trim();
    if (!commit || next === '' || next === initial) {
      onCancel();
      return;
    }
    onCommit(next);
  };

  return (
    <input
      className={styles.rename}
      value={value}
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onClick={(event) => event.stopPropagation()}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          finish(true);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          finish(false);
        }
      }}
    />
  );
}
