import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  coreRegistry,
  walk,
  type CreatedRef,
  type NodeId,
  type NodeRef,
  type OpCall,
  type OpContext,
  type Package,
} from '@siqraft/core';

/** One operation result in the transport-level `{ changed, created? }` shape. */
export interface OpTransportResult {
  readonly changed: readonly NodeRef[];
  readonly created?: CreatedRef;
}

export interface OpTransportOptions {
  /** Directory that relative media paths are resolved against. */
  readonly baseDir: string;
  /**
   * Ids for nodes created by these calls. A transaction passes one generator
   * for every step, so an id of a removed node is never reused inside a batch
   * and matches the live document's continuing sequence.
   */
  readonly newId?: () => NodeId;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Converts a transport-level call to the core registry shape. `media.add`
 * accepts a `path` instead of raw `data`; the file is read here.
 */
export function prepareOpCall(call: OpCall, options: OpTransportOptions): OpCall {
  if (call.op !== 'media.add' || !isRecord(call.params)) {
    return call;
  }

  const path = call.params['path'];
  if (typeof path !== 'string' || 'data' in call.params) {
    return call;
  }

  const data = new Uint8Array(readFileSync(resolve(options.baseDir, path)));
  const params = { ...call.params };
  delete params['path'];
  return { op: call.op, params: { ...params, data } };
}

export function prepareOpCalls(calls: readonly OpCall[], options: OpTransportOptions): OpCall[] {
  return calls.map((call) => prepareOpCall(call, options));
}

/**
 * Applies calls in memory. Nothing is written to disk here, so a failure in
 * the middle of a batch leaves the original file untouched.
 */
export function applyOpCalls(
  pkg: Package,
  calls: readonly OpCall[],
  options: OpTransportOptions,
): { readonly pkg: Package; readonly results: readonly OpTransportResult[] } {
  const prepared = prepareOpCalls(calls, options);
  const ctx: OpContext = { newId: options.newId ?? createPackageIdGenerator(pkg) };
  const results: OpTransportResult[] = [];
  let current = pkg;

  for (const call of prepared) {
    const result = coreRegistry.apply(current, call, ctx);
    current = result.pkg;
    results.push(
      result.created === undefined
        ? { changed: result.changed }
        : { changed: result.changed, created: result.created },
    );
  }

  return { pkg: current, results };
}

/** Generates ids above every numeric `n<number>` id already in the package. */
export function createPackageIdGenerator(pkg: Package): () => NodeId {
  let highest = 0;
  walk(pkg, (node) => {
    const match = /^n(\d+)$/u.exec(node.node.id);
    if (match !== null) {
      highest = Math.max(highest, Number(match[1]));
    }
  });

  return () => {
    highest += 1;
    return `n${highest}`;
  };
}
