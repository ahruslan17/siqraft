// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InProcessBackend } from '../backend/in-process.js';
import { I18nProvider } from '../i18n/index.js';
import { BackendDocStore } from '../store/store.js';
import { EditorPane } from './EditorPane.js';
import { answerContentItems, answerOptionsOf, questionContentItems } from './helpers.js';
import { QuestionEditor } from './QuestionEditor.js';

function questionOf(store: BackendDocStore) {
  const question = store.getState().snapshot?.rounds[0]?.themes[0]?.questions[0];
  if (question === undefined) {
    throw new Error('The test package has no question');
  }
  return question;
}

async function setup(
  renderPane = true,
): Promise<{ store: BackendDocStore; backend: InProcessBackend }> {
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
    expect(store.getState().snapshot?.rounds[0]?.themes[0]?.questions[0]).toBeDefined();
  });

  const id = questionOf(store).id;
  store.select(id);
  if (renderPane) {
    render(
      <I18nProvider>
        <EditorPane store={store} backend={backend} />
      </I18nProvider>,
    );
    await screen.findByTestId('question-editor');
  }
  return { store, backend };
}

async function commitPrice(user: ReturnType<typeof userEvent.setup>, value: string): Promise<void> {
  const price = screen.getByTestId('question-price');
  await user.clear(price);
  await user.type(price, value);
  await user.tab();
}

async function selectInline(
  user: ReturnType<typeof userEvent.setup>,
  testId: string,
  value: string,
): Promise<void> {
  await user.click(screen.getByTestId(testId));
  await user.click(await screen.findByTestId(`${testId}-option-${value}`));
}

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('siqraft.lang', 'ru');
});

