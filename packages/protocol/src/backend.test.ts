import type { Issue } from '@siqraft/core';
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { Backend } from './backend.js';
import type { EventHandlers, EventName, EventParams } from './events.js';
import { EVENTS } from './events.js';
import type { MethodName, MethodParams, MethodResult } from './methods.js';

type ExpectedBackend = {
  readonly [M in MethodName]: (params: MethodParams<M>) => Promise<MethodResult<M>>;
};

describe('Backend', () => {
  it('has exactly one callable per METHODS entry', () => {
    expectTypeOf<keyof Backend>().toEqualTypeOf<MethodName>();
  });

  it('maps every method to its schema-derived signature', () => {
    expectTypeOf<Backend>().toEqualTypeOf<ExpectedBackend>();
  });

  it('uses core types for shared payloads', () => {
    expectTypeOf<MethodResult<'doc.validate'>>().toEqualTypeOf<Issue[]>();
    expectTypeOf<MethodParams<'doc.new'>>().toEqualTypeOf<{
      name?: string | undefined;
      language?: string | undefined;
    }>();
    expectTypeOf<MethodResult<'doc.undo'>>().toEqualTypeOf<{ seq: number } | null>();
    expectTypeOf<Parameters<Backend['doc.snapshot']>[0]>().toEqualTypeOf<{ docId: string }>();
    expectTypeOf<Parameters<Backend['doc.snapshot']>[0]>().not.toEqualTypeOf<{ docId: number }>();
  });

  it('derives event handlers from EVENTS', () => {
    expectTypeOf<keyof EventHandlers>().toEqualTypeOf<EventName>();
    expectTypeOf<EventHandlers['doc.changed']>().toEqualTypeOf<
      (params: EventParams<'doc.changed'>) => void
    >();
    expect(Object.keys(EVENTS).sort()).toEqual([
      'agent.models',
      'agent.permission',
      'agent.update',
      'doc.autosave',
      'doc.changed',
      'doc.saved',
    ]);
  });
});
