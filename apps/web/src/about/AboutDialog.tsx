import { useEffect, useState } from 'react';

import { Icon } from '../components/Icon.js';
import { useT } from '../i18n/index.js';
import { getDesktopApi, type DesktopAboutInfo } from '../lib/desktop.js';
import ui from '../styles/ui.module.css';
import styles from './AboutDialog.module.css';
import { APP_COMMIT, APP_VERSION, GITHUB_URL, ITCH_URL, THIRD_PARTY_HREF } from './info.js';

export interface AboutDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

/** About dialog shared by the Help menu and the header link (P05). */
export function AboutDialog({ open, onClose }: AboutDialogProps) {
  const { t } = useT();
  const desktop = getDesktopApi();
  const [info, setInfo] = useState<DesktopAboutInfo | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);

  useEffect(() => {
    if (!open) {
      setInfo(null);
      setLoadFailed(false);
      setActionFailed(false);
      return;
    }
    if (desktop === null) {
      return;
    }
    let active = true;
    desktop.aboutInfo().then(
      (value) => {
        if (active) {
          setInfo(value);
        }
      },
      () => {
        if (active) {
          setLoadFailed(true);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [open, desktop]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const version = info?.version ?? APP_VERSION;
  const commit = info?.commit ?? APP_COMMIT;
  const versions =
    commit === ''
      ? t('aboutVersion', { version })
      : `${t('aboutVersion', { version })} · ${t('aboutCommit', { commit })}`;

  const run = (action: () => Promise<void>): void => {
    action().catch(() => {
      setActionFailed(true);
    });
  };

  return (
    <div className={styles.overlay} role="presentation" onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.head}>
          <div className={styles.logo}>
            <Icon name="pack" size={20} />
          </div>
          <div className={styles.identity}>
            <h2 id="about-title" className={styles.title}>
              {t('appName')}
            </h2>
            <p className={styles.tagline}>{t('aboutDescription')}</p>
          </div>
          <button
            type="button"
            className={styles.close}
            onClick={onClose}
            title={t('close')}
            aria-label={t('close')}
          >
            <Icon name="x" size={14} />
          </button>
        </div>

        <p className={styles.versions}>{versions}</p>

        <p className={styles.disclaimer}>{t('aboutSIGame')}</p>

        <div className={styles.links}>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer">
            <Icon name="globe" size={13} />
            {t('aboutGitHub')}
          </a>
          <a href={ITCH_URL} target="_blank" rel="noreferrer">
            <Icon name="globe" size={13} />
            {t('aboutItch')}
          </a>
        </div>

        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>{t('aboutPaths')}</h3>
          {info === null ? (
            <p className={styles.muted}>{loadFailed ? t('aboutLoadFailed') : t('aboutPathsWeb')}</p>
          ) : (
            <dl className={styles.paths}>
              <dt>{t('aboutDataDir')}</dt>
              <dd>{info.dataDir}</dd>
              <dt>{t('aboutLogsDir')}</dt>
              <dd>{info.logsDir}</dd>
              <dt>{t('aboutSessionsDir')}</dt>
              <dd>{info.sessionsDir}</dd>
            </dl>
          )}
          {desktop !== null ? (
            <button type="button" className={ui.btnSmall} onClick={() => run(desktop.openDataDir)}>
              <Icon name="folder" size={12} />
              {t('aboutOpenDataDir')}
            </button>
          ) : null}
        </section>

        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>{t('aboutLicenses')}</h3>
          <p className={styles.muted}>{t('aboutLicenseText')}</p>
          <a className={styles.notices} href={THIRD_PARTY_HREF} target="_blank" rel="noreferrer">
            <Icon name="list" size={12} />
            {t('aboutOpenNotices')}
          </a>
        </section>

        {actionFailed ? (
          <p className={styles.error} role="alert">
            {t('aboutActionFailed')}
          </p>
        ) : null}
      </div>
    </div>
  );
}
