// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TreeNode } from '@siqraft/core';
import type { EventHandlers, EventParams, MethodParams, MethodResult } from '@siqraft/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BackendError } from '../backend/types.js';
import { ChatPanel } from '../components/ChatPanel.js';
import { I18nProvider } from '../i18n/index.js';
import { ChatStore } from './chat-store.js';
import type { AgentSessionUpdate, ChatAttachmentInput, ChatBackend } from './types.js';

type UpdateHandler = EventHandlers['agent.update'];
type PermissionHandler = EventHandlers['agent.permission'];
type ModelsHandler = EventHandlers['agent.models'];
type PromptResult = MethodResult<'agent.prompt'>;
type PermissionEvent = EventParams<'agent.permission'>;

const MODELS = {
  sessionId: 's1',
  groups: [
    {
      id: 'opencode-go',
      name: 'OpenCode Go',
      models: [{ id: 'opencode-go/kimi-k3', name: 'Kimi K3' }],
    },
    {
      id: 'siqraft',
      name: 'Свой API',
      models: [{ id: 'siqraft/qwen', name: 'Qwen' }],
    },
  ],
  selected: 'opencode-go/kimi-k3',
};

class FakeChatBackend implements ChatBackend {
  readonly kind: 'remote' | 'inprocess';
  readonly starts: MethodParams<'agent.start'>[] = [];
  readonly prompts: MethodParams<'agent.prompt'>[] = [];
  readonly cancels: MethodParams<'agent.cancel'>[] = [];
  readonly modelsSet: MethodParams<'agent.setModel'>[] = [];
  readonly permissionAnswers: MethodParams<'agent.permission.answer'>[] = [];
  settingsCalls = 0;
  promptFailure: Error | null = null;
  sessions: MethodResult<'agent.sessions'>['sessions'] = [];
  sessionsFailure: Error | null = null;
  readonly sessionCalls: MethodParams<'agent.sessions'>[] = [];
  readonly stops: MethodParams<'agent.stop'>[] = [];
  readonly loadCalls: MethodParams<'agent.load'>[] = [];
  loadFailure: Error | null = null;
  /** X40: history `agent.load` replays these updates before it resolves. */
  loadReplay: readonly { readonly sessionId: string; readonly update: AgentSessionUpdate }[] = [];
  hasModel: boolean;
  private readonly updateHandlers = new Set<UpdateHandler>();
  private readonly permissionHandlers = new Set<PermissionHandler>();
  private readonly modelHandlers = new Set<ModelsHandler>();
  private resolvePrompt: ((value: PromptResult) => void) | null = null;

  constructor(kind: 'remote' | 'inprocess' = 'remote', hasModel = true) {
    this.kind = kind;
    this.hasModel = hasModel;
  }

  on<E extends 'agent.update' | 'agent.permission' | 'agent.models'>(
    event: E,
    handler: EventHandlers[E],
  ): () => void {
    if (event === 'agent.update') {
      const updateHandler = handler as UpdateHandler;
      this.updateHandlers.add(updateHandler);
      return () => {
        this.updateHandlers.delete(updateHandler);
      };
    }
    if (event === 'agent.models') {
      const modelHandler = handler as ModelsHandler;
      this.modelHandlers.add(modelHandler);
      return () => {
        this.modelHandlers.delete(modelHandler);
      };
    }
    const permissionHandler = handler as PermissionHandler;
    this.permissionHandlers.add(permissionHandler);
    return () => {
      this.permissionHandlers.delete(permissionHandler);
    };
  }

  emit(update: AgentSessionUpdate, sessionId = 's1'): void {
    for (const handler of this.updateHandlers) {
      handler({ sessionId, update });
    }
  }

  emitModels(models: EventParams<'agent.models'> = MODELS): void {
    for (const handler of this.modelHandlers) {
      handler(models);
    }
  }

  emitPermission(event: PermissionEvent): void {
    for (const handler of this.permissionHandlers) {
      handler(event);
    }
  }

  'settings.get'(): Promise<MethodResult<'settings.get'>> {
    this.settingsCalls += 1;
    return Promise.resolve({
      opencode: { enabled: this.hasModel, hasKey: this.hasModel, persisted: false },
      custom: {
        models: this.hasModel ? ['qwen'] : [],
        imageModels: [],
        hasKey: false,
        persisted: false,
      },
      storage: 'memory',
      agent: {},
      websearch: { enabled: true },
      editor: { autosave: true, credit: true },
    });
  }

  'agent.start'(params: MethodParams<'agent.start'>): Promise<MethodResult<'agent.start'>> {
    this.starts.push(params);
    queueMicrotask(() => this.emitModels());
    return Promise.resolve({ sessionId: 's1' });
  }

  'agent.sessions'(
    params: MethodParams<'agent.sessions'>,
  ): Promise<MethodResult<'agent.sessions'>> {
    this.sessionCalls.push(params);
    if (this.sessionsFailure !== null) {
      return Promise.reject(this.sessionsFailure);
    }
    return Promise.resolve({ sessions: this.sessions });
  }

