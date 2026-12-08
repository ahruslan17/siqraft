import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MEDIA_CATEGORIES,
  MEDIA_QUALITY_EXTENSIONS,
  type Issue,
  type MediaCategory,
  type OpCall,
} from '@siqraft/core';
import type { MediaListItem } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import { bytesToBase64 } from '../backend/base64.js';
import type { UiBackend } from '../backend/types.js';
import { Icon, type IconName } from '../components/Icon.js';
import { useT, type MessageKey } from '../i18n/index.js';
import ui from '../styles/ui.module.css';
import {
  categoryForFile,
  collectMediaReferences,
  formatBytes,
  referenceKey,
} from './media-utils.js';
import { MediaPreview } from './MediaPreview.js';
import styles from './MediaPanel.module.css';

type Filter = 'all' | 'unused' | 'missing';

interface PanelItem {
  readonly category: MediaCategory;
  readonly name: string;
  readonly size: number;
  readonly usedBy: readonly string[];
  readonly missing: boolean;
}

export interface MediaPanelProps {
  readonly backend: UiBackend;
  readonly docId: string;
  readonly snapshot: PackageJson;
  readonly issues: readonly Issue[];
  readonly seq: number;
  readonly onApply: (call: OpCall, group?: string) => Promise<boolean>;
}

const CATEGORY_LABEL: Record<MediaCategory, MessageKey> = {
  Images: 'image',
  Audio: 'sound',
  Video: 'video',
  Html: 'html',
};

const CATEGORY_ICON: Record<MediaCategory, IconName> = {
  Images: 'image',
  Audio: 'sound',
  Video: 'video',
  Html: 'globe',
};

const CATEGORY_ORDER = new Map<MediaCategory, number>(
  MEDIA_CATEGORIES.map((category, index) => [category, index]),
);

function sortItems(items: readonly PanelItem[]): PanelItem[] {
  return [...items].sort((left, right) => {
    const byCategory =
      (CATEGORY_ORDER.get(left.category) ?? 0) - (CATEGORY_ORDER.get(right.category) ?? 0);
    return byCategory === 0 ? left.name.localeCompare(right.name) : byCategory;
  });
}

/** "Praha · 300" from a canonical question path; the package logo is reported as "". */
function usageLabel(path: string, pkg: PackageJson, t: ReturnType<typeof useT>['t']): string {
  if (path === '') {
    return t('mediaPackageLogo');
  }
  const match = /^r(\d+)\.t(\d+)\.q(\d+)$/u.exec(path);
  if (match === null) {
    return path;
  }
  const round = pkg.rounds[Number(match[1]) - 1];
  const theme = round?.themes[Number(match[2]) - 1];
  const question = theme?.questions[Number(match[3]) - 1];
  if (theme === undefined || question === undefined) {
    return path;
  }
  return `${theme.name} · ${question.price}`;
}

function usageText(item: PanelItem, pkg: PackageJson, t: ReturnType<typeof useT>['t']): string {
  if (item.missing) {
    return t('mediaMissingHint');
  }
  if (item.usedBy.length === 0) {
    return t('mediaUnusedHint');
  }
  const first = item.usedBy[0] ?? '';
  const extra = item.usedBy.length - 1;
  return extra > 0 ? `${usageLabel(first, pkg, t)} +${extra}` : usageLabel(first, pkg, t);
}

