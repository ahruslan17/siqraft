import { useState } from 'react';
import type { Issue, OpCall, Question } from '@siqraft/core';

import { Icon } from '../../components/Icon.js';
import { InlineSelect } from '../../components/InlineSelect.js';
import { useT, type MessageKey } from '../../i18n/index.js';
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
 * parameters of the previous type. Types without parameters render nothing.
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

  const hasParams =
    isSecretType(question.type) ||
    question.type === 'stake' ||
    question.type === 'stakeAll' ||
    question.type === 'forAll';
  if (!hasParams) {
    return null;
  }

  const price = priceSetOf(question);
  const paramIssues = issues.filter(isParamLimitIssue);
  const selectionOptions = SELECTION_MODES.map((mode) => ({
    value: mode,
    label: t(SELECTION_LABEL[mode]),
  }));
  const stakeOptions = [
    { value: '', label: t('paramDefault') },
    ...STAKE_VISIBILITIES.map((visibility) => ({
      value: visibility,
      label: t(STAKE_LABEL[visibility]),
    })),
  ];
  const completionOptions = [
    { value: '', label: t('paramDefault') },
    { value: 'firstCorrect', label: t('completionFirstCorrect') },
  ];

  return (
    <div className={styles.params} data-testid="type-params">
      <div className={styles.hint}>{t(HINT_KEY[question.type] ?? 'typeParamsNoneHint')}</div>

      {isSecretType(question.type) ? (
        <>
          {hasThemeParam(question.type) ? (
            <div className={styles.row}>
              <label className={styles.label} htmlFor="type-param-theme">
                {t('theme')}
              </label>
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
          <div className={styles.row}>
            <span className={styles.label}>{t('selectionMode')}</span>
            <InlineSelect
              value={selectionModeOf(question) ?? 'any'}
              options={selectionOptions}
              onChange={(next) => setParam({ selectionMode: next }, 'selectionMode')}
              ariaLabel={t('selectionMode')}
              testId="type-param-selection-mode"
            />
          </div>
          <div className={styles.row}>
            <span className={styles.label}>{t('priceSet')}</span>
            <div className={styles.priceValues}>
              <span className={styles.priceField}>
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
              </span>
              <span className={styles.priceField}>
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
              </span>
              <span className={styles.priceField}>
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
              </span>
            </div>
            {priceError !== null ? (
              <div className={styles.fieldError} role="alert" data-testid="type-params-price-error">
                <Icon name="alertCircle" size={14} />
                {priceError}
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      {question.type === 'stake' || question.type === 'stakeAll' ? (
        <div className={styles.row}>
          <span className={styles.label}>{t('stakeVisibility')}</span>
          <InlineSelect
            value={stakeVisibilityOf(question) ?? ''}
            options={stakeOptions}
            onChange={(next) =>
              setParam({ stakeVisibility: next === '' ? null : next }, 'stakeVisibility')
            }
            ariaLabel={t('stakeVisibility')}
            testId="type-param-stake-visibility"
          />
        </div>
      ) : null}

      {question.type === 'forAll' ? (
        <div className={styles.row}>
          <span className={styles.label}>{t('completionMode')}</span>
          <InlineSelect
            value={completionModeOf(question) ?? ''}
            options={completionOptions}
            onChange={(next) =>
              setParam({ completionMode: next === '' ? null : next }, 'completionMode')
            }
            ariaLabel={t('completionMode')}
            testId="type-param-completion-mode"
          />
        </div>
      ) : null}

      {paramIssues.length > 0 ? (
        <ul className={styles.issueList}>
          {paramIssues.map((issue, index) => (
            <li key={`${issue.code}-${index}`} className={styles.issue}>
              <Icon name="alertCircle" size={14} />
              <span>{issueText(issue)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
