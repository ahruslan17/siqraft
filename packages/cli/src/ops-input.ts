import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { CommandError } from '@siqraft/commands';
import type { OpCall } from '@siqraft/core';

import { CliError } from './errors.js';

function readSource(source: string): string {
  if (source === '-') {
    return readFileSync(0, 'utf8');
  }
  if (source.startsWith('@')) {
    return readFileSync(resolve(process.cwd(), source.slice(1)), 'utf8');
  }
  return source;
}

function asCall(value: unknown, index: number | undefined): OpCall {
  const where = index === undefined ? 'operation' : `operation #${index + 1}`;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new CliError('ops.invalidCall', `${where} must be a JSON object`, 2);
  }

  const record = value as Record<string, unknown>;
  if (typeof record['op'] !== 'string' || record['op'] === '') {
    throw new CliError('ops.invalidCall', `${where} must have a non-empty "op" string`, 2);
  }
  if (record['op'].startsWith('_')) {
    throw new CommandError(
      'op.internal',
      `${where} uses the internal operation "${record['op']}", which \`op\` does not accept.`,
      {
        hint: 'Use a public operation from `siqraft ops`, or a registry command from `siqraft help`.',
        see: 'siqraft help',
      },
    );
  }
  return { op: record['op'], params: record['params'] };
}

/**
 * Reads one `OpCall` or an array of them from an inline JSON string, `@file`
 * or `-` (stdin). An array is applied as one atomic batch by the caller.
 */
export function readOpCalls(source: string): OpCall[] {
  const text = readSource(source);

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new CliError(
      'ops.invalidJson',
      `Cannot parse operations JSON: ${error instanceof Error ? error.message : String(error)}`,
      2,
    );
  }

  if (Array.isArray(raw)) {
    return raw.map((value, index) => asCall(value, index));
  }
  return [asCall(raw, undefined)];
}
