import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable, Writable } from 'node:stream';

import * as acp from '@agentclientprotocol/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolveOpencodeBinary } from './binary.js';
import { buildOpencodeConfig, writeOpencodeConfig } from './config.js';
import { buildAgentEnvironment } from './environment.js';
import { AGENT_SKILL_NAMES } from './skills/index.js';

const FAKE_OPENCODE_KEY = 'oc_sk_contract_should_never_be_written';
const FAKE_PROVIDER_KEY = 'sk-contract-should-never-be-written';

interface RunResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function run(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  cwd: string,
): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(command, [...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.on('error', () => resolve({ code: null, stdout, stderr }));
  });
}

async function binaryOrUndefined(): Promise<string | undefined> {
  try {
    return (await resolveOpencodeBinary()).path;
  } catch {
    return undefined;
  }
}

const binary = await binaryOrUndefined();
const requireBinary = process.env['CI'] === 'true' || process.env['CI'] === '1';
if (binary === undefined) {
  if (requireBinary) {
    throw new Error(
      'OpenCode contract tests require the pinned binary in CI ' +
        '(run `node apps/desktop/scripts/fetch-opencode.mjs` or set SIQRAFT_OPENCODE_BIN).',
    );
  }
  console.warn(
    'OpenCode contract tests skipped: the pinned binary is not fetched ' +
      '(run `node apps/desktop/scripts/fetch-opencode.mjs` or set SIQRAFT_OPENCODE_BIN).',
  );
}
const contract = binary === undefined ? describe.skip : describe;

const CLI = fileURLToPath(new URL('../../../cli/dist/main.js', import.meta.url));

interface FakeRequest {
  readonly path: string;
  readonly body: Record<string, unknown> | undefined;
}

interface FakeOpenAI {
  readonly url: string;
  readonly requests: FakeRequest[];
  waitForTools(): Promise<Record<string, unknown>>;
  close(): Promise<void>;
}

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

function collect(request: IncomingMessage): Promise<string> {
  return new Promise((resolveBody) => {
    let text = '';
    request.on('data', (chunk: Buffer) => (text += chunk.toString('utf8')));
    request.on('end', () => resolveBody(text));
  });
}

interface ScriptedToolCall {
  readonly name: string;
  readonly arguments: Record<string, unknown>;
}

/**
 * Minimal OpenAI-compatible endpoint that records the first chat request.
 * When a script is given, every request that declares tools gets the next tool
 * call; the rest (including the title request without tools and the requests
 * after the script) answer "OK".
 */
