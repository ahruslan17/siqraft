import { useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  QUESTION_TYPES,
  type Author,
  type ContentItem,
  type Issue,
  type NodeGetResult,
  type OpCall,
  type Question,
} from '@siqraft/core';

import { bytesToBase64 } from '../backend/base64.js';
import type { UiBackend } from '../backend/types.js';
import { Icon, type IconName } from '../components/Icon.js';
import { agentName } from '../history/model.js';
import { useT, type MessageKey } from '../i18n/index.js';
import {
  acceptFor,
  categoryForFile,
  categoryForType,
  CATEGORY_BY_KIND,
  type MediaKind,
} from '../media/media-utils.js';
import { MediaPreview } from '../media/MediaPreview.js';
import ui from '../styles/ui.module.css';
import { AnswerList } from './AnswerList.js';
import { AnswerOptions } from './AnswerOptions.js';
import { CommitField } from './CommitField.js';
import {
  answerOptionsOf,
  answerTypeOf,
  contentItemsInput,
  newTextItem,
  questionContentItems,
  splitList,
  type AnswerType,
} from './helpers.js';
import { TypeParams } from './type-params/TypeParams.js';
import styles from './QuestionEditor.module.css';

export interface QuestionEditorProps {
  readonly question: Question;
  readonly breadcrumb: string;
  readonly issues: readonly Issue[];
  readonly backend: UiBackend;
  readonly docId: string;
  readonly agentChanged: boolean;
  readonly agentChangedAt: Date | null;
  readonly agentChangedBy: Author | null;
  readonly onVerify: () => void;
  readonly onApply: (call: OpCall, group?: string) => void;
}

const MEDIA_KINDS: readonly MediaKind[] = ['image', 'audio', 'video'];

const MEDIA_ICON: Record<MediaKind, IconName> = {
  image: 'image',
  audio: 'sound',
  video: 'video',
};

const MEDIA_LABEL: Record<MediaKind, MessageKey> = {
  image: 'image',
  audio: 'sound',
  video: 'video',
};

const QUESTION_TYPE_KEY: Record<string, MessageKey> = {
  '': 'typeNormal',
  stake: 'typeStake',
  stakeAll: 'typeStakeAll',
  secret: 'typeSecret',
  secretPublicPrice: 'typeSecretPublicPrice',
  secretNoQuestion: 'typeSecretNoQuestion',
  noRisk: 'typeNoRisk',
  forAll: 'typeForAll',
};

const ANSWER_TYPE_KEY: Record<AnswerType, MessageKey> = {
  text: 'answerTypeText',
  select: 'answerTypeSelect',
  number: 'answerTypeNumber',
  point: 'answerTypePoint',
};

const CONTENT_ICON: Record<string, IconName> = {
  text: 'text',
  image: 'image',
  audio: 'sound',
  sound: 'sound',
  video: 'video',
  html: 'globe',
};

const CONTENT_LABEL: Record<string, MessageKey> = {
  text: 'text',
  image: 'image',
  audio: 'sound',
  sound: 'sound',
  video: 'video',
  html: 'html',
};

function contentIcon(type: string): IconName {
  return CONTENT_ICON[type] ?? 'text';
}

function contentLabel(type: string): MessageKey {
  return CONTENT_LABEL[type] ?? 'contentElement';
}

