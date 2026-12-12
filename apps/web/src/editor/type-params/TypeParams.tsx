import { useState } from 'react';
import type { Issue, OpCall, Question } from '@siqraft/core';

import { Icon } from '../../components/Icon.js';
import { useT, type MessageKey } from '../../i18n/index.js';
import ui from '../../styles/ui.module.css';
import { CommitField } from '../CommitField.js';
import {
  completionModeOf,
  hasThemeParam,
  isSecretType,
  priceSetOf,
  SELECTION_MODES,
  selectionModeOf,
  STAKE_VISIBILITIES,
  stakeVisibilityOf,
  themeOf,
  type PriceSetValue,
  type SelectionMode,
  type StakeVisibility,
} from './params.js';
import styles from './TypeParams.module.css';

export interface TypeParamsProps {
  readonly question: Question;
  readonly issues: readonly Issue[];
  readonly onApply: (call: OpCall, group?: string) => Promise<boolean>;
}

/** Hint that explains how the engine plays the selected type (game-rules.md §2). */
const HINT_KEY: Readonly<Record<string, MessageKey>> = {
  secret: 'typeParamsSecretHint',
  secretPublicPrice: 'typeParamsSecretPublicPriceHint',
  secretNoQuestion: 'typeParamsSecretNoQuestionHint',
  stake: 'typeParamsStakeHint',
  stakeAll: 'typeParamsStakeAllHint',
  forAll: 'typeParamsForAllHint',
};

const SELECTION_LABEL: Readonly<Record<SelectionMode, MessageKey>> = {
  any: 'selectionModeAny',
  highest: 'selectionModeHighest',
  allPossible: 'selectionModeAllPossible',
  exceptCurrent: 'selectionModeExceptCurrent',
};

const STAKE_LABEL: Readonly<Record<StakeVisibility, MessageKey>> = {
  visible: 'stakeVisibilityVisible',
  hidden: 'stakeVisibilityHidden',
};

function isParamLimitIssue(issue: Issue): boolean {
  return issue.code === 'limits.exceeded' && issue.params['kind'] === 'params';
}

/**
 * Type-specific parameters for a question (D09). Fields appear only for the
 * parameters that `question.setTypeParams` (C10) allows for the current type;
 * switching the type is handled by `question.setType`, which drops the
 * parameters of the previous type.
 */
