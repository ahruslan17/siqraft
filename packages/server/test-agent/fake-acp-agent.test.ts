import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import * as acp from '@agentclientprotocol/sdk';
import { afterEach, describe, expect, it } from 'vitest';

const AGENT_PATH = fileURLToPath(new URL('./fake-acp-agent.ts', import.meta.url));
const MCP_SERVER_PATH = fileURLToPath(new URL('./fake-mcp-server.ts', import.meta.url));

const CWD = fileURLToPath(new URL('.', import.meta.url));
const SCRIPT_PREFIX = '#script:';

type PermissionChoice = 'allow' | 'reject' | 'cancel';

interface Harness {
  readonly child: ChildProcessWithoutNullStreams;
  readonly connection: acp.ClientConnection;
  readonly updates: acp.SessionUpdate[];
}

const harnesses: Harness[] = [];

function startAgent(permission: PermissionChoice = 'allow', env?: NodeJS.ProcessEnv): Harness {
  const child = spawn(process.execPath, ['--experimental-strip-types', AGENT_PATH], {
    stdio: ['pipe', 'pipe', 'pipe'],
    ...(env === undefined ? {} : { env }),
  });
  child.stderr.resume();

  const app = acp.client({ name: 'test-client' });
  const updates: acp.SessionUpdate[] = [];

  app.onRequest(acp.methods.client.session.requestPermission, () => {
    if (permission === 'allow') {
      return { outcome: { outcome: 'selected', optionId: 'allow' } };
    }
    if (permission === 'reject') {
      return { outcome: { outcome: 'selected', optionId: 'reject' } };
    }
    return { outcome: { outcome: 'cancelled' } };
  });
  app.onNotification(acp.methods.client.session.update, ({ params }) => {
    updates.push(params.update);
  });

  const stream = acp.ndJsonStream(
    Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
    Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
  );
  const connection = app.connect(stream);
  const harness: Harness = { child, connection, updates };
  harnesses.push(harness);
  return harness;
}

async function openSession(harness: Harness, mcpServers: acp.McpServer[] = []): Promise<string> {
  await harness.connection.agent.request(acp.methods.agent.initialize, {
    protocolVersion: 1,
    clientCapabilities: {},
  });
  const response = await harness.connection.agent.request(acp.methods.agent.session.new, {
    cwd: CWD,
    mcpServers,
  });
  return response.sessionId;
}

function scriptPrompt(steps: string[]): string {
  return `${SCRIPT_PREFIX}${JSON.stringify(steps)}`;
}

function prompt(harness: Harness, sessionId: string, text: string): Promise<acp.PromptResponse> {
  return harness.connection.agent.request(acp.methods.agent.session.prompt, {
    sessionId,
    prompt: [{ type: 'text', text }],
  });
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

afterEach(async () => {
  while (harnesses.length > 0) {
    const harness = harnesses.pop();
    if (harness === undefined) {
      continue;
    }
    harness.connection.close();
    if (harness.child.exitCode === null) {
      harness.child.kill('SIGKILL');
      await once(harness.child, 'exit');
    }
  }
});

describe('fake ACP agent', () => {
  it('streams say chunks, a plan and the end stop reason', async () => {
    const harness = startAgent();
    const sessionId = await openSession(harness);

    const response = await prompt(
      harness,
      sessionId,
      scriptPrompt([
        'say hello',
        'say world',
        'plan [{"content":"inspect","priority":"high","status":"pending"}]',
        'end end_turn',
      ]),
    );

    expect(response.stopReason).toBe('end_turn');
    const said = harness.updates
      .filter((update) => update.sessionUpdate === 'agent_message_chunk')
      .map((update) => (update.content.type === 'text' ? update.content.text : null));
    expect(said).toEqual(['hello', 'world']);
    const plan = harness.updates.find((update) => update.sessionUpdate === 'plan');
    expect(plan).toMatchObject({
      entries: [{ content: 'inspect', priority: 'high', status: 'pending' }],
    });
  });

  it('calls an MCP tool from the session and reports the tool call', async () => {
    const harness = startAgent();
    const sessionId = await openSession(harness, [
      {
        name: 'fake',
        command: process.execPath,
        args: ['--experimental-strip-types', MCP_SERVER_PATH],
        env: [],
      },
    ]);

    const response = await prompt(
      harness,
      sessionId,
      scriptPrompt(['tool echo {"text":"hi"}', 'end end_turn']),
    );

    expect(response.stopReason).toBe('end_turn');
    const started = harness.updates.find((update) => update.sessionUpdate === 'tool_call');
    expect(started).toMatchObject({ name: 'echo', status: 'in_progress' });
    const finished = harness.updates.find((update) => update.sessionUpdate === 'tool_call_update');
    expect(finished).toMatchObject({ status: 'completed' });
    expect(JSON.stringify(finished)).toContain('echo:hi');
  });

  it('reports a client-side tool call without an MCP server', async () => {
    const harness = startAgent();
    const sessionId = await openSession(harness);

    const response = await prompt(
      harness,
      sessionId,
      scriptPrompt([
        `toolcall ${JSON.stringify({
          name: 'websearch',
          input: { query: 'Прага' },
          output: { text: 'ok' },
        })}`,
        'end end_turn',
      ]),
    );

    expect(response.stopReason).toBe('end_turn');
    const started = harness.updates.find((update) => update.sessionUpdate === 'tool_call');
    expect(started).toMatchObject({
      name: 'websearch',
      status: 'in_progress',
      rawInput: { query: 'Прага' },
    });
    const finished = harness.updates.find((update) => update.sessionUpdate === 'tool_call_update');
    expect(finished).toMatchObject({ status: 'completed', rawOutput: { text: 'ok' } });
  });

  it('answers a cancelled prompt with stopReason cancelled', async () => {
    const harness = startAgent();
    const sessionId = await openSession(harness);

    const pending = prompt(
      harness,
      sessionId,
      scriptPrompt(['say working', 'sleep 5000', 'end end_turn']),
    );
    await waitFor(() => harness.updates.length > 0);

    await harness.connection.agent.notify(acp.methods.agent.session.cancel, { sessionId });
    const response = await pending;

    expect(response.stopReason).toBe('cancelled');
  });

  it('follows the permission outcome', async () => {
    const harness = startAgent('reject');
    const sessionId = await openSession(harness);

    const response = await prompt(
      harness,
      sessionId,
      scriptPrompt(['permission Edit question?', 'say unreachable', 'end end_turn']),
    );

    expect(response.stopReason).toBe('end_turn');
    expect(harness.updates).toHaveLength(0);
  });

  it('reads the scenario from FAKE_AGENT_SCRIPT', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'fake-acp-'));
    try {
      const scriptPath = join(directory, 'scenario.json');
      await writeFile(scriptPath, JSON.stringify(['say from file', 'end refusal']), 'utf8');
      const harness = startAgent('allow', { ...process.env, FAKE_AGENT_SCRIPT: scriptPath });
      const sessionId = await openSession(harness);

      const response = await prompt(harness, sessionId, 'plain prompt');

      expect(response.stopReason).toBe('refusal');
      expect(harness.updates).toHaveLength(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('exits with code 1 on a crash step', async () => {
    const harness = startAgent();
    const sessionId = await openSession(harness);

    const pending = prompt(harness, sessionId, scriptPrompt(['say bye', 'crash'])).catch(
      (error: unknown) => error,
    );
    const [code] = (await once(harness.child, 'exit')) as [number | null];

    expect(code).toBe(1);
    expect(await pending).toBeInstanceOf(Error);
  }, 10_000);
});
