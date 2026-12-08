import { CommandError } from '@siqraft/commands';
import { OpError, QueryError, SiqReadError } from '@siqraft/core';

export type ExitCode = 0 | 1 | 2 | 3;

/** An expected CLI failure with a stable machine-readable code. */
export class CliError extends Error {
  readonly code: string;
  readonly exitCode: ExitCode;

  constructor(code: string, message: string, exitCode: ExitCode) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.exitCode = exitCode;
  }
}

export interface ErrorInfo {
  readonly code: string;
  readonly message: string;
  readonly exitCode: ExitCode;
  readonly hint?: string;
  readonly see?: string;
}

function isErrnoException(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && typeof (error as { code?: unknown }).code === 'string';
}

/** Maps an exception to the exit codes from INV-C1 without leaking stack traces. */
export function errorInfo(error: unknown): ErrorInfo {
  if (error instanceof CliError) {
    return { code: error.code, message: error.message, exitCode: error.exitCode };
  }

  if (error instanceof CommandError) {
    return {
      code: error.code,
      message: error.message,
      exitCode: error.exitCode,
      hint: error.hint,
      see: error.see,
    };
  }

  if (error instanceof SiqReadError) {
    return { code: error.code, message: error.message, exitCode: 3 };
  }

  if (error instanceof OpError) {
    return { code: error.code, message: error.message, exitCode: 2 };
  }

  if (error instanceof QueryError) {
    const exitCode: ExitCode =
      error.code === 'node.notFound' || error.code === 'query.invalidParams' ? 2 : 3;
    return { code: error.code, message: error.message, exitCode };
  }

  if (isErrnoException(error)) {
    return {
      code: `io.${error.code}`,
      message: error.message,
      exitCode: 3,
    };
  }

  if (error instanceof Error) {
    return { code: 'internal', message: error.message, exitCode: 3 };
  }

  return { code: 'internal', message: String(error), exitCode: 3 };
}
