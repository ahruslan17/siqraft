import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  coreQueries,
  OpError,
  type Issue,
  type NodeId,
  type OpCall,
  type Package,
  type QueryCall,
} from '@siqraft/core';
import { z } from 'zod';

import {
  newIssues,
  translateOpError,
  type ApplyReport,
  type CommandBackend,
  type MediaAddInput,
  type MediaGetInput,
} from './backend.js';
import {
  commandCliName,
  defineCommand,
  type CommandResult,
  type MutationStepReport,
} from './command.js';
import { CommandError } from './errors.js';
import { applyOpCalls, createPackageIdGenerator } from './ops-transport.js';
import {
  dedupeRefs,
  describeChanged,
  describeCreated,
  pathIndex,
  type CreatedRefView,
} from './refs.js';
import { requireBackend } from './structure.js';

/** Commands that must never run inside `apply`, regardless of registry state. */
const FORBIDDEN_COMMANDS: ReadonlySet<string> = new Set(['save', 'undo', 'redo', 'revert']);

function normalizeCommand(value: string): string {
  return value.trim().toLowerCase().replace(/[._]+/gu, ' ').replace(/\s+/gu, ' ');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stepError(
  index: number,
  cmd: string,
  code: string,
  message: string,
  hint: string,
  see = 'siqraft help apply',
): CommandError {
  return new CommandError(code, `Step ${String(index)} (${cmd}): ${message}`, { hint, see });
}

/** Text used in place of `$name`; node paths stay stable within the transaction. */
function referenceTarget(created: CreatedRefView): string {
  if ('path' in created) {
    return created.path === '' ? `#${created.id}` : created.path;
  }
  return created.name;
}

const REFERENCE_PATTERN = /^\$([A-Za-z_][A-Za-z0-9_-]*)(\..+)?$/u;

/**
 * Replaces `$name` and `$name.suffix` in every string value of the step args.
 * Only earlier `as` names are visible, so a script cannot depend on the future.
 */
function substituteReferences(
  value: unknown,
  names: ReadonlyMap<string, CreatedRefView>,
  index: number,
  cmd: string,
): unknown {
  if (typeof value === 'string') {
    const match = REFERENCE_PATTERN.exec(value);
    if (match === null) {
      return value;
    }
    const name = match[1] ?? '';
    const suffix = match[2] ?? '';
    const created = names.get(name);
    if (created === undefined) {
      throw stepError(
        index,
        cmd,
        'apply.unknownRef',
        `unknown reference "$${name}".`,
        names.size === 0
          ? 'Name an earlier step with "as" before referring to it.'
          : `Names defined so far: ${[...names.keys()].join(', ')}.`,
      );
    }
    return `${referenceTarget(created)}${suffix}`;
  }
  if (Array.isArray(value)) {
    return value.map((item) => substituteReferences(item, names, index, cmd));
  }
  if (isRecord(value)) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = substituteReferences(item, names, index, cmd);
    }
    return result;
  }
  return value;
}

/**
 * A backend over an in-memory copy of the model. Commands read and mutate the
 * copy, so a failure in any step leaves the wrapped backend untouched until
 * the single `commit` at the end.
 */
class TransactionBackend implements CommandBackend {
  private model: Package;
  private readonly calls: OpCall[] = [];
  /**
   * One continuing sequence for every step. Reseeding it from the model after
   * each step would reuse the ids of nodes removed earlier in the same script,
   * while the live document never reuses an id (INV-K5, SQ-K12).
   */
  private readonly newId: () => NodeId;
  /** Nodes this transaction created; their ids are local to the simulation. */
  private readonly createdIds = new Set<NodeId>();

  constructor(private readonly inner: CommandBackend) {
    this.model = inner.pkg;
    this.newId = createPackageIdGenerator(inner.pkg);
  }

  get pkg(): Package {
    return this.model;
  }

  get dryRun(): boolean {
    return this.inner.dryRun === true;
  }

  get idsAcrossCalls(): boolean {
    return this.inner.idsAcrossCalls;
  }

  async apply(call: OpCall | readonly OpCall[]): Promise<ApplyReport> {
    const calls: readonly OpCall[] = Array.isArray(call)
      ? (call as readonly OpCall[])
      : [call as OpCall];
    this.calls.push(...calls);
    const pkgBefore = this.model;
    const before = await this.issues();

    let applied;
    try {
      applied = applyOpCalls(pkgBefore, calls, { baseDir: process.cwd(), newId: this.newId });
    } catch (error) {
      if (error instanceof OpError) {
        throw translateOpError(pkgBefore, error);
      }
      throw error;
    }

    this.model = applied.pkg;
    for (const result of applied.results) {
      if (result.created !== undefined && 'id' in result.created) {
        this.createdIds.add(result.created.id);
      }
    }
    const after = await this.issues();
    const changed = dedupeRefs(
      applied.results.flatMap((result) => describeChanged(pkgBefore, this.model, result.changed)),
    );
    const created = applied.results.reduce<CreatedRefView | undefined>(
      (last, result) => describeCreated(result.created, pkgBefore, this.model) ?? last,
      undefined,
    );
    const report: ApplyReport = { changed, issues: newIssues(before, after) };
    return created === undefined ? report : { ...report, created };
  }

