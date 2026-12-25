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

  return (
    <div className={styles.empty}>
      <div className={styles.column}>
        <span className={styles.mark}>
          <Icon name="pack" size={28} />
        </span>
        <h1 className={styles.title}>{t('appName')}</h1>
        <p className={styles.lead}>{t('emptyLead')}</p>

        <div className={styles.actions}>
          <button type="button" className={ui.btnPrimary} onClick={onNew}>
            {t('newPack')}
          </button>
          {canOpenFile ? (
            <button type="button" className={ui.btnGhost} onClick={onOpenFile}>
              {t('openFile')}
            </button>
          ) : null}
        </div>

        <div className={styles.recent}>
          <div className={styles.recentHead}>{t('recent')}</div>
          {recents.length === 0 ? (
            <div className={styles.rowEmpty}>{t('recentEmpty')}</div>
          ) : (
            recents.map((recent) => (
              <div className={styles.row} key={`${recent.name}-${String(recent.openedAt)}`}>
                <span className={styles.rowName}>{recent.name}</span>
                <span className={styles.rowWhen}>{when(recent.openedAt, lang)}</span>
              </div>
            ))
          )}
        </div>

        <div className={styles.hint}>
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