async function startFakeOpenAI(script: readonly ScriptedToolCall[] = []): Promise<FakeOpenAI> {
  const requests: FakeRequest[] = [];
  let resolveTools: ((body: Record<string, unknown>) => void) | undefined;
  const firstWithTools = new Promise<Record<string, unknown>>((resolve) => {
    resolveTools = resolve;
  });
  let toolsSeen = false;
  let callIndex = 0;

  const server = createHttpServer((request, response) => {
    void (async () => {
      const path = request.url ?? '';
      if (request.method === 'GET' && path.startsWith('/v1/models')) {
        json(response, 200, {
          object: 'list',
          data: [{ id: 'fake-model', object: 'model', owned_by: 'contract' }],
        });
        return;
      }
      if (request.method !== 'POST' || !path.startsWith('/v1/chat/completions')) {
        json(response, 404, { error: { message: 'not found' } });
        return;
      }
      const text = await collect(request);
      const body = JSON.parse(text) as Record<string, unknown>;
      requests.push({ path, body });
      const hasTools = Array.isArray(body['tools']) && body['tools'].length > 0;
      if (hasTools && !toolsSeen) {
        toolsSeen = true;
        resolveTools?.(body);
      }
      const step = hasTools ? script[callIndex] : undefined;
      if (hasTools) {
        callIndex += 1;
      }
      const stream = body['stream'] !== false;

      if (step === undefined) {
        if (!stream) {
          json(response, 200, {
            id: 'chatcmpl-contract',
            object: 'chat.completion',
            created: 0,
            model: 'fake-model',
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: 'OK' },
                finish_reason: 'stop',
              },
            ],
          });
          return;
        }
        response.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        });
        response.write(
          `data: ${JSON.stringify({
            id: 'chatcmpl-contract',
            object: 'chat.completion.chunk',
            created: 0,
            model: 'fake-model',
            choices: [
              { index: 0, delta: { role: 'assistant', content: 'OK' }, finish_reason: null },
            ],
          })}\n\n`,
        );
        response.write(
          `data: ${JSON.stringify({
            id: 'chatcmpl-contract',
            object: 'chat.completion.chunk',
            created: 0,
            model: 'fake-model',
            choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          })}\n\n`,
        );
        response.end('data: [DONE]\n\n');
        return;
      }

      const toolCall = {
        id: `call_contract_${callIndex}`,
        type: 'function',
        function: { name: step.name, arguments: JSON.stringify(step.arguments) },
      };
      if (!stream) {
        json(response, 200, {
          id: 'chatcmpl-contract',
          object: 'chat.completion',
          created: 0,
          model: 'fake-model',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: null, tool_calls: [toolCall] },
              finish_reason: 'tool_calls',
            },
          ],
        });
        return;
      }
      response.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      response.write(
        `data: ${JSON.stringify({
          id: 'chatcmpl-contract',
          object: 'chat.completion.chunk',
          created: 0,
          model: 'fake-model',
          choices: [
            {
              index: 0,
              delta: {
                role: 'assistant',
                content: null,
                tool_calls: [{ index: 0, ...toolCall }],
              },
              finish_reason: null,
            },
          ],
        })}\n\n`,
      );
      response.write(
        `data: ${JSON.stringify({
          id: 'chatcmpl-contract',
          object: 'chat.completion.chunk',
          created: 0,
          model: 'fake-model',
          choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
        })}\n\n`,
      );
      response.end('data: [DONE]\n\n');
    })().catch(() => {
      if (!response.headersSent) {
        json(response, 500, { error: { message: 'contract server failure' } });
      }
    });
  });

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('fake OpenAI server did not bind');
  }
  return {
    url: `http://127.0.0.1:${address.port}/v1`,
    requests,
    waitForTools: () => firstWithTools,
    close: () =>
      new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      }),
  };
}

function toolNames(body: Record<string, unknown>): string[] {
  const tools = Array.isArray(body['tools']) ? body['tools'] : [];
  return tools.flatMap((tool: unknown) => {
    if (typeof tool !== 'object' || tool === null) {
      return [];
    }
    const record = tool as Record<string, unknown>;
    const fn = record['function'];
    if (typeof fn === 'object' && fn !== null) {
      const name = (fn as Record<string, unknown>)['name'];
      return typeof name === 'string' ? [name] : [];
    }
    return typeof record['name'] === 'string' ? [record['name']] : [];
  });
}

const directories: string[] = [];

