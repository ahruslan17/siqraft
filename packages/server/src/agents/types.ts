import type { EventParams } from '@siqraft/protocol';

/** Custom OpenAI-compatible provider from the settings screen (H02). */
export interface AgentCustomProvider {
  readonly baseURL: string;
  readonly models: readonly string[];
  readonly selectedModel?: string;
  /** X25: models that accept images; only they get `input: ["text","image"]`. */
  readonly imageModels?: readonly string[];
}

/** What config generation needs from settings; keys travel only in env (INV-A1). */
export interface AgentLaunchSettings {
  readonly custom?: AgentCustomProvider;
  /** X22: model picked in the chat header and applied on the next `session/new`. */
  readonly selectedModel?: string;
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
  readonly docId: string;
  readonly cwd: string;
  readonly status: AgentSessionStatus;
}