  query(call: QueryCall): unknown {
    return coreQueries.run(this.model, call);
  }

  validate(pkg?: Package): Promise<Issue[]> | Issue[] {
    return this.inner.validate(pkg ?? this.model);
  }

  history(): never {
    throw new CommandError('apply.forbidden', 'The history log cannot run inside apply.', {
      hint: 'Only mutating commands are allowed in a script.',
      see: 'siqraft help apply',
    });
  }

  undo(): never {
    return this.history();
  }

  redo(): never {
    return this.history();
  }

  revert(): never {
    return this.history();
  }

  save(): never {
    throw new CommandError('apply.forbidden', '`save` cannot run inside apply.', {
      hint: '`apply` writes the file itself once every step succeeds.',
      see: 'siqraft help apply',
    });
  }

  mediaAdd(input: MediaAddInput): Promise<ApplyReport> {
    return this.apply({
      op: 'media.add',
      params: { category: input.category, name: input.name, data: input.bytes },
    });
  }

  mediaGet(input: MediaGetInput): Uint8Array {
    const entry = this.model.media[input.category].find(
      (candidate) => candidate.name === input.name,
    );
    if (entry === undefined) {
      throw new CommandError(
        'media.notFound',
        `Media file not found: ${input.category}/${input.name}.`,
        {
          hint: 'Run `siqraft media list` to see the media files in the package.',
          see: 'siqraft help media get',
        },
      );
    }
    return entry.data().slice();
  }

  commit(): never {
    throw new CommandError('internal', 'A transaction commits through its parent backend.');
  }

  /** The accumulated op script, committed once after every step succeeds. */
  script(): readonly OpCall[] {
    if (this.createdIds.size === 0) {
      return this.calls;
    }
    const index = pathIndex(this.model);
    return this.calls.map((call) => rewriteCreatedRefs(call, this.createdIds, index) as OpCall);
  }

  private async issues(): Promise<Issue[]> {
    return Promise.resolve(this.inner.validate(this.model));
  }
}

/**
 * Replaces id-only references to nodes created in this transaction with their
 * paths. The live document assigns ids from its own continuing sequence, which
 * can start higher than the simulation's after earlier removals; a path is
 * resolved against the document when the batch runs (SQ-K12, INV-K5).
 */
function rewriteCreatedRefs(
  value: unknown,
  createdIds: ReadonlySet<NodeId>,
  paths: ReadonlyMap<NodeId, string>,
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => rewriteCreatedRefs(item, createdIds, paths));
  }
  if (isRecord(value)) {
    const prototype = Object.getPrototypeOf(value) as unknown;
    if (prototype !== Object.prototype && prototype !== null) {
      // Byte arrays and other class instances are parameters, not node refs.
      return value;
    }
    const id = value['id'];
    if (typeof id === 'string' && createdIds.has(id) && Object.keys(value).length === 1) {
      const path = paths.get(id);
      if (path !== undefined) {
        return { path };
      }
    }
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = rewriteCreatedRefs(item, createdIds, paths);
    }
    return result;
  }
  return value;
}

const stepSchema = z.strictObject({
  cmd: z.string().min(1),
  args: z.record(z.string(), z.unknown()).optional(),
  as: z.string().min(1).optional(),
});

/**
 * One steps array. The file script, the inline CLI value and the native MCP
 * argument all end up here, so validation stays in one place.
 */
const stepsSchema = z.array(stepSchema).min(1);

type Step = z.infer<typeof stepSchema>;

/**
 * MCP passes a native array; `siqraft apply --steps '<json>'` passes the same
 * array as JSON text. Everything else rejects the parameter.
 */
const stepsParamSchema = z.union([stepsSchema, z.string().min(1)]);

function readScript(source: string): string {
  try {
    return source === '-' ? readFileSync(0, 'utf8') : readFileSync(resolve(source), 'utf8');
  } catch (error) {
    throw new CommandError('io.ENOENT', `Cannot read apply script: ${source}.`, {
      hint: 'Pass an existing JSON file or `-` to read the script from stdin.',
      see: 'siqraft help apply',
      cause: error,
      exitCode: 3,
    });
  }
}

