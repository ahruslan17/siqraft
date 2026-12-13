/**
 * Scriptable ACP agent for tests (ticket A01). Runs over stdio, never touches
 * the network and never calls an LLM.
 *
 * A scenario is a JSON array of step strings, or `{ "steps": [...] }`:
 *
 * - `say <text>` — one `agent_message_chunk`;
 * - `echo` — one `agent_message_chunk` with the received prompt blocks as JSON;
 * - `plan <json>` — `plan` update with an array of plan entries;
 * - `tool <mcpTool> <jsonArgs>` — calls the tool on one of the session MCP
 *   servers and reports `tool_call` / `tool_call_update`. String arguments may
 *   use `${attachment}` — the first file path from the server's attachment
 *   hint in the prompt (X26), and `${created.name}` — the `created.name` of the
 *   previous tool result (for example the stored name returned by `media_add`).
 *   Both make a scenario follow the real prompt instead of a hard-coded path;
 * - `toolcall <json>` — reports `tool_call` / `tool_call_update` without an MCP
 *   call; the JSON is `{ "name", "input"?, "output"? }`. Screenshot scenarios
 *   use it for client-side tools such as `websearch`;
 * - `permission <title>` — `session/request_permission`; the step passes only
 *   when the client selects an `allow_*` option, otherwise the turn ends with
 *   `end_turn` (a `cancelled` outcome aborts the turn as cancelled). A JSON
 *   object instead of a title adds details for the dialog:
 *   `{ "title", "rawInput"?, "content"? }`;
 * - `sleep <ms>` — waits, cancellable via `session/cancel`;
 * - `crash` — exits with code 1;
 * - `end <stopReason>` — ends the turn with that stop reason.
 *
 * The scenario comes from the file in `FAKE_AGENT_SCRIPT` (re-read every turn)
 * or from a prompt line starting with `#script:<json>` (context blocks may go
 * first). Without a scenario a turn just ends with `end_turn`.
 *
 * The ACP display name comes from `FAKE_AGENT_NAME`; without it the agent keeps
 * its internal name. Screenshot generators use a neutral demo name.
 *
 * X37: `initialize` advertises `loadSession` unless `FAKE_AGENT_LOAD_SESSION` is
 * `false`; `session/load` replays two `session/update` chunks and reports the
 * received `cwd`/`mcpServers` on stderr (the manager writes it to `agent.log`).
 */
import { readFileSync } from 'node:fs';
import { Readable, Writable } from 'node:stream';

import * as acp from '@agentclientprotocol/sdk';
import { Client as McpClient } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const SCRIPT_PREFIX = '#script:';
const AGENT_NAME = process.env.FAKE_AGENT_NAME ?? 'fake-acp-agent';
const STOP_REASONS: ReadonlySet<string> = new Set([
  'end_turn',
  'max_tokens',
  'max_turn_requests',
  'refusal',
  'cancelled',
]);

type Step =
  | { kind: 'say'; text: string }
  | { kind: 'echo' }
  | { kind: 'plan'; entries: acp.PlanEntry[] }
  | { kind: 'tool'; tool: string; args: Record<string, unknown> }
  | { kind: 'toolcall'; tool: string; input: unknown; output: unknown }
  | {
      kind: 'permission';
      title: string;
      rawInput?: unknown;
      content?: acp.ToolCallContent[];
    }
  | { kind: 'sleep'; ms: number }
  | { kind: 'crash' }
  | { kind: 'end'; stopReason: acp.StopReason };

interface SessionState {
  readonly id: string;
  readonly cwd: string;
  readonly mcpServers: acp.McpServer[];
  readonly mcpClients: Map<string, McpClient>;
  scenario: Step[] | null;
  cancel: AbortController | null;
  /** X22 tests: the selected model when `FAKE_AGENT_MODELS` is set. */
  model: string | undefined;
}

