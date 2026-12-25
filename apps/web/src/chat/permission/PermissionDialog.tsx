import { useEffect, useId, useState } from 'react';

import { Icon } from '../../components/Icon.js';
import { useT } from '../../i18n/index.js';
import type { MessageKey } from '../../i18n/ru.js';
import ui from '../../styles/ui.module.css';
import type { PermissionOptionView, PermissionRequestView } from '../types.js';
import { PERMISSION_TIMEOUT_MS, isAllow } from './permission.js';
import styles from './PermissionDialog.module.css';

export interface PermissionDialogProps {
  readonly request: PermissionRequestView;
  readonly agentTitle: string;
  readonly onSelect: (optionId: string) => void;
  readonly onClose: () => void;
}

const OPTION_LABELS: Record<PermissionOptionView['kind'], MessageKey> = {
  allow_once: 'chatPermissionAllowOnce',
  allow_always: 'chatPermissionAllowAlways',
  reject_once: 'chatPermissionRejectOnce',
  reject_always: 'chatPermissionRejectAlways',
};

function secondsLeft(receivedAt: number, now: number): number {
  return Math.max(0, Math.ceil((receivedAt + PERMISSION_TIMEOUT_MS - now) / 1000));
}

/** The ACP `session/request_permission` dialog from mockup D00/08. */
export function PermissionDialog({
  request,
  agentTitle,
  onSelect,
  onClose,
}: PermissionDialogProps) {
  const { t } = useT();
  const titleId = useId();
  const [now, setNow] = useState(() => Date.now());
  const remaining = secondsLeft(request.receivedAt, now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [request.requestId]);

  useEffect(() => {
    if (remaining === 0) {
      onClose();
    }
  }, [remaining, onClose]);

  const allow = request.options.filter(isAllow);
  const reject = request.options.filter((option) => !isAllow(option));
  const orderedAllow = [
    ...allow.filter((option) => option.kind !== 'allow_once'),
    ...allow.filter((option) => option.kind === 'allow_once'),
  ];

  return (
    <div className={ui.overlay} role="presentation" onClick={onClose}>
      <div
        className={`${ui.dialog} ${styles.dialogWide}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.head}>
          <div className={styles.headText}>
            <div id={titleId} className={ui.dialogTitle}>
              {t('chatPermissionTitle')}
            </div>
            <div className={styles.subtitle}>{agentTitle}</div>
          </div>
          <button
            type="button"
            className={ui.iconBtn}
            onClick={onClose}
            title={t('close')}
            aria-label={t('close')}
          >
            <Icon name="x" size={15} />
          </button>
        </div>

        <div className={styles.details}>
          <div className={styles.row}>
            <span className={styles.label}>{t('chatPermissionTool')}</span>
            <code className={styles.tool}>{request.toolName}</code>
          </div>
          {request.argumentsText === null ? null : (
            <div className={styles.row}>
              <span className={styles.label}>{t('chatPermissionArgs')}</span>
              <code className={styles.args}>{request.argumentsText}</code>
            </div>
          )}
          {request.description === null ? null : (
            <div className={styles.row}>
              <span className={styles.label}>{t('chatPermissionAsk')}</span>
              <span className={styles.value}>{request.description}</span>
            </div>
          )}
        </div>

        <div className={`${ui.dialogActions} ${styles.actions}`}>
          {reject.length === 0 ? null : (
            <div className={styles.rejectActions}>
              {reject.map((option) => (
                <button
                  key={option.optionId}
                  type="button"
                  className={ui.btnDanger}
                  onClick={() => onSelect(option.optionId)}
                >
                  {t(OPTION_LABELS[option.kind])}
                </button>
              ))}
            </div>
          )}
          <div className={styles.allowActions}>
            {orderedAllow.map((option) => (
              <button
                key={option.optionId}
                type="button"
                autoFocus={option.kind === 'allow_once'}
                className={option.kind === 'allow_once' ? ui.btnPrimary : ui.btnGhost}
                onClick={() => onSelect(option.optionId)}
              >
                {t(OPTION_LABELS[option.kind])}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.foot}>
          <span>{t('chatPermissionSessionOnly')}</span>
          <span className={styles.countdown} role="timer" aria-live="off">
            {t('chatPermissionTimeout', { seconds: remaining })}
          </span>
        </div>
      </div>
    </div>
  );
}
