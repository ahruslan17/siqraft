import { describe, expect, it } from 'vitest';

import { METHODS, type MethodName } from './methods.js';
import {
  createIssue,
  createJournalEntry,
  createOpenedDocument,
  createSnapshot,
} from './test-fixtures.js';

interface Case {
  readonly params: unknown;
  readonly result: unknown;
}

const settingsView = {
  opencode: { enabled: true, hasKey: true, persisted: false },
  custom: {
    baseURL: 'http://127.0.0.1:8080/v1',
    models: ['test-model'],
    selectedModel: 'test-model',
    hasKey: true,
    persisted: false,
  },
  websearch: { enabled: true },
};

const validCases: Record<MethodName, Case> = {
  'doc.new': {
    params: {},
    result: createOpenedDocument(),
  },
  'doc.open': {
    params: { path: '/tmp/package.siq' },
    result: { ...createOpenedDocument(), warnings: [createIssue()] },
  },
  'doc.save': {
    params: { docId: 'doc1', force: true },
    result: { path: '/tmp/package.siq', bytes: 'QUJD', issues: [createIssue()] },
  },
  'doc.close': {
    params: { docId: 'doc1' },
    result: {},
  },
  'doc.snapshot': {
    params: { docId: 'doc1' },
    result: createSnapshot(),
  },
  'doc.apply': {
    params: {
      docId: 'doc1',
      call: { op: 'round.add', params: { name: 'Round' } },
      group: 'g1',
    },
    result: { seq: 1, changed: [{ id: 'n2' }], created: { path: 'r1' } },
  },
  'doc.undo': {
    params: { docId: 'doc1' },
    result: { seq: 2 },
  },
  'doc.redo': {
    params: { docId: 'doc1' },
    result: null,
  },
  'doc.revertGroup': {
    params: { docId: 'doc1', group: 'g1' },
    result: { seq: 3 },
  },
  'doc.history': {
    params: { docId: 'doc1' },
    result: [createJournalEntry()],
  },
  'doc.list': {
    params: {},
    result: { docs: [{ docId: 'doc1', name: 'Package', path: '/tmp/package.siq', dirty: false }] },
  },
  'doc.query': {
    params: { docId: 'doc1', call: { query: 'tree', params: { depth: 2 } } },
    result: { id: 'n1', children: [] },
  },
  'doc.validate': {
    params: { docId: 'doc1' },
    result: [createIssue()],
  },
  'media.get': {
    params: { docId: 'doc1', category: 'Images', name: 'logo.png' },
    result: { mime: 'image/png', base64: 'QUJD' },
  },
  'media.add': {
    params: { docId: 'doc1', category: 'Audio', name: 'theme.mp3', base64: 'QUJD' },
    result: { name: 'theme.mp3' },
  },
  'settings.get': {
    params: {},
    result: settingsView,
  },
  'settings.setOpenCode': {
    params: { apiKey: 'oc_sk_test' },
    result: { settings: settingsView, opencode: { groups: [{ id: 'go', modelCount: 36 }] } },
  },
  'settings.setCustom': {
    params: { baseURL: 'http://127.0.0.1:8080/v1', apiKey: null },
    result: { settings: settingsView, models: ['test-model'] },
  },
  'settings.setWebsearch': {
    params: { enabled: false },
    result: { settings: settingsView },
  },
  'settings.refreshModels': {
    params: {},
    result: { custom: ['test-model'] },
  },
  'agent.profiles': {
    params: {},
    result: {
      profiles: [
        {
          id: 'claude-code',
          title: 'Claude Code',
          command: 'claude-agent-acp',
          args: [],
          detect: { command: 'claude-agent-acp', args: ['--version'] },
          install: { ru: 'Установите адаптер', en: 'Install the adapter' },
          installed: true,
          version: '0.115.1',
        },
      ],
    },
  },
  'agent.saveCustom': {
    params: { name: 'My agent', command: 'my-agent', args: ['--acp'] },
    result: {
      profile: {
        id: 'custom:My agent',
        title: 'My agent',
        command: 'my-agent',
        args: ['--acp'],
      },
    },
  },
  'agent.list': {
    params: {},
    result: { profiles: [] },
  },
  'agent.start': {
    params: { profileId: 'claude-code', docId: 'doc1' },
    result: { sessionId: 's1' },
  },
  'agent.prompt': {
    params: {
      sessionId: 's1',
      prompt: [{ type: 'text', text: 'Add a round' }],
      context: {
        selected: { path: 'r1.t1.q1' },
        mentions: [{ id: 'n3' }],
      },
    },
    result: { stopReason: 'end_turn', group: 'turn-1-abc' },
  },
  'agent.cancel': {
    params: { sessionId: 's1' },
    result: {},
  },
  'agent.setModel': {
    params: { sessionId: 's1', model: 'opencode-go/kimi-k3' },
    result: {},
  },
  'agent.permission.answer': {
    params: {
      sessionId: 's1',
      requestId: 'r1',
      outcome: { outcome: 'selected', optionId: 'allow-once' },
    },
    result: {},
  },
  'agent.stop': {
    params: { sessionId: 's1' },
    result: {},
  },
};

