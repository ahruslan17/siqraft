import type { CommandResult, CommandRunContext, CommandDefinition } from './command.js';
import { commandCliName } from './command.js';
import type { CommandBackend } from './backend.js';
import { applyCommand } from './apply.js';
import { CommandError } from './errors.js';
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
  ): Promise<CommandResult>;
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/[._]+/gu, ' ').replace(/\s+/gu, ' ');
}

export function createCommandRegistry(
  definitions: readonly CommandDefinition<unknown>[],
): CommandRegistry {
  const byName = new Map<string, CommandDefinition<unknown>>();
  for (const definition of definitions) {
    const key = normalizeName(commandCliName(definition));
    if (byName.has(key)) {
      throw new Error(`Duplicate command name: ${commandCliName(definition)}`);
    }
    byName.set(key, definition);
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

    async run(definition, backend, rawParams) {
      const parsed = definition.params.safeParse(rawParams);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const path = issue === undefined ? '' : issue.path.map(String).join('.');
        const code = path === '' ? 'args.invalid' : `args.${path}`;
        const target = path === '' ? 'parameters' : `\`${path}\``;
        throw new CommandError(code, `Invalid ${target}: ${issue?.message ?? 'invalid value'}`, {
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
