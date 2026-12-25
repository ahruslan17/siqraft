import { useState } from 'react';

import { useT } from '../i18n/index.js';
import type { RecoveryInfo, RecoveryOutcome } from '../store/store.js';
import ui from '../styles/ui.module.css';
import { Icon } from './Icon.js';
import { formatRecoveryTime, recoveryChanges } from './recovery-format.js';
import styles from './RecoveryBanner.module.css';

export interface RecoveryBannerProps {
  readonly recoveries: readonly RecoveryInfo[];
  readonly onRecover: (docId: string, overwrite?: boolean) => Promise<RecoveryOutcome>;
  readonly onDiscard: (docId: string) => Promise<boolean>;
}

type RowMode =
  | { readonly kind: 'idle' }
  | { readonly kind: 'discard' }
  | { readonly kind: 'changedOnDisk' }
  | { readonly kind: 'error'; readonly message: string };

/**
 * X20b: crash recovery journals left by the server. Each row can be replayed
 * (opened dirty) or discarded; discarding asks for confirmation first, and a
 * journal whose file changed after the crash offers a replay over that file.
 * Restyled without the coloured box in RD12c.
 */
export function RecoveryBanner({ recoveries, onRecover, onDiscard }: RecoveryBannerProps) {
  const { t, lang } = useT();
  const [modes, setModes] = useState<Readonly<Record<string, RowMode>>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  if (recoveries.length === 0) {
    return null;
  }

  const modeOf = (docId: string): RowMode => modes[docId] ?? { kind: 'idle' };
  const setMode = (docId: string, mode: RowMode): void => {
    setModes((current) => ({ ...current, [docId]: mode }));
  };

  const restore = async (docId: string, overwrite: boolean): Promise<void> => {
    setBusyId(docId);
    const outcome = await onRecover(docId, overwrite);
    setBusyId(null);
    if (outcome === 'restored') {
      setMode(docId, { kind: 'idle' });
      return;
    }
    if (outcome === 'sourceChanged') {
      setMode(docId, { kind: 'changedOnDisk' });
      return;
    }
    setMode(docId, { kind: 'error', message: t('recoveryError') });
  };

  const discard = async (docId: string): Promise<void> => {
    setBusyId(docId);
    const discarded = await onDiscard(docId);
    setBusyId(null);
    if (discarded) {
      setMode(docId, { kind: 'idle' });
    }
  };

  const restoreClass = `${ui.btnGhost} ${styles.action} ${styles.restore}`;
  const discardClass = `${ui.btnGhost} ${styles.action} ${styles.discard}`;

  return (
    <section
      className={styles.banner}
      aria-label={t('recoveryTitle')}
      data-testid="recovery-banner"
    >
      <div className={styles.heading}>
        <Icon name="alertCircle" size={16} />
        <span>{t('recoveryTitle')}</span>
      </div>

      <ul className={styles.list}>
        {recoveries.map((entry) => {
          const mode = modeOf(entry.docId);
          const busy = busyId === entry.docId;
          const name = entry.name.trim() === '' ? t('untitledPack') : entry.name;
          const time = formatRecoveryTime(
            entry.updatedAt,
            t('recoveryToday'),
            t('recoveryYesterday'),
          );

          return (
            <li key={entry.docId} className={styles.item} data-testid="recovery-item">
              <span className={styles.text}>
                {t('recoveryItem', {
                  name,
                  changes: recoveryChanges(t, lang, entry.ops),
                  time,
                })}
              </span>

              {mode.kind === 'idle' ? (
                <span className={styles.actions}>
                  <button
                    type="button"
                    className={restoreClass}
                    disabled={busy}
                    data-testid="recovery-restore"
                    onClick={() => void restore(entry.docId, false)}
                  >
                    {t('recoveryRestore')}
                  </button>
                  <button
                    type="button"
                    className={discardClass}
                    disabled={busy}
                    data-testid="recovery-discard"
                    onClick={() => setMode(entry.docId, { kind: 'discard' })}
                  >
                    {t('recoveryDiscard')}
                  </button>
                </span>
              ) : null}

              {mode.kind === 'discard' ? (
                <span className={styles.actions}>
                  <span className={styles.confirm}>{t('recoveryDiscardConfirm', { name })}</span>
                  <button
                    type="button"
                    className={`${ui.btnGhost} ${styles.action} ${styles.danger}`}
                    disabled={busy}
                    data-testid="recovery-discard-confirm"
                    onClick={() => void discard(entry.docId)}
                  >
                    {t('recoveryDiscardConfirmYes')}
                  </button>
                  <button
                    type="button"
                    className={discardClass}
                    onClick={() => setMode(entry.docId, { kind: 'idle' })}
                  >
                    {t('recoveryCancel')}
                  </button>
                </span>
              ) : null}

              {mode.kind === 'changedOnDisk' ? (
                <span className={styles.actions}>
                  <span className={styles.confirm}>{t('recoveryChangedOnDisk')}</span>
                  <button
                    type="button"
                    className={restoreClass}
                    disabled={busy}
                    data-testid="recovery-overwrite"
                    onClick={() => void restore(entry.docId, true)}
                  >
                    {t('recoveryOverwrite')}
                  </button>
                  <button
                    type="button"
                    className={discardClass}
                    disabled={busy}
                    onClick={() => setMode(entry.docId, { kind: 'discard' })}
                  >
                    {t('recoveryDiscard')}
                  </button>
                </span>
              ) : null}

              {mode.kind === 'error' ? (
                <span className={styles.actions}>
                  <span className={styles.error} role="alert">
                    {mode.message}
                  </span>
                  <button
                    type="button"
                    className={restoreClass}
                    disabled={busy}
                    onClick={() => void restore(entry.docId, false)}
                  >
                    {t('recoveryRestore')}
                  </button>
                  <button
                    type="button"
                    className={discardClass}
                    disabled={busy}
                    onClick={() => setMode(entry.docId, { kind: 'discard' })}
                  >
                    {t('recoveryDiscard')}
                  </button>
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
