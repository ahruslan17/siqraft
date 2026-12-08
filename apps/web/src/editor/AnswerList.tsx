import { useEffect, useState } from 'react';

import { useT } from '../i18n/index.js';
import { Icon } from '../components/Icon.js';
import ui from '../styles/ui.module.css';
import styles from './QuestionEditor.module.css';

export type AnswerSide = 'right' | 'wrong';

export interface AnswerListProps {
  readonly side: AnswerSide;
  readonly values: readonly string[];
  readonly onCommit: (values: string[]) => void;
}

function cleaned(values: readonly string[]): string[] {
  return values.map((value) => value.trim()).filter((value) => value !== '');
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/**
 * One answer column: rows are editable in place, Add appends a draft row and
 * Remove drops one. The whole list is committed as a single `question.setAnswers`.
 */
export function AnswerList({ side, values, onCommit }: AnswerListProps) {
  const { t } = useT();
  const [draft, setDraft] = useState<readonly string[]>(values);

  useEffect(() => {
    setDraft(values);
  }, [values]);

  const commit = (next: readonly string[]): void => {
    setDraft(next);
    const cleanedNext = cleaned(next);
    if (!sameList(cleanedNext, cleaned(values))) {
      onCommit(cleanedNext);
    }
  };

  const edit = (index: number, value: string): void => {
    setDraft((current) => current.map((item, at) => (at === index ? value : item)));
  };

  const remove = (index: number): void => {
    commit(draft.filter((_, at) => at !== index));
  };

  const add = (): void => {
    setDraft((current) => [...current, '']);
  };

  const canRemove = side === 'wrong' || draft.length > 1;

  return (
    <div className={ui.card}>
      <div className={ui.cardHead}>
        {side === 'right' ? t('rightAnswers') : t('wrongAnswers')}
        <span className={styles.cardActions}>
          <button
            type="button"
            className={ui.btnSmall}
            onClick={add}
            data-testid={`add-${side}-answer`}
          >
            <Icon name="plus" size={12} />
            {t('add')}
          </button>
        </span>
      </div>
      <div className={ui.cardBody}>
        <div className={styles.answers}>
          {draft.map((value, index) => (
            <div
              key={`${side}-${index}`}
              className={[
                styles.answer,
                side === 'right' ? styles.answerOk : styles.answerBad,
              ].join(' ')}
            >
              <span className={styles.answerMark}>
                <Icon name={side === 'right' ? 'check' : 'x'} size={13} />
              </span>
              <input
                type="text"
                className={styles.answerInput}
                value={value}
                aria-label={`${side === 'right' ? t('rightAnswers') : t('wrongAnswers')} ${index + 1}`}
                data-testid={`${side}-answer-${index}`}
                autoFocus={index === draft.length - 1 && value === ''}
                onChange={(event) => edit(index, event.target.value)}
                onBlur={() => commit(draft)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.currentTarget.blur();
                  }
                }}
              />
              <button
                type="button"
                className={ui.iconBtn}
                title={t('remove')}
                aria-label={t('remove')}
                data-testid={`remove-${side}-answer-${index}`}
                disabled={!canRemove}
                onClick={() => remove(index)}
              >
                <Icon name="x" size={13} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
