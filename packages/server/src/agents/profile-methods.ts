import type { MethodParams, MethodResult } from '@siqraft/protocol';

import type { AgentManager } from './manager.js';
import type { AgentProfiles } from './profiles.js';

export type AgentProfileMethodName = 'agent.profiles' | 'agent.saveCustom';

/** `agent.profiles` and `agent.saveCustom` handlers (A04). */
export type AgentProfileMethodHandlers = {
  readonly [M in AgentProfileMethodName]: (params: MethodParams<M>) => Promise<MethodResult<M>>;
};

/**
 * Binds the profile catalog to the protocol. Saving a custom agent also
 * refreshes the manager registry so the new id is immediately startable.
 */
export function agentProfileMethods(
  profiles: AgentProfiles,
  manager: AgentManager,
): AgentProfileMethodHandlers {
  return {
    'agent.profiles': async () => ({ profiles: await profiles.describe() }),
    'agent.saveCustom': async (params) => {
      const profile = await profiles.saveCustom({
        name: params.name,
        command: params.command,
        ...(params.args === undefined ? {} : { args: params.args }),
      });
      manager.setProfiles(await profiles.all());
      return { profile };
    },
  };
}
