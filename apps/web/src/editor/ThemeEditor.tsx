import { questionTitle, type OpCall, type Question, type Round, type Theme } from '@siqraft/core';

import { Icon } from '../components/Icon.js';
import { InlineSelect } from '../components/InlineSelect.js';
import { useT } from '../i18n/index.js';
import ui from '../styles/ui.module.css';
import { CommitField } from './CommitField.js';
import { splitList } from './helpers.js';
import styles from './QuestionEditor.module.css';
import structure from './StructureEditor.module.css';

export interface ThemeEditorProps {
  readonly theme: Theme;
  readonly round: Round;
  readonly rounds: readonly Round[];
  readonly onApply: (call: OpCall, group?: string) => void;
  readonly onSelect: (id: string) => void;
}

function priceText(question: Question, final: boolean, finalLabel: string): string {
  return final ? finalLabel : String(question.price);
}

/**
 * Theme name, containing round, info and the question list, screen 03 of the
 * mockup. Moving the theme to another round goes through `theme.move`.
 */
export function ThemeEditor({ theme, round, rounds, onApply, onSelect }: ThemeEditorProps) {
  const { t } = useT();
  const ref = { id: theme.id };
  const group = (field: string): string => `theme:${theme.id}:${field}`;
  const isFinal = round.type === 'final';
  const roundOptions = rounds.map((item) => ({ value: item.id, label: item.name }));

  const setInfo = (
    field: 'comments' | 'sources' | 'authors',
    patch: Record<string, unknown>,
  ): void => {
    onApply({ op: 'theme.setInfo', params: { node: ref, ...patch } }, group(`info:${field}`));
  };

  const moveToRound = (roundId: string): void => {
    if (roundId === round.id) {
      return;
    }
    onApply({ op: 'theme.move', params: { theme: ref, toRound: { id: roundId } } }, group('round'));
  };

  return (
    <div className={styles.body} data-testid="theme-editor">
      <div className={structure.column}>
        <div className={structure.titleBlock}>
          <CommitField
            value={theme.name}
            onCommit={(value) =>
              onApply({ op: 'theme.rename', params: { theme: ref, name: value } }, group('name'))
            }
            inputClassName={structure.nameInput}
            id="theme-name"
            testId="theme-name"
            ariaLabel={t('name')}
          />
          <div className={structure.meta}>
            <InlineSelect
              value={round.id}
              options={roundOptions}
              onChange={moveToRound}
              ariaLabel={t('kindRound')}
              testId="theme-round"
            />
          </div>
        </div>

        <div className={structure.sections}>
          <div className={structure.section}>
            <label className={structure.label} htmlFor="theme-comment">
              {t('themeComment')}
            </label>
            <CommitField
              value={theme.info.comments}
              placeholder={t('commentPlaceholder')}
              multiline
              autoGrow
              rows={1}
              onCommit={(value) => setInfo('comments', { comments: value })}
              inputClassName={`${ui.field} ${structure.fieldTextarea}`}
              id="theme-comment"
              testId="theme-comment"
              ariaLabel={t('themeComment')}
            />
          </div>

          <div className={structure.section}>
            <label className={structure.label} htmlFor="theme-sources">
              {t('sources')}
            </label>
            <CommitField
              value={theme.info.sources.join(', ')}
              placeholder={t('sourcesPlaceholder')}
              onCommit={(value) => setInfo('sources', { sources: splitList(value) })}
              inputClassName={`${ui.field} ${structure.fieldText}`}
              id="theme-sources"
              testId="theme-sources"
              ariaLabel={t('sources')}
            />
          </div>

          <div className={structure.section}>
            <label className={structure.label} htmlFor="theme-authors">
              {t('authors')}
            </label>
            <CommitField
              value={theme.info.authors.join(', ')}
              placeholder={t('authorsPlaceholder')}
              onCommit={(value) => setInfo('authors', { authors: splitList(value) })}
              inputClassName={`${ui.field} ${structure.fieldText}`}
              id="theme-authors"
              testId="theme-authors"
              ariaLabel={t('authors')}
            />
          </div>
        </div>

        {isFinal ? (
          <div className={ui.hint} data-testid="theme-final-hint">
            <Icon name="info" size={14} />
            <span>{t('finalRoundHint')}</span>
          </div>
        ) : null}

        <section className={structure.listSection}>
          <div className={structure.label}>
            {t('questionsLabel')} · {theme.questions.length}
          </div>
          {theme.questions.length === 0 ? (
            <div className={structure.empty}>{t('noQuestions')}</div>
          ) : (
            <div className={structure.list}>
              {theme.questions.map((question, index) => (
                <button
                  key={question.id}
                  type="button"
                  className={structure.row}
                  data-testid={`theme-question-${index}`}
                  onClick={() => onSelect(question.id)}
                >
                  <span className={structure.rowPrice}>
                    {priceText(question, isFinal, t('final'))}
                  </span>
                  <span className={structure.rowText}>
                    {questionTitle(question) === '' ? t('noQuestionText') : questionTitle(question)}
                  </span>
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className={structure.addRow}
            data-testid="add-theme-question"
            onClick={() =>
              onApply({ op: 'question.add', params: { theme: ref } }, group('addQuestion'))
            }
          >
            + {t('add')}
          </button>
        </section>
      </div>
    </div>
  );
}