class CancelledError extends Error {
  constructor() {
    super('Cancelled');
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scenarioLines(json: string): string[] {
  const parsed: unknown = JSON.parse(json);
  const lines = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.steps)
      ? parsed.steps
      : null;
  if (lines === null || !lines.every((line): line is string => typeof line === 'string')) {
    throw new Error('Scenario must be a JSON array of step strings or { "steps": [...] }');
  }
  return lines;
}

function splitStep(line: string): { command: string; rest: string } {
  const space = line.indexOf(' ');
  return space === -1
    ? { command: line, rest: '' }
    : { command: line.slice(0, space), rest: line.slice(space + 1) };
}

function parseStep(line: string): Step {
  const { command, rest } = splitStep(line);
  switch (command) {
    case 'say':
      return { kind: 'say', text: rest };
    case 'echo':
      return { kind: 'echo' };
    case 'plan': {
      const entries: unknown = JSON.parse(rest);
      if (!Array.isArray(entries)) {
        throw new Error(`plan expects a JSON array: ${line}`);
      }
      return { kind: 'plan', entries: entries as acp.PlanEntry[] };
    }
    case 'tool': {
      const { command: tool, rest: argsJson } = splitStep(rest);
      if (tool === '') {
        throw new Error(`tool expects a tool name: ${line}`);
      }
      const args: unknown = argsJson === '' ? {} : JSON.parse(argsJson);
      if (!isRecord(args)) {
        throw new Error(`tool arguments must be a JSON object: ${line}`);
      }
      return { kind: 'tool', tool, args };
    }
    case 'toolcall': {
      const parsed: unknown = JSON.parse(rest);
      if (!isRecord(parsed) || typeof parsed['name'] !== 'string' || parsed['name'] === '') {
        throw new Error(`toolcall expects {"name":"...", ...}: ${line}`);
      }
      return {
        kind: 'toolcall',
        tool: parsed['name'],
        input: parsed['input'] ?? {},
        output: parsed['output'] ?? {},
      };
    }
    case 'permission': {
      const trimmed = rest.trim();
      if (!trimmed.startsWith('{')) {
        return { kind: 'permission', title: rest };
      }
      const parsed: unknown = JSON.parse(trimmed);
      if (!isRecord(parsed)) {
        throw new Error(`permission expects a title or a JSON object: ${line}`);
      }
      const title = typeof parsed['title'] === 'string' ? parsed['title'] : '';
      const content = parsed['content'];
      if (content !== undefined && !Array.isArray(content)) {
        throw new Error(`permission content must be an array: ${line}`);
      }
      return {
        kind: 'permission',
        title,
        ...(parsed['rawInput'] === undefined ? {} : { rawInput: parsed['rawInput'] }),
        ...(content === undefined ? {} : { content: content as acp.ToolCallContent[] }),
      };
    }
    case 'sleep': {
      const ms = Number(rest);
      if (!Number.isFinite(ms) || ms < 0) {
        throw new Error(`sleep expects milliseconds: ${line}`);
      }
      return { kind: 'sleep', ms };
    }
    case 'crash':
      return { kind: 'crash' };
    case 'end':
      if (!STOP_REASONS.has(rest)) {
        throw new Error(`end expects a stop reason: ${line}`);
      }
      return { kind: 'end', stopReason: rest as acp.StopReason };
    default:
      throw new Error(`Unknown scenario step: ${command}`);
  }
}

function parseScenario(json: string): Step[] {
  return scenarioLines(json).map(parseStep);
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new CancelledError());
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new CancelledError());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function abortPromise(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) {
      reject(new CancelledError());
      return;
    }
    signal.addEventListener('abort', () => reject(new CancelledError()), { once: true });
  });
}

function isStdioServer(server: acp.McpServer): server is acp.McpServerStdio {
  return !('type' in server);
}

function textOf(prompt: acp.ContentBlock[]): string {
  return prompt
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
}

/** Placeholders filled in by `tool` steps; see the file header. */
const ATTACHMENT_VAR = '${attachment}';
const CREATED_NAME_VAR = '${created.name}';