/** Validates a decoded steps value with the one shared schema. */
function checkedSteps(raw: unknown, source: string): Step[] {
  const parsed = stepsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new CommandError(
      'apply.script',
      `Invalid apply steps in ${source}: ${parsed.error.issues[0]?.message ?? 'invalid value'}`,
      {
        hint: 'Every step is `{cmd, args?, as?}`; `cmd` is a mutating command name.',
        see: 'siqraft help apply',
      },
    );
  }
  return parsed.data;
}

function parseScript(source: string): Step[] {
  let raw: unknown;
  try {
    raw = JSON.parse(readScript(source));
  } catch (error) {
    if (error instanceof CommandError) {
      throw error;
    }
    throw new CommandError('apply.script', 'The apply script is not valid JSON.', {
      hint: 'Expected a JSON array of `{cmd, args, as?}` steps.',
      see: 'siqraft help apply',
      cause: error,
    });
  }
  return checkedSteps(raw, `script ${source}`);
}

function parseStepsJson(text: string): Step[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new CommandError('apply.script', 'The --steps value is not valid JSON.', {
      hint: 'Pass a JSON array of `{cmd, args, as?}` steps, or a script file path.',
      see: 'siqraft help apply',
      cause: error,
    });
  }
  return checkedSteps(raw, '--steps');
}

/** Adds the step number and command to a failure raised by a command handler. */
function withStep(error: CommandError, index: number, cmd: string): CommandError {
  return new CommandError(error.code, `Step ${String(index)} (${cmd}): ${error.message}`, {
    hint: error.hint,
    see: error.see,
    nearby: error.nearby,
    cause: error,
    exitCode: error.exitCode,
  });
}

function aggregateChanged(
  steps: readonly MutationStepReport[],
  finalPkg: Package,
): MutationStepReport['changed'] {
  const finalIndex = pathIndex(finalPkg);
  const seen = new Map<string, MutationStepReport['changed'][number]>();
  for (const step of steps) {
    for (const ref of step.changed) {
      const key = ref.id === '' ? `path:${ref.path}` : `id:${ref.id}`;
      if (!seen.has(key)) {
        const path = finalIndex.get(ref.id) ?? ref.path;
        seen.set(key, { id: ref.id, path });
      }
    }
  }
  return [...seen.values()];
}

/** Media file already present in `fixtures/si/test.siq`; the help example uses it. */
export const APPLY_EXAMPLE_MEDIA = 'flag.png';

/**
 * The runnable help example: one theme, five questions of different types, an
 * image by media name and a `$ref` with a relative suffix, in one script.
 */
export const APPLY_EXAMPLE_SCRIPT = [
  { cmd: 'theme add', args: { round: 'r1', name: 'Президенты мира' }, as: 'pres' },
  {
    cmd: 'question add',
    args: {
      theme: '$pres',
      price: 100,
      type: 'simple',
      text: 'Кто был первым президентом США?',
      answers: ['Джордж Вашингтон'],
    },
    as: 'q1',
  },
  {
    cmd: 'question add',
    args: {
      theme: '$pres',
      price: 200,
      type: 'stake',
      text: 'Сколько президентов США было до 2000 года?',
      answers: ['42'],
    },
    as: 'q2',
  },
  {
    cmd: 'question add',
    args: {
      theme: '$pres',
      price: 300,
      type: 'no-risk',
      text: 'Кто был президентом США во время Карибского кризиса?',
      answers: ['Джон Кеннеди'],
    },
    as: 'q3',
  },
  {
    cmd: 'question add',
    args: {
      theme: '$pres',
      price: 400,
      type: 'for-all',
      text: 'Назовите фамилию президента США, избиравшегося четыре раза.',
      answers: ['Рузвельт'],
    },
    as: 'q4',
  },
  {
    cmd: 'question add',
    args: {
      theme: '$pres',
      price: 500,
      type: 'stake-all',
      text: 'В каком году США купили Аляску?',
      answers: ['1867'],
    },
    as: 'q5',
  },
  {
    cmd: 'question set-content',
    args: {
      ref: '$q1',
      items: [
        { type: 'image', value: APPLY_EXAMPLE_MEDIA },
        { type: 'text', value: 'Портрет первого президента США.' },
      ],
    },
  },
  {
    cmd: 'question set-text',
    args: { ref: '$pres.q5', text: 'В каком году США купили Аляску у России?' },
  },
] as const;

/** The same full example as one CLI `--steps` argument, for help and MCP. */
const APPLY_EXAMPLE_STEPS_CLI = `siqraft apply --steps '${JSON.stringify(
  APPLY_EXAMPLE_SCRIPT,
)}' --file fixtures/examples/example.siq`;

