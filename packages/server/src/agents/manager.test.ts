import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, win32 } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { SpawnOptions } from 'node:child_process';
import type * as acp from '@agentclientprotocol/sdk';
import { coreQueries, writePackage, type TreeNode } from '@siqraft/core';
import type { AgentAttachment } from '@siqraft/protocol';
import { requestBridge } from '@siqraft/mcp';
import spawn from 'cross-spawn';
import { afterEach, describe, expect, it } from 'vitest';

import { AgentBridge } from '../agent-bridge/index.js';
import {
  DocumentService,
  nodeFsAdapter,
  readCodecPart,
  type ChangedEvent,
} from '../documents/index.js';
import {
  AgentManager,
  agentMethods,
  type AgentEventName,
  type AgentLaunchSettings,
} from './index.js';

const CLI = fileURLToPath(new URL('../../../cli/dist/main.js', import.meta.url));
const AGENT = fileURLToPath(new URL('../../test-agent/fake-acp-agent.ts', import.meta.url));
interface SpawnCall {
  readonly command: string;
  readonly args: readonly string[];
  readonly options: SpawnOptions;
}

interface AgentEventRecord {
  readonly event: AgentEventName;
  readonly params: unknown;
}

interface Harness {
  readonly directory: string;
  readonly dataDir: string;
  readonly documents: DocumentService;
  readonly docId: string;
  readonly bridge: AgentBridge;
  readonly manager: AgentManager;
  readonly events: AgentEventRecord[];
  readonly spawns: SpawnCall[];
  readonly changed: ChangedEvent[];
}

const open: Harness[] = [];

/** X23: the eight PNG signature bytes; enough for the magic check and a file. */
const PNG_BASE64 = 'iVBORw0KGgo=';
const PNG_BYTES = Buffer.from(PNG_BASE64, 'base64');

async function startHarness(
  permissionTimeoutMs = 5_000,
  embeddedContext = true,
  extra: {
    readonly settings?: AgentLaunchSettings;
    readonly extraEnv?: Readonly<Record<string, string>>;
    readonly onModelSelected?: (model: string) => void | Promise<void>;
    /** X23: scenario file for turns whose prompt carries no `#script:` line. */
    readonly script?: readonly string[];
  } = {},
): Promise<Harness> {
  const directory = await mkdtemp(join(tmpdir(), 'siqraft-agent-'));
  const scriptEnv: Record<string, string> = {};
  if (extra.script !== undefined) {
    const scriptPath = join(directory, 'script.json');
    await writeFile(scriptPath, JSON.stringify(extra.script));
    scriptEnv['FAKE_AGENT_SCRIPT'] = scriptPath;
  }
  const extraEnv = { ...scriptEnv, ...(extra.extraEnv ?? {}) };
  const dataDir = join(directory, 'data');
  const documents = new DocumentService({
    fs: nodeFsAdapter,
    dataDir,
    codec: { read: readCodecPart, write: writePackage },
  });
  const handle = documents.newDoc('Agent package');
  const changed: ChangedEvent[] = [];
  documents.on('changed', (event) => changed.push(event));

  const bridge = new AgentBridge({ dataDir, documents });
  await bridge.start();

  const events: AgentEventRecord[] = [];
  const spawns: SpawnCall[] = [];
  const environment = {
    ...(embeddedContext ? {} : { FAKE_AGENT_EMBEDDED_CONTEXT: 'false' }),
    ...extraEnv,
  };
  const manager = new AgentManager({
    dataDir,
    bridge,
    cliMain: CLI,
    binaryPath: process.execPath,
    verifyBinary: false,
    commandArgs: ['--experimental-strip-types', AGENT],
    settings: () => Promise.resolve(extra.settings ?? { websearch: { enabled: true } }),
    ...(extra.onModelSelected === undefined ? {} : { onModelSelected: extra.onModelSelected }),
    ...(Object.keys(environment).length === 0 ? {} : { extraEnv: environment }),
    packageTree: (docId) => {
      const handle = documents.get(docId);
      return handle === undefined
        ? null
        : (coreQueries.run(handle.doc.pkg, { query: 'tree', params: { depth: 3 } }) as TreeNode);
    },
    documentInfo: (docId) => {
      const handle = documents.get(docId);
      return handle === undefined
        ? undefined
        : { path: handle.path ?? null, name: handle.doc.pkg.name };
    },
    permissionTimeoutMs,
    events: (event, params) => {
      events.push({ event, params });
    },
    spawn: (command, args, options) => {
      spawns.push({ command, args, options });
      return spawn(command, args, options);
    },
  });

  const harness: Harness = {
    directory,
    dataDir,
    documents,
    docId: handle.id,
    bridge,
    manager,
    events,
    spawns,
    changed,
  };
  open.push(harness);
  return harness;
}

