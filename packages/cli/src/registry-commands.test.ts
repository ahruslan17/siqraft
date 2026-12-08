import { fileURLToPath } from 'node:url';

import { createCommandRegistry, defineCommand, toAnyCommand } from '@siqraft/commands';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { runCli } from './cli.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/si/test.siq', import.meta.url));

const demoCommand = defineCommand({
  name: ['demo', 'do'],
  summary: 'Demo command used to test the generic registry builder.',
  params: z.strictObject({
    name: z.string().min(1),
    count: z.number().int().optional(),
    tags: z.array(z.string()).optional(),
  }),
  examples: [{ cli: 'siqraft demo do x', description: 'Demo.' }],
  mutates: false,
  cli: {
    positionals: [{ key: 'name', description: 'demo name', required: true }],
    options: [
      { key: 'count', flags: '--count <n>', description: 'a number' },
      { key: 'tags', flags: '--tag <value>', description: 'repeatable tag', repeatable: true },
    ],
  },
  run(_backend, params) {
    return { kind: 'read', data: params };
  },
});

const demoRegistry = createCommandRegistry([toAnyCommand(demoCommand)]);

interface Captured {
  readonly code: number;
  readonly stdout: string;
}

async function run(argv: readonly string[]): Promise<Captured> {
  const chunks: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  process.exitCode = 0;
  try {
    const code = await runCli(['node', 'siqraft', ...argv], demoRegistry);
    return { code, stdout: chunks.join('') };
  } finally {
    spy.mockRestore();
  }
}

afterEach(() => {
  process.exitCode = 0;
});

describe('generic registry CLI builder', () => {
  it('exposes a registry-only noun/verb command with coerced and repeated flags', async () => {
    const result = await run([
      'demo',
      'do',
      'alpha',
      '--count',
      '3',
      '--tag',
      'x',
      '--tag',
      'y',
      '--file',
      FIXTURE,
      '--json',
    ]);

    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      name: 'alpha',
      count: 3,
      tags: ['x', 'y'],
    });
  });

  it('reports an invalid flag type with code, hint and see', async () => {
    const result = await run([
      'demo',
      'do',
      'alpha',
      '--count',
      'nope',
      '--file',
      FIXTURE,
      '--json',
    ]);

    expect(result.code).toBe(2);
    const body = JSON.parse(result.stdout) as {
      error: { code: string; hint: string; see: string };
    };
    expect(body.error.code).toBe('args.count');
    expect(body.error.hint).toContain('siqraft help demo do');
    expect(body.error.see).toBe('siqraft help demo do');
  });
});
