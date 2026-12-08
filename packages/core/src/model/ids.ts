import type { NodeId } from './types.js';

/**
 * Creates an id generator with its own counter in a closure. Two generators
 * never share state, so ids remain unique within one document only.
 */
export function createIdGenerator(): () => NodeId {
  let counter = 0;

  return () => {
    counter += 1;
    return `n${counter}`;
  };
}
