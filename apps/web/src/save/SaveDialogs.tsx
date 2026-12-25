import { useEffect } from 'react';

import { Icon } from '../components/Icon.js';
import { useT } from '../i18n/index.js';
import ui from '../styles/ui.module.css';
import styles from './SaveDialogs.module.css';
import type { SaveFlow } from './useSaveFlow.js';

export interface SaveDialogsProps {
  readonly flow: SaveFlow;
}

/** Path prompt and the two save confirmations from D07. */
export function SaveDialogs({ flow }: SaveDialogsProps) {
  const { t, issueText } = useT();
  const dialog = flow.dialog;

  useEffect(() => {
    if (dialog === null) {
      return;
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        flow.closeDialog();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [dialog, flow]);

  if (dialog === null) {
    return null;
  }

  const title =
    dialog.kind === 'path'
      ? t('savePathTitle')
      : dialog.kind === 'validation'
        ? t('saveErrorTitle')
        : t('changedOnDiskTitle');

  return (
    <div
      className={ui.overlay}
      role="presentation"
      onClick={flow.closeDialog}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          flow.closeDialog();
        }
      }}
    >
      <div
        className={ui.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div id="save-dialog-title" className={ui.dialogTitle}>
          {dialog.kind === 'path' ? null : (
            <Icon name="alertCircle" size={16} className={styles.titleIcon ?? ''} />
          )}
          {title}
        </div>

        {dialog.kind === 'path' ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              flow.submitPath();
            }}
          >
            <p className={ui.dialogBody}>{t('savePathBody')}</p>
            <label className={styles.label} htmlFor="save-path">
              {t('savePathLabel')}
            </label>
            <input
              id="save-path"
              className={ui.field}
              value={dialog.value}
              placeholder={t('savePathPlaceholder')}
              autoFocus
              onChange={(event) => flow.updatePath(event.target.value)}
              aria-invalid={dialog.invalid}
              aria-describedby={dialog.invalid ? 'save-path-error' : undefined}
            />
            {dialog.invalid ? (
              <div id="save-path-error" className={styles.fieldError} role="alert">
                {t('savePathAbsolute')}
              </div>
            ) : null}
            <div className={ui.dialogActions}>
              <button type="button" className={ui.btnGhost} onClick={flow.closeDialog}>
                {t('cancel')}
              </button>
              <button type="submit" className={ui.btnPrimary}>
                {t('saveConfirm')}
              </button>
            </div>
          </form>
        ) : null}

        {dialog.kind === 'validation' ? (
          <>
            <p className={ui.dialogBody}>
              {t('saveErrorBody', {
                count: dialog.issues.filter((issue) => issue.severity === 'error').length,
              })}
            </p>
            <ul className={styles.issues}>
              {dialog.issues
                .filter((issue) => issue.severity === 'error')
                .map((issue, index) => (
                  <li key={`${issue.code}-${index}`} className={styles.issue}>
                    <Icon name="alertCircle" size={12} />
                    <span>{issueText(issue)}</span>
                  </li>
                ))}
            </ul>
            <div className={ui.dialogActions}>
              <button type="button" className={ui.btnGhost} autoFocus onClick={flow.closeDialog}>
                {t('cancel')}
              </button>
              <button type="button" className={ui.btnDanger} onClick={flow.confirmErrors}>
                {t('saveAnyway')}
              </button>
            </div>
          </>
        ) : null}

        {dialog.kind === 'changedOnDisk' ? (
          <>
            <p className={ui.dialogBody}>
              {dialog.path === null
                ? t('changedOnDiskNoPath')
                : t('changedOnDiskBody', { path: dialog.path })}
            </p>
            <div className={ui.dialogActions}>
              <button type="button" className={ui.btnGhost} autoFocus onClick={flow.closeDialog}>
                {t('cancel')}
              </button>
              <button
                type="button"
                className={ui.btnDanger}
                onClick={flow.confirmOverwrite}
              >
                {t('changedOnDiskConfirm')}
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
