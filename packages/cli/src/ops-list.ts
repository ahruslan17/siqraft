import { coreRegistry } from '@siqraft/core';
import { z } from 'zod';

/** One public operation with a JSON Schema for its transport parameters. */
export interface OpDescription {
  readonly name: string;
  readonly description: string;
  readonly params: unknown;
}

const MEDIA_PATH_SCHEMA = {
  type: 'string',
  description: 'Path to a media file; the CLI reads it and passes the bytes to `media.add`.',
} as const;

/**
 * Builds the operation list from the core registry. `media.add` is the only op
 * whose core schema carries binary data, so its JSON form shows `path` instead.
 */
export function listOps(): OpDescription[] {
  return coreRegistry.list().map((def) => ({
    name: def.name,
    description: def.description,
    params: transportSchema(def.name, z.toJSONSchema(def.params, { unrepresentable: 'any' })),
  }));
}

function transportSchema(name: string, schema: unknown): unknown {
  if (name !== 'media.add' || typeof schema !== 'object' || schema === null) {
    return schema;
  }

  const object = schema as {
    properties?: Record<string, unknown>;
    required?: string[];
  };
  if (object.properties === undefined) {
    return schema;
  }

  const properties = { ...object.properties };
  delete properties['data'];
  return {
    ...object,
    properties: { ...properties, path: MEDIA_PATH_SCHEMA },
    required: (object.required ?? []).map((key) => (key === 'data' ? 'path' : key)),
  };
}

export function formatOps(ops: readonly OpDescription[]): string {
  return ops
    .map((op) => `${op.name} — ${op.description}\n  ${JSON.stringify(op.params)}`)
    .join('\n\n');
}
