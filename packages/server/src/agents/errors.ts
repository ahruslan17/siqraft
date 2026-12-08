/** Stable reasons the server can send to the chat panel for `agent.*` calls. */
export type AgentErrorCode =
  | 'agent.notFound'
  | 'agent.startFailed'
  | 'agent.exited'
  | 'agent.binaryMissing'
  | 'agent.binaryTampered';

/**
 * An agent failure with a protocol-level code. Messages name the profile or
 * command and never include profile environment values (INV-A1).
 */
export class AgentError extends Error {
  readonly code: AgentErrorCode;

  constructor(code: AgentErrorCode, message: string) {
    super(message);
    this.name = 'AgentError';
    this.code = code;
  }
}
