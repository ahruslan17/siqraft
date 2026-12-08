import { createIdGenerator, type NodeId, type Package } from '@siqraft/core';

/**
 * Id generator that continues after the ids produced while reading a package.
 * `createIdGenerator()` starts at `n1`, so a fresh one would collide with the
 * ids that `readPackage` already assigned.
 */
export function idGeneratorAfter(pkg: Package): () => NodeId {
  let counter = maxId(pkg);

  return () => {
    counter += 1;
    return `n${counter}`;
  };
}

export function emptyIdGenerator(): () => NodeId {
  return createIdGenerator();
}

function maxId(pkg: Package): number {
  let max = 0;

  const visit = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) {
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item);
      }
      return;
    }
    const record = value as Record<string, unknown>;
    const id = record['id'];
    if (typeof id === 'string') {
      const match = /^n(\d+)$/.exec(id);
      if (match !== null && match[1] !== undefined) {
        max = Math.max(max, Number.parseInt(match[1], 10));
      }
    }
    for (const [key, item] of Object.entries(record)) {
      // Media entries and ZIP records are not model nodes and carry no ids.
      if (key !== 'media' && key !== 'unknownEntries') {
        visit(item);
      }
    }
  };

  visit(pkg);
  return max;
}
