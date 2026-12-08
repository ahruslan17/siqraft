import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

/** Model id the fake endpoint advertises and OpenCode asks for. */
export const H06_MODEL = 'h06-fake-model';

/** Name the chat header shows for {@link H06_MODEL} (`modelDisplayName`). */
export const H06_MODEL_NAME = 'H06 Fake Model';

/** Theme the scripted agent adds; the tree and screenshots assert on it. */
export const H06_THEME = 'Президенты мира';

/** Test key; the spec proves it only travels in `Authorization` (INV-A1). */
export const H06_KEY = 'sk-h06-only-in-authorization';

/**
 * Apply steps the fake model sends inline in one `siqraft_apply` call. It
 * mirrors the command help example: a theme named with `as` and five questions
 * that refer to it through `$ref`. The embedded agent has no filesystem, so the
 * steps travel as the native `steps` array.
 */
export const H06_APPLY_STEPS = [
  { cmd: 'theme add', args: { round: 'r1', name: H06_THEME }, as: 'pres' },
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
];

interface ScriptedTool {
  readonly name: string;
  readonly args: Record<string, unknown>;
}

/**
 * Tool calls the model makes, in order, before it writes the final answer.
 * `siqraft_apply` takes the steps array directly.
 */
function script(): readonly ScriptedTool[] {
  return [
    { name: 'siqraft_get_guide', args: {} },
    { name: 'siqraft_tree', args: {} },
    { name: 'siqraft_apply', args: { steps: H06_APPLY_STEPS } },
    { name: 'siqraft_validate', args: {} },
  ];
}

const FINAL_TEXT = `Готово: добавил тему «${H06_THEME}» с пятью вопросами и проверил пакет.`;

export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly authorization: string | undefined;
  /** Parsed JSON body, or `undefined` for `GET /models`. */
  readonly body: Record<string, unknown> | undefined;
  /** Raw body text; the spec greps it for the test key. */
  readonly raw: string;
  /** Tool names the request advertised to the model. */
  readonly toolNames: readonly string[];
}

export interface FakeModelServer {
  /** OpenAI-compatible base URL, ending in `/v1`. */
  readonly baseURL: string;
  readonly requests: RecordedRequest[];
  /** Requests that carried a non-empty tool list (i.e. real turns). */
  offeredTools(): readonly RecordedRequest[];
  /** JSON Schema of one offered tool, as the request advertised it. */
  toolParameters(name: string): unknown;
  /** True when every request carried exactly `Authorization: Bearer <key>`. */
  keyOnlyInAuthorization(expectedKey: string): boolean;
  close(): Promise<void>;
}

export interface FakeModelOptions {
  /** Delay before a scripted tool call; keeps the turn visible for screenshots. */
  readonly toolDelayMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toolNames(body: Record<string, unknown>): string[] {
  const tools = Array.isArray(body['tools']) ? body['tools'] : [];
  return tools.flatMap((tool: unknown) => {
    if (!isRecord(tool)) {
      return [];
    }
    const fn = tool['function'];
    if (isRecord(fn) && typeof fn['name'] === 'string') {
      return [fn['name']];
    }
    return typeof tool['name'] === 'string' ? [tool['name']] : [];
  });
}

function toolParameters(body: Record<string, unknown>, name: string): unknown {
  const tools = Array.isArray(body['tools']) ? body['tools'] : [];
  for (const tool of tools) {
    if (!isRecord(tool)) {
      continue;
    }
    const fn = tool['function'];
    if (isRecord(fn) && fn['name'] === name) {
      return fn['parameters'];
    }
  }
  return undefined;
}

function collect(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let text = '';
    request.on('data', (chunk: Buffer) => {
      text += chunk.toString('utf8');
    });
    request.on('end', () => {
      resolve(text);
    });
  });
}

function writeJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

function openStream(response: ServerResponse): (chunk: unknown) => void {
  response.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });
  return (chunk) => {
    response.write(`data: ${JSON.stringify(chunk)}\n\n`);
  };
}

function chunkBase(id: string): Record<string, unknown> {
  return { id, object: 'chat.completion.chunk', created: 0, model: H06_MODEL };
}

function finish(response: ServerResponse): void {
  response.end('data: [DONE]\n\n');
}

