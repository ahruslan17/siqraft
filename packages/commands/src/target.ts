import { parsePath, walk, type NodeRef, type Package } from '@siqraft/core';

import { CommandError } from './errors.js';

/** A node id is only meaningful while the same document stays open. */
export function idSessionOnly(command: string): CommandError {
  return new CommandError(
    'ref.idSessionOnly',
    'Node ids are session-only: a `.siq` file is read again for every CLI call.',
    {
      hint: 'In file mode address a node by path (`r1.t2.q3`).',
      see: `siqraft help ${command}`,
    },
  );
}

/** Fills in `final` as the final round and turns `#n42` into an id reference. */
export function commandNodeRef(
  pkg: Package,
  ref: string,
  idsAcrossCalls = true,
  command = 'show',
): NodeRef {
  if (ref.startsWith('#')) {
    if (!idsAcrossCalls) {
      throw idSessionOnly(command);
    }
    return { id: ref.slice(1) };
  }
  const finalPath = finalRoundPath(pkg);
  if (ref === 'final') {
    if (finalPath === undefined) {
      throw nodeNotFound(pkg, ref);
    }
    return { path: finalPath };
  }
  if (ref.startsWith('final.')) {
    if (finalPath === undefined) {
      throw nodeNotFound(pkg, ref);
    }
    return { path: `${finalPath}${ref.slice('final'.length)}` };
  }
  return { path: ref };
}

export function finalRoundPath(pkg: Package): string | undefined {
  const index = pkg.rounds.findIndex((round) => round.type === 'final');
  return index === -1 ? undefined : `r${index + 1}`;
}

/** Every address a user could type: document paths plus `final` and node ids. */
export function knownPaths(pkg: Package): string[] {
  const paths: string[] = [];
  walk(pkg, (node) => {
    if (node.path !== '') {
      paths.push(node.path);
    }
  });
  const finalPath = finalRoundPath(pkg);
  if (finalPath !== undefined) {
    paths.push('final');
  }
  return paths;
}

/** Closest existing paths, used when a reference is not found (INV-K3). */
export function nearestPaths(pkg: Package, ref: string, limit = 3): string[] {
  const needle = ref.toLowerCase();
  const scored = knownPaths(pkg).map((path) => ({
    path,
    distance: editDistance(needle, path.toLowerCase()),
  }));
  scored.sort((left, right) =>
    left.distance === right.distance
      ? left.path.localeCompare(right.path)
      : left.distance - right.distance,
  );
  return scored
    .filter((entry) => entry.distance <= Math.max(3, Math.ceil(needle.length / 2)))
    .slice(0, limit)
    .map((entry) => entry.path);
}

export function nodeNotFound(pkg: Package, ref: string, see = 'siqraft help show'): CommandError {
  const nearby = nearestPaths(pkg, ref);
  const suffix = nearby.length === 0 ? '' : ` Did you mean: ${nearby.join(', ')}?`;
  return new CommandError('node.notFound', `Node not found: ${ref}.${suffix}`, {
    hint:
      nearby.length === 0
        ? 'Run `siqraft tree` to list the existing paths.'
        : `Nearest existing paths: ${nearby.join(', ')}.`,
    see,
    nearby,
  });
}

/** True when a plain path string is syntactically valid, including `final`. */
export function isKnownPathShape(pkg: Package, path: string): boolean {
  if (path === 'final' || path.startsWith('final.')) {
    return finalRoundPath(pkg) !== undefined;
  }
  try {
    parsePath(path);
    return true;
  } catch {
    return false;
  }
}

function editDistance(left: string, right: string): number {
  const rows = left.length + 1;
  const columns = right.length + 1;
  let previous = Array.from({ length: columns }, (_, index) => index);

  for (let row = 1; row < rows; row += 1) {
    const current = new Array<number>(columns);
    current[0] = row;
    for (let column = 1; column < columns; column += 1) {
      const substitution = previous[column - 1] ?? 0;
      const insertion = current[column - 1] ?? 0;
      const deletion = previous[column] ?? 0;
      current[column] =
        left[row - 1] === right[column - 1]
          ? substitution
          : Math.min(substitution, insertion, deletion) + 1;
    }
    previous = current;
  }

  return previous[columns - 1] ?? 0;
}
