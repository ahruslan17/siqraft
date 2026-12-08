// @vitest-environment jsdom
import { useSyncExternalStore } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MediaListItem } from '@siqraft/core';
import type { PackageJson } from '@siqraft/protocol';

import { InProcessBackend } from '../backend/in-process.js';
import { I18nProvider } from '../i18n/index.js';
import { BackendDocStore } from '../store/store.js';
import { EditorPane } from '../editor/EditorPane.js';
import { questionContentItems } from '../editor/helpers.js';
import { MediaPanel } from './MediaPanel.js';
import { MediaPreview } from './MediaPreview.js';

// jsdom has no object-URL implementation; previews only need a stable string.
Object.defineProperty(URL, 'createObjectURL', {
  configurable: true,
  value: () => 'blob:test',
});
Object.defineProperty(URL, 'revokeObjectURL', {
  configurable: true,
  value: () => undefined,
});

interface Harness {
  readonly backend: InProcessBackend;
  readonly store: BackendDocStore;
  readonly docId: string;
}

function questionOf(store: BackendDocStore) {
  const question = store.getState().snapshot?.rounds[0]?.themes[0]?.questions[0];
  if (question === undefined) {
    throw new Error('The test package has no question');
  }
  return question;
}

async function setup(): Promise<Harness> {
  const backend = new InProcessBackend();
  const store = new BackendDocStore();
  store.attach(backend);
  await store.newPackage();
  await store.apply({ op: 'round.add', params: { name: 'Раунд 1' } });
  await store.apply({ op: 'theme.add', params: { round: { path: 'r1' }, name: 'Прага' } });
  await store.apply({
    op: 'question.add',
    params: {
      theme: { path: 'r1.t1' },
      price: 300,
      text: 'Какой пражский замок самый большой?',
      answers: ['Пражский Град'],
    },
  });
  await waitFor(() => {
    expect(questionOf(store)).toBeDefined();
  });
  const docId = store.getState().docId;
  if (docId === null) {
    throw new Error('The test document is not open');
  }
  return { backend, store, docId };
}

async function mediaList(harness: Harness): Promise<MediaListItem[]> {
  const result = await harness.backend['doc.query']({
    docId: harness.docId,
    call: { query: 'media.list', params: {} },
  });
  return result as MediaListItem[];
}

async function addMedia(harness: Harness, name: string): Promise<void> {
  await harness.backend['media.add']({
    docId: harness.docId,
    category: 'Images',
    name,
    base64: 'iVBORw0KGgo=',
  });
}

async function referenceImage(harness: Harness, name: string): Promise<void> {
  await harness.store.apply({
    op: 'question.setContent',
    params: {
      question: { id: questionOf(harness.store).id },
      items: [
        { type: 'text', value: 'Какой пражский замок самый большой?' },
        { type: 'image', value: name },
      ],
    },
  });
  await waitFor(() => {
    expect(
      questionContentItems(questionOf(harness.store)).some((item) => item.value === name),
    ).toBe(true);
  });
}

function PanelHarness({
  harness,
  snapshotOverride,
}: {
  readonly harness: Harness;
  readonly snapshotOverride?: PackageJson;
}) {
  const state = useSyncExternalStore(harness.store.subscribe, harness.store.getState);
  const snapshot = snapshotOverride ?? state.snapshot;
  if (state.docId === null || snapshot === null) {
    return null;
  }
  return (
    <MediaPanel
      backend={harness.backend}
      docId={state.docId}
      snapshot={snapshot}
      issues={state.issues}
      seq={state.seq}
      onApply={(call, group) => harness.store.apply(call, group)}
    />
  );
}

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('siqraft.lang', 'ru');
});

describe('QuestionEditor media', () => {
  it('adds an image element and a media.list entry from a file input', async () => {
    const user = userEvent.setup();
    const harness = await setup();
    harness.store.select(questionOf(harness.store).id);
    render(
      <I18nProvider>
        <EditorPane store={harness.store} backend={harness.backend} />
      </I18nProvider>,
    );
    await screen.findByTestId('question-editor');

    const bytes = new Uint8Array([137, 80, 78, 71]);
    const file = new File([bytes], 'prague.png', { type: 'image/png' });
    // jsdom's File does not implement Blob.arrayBuffer yet.
    Object.defineProperty(file, 'arrayBuffer', {
      value: () => Promise.resolve(bytes.buffer),
    });
    await user.upload(screen.getByTestId('media-file-image'), file);

    await waitFor(() => {
      const image = questionContentItems(questionOf(harness.store)).find(
        (item) => item.type === 'image',
      );
      expect(image?.value).toBe('prague.png');
      expect(image?.isRef).toBe(true);
    });

    const files = await mediaList(harness);
    expect(files).toEqual([expect.objectContaining({ category: 'Images', name: 'prague.png' })]);
    expect(harness.store.getState().error).toBeNull();
  });
});

