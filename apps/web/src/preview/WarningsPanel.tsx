import type { Issue, Severity } from '@siqraft/core';

import { Icon } from '../components/Icon.js';
import { useT, type MessageKey } from '../i18n/index.js';
import styles from './PreviewOverlay.module.css';
import type { PreviewWarning, PreviewWarningCode } from './warnings.js';

const WARNING_KEYS: Readonly<Record<PreviewWarningCode, MessageKey>> = {
  noRightAnswer: 'previewWarnNoRightAnswer',
  missingMedia: 'previewWarnMissingMedia',
  unsupportedQuestionType: 'previewWarnUnsupportedType',
  finalThemeUnplayable: 'previewWarnFinalThemeUnplayable',
  textOverflow: 'previewWarnTextOverflow',
  htmlContent: 'previewWarnHtmlContent',
};

interface WarningEntry {
  readonly key: string;
  readonly severity: Severity;
  readonly text: string;
  /** Every shown warning belongs to a tree node, so it can open the editor. */
  readonly nodeId: string;
}

export interface WarningsPanelProps {
  readonly warnings: readonly PreviewWarning[];
  readonly issues: readonly Issue[];
  readonly onGoToNode: (nodeId: string) => void;
  readonly onClose: () => void;
}

/**
 * PV07 warning list for the current scene. Docked to the right of the stage so
 * it never covers the mockup screen; the top bar keeps the count badge when it
 * is collapsed.
 */
export function WarningsPanel({ warnings, issues, onGoToNode, onClose }: WarningsPanelProps) {
  const { t, issueText } = useT();

  const entries: WarningEntry[] = [
    ...warnings.map((warning): WarningEntry => ({
      key: `warning-${warning.code}-${warning.nodeId}-${String(warning.params['name'] ?? '')}`,
      severity: warning.severity,
      text: t(WARNING_KEYS[warning.code], warning.params),
      nodeId: warning.nodeId,
    })),
    ...issues
      .map((issue, index): WarningEntry | null =>
        issue.nodeId === undefined
          ? null
          : {
              key: `issue-${String(index)}-${issue.code}`,
              severity: issue.severity,
              text: issueText(issue),
              nodeId: issue.nodeId,
            },
      )
      .filter((entry): entry is WarningEntry => entry !== null),
  ];

  const errors = entries.filter((entry) => entry.severity === 'error').length;

  return (
    <aside
      id="preview-warnings-panel"
      className={styles.warningsPanel}
      aria-label={t('previewWarnings')}
      data-testid="preview-warnings-panel"
      data-count={entries.length}
      data-errors={errors}
    >
      <div className={styles.warningsHead}>
        <Icon name="alertCircle" size={13} />
        <span className={styles.warningsTitle}>{t('previewWarnings')}</span>
        <span className={styles.warningsCount}>{entries.length}</span>
        <button
          type="button"
          className={styles.warningsCollapse}
          onClick={onClose}
          title={t('previewWarningsCollapse')}
          aria-label={t('previewWarningsCollapse')}
          data-testid="preview-warnings-collapse"
        >
          <Icon name="x" size={12} />
        </button>
      </div>

      {entries.length === 0 ? (
        <p className={styles.warningsEmpty} data-testid="preview-warnings-empty">
          {t('previewWarningsNone')}
        </p>
      ) : (
        <ul className={styles.warningsList}>
          {entries.map((entry) => (
            <li
              key={entry.key}
              className={styles.warningItem}
              data-severity={entry.severity}
              data-testid="preview-warning"
            >
              <span className={styles.warningDot} aria-hidden="true" />
              <div className={styles.warningBody}>
                <span className={styles.warningText}>{entry.text}</span>
                <button
                  type="button"
                  className={styles.warningGo}
                  onClick={() => {
                    onGoToNode(entry.nodeId);
                  }}
                  data-testid="preview-warning-go"
                >
                  {t('previewWarningsGoToNode')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
