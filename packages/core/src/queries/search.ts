import { z } from 'zod';

import { walk, type NodeId, type ResolvedNode } from '../model/index.js';
import { infoTexts, questionText } from './helpers.js';
import { defineQuery } from './registry.js';

export const SEARCH_FIELDS = ['question', 'answer', 'theme', 'comment'] as const;
export type SearchField = (typeof SEARCH_FIELDS)[number];

const searchParams = z.strictObject({
  text: z.string().min(1),
  in: z.array(z.enum(SEARCH_FIELDS)).optional(),
  /** Maximum number of matches; defaults to 50. */
  limit: z.number().int().positive().max(1000).optional(),
});

export type SearchParams = z.infer<typeof searchParams>;

export interface SearchMatch {
  readonly id: NodeId;
  readonly path: string;
  readonly field: SearchField;
  readonly snippet: string;
}

const DEFAULT_LIMIT = 50;
const SNIPPET_CONTEXT = 40;

/**
 * Case-insensitive search that treats `ё` and `е` as the same letter. Lower
 * casing keeps a one-to-one character mapping for the languages we support, so
 * an index found in the normalized text is valid in the original text.
 */
function normalizeForSearch(value: string): string {
  return value.toLowerCase().replace(/ё/gu, 'е');
}

function snippetFor(text: string, needle: string): string | undefined {
  const index = normalizeForSearch(text).indexOf(needle);
  if (index < 0) {
    return undefined;
  }

  const start = Math.max(0, index - SNIPPET_CONTEXT);
  const end = Math.min(text.length, index + needle.length + SNIPPET_CONTEXT);
  const body = text.slice(start, end).replace(/\s+/gu, ' ').trim();

  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}

function fieldTexts(node: ResolvedNode): Array<{ field: SearchField; text: string }> {
  const fields: Array<{ field: SearchField; text: string }> = [];

  switch (node.kind) {
    case 'package':
    case 'round':
      for (const text of infoTexts(node.node.info)) {
        fields.push({ field: 'comment', text });
      }
      break;
    case 'theme':
      if (node.node.name !== '') {
        fields.push({ field: 'theme', text: node.node.name });
      }
      for (const text of infoTexts(node.node.info)) {
        fields.push({ field: 'comment', text });
      }
      break;
    case 'question':
      fields.push({ field: 'question', text: questionText(node.node) });
      fields.push({ field: 'answer', text: [...node.node.right, ...node.node.wrong].join('\n') });
      for (const text of infoTexts(node.node.info)) {
        fields.push({ field: 'comment', text });
      }
      break;
  }

  return fields.filter((entry) => entry.text !== '');
}

export const searchQuery = defineQuery({
  name: 'search',
  description: 'Search question texts, answers, theme names and comments',
  params: searchParams,
  run(pkg, { text, in: requested, limit = DEFAULT_LIMIT }): SearchMatch[] {
    const enabled = new Set(requested ?? SEARCH_FIELDS);
    const needle = normalizeForSearch(text);
    const matches: SearchMatch[] = [];

    walk(pkg, (node) => {
      if (matches.length >= limit) {
        return;
      }

      for (const { field, text: value } of fieldTexts(node)) {
        if (!enabled.has(field)) {
          continue;
        }

        const snippet = snippetFor(value, needle);
        if (snippet === undefined) {
          continue;
        }

        matches.push({
          id: node.node.id,
          path: node.path,
          field,
          snippet,
        });

        if (matches.length >= limit) {
          return;
        }
      }
    });

    return matches;
  },
});
