import type { Issue } from '@siqraft/core';
import type { z } from 'zod';

import type { CommandBackend, MaybePromise } from './backend.js';
import type { CreatedRefView, NodeRefView } from './refs.js';
import type { CommandRegistry } from './registry.js';

/**
 * `["round", "add"]` becomes CLI `round add` and MCP `round_add`.
 * A one-element name is a top-level CLI command.
 */
export type CommandName = readonly [string] | readonly [string, string];

export interface CommandExample {
  /** A runnable CLI invocation, for example `siqraft show r1.t1.q1 --file example.siq`. */
  readonly cli: string;
  /** What the invocation should mean or show. */
  readonly description: string;
  /**
   * Stable error code the invocation is expected to fail with. Used by help to
   * mark a deliberate error example and by the INV-K4 runner instead of success.
   */
  readonly expectError?: string | undefined;
}

/** CLI positional parameters, in order. Keys name schema fields. */
export interface CommandPositional {
  readonly key: string;
  readonly description: string;
  /** Commander `<name>` instead of `[name]`. */
  readonly required?: boolean | undefined;
  /** Commander `<name...>`; value is joined or kept as an array by schema type. */
  readonly variadic?: boolean | undefined;
}

/** One collected ordered flag, in argv order. */
export interface OrderedFlagValue {
  /** The long flag as typed, for example `--text`. */
  readonly flag: string;
  readonly value: string;
}

/** CLI flags that map to schema fields. */
export interface CommandOption {
  readonly key: string;
  /** Commander flag string, for example `--depth <level>`. */
  readonly flags: string;
  readonly description: string;
  /** Let the same flag repeat; the value becomes an array. */
  readonly repeatable?: boolean | undefined;
  /**
   * Collect every option that shares this `key` into one array of
   * `{flag, value}` in argv order. The command receives the array under `key`.
   */
  readonly ordered?: boolean | undefined;
}

/**
 * How the shared definitions are exposed on the command line. Help generation
 * and the MCP layer derive from the same definition, so this stays purely
 * presentational.
 */
export interface CommandCli {
  readonly positionals?: readonly CommandPositional[] | undefined;
  readonly options?: readonly CommandOption[] | undefined;
}

/** One step of `apply`, reported in response order. */
export interface MutationStepReport {
  readonly cmd: string;
  readonly changed: readonly NodeRefView[];
  readonly created?: CreatedRefView | undefined;
}

/** Result shapes from docs/cli.md: reads, issues, static text and mutations. */
export type CommandResult =
  | { readonly kind: 'read'; readonly data: unknown }
  | { readonly kind: 'issues'; readonly issues: readonly Issue[]; readonly data: unknown }
  | {
      readonly kind: 'text';
      readonly text: string;
      readonly data?: unknown;
      /** Raw bytes for commands such as `media get --out -`; the CLI writes them as-is. */
      readonly bytes?: Uint8Array | undefined;
    }
  | {
      readonly kind: 'mutation';
      readonly changed: readonly NodeRefView[];
      readonly created?: CreatedRefView | undefined;
      readonly issues: readonly Issue[];
      /** Per-step reports for `apply`; single commands omit this. */
      readonly steps?: readonly MutationStepReport[] | undefined;
      /** True when nothing was sent to the live document (`--dry-run`). */
      readonly dryRun?: boolean | undefined;
      /** Optional next step for the agent; not part of the machine contract. */
      readonly hint?: string | undefined;
    };

export interface CommandRunContext {
  readonly registry: CommandRegistry;
}

/**
 * One command described once and exposed by CLI, MCP and help (INV-K1).
 * Mutations are thin wrappers that build one op or a batch from `core/ops`.
 */
export interface CommandDefinition<P = unknown> {
  readonly name: CommandName;
  /** One or two English sentences; used verbatim in help and MCP. */
  readonly summary: string;
  readonly params: z.ZodType<P>;
  readonly examples: readonly CommandExample[];
  /** True when the command changes the model and may write the file. */
  readonly mutates: boolean;
  /** False for `help`/`guide`: no target selection is needed. */
  readonly requiresTarget?: boolean | undefined;
  /**
   * Verb used when the noun is typed without one, for example `media` ->
   * `media list`. The CLI reads this from the registry, not from command code.
   */
  readonly defaultVerb?: string | undefined;
  readonly liveOnly?: boolean | undefined;
  readonly fileOnly?: boolean | undefined;
  readonly cli?: CommandCli | undefined;
  readonly run: (
    backend: CommandBackend | undefined,
    params: P,
    context: CommandRunContext,
  ) => MaybePromise<CommandResult>;
}

export function defineCommand<P>(definition: CommandDefinition<P>): CommandDefinition<P> {
  return definition;
}

/** CLI spelling, for example `round add`. */
export function commandCliName(definition: CommandDefinition<unknown>): string {
  return definition.name.join(' ');
}

/** MCP tool spelling in snake_case, for example `round_add` or `question_set_type`. */
export function commandMcpName(definition: CommandDefinition<unknown>): string {
  return definition.name.join('_').replaceAll('-', '_');
}