/** Plain text answer used for the conversation-title request OpenCode makes. */
function answerTitle(response: ServerResponse, stream: boolean, id: string): void {
  const text = H06_THEME;
  if (!stream) {
    writeJson(response, 200, {
      id,
      object: 'chat.completion',
      created: 0,
      model: H06_MODEL,
      choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
    });
    return;
  }
  const send = openStream(response);
  send({
    ...chunkBase(id),
    choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }],
  });
  send({ ...chunkBase(id), choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
  finish(response);
}

function answerToolCall(
  response: ServerResponse,
  stream: boolean,
  id: string,
  step: ScriptedTool,
): void {
  const toolCall = {
    index: 0,
    id: `call_${id}`,
    type: 'function',
    function: { name: step.name, arguments: JSON.stringify(step.args) },
  };
  if (!stream) {
    writeJson(response, 200, {
      id,
      object: 'chat.completion',
      created: 0,
      model: H06_MODEL,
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
  const send = openStream(response);
  send({
    ...chunkBase(id),
    choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }],
  });
  send({
    ...chunkBase(id),
    choices: [{ index: 0, delta: { tool_calls: [toolCall] }, finish_reason: null }],
  });
  send({ ...chunkBase(id), choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] });
  finish(response);
}

function answerText(response: ServerResponse, stream: boolean, id: string, text: string): void {
  if (!stream) {
    writeJson(response, 200, {
      id,
      object: 'chat.completion',
      created: 0,
      model: H06_MODEL,
      choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
    });
    return;
  }
  const send = openStream(response);
  send({
    ...chunkBase(id),
    choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }],
  });
  send({ ...chunkBase(id), choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
  finish(response);
}

/**
 * A local OpenAI-compatible endpoint for H06. It answers `/v1/models`, answers
 * the conversation-title request with plain text, and then plays one scripted
 * tool call per chat request until the script is exhausted; the last answer is
 * the final assistant text.
 *
 * Every request is recorded so the spec can assert the tool list (INV-H1) and
 * that the key arrived only in `Authorization` (INV-A1). It binds `127.0.0.1`
 * and never reaches the network.
 */
export async function startFakeModel(options: FakeModelOptions): Promise<FakeModelServer> {
  const requests: RecordedRequest[] = [];
  const delayMs = options.toolDelayMs ?? 0;
  const steps = script();
  let step = 0;
  let seq = 0;

  const server = createServer((request, response) => {
    void (async () => {
      const path = request.url ?? '';
      const raw = request.method === 'POST' ? await collect(request) : '';
      let body: Record<string, unknown> | undefined;
      try {
        body = raw === '' ? undefined : (JSON.parse(raw) as Record<string, unknown>);
      } catch {
        body = undefined;
      }
      requests.push({
        method: request.method ?? '',
        path,
        authorization: request.headers.authorization,
        body,
        raw,
        toolNames: body === undefined ? [] : toolNames(body),
      });

      if (request.method === 'GET' && path.startsWith('/v1/models')) {
        writeJson(response, 200, {
          object: 'list',
          data: [{ id: H06_MODEL, object: 'model', owned_by: 'siqraft-h06' }],
        });
        return;
      }

      if (
        request.method !== 'POST' ||
        !path.startsWith('/v1/chat/completions') ||
        body === undefined
      ) {
        writeJson(response, 404, { error: { message: 'not found' } });
        return;
      }

      const id = `chatcmpl-h06-${(seq += 1)}`;
      const stream = body['stream'] !== false;
      const offered = toolNames(body);
      if (offered.length === 0) {
        answerTitle(response, stream, id);
        return;
      }

      const current = steps[step];
      if (current === undefined) {
        answerText(response, stream, id, FINAL_TEXT);
        return;
      }
      step += 1;
      if (delayMs > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, delayMs);
        });
      }
      answerToolCall(response, stream, id, current);
    })().catch(() => {
      if (!response.headersSent) {
        writeJson(response, 500, { error: { message: 'fake model failure' } });
      } else {
        response.destroy();
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the fake model server did not bind');
  }

  return {
    baseURL: `http://127.0.0.1:${String(address.port)}/v1`,
    requests,
    offeredTools: () => requests.filter((entry) => entry.toolNames.length > 0),
    toolParameters: (name) => {
      for (const entry of requests) {
        if (entry.body === undefined) {
          continue;
        }
        const parameters = toolParameters(entry.body, name);
        if (parameters !== undefined) {
          return parameters;
        }
      }
      return undefined;
    },
    keyOnlyInAuthorization: (expectedKey) =>
      requests.length > 0 &&
      requests.every(
        (entry) =>
          entry.authorization === `Bearer ${expectedKey}` &&
          !entry.raw.includes(expectedKey) &&
          !entry.path.includes(expectedKey),
      ),
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}
