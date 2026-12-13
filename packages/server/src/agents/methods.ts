import type * as acp from '@agentclientprotocol/sdk';
import type { MethodParams, MethodResult } from '@siqraft/protocol';

import type { AgentManager, DocumentInfoProvider, PromptContext } from './manager.js';

export type AgentMethodName =
  | 'agent.list'
  | 'agent.sessions'
  | 'agent.start'
  | 'agent.load'
  | 'agent.prompt'
  | 'agent.cancel'
  | 'agent.setModel'
  | 'agent.permission.answer'
  | 'agent.stop';

/** One handler per `agent.*` method, ready for the JSON-RPC server (S03). */
export type AgentMethodHandlers = {
  readonly [M in AgentMethodName]: (params: MethodParams<M>) => Promise<MethodResult<M>>;
};

export interface AgentMethodsOptions {
  /**
   * X38: package of an open document, the same lookup the session registry
   * uses. Without it a document has no known path and no listed sessions.
   */
  readonly documentInfo?: DocumentInfoProvider;
}

/**
 * Binds the protocol table to the manager. The server registers these handlers
 * once S03 merges; the manager itself stays transport-agnostic.
 */
export function agentMethods(
  manager: AgentManager,
  options: AgentMethodsOptions = {},
): AgentMethodHandlers {
  const { documentInfo } = options;
  return {
    'agent.list': () => Promise.resolve({ sessions: manager.list() }),
    'agent.sessions': async ({ docId }) => {
      const records = await manager.sessions(documentInfo?.(docId)?.path ?? null);
      return {
        sessions: records.map((record) => ({
          sessionId: record.sessionId,
          title: record.title,
          name: record.name,
          updatedAt: record.updatedAt,
        })),
      };
    },
    'agent.start': async ({ docId }) => ({
      sessionId: await manager.start(docId),
    }),
    'agent.load': async ({ sessionId, docId }) => ({
      sessionId: await manager.load(sessionId, docId),
    }),
    'agent.prompt': async ({ sessionId, prompt, context, attachments }) => {
      // ACP may add content block types; the protocol schema keeps them loose,
      // so they are forwarded to the agent verbatim.
      const result = await manager.prompt(
        sessionId,
        prompt as unknown as acp.ContentBlock[],
        context as PromptContext | undefined,
        attachments,
      );
      return { stopReason: result.stopReason, group: result.group };
    },
    'agent.cancel': async ({ sessionId }) => {
      await manager.cancel(sessionId);
      return {};
    },
    'agent.setModel': async ({ sessionId, model }) => {
      await manager.setModel(sessionId, model);
      return {};
    },
    'agent.permission.answer': ({ sessionId, requestId, outcome }) => {
      manager.answerPermission(sessionId, requestId, outcome);
      return Promise.resolve({});
    },
    'agent.stop': async ({ sessionId }) => {
      await manager.stop(sessionId);
      return {};
    },
  };
}
