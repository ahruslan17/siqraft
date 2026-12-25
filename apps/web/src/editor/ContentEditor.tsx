import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import type { ContentItem, NodeGetResult, OpCall, Question } from '@siqraft/core';

import { bytesToBase64 } from '../backend/base64.js';
import type { UiBackend } from '../backend/types.js';
import { Icon, type IconName } from '../components/Icon.js';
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
import { CommitField } from './CommitField.js';
import {
  answerContentItems,
  contentItemsInput,
  newTextItem,
  questionContentItems,
} from './helpers.js';
import styles from './ContentEditor.module.css';

/** Content parameter edited by `ContentEditor`: the body or the post-answer media. */
export type ContentParam = 'question' | 'answer';

export interface ContentEditorProps {
  readonly param: ContentParam;
  readonly questionId: string;
  readonly items: readonly ContentItem[];
  readonly backend: UiBackend;
  readonly docId: string;
  readonly onApply: (call: OpCall, group?: string) => Promise<boolean>;
  /** Keeps an empty answer block as one compact "add media" row. */
  readonly compactWhenEmpty?: boolean;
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

function itemsOf(question: Question, param: ContentParam): readonly ContentItem[] {
  return param === 'answer' ? answerContentItems(question) : questionContentItems(question);
}

function swap(items: readonly ContentItem[], left: number, right: number): ContentItem[] {
  const next = [...items];
  const item = next[left];
  const other = next[right];
  if (item === undefined || other === undefined) {
    return next;
  }
  next[left] = other;
  next[right] = item;
  return next;
}

function hasFiles(event: DragEvent<HTMLDivElement>): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

/**
 * Content block shared by the `question` and `answer` parameters: text items,
 * media previews, adding files by button or drop, removal and ordering. The
 * two blocks differ only by the operation used to replace the parameter.
 */
export function ContentEditor({
  param,
  questionId,
  items,
  backend,
  docId,
  onApply,
  compactWhenEmpty = false,
}: ContentEditorProps) {
  const { t } = useT();
  const ref = { id: questionId };
  const key = (suffix: string): string =>
    `q:${questionId}:${param === 'answer' ? 'answerContent' : 'content'}${suffix}`;
  const prefix = param === 'answer' ? 'answer-content' : 'content';
  const filePrefix = param === 'answer' ? 'answer-media-file' : 'media-file';

  const [mediaError, setMediaError] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [addingMedia, setAddingMedia] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const dragDepth = useRef(0);
  const imageInput = useRef<HTMLInputElement>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  // X28: the compact row is the empty state of the answer block. Once the last
  // item is removed, the block must collapse back to it instead of staying
  // expanded and empty.
  useEffect(() => {
    if (items.length === 0) {
      setExpanded(false);
    }
  }, [items.length]);

  /**
   * Applies a call for this block and keeps its failure visible inside the
   * block: a rejected operation (missing media, an invalid retained item) must
   * not look like a button that does nothing.
   */
  const apply = async (call: OpCall, suffix: string): Promise<boolean> => {
    const applied = await onApply(call, key(suffix));
    setApplyError(applied ? null : t('contentApplyFailed'));
    return applied;
  };

  const applyItems = async (
    input: readonly Record<string, unknown>[],
    suffix: string,
  ): Promise<boolean> =>
    apply(
      {
        op: param === 'answer' ? 'question.setAnswerContent' : 'question.setContent',
        params: { question: ref, items: input },
      },
      suffix,
    );

  const setItems = async (next: readonly ContentItem[], suffix: string): Promise<boolean> =>
    applyItems(contentItemsInput(next), suffix);

  const setText = async (index: number, text: string): Promise<void> => {
    await apply(
      { op: 'content.setText', params: { question: ref, param, index, text } },
      `:${index}`,
    );
  };

  const addText = (): void => {
    void applyItems([...contentItemsInput(items), newTextItem('')], 'Add');
  };

  const removeItem = (index: number): void => {
    void setItems(
      items.filter((_, at) => at !== index),
      '',
    );
  };

  const moveItem = (index: number, delta: -1 | 1): void => {
    void setItems(swap(items, index, index + delta), 'Order');
  };

  /**
   * X30: `waitForFinish: false` puts this item and the next one into the same
   * on-screen step. Only that item is inverted; the rest of the list is resent
   * unchanged, because the operation replaces the whole parameter.
   */
  const toggleTogether = (index: number): void => {
    const next = items.map((item, at) =>
      at === index ? { ...item, waitForFinish: !item.waitForFinish } : item,
    );
    void setItems(next, 'Together');
  };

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
      const latest = current.kind === 'question' ? itemsOf(current.node, param) : items;
      await applyItems([...contentItemsInput(latest), ...addedItems], 'Add');
    }
  };

  const dropMedia = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setDragOver(false);
    dragDepth.current = 0;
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

  const onDragEnter = (event: DragEvent<HTMLDivElement>): void => {
    if (!hasFiles(event)) {
      return;
    }
    event.preventDefault();
    dragDepth.current += 1;
    setDragOver(true);
  };

  const onDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    if (!hasFiles(event)) {
      return;
    }
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) {
      setDragOver(false);
    }
  };

  if (compactWhenEmpty && items.length === 0 && !expanded) {
    return (
      <button
        type="button"
        className={styles.emptyAdd}
        data-testid="answer-content-empty"
        onClick={() => setExpanded(true)}
      >
        {t('addAnswerMedia')}
      </button>
    );
  }

  const isAnswer = param === 'answer';
  const firstTextIndex = isAnswer ? -1 : items.findIndex((item) => item.type === 'text');
  const hint = `${t('mediaDropHint')} ${t('mediaLimitHint')}`;

  return (
    <div className={styles.editor}>
      {isAnswer ? <div className={styles.sectionLabel}>{t('answerMediaSection')}</div> : null}
      <div
        className={styles.dropzone}
        data-testid={`${prefix}-dropzone`}
        onDragEnter={onDragEnter}
        onDragOver={(event) => {
          event.preventDefault();
          if (hasFiles(event)) {
            setDragOver(true);
          }
        }}
        onDragLeave={onDragLeave}
        onDrop={dropMedia}
      >
        {mediaError !== null ? (
          <div
            className={styles.error}
            role="alert"
            data-testid={`${prefix}-media-error`}
          >
            <Icon name="alertCircle" size={13} />
            {mediaError}
          </div>
        ) : null}
        {applyError !== null ? (
          <div className={styles.error} role="alert" data-testid={`${prefix}-apply-error`}>
            <Icon name="alertCircle" size={13} />
            {applyError}
          </div>
        ) : null}
        {items.map((item, index) => {
          const category = categoryForType(item.type);
          const last = index === items.length - 1;
          const isHeading = index === firstTextIndex;
          return (
            <div key={`${param}-content-${index}`} className={styles.block}>
              <div className={styles.controls}>
                <button
                  type="button"
                  className={ui.iconBtn}
                  title={t('moveUp')}
                  aria-label={t('moveUp')}
                  data-testid={`move-up-${prefix}-${index}`}
                  disabled={index === 0}
                  onClick={() => moveItem(index, -1)}
                >
                  <Icon name="arrowUp" size={14} />
                </button>
                <button
                  type="button"
                  className={ui.iconBtn}
                  title={t('moveDown')}
                  aria-label={t('moveDown')}
                  data-testid={`move-down-${prefix}-${index}`}
                  disabled={last}
                  onClick={() => moveItem(index, 1)}
                >
                  <Icon name="arrowDown" size={14} />
                </button>
                <button
                  type="button"
                  className={ui.iconBtn}
                  title={t('remove')}
                  aria-label={t('remove')}
                  data-testid={`remove-${prefix}-${index}`}
                  onClick={() => removeItem(index)}
                >
                  <Icon name="x" size={14} />
                </button>
              </div>
              {item.type === 'text' ? (
                <CommitField
                  value={item.value}
                  onCommit={(text) => {
                    void setText(index, text);
                  }}
                  multiline
                  autoGrow
                  rows={1}
                  placeholder={t(isHeading ? 'questionTextPlaceholder' : 'contentTextPlaceholder')}
                  inputClassName={`${ui.field} ${styles.textField} ${
                    isHeading ? styles.heading : styles.answerText
                  }`}
                  testId={`${prefix}-text-${index}`}
                  ariaLabel={`${t(isAnswer ? 'answerContent' : 'questionContent')} ${index + 1}`}
                />
              ) : category !== undefined && item.isRef ? (
                <div className={styles.media}>
                  {item.type === 'image' || item.type === 'video' ? (
                    <div className={styles.mediaFrame}>
                      <MediaPreview
                        backend={backend}
                        docId={docId}
                        category={category}
                        name={item.value}
                        missingLabel={t('mediaMissingHint')}
                        testId={`${prefix}-media-${index}`}
                      />
                    </div>
                  ) : (
                    <MediaPreview
                      backend={backend}
                      docId={docId}
                      category={category}
                      name={item.value}
                      missingLabel={t('mediaMissingHint')}
                      testId={`${prefix}-media-${index}`}
                    />
                  )}
                  <span className={styles.caption}>{item.value}</span>
                </div>
              ) : (
                <span className={styles.external}>
                  {item.isRef
                    ? t('fileMedia', { name: item.value })
                    : `${t('externalMedia')}: ${item.value}`}
                </span>
              )}
              {last ? null : (
                <label
                  className={`${styles.together} ${
                    item.waitForFinish === false ? styles.togetherOn : ''
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={item.waitForFinish === false}
                    onChange={() => toggleTogether(index)}
                    data-testid={`${prefix}-together-${index}`}
                  />
                  <span>{t('showTogetherWithNext')}</span>
                </label>
              )}
            </div>
          );
        })}
        <div className={styles.addRow} title={hint}>
          <button
            type="button"
            className={styles.addButton}
            onClick={addText}
            data-testid={`add-${prefix}-text`}
          >
            <Icon name="text" size={14} />
            {t('text')}
          </button>
          {MEDIA_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              className={styles.addButton}
              data-testid={`add-${prefix}-${kind}`}
              disabled={addingMedia}
              onClick={() => inputFor(kind)?.click()}
            >
              <Icon name={MEDIA_ICON[kind]} size={14} />
              {t(MEDIA_LABEL[kind])}
            </button>
          ))}
          <span className={styles.info} title={hint}>
            <Icon name="info" size={14} />
          </span>
        </div>
        {MEDIA_KINDS.map((kind) => (
          <input
            key={kind}
            ref={kind === 'image' ? imageInput : kind === 'audio' ? audioInput : videoInput}
            type="file"
            accept={acceptFor(CATEGORY_BY_KIND[kind])}
            className={ui.visuallyHidden}
            data-testid={`${filePrefix}-${kind}`}
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = '';
              void addMedia(kind, files);
            }}
          />
        ))}
        {dragOver ? <div className={styles.dropOverlay}>{t('dropToAdd')}</div> : null}
      </div>
    </div>
  );
}
