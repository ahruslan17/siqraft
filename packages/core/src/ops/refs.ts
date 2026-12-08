import type { Package } from '../model/types.js';
import {
  InvalidPathError,
  resolveRef,
  type NodeKind,
  type NodeRef,
  type ResolvedNode,
} from '../model/refs.js';
import { OpError } from './errors.js';

type KindNode<K extends NodeKind> = Extract<ResolvedNode, { kind: K }>;

function refPath(ref: NodeRef): string {
  return 'id' in ref ? ref.id : ref.path;
}

/**
 * Resolves a node reference and checks its kind. A malformed path counts as a
 * missing node; a valid reference to another level is `node.wrongKind`.
 */
export function requireNode<K extends NodeKind>(pkg: Package, ref: NodeRef, kind: K): KindNode<K> {
  let node: ResolvedNode | undefined;

  try {
    node = resolveRef(pkg, ref);
  } catch (error) {
    if (error instanceof InvalidPathError) {
      throw new OpError('node.notFound', `Node not found: ${refPath(ref)}`, refPath(ref));
    }
    throw error;
  }

  if (node === undefined) {
    throw new OpError('node.notFound', `Node not found: ${refPath(ref)}`, refPath(ref));
  }

  if (node.kind !== kind) {
    throw new OpError(
      'node.wrongKind',
      `Expected a ${kind}, got ${node.kind}: ${refPath(ref)}`,
      node.path,
    );
  }

  return node as KindNode<K>;
}

export function nodeRef(node: { readonly id: string }): NodeRef {
  return { id: node.id };
}

/** Reads one index from a resolved node; the resolver guarantees it exists. */
export function nodeIndex(node: { readonly indices: readonly number[] }, position: number): number {
  const value = node.indices[position];
  if (value === undefined) {
    throw new OpError('node.notFound', 'Resolved node is missing its path index');
  }
  return value;
}

/** Validates an insertion index (0..length) and returns it. */
export function insertionIndex(index: number, length: number): number {
  if (index < 0 || index > length) {
    throw new OpError('index.outOfRange', `Insertion index ${index} is outside 0..${length}`);
  }
  return index;
}

/** Validates a final array index (0..length - 1) and returns it. */
export function existingIndex(index: number, length: number): number {
  if (index < 0 || index >= length) {
    throw new OpError('index.outOfRange', `Index ${index} is outside 0..${length - 1}`);
  }
  return index;
}