interface StepContext {
  /** First path of the server's attachment hint (`- <path> — image/…`). */
  readonly attachmentPath: string | undefined;
  /** `created.name` of the last tool result, if it had one. */
  createdName: string | undefined;
}

function attachmentPath(prompt: acp.ContentBlock[]): string | undefined {
  return /^- (.+?) — image\//mu.exec(textOf(prompt))?.[1];
}

function createdName(output: unknown): string | undefined {
  if (!isRecord(output)) {
    return undefined;
  }
  const structured = isRecord(output['structuredContent']) ? output['structuredContent'] : output;
  const created = structured['created'];
  return isRecord(created) && typeof created['name'] === 'string' ? created['name'] : undefined;
}

function required(value: string | undefined, name: string): string {
  if (value === undefined || value === '') {
    throw new Error(`${name} is not available in this step`);
  }
  return value;
}

/** Replaces the placeholders in every string of a tool argument tree. */
function fillArgs(value: unknown, context: StepContext): unknown {
  if (typeof value === 'string') {
    let filled = value;
    if (filled.includes(ATTACHMENT_VAR)) {
      filled = filled.replaceAll(ATTACHMENT_VAR, required(context.attachmentPath, ATTACHMENT_VAR));
    }
    if (filled.includes(CREATED_NAME_VAR)) {
      filled = filled.replaceAll(CREATED_NAME_VAR, required(context.createdName, CREATED_NAME_VAR));
    }
    return filled;
  }
  if (Array.isArray(value)) {
    return value.map((item) => fillArgs(item, context));
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, fillArgs(item, context)]),
    );
  }
  return value;
}

async function connectStdioServer(server: acp.McpServerStdio): Promise<McpClient> {
  const env: Record<string, string> = {};
  for (const variable of server.env ?? []) {
    env[variable.name] = variable.value;
  }
  const client = new McpClient({ name: 'fake-acp-agent', version: '0.0.0' });
  await client.connect(
    new StdioClientTransport({ command: server.command, args: server.args ?? [], env }),
  );
  return client;
}

async function callMcpTool(
  session: SessionState,
  tool: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  for (const server of session.mcpServers) {
    if (!isStdioServer(server)) {
      continue;
    }
    let client = session.mcpClients.get(server.name);
    if (client === undefined) {
      client = await connectStdioServer(server);
      session.mcpClients.set(server.name, client);
    }
    const { tools } = await client.listTools();
    if (!tools.some((candidate) => candidate.name === tool)) {
      continue;
    }
    return await client.callTool({ name: tool, arguments: args });
  }
  throw new Error(`MCP tool not found: ${tool}`);
}

async function closeSession(session: SessionState): Promise<void> {
  for (const client of session.mcpClients.values()) {
    await client.close();
  }
  session.mcpClients.clear();
}

async function notifyUpdate(
  client: acp.AgentContext,
  sessionId: string,
  update: acp.SessionUpdate,
): Promise<void> {
  await client.notify(acp.methods.client.session.update, { sessionId, update });
}

