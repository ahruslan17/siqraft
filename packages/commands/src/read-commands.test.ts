import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { FileBackend } from './backend.js';
import { commandRegistry } from './registry.js';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/si/test.siq', import.meta.url));

function backend(): FileBackend {
  return FileBackend.open({ file: FIXTURE });
}

async function run(id: string, params: unknown, withBackend = true): Promise<unknown> {
  const definition = commandRegistry.get(id);
  expect(definition, id).toBeDefined();
  return commandRegistry.run(definition!, withBackend ? backend() : undefined, params);
}

describe('read commands', () => {
  it('info returns package metadata', async () => {
    const result = (await run('info', {})) as { kind: 'read'; data: { name: string } };
    expect(result.kind).toBe('read');
    expect(result.data.name).toBe('test');
  });

  it('stats returns statistics', async () => {
    const result = (await run('stats', {})) as {
      kind: 'read';
      data: { questionTypes: unknown[] };
    };
    expect(result.kind).toBe('read');
    expect(result.data.questionTypes.length).toBeGreaterThan(0);
  });

  it('tree honours depth and under', async () => {
    const result = (await run('tree', { depth: 1 })) as {
      kind: 'read';
      data: { children: unknown[] };
    };
    expect(result.kind).toBe('read');
    expect(result.data.children).toHaveLength(1);

    const under = (await run('tree', { under: 'r1', depth: 2 })) as {
      kind: 'read';
      data: { path: string };
    };
    expect(under.data.path).toBe('r1');
  });

  it('show resolves paths', async () => {
    const result = (await run('show', { ref: 'r1.t1.q1' })) as {
      kind: 'read';
      data: { kind: string; path: string };
    };
    expect(result.kind).toBe('read');
    expect(result.data.kind).toBe('question');
    expect(result.data.path).toBe('r1.t1.q1');
  });

  it('search finds text', async () => {
    const result = (await run('search', { text: 'answer' })) as {
      kind: 'read';
      data: Array<{ path: string; field: string }>;
    };
    expect(result.kind).toBe('read');
    expect(result.data[0]).toMatchObject({ path: 'r1.t1.q1', field: 'answer' });
  });

  it('media list returns files', async () => {
    const result = (await run('media list', {})) as {
      kind: 'read';
      data: Array<{ category: string }>;
    };
    expect(result.kind).toBe('read');
    expect(result.data.length).toBeGreaterThan(0);
  });

  it('validate returns issues and can filter errors', async () => {
    const all = (await run('validate', {})) as {
      kind: 'issues';
      issues: Array<{ severity: string }>;
    };
    expect(all.kind).toBe('issues');
    expect(all.issues.length).toBeGreaterThan(0);

    const errors = (await run('validate', { level: 'error' })) as {
      kind: 'issues';
      issues: Array<{ severity: string }>;
    };
    expect(errors.issues.every((issue) => issue.severity === 'error')).toBe(true);
  });

  it('guide returns the shared guide text', async () => {
    const result = (await run('guide', {}, false)) as { kind: 'text'; text: string };
    expect(result.kind).toBe('text');
    expect(result.text).toContain('Siqraft package guide');
  });

  it('help lists commands and shows one schema', async () => {
    const list = (await run('help', {}, false)) as {
      kind: 'text';
      data: { commands: Array<{ name: string }> };
    };
    expect(list.data.commands.map((command) => command.name)).toContain('media list');

    const single = (await run('help', { command: 'tree' }, false)) as {
      kind: 'text';
      data: { name: string; examples: unknown[] };
    };
    expect(single.data.name).toBe('tree');
    expect(single.data.examples.length).toBeGreaterThan(0);
  });
});
