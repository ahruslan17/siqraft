import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createTestPackage } from '../model/test-fixtures.js';
import { OpError } from './errors.js';
import { coreRegistry, createRegistry } from './registry.js';
import { createOpContext } from './test-utils.js';
import { defineOp } from './types.js';

function expectOpError(fn: () => unknown, code: string): void {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(OpError);
    expect((error as OpError).code).toBe(code);
    return;
  }
  throw new Error(`Expected OpError ${code}`);
}

describe('registry', () => {
  it('lists public ops and hides internal ones by default', () => {
    const publicNames = coreRegistry.list().map((def) => def.name);
    const allNames = coreRegistry.list({ includeInternal: true }).map((def) => def.name);

    expect(publicNames).toContain('round.add');
    expect(publicNames).toContain('batch');
    expect(publicNames.every((name) => !name.startsWith('_'))).toBe(true);
    expect(allNames).toContain('_round.insert');
    expect(allNames.length).toBeGreaterThan(publicNames.length);
  });

  it('returns definitions by name', () => {
    expect(coreRegistry.get('round.add')?.name).toBe('round.add');
    expect(coreRegistry.get('_round.insert')?.internal).toBe(true);
    expect(coreRegistry.get('missing')).toBeUndefined();
  });

  it('rejects unknown operations', () => {
    expectOpError(
      () =>
        coreRegistry.apply(createTestPackage(), { op: 'missing', params: {} }, createOpContext()),
      'op.unknown',
    );
  });

  it('rejects invalid params with a path', () => {
    let error: unknown;
    try {
      coreRegistry.apply(
        createTestPackage(),
        { op: 'round.add', params: { name: 42 } },
        createOpContext(),
      );
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(OpError);
    expect((error as OpError).code).toBe('op.invalidParams');
    expect((error as OpError).path).toBe('name');
  });

  it('rejects extra params because schemas are strict', () => {
    expectOpError(
      () =>
        coreRegistry.apply(
          createTestPackage(),
          { op: 'round.add', params: { name: 'x', extra: true } },
          createOpContext(),
        ),
      'op.invalidParams',
    );
  });

  it('defineOp returns the same object', () => {
    const def = defineOp({
      name: 'test.noop',
      description: 'Does nothing.',
      params: z.strictObject({}),
      apply(pkg) {
        return { pkg, inverse: { op: 'test.noop', params: {} }, changed: [] };
      },
    });

    expect(def.name).toBe('test.noop');
  });

  it('rejects duplicate operation names', () => {
    const def = defineOp({
      name: 'test.dup',
      description: 'Does nothing.',
      params: z.strictObject({}),
      apply(pkg) {
        return { pkg, inverse: { op: 'test.dup', params: {} }, changed: [] };
      },
    });

    expect(() => createRegistry([def, def])).toThrowError('Duplicate operation name: test.dup');
  });

  it('builds a registry from exactly the provided definitions', () => {
    const custom = defineOp({
      name: 'test.custom',
      description: 'Custom op.',
      params: z.strictObject({}),
      apply(pkg) {
        return { pkg, inverse: { op: 'test.custom', params: {} }, changed: [] };
      },
    });
    const registry = createRegistry([custom]);

    expect(registry.list().map((def) => def.name)).toEqual(['test.custom']);
    expect(registry.get('batch')).toBeUndefined();
  });
});