/** Media list and previews for screen 04 of the D00 mockup. */
export function MediaPanel({ backend, docId, snapshot, issues, seq, onApply }: MediaPanelProps) {
  const { t, lang } = useT();
  const [stored, setStored] = useState<readonly MediaListItem[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const result = await backend['doc.query']({
        docId,
        call: { query: 'media.list', params: {} },
      });
      setStored(result as MediaListItem[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [backend, docId]);

  useEffect(() => {
    void load();
  }, [load, seq]);

  const items = useMemo((): PanelItem[] => {
    const storedKeys = new Set(stored.map((item) => referenceKey(item.category, item.name)));
    const referenced = collectMediaReferences(snapshot);

    const present = stored.map((item): PanelItem => ({
      category: item.category,
      name: item.name,
      size: item.size,
      usedBy: item.usedBy,
      missing: false,
    }));

    const absent: PanelItem[] = [];
    for (const [key, reference] of referenced) {
      if (storedKeys.has(key)) {
        continue;
      }
      absent.push({
        category: reference.category,
        name: reference.name,
        size: 0,
        usedBy: reference.paths,
        missing: true,
      });
    }

    return sortItems([...present, ...absent]);
  }, [stored, snapshot]);

  const counts = useMemo(() => {
    let unused = 0;
    let missing = 0;
    for (const item of items) {
      if (item.missing) {
        missing += 1;
      } else if (item.usedBy.length === 0) {
        unused += 1;
      }
    }
    return { all: items.length, unused, missing };
  }, [items]);

  const visible = items.filter((item) => {
    if (filter === 'unused') {
      return !item.missing && item.usedBy.length === 0;
    }
    if (filter === 'missing') {
      return item.missing;
    }
    return true;
  });

  const totalSize = items.reduce((sum, item) => sum + item.size, 0);
  const missingIssues = issues.filter((issue) => issue.code === 'media.missing').length;
  const accept = [
    ...new Set(MEDIA_CATEGORIES.flatMap((category) => MEDIA_QUALITY_EXTENSIONS[category])),
  ].join(',');

  const addFiles = async (files: readonly File[]): Promise<void> => {
    if (files.length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    let added = 0;
    for (const file of files) {
      const category = categoryForFile(file);
      if (category === undefined) {
        setError(t('mediaUnsupported', { name: file.name }));
        continue;
      }
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        await backend['media.add']({
          docId,
          category,
          name: file.name,
          base64: bytesToBase64(bytes),
        });
        added += 1;
      } catch (cause) {
        setError(
          t('mediaAddFailed', {
            name: file.name,
            message: cause instanceof Error ? cause.message : String(cause),
          }),
        );
      }
    }
    setBusy(false);
    if (added > 0) {
      await load();
    }
  };

  const startRename = (item: PanelItem): void => {
    setEditing(referenceKey(item.category, item.name));
    setDraftName(item.name);
  };

  const commitRename = async (item: PanelItem): Promise<void> => {
    const key = referenceKey(item.category, item.name);
    if (editing !== key) {
      return;
    }
    setEditing(null);
    const newName = draftName.trim();
    if (newName === '' || newName === item.name) {
      return;
    }
    setBusy(true);
    const applied = await onApply(
      {
        op: 'media.rename',
        params: { category: item.category, name: item.name, newName },
      },
      `media:${key}`,
    );
    setBusy(false);
    if (applied) {
      await load();
    }
  };

  const removeItem = async (item: PanelItem): Promise<void> => {
    if (item.usedBy.length > 0) {
      return;
    }
    setBusy(true);
    const applied = await onApply(
      { op: 'media.remove', params: { category: item.category, name: item.name } },
      `media:${referenceKey(item.category, item.name)}`,
    );
    setBusy(false);
    if (applied) {
      await load();
    }
  };

  const filters: readonly { key: Filter; label: string; count: number }[] = [
    { key: 'all', label: t('mediaAll'), count: counts.all },
    { key: 'unused', label: t('mediaUnused'), count: counts.unused },
    { key: 'missing', label: t('mediaMissing'), count: counts.missing },
  ];

  return (
    <main className={styles.main} data-testid="media-panel">
      <div className={styles.head}>
        <div className={styles.title}>
          <Icon name="image" size={15} />
          {t('mediaTitle')}
          <span className={styles.dim}>
            {t('mediaCount', {
              count: counts.all,
              size: formatBytes(totalSize, lang),
            })}
          </span>
        </div>
        <div className={styles.headActions}>
          <button
            type="button"
            className={ui.btnSmall}
            data-testid="media-add-file"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
          >
            <Icon name="plus" size={12} />
            {t('addFile')}
          </button>
        </div>
      </div>

      <div className={styles.body}>
        <div className={styles.filters}>
          {filters.map((item) => (
            <button
              key={item.key}
              type="button"
              className={filter === item.key ? `${ui.btnSmall} ${ui.btnPrimary}` : ui.btnSmall}
              data-testid={`media-filter-${item.key}`}
              onClick={() => setFilter(item.key)}
            >
              {item.label} <span className={styles.count}>{item.count}</span>
            </button>
          ))}
        </div>

        {error !== null ? (
          <div className={styles.error} role="alert">
            <Icon name="alertCircle" size={13} />
            {error}
          </div>
        ) : null}

        {visible.length === 0 ? (
          <div className={styles.empty}>{t('mediaEmpty')}</div>
        ) : (
          <div className={styles.grid}>
            {visible.map((item) => {
              const key = referenceKey(item.category, item.name);
              const unused = !item.missing && item.usedBy.length === 0;
              const tagClass = item.missing
                ? `${styles.tag} ${styles.tagDanger}`
                : unused
                  ? `${styles.tag} ${styles.tagWarn}`
                  : styles.tag;
              return (
                <article
                  key={key}
                  className={item.missing ? `${styles.card} ${styles.missingCard}` : styles.card}
                  data-testid={`media-card-${item.category}-${item.name}`}
                >
                  <div className={styles.preview}>
                    <span className={tagClass}>
                      {item.missing
                        ? t('mediaMissingHint')
                        : unused
                          ? t('mediaUnusedHint')
                          : t(CATEGORY_LABEL[item.category])}
                    </span>
                    {item.missing ? (
                      <span className={styles.missingIcon}>
                        <Icon name={CATEGORY_ICON[item.category]} size={26} />
                      </span>
                    ) : (
                      <MediaPreview
                        backend={backend}
                        docId={docId}
                        category={item.category}
                        name={item.name}
                        variant="thumb"
                        missingLabel={t('mediaMissingHint')}
                        testId={`media-preview-${item.category}-${item.name}`}
                      />
                    )}
                  </div>
                  <div className={styles.meta}>
                    {editing === key ? (
                      <input
                        className={styles.renameInput}
                        value={draftName}
                        autoFocus
                        aria-label={t('rename')}
                        data-testid="media-rename-input"
                        onChange={(event) => setDraftName(event.target.value)}
                        onBlur={() => void commitRename(item)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.currentTarget.blur();
                          }
                          if (event.key === 'Escape') {
                            setEditing(null);
                          }
                        }}
                      />
                    ) : (
                      <span className={styles.name} title={item.name}>
                        {item.name}
                      </span>
                    )}
                    <span className={styles.use}>
                      {item.missing
                        ? `— · ${t('mediaMissingHint')}`
                        : `${formatBytes(item.size, lang)} · ${usageText(item, snapshot, t)}`}
                    </span>
                    {item.missing ? null : (
                      <div className={styles.actions}>
                        <button
                          type="button"
                          className={ui.iconBtn}
                          title={t('rename')}
                          aria-label={t('rename')}
                          data-testid={`media-rename-${item.category}-${item.name}`}
                          disabled={busy}
                          onClick={() => startRename(item)}
                        >
                          <Icon name="edit" size={12} />
                        </button>
                        <button
                          type="button"
                          className={ui.iconBtn}
                          title={
                            item.usedBy.length > 0
                              ? t('mediaDeleteBlocked', {
                                  where: item.usedBy
                                    .map((path) => usageLabel(path, snapshot, t))
                                    .join(', '),
                                })
                              : t('remove')
                          }
                          aria-label={t('remove')}
                          data-testid={`media-remove-${item.category}-${item.name}`}
                          disabled={busy || item.usedBy.length > 0}
                          onClick={() => void removeItem(item)}
                        >
                          <Icon name="x" size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {counts.missing > 0 || counts.unused > 0 || missingIssues > 0 ? (
          <div className={ui.hint} data-testid="media-hint">
            <Icon name="alertCircle" size={14} />
            <span>
              {t('mediaSummary', {
                missing: counts.missing,
                unused: counts.unused,
              })}
              {counts.missing > 0 ? ` ${t('mediaMissingWarning')}` : ''}
            </span>
          </div>
        ) : null}

        <div className={ui.hint}>
          <Icon name="info" size={14} />
          <span>{t('mediaLimitHint')}</span>
        </div>
      </div>

      <input
        ref={fileInput}
        type="file"
        multiple
        accept={accept}
        className={ui.visuallyHidden}
        data-testid="media-add-file-input"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void addFiles(files);
        }}
      />
    </main>
  );
}

export type { Filter as MediaFilter };
