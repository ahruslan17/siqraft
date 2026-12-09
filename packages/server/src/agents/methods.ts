import type * as acp from '@agentclientprotocol/sdk';
import type { MethodParams, MethodResult } from '@siqraft/protocol';

import type { AgentManager, PromptContext } from './manager.js';

export type AgentMethodName =
  | 'agent.list'
  | 'agent.start'
  | 'agent.prompt'
  | 'agent.cancel'
  | 'agent.setModel'
  | 'agent.permission.answer'
  | 'agent.stop';

/** One handler per `agent.*` method, ready for the JSON-RPC server (S03). */
export type AgentMethodHandlers = {
  readonly [M in AgentMethodName]: (params: MethodParams<M>) => Promise<MethodResult<M>>;
};

/**
 * Binds the protocol table to the manager. The server registers these handlers
 * once S03 merges; the manager itself stays transport-agnostic.
 */
export function agentMethods(manager: AgentManager): AgentMethodHandlers {
  return {
    'agent.list': () => Promise.resolve({ sessions: manager.list() }),
    'agent.start': async ({ docId }) => ({
      sessionId: await manager.start(docId),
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
