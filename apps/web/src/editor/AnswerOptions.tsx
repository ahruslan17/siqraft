import { useEffect, useState } from 'react';

import { Icon } from '../components/Icon.js';
import { useT } from '../i18n/index.js';
import ui from '../styles/ui.module.css';
import styles from './QuestionEditor.module.css';

export interface AnswerOptionsProps {
  readonly values: readonly string[];
  readonly onCommit: (values: string[]) => void;
}

function cleaned(values: readonly string[]): string[] {
  return values.map((value) => value.trim()).filter((value) => value !== '');
}

/** Choices of a `select` answer, committed through `question.setAnswerType`. */
export function AnswerOptions({ values, onCommit }: AnswerOptionsProps) {
  const { t } = useT();
  const [draft, setDraft] = useState<readonly string[]>(values);

  useEffect(() => {
    setDraft(values);
  }, [values]);

  const commit = (next: readonly string[]): void => {
    setDraft(next);
    onCommit(cleaned(next));
  };

  return (
    <div className={ui.card}>
      <div className={ui.cardHead}>
        {t('answerOptions')}
        <span className={styles.cardActions}>
          <button
            type="button"
            className={ui.btnSmall}
            onClick={() => setDraft((current) => [...current, ''])}
            data-testid="add-answer-option"
          >
            <Icon name="plus" size={12} />
            {t('add')}
          </button>
        </span>
      </div>
      <div className={ui.cardBody}>
        <div className={styles.answers}>
          {draft.map((value, index) => (
            <div key={`option-${index}`} className={styles.option}>
              <span className={styles.optionLabel}>
                {index < 26 ? String.fromCharCode(65 + index) : `A${index - 25}`}
              </span>
              <input
                type="text"
                className={styles.answerInput}
                value={value}
                aria-label={`${t('answerOptions')} ${index + 1}`}
                data-testid={`answer-option-${index}`}
                autoFocus={index === draft.length - 1 && value === ''}
                onChange={(event) =>
                  setDraft((current) =>
                    current.map((item, at) => (at === index ? event.target.value : item)),
                  )
                }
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
                data-testid={`remove-answer-option-${index}`}
                onClick={() => commit(draft.filter((_, at) => at !== index))}
              >
                <Icon name="x" size={13} />
              </button>
            </div>
          ))}
        </div>
        <div className={styles.optionHint}>{t('answerOptionsHint')}</div>
      </div>
    </div>
  );
}