async function runSteps(
  stepList: Step[],
  session: SessionState,
  client: acp.AgentContext,
  signal: AbortSignal,
  toolCallIds: { next: number },
  prompt: acp.ContentBlock[],
): Promise<acp.StopReason | null> {
  const context: StepContext = {
    attachmentPath: attachmentPath(prompt),
    createdName: undefined,
  };
  for (const step of stepList) {
    switch (step.kind) {
      case 'say':
        await notifyUpdate(client, session.id, {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: step.text },
        });
        break;
      case 'echo':
        await notifyUpdate(client, session.id, {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: JSON.stringify(prompt) },
        });
        break;
      case 'plan':
        await notifyUpdate(client, session.id, {
          sessionUpdate: 'plan',
          entries: step.entries,
        });
        break;
      case 'tool': {
        const toolCallId = `call-${++toolCallIds.next}`;
        const args = fillArgs(step.args, context) as Record<string, unknown>;
        await notifyUpdate(client, session.id, {
          sessionUpdate: 'tool_call',
          toolCallId,
          title: step.tool,
          name: step.tool,
          kind: 'other',
          status: 'in_progress',
          rawInput: args,
        });
        try {
          const rawOutput = await callMcpTool(session, step.tool, args);
          context.createdName = createdName(rawOutput) ?? context.createdName;
          await notifyUpdate(client, session.id, {
            sessionUpdate: 'tool_call_update',
            toolCallId,
            status: 'completed',
            rawOutput,
          });
        } catch (error) {
          await notifyUpdate(client, session.id, {
            sessionUpdate: 'tool_call_update',
            toolCallId,
            status: 'failed',
            rawOutput: { error: String(error) },
          });
        }
        break;
      }
      case 'toolcall': {
        const toolCallId = `call-${++toolCallIds.next}`;
        await notifyUpdate(client, session.id, {
          sessionUpdate: 'tool_call',
          toolCallId,
          title: step.tool,
          name: step.tool,
          kind: 'other',
          status: 'in_progress',
          rawInput: step.input,
        });
        await notifyUpdate(client, session.id, {
          sessionUpdate: 'tool_call_update',
          toolCallId,
          status: 'completed',
          rawOutput: step.output,
        });
        break;
      }
      case 'permission': {
        const response = await Promise.race([
          client.request(acp.methods.client.session.requestPermission, {
            sessionId: session.id,
            toolCall: {
              toolCallId: `permission-${++toolCallIds.next}`,
              title: step.title,
              ...(step.rawInput === undefined ? {} : { rawInput: step.rawInput }),
              ...(step.content === undefined ? {} : { content: step.content }),
            },
            options: [
              { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
              { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
              { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
            ],
          }),
          abortPromise(signal),
        ]);
        if (response.outcome.outcome === 'cancelled') {
          throw new CancelledError();
        }
        if (response.outcome.optionId !== 'allow' && response.outcome.optionId !== 'allow-always') {
          return 'end_turn';
        }
        break;
      }
      case 'sleep':
        await abortableSleep(step.ms, signal);
        break;
      case 'crash':
        process.exit(1);
        break;
      case 'end':
        return step.stopReason;
    }
  }
  return null;
}

function scenarioForTurn(session: SessionState, promptText: string): Step[] {
  if (session.scenario !== null) {
    return session.scenario;
  }
  const scriptFromEnv = process.env.FAKE_AGENT_SCRIPT;
  if (scriptFromEnv !== undefined && scriptFromEnv !== '') {
    return parseScenario(readFileSync(scriptFromEnv, 'utf8'));
  }
  const scriptLine = promptText.split('\n').find((line) => line.startsWith(SCRIPT_PREFIX));
  if (scriptLine !== undefined) {
    const scenario = parseScenario(scriptLine.slice(SCRIPT_PREFIX.length));
    session.scenario = scenario;
    return scenario;
  }
  return [];
}

const sessions = new Map<string, SessionState>();
let nextSessionId = 0;

/** X22: a comma-separated model list in `FAKE_AGENT_MODELS` enables the selector. */
function modelValues(): string[] {
  const raw = process.env['FAKE_AGENT_MODELS'] ?? '';
  return raw
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value !== '');
}

function configOptions(current: string): acp.SessionConfigOption[] {
  return [
    {
      type: 'select',
      id: 'model',
      name: 'Model',
      category: 'model',
      currentValue: current,
      options: modelValues().map((value) => ({ value, name: value })),
    },
  ];
}

const app = acp.agent({ name: AGENT_NAME });

