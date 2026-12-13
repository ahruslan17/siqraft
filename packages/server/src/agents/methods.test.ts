import { describe, expect, it } from 'vitest';

import type { AgentManager } from './manager.js';
import { agentMethods } from './methods.js';
import type { SessionIndexRecord } from './session-index.js';

interface FakeManagerCalls {
  readonly sessions: (string | null)[];
  readonly load: { readonly sessionId: string; readonly docId: string }[];
}

interface FakeManager {
  readonly manager: AgentManager;
  readonly calls: FakeManagerCalls;
}

/**
 * X38: only the two methods under test; the handlers must not reach anything
 * else, so the fake has no other members.
 */
function fakeManager(records: readonly SessionIndexRecord[]): FakeManager {
  const calls: FakeManagerCalls = { sessions: [], load: [] };
  const manager = {
    sessions: (path: string | null) => {
      calls.sessions.push(path);
      return Promise.resolve(records.filter((record) => record.path === path));
    },
    load: (sessionId: string, docId: string) => {
      calls.load.push({ sessionId, docId });
      return Promise.resolve(sessionId);
    },
  } as unknown as AgentManager;
  return { manager, calls };
}

function record(sessionId: string, path: string | null, updatedAt: string): SessionIndexRecord {
  return {
    sessionId,
    acpSessionId: `acp-${sessionId}`,
    path,
    name: 'Package',
    title: `Turn ${sessionId}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
  };
}

describe('agentMethods (X38)', () => {
  it('lists the sessions of the package path and keeps the registry order', async () => {
    const newer = '2026-01-02T00:00:00.000Z';
    const older = '2026-01-01T00:00:00.000Z';
    const records = [
      record('s2', '/tmp/package.siq', newer),
      record('s1', '/tmp/package.siq', older),
    ];
    const { manager, calls } = fakeManager(records);
    const methods = agentMethods(manager, {
      documentInfo: (docId) =>
        docId === 'doc1' ? { path: '/tmp/package.siq', name: 'Package' } : undefined,
    });

    await expect(methods['agent.sessions']({ docId: 'doc1' })).resolves.toEqual({
      sessions: [
        { sessionId: 's2', title: 'Turn s2', name: 'Package', updatedAt: newer },
        { sessionId: 's1', title: 'Turn s1', name: 'Package', updatedAt: older },
      ],
    });
    expect(calls.sessions).toEqual(['/tmp/package.siq']);
  });

  it('asks the manager for a null path when the document or its file is unknown', async () => {
    const { manager, calls } = fakeManager([record('s1', '/tmp/package.siq', '2026-01-01')]);
    const methods = agentMethods(manager, {
      documentInfo: () => ({ path: null, name: 'Untitled' }),
    });

    await expect(methods['agent.sessions']({ docId: 'doc2' })).resolves.toEqual({ sessions: [] });
    expect(calls.sessions).toEqual([null]);
  });

  it('loads a session for the document and returns its id', async () => {
    const { manager, calls } = fakeManager([]);
    const methods = agentMethods(manager);

    await expect(methods['agent.load']({ sessionId: 's1', docId: 'doc1' })).resolves.toEqual({
      sessionId: 's1',
    });
    expect(calls.load).toEqual([{ sessionId: 's1', docId: 'doc1' }]);
  });
});
