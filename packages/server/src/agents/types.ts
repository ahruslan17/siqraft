import type { EventParams } from '@siqraft/protocol';

/**
 * One launchable agent. Built-in and custom profiles are data (D-9); A04 adds
 * detection and install hints on top of this shape.
 */
export interface AgentProfile {
  readonly id: string;
  readonly title: string;
  readonly command: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
}

/** Events the manager pushes towards the UI transport. */
export const AGENT_EVENT_NAMES = ['agent.update', 'agent.permission'] as const;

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
