import { questionTitle, type OpCall, type Question, type Round, type Theme } from '@siqraft/core';

import { Icon } from '../components/Icon.js';
import { useT, type MessageKey } from '../i18n/index.js';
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

const TYPE_LABEL: Record<string, MessageKey> = {
  stake: 'typeStake',
  stakeAll: 'typeStakeAll',
  secret: 'typeSecret',
  secretPublicPrice: 'typeSecretPublicPrice',
  secretNoQuestion: 'typeSecretNoQuestion',
  noRisk: 'typeNoRisk',
  forAll: 'typeForAll',
};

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
      <div className={ui.card}>
        <div className={ui.cardBody}>
          <div className={structure.form}>
            <div className={styles.grid2}>
              <div className={styles.field}>
                <label htmlFor="theme-name">{t('name')}</label>
                <CommitField
                  value={theme.name}
                  onCommit={(value) =>
                    onApply(
                      { op: 'theme.rename', params: { theme: ref, name: value } },
                      group('name'),
                    )
                  }
                  inputClassName={styles.input}
                  id="theme-name"
                  testId="theme-name"
                  ariaLabel={t('name')}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="theme-round">{t('kindRound')}</label>
                <select
                  id="theme-round"
                  className={styles.select}
                  value={round.id}
                  data-testid="theme-round"
                  onChange={(event) => moveToRound(event.target.value)}
                >
                  {rounds.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className={styles.field}>
              <label htmlFor="theme-comment">{t('themeComment')}</label>
              <CommitField
                value={theme.info.comments}
                multiline
                rows={2}
                onCommit={(value) => setInfo('comments', { comments: value })}
                inputClassName={styles.textarea}
                id="theme-comment"
                testId="theme-comment"
                ariaLabel={t('themeComment')}
              />
            </div>

            <div className={styles.grid2}>
              <div className={styles.field}>
                <label htmlFor="theme-sources">{t('sources')}</label>
                <CommitField
                  value={theme.info.sources.join(', ')}
                  onCommit={(value) => setInfo('sources', { sources: splitList(value) })}
                  inputClassName={styles.input}
                  id="theme-sources"
                  testId="theme-sources"
                  ariaLabel={t('sources')}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="theme-authors">{t('authors')}</label>
                <CommitField
                  value={theme.info.authors.join(', ')}
                  onCommit={(value) => setInfo('authors', { authors: splitList(value) })}
                  inputClassName={styles.input}
                  id="theme-authors"
                  testId="theme-authors"
                  ariaLabel={t('authors')}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {isFinal ? (
        <div className={styles.hint} data-testid="theme-final-hint">
          <Icon name="info" size={14} />
          <span>{t('finalRoundHint')}</span>
        </div>
      ) : null}

      <div className={ui.card}>
        <div className={ui.cardHead}>
          {t('questionsLabel')} · {theme.questions.length}
          <span className={structure.cardActions}>
            <button
              type="button"
              className={ui.btnSmall}
              data-testid="add-theme-question"
              onClick={() =>
                onApply({ op: 'question.add', params: { theme: ref } }, group('addQuestion'))
              }
            >
              <Icon name="plus" size={12} />
              {t('addQuestion')}
            </button>
          </span>
        </div>
        <div className={ui.cardBody}>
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
                  <span className={isFinal ? structure.rowFinal : structure.rowPrice}>
                    {priceText(question, isFinal, t('final'))}
                  </span>
                  <span className={structure.rowText}>
                    {questionTitle(question) === '' ? t('noQuestionText') : questionTitle(question)}
                  </span>
                  {question.type === '' ? null : (
                    <span className={ui.chip}>{t(TYPE_LABEL[question.type] ?? 'typeNormal')}</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