describe('MediaPanel', () => {
  it('renames a file and rewrites question references', async () => {
    const user = userEvent.setup();
    const harness = await setup();
    await addMedia(harness, 'prague.png');
    await referenceImage(harness, 'prague.png');

    render(
      <I18nProvider>
        <PanelHarness harness={harness} />
      </I18nProvider>,
    );
    await screen.findByTestId('media-card-Images-prague.png');

    await user.click(screen.getByTestId('media-rename-Images-prague.png'));
    const input = screen.getByTestId('media-rename-input');
    await user.clear(input);
    await user.type(input, 'grad.png');
    await user.keyboard('{Enter}');

    await waitFor(async () => {
      const files = await mediaList(harness);
      expect(files.map((file) => file.name)).toEqual(['grad.png']);
    });
    await waitFor(() => {
      expect(questionContentItems(questionOf(harness.store))[1]?.value).toBe('grad.png');
    });
  });

  it('forbids deleting a file that a question uses', async () => {
    const harness = await setup();
    await addMedia(harness, 'prague.png');
    await referenceImage(harness, 'prague.png');

    render(
      <I18nProvider>
        <PanelHarness harness={harness} />
      </I18nProvider>,
    );
    await screen.findByTestId('media-card-Images-prague.png');

    const remove = screen.getByTestId<HTMLButtonElement>('media-remove-Images-prague.png');
    expect(remove.disabled).toBe(true);
    expect(remove.title).toContain('используется');
    expect((await mediaList(harness)).map((file) => file.name)).toEqual(['prague.png']);
  });

  it('shows the category icon when an image cannot be decoded', async () => {
    const harness = await setup();
    await addMedia(harness, 'broken.png');

    render(
      <I18nProvider>
        <PanelHarness harness={harness} />
      </I18nProvider>,
    );
    await screen.findByTestId('media-card-Images-broken.png');

    await waitFor(() => {
      expect(screen.getByTestId('media-preview-Images-broken.png').tagName).toBe('IMG');
    });
    fireEvent.error(screen.getByTestId('media-preview-Images-broken.png'));

    await waitFor(() => {
      const preview = screen.getByTestId('media-preview-Images-broken.png');
      expect(preview.tagName).toBe('SPAN');
      expect(preview.textContent).toContain('не удалось показать');
      expect(preview.querySelector('img')).toBeNull();
    });
  });

  it('shows the category icon when audio or video cannot be decoded', async () => {
    const harness = await setup();
    await harness.backend['media.add']({
      docId: harness.docId,
      category: 'Audio',
      name: 'broken.mp3',
      base64: 'AAAA',
    });
    await harness.backend['media.add']({
      docId: harness.docId,
      category: 'Video',
      name: 'broken.mp4',
      base64: 'AAAA',
    });

    render(
      <I18nProvider>
        <MediaPreview
          backend={harness.backend}
          docId={harness.docId}
          category="Audio"
          name="broken.mp3"
          testId="audio-preview"
        />
        <MediaPreview
          backend={harness.backend}
          docId={harness.docId}
          category="Video"
          name="broken.mp4"
          testId="video-preview"
        />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('audio-preview').tagName).toBe('AUDIO');
      expect(screen.getByTestId('video-preview').tagName).toBe('VIDEO');
    });
    fireEvent.error(screen.getByTestId('audio-preview'));
    fireEvent.error(screen.getByTestId('video-preview'));

    await waitFor(() => {
      expect(screen.getByTestId('audio-preview').tagName).toBe('SPAN');
      expect(screen.getByTestId('video-preview').tagName).toBe('SPAN');
      expect(screen.getByTestId('audio-preview').textContent).toContain('не удалось показать');
      expect(screen.getByTestId('video-preview').textContent).toContain('не удалось показать');
    });
  });

  it('marks unused files and shows missing references', async () => {
    const harness = await setup();
    await addMedia(harness, 'unused.png');

    const snapshot = harness.store.getState().snapshot;
    if (snapshot === null) {
      throw new Error('The test document is not open');
    }
    const missingParams = [
      {
        name: 'question',
        isRef: false,
        kind: 'content' as const,
        items: [
          {
            type: 'image',
            value: 'orloj.jpg',
            isRef: true,
            placement: 'screen',
            durationMs: 0,
            waitForFinish: true,
          },
        ],
      },
    ];
    const withMissing: PackageJson = {
      ...snapshot,
      rounds: snapshot.rounds.map((round, roundIndex) =>
        roundIndex === 0
          ? {
              ...round,
              themes: round.themes.map((theme, themeIndex) =>
                themeIndex === 0
                  ? {
                      ...theme,
                      questions: theme.questions.map((question, questionIndex) =>
                        questionIndex === 0 ? { ...question, params: missingParams } : question,
                      ),
                    }
                  : theme,
              ),
            }
          : round,
      ),
    };

    render(
      <I18nProvider>
        <PanelHarness harness={harness} snapshotOverride={withMissing} />
      </I18nProvider>,
    );

    await screen.findByTestId('media-card-Images-unused.png');
    expect(screen.getByTestId('media-card-Images-unused.png').textContent).toContain(
      'Не используется',
    );
    expect(screen.getByTestId('media-card-Images-orloj.jpg').textContent).toContain(
      'Файл отсутствует',
    );
  });
});
