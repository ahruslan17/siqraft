import { z } from 'zod';

import type { CommandResult, CommandRunContext, CommandDefinition } from './command.js';
import { commandCliName, commandMcpName } from './command.js';
import type { CommandBackend } from './backend.js';
import { applyCommand } from './apply.js';
import { CommandError } from './errors.js';
import { messages, type Lang } from './messages.js';
import { historyCommandDefinitions } from './history.js';
import { mediaCommandDefinitions } from './media.js';
import { packageCommandDefinitions } from './package.js';
import { questionCommandDefinitions } from './question.js';
import { readCommandDefinitions } from './read.js';
import { structureCommandDefinitions } from './structure.js';

/**
 * Widens one concrete definition to the type-erased registry shape. The cast
 * in `run` is safe: `params` is parsed by the definition's own schema before
 * the handler sees it.
 */
export function toAnyCommand<P>(definition: CommandDefinition<P>): CommandDefinition<unknown> {
  return {
    name: definition.name,
    summary: definition.summary,
    params: definition.params,
    examples: definition.examples,
    mutates: definition.mutates,
    requiresTarget: definition.requiresTarget,
    defaultVerb: definition.defaultVerb,
    liveOnly: definition.liveOnly,
    fileOnly: definition.fileOnly,
    cli: definition.cli,
    run: (backend, params, context) => definition.run(backend, params as P, context),
  };
}

export interface CommandRegistry {
  /** Every command in registration order. */
  list(): readonly CommandDefinition<unknown>[];
  /** Exact lookup by CLI (`media list`), dotted (`media.list`) or MCP name. */
  get(id: string): CommandDefinition<unknown> | undefined;
  /** Exact lookup, then a unique prefix match for the noun (`media` → `media list`). */
  find(query: string): CommandDefinition<unknown> | undefined;
  /** Validates raw parameters with the command schema and runs the handler. */
  run(
    definition: CommandDefinition<unknown>,
    backend: CommandBackend | undefined,
    params: unknown,
    options?: CommandRunOptions,
  ): Promise<CommandResult>;
}

export interface CommandRunOptions {
  /** Language of human error text; defaults to English. */
  readonly lang?: Lang | undefined;
}

interface ParamIssue {
  readonly code: string;
  readonly path: readonly (string | number)[];
  readonly message?: string;
  readonly keys?: readonly string[];
  readonly minimum?: number | bigint;
  readonly maximum?: number | bigint;
  readonly values?: readonly unknown[];
  readonly expected?: string;
}

function longFlag(flags: string): string {
  const long = flags
    .split(',')
    .map((part) => part.trim())
    .find((part) => part.startsWith('--'));
  const token = long ?? flags.trim();
  return token.split(/[\s<[]/u)[0] ?? token;
}

/** Human label of a schema field: the flag as typed, or a positional name. */
function paramLabel(definition: CommandDefinition<unknown>, key: string): string {
  const option = definition.cli?.options?.find((candidate) => candidate.key === key);
  if (option !== undefined) {
    return longFlag(option.flags);
  }
  const positional = definition.cli?.positionals?.find((candidate) => candidate.key === key);
  return positional === undefined ? key : positional.key;
}

function unwrap(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodNullable ||
    schema instanceof z.ZodDefault
  ) {
    return unwrap(schema.unwrap() as z.ZodTypeAny);
  }
  return schema;
}

function fieldSchema(
  definition: CommandDefinition<unknown>,
  key: string,
): z.ZodTypeAny | undefined {
  if (!(definition.params instanceof z.ZodObject)) {
    return undefined;
  }
  return (definition.params.shape as Record<string, z.ZodTypeAny>)[key];
}

function schemaValues(schema: z.ZodTypeAny): string[] | undefined {
  const inner = unwrap(schema);
  if (inner instanceof z.ZodEnum) {
    return inner.options.map(String);
  }
  if (inner instanceof z.ZodLiteral) {
    return [String(inner.value)];
  }
  if (inner instanceof z.ZodUnion) {
    const values = inner.options.flatMap((option) => schemaValues(option as z.ZodTypeAny) ?? []);
    return values.length === 0 ? undefined : values;
  }
  return undefined;
}

function schemaKind(schema: z.ZodTypeAny): 'number' | 'text' | 'boolean' | 'list' | 'value' {
  const inner = unwrap(schema);
  if (inner instanceof z.ZodNumber) {
    return 'number';
  }
  if (inner instanceof z.ZodString) {
    return 'text';
  }
  if (inner instanceof z.ZodBoolean) {
    return 'boolean';
  }
  if (inner instanceof z.ZodArray) {
    return 'list';
  }
  return 'value';
}

interface NumberCheck {
  readonly _zod?: {
    readonly def?: {
      readonly check?: string;
      readonly value?: number;
    };
  };
}

interface NumberChecks {
  readonly _zod?: {
    readonly def?: {
      readonly checks?: readonly NumberCheck[];
    };
  };
}

