import type { OpCall, Round, Theme } from '@siqraft/core';

import { Icon } from '../components/Icon.js';
import { useT } from '../i18n/index.js';
import ui from '../styles/ui.module.css';
import { CommitField } from './CommitField.js';
import { splitList } from './helpers.js';
import styles from './QuestionEditor.module.css';
import structure from './StructureEditor.module.css';

export interface RoundEditorProps {
  readonly round: Round;
  readonly themes: readonly Theme[];
  readonly onApply: (call: OpCall, group?: string) => void;
  readonly onSelect: (id: string) => void;
}

const ROUND_TYPE_KEY = {
  standart: 'roundNormal',
  final: 'roundFinal',
} as const;

/** Round name, type and info, plus the themes of the round (mockup screen 03). */
export function RoundEditor({ round, themes, onApply, onSelect }: RoundEditorProps) {
  const { t, count } = useT();
  const ref = { id: round.id };
  const group = (field: string): string => `round:${round.id}:${field}`;

  const setType = (type: string): void => {
    if (type !== 'standart' && type !== 'final') {
      return;
    }
    if (type === round.type) {
      return;
    }
    onApply({ op: 'round.setType', params: { round: ref, type } }, group('type'));
  };

  const setInfo = (
    field: 'comments' | 'sources' | 'authors',
    patch: Record<string, unknown>,
  ): void => {
    onApply({ op: 'round.setInfo', params: { node: ref, ...patch } }, group(`info:${field}`));
  };

  return (
    <div className={styles.body} data-testid="round-editor">
      <div className={ui.card}>
        <div className={ui.cardBody}>
          <div className={structure.form}>
            <div className={styles.grid2}>
              <div className={styles.field}>
                <label htmlFor="round-name">{t('name')}</label>
                <CommitField
                  value={round.name}
                  onCommit={(value) =>
                    onApply(
                      { op: 'round.rename', params: { round: ref, name: value } },
                      group('name'),
                    )
                  }
                  inputClassName={styles.input}
                  id="round-name"
                  testId="round-name"
                  ariaLabel={t('name')}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="round-type">{t('roundType')}</label>
                <select
                  id="round-type"
                  className={styles.select}
                  value={round.type}
                  data-testid="round-type"
                  onChange={(event) => setType(event.target.value)}
                >
                  {(['standart', 'final'] as const).map((type) => (
                    <option key={type} value={type}>
                      {t(ROUND_TYPE_KEY[type])}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className={styles.field}>
              <label htmlFor="round-comment">{t('comment')}</label>
              <CommitField
                value={round.info.comments}
                multiline
                rows={2}
                onCommit={(value) => setInfo('comments', { comments: value })}
                inputClassName={styles.textarea}
                id="round-comment"
                testId="round-comment"
                ariaLabel={t('comment')}
              />
            </div>

            <div className={styles.grid2}>
              <div className={styles.field}>
                <label htmlFor="round-sources">{t('sources')}</label>
                <CommitField
                  value={round.info.sources.join(', ')}
                  onCommit={(value) => setInfo('sources', { sources: splitList(value) })}
                  inputClassName={styles.input}
                  id="round-sources"
                  testId="round-sources"
                  ariaLabel={t('sources')}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="round-authors">{t('authors')}</label>
                <CommitField
                  value={round.info.authors.join(', ')}
                  onCommit={(value) => setInfo('authors', { authors: splitList(value) })}
                  inputClassName={styles.input}
                  id="round-authors"
                  testId="round-authors"
                  ariaLabel={t('authors')}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {round.type === 'final' ? (
        <div className={styles.hint} data-testid="round-final-hint">
          <Icon name="info" size={14} />
          <span>{t('finalRoundHint')}</span>
        </div>
      ) : null}

      <div className={ui.card}>
        <div className={ui.cardHead}>
          {t('themesLabel')} · {themes.length}
        </div>
        <div className={ui.cardBody}>
          {themes.length === 0 ? (
            <div className={structure.empty}>{t('noThemes')}</div>
          ) : (
            <div className={structure.list}>
              {themes.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  className={structure.row}
                  data-testid={`round-theme-${theme.id}`}
                  onClick={() => onSelect(theme.id)}
                >
                  <Icon name="layers" size={13} />
                  <span className={structure.rowText}>{theme.name}</span>
                  <span className={structure.rowCount}>
                    {theme.questions.length} {count('question', theme.questions.length)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
