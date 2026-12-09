import { describe, expect, it } from 'vitest';

import { EVENTS, type EventName } from './events.js';

const validParams: Record<EventName, unknown> = {
  'doc.changed': {
    docId: 'doc1',
    seq: 2,
    changed: [{ id: 'n2' }, { path: 'r1.t1' }],
    author: 'agent:s1',
  },
  'doc.saved': {
    docId: 'doc1',
    path: '/tmp/package.siq',
    auto: true,
    at: '2026-01-02T12:03:00.000Z',
  },
  'doc.autosave': {
    docId: 'doc1',
    status: 'saved',
    at: '2026-01-02T12:03:00.000Z',
    errors: false,
  },
  'agent.update': {
    sessionId: 's1',
    update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hi' } },
  },
  'agent.permission': {
    sessionId: 's1',
    requestId: 'r1',
    toolCall: { toolCallId: 't1', title: 'question.add' },
    options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }],
  },
  'agent.models': {
    sessionId: 's1',
    groups: [
      {
        id: 'opencode-go',
        name: 'OpenCode Go',
        models: [{ id: 'opencode-go/kimi-k3', name: 'Kimi K3' }],
      },
    ],
    selected: 'opencode-go/kimi-k3',
  },
};

const invalidParams: Record<EventName, readonly unknown[]> = {
  'doc.changed': [{ docId: 'doc1', seq: 1, changed: [], author: 'robot' }],
  'doc.saved': [{ docId: 'doc1' }],
  'doc.autosave': [{ docId: 'doc1', status: 'writing' }, { status: 'saved' }],
  'agent.update': [{ sessionId: 's1', update: { content: { type: 'text', text: 'Hi' } } }],
  'agent.permission': [
    {
      sessionId: 's1',
      requestId: 'r1',
      toolCall: {},
      options: [{ optionId: 'a', name: 'Allow', kind: 'maybe' }],
    },
  ],
  'agent.models': [
    { sessionId: 's1', groups: [{ id: 'x', name: 'X', models: [{ id: '', name: 'M' }] }] },
  ],
};

describe('EVENTS', () => {
  it('has a params schema for every event', () => {
    for (const def of Object.values(EVENTS)) {
      expect(typeof def.params.safeParse).toBe('function');
    }
  });

  it('accepts valid event payloads', () => {
    for (const name of Object.keys(EVENTS) as EventName[]) {
      expect(EVENTS[name].params.safeParse(validParams[name]).success, name).toBe(true);
    }
  });

  it('rejects invalid event payloads', () => {
    for (const name of Object.keys(EVENTS) as EventName[]) {
      for (const params of invalidParams[name]) {
        expect(EVENTS[name].params.safeParse(params).success, name).toBe(false);
      }
    }
  });
});