  'agent.load'(params: MethodParams<'agent.load'>): Promise<MethodResult<'agent.load'>> {
    this.loadCalls.push(params);
    if (this.loadFailure !== null) {
      return Promise.reject(this.loadFailure);
    }
    // The server replays the stored turn before the call resolves.
    for (const replay of this.loadReplay) {
      this.emit(replay.update, replay.sessionId);
    }
    return Promise.resolve({ sessionId: params.sessionId });
  }

  'agent.setModel'(
    params: MethodParams<'agent.setModel'>,
  ): Promise<MethodResult<'agent.setModel'>> {
    this.modelsSet.push(params);
    return Promise.resolve({});
  }

  'agent.prompt'(params: MethodParams<'agent.prompt'>): Promise<MethodResult<'agent.prompt'>> {
    this.prompts.push(params);
    if (this.promptFailure !== null) {
      return Promise.reject(this.promptFailure);
    }
    return new Promise<PromptResult>((resolve) => {
      this.resolvePrompt = resolve;
    });
  }

  'agent.cancel'(params: MethodParams<'agent.cancel'>): Promise<MethodResult<'agent.cancel'>> {
    this.cancels.push(params);
    this.resolvePrompt?.({ stopReason: 'cancelled', group: 'turn-cancelled' });
    return Promise.resolve({});
  }

  'agent.permission.answer'(
    params: MethodParams<'agent.permission.answer'>,
  ): Promise<MethodResult<'agent.permission.answer'>> {
    this.permissionAnswers.push(params);
    return Promise.resolve({});
  }

  'agent.stop'(params: MethodParams<'agent.stop'>): Promise<MethodResult<'agent.stop'>> {
    this.stops.push(params);
    return Promise.resolve({});
  }

  finishPrompt(group = 'turn-1'): void {
    this.resolvePrompt?.({ stopReason: 'end_turn', group });
  }
}

function permissionEvent(patch: Partial<PermissionEvent> = {}): PermissionEvent {
  return {
    sessionId: 's1',
    requestId: 'perm-1',
    toolCall: {
      toolCallId: 'permission-1',
      title: 'question.add',
      rawInput: { theme: { path: 'r1.t1' }, price: 300 },
      content: [
        {
          type: 'content',
          content: { type: 'text', text: 'Добавить вопрос в тему «Прага»' },
        },
      ],
    },
    options: [
      { optionId: 'allow-once', name: 'Allow', kind: 'allow_once' },
      { optionId: 'allow-always', name: 'Always', kind: 'allow_always' },
      { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
      { optionId: 'reject-always', name: 'Never', kind: 'reject_always' },
    ],
    ...patch,
  };
}

const ATTACHMENT: ChatAttachmentInput = {
  id: 'a1',
  name: 'photo.png',
  mimeType: 'image/png',
  size: 70,
  base64:
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
};

const TREE: TreeNode = {
  id: 'pkg',
  path: '',
  kind: 'package',
  title: 'Пакет',
  flags: [],
  children: [
    {
      id: 'r1',
      path: 'r1',
      kind: 'round',
      title: 'Раунд 1',
      flags: [],
      children: [
        {
          id: 't1',
          path: 'r1.t1',
          kind: 'theme',
          title: 'Прага',
          flags: [],
          children: [
            {
              id: 'q1',
              path: 'r1.t1.q1',
              kind: 'question',
              title: 'Какой мост украшают статуи?',
              price: 300,
              flags: [],
              children: [],
            },
          ],
        },
        {
          id: 't2',
          path: 'r1.t2',
          kind: 'theme',
          title: 'Чешская кухня',
          flags: [],
          children: [],
        },
      ],
    },
  ],
};

const SELECTED_THEME = {
  id: 't1',
  path: 'r1.t1',
  kind: 'theme' as const,
  title: 'Прага',
  flags: [],
};

interface RenderOptions {
  readonly node?: typeof SELECTED_THEME | null;
  readonly tree?: TreeNode | null;
}

function renderPanel(
  backend: FakeChatBackend,
  onRevertTurn: (group: string) => Promise<boolean> = () => Promise.resolve(true),
  options: RenderOptions = {},
): ChatStore {
  const store = new ChatStore(backend);
  render(
    <I18nProvider>
      <ChatPanel
        open
        node={options.node ?? null}
        onToggle={() => {}}
        store={store}
        docId="doc-1"
        tree={options.tree ?? null}
        onSelectNode={() => {}}
        onRevertTurn={onRevertTurn}
        onOpenSettings={() => {}}
      />
    </I18nProvider>,
  );
  return store;
}

async function startChat(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await waitFor(() => {
    expect(screen.getByTestId('chat-model')).toBeTruthy();
  });
  await user.click(screen.getByRole('button', { name: 'Новый чат' }));
  await waitFor(() => {
    const composer = screen.getByLabelText<HTMLTextAreaElement>(
      'Спросите агента… @ — узел',
    );
    expect(composer.disabled).toBe(false);
  });
}

/** X40: the history menu of the open package. */
const PAST_SESSIONS: MethodResult<'agent.sessions'>['sessions'] = [
  {
    sessionId: 's2',
    title: 'Собери вопросы про Прагу',
    name: 'Пакет',
    updatedAt: '2026-12-13T12:30:00.000Z',
  },
];

/** X40: one finished turn in the live session, so the feed is not empty. */
async function sendTurn(
  user: ReturnType<typeof userEvent.setup>,
  backend: FakeChatBackend,
  store: ChatStore,
  text: string,
): Promise<void> {
  const before = backend.prompts.length;
  await user.type(screen.getByLabelText('Спросите агента… @ — узел'), text);
  await user.keyboard('{Enter}');
  await waitFor(() => {
    expect(backend.prompts).toHaveLength(before + 1);
  });
  act(() => {
    backend.finishPrompt();
  });
  await waitFor(() => {
    expect(store.getState().status).toBe('ready');
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('siqraft.lang', 'ru');
});

const PNG_FILE = new File(
  [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00])],
  'photo.png',
  { type: 'image/png' },
);