export function TypeParams({ question, issues, onApply }: TypeParamsProps) {
  const { t, issueText } = useT();
  const [priceError, setPriceError] = useState<string | null>(null);
  const ref = { id: question.id };
  const group = (field: string): string => `q:${question.id}:typeParams:${field}`;

  const setParam = (params: Record<string, unknown>, field: string): void => {
    void onApply(
      { op: 'question.setTypeParams', params: { question: ref, ...params } },
      group(field),
    );
  };

  const commitTheme = (value: string): void => {
    const theme = value.trim();
    if (theme === themeOf(question)) {
      return;
    }
    setParam({ theme }, 'theme');
  };

  const commitPrice = (field: keyof PriceSetValue, raw: string): void => {
    const value = Number(raw);
    if (raw.trim() === '' || !Number.isInteger(value) || value < 0) {
      setPriceError(t('typeParamsPriceInvalid'));
      return;
    }
    const current = priceSetOf(question) ?? {
      minimum: question.price,
      maximum: question.price,
      step: 0,
    };
    const next = { ...current, [field]: value };
    // Keep the range valid instead of rejecting an edit: expanding the opposite
    // bound is the only edit that does not lose the value the user just typed.
    if (next.maximum < next.minimum) {
      if (field === 'minimum') {
        next.maximum = value;
      } else {
        next.minimum = value;
      }
    }
    setPriceError(null);
    setParam({ price: next }, 'price');
  };

  const price = priceSetOf(question);
  const paramIssues = issues.filter(isParamLimitIssue);

  return (
    <div className={ui.card} data-testid="type-params">
      <div className={ui.cardHead}>{t('typeParams')}</div>
      <div className={ui.cardBody}>
        <div className={styles.hint}>
          <Icon name="info" size={14} />
          <span>{t(HINT_KEY[question.type] ?? 'typeParamsNoneHint')}</span>
        </div>

        {isSecretType(question.type) ? (
          <div className={styles.grid2}>
            {hasThemeParam(question.type) ? (
              <div className={styles.field}>
                <label htmlFor="type-param-theme">{t('theme')}</label>
                <CommitField
                  value={themeOf(question)}
                  onCommit={commitTheme}
                  inputClassName={styles.input}
                  id="type-param-theme"
                  testId="type-param-theme"
                  ariaLabel={t('theme')}
                />
              </div>
            ) : null}
            <div className={styles.field}>
              <label htmlFor="type-param-selection-mode">{t('selectionMode')}</label>
              <select
                id="type-param-selection-mode"
                className={styles.select}
                value={selectionModeOf(question) ?? 'any'}
                data-testid="type-param-selection-mode"
                onChange={(event) =>
                  setParam({ selectionMode: event.target.value }, 'selectionMode')
                }
              >
                {SELECTION_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {t(SELECTION_LABEL[mode])}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}

        {isSecretType(question.type) ? (
          <div className={styles.field}>
            <span className={styles.fieldLabel}>
              {t('priceSet')}
              <span className={styles.formatTag}>numberSet</span>
            </span>
            <div className={styles.typepanel}>
              <div className={styles.priceField}>
                <label htmlFor="type-param-price-min">{t('priceMinimum')}</label>
                <CommitField
                  value={String(price?.minimum ?? question.price)}
                  type="number"
                  min={0}
                  onCommit={(value) => commitPrice('minimum', value)}
                  inputClassName={styles.input}
                  id="type-param-price-min"
                  testId="type-param-price-min"
                  ariaLabel={t('priceMinimum')}
                />
              </div>
              <div className={styles.priceField}>
                <label htmlFor="type-param-price-max">{t('priceMaximum')}</label>
                <CommitField
                  value={String(price?.maximum ?? question.price)}
                  type="number"
                  min={0}
                  onCommit={(value) => commitPrice('maximum', value)}
                  inputClassName={styles.input}
                  id="type-param-price-max"
                  testId="type-param-price-max"
                  ariaLabel={t('priceMaximum')}
                />
              </div>
              <div className={styles.priceField}>
                <label htmlFor="type-param-price-step">{t('priceStep')}</label>
                <CommitField
                  value={String(price?.step ?? 0)}
                  type="number"
                  min={0}
                  onCommit={(value) => commitPrice('step', value)}
                  inputClassName={styles.input}
                  id="type-param-price-step"
                  testId="type-param-price-step"
                  ariaLabel={t('priceStep')}
                />
              </div>
            </div>
            {priceError !== null ? (
              <div className={styles.fieldError} role="alert" data-testid="type-params-price-error">
                <Icon name="alertCircle" size={12} />
                {priceError}
              </div>
            ) : null}
          </div>
        ) : null}

        {question.type === 'stake' || question.type === 'stakeAll' ? (
          <div className={styles.field}>
            <label htmlFor="type-param-stake-visibility">{t('stakeVisibility')}</label>
            <select
              id="type-param-stake-visibility"
              className={styles.select}
              value={stakeVisibilityOf(question) ?? ''}
              data-testid="type-param-stake-visibility"
              onChange={(event) =>
                setParam(
                  {
                    stakeVisibility: event.target.value === '' ? null : event.target.value,
                  },
                  'stakeVisibility',
                )
              }
            >
              <option value="">{t('paramDefault')}</option>
              {STAKE_VISIBILITIES.map((visibility) => (
                <option key={visibility} value={visibility}>
                  {t(STAKE_LABEL[visibility])}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {question.type === 'forAll' ? (
          <div className={styles.field}>
            <label htmlFor="type-param-completion-mode">{t('completionMode')}</label>
            <select
              id="type-param-completion-mode"
              className={styles.select}
              value={completionModeOf(question) ?? ''}
              data-testid="type-param-completion-mode"
              onChange={(event) =>
                setParam(
                  {
                    completionMode: event.target.value === '' ? null : event.target.value,
                  },
                  'completionMode',
                )
              }
            >
              <option value="">{t('paramDefault')}</option>
              <option value="firstCorrect">{t('completionFirstCorrect')}</option>
            </select>
          </div>
        ) : null}

        {paramIssues.length > 0 ? (
          <ul className={styles.issueList}>
            {paramIssues.map((issue, index) => (
              <li key={`${issue.code}-${index}`} className={styles.issue}>
                <Icon name="alertCircle" size={12} />
                <span>{issueText(issue)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