function numberBounds(schema: z.ZodTypeAny): { min?: number; max?: number } {
  const inner = unwrap(schema);
  if (!(inner instanceof z.ZodNumber)) {
    return {};
  }
  // Unconstrained Zod numbers report safe-int limits; only explicit checks count.
  const checks = (inner as unknown as NumberChecks)._zod?.def?.checks ?? [];
  let min: number | undefined;
  let max: number | undefined;
  for (const check of checks) {
    const def = check._zod?.def;
    if (def?.check === 'greater_than' || def?.check === 'min_number') {
      min = def.value;
    }
    if (def?.check === 'less_than' || def?.check === 'max_number') {
      max = def.value;
    }
  }
  return {
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
  };
}

/**
 * Turns the first schema failure into one sentence a person can act on:
 * ``--depth` must be a number between 1 and 3`` instead of a raw Zod message.
 */
function humanParamError(
  definition: CommandDefinition<unknown>,
  rawIssue: unknown,
  lang: Lang,
): string {
  const m = messages(lang);
  const issue = rawIssue as ParamIssue;

  if (issue.code === 'unrecognized_keys') {
    return m.args.extra((issue.keys ?? []).join(', '));
  }

  const key = issue.path.map(String).join('.');
  const label = key === '' ? commandCliName(definition) : paramLabel(definition, key);
  const schema = key === '' ? undefined : fieldSchema(definition, key);

  if (issue.code === 'too_small' || issue.code === 'too_big') {
    if (schema !== undefined && schemaKind(schema) === 'number') {
      const bounds = numberBounds(schema);
      if (bounds.min !== undefined && bounds.max !== undefined) {
        return m.args.range(label, bounds.min, bounds.max);
      }
      if (issue.code === 'too_small' && issue.minimum !== undefined) {
        return m.args.atLeast(label, Number(issue.minimum));
      }
      if (issue.code === 'too_big' && issue.maximum !== undefined) {
        return m.args.atMost(label, Number(issue.maximum));
      }
    }
    if (issue.code === 'too_small' || issue.code === 'too_big') {
      const values = issue.minimum ?? issue.maximum;
      return values === undefined
        ? m.args.invalid(label)
        : issue.code === 'too_small'
          ? m.args.atLeast(label, Number(values))
          : m.args.atMost(label, Number(values));
    }
  }

  if (issue.code === 'invalid_value') {
    const values = (issue.values ?? []).map(String);
    if (values.length > 0) {
      return m.args.oneOf(label, values.join(', '));
    }
  }

  if (schema !== undefined) {
    const values = schemaValues(schema);
    if (values !== undefined) {
      return m.args.oneOf(label, values.join(', '));
    }
    switch (schemaKind(schema)) {
      case 'number':
        return m.args.number(label);
      case 'boolean':
        return m.args.boolean(label);
      case 'text':
      case 'list':
        return m.args.text(label);
      case 'value':
        break;
    }
  }

  return m.args.invalid(label);
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/[._]+/gu, ' ').replace(/\s+/gu, ' ');
}

export function createCommandRegistry(
  definitions: readonly CommandDefinition<unknown>[],
): CommandRegistry {
  const byName = new Map<string, CommandDefinition<unknown>>();
  for (const definition of definitions) {
    const ownKeys = new Set<string>();
    for (const name of [commandCliName(definition), commandMcpName(definition)]) {
      const key = normalizeName(name);
      if (byName.has(key) && !ownKeys.has(key)) {
        throw new Error(`Duplicate command name: ${commandCliName(definition)}`);
      }
      ownKeys.add(key);
      byName.set(key, definition);
    }
  }

  const registry: CommandRegistry = {
    list: () => definitions,

    get(id) {
      return byName.get(normalizeName(id));
    },

    find(query) {
      const normalized = normalizeName(query);
      const exact = byName.get(normalized);
      if (exact !== undefined) {
        return exact;
      }
      const matches = definitions.filter((definition) =>
        normalizeName(commandCliName(definition)).startsWith(`${normalized} `),
      );
      if (matches.length === 1) {
        return matches[0];
      }
      // A bare noun still resolves to its declared default verb (`media` ->
      // `media list`), even when the noun has several verbs.
      return matches.find(
        (definition) =>
          definition.defaultVerb !== undefined && definition.name[1] === definition.defaultVerb,
      );
    },

    async run(definition, backend, rawParams, options = {}) {
      const parsed = definition.params.safeParse(rawParams);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const path = issue === undefined ? '' : issue.path.map(String).join('.');
        const code = path === '' ? 'args.invalid' : `args.${path}`;
        throw new CommandError(code, humanParamError(definition, issue, options.lang ?? 'en'), {
          hint: `Run \`siqraft help ${commandCliName(definition)}\` to see the parameters.`,
          see: `siqraft help ${commandCliName(definition)}`,
        });
      }

      const context: CommandRunContext = { registry };
      return definition.run(backend, parsed.data, context);
    },
  };

  return registry;
}

/** The shared registry made from every command definition in this package. */
export const commandRegistry: CommandRegistry = createCommandRegistry(
  // Each definition has its own params type; the registry works type-erased.
  [
    ...readCommandDefinitions,
    ...structureCommandDefinitions,
    ...questionCommandDefinitions,
    ...packageCommandDefinitions,
    ...mediaCommandDefinitions,
    ...historyCommandDefinitions,
    applyCommand,
  ].map((definition) => toAnyCommand(definition as unknown as CommandDefinition<unknown>)),
);
