/** Exit codes from INV-C1; commands may lower them but never widen the set. */
export type CommandExitCode = 0 | 1 | 2 | 3;

export interface CommandErrorOptions {
  readonly hint?: string;
  readonly see?: string;
  /** Existing paths that look like the requested one, closest first. */
  readonly nearby?: readonly string[];
  readonly exitCode?: 2 | 3;
  readonly cause?: unknown;
}

const DEFAULT_HINT = 'Run `siqraft help` to see the available commands.';
const DEFAULT_SEE = 'siqraft help';

/**
 * A command failure with everything the CLI and MCP layers need (INV-K3):
 * a stable code, a human message, what to do next, and where to read more.
 */
export class CommandError extends Error {
  readonly code: string;
  readonly hint: string;
  readonly see: string;
  readonly nearby: readonly string[];
  readonly exitCode: 2 | 3;

  constructor(code: string, message: string, options: CommandErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'CommandError';
    this.code = code;
    this.hint = options.hint ?? DEFAULT_HINT;
    this.see = options.see ?? DEFAULT_SEE;
    this.nearby = options.nearby ?? [];
    this.exitCode = options.exitCode ?? 2;
  }
}

export interface CommandErrorBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly hint: string;
    readonly see: string;
  };
}

export function commandErrorBody(error: CommandError): CommandErrorBody {
  return {
    error: {
      code: error.code,
      message: error.message,
      hint: error.hint,
      see: error.see,
    },
  };
}

/** Stub used by backend operations that later tickets (K04/K06) implement. */
export function notImplemented(what: string, ticket: string): CommandError {
  return new CommandError('command.notImplemented', `${what} is not available yet.`, {
    hint: `This command arrives in ${ticket}; use \`--file\` and the file commands for now.`,
    see: 'siqraft help',
  });
}
