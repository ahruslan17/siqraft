import { describe, expect, it } from 'vitest';

import { createIdGenerator } from './ids.js';

describe('createIdGenerator', () => {
  it('produces sequential ids starting at n1', () => {
    const nextId = createIdGenerator();
    expect([nextId(), nextId(), nextId()]).toEqual(['n1', 'n2', 'n3']);
  });

  it('keeps generators independent', () => {
    const first = createIdGenerator();
    const second = createIdGenerator();

    expect(first()).toBe('n1');
    expect(first()).toBe('n2');
    expect(second()).toBe('n1');
    expect(second()).toBe('n2');
    expect(first()).toBe('n3');
  });

  it('never repeats an id within one generator', () => {
    const nextId = createIdGenerator();
    const ids = new Set(Array.from({ length: 1_000 }, () => nextId()));
    expect(ids.size).toBe(1_000);
  });
});
