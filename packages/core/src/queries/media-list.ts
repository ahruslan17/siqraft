import { z } from 'zod';

import { MEDIA_CATEGORIES, type MediaCategory } from '../container/index.js';
import { walk, type ContentItem, type Package } from '../model/index.js';
import { contentCategory, forEachContentItem } from './helpers.js';
import { defineQuery } from './registry.js';

const mediaListParams = z.strictObject({
  category: z.enum(MEDIA_CATEGORIES).optional(),
});

export type MediaListParams = z.infer<typeof mediaListParams>;

export interface MediaListItem {
  readonly category: MediaCategory;
  readonly name: string;
  readonly size: number;
  /** Canonical paths of every node that references the file, in document order. */
  readonly usedBy: string[];
}

function usageKey(category: MediaCategory, name: string): string {
  return `${category}\u0000${name}`;
}

/** Collects media references from question parameters and scripts plus the package logo. */
function collectUsage(pkg: Package): Map<string, Set<string>> {
  const usage = new Map<string, Set<string>>();

  const add = (category: MediaCategory, name: string, path: string): void => {
    const key = usageKey(category, name);
    const paths = usage.get(key);
    if (paths === undefined) {
      usage.set(key, new Set([path]));
    } else {
      paths.add(path);
    }
  };

  if (pkg.logo !== '') {
    add('Images', pkg.logo, '');
  }

  walk(pkg, (node) => {
    if (node.kind !== 'question') {
      return;
    }

    const visit = (item: ContentItem): void => {
      if (!item.isRef) {
        return;
      }

      const category = contentCategory(item.type);
      if (category !== undefined) {
        add(category, item.value, node.path);
      }
    };

    forEachContentItem(node.node.params, visit);
    for (const step of node.node.script ?? []) {
      forEachContentItem(step.params, visit);
    }
  });

  return usage;
}

export const mediaListQuery = defineQuery({
  name: 'media.list',
  description: 'List media files with sizes and the nodes that reference them',
  params: mediaListParams,
  run(pkg, { category: only }): MediaListItem[] {
    const usage = collectUsage(pkg);
    const result: MediaListItem[] = [];

    for (const category of MEDIA_CATEGORIES) {
      if (only !== undefined && category !== only) {
        continue;
      }

      for (const entry of pkg.media[category]) {
        result.push({
          category,
          name: entry.name,
          size: entry.size,
          usedBy: [...(usage.get(usageKey(category, entry.name)) ?? [])],
        });
      }
    }

    return result;
  },
});
