import { useState } from 'react';
import { hasCredit, isEditedCredit, type OpCall } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import type { UiBackend } from '../backend/types.js';
import { InlineSelect } from '../components/InlineSelect.js';
import { useT } from '../i18n/index.js';
import { MediaPreview } from '../media/MediaPreview.js';
import ui from '../styles/ui.module.css';
import { CommitField } from './CommitField.js';
import { splitList } from './helpers.js';
import styles from './QuestionEditor.module.css';
import structure from './StructureEditor.module.css';

export interface PackageEditorProps {
  readonly pkg: PackageJson;
  /** Names of the `Images` media entries, used by the logo picker. */
  readonly images: readonly string[];
  readonly backend: UiBackend;
  readonly docId: string;
  readonly onApply: (call: OpCall, group?: string) => void;
}

function LogoPreview({
  backend,
  docId,
  logo,
  missingLabel,
}: {
  readonly backend: UiBackend;
  readonly docId: string;
  readonly logo: string;
  readonly missingLabel: string;
}) {
  const file = logo.startsWith('@') ? logo.slice(1) : logo;
  if (/^https?:\/\//i.test(file)) {
    return <img src={file} alt="" data-testid="package-logo-preview" />;
  }
  return (
    <MediaPreview
      backend={backend}
      docId={docId}
      category="Images"
      name={file}
      missingLabel={missingLabel}
      testId="package-logo-preview"
    />
  );
}

/**
 * Package properties, screen 03 of the mockup: metadata goes through
 * `package.setMeta`, authors/sources/comment/global text through
 * `package.setInfo` (C11).
 */
