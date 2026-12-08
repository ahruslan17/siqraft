import { mediaListQuery } from './media-list.js';
import { nodeGetQuery } from './node-get.js';
import { packageInfoQuery } from './package-info.js';
import { createQueryRegistry, toAnyQuery } from './registry.js';
import { searchQuery } from './search.js';
import { statsQuery } from './stats.js';
import { treeQuery } from './tree.js';

export * from './helpers.js';
export * from './media-list.js';
export * from './node-get.js';
export * from './package-info.js';
export * from './registry.js';
export * from './search.js';
export * from './stats.js';
export * from './tree.js';

/** Every read-only query exposed by the core package. */
export const coreQueries = createQueryRegistry([
  toAnyQuery(packageInfoQuery),
  toAnyQuery(treeQuery),
  toAnyQuery(nodeGetQuery),
  toAnyQuery(searchQuery),
  toAnyQuery(mediaListQuery),
  toAnyQuery(statsQuery),
]);