export const applyCommand = defineCommand({
  name: ['apply'],
  summary:
    'Run mutating commands atomically from inline `steps` or a JSON `script`; `as` names a created ' +
    'node and `$name` (or `$name.path`) refers to it in later steps.',
  params: z.strictObject({
    steps: stepsParamSchema.optional(),
    script: z.string().min(1).optional(),
  }),
  examples: [
    {
      cli: APPLY_EXAMPLE_STEPS_CLI,
      description:
        'Add the theme «Президенты мира» with five questions of different types and an ' +
        'image by media name in one atomic `steps` array with `$ref` names.',
    },
    {
      cli: 'siqraft apply fixtures/examples/presidents.json --file fixtures/examples/example.siq',
      description: 'The same script from a JSON file; `-` reads it from stdin instead.',
    },
  ],
  mutates: true,
  cli: {
    positionals: [
      {
        key: 'script',
        description: 'JSON script path, or - for stdin; omit when using --steps',
      },
    ],
    options: [
      {
        key: 'steps',
        flags: '--steps <json>',
        description: 'inline JSON array of {cmd, args, as?} steps for a short script',
      },
    ],
  },
  async run(backendArg, params, context): Promise<CommandResult> {
    const backend = requireBackend(backendArg);
    const hasSteps = params.steps !== undefined;
    const hasScript = params.script !== undefined;
    if (hasSteps === hasScript) {
      throw new CommandError(
        'apply.arguments',
        hasSteps
          ? 'Pass either inline `steps` or a `script` file, not both.'
          : 'apply needs inline `steps` or a `script` file.',
        {
          hint: 'Use `steps` for a native array, or a JSON file path (or `-` for stdin).',
          see: 'siqraft help apply',
        },
      );
    }
    let steps: Step[];
    if (params.steps !== undefined) {
      steps = typeof params.steps === 'string' ? parseStepsJson(params.steps) : params.steps;
    } else if (params.script !== undefined) {
      steps = parseScript(params.script);
    } else {
      // Unreachable: the guard above rejects a call without either parameter.
      throw new CommandError('internal', 'apply has neither steps nor a script.');
    }
    const transaction = new TransactionBackend(backend);
    const names = new Map<string, CreatedRefView>();
    const reports: MutationStepReport[] = [];

    for (const [offset, step] of steps.entries()) {
      const index = offset + 1;
      const normalized = normalizeCommand(step.cmd);

      if (FORBIDDEN_COMMANDS.has(normalized) || normalized === 'apply') {
        throw stepError(
          index,
          step.cmd,
          'apply.forbidden',
          `"${step.cmd}" cannot run inside apply.`,
          'Inside apply only mutating document commands are allowed; save happens once at the end.',
        );
      }

      const definition = context.registry.get(step.cmd);
      if (definition === undefined) {
        throw stepError(
          index,
          step.cmd,
          'apply.unknownCommand',
          `unknown command "${step.cmd}".`,
          'Run `siqraft help` to see command names; both `theme add` and `theme_add` work.',
        );
      }
      if (!definition.mutates) {
        throw stepError(
          index,
          step.cmd,
          'apply.notMutable',
          `"${step.cmd}" does not change the package.`,
          'Only mutating commands belong in a script; run read commands directly.',
        );
      }

      const args = substituteReferences(step.args ?? {}, names, index, step.cmd);
      const label = commandCliName(definition);

      let result: CommandResult;
      try {
        result = await context.registry.run(definition, transaction, args);
      } catch (error) {
        if (error instanceof CommandError) {
          throw withStep(error, index, label);
        }
        throw error;
      }
      if (result.kind !== 'mutation') {
        throw stepError(
          index,
          label,
          'apply.stepResult',
          'the command did not report a mutation.',
          'This is a registry bug: a mutating command must return changed/created/issues.',
        );
      }

      reports.push({
        cmd: label,
        changed: result.changed,
        ...(result.created === undefined ? {} : { created: result.created }),
      });

      if (step.as !== undefined) {
        if (result.created === undefined) {
          throw stepError(
            index,
            label,
            'apply.noCreated',
            `"as": "${step.as}" needs a command that creates a node.`,
            'Remove "as", or use a creating command such as theme add or question add.',
          );
        }
        names.set(step.as, result.created);
      }
    }

    const issues = newIssues(await backend.validate(), await backend.validate(transaction.pkg));
    const created = [...reports].reverse().find((report) => report.created !== undefined)?.created;
    await backend.commit(transaction.pkg, transaction.script());

    const response: CommandResult = {
      kind: 'mutation',
      changed: aggregateChanged(reports, transaction.pkg),
      ...(created === undefined ? {} : { created }),
      issues,
      steps: reports,
      ...(backend.dryRun === true ? { dryRun: true } : {}),
      hint: `${String(reports.length)} steps applied as one transaction.`,
    };
    return response;
  },
});
