import { z } from 'zod';

import { NodeRefSchema } from '../../model/schemas.js';
import { CONTENT_TYPES, PLACEMENTS, defaultPlacement } from '../../model/types.js';
import type { ContentItem, Package } from '../../model/types.js';
import { OpError } from '../errors.js';
import { requireNode } from '../refs.js';
import { replaceAt } from '../mutate.js';
import { defineOp } from '../types.js';
import { contentParam, hasMedia, mediaCategory, replaceParam, replaceQuestion } from './helpers.js';

const HTTP_URL = /^https?:\/\//iu;

const ContentItemInputSchema = z.strictObject({
  type: z.enum(CONTENT_TYPES),
  value: z.string(),
  placement: z.enum(PLACEMENTS).optional(),
  durationMs: z.number().int().min(0).optional(),
  waitForFinish: z.boolean().optional(),
  /** Required to keep an `http(s)` URL instead of treating `value` as a media name. */
  external: z.literal(true).optional(),
});

type ContentItemInput = z.infer<typeof ContentItemInputSchema>;

/**
 * Turns an input item into a model item. Non-text values are media names by
 * default (`isRef: true`) and must exist in the package; an explicit
 * `external: true` keeps an `http(s)` URL instead (content-xml.md §5).
 */
function buildContentItem(pkg: Package, input: ContentItemInput, path: string): ContentItem {
  const base = {
    type: input.type,
    value: input.value,
    placement: input.placement ?? defaultPlacement(input.type),
    durationMs: input.durationMs ?? 0,
    waitForFinish: input.waitForFinish ?? true,
  };

  if (input.type === 'text') {
    if (input.external === true) {
      throw new OpError('op.paramNotAllowed', 'Text items cannot be external links', path);
    }
    return { ...base, isRef: false };
  }

  const category = mediaCategory(input.type);
  if (category === undefined) {
    throw new OpError('op.paramNotAllowed', `Unsupported content type: ${input.type}`, path);
  }

  if (input.external === true) {
    if (!HTTP_URL.test(input.value)) {
      throw new OpError('op.paramNotAllowed', '`external: true` requires an http(s) value', path);
    }
    return { ...base, isRef: false };
  }

  if (HTTP_URL.test(input.value)) {
    throw new OpError('op.paramNotAllowed', 'External links require `external: true`', path);
  }

  if (!hasMedia(pkg, category, input.value)) {
    throw new OpError('media.notFound', `Media file not found: ${input.value}`, path);
  }

  return { ...base, isRef: true };
}

/**
 * Tells whether an input item refers to the same stored item: the same type and
 * value, and the same link kind (media reference vs external link). Text items
 * never carry a link, so only `type` and `value` matter for them.
 */
function matchesStoredItem(item: ContentItem, input: ContentItemInput): boolean {
  if (item.type !== input.type || item.value !== input.value) {
    return false;
  }
  if (item.type === 'text') {
    return input.external !== true;
  }
  return item.isRef === (input.external !== true);
}

/**
 * Reuses a stored item the UI sent back unchanged instead of validating it again.
 * The UI submits the whole list on every edit, so a file missing from the package
 * would otherwise block removing or reordering unrelated items.
 */
function retainedItem(
  stored: readonly ContentItem[],
  input: ContentItemInput,
): ContentItem | undefined {
  const item = stored.find((candidate) => matchesStoredItem(candidate, input));
  if (item === undefined) {
    return undefined;
  }
  return {
    ...item,
    placement: input.placement ?? item.placement,
    durationMs: input.durationMs ?? item.durationMs,
    waitForFinish: input.waitForFinish ?? item.waitForFinish,
  };
}

function contentOp(name: string, paramName: 'question' | 'answer', description: string) {
  return defineOp({
    name,
    description,
    params: z.strictObject({
      question: NodeRefSchema,
      items: z.array(ContentItemInputSchema),
    }),
    apply(pkg, params) {
      const question = requireNode(pkg, params.question, 'question');
      const current = question.node.params.find((candidate) => candidate.name === paramName);
      const stored = current?.kind === 'content' ? current.items : [];
      const items = params.items.map(
        (input, index) =>
          retainedItem(stored, input) ?? buildContentItem(pkg, input, `items.${index}`),
      );
      const value = items.length === 0 ? null : contentParam(paramName, items);
      return replaceQuestion(pkg, question, {
        ...question.node,
        params: replaceParam(question.node.params, paramName, value),
      });
    },
  });
}

export const questionSetContentOp = contentOp(
  'question.setContent',
  'question',
  'Replace the question body (`question` content parameter). An empty list removes it. ' +
    'Errors: op.invalidParams, op.paramNotAllowed, media.notFound, node.notFound, node.wrongKind.',
);

export const questionSetAnswerContentOp = contentOp(
  'question.setAnswerContent',
  'answer',
  'Replace the content shown after the answer (`answer` content parameter). ' +
    'An empty list removes it. ' +
    'Errors: op.invalidParams, op.paramNotAllowed, media.notFound, node.notFound, node.wrongKind.',
);

export const contentSetTextOp = defineOp({
  name: 'content.setText',
  description:
    'Replace the text of one text item inside the `question` or `answer` content parameter. ' +
    'Errors: op.invalidParams, param.notFound, param.notContent, item.notText, ' +
    'index.outOfRange, node.notFound, node.wrongKind.',
  params: z.strictObject({
    question: NodeRefSchema,
    param: z.enum(['question', 'answer']),
    index: z.number().int().min(0),
    text: z.string(),
  }),
  apply(pkg, params) {
    const question = requireNode(pkg, params.question, 'question');
    const param = question.node.params.find((candidate) => candidate.name === params.param);
    if (param === undefined) {
      throw new OpError('param.notFound', `Parameter not found: ${params.param}`, params.param);
    }
    if (param.kind !== 'content') {
      throw new OpError(
        'param.notContent',
        `Parameter is not content: ${params.param}`,
        params.param,
      );
    }
    const item = param.items[params.index];
    if (item === undefined) {
      throw new OpError(
        'index.outOfRange',
        `Item index ${params.index} is outside 0..${param.items.length - 1}`,
      );
    }
    if (item.type !== 'text') {
      throw new OpError('item.notText', `Item ${params.index} is not a text item`, params.param);
    }

    const items = replaceAt(param.items, params.index, { ...item, value: params.text });
    return replaceQuestion(pkg, question, {
      ...question.node,
      params: replaceParam(question.node.params, params.param, { ...param, items }),
    });
  },
});