app.onRequest(acp.methods.agent.initialize, ({ params }) => {
  // X23: both capabilities default to true; env flags turn them off for tests.
  const promptCapabilities = {
    ...(process.env['FAKE_AGENT_EMBEDDED_CONTEXT'] === 'false' ? {} : { embeddedContext: true }),
    ...(process.env['FAKE_AGENT_IMAGE'] === 'false' ? {} : { image: true }),
  };
  // X37: `loadSession` defaults to true; FAKE_AGENT_LOAD_SESSION=false is an
  // agent that cannot replay a stored session.
  return {
    protocolVersion: params.protocolVersion,
    agentCapabilities: {
      ...(process.env['FAKE_AGENT_LOAD_SESSION'] === 'false' ? {} : { loadSession: true }),
      ...(Object.keys(promptCapabilities).length === 0 ? {} : { promptCapabilities }),
    },
    agentInfo: { name: AGENT_NAME, version: '0.0.0' },
  };
});

app.onRequest(acp.methods.agent.session.new, ({ params }) => {
  const models = modelValues();
  const session: SessionState = {
    id: `session-${++nextSessionId}`,
    cwd: params.cwd,
    mcpServers: params.mcpServers,
    mcpClients: new Map(),
    scenario: null,
    cancel: null,
    model: models[0],
  };
  sessions.set(session.id, session);
  return models.length === 0
    ? { sessionId: session.id }
    : { sessionId: session.id, configOptions: configOptions(models[0] ?? '') };
});

/**
 * X37: replays a stored session. The client gets two `session/update`
 * notifications before the response, so a test can assert the order; the load
 * parameters go to stderr because the manager writes stderr to `agent.log`.
 */
app.onRequest(acp.methods.agent.session.load, async ({ params, client }) => {
  const models = modelValues();
  const session: SessionState = {
    id: params.sessionId,
    cwd: params.cwd,
    mcpServers: params.mcpServers,
    mcpClients: new Map(),
    scenario: null,
    cancel: null,
    model: models[0],
  };
  sessions.set(session.id, session);
  process.stderr.write(
    `fake-acp-agent: load ${JSON.stringify({
      sessionId: params.sessionId,
      cwd: params.cwd,
      mcpServers: params.mcpServers,
    })}\n`,
  );
  await notifyUpdate(client, session.id, {
    sessionUpdate: 'user_message_chunk',
    content: { type: 'text', text: 'replayed user message' },
  });
  await notifyUpdate(client, session.id, {
    sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text: 'replayed agent message' },
  });
  return models.length === 0 ? {} : { configOptions: configOptions(models[0] ?? '') };
});

app.onRequest(acp.methods.agent.session.setConfigOption, ({ params }) => {
  const session = sessions.get(params.sessionId);
  if (session === undefined) {
    throw new Error(`Unknown session: ${params.sessionId}`);
  }
  if (params.configId !== 'model') {
    throw new Error(`Unknown config option: ${params.configId}`);
  }
  const value = String(params.value);
  if (!modelValues().includes(value)) {
    throw new Error(`Unknown model: ${value}`);
  }
  session.model = value;
  return { configOptions: configOptions(value) };
});

app.onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
  const session = sessions.get(params.sessionId);
  if (session === undefined) {
    throw new Error(`Unknown session: ${params.sessionId}`);
  }
  const controller = new AbortController();
  session.cancel = controller;
  try {
    const stepList = scenarioForTurn(session, textOf(params.prompt));
    const stopReason = await runSteps(
      stepList,
      session,
      client,
      controller.signal,
      { next: 0 },
      params.prompt,
    );
    return { stopReason: stopReason ?? 'end_turn' };
  } catch (error) {
    if (error instanceof CancelledError) {
      return { stopReason: 'cancelled' };
    }
    process.stderr.write(`fake-acp-agent: ${String(error)}\n`);
    throw error;
  } finally {
    session.cancel = null;
  }
});

app.onNotification(acp.methods.agent.session.cancel, ({ params }) => {
  sessions.get(params.sessionId)?.cancel?.abort();
});

const connection = app.connect(
  acp.ndJsonStream(
    Writable.toWeb(process.stdout) as WritableStream<Uint8Array>,
    Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>,
  ),
);

void connection.closed.then(
  async () => {
    for (const session of sessions.values()) {
      await closeSession(session);
    }
    process.exit(0);
  },
  () => process.exit(1),
);