/** jsdom cannot decode images; the fake reports 1×1 and hands out a blob URL. */
function stubImageIo(): void {
  class FakeImage {
    naturalWidth = 1;
    naturalHeight = 1;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_value: string) {
      queueMicrotask(() => this.onload?.());
    }
  }
  vi.stubGlobal('Image', FakeImage);
  URL.createObjectURL = vi.fn(() => 'blob:photo');
  URL.revokeObjectURL = vi.fn();
}

describe('ChatPanel', () => {
  it('renders messages, the plan and tool cards from a fake event sequence', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);

    await user.type(screen.getByLabelText('Спросите агента… @ — узел'), 'Сделай тему');
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(backend.prompts).toHaveLength(1);
    });
    expect(backend.prompts[0]?.prompt).toEqual([{ type: 'text', text: 'Сделай тему' }]);

    act(() => {
      backend.emit({
        sessionUpdate: 'agent_thought_chunk',
        content: { type: 'text', text: 'Сначала посмотрю пакет' },
      });
      backend.emit({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: '## Итог\nСоберу **тему** про Прагу.' },
      });
      backend.emit({
        sessionUpdate: 'plan',
        entries: [
          { content: 'Прочитать пакет', priority: 'high', status: 'completed' },
          { content: 'Добавить вопрос', priority: 'medium', status: 'in_progress' },
        ],
      });
      backend.emit({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-1',
        title: 'question.add',
        name: 'siqraft_question_add',
        status: 'in_progress',
        rawInput: { theme: { path: 'r1.t1' }, price: 100 },
      });
    });

    expect(screen.getByText('Размышления')).toBeTruthy();
    expect(screen.getByText('Сначала посмотрю пакет')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Итог' })).toBeTruthy();
    expect(screen.getByText('тему')).toBeTruthy();
    expect(screen.getByText('Прочитать пакет')).toBeTruthy();
    expect(screen.getByText('Добавить вопрос')).toBeTruthy();
    expect(screen.getByText('question_add')).toBeTruthy();
    expect(screen.queryByText('siqraft_question_add')).toBeNull();
    expect(screen.getByTitle('Выполняется')).toBeTruthy();

    act(() => {
      backend.emit({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        status: 'completed',
        rawOutput: { created: { id: 'q1', path: 'r1.t1.q1' } },
      });
      backend.emit({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'Готово.' },
      });
    });

    expect(screen.getByTitle('Готово')).toBeTruthy();
    expect(screen.getByText('r1.t1.q1')).toBeTruthy();
    expect(screen.getByText('Готово.')).toBeTruthy();
    expect(screen.getAllByText('Siqraft')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: /question_add/u }));
    expect(screen.getByTestId('chat-tool-details').textContent).toContain('price: 100');
    expect(screen.getByTestId('chat-tool-details').textContent).toContain('theme: r1.t1');

    store.dispose();
  });

  it('reads steps and the first theme from the live OpenCode apply content', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend, undefined, { tree: TREE });
    await startChat(user);

    // Exact shape captured from the H06 run: OpenCode puts only metadata in
    // rawOutput and the human-readable apply report in `content`.
    act(() => {
      backend.emit({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-apply-live',
        name: 'siqraft_apply',
        status: 'in_progress',
        rawInput: { steps: [{ cmd: 'theme add' }] },
      });
      backend.emit({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-apply-live',
        status: 'completed',
        content: [
          {
            type: 'content',
            content: {
              type: 'text',
              text:
                'Changed: r1.t2, r1.t2.q1, r1.t2.q2, r1.t2.q3, r1.t2.q4, r1.t2.q5. ' +
                'Created: r1.t2.q5. Steps:\n' +
                '  1. theme add → r1.t2\n' +
                '  2. question add → r1.t2.q1\n' +
                '  3. question add → r1.t2.q2\n' +
                '  4. question add → r1.t2.q3\n' +
                '  5. question add → r1.t2.q4\n' +
                '  6. question add → r1.t2.q5 No new issues. ' +
                '6 steps applied as one transaction.',
            },
          },
        ],
        rawOutput: { metadata: { truncated: false } },
      });
    });

    expect(screen.getByText('Применил 6 шагов')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^apply/u }));
    expect(screen.getByTitle('Открыть узел в дереве').textContent).toBe(
      '→ Раунд 1 / Чешская кухня',
    );

    store.dispose();
  });

  it('links the first created theme from MCP structuredContent, not the last node', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend, undefined, { tree: TREE });
    await startChat(user);

    act(() => {
      backend.emit({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-apply-mcp',
        name: 'siqraft_apply',
        status: 'in_progress',
        rawInput: { steps: [{ cmd: 'theme add' }, { cmd: 'question add' }] },
      });
      backend.emit({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-apply-mcp',
        status: 'completed',
        rawOutput: {
          content: [{ type: 'text', text: 'Changed: r1.t2. Created: r1.t1.q1.' }],
          structuredContent: {
            changed: [{ id: 't2', path: 'r1.t2' }],
            created: { id: 'q1', path: 'r1.t1.q1' },
            steps: [
              {
                cmd: 'theme add',
                changed: [{ id: 't2', path: 'r1.t2' }],
                created: { id: 't2', path: 'r1.t2' },
              },
              {
                cmd: 'question add',
                changed: [{ id: 'q1', path: 'r1.t1.q1' }],
                created: { id: 'q1', path: 'r1.t1.q1' },
              },
            ],
          },
        },
      });
    });

    expect(screen.getByText('Применил 2 шага')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^apply/u }));
    expect(screen.getByTitle('Открыть узел в дереве').textContent).toBe(
      '→ Раунд 1 / Чешская кухня',
    );

    store.dispose();
  });

  it('shows only result details in tool cards, never raw JSON', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);

    act(() => {
      backend.emit({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-apply',
        name: 'siqraft_apply',
        status: 'in_progress',
        rawInput: {},
      });
      backend.emit({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-apply',
        status: 'completed',
        rawOutput: {
          changed: [{ id: 't1', path: 'r1.t1' }],
          steps: [{}, {}],
        },
      });
      backend.emit({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-rename',
        name: 'siqraft_theme_rename',
        status: 'in_progress',
        rawInput: { ref: 'r1.t1', name: 'Прага и мосты' },
      });
      backend.emit({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-rename',
        status: 'completed',
        rawOutput: { changed: [{ id: 't1', path: 'r1.t1' }] },
      });
      backend.emit({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-validate',
        name: 'siqraft_validate',
        status: 'in_progress',
        rawInput: {},
      });
      backend.emit({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-validate',
        status: 'completed',
        rawOutput: { issues: [{ severity: 'error' }, { severity: 'warning' }] },
      });
      backend.emit({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-websearch',
        name: 'websearch',
        status: 'in_progress',
        rawInput: { query: 'Прага мосты' },
      });
      backend.emit({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-websearch',
        status: 'completed',
        rawOutput: { text: 'результаты поиска' },
      });
      backend.emit({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-webfetch',
        name: 'webfetch',
        status: 'in_progress',
        rawInput: { url: 'https://example.com/article' },
      });
      backend.emit({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-webfetch',
        status: 'completed',
        rawOutput: { text: 'страница' },
      });
      backend.emit({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-skill',
        name: 'skill',
        status: 'in_progress',
        rawInput: { name: 'post' },
      });
      backend.emit({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-skill',
        status: 'completed',
        rawOutput: { text: 'инструкции скилла' },
      });
    });

    expect(screen.getByText('Применил 2 шага')).toBeTruthy();
    expect(screen.getByText('theme_rename')).toBeTruthy();
    expect(screen.getByText('validate')).toBeTruthy();
    expect(screen.getByText('1 ошибка, 1 предупреждение')).toBeTruthy();
    expect(screen.getByText('websearch')).toBeTruthy();
    expect(screen.getByText('Прага мосты')).toBeTruthy();
    expect(screen.getByText('webfetch')).toBeTruthy();
    expect(screen.getByText('example.com')).toBeTruthy();
    expect(screen.getByText('skill')).toBeTruthy();
    expect(screen.getByText('post')).toBeTruthy();

    for (const card of screen.getAllByTestId('chat-tool-card')) {
      expect(card.textContent).not.toContain('{');
      expect(card.textContent).not.toContain('}');
    }

    store.dispose();
  });

  it('starts the session on the first send when a model is connected', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);

    const composer = await screen.findByLabelText<HTMLTextAreaElement>(
      'Спросите агента… @ — узел',
    );
    await waitFor(() => expect(composer.disabled).toBe(false));
    expect(backend.starts).toHaveLength(0);

    await user.type(composer, 'Сделай тему');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(backend.starts).toEqual([{ docId: 'doc-1' }]));
    await waitFor(() => expect(backend.prompts).toHaveLength(1));
    expect(backend.prompts[0]?.prompt).toEqual([{ type: 'text', text: 'Сделай тему' }]);
    expect(backend.starts).toHaveLength(1);

    store.dispose();
  });

  it('shows quick tasks in an empty chat and fills them from the slash menu', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend, undefined, {
      node: SELECTED_THEME,
      tree: TREE,
    });
    await startChat(user);

    const labels = [
      'Сгенерировать тему',
      'Проверить факты',
      'Найти дубли',
      'Выровнять сложность',
      'Импорт из текста',
    ];
    for (const label of labels) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }

    const composer = screen.getByLabelText<HTMLTextAreaElement>(
      'Спросите агента… @ — узел',
    );
    await user.click(screen.getByRole('button', { name: labels[0] ?? '' }));
    expect(composer.value).toContain('«Прага» (r1.t1)');
    expect(backend.prompts).toHaveLength(0);

    for (const label of labels) {
      await user.clear(composer);
      await user.type(composer, '/');
      const menu = await screen.findByTestId('chat-quick-menu');
      expect(within(menu).getAllByRole('menuitem')).toHaveLength(labels.length);
      await user.click(within(menu).getByRole('menuitem', { name: label }));
      expect(composer.value).toContain('«Прага» (r1.t1)');
    }

    expect(backend.prompts).toHaveLength(0);
    store.dispose();
  });

  it('adds an @ mention and sends selected-node context', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend, undefined, {
      node: SELECTED_THEME,
      tree: TREE,
    });
    await startChat(user);

    const composer = screen.getByLabelText<HTMLTextAreaElement>(
      'Спросите агента… @ — узел',
    );
    await user.type(composer, 'Сделай тему @Чешская кух');
    const menu = await screen.findByTestId('chat-mention-menu');
    const options = within(menu).getAllByRole('option');
    expect(options).toHaveLength(1);
    const option = options[0];
    if (option === undefined) {
      throw new Error('Expected a node suggestion');
    }
    expect(option.getAttribute('aria-selected')).toBe('true');
    await user.click(option);

    expect(screen.getByTestId('chat-mention-chip').textContent).toContain(
      '@Раунд 1 / Чешская кухня',
    );
    expect(composer.value).not.toContain('@Чешская кух');

    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(backend.prompts).toHaveLength(1);
    });
    expect(backend.prompts[0]?.context).toEqual({
      selected: { path: 'r1.t1' },
      mentions: [{ path: 'r1.t2' }],
    });
    expect(screen.queryByTestId('chat-mention-chip')).toBeNull();
    expect(screen.getByTestId('chat-message-mention').textContent).toContain(
      '@Раунд 1 / Чешская кухня',
    );

    store.dispose();
  });

  it('keeps one active mention row for keyboard and mouse', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend, undefined, { tree: TREE });
    await startChat(user);

    const composer = screen.getByLabelText<HTMLTextAreaElement>(
      'Спросите агента… @ — узел',
    );
    await user.type(composer, '@');
    const menu = await screen.findByTestId('chat-mention-menu');
    expect(within(menu).getAllByRole('option')).toHaveLength(5);

    await user.hover(within(menu).getAllByRole('option')[1] as HTMLElement);
    const selected = within(menu)
      .getAllByRole('option')
      .filter((candidate) => candidate.getAttribute('aria-selected') === 'true');
    expect(selected).toHaveLength(1);
    expect(selected[0]?.textContent).toContain('Раунд 1');

    store.dispose();
  });

  it('calls agent.cancel from the stop button while the agent thinks', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);

    await user.type(screen.getByLabelText('Спросите агента… @ — узел'), 'Сделай тему');
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Агент думает…')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Стоп' }));
    expect(backend.cancels).toEqual([{ sessionId: 's1' }]);
    expect(await screen.findByText('Остановлено')).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByText('Агент думает…')).toBeNull();
    });

    store.dispose();
  });

  it('shows the agent failure reason under a clear heading', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    backend.promptFailure = new BackendError('agent.exited', 'Agent process exited with code 1');
    const store = renderPanel(backend);
    await startChat(user);

    await user.type(screen.getByLabelText('Спросите агента… @ — узел'), 'Сделай тему');
    await user.keyboard('{Enter}');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Агент отключился');
    expect(alert.textContent).toContain('Agent process exited with code 1');

    store.dispose();
  });

  it('sends an image-only turn and keeps its thumbnail in history', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);

    const sent = store.send('', undefined, 'doc-1', [ATTACHMENT]);
    await waitFor(() => {
      expect(backend.prompts).toHaveLength(1);
    });
    expect(backend.prompts[0]?.prompt).toEqual([]);
    expect(backend.prompts[0]?.attachments).toEqual([
      { name: 'photo.png', mimeType: 'image/png', base64: ATTACHMENT.base64 },
    ]);
    expect(await screen.findByTestId('chat-message-attachment')).toBeTruthy();

    act(() => backend.finishPrompt());
    expect(await sent).toBe(true);
    store.dispose();
  });

  it('keeps attachments in history when the agent refuses images', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    backend.promptFailure = new BackendError(
      'agent.imageUnsupported',
      'Agent session does not accept images: s1',
    );
    const store = renderPanel(backend);
    await startChat(user);

    const accepted = await store.send('Посмотри картинку', undefined, 'doc-1', [ATTACHMENT]);
    expect(accepted).toBe(false);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Этот агент не принимает картинки.');
    expect(screen.getAllByTestId('chat-message-attachment')).toHaveLength(1);

    store.dispose();
  });

  it('warns before sending images to a hosted model and sends on request (X25)', async () => {
    stubImageIo();
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);

    await user.upload(screen.getByTestId('chat-file-input'), PNG_FILE);
    await screen.findByTestId('chat-attachment-preview');
    await user.type(
      screen.getByLabelText('Спросите агента… @ — узел'),
      'Посмотри картинку',
    );
    await user.keyboard('{Enter}');

    expect(await screen.findByTestId('chat-image-warning')).toBeTruthy();
    expect(backend.prompts).toHaveLength(0);

    await user.click(screen.getByTestId('chat-image-send-anyway'));
    await waitFor(() => expect(backend.prompts).toHaveLength(1));
    expect(backend.prompts[0]?.attachments).toHaveLength(1);

    store.dispose();
  });

  it('blocks images for a custom model without the image checkbox (X25)', async () => {
    stubImageIo();
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);
    store.selectModel('siqraft/qwen');

    await user.upload(screen.getByTestId('chat-file-input'), PNG_FILE);
    await screen.findByTestId('chat-attachment-preview');
    const send = screen.getByRole('button', { name: 'Отправить' });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    expect(send.getAttribute('title')).toContain('не понимает картинки');
    await user.type(
      screen.getByLabelText('Спросите агента… @ — узел'),
      'Посмотри картинку',
    );
    await user.keyboard('{Enter}');

    expect((await screen.findByTestId('chat-attach-notice')).textContent).toContain(
      'не понимает картинки',
    );
    expect(backend.prompts).toHaveLength(0);
    expect(screen.queryByTestId('chat-image-warning')).toBeNull();

    store.dispose();
  });

  it('turns a provider image rejection into a localized hint (X25)', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    backend.promptFailure = new BackendError(
      'provider.invalid-request',
      'HTTP 400: "image_url" is not supported by this model',
    );
    const store = renderPanel(backend);
    await startChat(user);

    await store.send('Посмотри картинку', undefined, 'doc-1', [ATTACHMENT]);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Провайдер отклонил картинку');
    expect(alert.textContent).not.toContain('HTTP 400');

    store.dispose();
  });

  it('cancels the turn on Escape', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);

    await user.type(screen.getByLabelText('Спросите агента… @ — узел'), 'Сделай тему');
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Агент думает…')).toBeTruthy();

    await user.keyboard('{Escape}');
    expect(backend.cancels).toEqual([{ sessionId: 's1' }]);

    store.dispose();
  });

  it('rolls back two turns with the same prompt independently by group', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const revert = vi.fn(() => Promise.resolve(true));
    const store = renderPanel(backend, revert);
    await startChat(user);
    const composer = screen.getByLabelText<HTMLTextAreaElement>(
      'Спросите агента… @ — узел',
    );

    await user.type(composer, 'Сделай тему');
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('button', { name: 'Откатить ход' })).toBeNull();
    act(() => backend.finishPrompt('turn-1'));
    await screen.findByTestId('chat-revert-turn-1');

    await waitFor(() => expect(composer.disabled).toBe(false));
    await user.type(composer, 'Сделай тему');
    await user.keyboard('{Enter}');
    act(() => backend.finishPrompt('turn-2'));
    await screen.findByTestId('chat-revert-turn-2');

    await user.click(screen.getByTestId('chat-revert-turn-1'));
    expect(revert).toHaveBeenLastCalledWith('turn-1');
    await user.click(screen.getByTestId('chat-revert-turn-2'));
    expect(revert).toHaveBeenLastCalledWith('turn-2');
    expect(revert).toHaveBeenCalledTimes(2);

    store.dispose();
  });

  it('shows the connect empty state and disables input without a model', async () => {
    const backend = new FakeChatBackend('remote', false);
    const store = renderPanel(backend);

    expect(await screen.findByTestId('chat-connect-model')).toBeTruthy();
    expect(screen.getByText('Агент не подключён')).toBeTruthy();
    expect(screen.getByText('Подключите модель, чтобы агент мог работать.')).toBeTruthy();
    const composer = screen.getByLabelText<HTMLTextAreaElement>(
      'Спросите агента… @ — узел',
    );
    expect(composer.disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Новый чат' }).disabled).toBe(
      true,
    );

    store.dispose();
  });

  it('groups models by provider and calls agent.setModel', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);

    const picker = await screen.findByTestId('chat-model');
    await user.click(picker);
    expect(await screen.findByRole('listbox', { name: 'Модель' })).toBeTruthy();
    expect(screen.getByText('OpenCode Go')).toBeTruthy();
    expect(screen.getByText('Свой API')).toBeTruthy();
    await user.click(screen.getByRole('option', { name: 'Qwen' }));
    expect(backend.modelsSet).toEqual([{ sessionId: 's1', model: 'siqraft/qwen' }]);

    store.dispose();
  });

  it('shows the active session dot next to the model name', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);

    await waitFor(() => {
      expect(screen.getByTestId('chat-model').textContent).toBe('Kimi K3');
    });
    expect(screen.getByTitle('Подключён')).toBeTruthy();
    expect(screen.getByTestId('chat-model').textContent).not.toContain('не подключена');

    store.dispose();
  });

  it('shows the active session dot with "подключён" when the model has no name', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);

    act(() => {
      backend.emitModels({ sessionId: 's1', groups: [] });
    });

    await waitFor(() => {
      expect(screen.getByTestId('chat-model').textContent).toBe('подключён');
    });
    expect(screen.getByTitle('Подключён')).toBeTruthy();
    expect(screen.queryByText('не подключена')).toBeNull();

    store.dispose();
  });

  it('shows "не подключена" without the session dot before a session starts', async () => {
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);

    await waitFor(() => {
      expect(store.getState().settingsLoaded).toBe(true);
    });
    expect(screen.getByTestId('chat-model').textContent).toBe('не подключена');
    expect(screen.queryByTitle('Подключён')).toBeNull();
    expect(screen.queryByText('подключён')).toBeNull();

    store.dispose();
  });

  it('explains that the Web mode has no agent', async () => {
    const backend = new FakeChatBackend('inprocess');
    const store = renderPanel(backend);

    expect(await screen.findByText('Агент доступен в приложении и в siqraft serve.')).toBeTruthy();
    expect(backend.settingsCalls).toBe(0);

    store.dispose();
  });

  it.each([
    ['Разрешить один раз', 'allow-once'],
    ['Всегда для сессии', 'allow-always'],
    ['Отклонить', 'reject-once'],
    ['Запретить всегда', 'reject-always'],
  ])('answers the permission request with "%s"', async (label, optionId) => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);

    act(() => {
      backend.emitPermission(permissionEvent());
    });

    const dialog = await screen.findByRole('dialog', { name: 'Агент просит разрешение' });
    expect(dialog.textContent).toContain('question.add');
    expect(dialog.textContent).toContain('"price":300');
    expect(dialog.textContent).toContain('Добавить вопрос в тему «Прага»');
    expect(dialog.textContent).toContain('Разрешение действует только в этой сессии.');

    await user.click(screen.getByRole('button', { name: label }));

    await waitFor(() => {
      expect(backend.permissionAnswers).toEqual([
        {
          sessionId: 's1',
          requestId: 'perm-1',
          outcome: { outcome: 'selected', optionId },
        },
      ]);
    });
    expect(screen.queryByRole('dialog')).toBeNull();

    store.dispose();
  });

  it('refuses the request when the dialog is closed', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);

    act(() => {
      backend.emitPermission(permissionEvent());
    });
    await screen.findByRole('dialog', { name: 'Агент просит разрешение' });

    await user.click(screen.getByRole('button', { name: 'Закрыть' }));

    await waitFor(() => {
      expect(backend.permissionAnswers).toEqual([
        {
          sessionId: 's1',
          requestId: 'perm-1',
          outcome: { outcome: 'selected', optionId: 'reject-once' },
        },
      ]);
    });
    expect(screen.queryByRole('dialog')).toBeNull();

    store.dispose();
  });

  it('refuses the request on Escape', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);

    act(() => {
      backend.emitPermission(permissionEvent());
    });
    await screen.findByRole('dialog', { name: 'Агент просит разрешение' });

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(backend.permissionAnswers).toEqual([
        {
          sessionId: 's1',
          requestId: 'perm-1',
          outcome: { outcome: 'selected', optionId: 'reject-once' },
        },
      ]);
    });
    expect(backend.cancels).toHaveLength(0);

    store.dispose();
  });

  it('replays "always allow" only within the same agent session', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);
    await startChat(user);

    act(() => {
      backend.emitPermission(permissionEvent());
    });
    await screen.findByRole('dialog', { name: 'Агент просит разрешение' });
    await user.click(screen.getByRole('button', { name: 'Всегда для сессии' }));

    await waitFor(() => {
      expect(backend.permissionAnswers).toHaveLength(1);
    });

    act(() => {
      backend.emitPermission(permissionEvent({ requestId: 'perm-2' }));
    });
    await waitFor(() => {
      expect(backend.permissionAnswers).toHaveLength(2);
    });
    expect(backend.permissionAnswers[1]?.outcome).toEqual({
      outcome: 'selected',
      optionId: 'allow-always',
    });
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Новый чат' }));
    await waitFor(() => {
      const composer = screen.getByLabelText<HTMLTextAreaElement>(
        'Спросите агента… @ — узел',
      );
      expect(composer.disabled).toBe(false);
    });

    act(() => {
      backend.emitPermission(permissionEvent({ requestId: 'perm-3' }));
    });
    expect(await screen.findByRole('dialog', { name: 'Агент просит разрешение' })).toBeTruthy();

    store.dispose();
  });

  it('lists past sessions in the order the server returns them', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    backend.sessions = [
      {
        sessionId: 's2',
        title: 'Собери вопросы про Прагу',
        name: 'Пакет',
        updatedAt: '2026-12-13T12:30:00.000Z',
      },
      {
        sessionId: 's1',
        title: '',
        name: 'Пакет',
        updatedAt: '2026-12-12T09:05:00.000Z',
      },
    ];
    const store = renderPanel(backend);

    await user.click(await screen.findByTestId('chat-history'));

    const rows = await screen.findAllByRole('menuitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('Собери вопросы про Прагу');
    expect(rows[1]?.textContent).toContain('Без названия');
    expect(backend.sessionCalls).toEqual([{ docId: 'doc-1' }]);

    store.dispose();
  });

  it('shows one disabled empty item when there are no past sessions', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    const store = renderPanel(backend);

    await user.click(await screen.findByTestId('chat-history'));

    const rows = await screen.findAllByRole('menuitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toBe('Пока пусто');
    expect(rows[0]?.hasAttribute('disabled')).toBe(true);
    expect(screen.queryByTestId(/^chat-session-/u)).toBeNull();

    store.dispose();
  });

  it('shows the usual chat error when the session list fails', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    backend.sessionsFailure = new BackendError('internal', 'index is gone');
    const store = renderPanel(backend);

    await user.click(await screen.findByTestId('chat-history'));

    expect(await screen.findByText(/Не удалось загрузить историю/u)).toBeTruthy();

    store.dispose();
  });

  it('hides the history button in web mode without an agent', async () => {
    const backend = new FakeChatBackend('inprocess');
    const store = renderPanel(backend);

    await waitFor(() => {
      expect(screen.getByTestId('chat-messages')).toBeTruthy();
    });
    expect(screen.queryByTestId('chat-history')).toBeNull();

    store.dispose();
  });

  it('continues a past session: replays its feed and sends the next turn there', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    backend.sessions = PAST_SESSIONS;
    backend.loadReplay = [
      {
        sessionId: 's2',
        update: {
          sessionUpdate: 'user_message_chunk',
          content: { type: 'text', text: 'Собери вопросы про Прагу' },
        },
      },
      {
        sessionId: 's2',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Собрал пять вопросов.' },
        },
      },
    ];
    const store = renderPanel(backend);
    await startChat(user);
    await sendTurn(user, backend, store, 'Старая лента');

    await user.click(await screen.findByTestId('chat-history'));
    const row = await screen.findByTestId<HTMLButtonElement>('chat-session-s2');
    expect(row.disabled).toBe(false);
    await user.click(row);

    expect(await screen.findByText('Собрал пять вопросов.')).toBeTruthy();
    expect(screen.getByText('Собери вопросы про Прагу')).toBeTruthy();
    expect(screen.queryByText('Старая лента')).toBeNull();
    expect(backend.loadCalls).toEqual([{ sessionId: 's2', docId: 'doc-1' }]);
    // The live session is stopped the same way `newChat` does it.
    expect(backend.stops).toEqual([{ sessionId: 's1' }]);
    expect(store.getState().sessionId).toBe('s2');
    // The menu closes after the pick.
    expect(screen.queryByTestId('chat-session-s2')).toBeNull();

    await user.type(screen.getByLabelText('Спросите агента… @ — узел'), 'Продолжим');
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(backend.prompts).toHaveLength(2);
    });
    expect(backend.prompts[1]?.sessionId).toBe('s2');

    store.dispose();
  });

  it('does nothing when the current session is picked again', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    backend.sessions = PAST_SESSIONS;
    backend.loadReplay = [
      {
        sessionId: 's2',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Собрал пять вопросов.' },
        },
      },
    ];
    const store = renderPanel(backend);
    await startChat(user);

    await user.click(await screen.findByTestId('chat-history'));
    await user.click(await screen.findByTestId('chat-session-s2'));
    expect(await screen.findByText('Собрал пять вопросов.')).toBeTruthy();

    await user.click(await screen.findByTestId('chat-history'));
    await user.click(await screen.findByTestId('chat-session-s2'));

    expect(backend.loadCalls).toHaveLength(1);
    expect(screen.getAllByText('Собрал пять вопросов.')).toHaveLength(1);

    store.dispose();
  });

  it('keeps the session rows disabled while a turn runs', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    backend.sessions = PAST_SESSIONS;
    const store = renderPanel(backend);
    await startChat(user);

    await user.type(screen.getByLabelText('Спросите агента… @ — узел'), 'Долгий ход');
    await user.keyboard('{Enter}');
    expect(store.getState().status).toBe('thinking');

    await user.click(await screen.findByTestId('chat-history'));
    const row = await screen.findByTestId<HTMLButtonElement>('chat-session-s2');
    expect(row.disabled).toBe(true);

    act(() => {
      backend.finishPrompt();
    });

    store.dispose();
  });

  it('closes the history menu on an outside click', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    backend.sessions = PAST_SESSIONS;
    const store = renderPanel(backend);

    await user.click(await screen.findByTestId('chat-history'));
    expect(await screen.findByTestId('chat-session-s2')).toBeTruthy();

    await user.click(screen.getByTestId('chat-messages'));

    expect(screen.queryByTestId('chat-session-s2')).toBeNull();

    store.dispose();
  });

  it('closes the history menu on Escape', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    backend.sessions = PAST_SESSIONS;
    const store = renderPanel(backend);

    await user.click(await screen.findByTestId('chat-history'));
    expect(await screen.findByTestId('chat-session-s2')).toBeTruthy();

    await user.keyboard('{Escape}');

    expect(screen.queryByTestId('chat-session-s2')).toBeNull();

    store.dispose();
  });

  it('keeps the previous feed when the session fails to load', async () => {
    const user = userEvent.setup();
    const backend = new FakeChatBackend();
    backend.sessions = PAST_SESSIONS;
    backend.loadFailure = new BackendError('agent.loadUnsupported', 'session/load is missing');
    const store = renderPanel(backend);
    await startChat(user);
    await sendTurn(user, backend, store, 'Старая лента');

    await user.click(await screen.findByTestId('chat-history'));
    await user.click(await screen.findByTestId('chat-session-s2'));

    expect(await screen.findByText(/Не удалось загрузить историю/u)).toBeTruthy();
    expect(screen.getByText('Старая лента')).toBeTruthy();
    // A failed load keeps the previous session alive.
    expect(backend.stops).toEqual([]);
    expect(store.getState().sessionId).toBe('s1');
    expect(store.getState().status).toBe('ready');

    store.dispose();
  });
});