describe('QuestionEditor', () => {
  it('applies price, type and text edits as operations and updates the snapshot', async () => {
    const user = userEvent.setup();
    const { store } = await setup();

    await commitPrice(user, '500');
    await waitFor(() => {
      expect(questionOf(store).price).toBe(500);
    });

    await selectInline(user, 'question-type', 'secret');
    await waitFor(() => {
      expect(questionOf(store).type).toBe('secret');
    });

    const text = screen.getByTestId('content-text-0');
    await user.clear(text);
    await user.type(text, 'Новый текст вопроса');
    await user.tab();
    await waitFor(() => {
      expect(questionContentItems(questionOf(store))[0]?.value).toBe('Новый текст вопроса');
    });

    expect(store.getState().error).toBeNull();
  });

  it('drops an uncommitted draft when the selection moves to another question', async () => {
    const user = userEvent.setup();
    const { store } = await setup();
    const first = questionOf(store).id;

    // A second question B in the same theme.
    await store.apply({
      op: 'question.add',
      params: {
        theme: { path: 'r1.t1' },
        price: 400,
        text: 'Второй вопрос',
        answers: ['Другой ответ'],
      },
    });
    await waitFor(() => {
      expect(store.getState().snapshot?.rounds[0]?.themes[0]?.questions[1]).toBeDefined();
    });
    const second = store.getState().snapshot?.rounds[0]?.themes[0]?.questions[1];
    if (second === undefined) {
      throw new Error('The second question was not created');
    }
    expect(store.getState().selectedId).toBe(first);

    // Leave an uncommitted draft in question A and switch programmatically,
    // without a blur: the editor must remount for B, not keep A's draft.
    const text = screen.getByTestId<HTMLInputElement>('content-text-0');
    await user.clear(text);
    await user.type(text, 'Черновик вопроса A');
    store.select(second.id);

    await waitFor(() => {
      expect(screen.getByTestId<HTMLInputElement>('content-text-0').value).toBe('Второй вопрос');
    });

    // The draft must not reach B through a later blur either.
    fireEvent.blur(screen.getByTestId('content-text-0'));
    await waitFor(() => {
      const questions = store.getState().snapshot?.rounds[0]?.themes[0]?.questions ?? [];
      const target = questions.find((question) => question.id === second.id);
      expect(target === undefined ? undefined : questionContentItems(target)[0]?.value).toBe(
        'Второй вопрос',
      );
      for (const question of questions) {
        expect(questionContentItems(question).map((item) => item.value)).not.toContain(
          'Черновик вопроса A',
        );
      }
    });
    expect(store.getState().error).toBeNull();
  });

  it('shows answer content, edits its text and keeps the order', async () => {
    const user = userEvent.setup();
    const { store } = await setup();
    await store.apply({
      op: 'question.setAnswerContent',
      params: {
        question: { id: questionOf(store).id },
        items: [
          { type: 'text', value: 'Первый' },
          { type: 'text', value: 'Второй' },
        ],
      },
    });
    await waitFor(() => {
      expect(screen.getByTestId('answer-content-text-0')).toBeTruthy();
    });

    const first = screen.getByTestId<HTMLInputElement>('answer-content-text-0');
    expect(first.value).toBe('Первый');

    const second = screen.getByTestId('answer-content-text-1');
    await user.clear(second);
    await user.type(second, 'Второй ответ');
    await user.tab();
    await waitFor(() => {
      expect(answerContentItems(questionOf(store))[1]?.value).toBe('Второй ответ');
    });

    await user.click(screen.getByTestId('move-up-answer-content-1'));
    await waitFor(() => {
      expect(answerContentItems(questionOf(store)).map((item) => item.value)).toEqual([
        'Второй ответ',
        'Первый',
      ]);
    });
    expect(store.getState().error).toBeNull();
  });

  it('toggles "show together with next" for every item except the last', async () => {
    const user = userEvent.setup();
    const { store, backend } = await setup();
    const id = questionOf(store).id;
    await store.apply({
      op: 'question.setContent',
      params: {
        question: { id },
        items: [
          { type: 'text', value: 'Первый' },
          { type: 'text', value: 'Второй' },
          { type: 'text', value: 'Третий' },
        ],
      },
    });
    await store.apply({
      op: 'question.setAnswerContent',
      params: {
        question: { id },
        items: [
          { type: 'text', value: 'Ответ 1' },
          { type: 'text', value: 'Ответ 2' },
        ],
      },
    });
    await waitFor(() => {
      expect(screen.getByTestId('content-together-0')).toBeTruthy();
    });

    // The last item has nothing to be shown together with.
    expect(screen.queryByTestId('content-together-2')).toBeNull();
    expect(screen.queryByTestId('answer-content-together-1')).toBeNull();

    const apply = vi.spyOn(backend, 'doc.apply');
    await user.click(screen.getByTestId('content-together-0'));
    expect(store.getState().error).toBeNull();

    await waitFor(() => {
      expect(questionContentItems(questionOf(store))[0]?.waitForFinish).toBe(false);
    });
    const questionCall = (
      apply.mock.calls.at(-1)?.[0] as unknown as
        { readonly call: { readonly op: string; readonly params: unknown } } | undefined
    )?.call;
    expect(questionCall?.op).toBe('question.setContent');
    const questionItems = (
      questionCall?.params as {
        readonly items: readonly { readonly value: string; readonly waitForFinish: boolean }[];
      }
    ).items;
    expect(questionItems.map((item) => item.waitForFinish)).toEqual([false, true, true]);
    expect(questionItems.map((item) => item.value)).toEqual(['Первый', 'Второй', 'Третий']);
    expect(questionContentItems(questionOf(store))[0]?.waitForFinish).toBe(false);

    // The same toggle exists in the answer block and uses its own operation.
    await user.click(screen.getByTestId('answer-content-together-0'));
    await waitFor(() => {
      expect(answerContentItems(questionOf(store))[0]?.waitForFinish).toBe(false);
    });
    const answerCall = (
      apply.mock.calls.at(-1)?.[0] as unknown as
        { readonly call: { readonly op: string; readonly params: unknown } } | undefined
    )?.call;
    expect(answerCall?.op).toBe('question.setAnswerContent');
    const answerItems = (
      answerCall?.params as {
        readonly items: readonly { readonly value: string; readonly waitForFinish: boolean }[];
      }
    ).items;
    expect(answerItems.map((item) => item.waitForFinish)).toEqual([false, true]);
    expect(store.getState().error).toBeNull();
  });

  it('keeps an empty answer content as a compact row that expands', async () => {
    const user = userEvent.setup();
    const { store } = await setup();

    expect(screen.queryByTestId('answer-content-dropzone')).toBeNull();
    await user.click(screen.getByTestId('answer-content-empty'));
    expect(screen.getByTestId('answer-content-dropzone')).toBeTruthy();

    await user.click(screen.getByTestId('add-answer-content-text'));
    await waitFor(() => {
      expect(answerContentItems(questionOf(store))).toHaveLength(1);
    });
  });

  it('adds and removes answer media through question.setAnswerContent', async () => {
    const user = userEvent.setup();
    const { store } = await setup();
    await user.click(screen.getByTestId('answer-content-empty'));

    const bytes = new Uint8Array([137, 80, 78, 71]);
    const file = new File([bytes], 'answer.png', { type: 'image/png' });
    // jsdom's File does not implement Blob.arrayBuffer yet.
    Object.defineProperty(file, 'arrayBuffer', {
      value: () => Promise.resolve(bytes.buffer),
    });
    await user.upload(screen.getByTestId('answer-media-file-image'), file);
    await waitFor(() => {
      expect(answerContentItems(questionOf(store))[0]?.value).toBe('answer.png');
    });

    await user.click(screen.getByTestId('remove-answer-content-0'));
    await waitFor(() => {
      expect(answerContentItems(questionOf(store))).toEqual([]);
    });
    // X28: the empty answer block collapses back to the compact row.
    expect(await screen.findByTestId('answer-content-empty')).toBeTruthy();
    expect(screen.queryByTestId('answer-content-dropzone')).toBeNull();
    expect(store.getState().error).toBeNull();
  });

  it('shows a rejected answer update inside the block instead of doing nothing', async () => {
    const user = userEvent.setup();
    const { store, backend } = await setup();
    await user.click(screen.getByTestId('answer-content-empty'));

    const bytes = new Uint8Array([137, 80, 78, 71]);
    const file = new File([bytes], 'answer.png', { type: 'image/png' });
    Object.defineProperty(file, 'arrayBuffer', {
      value: () => Promise.resolve(bytes.buffer),
    });
    await user.upload(screen.getByTestId('answer-media-file-image'), file);
    await waitFor(() => {
      expect(answerContentItems(questionOf(store))).toHaveLength(1);
    });

    // The operation is rejected (for example by a stale or invalid item).
    const apply = vi.spyOn(backend, 'doc.apply').mockRejectedValueOnce(new Error('op rejected'));
    await user.click(screen.getByTestId('remove-answer-content-0'));

    const alert = await screen.findByTestId('answer-content-apply-error');
    expect(alert.textContent).toContain('Не удалось изменить содержимое');
    // The media is still there: the UI never pretends the call succeeded.
    expect(answerContentItems(questionOf(store))).toHaveLength(1);
    expect(screen.getByTestId('answer-content-media-0')).toBeTruthy();
    apply.mockRestore();

    // A successful retry clears the message.
    await user.click(screen.getByTestId('remove-answer-content-0'));
    await waitFor(() => {
      expect(answerContentItems(questionOf(store))).toEqual([]);
    });
    expect(screen.queryByTestId('answer-content-apply-error')).toBeNull();
  });

  it('commits the price on Enter and cancels the draft on Escape', async () => {
    const user = userEvent.setup();
    const { store } = await setup();
    const price = screen.getByTestId<HTMLInputElement>('question-price');

    await user.clear(price);
    await user.type(price, '750{Enter}');
    await waitFor(() => {
      expect(questionOf(store).price).toBe(750);
    });
    expect(price.value).toBe('750');

    await user.clear(price);
    await user.type(price, '999');
    await user.keyboard('{Escape}');
    expect(price.value).toBe('750');
    await user.tab();
    expect(questionOf(store).price).toBe(750);
    expect(store.getState().error).toBeNull();
  });

  it('undoes a price change with one step', async () => {
    const user = userEvent.setup();
    const { store } = await setup();

    await commitPrice(user, '500');
    await waitFor(() => {
      expect(questionOf(store).price).toBe(500);
    });

    await store.undo();
    await waitFor(() => {
      expect(questionOf(store).price).toBe(300);
    });
  });

  it('adds and removes answers through question.setAnswers', async () => {
    const user = userEvent.setup();
    const { store } = await setup();

    await user.click(screen.getByTestId('add-wrong-answer'));
    const wrong = screen.getByTestId('wrong-answer-0');
    await user.type(wrong, 'Вышеград');
    await user.tab();
    await waitFor(() => {
      expect(questionOf(store).wrong).toEqual(['Вышеград']);
    });

    await store.undo();
    await waitFor(() => {
      expect(questionOf(store).wrong).toEqual([]);
    });

    await user.click(screen.getByTestId('add-right-answer'));
    const right = screen.getByTestId('right-answer-1');
    await user.type(right, 'Градчаны');
    await user.tab();
    await waitFor(() => {
      expect(questionOf(store).right).toEqual(['Пражский Град', 'Градчаны']);
    });
  });

  it('edits select answer options through question.setAnswerType', async () => {
    const user = userEvent.setup();
    const { store } = await setup();

    await selectInline(user, 'answer-type', 'select');
    await waitFor(() => {
      expect(screen.getByTestId('add-answer-option')).toBeTruthy();
    });

    await user.click(screen.getByTestId('add-answer-option'));
    await user.type(screen.getByTestId('answer-option-0'), 'Прага');
    await user.tab();
    await waitFor(() => {
      expect(answerOptionsOf(questionOf(store))).toEqual(['Прага']);
    });

    await user.click(screen.getByTestId('add-answer-option'));
    await user.type(screen.getByTestId('answer-option-1'), 'Брно');
    await user.tab();
    await waitFor(() => {
      expect(answerOptionsOf(questionOf(store))).toEqual(['Прага', 'Брно']);
    });

    expect(store.getState().error).toBeNull();
  });

  it('shows quiet placeholders for the comment, sources and authors fields', async () => {
    await setup();

    expect(screen.getByTestId('question-comment').getAttribute('placeholder')).toBe(
      'Добавить комментарий',
    );
    expect(screen.getByTestId('question-showman-comment').getAttribute('placeholder')).toBe(
      'Добавить комментарий для ведущего',
    );
    expect(screen.getByTestId('question-sources').getAttribute('placeholder')).toBe(
      'Добавить источники',
    );
    expect(screen.getByTestId('question-authors').getAttribute('placeholder')).toBe(
      'Добавить авторов',
    );
    expect(screen.getByText('Видят все после ответа')).toBeTruthy();
    expect(screen.getByText(/Видит только ведущий/)).toBeTruthy();
  });

  it('commits the showman comment without touching the regular comment', async () => {
    const user = userEvent.setup();
    const { store } = await setup();

    const comment = screen.getByTestId('question-comment');
    await user.type(comment, 'Общий комментарий');
    await user.tab();
    await waitFor(() => {
      expect(questionOf(store).info.comments).toBe('Общий комментарий');
    });

    const showman = screen.getByTestId('question-showman-comment');
    await user.type(showman, 'Только для ведущего');
    await user.tab();
    await waitFor(() => {
      expect(questionOf(store).info.showmanComments).toBe('Только для ведущего');
    });

    expect(questionOf(store).info.comments).toBe('Общий комментарий');
    expect(store.getState().error).toBeNull();
  });

  it('shows validator issues of the selected question', async () => {
    const user = userEvent.setup();
    const { store } = await setup();

    await commitPrice(user, '-1');
    await waitFor(() => {
      expect(questionOf(store).price).toBe(-1);
    });

    await store.validate();
    await waitFor(() => {
      expect(screen.getByTestId('question-issues')).toBeTruthy();
    });
    expect(screen.getByTestId('question-issues').textContent).toContain('Пустая клетка');
  });

  it('shows the agent badge, banner and verify button for a changed question', async () => {
    const user = userEvent.setup();
    const { store, backend } = await setup(false);
    let verified = false;

    render(
      <I18nProvider>
        <QuestionEditor
          question={questionOf(store)}
          breadcrumb="Раунд 1 / Прага / 300"
          issues={[]}
          backend={backend}
          docId={store.getState().docId ?? ''}
          agentChanged
          agentChangedAt={new Date('2026-12-08T10:12:00')}
          agentChangedBy="agent:claude-code"
          onVerify={() => {
            verified = true;
          }}
          onApply={() => Promise.resolve(true)}
        />
      </I18nProvider>,
    );

    expect(screen.getByTestId('question-agent-badge').textContent).toBe('агент');
    const notice = screen.getByTestId('agent-notice');
    expect(notice.textContent).toContain('изменено агентом, не проверено');
    expect(notice.textContent).toContain('Claude Code');

    const verifyButton = screen.getByRole('button', { name: 'Отметить проверенным' });
    expect(verifyButton.getAttribute('title')).toBe('Снять отметку агента: вы проверили вопрос');

    await user.click(verifyButton);
    expect(verified).toBe(true);
  });
});
