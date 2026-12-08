/**
 * Minimal ACP agent for the H04 screenshots: it advertises grouped models in
 * `session/new` and answers prompts with a short message. It never calls a
 * model, so the model picker can be shown without real keys.
 */
import { Readable, Writable } from 'node:stream';

import * as acp from '@agentclientprotocol/sdk';

const MODEL_OPTION = {
  id: 'model',
  name: 'Model',
  category: 'model',
  type: 'select',
  currentValue: 'opencode-go/kimi-k3',
  options: [
    {
      group: 'opencode-go',
      name: 'OpenCode Go',
      options: [
        { value: 'opencode-go/kimi-k3', name: 'Kimi K3' },
        { value: 'opencode-go/glm-5', name: 'GLM-5' },
      ],
    },
    {
      group: 'opencode',
      name: 'OpenCode',
      options: [{ value: 'opencode/gpt-6', name: 'GPT-6' }],
    },
    {
      group: 'siqraft',
      name: 'Свой API',
      options: [
        { value: 'siqraft/qwen-local', name: 'Qwen Local' },
        { value: 'siqraft/qwen-big', name: 'Qwen Big' },
      ],
    },
  ],
} as unknown as acp.SessionConfigOption;

let nextSessionId = 0;

const app = acp.agent({ name: 'Siqraft' });

app.onRequest(acp.methods.agent.initialize, ({ params }) => ({
  protocolVersion: params.protocolVersion,
  agentCapabilities: { promptCapabilities: { embeddedContext: true } },
  agentInfo: { name: 'Siqraft', version: '0.0.0' },
}));

app.onRequest(acp.methods.agent.session.new, () => ({
  sessionId: `session-${++nextSessionId}`,
  configOptions: [MODEL_OPTION],
}));

app.onRequest(acp.methods.agent.session.prompt, () => ({ stopReason: 'end_turn' }));

app.onRequest(acp.methods.agent.session.setConfigOption, ({ params }) => ({
  configOptions: [
    { ...MODEL_OPTION, currentValue: String(params.value) },
  ] as unknown as acp.SessionConfigOption[],
}));

const connection = app.connect(
  acp.ndJsonStream(
    Writable.toWeb(process.stdout) as WritableStream<Uint8Array>,
    Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>,
  ),
);

void connection.closed.then(
  () => process.exit(0),
  () => process.exit(1),
);
