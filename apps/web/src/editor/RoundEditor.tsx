import type { OpCall, Round, Theme } from '@siqraft/core';

import { Icon } from '../components/Icon.js';
import { InlineSelect } from '../components/InlineSelect.js';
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
  const { t } = useT();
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

  const addTheme = (): void => {
    const name = t('newThemeName', { n: themes.length + 1 });
    onApply({ op: 'theme.add', params: { round: ref, name } }, group('addTheme'));
  };

  const typeOptions = (['standart', 'final'] as const).map((type) => ({
    value: type,
    label: t(ROUND_TYPE_KEY[type]),
  }));

  return (
    <div className={styles.body} data-testid="round-editor">
      <div className={structure.column}>
        <div className={structure.titleBlock}>
          <CommitField
            value={round.name}
            onCommit={(value) =>
              onApply({ op: 'round.rename', params: { round: ref, name: value } }, group('name'))
            }
            inputClassName={structure.nameInput}
            id="round-name"
            testId="round-name"
            ariaLabel={t('name')}
          />
          <div className={structure.meta}>
            <InlineSelect
              value={round.type}
              options={typeOptions}
              onChange={setType}
              ariaLabel={t('roundType')}
              testId="round-type"
            />
          </div>
        </div>

        <div className={structure.sections}>
          <div className={structure.section}>
            <label className={structure.label} htmlFor="round-comment">
              {t('comment')}
            </label>
            <CommitField
              value={round.info.comments}
              placeholder={t('commentPlaceholder')}
              multiline
              autoGrow
              rows={1}
              onCommit={(value) => setInfo('comments', { comments: value })}
              inputClassName={`${ui.field} ${structure.fieldTextarea}`}
              id="round-comment"
              testId="round-comment"
              ariaLabel={t('comment')}
            />
          </div>

          <div className={structure.section}>
            <label className={structure.label} htmlFor="round-sources">
              {t('sources')}
            </label>
            <CommitField
              value={round.info.sources.join(', ')}
              placeholder={t('sourcesPlaceholder')}
              onCommit={(value) => setInfo('sources', { sources: splitList(value) })}
              inputClassName={`${ui.field} ${structure.fieldText}`}
              id="round-sources"
              testId="round-sources"
              ariaLabel={t('sources')}
            />
          </div>

          <div className={structure.section}>
            <label className={structure.label} htmlFor="round-authors">
              {t('authors')}
            </label>
            <CommitField
              value={round.info.authors.join(', ')}
              placeholder={t('authorsPlaceholder')}
              onCommit={(value) => setInfo('authors', { authors: splitList(value) })}
              inputClassName={`${ui.field} ${structure.fieldText}`}
              id="round-authors"
              testId="round-authors"
              ariaLabel={t('authors')}
            />
          </div>
        </div>

        {round.type === 'final' ? (
          <div className={ui.hint} data-testid="round-final-hint">
            <Icon name="info" size={14} />
            <span>{t('finalRoundHint')}</span>
          </div>
        ) : null}

        <section className={structure.listSection}>
          <div className={structure.label}>
            {t('themesLabel')} · {themes.length}
          </div>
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
                  <span className={structure.rowText}>{theme.name}</span>
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className={structure.addRow}
            data-testid="add-round-theme"
            onClick={addTheme}
          >
            + {t('add')}
          </button>
        </section>
      </div>
    </div>
  );
}
