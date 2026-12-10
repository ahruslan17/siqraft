import { useState } from 'react';
import { hasCredit, isEditedCredit, type OpCall } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import { useT } from '../i18n/index.js';
import ui from '../styles/ui.module.css';
import { CommitField } from './CommitField.js';
import { splitList } from './helpers.js';
import styles from './QuestionEditor.module.css';
import structure from './StructureEditor.module.css';

export interface PackageEditorProps {
  readonly pkg: PackageJson;
  /** Names of the `Images` media entries, used by the logo picker. */
  readonly images: readonly string[];
  readonly onApply: (call: OpCall, group?: string) => void;
}

/**
 * Package properties, screen 03 of the mockup: metadata goes through
 * `package.setMeta`, authors/sources/comment/global text through
 * `package.setInfo` (C11).
 */
export function PackageEditor({ pkg, images, onApply }: PackageEditorProps) {
  const { t } = useT();
  const [tagDraft, setTagDraft] = useState('');
  const group = (field: string): string => `package:${field}`;

  const setMeta = (field: string, patch: Record<string, unknown>): void => {
    onApply({ op: 'package.setMeta', params: patch }, group(field));
  };

  const setInfo = (
    field: 'authors' | 'sources' | 'comments',
    patch: Record<string, unknown>,
  ): void => {
    onApply({ op: 'package.setInfo', params: patch }, group(`info:${field}`));
  };

  const setDifficulty = (value: string): void => {
    const difficulty = Number.parseInt(value, 10);
    if (!Number.isInteger(difficulty) || difficulty < 0 || difficulty > 10) {
      return;
    }
    if (difficulty === pkg.difficulty) {
      return;
    }
    setMeta('difficulty', { difficulty });
  };

  const addTag = (): void => {
    const tag = tagDraft.trim();
    if (tag === '') {
      return;
    }
    setTagDraft('');
    if (pkg.tags.includes(tag)) {
      return;
    }
    setMeta('tags', { tags: [...pkg.tags, tag] });
  };

  const removeTag = (index: number): void => {
    setMeta('tags', { tags: pkg.tags.filter((_, at) => at !== index) });
  };

  const logo = pkg.logo.startsWith('@') ? pkg.logo.slice(1) : pkg.logo;
  const logoOptions = logo !== '' && !images.includes(logo) ? [...images, logo] : images;

  // R-CREDIT-3: the checkbox reflects the model — an exact block or a
  // hand-edited one both count as "on". Unchecking removes only exact blocks.
  const creditEdited = isEditedCredit(pkg.info.comments);
  const creditOn = hasCredit(pkg.info.comments) || creditEdited;

  const setCredit = (enabled: boolean): void => {
    onApply({ op: 'package.setCredit', params: { enabled } }, 'package:credit');
  };

  return (
    <div className={styles.body} data-testid="package-editor">
      <div className={ui.card}>
        <div className={ui.cardHead}>{t('packProps')}</div>
        <div className={ui.cardBody}>
          <div className={structure.form}>
            <div className={styles.field}>
              <label htmlFor="package-name">{t('name')}</label>
              <CommitField
                value={pkg.name}
                onCommit={(value) => setMeta('name', { name: value })}
                inputClassName={styles.input}
                id="package-name"
                testId="package-name"
                ariaLabel={t('name')}
              />
            </div>

            <div className={styles.grid2}>
              <div className={styles.field}>
                <label htmlFor="package-authors">{t('authors')}</label>
                <CommitField
                  value={pkg.info.authors.join(', ')}
                  onCommit={(value) => setInfo('authors', { authors: splitList(value) })}
                  inputClassName={styles.input}
                  id="package-authors"
                  testId="package-authors"
                  ariaLabel={t('authors')}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="package-difficulty">{t('difficulty')}</label>
                <CommitField
                  value={String(pkg.difficulty)}
                  type="number"
                  min={0}
                  max={10}
                  onCommit={setDifficulty}
                  inputClassName={styles.input}
                  id="package-difficulty"
                  testId="package-difficulty"
                  ariaLabel={t('difficulty')}
                />
              </div>
            </div>

            <div className={styles.grid2}>
              <div className={styles.field}>
                <label htmlFor="package-language">{t('packageLanguage')}</label>
                <CommitField
                  value={pkg.language}
                  onCommit={(value) => setMeta('language', { language: value })}
                  inputClassName={styles.input}
                  id="package-language"
                  testId="package-language"
                  ariaLabel={t('packageLanguage')}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="package-publisher">{t('publisher')}</label>
                <CommitField
                  value={pkg.publisher}
                  onCommit={(value) => setMeta('publisher', { publisher: value })}
                  inputClassName={styles.input}
                  id="package-publisher"
                  testId="package-publisher"
                  ariaLabel={t('publisher')}
                />
              </div>
            </div>

            <div className={styles.grid2}>
              <div className={styles.field}>
                <label htmlFor="package-date">{t('date')}</label>
                <CommitField
                  value={pkg.date}
                  onCommit={(value) => setMeta('date', { date: value })}
                  inputClassName={styles.input}
                  id="package-date"
                  testId="package-date"
                  ariaLabel={t('date')}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="package-restriction">{t('restriction')}</label>
                <CommitField
                  value={pkg.restriction}
                  onCommit={(value) => setMeta('restriction', { restriction: value })}
                  inputClassName={styles.input}
                  id="package-restriction"
                  testId="package-restriction"
                  ariaLabel={t('restriction')}
                />
              </div>
            </div>

            <div className={styles.field}>
              <label htmlFor="package-tag-input">{t('tags')}</label>
              <div className={structure.chips}>
                {pkg.tags.map((tag, index) => (
                  <span
                    key={`${tag}-${index}`}
                    className={ui.chip}
                    data-testid={`package-tag-${index}`}
                  >
                    {tag}
                    <button
                      type="button"
                      title={t('remove')}
                      aria-label={`${t('remove')}: ${tag}`}
                      data-testid={`package-tag-remove-${index}`}
                      onClick={() => removeTag(index)}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <input
                  id="package-tag-input"
                  className={structure.tagInput}
                  value={tagDraft}
                  placeholder={t('addTag')}
                  aria-label={t('addTag')}
                  data-testid="package-tag-input"
                  onChange={(event) => setTagDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      addTag();
                    }
                  }}
                  onBlur={addTag}
                />
              </div>
            </div>

            <div className={styles.grid2}>
              <div className={styles.field}>
                <label htmlFor="package-logo">{t('logo')}</label>
                <select
                  id="package-logo"
                  className={styles.select}
                  value={logo}
                  data-testid="package-logo"
                  onChange={(event) =>
                    setMeta('logo', { logo: event.target.value === '' ? null : event.target.value })
                  }
                >
                  <option value="">{t('logoNone')}</option>
                  {logoOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div className={styles.field}>
                <label htmlFor="package-comment">{t('comment')}</label>
                <CommitField
                  value={pkg.info.comments}
                  multiline
                  rows={4}
                  onCommit={(value) => setInfo('comments', { comments: value })}
                  inputClassName={styles.textarea}
                  id="package-comment"
                  testId="package-comment"
                  ariaLabel={t('comment')}
                />
              </div>
            </div>

            <div className={styles.field}>
              <label className={structure.credit}>
                <input
                  type="checkbox"
                  checked={creditOn}
                  onChange={(event) => setCredit(event.target.checked)}
                  data-testid="package-credit"
                  aria-label={t('creditLabel')}
                />
                <span className={structure.creditText}>
                  <span>{t('creditLabel')}</span>
                  <span className={structure.creditHint}>{t('creditHint')}</span>
                </span>
              </label>
              {creditEdited ? (
                <div className={ui.hint} data-testid="package-credit-edited">
                  <span>{t('creditEditedHint')}</span>
                </div>
              ) : null}
            </div>

            <div className={styles.field}>
              <label htmlFor="package-sources">{t('sources')}</label>
              <CommitField
                value={pkg.info.sources.join(', ')}
                onCommit={(value) => setInfo('sources', { sources: splitList(value) })}
                inputClassName={styles.input}
                id="package-sources"
                testId="package-sources"
                ariaLabel={t('sources')}
              />
            </div>

            {images.length === 0 ? (
              <div className={ui.hint}>
                <span>{t('logoMediaHint')}</span>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
