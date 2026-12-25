import type { Issue } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import { Icon } from '../components/Icon.js';
import { useT, type Lang } from '../i18n/index.js';
import ui from '../styles/ui.module.css';
import { describePath, issueField } from './path.js';
import styles from './ValidationPanel.module.css';

export interface ValidationPanelProps {
  readonly pkg: PackageJson;
  readonly issues: readonly Issue[];
  readonly validatedAt: Date | null;
  readonly onRevalidate: () => void;
  readonly onSelectPath: (path: string) => void;
  readonly onSaveAnyway: () => void;
  readonly onClose: () => void;
}

function checkTime(date: Date, lang: Lang): string {
  try {
    return new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

interface IssueGroupProps {
  readonly title: string;
  readonly issues: readonly Issue[];
  readonly pkg: PackageJson;
  readonly onSelectPath: (path: string) => void;
}

function IssueGroup({ title, issues, pkg, onSelectPath }: IssueGroupProps) {
  const { t, issueText } = useT();
  if (issues.length === 0) {
    return null;
  }

  return (
    <section className={styles.group} aria-label={title}>
      <div className={styles.groupHead}>
        {title} · {issues.length}
      </div>
      <ul className={styles.list}>
        {issues.map((issue, index) => {
          const location =
            describePath(pkg, issue.path) ??
            (issue.path === ''
              ? t('packageRoot')
              : issue.path.includes('/')
                ? t('packageMedia')
                : issue.path);
          const field = issueField(issue);
          return (
            <li key={`${issue.code}-${issue.path}-${index}`}>
              <button type="button" className={styles.row} onClick={() => onSelectPath(issue.path)}>
                <Icon
                  name={issue.severity === 'error' ? 'alertCircle' : 'info'}
                  size={16}
                  className={
                    issue.severity === 'error' ? `${styles.iconError}` : `${styles.iconWarning}`
                  }
                />
                <span className={styles.message}>{issueText(issue)}</span>
                <span className={styles.where}>
                  {location}
                  {field === null ? null : (
                    <span className={styles.field}>{t('fieldLabel', { field })}</span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Validation panel from D07 (mockup screen 05), redesigned in RD12a. */
export function ValidationPanel({
  pkg,
  issues,
  validatedAt,
  onRevalidate,
  onSelectPath,
  onSaveAnyway,
  onClose,
}: ValidationPanelProps) {
  const { t, lang } = useT();
  const errors = issues.filter((issue) => issue.severity === 'error');
  const warnings = issues.filter((issue) => issue.severity === 'warning');

  return (
    <main className={styles.panel} data-testid="validation-panel">
      <div className={styles.head}>
        <div className={styles.headInner}>
          <div className={styles.headText}>
            <h1 className={styles.title}>{t('validationTitle')}</h1>
            <div className={styles.sub}>
              {validatedAt === null
                ? t('validationNotChecked')
                : t('validationCheckedAt', { time: checkTime(validatedAt, lang) })}
            </div>
          </div>
          <div className={styles.actions}>
            <button type="button" className={ui.btnGhost} onClick={onRevalidate}>
              {t('revalidate')}
            </button>
            {errors.length > 0 ? (
              <button type="button" className={ui.btnGhost} onClick={onSaveAnyway}>
                {t('saveAnyway')}
              </button>
            ) : null}
            <button
              type="button"
              className={ui.iconBtn}
              onClick={onClose}
              title={t('closeValidation')}
              aria-label={t('closeValidation')}
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        </div>
      </div>

      <div className={styles.body}>
        <div className={styles.column}>
          {issues.length === 0 ? (
            <div className={styles.empty}>
              <Icon name="check" size={20} className={`${styles.emptyIcon}`} />
              <div className={styles.emptyTitle}>{t('issuesNone')}</div>
              <p className={styles.emptyText}>{t('validationHint')}</p>
            </div>
          ) : (
            <>
              <div className={styles.groups}>
                <IssueGroup
                  title={t('errorsGroup')}
                  issues={errors}
                  pkg={pkg}
                  onSelectPath={onSelectPath}
                />
                <IssueGroup
                  title={t('warningsGroup')}
                  issues={warnings}
                  pkg={pkg}
                  onSelectPath={onSelectPath}
                />
              </div>
              <p className={styles.hint}>{t('validationHint')}</p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
