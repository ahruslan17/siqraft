import type { MethodParams, MethodResult } from '@siqraft/protocol';

import type { AgentManager } from './manager.js';
import type { AgentProfileView, AgentProfiles } from './profiles.js';
import type { AgentProfile } from './types.js';

export type AgentProfileMethodName = 'agent.profiles' | 'agent.saveCustom';

/** `agent.profiles` and `agent.saveCustom` handlers (A04). */
export type AgentProfileMethodHandlers = {
  readonly [M in AgentProfileMethodName]: (params: MethodParams<M>) => Promise<MethodResult<M>>;
};

type ProfileWire = MethodResult<'agent.saveCustom'>['profile'];
type ProfileViewWire = MethodResult<'agent.profiles'>['profiles'][number];

/** The manager stores readonly arrays; the protocol result uses mutable ones. */
function toProfileWire(profile: AgentProfile): ProfileWire {
  return {
    id: profile.id,
    title: profile.title,
    command: profile.command,
    ...(profile.args === undefined ? {} : { args: [...profile.args] }),
    ...(profile.env === undefined ? {} : { env: { ...profile.env } }),
  };
}

function toProfileViewWire(view: AgentProfileView): ProfileViewWire {
  return {
    id: view.id,
    title: view.title,
    command: view.command,
    ...(view.args === undefined ? {} : { args: [...view.args] }),
    ...(view.env === undefined ? {} : { env: { ...view.env } }),
    detect: {
      command: view.detect.command,
      ...(view.detect.args === undefined ? {} : { args: [...view.detect.args] }),
    },
    install: view.install,
    installed: view.installed,
    ...(view.version === undefined ? {} : { version: view.version }),
    ...(view.error === undefined ? {} : { error: view.error }),
  };
}

/**
 * Binds the profile catalog to the protocol. Saving a custom agent also
 * refreshes the manager registry so the new id is immediately startable.
 */
export function agentProfileMethods(
  profiles: AgentProfiles,
  manager: AgentManager,
): AgentProfileMethodHandlers {
  return {
    'agent.profiles': async () => ({
      profiles: (await profiles.describe()).map(toProfileViewWire),
    }),
    'agent.saveCustom': async (params) => {
      const profile = await profiles.saveCustom({
        name: params.name,
        command: params.command,
        ...(params.args === undefined ? {} : { args: params.args }),
      });
      manager.setProfiles(await profiles.all());
      return { profile: toProfileWire(profile) };
    },
  };
}