afterEach(async () => {
  while (open.length > 0) {
    const harness = open.pop();
    if (harness === undefined) {
      continue;
    }
    await harness.manager.close();
    await harness.bridge.close();
    await harness.documents.close(harness.docId);
    await rm(harness.directory, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    });
  }
});

function scriptPrompt(steps: readonly string[]): acp.ContentBlock[] {
  return [{ type: 'text', text: `#script:${JSON.stringify(steps)}` }];
}

async function waitFor(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function permissionEvents(harness: Harness): Array<{
  sessionId: string;
  requestId: string;
}> {
  return harness.events
    .filter((record) => record.event === 'agent.permission')
    .map((record) => record.params as { sessionId: string; requestId: string });
}

/** Blocks the fake agent echoed for the last prompt (`echo` step). */
function echoedBlocks(harness: Harness): acp.ContentBlock[] {
  const text = harness.events
    .filter((record) => record.event === 'agent.update')
    .map((record) => record.params as { update?: { content?: { text?: unknown } } })
    .flatMap((params) =>
      typeof params.update?.content?.text === 'string' ? [params.update.content.text] : [],
    )
    .find((value) => value.startsWith('['));
  return text === undefined ? [] : (JSON.parse(text) as acp.ContentBlock[]);
}

/** Windows environment variable names are case-insensitive in the OS API. */
function envValue(env: NodeJS.ProcessEnv | undefined, name: string): string | undefined {
  if (env === undefined) {
    return undefined;
  }
  const key = Object.keys(env).find((candidate) => candidate.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

/** X37: a package needs valid content before it can be saved to a path. */
async function savePackage(harness: Harness, path: string): Promise<void> {
  await harness.documents.apply(
    harness.docId,
    { op: 'round.add', params: { name: 'Round One' } },
    { author: 'user' },
  );
  await harness.documents.apply(
    harness.docId,
    { op: 'theme.add', params: { round: { path: 'r1' }, name: 'Theme A' } },
    { author: 'user' },
  );
  await harness.documents.apply(
    harness.docId,
    {
      op: 'question.add',
      params: { theme: { path: 'r1.t1' }, text: 'What is 2 + 2?', answers: ['4'] },
    },
    { author: 'user' },
  );
  await harness.documents.save(harness.docId, { path });
}

describe('AgentManager', () => {
  it('applies the remembered chat model and remembers a switch (X22)', async () => {
    const saved: string[] = [];
    const harness = await startHarness(5_000, true, {
      settings: { websearch: { enabled: true }, selectedModel: 'beta' },
      extraEnv: { FAKE_AGENT_MODELS: 'alpha,beta' },
      onModelSelected: (model) => {
        saved.push(model);
      },
    });

    const { sessionId } = await agentMethods(harness.manager)['agent.start']({
      docId: harness.docId,
    });

    const modelEvents = (): Array<{ selected?: string }> =>
      harness.events
        .filter((record) => record.event === 'agent.models')
        .map((record) => record.params as { selected?: string });
    expect(modelEvents().at(-1)?.selected).toBe('beta');

    await harness.manager.setModel(sessionId, 'alpha');
    expect(saved).toEqual(['alpha']);
    expect(modelEvents().at(-1)?.selected).toBe('alpha');
  });

  it('applies a tool change as one closed agent group with the agent author', async () => {
    const harness = await startHarness();
    const methods = agentMethods(harness.manager);

    const { sessionId } = await methods['agent.start']({ docId: harness.docId });
    const result = await methods['agent.prompt']({
      sessionId,
      prompt: scriptPrompt([
        'say Working',
        'tool round_add {"name":"Round One"}',
        'tool theme_add {"round":"r1","name":"Theme A"}',
        'tool question_add {"theme":"r1.t1","text":"What is 2 + 2?","answers":["4"],"price":100}',
        'end end_turn',
      ]),
    });

    expect(result.stopReason).toBe('end_turn');
    expect(result.group).toMatch(/^turn-1-/u);

    const handle = harness.documents.get(harness.docId);
    expect(handle?.doc.pkg.rounds[0]?.themes[0]?.questions[0]?.right).toEqual(['4']);

    const entries = handle?.doc.entries() ?? [];
    expect(entries).toHaveLength(3);
    expect(new Set(entries.map((entry) => entry.group))).toEqual(new Set([result.group]));
    expect(new Set(entries.map((entry) => entry.author))).toEqual(new Set([`agent:${sessionId}`]));
    expect(entries[0]?.label?.startsWith('#script:')).toBe(true);
    expect(entries[0]?.label?.length).toBe(120);
    expect(harness.changed.at(-1)).toMatchObject({
      docId: harness.docId,
      author: `agent:${sessionId}`,
    });

    const updates = harness.events.filter((record) => record.event === 'agent.update');
    expect(updates.length).toBeGreaterThan(0);
    expect(updates[0]?.params).toMatchObject({ sessionId });

    expect(harness.manager.list()).toEqual([
      expect.objectContaining({ sessionId, docId: harness.docId, status: 'running' }),
    ]);

    const group = entries[0]?.group;
    expect(group).toBeDefined();
    await harness.documents.revertGroup(harness.docId, group ?? '');
    expect(harness.documents.get(harness.docId)?.doc.pkg.rounds).toEqual([]);

    await methods['agent.stop']({ sessionId });
    expect(harness.manager.list()).toEqual([]);
  });

  it.each([true, false])(
    'adds selected nodes and a brief package tree (embeddedContext: %s)',
    async (embeddedContext) => {
      const harness = await startHarness(5_000, embeddedContext);
      await harness.documents.apply(
        harness.docId,
        { op: 'round.add', params: { name: 'Round One' } },
        { author: 'user' },
      );
      await harness.documents.apply(
        harness.docId,
        { op: 'theme.add', params: { round: { path: 'r1' }, name: 'Theme A' } },
        { author: 'user' },
      );
      await harness.documents.apply(
        harness.docId,
        {
          op: 'question.add',
          params: {
            theme: { path: 'r1.t1' },
            text: 'What is 2 + 2?',
            answers: ['4'],
            price: 100,
          },
        },
        { author: 'user' },
      );

      const sessionId = await harness.manager.start(harness.docId);
      const result = await harness.manager.prompt(
        sessionId,
        scriptPrompt(['echo', 'end end_turn']),
        {
          selected: { path: 'r1.t1.q1' },
          mentions: [{ path: 'r1.t1' }],
        },
      );
      expect(result.stopReason).toBe('end_turn');

      const echoed = harness.events
        .filter((record) => record.event === 'agent.update')
        .map((record) => record.params as { update?: { content?: { text?: unknown } } })
        .flatMap((params) =>
          typeof params.update?.content?.text === 'string' ? [params.update.content.text] : [],
        )
        .find((text) => text.startsWith('['));
      expect(echoed).toBeDefined();

      const blocks = JSON.parse(echoed ?? '[]') as acp.ContentBlock[];
      const resource = blocks.find((block) => block.type === 'resource');
      let text: string;
      if (embeddedContext) {
        expect(blocks.at(-1)?.type).toBe('resource');
        if (
          resource === undefined ||
          resource.type !== 'resource' ||
          !('text' in resource.resource)
        ) {
          throw new Error('Expected a text resource block');
        }
        expect(resource.resource.uri).toBe('siqraft://context');
        expect(resource.resource.mimeType).toBe('text/markdown');
        text = resource.resource.text;
      } else {
        expect(resource).toBeUndefined();
        const first = blocks[0];
        if (first === undefined || first.type !== 'text') {
          throw new Error('Expected a text context block before the prompt');
        }
        text = first.text;
        expect(blocks[1]?.type).toBe('text');
      }

      expect(text).toContain('Контекст siqraft');
      expect(text).toContain('r1.t1.q1');
      expect(text).toContain('вопрос 1');
      expect(text).toContain('Round One');
      expect(text).toContain('Theme A');
      expect(text).not.toContain('What is 2 + 2?');
      expect(Buffer.byteLength(text, 'utf8')).toBeLessThanOrEqual(2048);
    },
  );

  it('keeps the applied part of a crashed turn as one group and leaves the document intact', async () => {
    const harness = await startHarness();
    const sessionId = await harness.manager.start(harness.docId);

    const failure = await harness.manager
      .prompt(
        sessionId,
        scriptPrompt([
          'tool round_add {"name":"Round One"}',
          'tool theme_add {"round":"r1","name":"Theme A"}',
          'say bye',
          'crash',
        ]),
      )
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    await waitFor(() => harness.manager.list()[0]?.status === 'exited');

    const handle = harness.documents.get(harness.docId);
    expect(handle?.doc.pkg.rounds).toHaveLength(1);
    expect(handle?.doc.pkg.rounds[0]?.themes[0]?.name).toBe('Theme A');

    const entries = handle?.doc.entries() ?? [];
    expect(entries).toHaveLength(2);
    expect(new Set(entries.map((entry) => entry.group)).size).toBe(1);
    expect(entries.every((entry) => entry.author === `agent:${sessionId}`)).toBe(true);
  });

  it('refuses a permission request that the UI does not answer in time', async () => {
    const harness = await startHarness(50);
    const sessionId = await harness.manager.start(harness.docId);

    const outcome = await harness.manager.prompt(
      sessionId,
      scriptPrompt(['permission Delete the question?', 'say unreachable', 'end end_turn']),
    );

    expect(outcome.stopReason).toBe('end_turn');
    expect(outcome.group).toMatch(/^turn-1-/u);
    expect(permissionEvents(harness)).toHaveLength(1);
    const said = harness.events
      .filter((record) => record.event === 'agent.update')
      .map((record) => record.params as { update: { sessionUpdate: string } })
      .filter((record) => record.update.sessionUpdate === 'agent_message_chunk');
    expect(said).toHaveLength(0);
  });

  it('turns a bridge save into an agent.permission dialog and saves after allow', async () => {
    const harness = await startHarness();
    const sessionId = await harness.manager.start(harness.docId);
    const endpoint = harness.bridge.endpoint;
    if (endpoint === undefined) {
      throw new Error('Bridge did not start');
    }
    const token = harness.bridge.issueToken(sessionId, harness.docId);
    const target = join(harness.directory, 'save.siq');

    const saving = requestBridge({ endpoint, token }, 'save', { path: target, allowErrors: true });
    await waitFor(() => permissionEvents(harness).length === 1);
    const permission = harness.events.find((record) => record.event === 'agent.permission')
      ?.params as {
      requestId: string;
      options: Array<{ optionId: string; kind: string }>;
    };
    expect(permission.options.map((option) => option.optionId)).toEqual([
      'save-allow',
      'save-deny',
    ]);
    expect(permission.options.map((option) => option.kind)).toEqual(['allow_once', 'reject_once']);

    harness.manager.answerPermission(sessionId, permission.requestId, {
      outcome: 'selected',
      optionId: 'save-allow',
    });
    await expect(saving).resolves.toMatchObject({ path: target, saved: true });
    expect((await stat(target)).isFile()).toBe(true);

    await harness.manager.stop(sessionId);
  });

  it.each([
    ['deny', 'save-deny'],
    ['timeout', undefined],
  ])('refuses save on %s with save.denied', async (_label, optionId) => {
    const harness = await startHarness(50);
    const sessionId = await harness.manager.start(harness.docId);
    const endpoint = harness.bridge.endpoint;
    if (endpoint === undefined) {
      throw new Error('Bridge did not start');
    }
    const token = harness.bridge.issueToken(sessionId, harness.docId);
    const target = join(harness.directory, 'denied.siq');

    const saving = requestBridge({ endpoint, token }, 'save', { path: target, allowErrors: true });
    await waitFor(() => permissionEvents(harness).length === 1);
    if (optionId !== undefined) {
      const permission = harness.events.find((record) => record.event === 'agent.permission')
        ?.params as { requestId: string };
      harness.manager.answerPermission(sessionId, permission.requestId, {
        outcome: 'selected',
        optionId,
      });
    }

    await expect(saving).rejects.toMatchObject({ code: 'save.denied' });
    await expect(stat(target)).rejects.toThrow();
    await harness.manager.stop(sessionId);
  });

  it('continues the turn when the UI allows the permission request', async () => {
    const harness = await startHarness();
    const sessionId = await harness.manager.start(harness.docId);

    const pending = harness.manager.prompt(
      sessionId,
      scriptPrompt(['permission Edit the question?', 'say approved', 'end end_turn']),
    );
    await waitFor(() => permissionEvents(harness).length === 1);
    const request = permissionEvents(harness)[0];
    expect(request).toBeDefined();

    harness.manager.answerPermission(sessionId, request?.requestId ?? '', {
      outcome: 'selected',
      optionId: 'allow',
    });

    await expect(pending).resolves.toMatchObject({ stopReason: 'end_turn' });
    const messages = harness.events
      .filter((record) => record.event === 'agent.update')
      .map((record) => record.params as { update: { sessionUpdate: string; content?: unknown } })
      .filter((record) => record.update.sessionUpdate === 'agent_message_chunk');
    expect(messages).toHaveLength(1);
    expect(JSON.stringify(messages[0])).toContain('approved');
  });

  it('cancels a running turn', async () => {
    const harness = await startHarness();
    const sessionId = await harness.manager.start(harness.docId);

    const pending = harness.manager.prompt(
      sessionId,
      scriptPrompt(['say working', 'sleep 5000', 'end end_turn']),
    );
    await waitFor(() => harness.events.some((record) => record.event === 'agent.update'));

    await harness.manager.cancel(sessionId);

    await expect(pending).resolves.toMatchObject({ stopReason: 'cancelled' });
  });

  it('spawns the agent in the session folder without the .siq path in its arguments', async () => {
    const harness = await startHarness();

    const sessionId = await harness.manager.start(harness.docId);

    const call = harness.spawns[0];
    expect(call).toBeDefined();
    expect(call?.command).toBe(process.execPath);
    expect(call?.args).toEqual(['--experimental-strip-types', AGENT]);
    expect(call?.options.cwd).toBe(join(harness.dataDir, 'sessions', sessionId));
    expect(call?.args.some((argument) => argument.endsWith('.siq'))).toBe(false);
    // The manager builds the child PATH for the current host; mirror that rule.
    const systemRoot = process.env['SystemRoot'] ?? 'C:\\Windows';
    const expectedPath =
      process.platform === 'win32'
        ? `${win32.join(systemRoot, 'System32')};${systemRoot}`
        : '/usr/bin:/bin';
    expect(envValue(call?.options.env, 'PATH')).toBe(expectedPath);
    expect(envValue(call?.options.env, 'HOME')).toBe(join(harness.dataDir, 'agent', 'home'));

    const sessionDir = await stat(join(harness.dataDir, 'sessions', sessionId));
    expect(sessionDir.isDirectory()).toBe(true);
    expect(harness.manager.list()[0]).toMatchObject({
      sessionId,
      cwd: join(harness.dataDir, 'sessions', sessionId),
    });
  });

  it('saves an attachment in the session folder and sends image blocks with a path hint (X23)', async () => {
    const harness = await startHarness();
    const sessionId = await harness.manager.start(harness.docId);

    const result = await harness.manager.prompt(
      sessionId,
      scriptPrompt(['echo', 'end end_turn']),
      undefined,
      [{ name: 'Cat Photo.png', mimeType: 'image/png', base64: PNG_BASE64 }],
    );
    expect(result.stopReason).toBe('end_turn');

    const blocks = echoedBlocks(harness);
    const image = blocks.find((block) => block.type === 'image');
    if (image === undefined || image.type !== 'image') {
      throw new Error('Expected an image block');
    }
    expect(image.mimeType).toBe('image/png');
    expect(image.data).toBe(PNG_BASE64);

    const attachmentsDir = join(harness.dataDir, 'sessions', sessionId, 'attachments');
    const file = join(attachmentsDir, '01-Cat-Photo.png');
    expect(image.uri).toBe(pathToFileURL(file).href);
    expect(await readdir(attachmentsDir)).toEqual(['01-Cat-Photo.png']);
    expect(await readFile(file)).toEqual(PNG_BYTES);

    const hint = blocks.at(-1);
    if (hint === undefined || hint.type !== 'text') {
      throw new Error('Expected the attachment hint after the image');
    }
    expect(hint.text).toContain('Вложения (файлы в папке сессии):');
    expect(hint.text).toContain(file);
    expect(hint.text).toContain(`media_add source="${file}" category="Images"`);
    expect(hint.text).toContain('question_set_content ref="<путь вопроса>"');
    expect(hint.text).toContain('скилл media-from-web');
    expect(hint.text).toContain('Лимит Images в пакете — 1 МиБ.');
  });

  it.each([
    { files: ['cat.png'], label: '🖼 cat.png' },
    { files: ['cat.png', 'dog.png'], label: '🖼 2 картинок' },
  ])(
    'allows an image-only turn and labels it in the journal ($files)',
    async ({ files, label }) => {
      const harness = await startHarness(5_000, true, {
        script: ['echo', 'tool round_add {"name":"Round One"}', 'end end_turn'],
      });
      const sessionId = await harness.manager.start(harness.docId);

      await harness.manager.prompt(
        sessionId,
        [],
        undefined,
        files.map((name) => ({ name, mimeType: 'image/png', base64: PNG_BASE64 })),
      );

      const blocks = echoedBlocks(harness);
      expect(blocks[0]).toMatchObject({ type: 'text', text: 'См. вложение.' });
      expect(blocks.filter((block) => block.type === 'image')).toHaveLength(files.length);

      const entries = harness.documents.get(harness.docId)?.doc.entries() ?? [];
      expect(entries[0]?.label).toBe(label);
    },
  );

  it('rejects bad attachments without writing bytes to the log (X23)', async () => {
    const harness = await startHarness();
    const sessionId = await harness.manager.start(harness.docId);

    const reject = async (
      attachments: readonly AgentAttachment[],
      code: string = 'agent.attachmentRejected',
    ): Promise<void> => {
      const error = await harness.manager
        .prompt(sessionId, [], undefined, attachments)
        .then(() => undefined)
        .catch((reason: unknown) => reason);
      expect(error).toMatchObject({ code });
      const message = error instanceof Error ? error.message : '';
      expect(message).not.toContain(PNG_BASE64);
    };

    await reject([{ name: '', mimeType: 'image/png', base64: PNG_BASE64 }]);
    await reject([
      { name: 'x.avif', mimeType: 'image/avif', base64: PNG_BASE64 } as unknown as AgentAttachment,
    ]);
    await reject([{ name: 'fake.png', mimeType: 'image/png', base64: 'QUJD' }]);
    await reject([
      {
        name: 'big.png',
        mimeType: 'image/png',
        base64: Buffer.concat([PNG_BYTES, Buffer.alloc(1024 * 1024)]).toString('base64'),
      },
    ]);
    await reject(
      Array.from({ length: 7 }, (_value, index) => ({
        name: `p${String(index)}.png`,
        mimeType: 'image/png' as const,
        base64: PNG_BASE64,
      })),
    );

    const log = await readFile(join(harness.dataDir, 'sessions', sessionId, 'agent.log'), 'utf8');
    expect(log).not.toContain(PNG_BASE64);
    await expect(
      stat(join(harness.dataDir, 'sessions', sessionId, 'attachments')),
    ).rejects.toThrow();
  });

  it('refuses images when the agent does not advertise image prompts (X23)', async () => {
    const harness = await startHarness(5_000, true, {
      extraEnv: { FAKE_AGENT_IMAGE: 'false' },
    });
    const sessionId = await harness.manager.start(harness.docId);

    await expect(
      harness.manager.prompt(sessionId, [], undefined, [
        { name: 'cat.png', mimeType: 'image/png', base64: PNG_BASE64 },
      ]),
    ).rejects.toMatchObject({ code: 'agent.imageUnsupported' });
  });

  it('reloads a recorded session in its folder and continues it (X37)', async () => {
    const harness = await startHarness();
    const path = join(harness.directory, 'session-package.siq');
    await savePackage(harness, path);

    const sessionId = await harness.manager.start(harness.docId);
    const first = await harness.manager.prompt(
      sessionId,
      scriptPrompt(['say first answer', 'end end_turn']),
    );
    expect(first.stopReason).toBe('end_turn');

    const record = JSON.parse(
      await readFile(join(harness.dataDir, 'agent-sessions', `${sessionId}.json`), 'utf8'),
    ) as { acpSessionId: string; path: string };
    expect(record.path).toBe(path);
    expect(await harness.manager.sessions(path)).toEqual([
      expect.objectContaining({ sessionId, acpSessionId: record.acpSessionId }),
    ]);
    expect(await harness.manager.sessions(null)).toEqual([]);

    await harness.manager.stop(sessionId);
    expect(harness.manager.list()).toEqual([]);

    // X37: files of earlier turns keep their numbers after a reload.
    const attachmentsDir = join(harness.dataDir, 'sessions', sessionId, 'attachments');
    await mkdir(attachmentsDir, { recursive: true });
    await writeFile(join(attachmentsDir, '03-x.png'), PNG_BYTES);

    const spawnsBefore = harness.spawns.length;
    const eventsBefore = harness.events.length;
    await expect(harness.manager.load(sessionId, harness.docId)).resolves.toBe(sessionId);

    // The replay reached `agent.update` before `load` resolved.
    const replay = harness.events
      .slice(eventsBefore)
      .filter((record) => record.event === 'agent.update')
      .map((record) => record.params as { update: { sessionUpdate: string; content?: unknown } });
    expect(replay.map((entry) => entry.update.sessionUpdate)).toEqual([
      'user_message_chunk',
      'agent_message_chunk',
    ]);
    expect(JSON.stringify(replay.at(-1))).toContain('replayed agent message');

    // A new process started in the same folder and got `cwd` + `mcpServers`.
    expect(harness.spawns).toHaveLength(spawnsBefore + 1);
    const call = harness.spawns.at(-1);
    const sessionDir = join(harness.dataDir, 'sessions', sessionId);
    expect(call?.options.cwd).toBe(sessionDir);

    const log = await readFile(join(sessionDir, 'agent.log'), 'utf8');
    const line = log.split('\n').find((entry) => entry.includes('fake-acp-agent: load '));
    if (line === undefined) {
      throw new Error(`session/load was not called:\n${log}`);
    }
    expect(typeof harness.bridge.endpoint).toBe('string');
    const loaded = JSON.parse(line.slice('fake-acp-agent: load '.length)) as {
      sessionId: string;
      cwd: string;
      mcpServers: Array<{ name: string; args: string[] }>;
    };
    expect(loaded.sessionId).toBe(record.acpSessionId);
    expect(loaded.cwd).toBe(sessionDir);
    expect(loaded.mcpServers.map((server) => server.name)).toEqual(['siqraft']);
    const args = loaded.mcpServers[0]?.args ?? [];
    expect(args).toEqual([
      CLI,
      'mcp',
      '--live',
      harness.bridge.endpoint,
      '--token',
      expect.any(String),
    ]);

    // The session continues as a live one.
    const outcome = await harness.manager.prompt(
      sessionId,
      scriptPrompt(['say after load', 'end end_turn']),
    );
    expect(outcome.stopReason).toBe('end_turn');
    expect(harness.manager.list()).toEqual([
      expect.objectContaining({ sessionId, docId: harness.docId, status: 'running' }),
    ]);

    // A new attachment is numbered after the file of the earlier turn.
    await harness.manager.prompt(
      sessionId,
      scriptPrompt(['say image', 'end end_turn']),
      undefined,
      [{ name: 'cat.png', mimeType: 'image/png', base64: PNG_BASE64 }],
    );
    expect((await readdir(attachmentsDir)).sort()).toEqual(['03-x.png', '04-cat.png']);

    // A second load of a live session returns it without another process.
    await expect(harness.manager.load(sessionId, harness.docId)).resolves.toBe(sessionId);
    expect(harness.spawns).toHaveLength(spawnsBefore + 1);
  });

  it('refuses to load a session when the agent has no loadSession (X37)', async () => {
    const harness = await startHarness(5_000, true, {
      extraEnv: { FAKE_AGENT_LOAD_SESSION: 'false' },
    });
    const path = join(harness.directory, 'no-load.siq');
    await savePackage(harness, path);
    const sessionId = await harness.manager.start(harness.docId);
    await harness.manager.prompt(sessionId, scriptPrompt(['say saved', 'end end_turn']));
    await harness.manager.stop(sessionId);

    expect(await harness.manager.sessions(path)).toHaveLength(1);
    const spawnsBefore = harness.spawns.length;
    await expect(harness.manager.load(sessionId, harness.docId)).rejects.toMatchObject({
      code: 'agent.loadUnsupported',
    });
    expect(harness.spawns).toHaveLength(spawnsBefore + 1);
    expect(harness.manager.list()).toEqual([]);
  });
});