afterAll(async () => {
  for (const directory of directories.splice(0)) {
    // Windows briefly keeps handles open after `child.kill()`, so a single
    // rmdir can fail with EBUSY; retry while the process finishes exiting.
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

contract('built-in OpenCode contract (H03)', () => {
  let dataDir = '';
  let env: NodeJS.ProcessEnv = {};

  beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'siqraft-opencode-contract-'));
    directories.push(dataDir);
    await writeOpencodeConfig(dataDir, {
      custom: { baseURL: 'http://127.0.0.1:1/v1', models: ['fake-model'] },
      websearch: { enabled: true },
    });
    env = buildAgentEnvironment({
      dataDir,
      keys: { opencodeApiKey: FAKE_OPENCODE_KEY, providerApiKey: FAKE_PROVIDER_KEY },
    });
    await mkdir(join(dataDir, 'agent', 'home'), { recursive: true });
  });

  it('INV-H2: debug paths and config stay under <dataDir>/agent', async () => {
    const paths = await run(binary ?? '', ['debug', 'paths'], env, join(dataDir, 'agent', 'home'));
    expect(paths.code, paths.stderr).toBe(0);
    expect(paths.stdout).toContain(join(dataDir, 'agent'));
    // POSIX-only leak check: on Windows the temp directory lives under the
    // user profile, so every isolated path contains the home prefix and this
    // substring assertion cannot distinguish a real leak. The positive
    // `<dataDir>/agent` assertion above still covers isolation there.
    if (process.platform !== 'win32' && !homedir().startsWith(dataDir)) {
      expect(paths.stdout).not.toContain(homedir());
    }

    const config = await run(
      binary ?? '',
      ['debug', 'config', '--standalone'],
      env,
      join(dataDir, 'agent', 'home'),
    );
    expect(config.code, config.stderr).toBe(0);
    expect(config.stdout).toContain('opencode.jsonc');
    if (process.platform !== 'win32') {
      expect(config.stdout).not.toContain(homedir());
    }
  }, 60_000);

  it('INV-A1: neither fake key appears in any file under <dataDir>/agent', async () => {
    const files = await readdir(join(dataDir, 'agent'), { recursive: true });
    for (const file of files) {
      const text = await readFile(join(dataDir, 'agent', file), 'utf8').catch(() => '');
      expect(text, file).not.toContain(FAKE_OPENCODE_KEY);
      expect(text, file).not.toContain(FAKE_PROVIDER_KEY);
    }
  });

  it('INV-H1: the first model request exposes only the whitelisted tools', async () => {
    const fake = await startFakeOpenAI();
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-opencode-tools-'));
    directories.push(dir);
    const home = join(dir, 'agent', 'home');
    await mkdir(home, { recursive: true });

    try {
      await writeOpencodeConfig(dir, {
        custom: { baseURL: fake.url, models: ['fake-model'], selectedModel: 'fake-model' },
        websearch: { enabled: true },
      });
      const env = buildAgentEnvironment({
        dataDir: dir,
        keys: { providerApiKey: 'sk-contract-fake-provider' },
      });

      const child = spawn(binary ?? '', ['acp'], {
        cwd: home,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));

      const app = acp.client({ name: 'siqraft-contract' });
      const commandNames: string[] = [];
      app.onNotification(acp.methods.client.session.update, ({ params }) => {
        const update = params.update as unknown as Record<string, unknown>;
        if (update['sessionUpdate'] !== 'available_commands_update') {
          return;
        }
        const commands = update['availableCommands'];
        if (!Array.isArray(commands)) {
          return;
        }
        for (const command of commands) {
          if (typeof command === 'object' && command !== null) {
            const name = (command as Record<string, unknown>)['name'];
            if (typeof name === 'string') {
              commandNames.push(name);
            }
          }
        }
      });
      if (child.stdin === null || child.stdout === null) {
        throw new Error('opencode acp has no stdio pipes');
      }
      const connection = app.connect(
        acp.ndJsonStream(
          Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
          Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
        ),
      );

      try {
        await connection.agent.request(acp.methods.agent.initialize, {
          protocolVersion: 1,
          clientCapabilities: {},
          clientInfo: { name: 'siqraft-contract', version: '0.0.0' },
        });
        const created = await connection.agent.request(acp.methods.agent.session.new, {
          cwd: home,
          mcpServers: [
            {
              name: 'siqraft',
              command: process.execPath,
              args: [CLI, 'mcp', '--file', join(dir, 'contract.siq'), '--create'],
              env: [],
            },
          ],
        });
        await connection.agent.request(acp.methods.agent.session.prompt, {
          sessionId: created.sessionId,
          prompt: [{ type: 'text', text: 'Reply with OK.' }],
        });
      } catch (error) {
        throw new Error(`${String(error)}\nopencode stderr:\n${stderr}`);
      } finally {
        connection.close();
        child.kill();
      }

      const body = await Promise.race([
        fake.waitForTools(),
        new Promise<never>((_resolve, reject) =>
          setTimeout(
            () => reject(new Error('the fake OpenAI endpoint got no chat request')),
            30_000,
          ),
        ),
      ]);
      const names = toolNames(body).sort();
      const forbidden = [
        'bash',
        'edit',
        'glob',
        'grep',
        'list',
        'patch',
        'read',
        'shell',
        'subagent',
        'task',
        'write',
      ];
      expect(names.filter((name) => forbidden.includes(name))).toEqual([]);
      expect(names.filter((name) => name.startsWith('siqraft_'))).not.toEqual([]);
      // K07: the MCP server now exposes registry commands in snake_case.
      expect(names).toContain('siqraft_round_add');
      expect(names).toContain('siqraft_question_set_content');
      expect(names).toContain('siqraft_apply');
      expect(names).toContain('siqraft_get_guide');
      expect(names.filter((name) => name.includes('_op_'))).toEqual([]);
      expect(names).toEqual(
        names.filter(
          (name) =>
            name.startsWith('siqraft_') || ['webfetch', 'websearch', 'skill'].includes(name),
        ),
      );
      // The report needs the exact intercepted list.
      process.stdout.write(`INV-H1 tools: ${names.join(', ')}\n`);
      const builtinCommands = ['init', 'review', 'goal'].filter((name) =>
        commandNames.includes(name),
      );
      process.stdout.write(`INV-H1 commands: ${commandNames.join(', ') || '(none)'}\n`);
      expect(builtinCommands).toEqual([]);
    } finally {
      await fake.close();
    }
  }, 120_000);

  it('H05: the agent sees the generated skills and the new system prompt', async () => {
    const fake = await startFakeOpenAI();
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-opencode-skills-'));
    directories.push(dir);
    const home = join(dir, 'agent', 'home');
    await mkdir(home, { recursive: true });

    try {
      await writeOpencodeConfig(dir, {
        custom: { baseURL: fake.url, models: ['fake-model'], selectedModel: 'fake-model' },
        websearch: { enabled: true },
      });
      const env = buildAgentEnvironment({
        dataDir: dir,
        keys: { providerApiKey: 'sk-contract-fake-provider' },
      });

      const child = spawn(binary ?? '', ['acp'], {
        cwd: home,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));

      const app = acp.client({ name: 'siqraft-contract' });
      if (child.stdin === null || child.stdout === null) {
        throw new Error('opencode acp has no stdio pipes');
      }
      const connection = app.connect(
        acp.ndJsonStream(
          Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
          Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
        ),
      );

      try {
        await connection.agent.request(acp.methods.agent.initialize, {
          protocolVersion: 1,
          clientCapabilities: {},
          clientInfo: { name: 'siqraft-contract', version: '0.0.0' },
        });
        const created = await connection.agent.request(acp.methods.agent.session.new, {
          cwd: home,
          mcpServers: [
            {
              name: 'siqraft',
              command: process.execPath,
              args: [CLI, 'mcp', '--file', join(dir, 'contract-skills.siq'), '--create'],
              env: [],
            },
          ],
        });
        await connection.agent.request(acp.methods.agent.session.prompt, {
          sessionId: created.sessionId,
          prompt: [{ type: 'text', text: 'Reply with OK.' }],
        });
      } catch (error) {
        throw new Error(`${String(error)}\nopencode stderr:\n${stderr}`);
      } finally {
        connection.close();
        child.kill();
      }

      const body = await Promise.race([
        fake.waitForTools(),
        new Promise<never>((_resolve, reject) =>
          setTimeout(
            () => reject(new Error('the fake OpenAI endpoint got no chat request')),
            30_000,
          ),
        ),
      ]);
      const text = JSON.stringify(body);
      expect(text).toContain('<available_skills>');
      for (const name of AGENT_SKILL_NAMES) {
        expect(text).toContain(`<id>${name}</id>`);
      }
      expect(text).toContain('встроенный редактор пакетов SIGame');
    } finally {
      await fake.close();
    }
  }, 120_000);

  it('H09: skill, webfetch, websearch and siqraft tools run; file and shell tools stay denied', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'siqraft-opencode-h09-'));
    directories.push(dir);
    const home = join(dir, 'agent', 'home');
    await mkdir(home, { recursive: true });

    const readPath = join(dir, 'negative-read.txt');
    const editPath = join(dir, 'negative-edit.txt');
    const bashMarker = join(dir, 'bash-ran.txt');
    await writeFile(readPath, 'H09-read-must-not-happen\n', 'utf8');
    await writeFile(editPath, 'old-value\n', 'utf8');

    const page = createHttpServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end('<html><body><h1>H09 contract page</h1><p>fetched</p></body></html>');
    });
    await new Promise<void>((resolveListen) => page.listen(0, '127.0.0.1', resolveListen));
    const pageAddress = page.address();
    if (pageAddress === null || typeof pageAddress === 'string') {
      throw new Error('the webfetch test server did not bind');
    }

    const fake = await startFakeOpenAI([
      { name: 'skill', arguments: { id: 'generate-theme' } },
      {
        name: 'webfetch',
        arguments: { url: `http://127.0.0.1:${pageAddress.port}/h09`, format: 'markdown' },
      },
      { name: 'siqraft_get_guide', arguments: {} },
      { name: 'websearch', arguments: { query: 'siqraft H09 policy contract' } },
      { name: 'bash', arguments: { command: `touch ${bashMarker}` } },
      { name: 'read', arguments: { path: readPath } },
      {
        name: 'edit',
        arguments: { path: editPath, oldString: 'old-value', newString: 'new-value' },
      },
    ]);

    interface ObservedCall {
      name?: string;
      status?: string;
      text: string;
      title?: string;
      rawInput?: unknown;
    }
    const observed = new Map<string, ObservedCall>();

    try {
      await writeOpencodeConfig(dir, {
        custom: { baseURL: fake.url, models: ['fake-model'], selectedModel: 'fake-model' },
        websearch: { enabled: true },
      });
      const env = buildAgentEnvironment({
        dataDir: dir,
        keys: { providerApiKey: 'sk-contract-fake-provider' },
      });

      const child = spawn(binary ?? '', ['acp'], {
        cwd: home,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));

      const app = acp.client({ name: 'siqraft-h09-contract' });
      app.onNotification(acp.methods.client.session.update, ({ params }) => {
        const update = params.update as unknown as Record<string, unknown>;
        if (update['sessionUpdate'] !== 'tool_call_update') {
          return;
        }
        const id = update['toolCallId'];
        if (typeof id !== 'string') {
          return;
        }
        const call = observed.get(id) ?? { text: '' };
        if (typeof update['name'] === 'string') {
          call.name = update['name'];
        }
        if (typeof update['status'] === 'string') {
          call.status = update['status'];
        }
        if (typeof update['title'] === 'string') {
          call.title = update['title'];
        }
        if (update['rawInput'] !== undefined) {
          call.rawInput = update['rawInput'];
        }
        const content = update['content'];
        if (Array.isArray(content)) {
          for (const item of content) {
            if (typeof item !== 'object' || item === null) {
              continue;
            }
            const record = item as Record<string, unknown>;
            const inner = record['content'];
            if (typeof inner !== 'object' || inner === null) {
              continue;
            }
            const text = (inner as Record<string, unknown>)['text'];
            if (typeof text === 'string') {
              call.text += `${text}\n`;
            }
          }
        }
        const rawOutput = update['rawOutput'];
        if (rawOutput !== undefined) {
          call.text += `${JSON.stringify(rawOutput)}\n`;
        }
        observed.set(id, call);
      });
      if (child.stdin === null || child.stdout === null) {
        throw new Error('opencode acp has no stdio pipes');
      }
      const connection = app.connect(
        acp.ndJsonStream(
          Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
          Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
        ),
      );

      try {
        await connection.agent.request(acp.methods.agent.initialize, {
          protocolVersion: 1,
          clientCapabilities: {},
          clientInfo: { name: 'siqraft-h09-contract', version: '0.0.0' },
        });
        const created = await connection.agent.request(acp.methods.agent.session.new, {
          cwd: home,
          mcpServers: [
            {
              name: 'siqraft',
              command: process.execPath,
              args: [CLI, 'mcp', '--file', join(dir, 'contract-h09.siq'), '--create'],
              env: [],
            },
          ],
        });
        await connection.agent.request(acp.methods.agent.session.prompt, {
          sessionId: created.sessionId,
          prompt: [{ type: 'text', text: 'Run the H09 contract script.' }],
        });
      } catch (error) {
        throw new Error(`${String(error)}\nopencode stderr:\n${stderr}`);
      } finally {
        connection.close();
        child.kill();
      }

      const calls = [...observed.values()];
      const identify = (call: ObservedCall): string | undefined => {
        if (typeof call.rawInput === 'object' && call.rawInput !== null) {
          const input = call.rawInput as Record<string, unknown>;
          if (typeof input['command'] === 'string') {
            return 'bash';
          }
        }
        return call.name ?? call.title;
      };
      const completed = calls
        .filter((call) => call.status === 'completed')
        .map((call) => identify(call));
      process.stdout.write(`H09 completed tools: ${completed.join(', ') || '(none)'}\n`);
      const byName = new Map<string, ObservedCall>();
      for (const call of calls) {
        const name = identify(call);
        if (name !== undefined) {
          byName.set(name, call);
        }
      }

      for (const name of ['skill', 'webfetch', 'siqraft_get_guide']) {
        expect(byName.get(name), `missing ${name}: ${JSON.stringify(calls)}`).toBeDefined();
        expect(byName.get(name)?.status, `${name}: ${byName.get(name)?.text ?? ''}`).toBe(
          'completed',
        );
      }

      const websearch = byName.get('websearch');
      expect(websearch, `missing websearch: ${JSON.stringify(calls)}`).toBeDefined();
      if (websearch?.status !== 'completed') {
        expect(websearch?.text ?? '').not.toMatch(
          /^(?:Blocked by configuration policy|Permission denied|No tool named)\b/imu,
        );
      }

      for (const name of ['bash', 'read', 'edit']) {
        const call = byName.get(name);
        expect(call, `missing ${name}: ${JSON.stringify(calls)}`).toBeDefined();
        expect(call?.status, `${name} must not complete: ${call?.text ?? ''}`).not.toBe(
          'completed',
        );
      }
      await expect(
        readFile(bashMarker)
          .then(() => true)
          .catch(() => false),
      ).resolves.toBe(false);
      expect(await readFile(readPath, 'utf8')).toBe('H09-read-must-not-happen\n');
      expect(await readFile(editPath, 'utf8')).toBe('old-value\n');

      // The request that started the calls must not declare the denied tools (INV-H1).
      const modelRequest = fake.requests.find(
        (request) => toolNames(request.body ?? {}).length > 0,
      );
      expect(modelRequest, 'the model request with tools was not sent').toBeDefined();
      const tools = toolNames(modelRequest?.body ?? {});
      expect(tools.filter((name) => ['bash', 'read', 'edit'].includes(name))).toEqual([]);
    } finally {
      await fake.close();
      await new Promise<void>((resolveClose) => page.close(() => resolveClose()));
    }
  }, 180_000);

  it('generated config has no keys but names the provider env variable', () => {
    const config = buildOpencodeConfig({
      custom: { baseURL: 'http://127.0.0.1:1/v1', models: ['fake-model'] },
      websearch: { enabled: true },
      opencodeApiKey: FAKE_OPENCODE_KEY,
      providerApiKey: FAKE_PROVIDER_KEY,
    });
    const text = JSON.stringify(config);
    expect(text).not.toContain(FAKE_OPENCODE_KEY);
    expect(text).not.toContain(FAKE_PROVIDER_KEY);
    expect(text).toContain('SIQRAFT_PROVIDER_KEY');
  });
});