export function PackageEditor({ pkg, images, backend, docId, onApply }: PackageEditorProps) {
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
  const imageOptions = logo !== '' && !images.includes(logo) ? [...images, logo] : images;
  const logoOptions = [
    { value: '', label: t('logoNone') },
    ...imageOptions.map((name) => ({ value: name, label: name })),
  ];

  // R-CREDIT-3: the checkbox reflects the model — an exact block or a
  // hand-edited one both count as "on". Unchecking removes only exact blocks.
  const creditEdited = isEditedCredit(pkg.info.comments);
  const creditOn = hasCredit(pkg.info.comments) || creditEdited;

  const setCredit = (enabled: boolean): void => {
    onApply({ op: 'package.setCredit', params: { enabled } }, 'package:credit');
  };

  return (
    <div className={styles.body} data-testid="package-editor">
      <div className={structure.column}>
        <div className={structure.titleBlock}>
          <CommitField
            value={pkg.name}
            onCommit={(value) => setMeta('name', { name: value })}
            inputClassName={structure.nameInput}
            id="package-name"
            testId="package-name"
            ariaLabel={t('name')}
          />
        </div>

        <div className={structure.fields}>
          <div className={structure.fieldRow}>
            <label className={structure.fieldLabel} htmlFor="package-authors">
              {t('authors')}
            </label>
            <CommitField
              value={pkg.info.authors.join(', ')}
              placeholder={t('authorsPlaceholder')}
              onCommit={(value) => setInfo('authors', { authors: splitList(value) })}
              inputClassName={`${ui.field} ${structure.lineField}`}
              id="package-authors"
              testId="package-authors"
              ariaLabel={t('authors')}
            />
          </div>

          <div className={structure.fieldRow}>
            <label className={structure.fieldLabel} htmlFor="package-difficulty">
              {t('difficulty')}
            </label>
            <CommitField
              value={String(pkg.difficulty)}
              placeholder={t('difficultyPlaceholder')}
              type="number"
              min={0}
              max={10}
              onCommit={setDifficulty}
              inputClassName={`${ui.field} ${structure.difficultyField}`}
              id="package-difficulty"
              testId="package-difficulty"
              ariaLabel={t('difficulty')}
            />
          </div>

          <div className={structure.fieldRow}>
            <label className={structure.fieldLabel} htmlFor="package-language">
              {t('packageLanguage')}
            </label>
            <CommitField
              value={pkg.language}
              placeholder={t('packageLanguagePlaceholder')}
              onCommit={(value) => setMeta('language', { language: value })}
              inputClassName={`${ui.field} ${structure.lineField}`}
              id="package-language"
              testId="package-language"
              ariaLabel={t('packageLanguage')}
            />
          </div>

          <div className={structure.fieldRow}>
            <label className={structure.fieldLabel} htmlFor="package-publisher">
              {t('publisher')}
            </label>
            <CommitField
              value={pkg.publisher}
              placeholder={t('publisherPlaceholder')}
              onCommit={(value) => setMeta('publisher', { publisher: value })}
              inputClassName={`${ui.field} ${structure.lineField}`}
              id="package-publisher"
              testId="package-publisher"
              ariaLabel={t('publisher')}
            />
          </div>

          <div className={structure.fieldRow}>
            <label className={structure.fieldLabel} htmlFor="package-date">
              {t('date')}
            </label>
            <CommitField
              value={pkg.date}
              placeholder={t('datePlaceholder')}
              onCommit={(value) => setMeta('date', { date: value })}
              inputClassName={`${ui.field} ${structure.lineField}`}
              id="package-date"
              testId="package-date"
              ariaLabel={t('date')}
            />
          </div>

          <div className={structure.fieldRow}>
            <label className={structure.fieldLabel} htmlFor="package-restriction">
              {t('restriction')}
            </label>
            <CommitField
              value={pkg.restriction}
              placeholder={t('restrictionPlaceholder')}
              onCommit={(value) => setMeta('restriction', { restriction: value })}
              inputClassName={`${ui.field} ${structure.lineField}`}
              id="package-restriction"
              testId="package-restriction"
              ariaLabel={t('restriction')}
            />
          </div>

          <div className={structure.fieldRow}>
            <label className={structure.fieldLabel} htmlFor="package-tag-input">
              {t('tags')}
            </label>
            <div className={structure.tags}>
              {pkg.tags.map((tag, index) => (
                <span
                  key={`${tag}-${index}`}
                  className={structure.tag}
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

          <div className={structure.fieldRow}>
            <span className={structure.fieldLabel}>{t('logo')}</span>
            <div className={structure.logoRow}>
              <InlineSelect
                value={logo}
                options={logoOptions}
                onChange={(value) => setMeta('logo', { logo: value === '' ? null : value })}
                ariaLabel={t('logo')}
                testId="package-logo"
              />
              {logo !== '' ? (
                <div className={structure.logoPreview}>
                  <LogoPreview
                    backend={backend}
                    docId={docId}
                    logo={logo}
                    missingLabel={t('mediaMissingHint')}
                  />
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div className={structure.sections}>
          <div className={structure.section}>
            <label className={structure.label} htmlFor="package-comment">
              {t('comment')}
            </label>
            <CommitField
              value={pkg.info.comments}
              placeholder={t('commentPlaceholder')}
              multiline
              autoGrow
              rows={1}
              onCommit={(value) => setInfo('comments', { comments: value })}
              inputClassName={`${ui.field} ${structure.fieldTextarea}`}
              id="package-comment"
              testId="package-comment"
              ariaLabel={t('comment')}
            />
          </div>

          <div className={structure.section}>
            <label className={structure.label} htmlFor="package-sources">
              {t('sources')}
            </label>
            <CommitField
              value={pkg.info.sources.join(', ')}
              placeholder={t('sourcesPlaceholder')}
              onCommit={(value) => setInfo('sources', { sources: splitList(value) })}
              inputClassName={`${ui.field} ${structure.fieldText}`}
              id="package-sources"
              testId="package-sources"
              ariaLabel={t('sources')}
            />
          </div>
        </div>

        <div className={structure.creditField}>
          <label className={structure.credit}>
            <input
              type="checkbox"
              checked={creditOn}
              onChange={(event) => setCredit(event.target.checked)}
              data-testid="package-credit"
              aria-label={t('creditLabel')}
            />
            <span className={structure.creditText}>
              <span className={structure.creditName}>{t('creditLabel')}</span>
              <span className={structure.creditHint}>{t('creditHint')}</span>
            </span>
          </label>
          {creditEdited ? (
            <div
              className={`${ui.hint} ${structure.creditEdited}`}
              data-testid="package-credit-edited"
            >
              <span>{t('creditEditedHint')}</span>
            </div>
          ) : null}
        </div>

        {images.length === 0 ? (
          <div className={ui.hint}>
            <span>{t('logoMediaHint')}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
