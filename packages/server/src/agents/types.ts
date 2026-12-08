import type { EventParams } from '@siqraft/protocol';

/**
 * Launch data for the single built-in agent. The command is the pinned
 * OpenCode binary; there is no profile registry and no custom agents (H03).
 */
export interface AgentProfile {
  readonly id: string;
  readonly title: string;
  readonly command: string;
  readonly args?: readonly string[];
}

/** Custom OpenAI-compatible provider from the settings screen (H02). */
export interface AgentCustomProvider {
  readonly baseURL: string;
  readonly models: readonly string[];
  readonly selectedModel?: string;
}

/** What config generation needs from settings; keys travel only in env (INV-A1). */
export interface AgentLaunchSettings {
  readonly custom?: AgentCustomProvider;
  readonly websearch: { readonly enabled: boolean };
  readonly opencodeApiKey?: string;
  readonly providerApiKey?: string;
}

export type AgentSettingsReader = () => Promise<AgentLaunchSettings>;

/** Events the manager pushes towards the UI transport. */
export const AGENT_EVENT_NAMES = ['agent.update', 'agent.permission', 'agent.models'] as const;

export type AgentEventName = (typeof AGENT_EVENT_NAMES)[number];

export type AgentEventEmitter = <E extends AgentEventName>(
  event: E,
  params: EventParams<E>,
) => void;

export type AgentSessionStatus = 'running' | 'exited';

/** Public snapshot of one agent session; no process handles or tokens. */
export interface AgentSessionInfo {
  readonly sessionId: string;
  readonly profileId: string;
  readonly docId: string;
  readonly cwd: string;
  readonly status: AgentSessionStatus;
}
