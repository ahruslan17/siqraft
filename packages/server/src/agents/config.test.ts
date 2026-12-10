import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  buildOpencodeConfig,
  SIQRAFT_AGENT_ID,
  SIQRAFT_AGENT_SYSTEM,
  SIQRAFT_PROVIDER_KEY_ENV,
  writeOpencodeConfig,
} from './config.js';

const directories: string[] = [];

afterEach(async () => {
  while (directories.length > 0) {
    await rm(directories.pop() ?? '', { recursive: true, force: true });
  }
});

const custom = {
  baseURL: 'https://llm.example/v1',
  models: ['alpha', 'beta'],
  selectedModel: 'beta',
  imageModels: ['beta'],
};

describe('buildOpencodeConfig', () => {
  it('generates the siqraft agent, three tool layers and the custom provider', () => {
    const config = buildOpencodeConfig({
      custom,
      websearch: { enabled: true },
      providerApiKey: 'sk-should-not-be-written',
    });

    expect(config['default_agent']).toBe(SIQRAFT_AGENT_ID);
    expect(config['plugins']).toEqual([
      '-opencode.tool.*',
      '-opencode.command',
      '-opencode.goal',
      'opencode.tool.webfetch',
      'opencode.tool.websearch',
      'opencode.tool.skill',
    ]);
    expect(config['permissions']).toEqual(
      expect.arrayContaining([
        { action: '*', resource: '*', effect: 'deny' },
        { action: 'siqraft_*', resource: '*', effect: 'allow' },
        { action: 'skill', resource: '*', effect: 'allow' },
      ]),
    );
    expect(config['policies']).toEqual([
      { action: 'tool.use', resource: '*', effect: 'deny' },
      { action: 'tool.use', resource: 'siqraft_*', effect: 'allow' },
      { action: 'tool.use', resource: 'webfetch:*', effect: 'allow' },
      { action: 'tool.use', resource: 'websearch:*', effect: 'allow' },
      { action: 'tool.use', resource: 'skill:*', effect: 'allow' },
    ]);
    expect(config['websearch']).toEqual({ provider: 'exa' });
    expect(config['model']).toBe('siqraft/beta');
    expect(config['providers']).toEqual({
      siqraft: {
        name: 'Свой API',
        package: '@opencode/ai/providers/openai-compatible',
        env: [SIQRAFT_PROVIDER_KEY_ENV],
        settings: { baseURL: custom.baseURL },
        models: {
          alpha: { capabilities: { tools: true, input: ['text'], output: ['text'] } },
          beta: { capabilities: { tools: true, input: ['text', 'image'], output: ['text'] } },
        },
      },
    });

    const text = JSON.stringify(config);
    expect(text).not.toContain('sk-should-not-be-written');
    expect(text).not.toContain('providerApiKey');
    expect(text).not.toContain('opencodeApiKey');
  });

  it('tells the agent to use the attachment path from the hint (X26)', () => {
    expect(SIQRAFT_AGENT_SYSTEM).toContain('вложения');
    expect(SIQRAFT_AGENT_SYSTEM).toContain('media_add');
  });

  it('keeps images off for custom models without the flag', () => {
    const config = buildOpencodeConfig({
      custom: { baseURL: 'https://llm.example/v1', models: ['plain'] },
      websearch: { enabled: false },
    });
    const json = JSON.stringify(config);
    expect(json).toContain(
      '"plain":{"capabilities":{"tools":true,"input":["text"],"output":["text"]}}',
    );
    expect(json).not.toContain('"image"');
  });

  it('turns web search off and omits the provider without settings', () => {
    const config = buildOpencodeConfig({ websearch: { enabled: false } });
    expect(config['websearch']).toEqual({ enabled: false });
    expect(config['providers']).toBeUndefined();
    expect(config['model']).toBeUndefined();
  });
});

describe('writeOpencodeConfig', () => {
  it('writes the config and the code-defined skills under agent/config', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'siqraft-config-'));
    directories.push(dataDir);

    const file = await writeOpencodeConfig(dataDir, {
      custom,
      websearch: { enabled: true },
    });

    expect(file).toBe(join(dataDir, 'agent', 'config', 'opencode.jsonc'));
    const parsed = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    expect(parsed['default_agent']).toBe(SIQRAFT_AGENT_ID);
    const skills = join(dataDir, 'agent', 'config', 'skills');
    expect((await stat(skills)).isDirectory()).toBe(true);
    expect(await readFile(join(skills, 'build-package', 'SKILL.md'), 'utf8')).toContain(
      'name: build-package',
    );
  });

  it('removes a skill directory that is no longer in the set', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'siqraft-config-'));
    directories.push(dataDir);
    const stale = join(dataDir, 'agent', 'config', 'skills', 'old-skill');
    await mkdir(stale, { recursive: true });

    await writeOpencodeConfig(dataDir, { websearch: { enabled: true } });

    await expect(stat(stale)).rejects.toThrow();
  });
});