const invalidParams: Record<MethodName, readonly unknown[]> = {
  'doc.new': [{ name: 42 }],
  'doc.open': [{ path: '/a.siq', bytes: 'QUJD' }, {}],
  'doc.save': [{ docId: '' }],
  'doc.close': [{ docId: 1 }],
  'doc.snapshot': [{ docId: '' }],
  'doc.apply': [{ docId: 'doc1', call: { op: '', params: {} } }],
  'doc.undo': [{ docId: 'doc1', extra: true }],
  'doc.redo': [{ docId: 'doc1', extra: true }],
  'doc.revertGroup': [{ docId: 'doc1' }],
  'doc.history': [{ docId: null }],
  'doc.list': [{ extra: true }],
  'doc.query': [{ docId: 'doc1', call: { query: '', params: {} } }],
  'doc.validate': [{ docId: [] }],
  'media.get': [{ docId: 'doc1', category: 'Images' }],
  'media.add': [{ docId: 'doc1', category: 'Files', name: 'a', base64: 'QUJD' }],
  'settings.get': [{ extra: true }],
  'settings.setOpenCode': [{ apiKey: '' }, { apiKey: 42 }],
  'settings.setCustom': [
    { baseURL: '', apiKey: null },
    { baseURL: 'https://x', apiKey: 42 },
  ],
  'settings.setWebsearch': [{ enabled: 'yes' }],
  'settings.refreshModels': [{ extra: true }],
  'agent.profiles': [{ extra: true }],
  'agent.saveCustom': [
    { name: 'Custom', command: 'run', env: { CLAUDE_API_KEY: 'secret' } },
    { name: '', command: 'run' },
    { name: 'Custom', command: '' },
  ],
  'agent.list': [{ unknown: true }],
  'agent.start': [{}],
  'agent.prompt': [
    { sessionId: 's1', prompt: 'hello' },
    {
      sessionId: 's1',
      prompt: [{ type: 'text', text: 'Add a round' }],
      context: { selected: { id: 'n1', path: 'r1' } },
    },
  ],
  'agent.cancel': [{ sessionId: '' }],
  'agent.setModel': [{ sessionId: 's1', model: '' }, { sessionId: 's1' }],
  'agent.permission.answer': [
    { sessionId: 's1', requestId: 'r1', outcome: { outcome: 'selected' } },
  ],
  'agent.stop': [{ sessionId: 's1', force: true }],
};

const invalidResults = [
  ['doc.new', { snapshot: createSnapshot() }],
  ['doc.open', { ...createOpenedDocument(), warnings: 'none' }],
  ['doc.snapshot', { seq: 1, package: { ...createSnapshot().package, media: {} } }],
  ['doc.apply', { seq: 1, changed: [{ path: 7 }] }],
  ['doc.history', [{ ...createJournalEntry(), author: 'robot' }]],
  ['doc.validate', [{ ...createIssue(), severity: 'fatal' }]],
  ['media.get', { mime: 'image/png', base64: 'not base64!' }],
] as const;

describe('METHODS', () => {
  it('has a params and result schema for every method', () => {
    for (const def of Object.values(METHODS)) {
      expect(typeof def.params.safeParse).toBe('function');
      expect(typeof def.result.safeParse).toBe('function');
    }
  });

  it('accepts a valid call and result for every method', () => {
    for (const name of Object.keys(METHODS) as MethodName[]) {
      const def = METHODS[name];
      const testCase = validCases[name];
      expect(def.params.safeParse(testCase.params).success, `${name} params`).toBe(true);
      expect(def.result.safeParse(testCase.result).success, `${name} result`).toBe(true);
    }
  });

  it('rejects invalid parameters for every method', () => {
    for (const name of Object.keys(METHODS) as MethodName[]) {
      const def = METHODS[name];
      for (const params of invalidParams[name]) {
        expect(def.params.safeParse(params).success, `${name} params`).toBe(false);
      }
    }
  });

  it('rejects invalid results', () => {
    for (const [name, result] of invalidResults) {
      const def = METHODS[name];
      expect(def.result.safeParse(result).success, `${name} result`).toBe(false);
    }
  });
});
