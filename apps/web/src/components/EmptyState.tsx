import { useRef } from 'react';

import type { Lang } from '../i18n/index.js';
import { useT } from '../i18n/index.js';
import type { RecentPack } from '../lib/recent.js';
import ui from '../styles/ui.module.css';
import { Icon } from './Icon.js';
import styles from './EmptyState.module.css';

export interface EmptyStateProps {
  readonly canOpenFile: boolean;
  readonly recents: readonly RecentPack[];
  readonly onNew: () => void;
  readonly onOpenFile: () => void;
}

export function EmptyState({ canOpenFile, recents, onNew, onOpenFile }: EmptyStateProps) {
  const { t, lang } = useT();
  const recentsRef = useRef<HTMLDivElement>(null);

  return (
    <div className={styles.empty}>
      <div className={styles.box}>
        <div className={styles.top}>
          <div className={styles.logo}>
            <Icon name="pack" size={24} />
          </div>
          <div>
            <h1 className={styles.title}>{t('emptyTitle')}</h1>
            <p className={styles.lead}>{t('emptyLead')}</p>
          </div>
        </div>

        <div className={styles.actions}>
          <button type="button" className={ui.btnPrimary} onClick={onNew}>
            <Icon name="plus" size={13} />
            {t('newPack')}
          </button>
          {canOpenFile ? (
            <button type="button" className={ui.btn} onClick={onOpenFile}>
              <Icon name="folder" size={13} />
              {t('openFile')}
            </button>
          ) : null}
          <button
            type="button"
            className={ui.btnGhost}
            onClick={() => recentsRef.current?.scrollIntoView({ block: 'nearest' })}
          >
            <Icon name="clock" size={13} />
            {t('recent')}
          </button>
        </div>

        <div className={styles.recent} ref={recentsRef}>
          <div className={styles.recentHead}>{t('recent')}</div>
          {recents.length === 0 ? (
            <div className={styles.rowEmpty}>{t('recentEmpty')}</div>
          ) : (
            recents.map((recent) => (
              <div className={styles.row} key={`${recent.name}-${String(recent.openedAt)}`}>
                <span className={styles.rowIcon}>
                  <Icon name="pack" size={16} />
                </span>
                <span className={styles.rowName}>{recent.name}</span>
                <span className={styles.rowWhen}>{when(recent.openedAt, lang)}</span>
              </div>
            ))
          )}
        </div>

        <div className={styles.hint}>
          <Icon name="info" size={13} />
          {canOpenFile ? t('emptyHint') : t('openRemoteHint')}
        </div>
      </div>
    </div>
  );
}

/** "вчера" / "3 days ago" via Intl, relative to the start of today. */
function when(openedAt: number, lang: Lang): string {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const opened = new Date(openedAt);
  opened.setHours(0, 0, 0, 0);
  const days = Math.round((startOfToday.getTime() - opened.getTime()) / 86_400_000);
  const formatter = new Intl.RelativeTimeFormat(lang === 'ru' ? 'ru' : 'en', {
    numeric: 'auto',
  });
  return formatter.format(-days, 'day');
}
