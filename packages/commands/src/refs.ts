import {
  walk,
  type CreatedRef,
  type MediaRef,
  type NodeId,
  type NodeRef,
  type Package,
} from '@siqraft/core';

/**
 * A node address with both parts the interfaces promise: the in-memory id and
 * the canonical document path. Operations return id-only refs, so the backend
 * expands them against the document.
 */
export interface NodeRefView {
  readonly id: NodeId;
  readonly path: string;
}

export type CreatedRefView = NodeRefView | MediaRef;

/** Maps node ids to canonical paths. The package itself maps to `""`. */
export function pathIndex(pkg: Package): Map<NodeId, string> {
  const index = new Map<NodeId, string>();
  walk(pkg, (node) => {
    index.set(node.node.id, node.path);
  });
  return index;
}

/**
 * Expands one op result ref. Paths of removed nodes come from the index built
 * before the operation; paths of created nodes come from the one after it.
 */
export function describeRef(ref: NodeRef, index: ReadonlyMap<NodeId, string>): NodeRefView {
  if ('path' in ref) {
    // Core ops return id-only refs; a path-only ref has no id to look up.
    return { id: '', path: ref.path };
  }
  return { id: ref.id, path: index.get(ref.id) ?? '' };
}

export function describeChanged(
  before: Package,
  after: Package,
  refs: readonly NodeRef[],
): NodeRefView[] {
  const index = new Map([...pathIndex(before), ...pathIndex(after)]);
  return refs.map((ref) => describeRef(ref, index));
}

/**
 * One entry per changed node. A command may build a batch of ops that touch
 * the same node (`question add` also sets answers), and consumers should not
 * have to collapse identical `{id, path}` pairs themselves.
 */
export function dedupeRefs(refs: readonly NodeRefView[]): NodeRefView[] {
  const seen = new Set<string>();
  const result: NodeRefView[] = [];
  for (const ref of refs) {
    const key = ref.id === '' ? `path:${ref.path}` : `id:${ref.id}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(ref);
  }
  return result;
}

export function describeCreated(
  created: CreatedRef | undefined,
  before: Package,
  after: Package,
): CreatedRefView | undefined {
  if (created === undefined) {
    return undefined;
  }
  if ('category' in created) {
    return created;
  }
  return describeRef(created, new Map([...pathIndex(before), ...pathIndex(after)]));
}