/** The centre pane for one question: price, type, content, answers and info. */
export function QuestionEditor({
  question,
  breadcrumb,
  issues,
  backend,
  docId,
  agentChanged,
  agentChangedAt,
  agentChangedBy,
  onVerify,
  onApply,
}: QuestionEditorProps) {
  const { t, issueText, lang } = useT();
  const ref = { id: question.id };
  const group = (field: string): string => `q:${question.id}:${field}`;
  const agentTime =
    agentChangedAt === null
      ? null
      : agentChangedAt.toLocaleTimeString(lang === 'ru' ? 'ru-RU' : 'en-US', {
          hour: '2-digit',
          minute: '2-digit',
        });
  const agentLabel = agentChangedBy === null ? null : agentName(agentChangedBy);

  const content = questionContentItems(question);
  const answerType = answerTypeOf(question);
  const options = answerOptionsOf(question);

  const setPrice = (value: string): void => {
    if (value === String(question.price)) {
      return;
    }
    const price = Number.parseInt(value, 10);
    if (!Number.isFinite(price) || price < -1) {
      return;
    }
    onApply({ op: 'question.setPrice', params: { question: ref, price } }, group('price'));
  };

  const setType = (type: string): void => {
    if (type === question.type) {
      return;
    }
    onApply({ op: 'question.setType', params: { question: ref, type } }, group('type'));
  };

  const setAnswerType = (type: AnswerType): void => {
    onApply(
      { op: 'question.setAnswerType', params: { question: ref, answerType: type } },
      group('answerType'),
    );
  };

  const setOptions = (values: string[]): void => {
    onApply(
      {
        op: 'question.setAnswerType',
        params: { question: ref, answerType: 'select', options: values },
      },
      group('answerOptions'),
    );
  };

  const setContent = (items: readonly ContentItem[]): void => {
    onApply(
      {
        op: 'question.setContent',
        params: { question: ref, items: contentItemsInput(items) },
      },
      group('content'),
    );
  };

  const setText = (index: number, text: string): void => {
    onApply(
      { op: 'content.setText', params: { question: ref, param: 'question', index, text } },
      group(`content:${index}`),
    );
  };

  const addText = (): void => {
    onApply(
      {
        op: 'question.setContent',
        params: { question: ref, items: [...contentItemsInput(content), newTextItem('')] },
      },
      group('contentAdd'),
    );
  };

  const removeItem = (index: number): void => {
    setContent(content.filter((_, at) => at !== index));
  };

  const [mediaError, setMediaError] = useState<string | null>(null);
  const [addingMedia, setAddingMedia] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  const inputFor = (kind: MediaKind): HTMLInputElement | null => {
    switch (kind) {
      case 'image':
        return imageInput.current;
      case 'audio':
        return audioInput.current;
      case 'video':
        return videoInput.current;
    }
  };

  const addMedia = async (kind: MediaKind, files: readonly File[]): Promise<void> => {
    if (files.length === 0) {
      return;
    }
    setAddingMedia(true);
    setMediaError(null);
    const addedItems: Record<string, unknown>[] = [];
    let failure: string | null = null;

    for (const file of files) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const result = await backend['media.add']({
          docId,
          category: CATEGORY_BY_KIND[kind],
          name: file.name,
          base64: bytesToBase64(bytes),
        });
        addedItems.push({ type: kind, value: result.name });
      } catch (cause) {
        failure = t('mediaAddFailed', {
          name: file.name,
          message: cause instanceof Error ? cause.message : String(cause),
        });
      }
    }

    setAddingMedia(false);
    if (failure !== null) {
      setMediaError(failure);
    }
    if (addedItems.length > 0) {
      // Re-read the node so a concurrently committed text edit is not lost.
      const current = (await backend['doc.query']({
        docId,
        call: { query: 'node.get', params: { node: ref } },
      })) as NodeGetResult;
      const latest = current.kind === 'question' ? questionContentItems(current.node) : content;
      onApply(
        {
          op: 'question.setContent',
          params: { question: ref, items: [...contentItemsInput(latest), ...addedItems] },
        },
        group('contentAdd'),
      );
    }
  };

  const dropMedia = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const files = event.dataTransfer.files;
    const first = files[0];
    if (first === undefined) {
      return;
    }
    const category = categoryForFile(first);
    const kind: MediaKind | undefined =
      category === 'Images'
        ? 'image'
        : category === 'Audio'
          ? 'audio'
          : category === 'Video'
            ? 'video'
            : undefined;
    if (kind === undefined) {
      setMediaError(t('mediaUnsupported', { name: first.name }));
      return;
    }
    void addMedia(kind, Array.from(files));
  };

  const setInfo = (field: 'comments' | 'sources' | 'authors', value: string): void => {
    const patch = field === 'comments' ? { comments: value } : { [field]: splitList(value) };
    onApply({ op: 'question.setInfo', params: { node: ref, ...patch } }, group(`info:${field}`));
  };

  return (
    <main className={styles.main} data-testid="question-editor">
      <div className={styles.head}>
        <div className={styles.title}>
          <Icon name="list" size={14} />
          {t('kindQuestion')}
          <span className={styles.dim}>{breadcrumb}</span>
          {agentChanged ? (
            <span className={styles.agentBadge} data-testid="question-agent-badge">
              {t('agentBadge')}
            </span>
          ) : null}
        </div>
        {agentChanged ? (
          <div className={styles.headActions}>
            <button
              type="button"
              className={ui.btnSmall}
              onClick={onVerify}
              title={t('agentVerifyTitle')}
              data-testid="agent-verify"
            >
              <Icon name="check" size={12} />
              {t('agentVerify')}
            </button>
          </div>
        ) : null}
      </div>

      <div className={styles.body}>
        {issues.length > 0 ? (
          <div className={styles.issues} data-testid="question-issues">
            <div className={styles.issuesHead}>{t('questionIssues')}</div>
            <ul className={styles.issueList}>
              {issues.map((issue, index) => (
                <li
                  key={`${issue.code}-${index}`}
                  className={
                    issue.severity === 'error'
                      ? `${styles.issue} ${styles.issueError}`
                      : `${styles.issue} ${styles.issueWarning}`
                  }
                >
                  <Icon name={issue.severity === 'error' ? 'alertCircle' : 'info'} size={12} />
                  <span>{issueText(issue)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className={ui.card}>
          <div className={styles.metabar}>
            <div className={styles.metabarField}>
              <label htmlFor="question-price">{t('price')}</label>
              <div className={styles.priceField}>
                <CommitField
                  value={String(question.price)}
                  type="number"
                  min={-1}
                  onCommit={setPrice}
                  inputClassName={styles.input}
                  id="question-price"
                  testId="question-price"
                  ariaLabel={t('price')}
                />
              </div>
            </div>
            <div className={styles.metabarField}>
              <label htmlFor="question-type">{t('questionType')}</label>
              <select
                id="question-type"
                className={styles.select}
                value={question.type}
                data-testid="question-type"
                onChange={(event) => setType(event.target.value)}
              >
                {QUESTION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(QUESTION_TYPE_KEY[type] ?? 'typeNormal')}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.metabarField}>
              <label htmlFor="answer-type">{t('answerType')}</label>
              <select
                id="answer-type"
                className={styles.select}
                value={answerType}
                data-testid="answer-type"
                onChange={(event) => setAnswerType(event.target.value as AnswerType)}
              >
                {(Object.keys(ANSWER_TYPE_KEY) as AnswerType[]).map((type) => (
                  <option key={type} value={type}>
                    {t(ANSWER_TYPE_KEY[type])}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <TypeParams question={question} issues={issues} onApply={onApply} />

        <div className={ui.card}>
          <div className={ui.cardHead}>
            {t('questionContent')}
            <span className={styles.cardActions}>
              <button
                type="button"
                className={ui.btnSmall}
                onClick={addText}
                data-testid="add-content-text"
              >
                <Icon name="plus" size={12} />
                {t('addElement')}
              </button>
            </span>
          </div>
          <div
            className={ui.cardBody}
            data-testid="content-dropzone"
            onDragOver={(event) => {
              event.preventDefault();
            }}
            onDrop={dropMedia}
          >
            <div className={styles.mediaBar}>
              <span className={styles.mediaBarLabel}>{t('addMedia')}</span>
              {MEDIA_KINDS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className={ui.btnSmall}
                  data-testid={`add-content-${kind}`}
                  disabled={addingMedia}
                  onClick={() => inputFor(kind)?.click()}
                >
                  <Icon name={MEDIA_ICON[kind]} size={12} />
                  {t(MEDIA_LABEL[kind])}
                </button>
              ))}
              <span className={styles.mediaHint}>{t('mediaDropHint')}</span>
            </div>
            {mediaError !== null ? (
              <div className={styles.mediaError} role="alert">
                <Icon name="alertCircle" size={13} />
                {mediaError}
              </div>
            ) : null}
            <div className={styles.elements}>
              {content.map((item, index) => {
                const category = categoryForType(item.type);
                return (
                  <div key={`content-${index}`} className={styles.el}>
                    <span className={styles.elGrip}>
                      <Icon name="list" size={13} />
                    </span>
                    <span className={styles.elKind}>
                      <Icon name={contentIcon(item.type)} size={13} />
                    </span>
                    <div className={styles.elBody}>
                      <span className={styles.elLabel}>{t(contentLabel(item.type))}</span>
                      {item.type === 'text' ? (
                        <CommitField
                          value={item.value}
                          onCommit={(text) => setText(index, text)}
                          inputClassName={styles.elInput}
                          testId={`content-text-${index}`}
                          ariaLabel={`${t('questionContent')} ${index + 1}`}
                        />
                      ) : category !== undefined && item.isRef ? (
                        <div className={styles.elMedia}>
                          <MediaPreview
                            backend={backend}
                            docId={docId}
                            category={category}
                            name={item.value}
                            missingLabel={t('mediaMissingHint')}
                            testId={`content-media-${index}`}
                          />
                          <span className={styles.elPlate}>
                            {t('fileMedia', { name: item.value })}
                          </span>
                        </div>
                      ) : (
                        <span className={styles.elPlate}>
                          {item.isRef
                            ? t('fileMedia', { name: item.value })
                            : `${t('externalMedia')}: ${item.value}`}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      className={ui.iconBtn}
                      title={t('remove')}
                      aria-label={t('remove')}
                      data-testid={`remove-content-${index}`}
                      onClick={() => removeItem(index)}
                    >
                      <Icon name="x" size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className={styles.mediaLimits}>
              <Icon name="info" size={12} />
              <span>{t('mediaLimitHint')}</span>
            </div>
            {MEDIA_KINDS.map((kind) => (
              <input
                key={kind}
                ref={kind === 'image' ? imageInput : kind === 'audio' ? audioInput : videoInput}
                type="file"
                accept={acceptFor(CATEGORY_BY_KIND[kind])}
                className={ui.visuallyHidden}
                data-testid={`media-file-${kind}`}
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = '';
                  void addMedia(kind, files);
                }}
              />
            ))}
          </div>
        </div>

        <div className={styles.grid2}>
          <AnswerList
            side="right"
            values={question.right}
            onCommit={(right) =>
              onApply(
                { op: 'question.setAnswers', params: { question: ref, right } },
                group('answers:right'),
              )
            }
          />
          <AnswerList
            side="wrong"
            values={question.wrong}
            onCommit={(wrong) =>
              onApply(
                {
                  op: 'question.setAnswers',
                  params: { question: ref, right: question.right, wrong },
                },
                group('answers:wrong'),
              )
            }
          />
        </div>

        {answerType === 'select' ? <AnswerOptions values={options} onCommit={setOptions} /> : null}

        <div className={ui.card}>
          <div className={ui.cardHead}>
            {t('comment')} · {t('sources')} · {t('authors')}
          </div>
          <div className={ui.cardBody}>
            <div className={styles.grid3}>
              <div className={styles.field}>
                <label htmlFor="question-comment">{t('comment')}</label>
                <CommitField
                  value={question.info.comments}
                  multiline
                  rows={2}
                  onCommit={(value) => setInfo('comments', value)}
                  inputClassName={styles.textarea}
                  id="question-comment"
                  testId="question-comment"
                  ariaLabel={t('comment')}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="question-sources">{t('sources')}</label>
                <CommitField
                  value={question.info.sources.join(', ')}
                  onCommit={(value) => setInfo('sources', value)}
                  inputClassName={styles.input}
                  id="question-sources"
                  testId="question-sources"
                  ariaLabel={t('sources')}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="question-authors">{t('authors')}</label>
                <CommitField
                  value={question.info.authors.join(', ')}
                  onCommit={(value) => setInfo('authors', value)}
                  inputClassName={styles.input}
                  id="question-authors"
                  testId="question-authors"
                  ariaLabel={t('authors')}
                />
              </div>
            </div>
          </div>
        </div>

        {agentChanged ? (
          <div className={styles.agentNotice} role="note" data-testid="agent-notice">
            <Icon name="sparkle" size={13} />
            <span>
              {agentTime === null || agentLabel === null
                ? t('agentUnverifiedBy', { name: agentLabel ?? t('agent') })
                : t('agentUnverified', { time: agentTime, name: agentLabel })}
            </span>
          </div>
        ) : null}
      </div>
    </main>
  );
}
