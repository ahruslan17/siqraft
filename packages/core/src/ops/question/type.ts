import { z } from 'zod';

import { NodeRefSchema } from '../../model/schemas.js';
import { QUESTION_TYPES } from '../../model/types.js';
import type { Question } from '../../model/types.js';
import { OpError } from '../errors.js';
import { requireNode } from '../refs.js';
import { defineOp } from '../types.js';
import {
  contentParam,
  numberSetParam,
  removeParams,
  replaceParam,
  replaceQuestion,
  simpleParam,
  textItem,
} from './helpers.js';

/**
 * Parameter names that only make sense for certain question types
 * (content-xml.md §4). `setType` drops those of the previous type, and
 * `setTypeParams` refuses to write them for a type that does not use them.
 */
const SECRET_TYPES: ReadonlySet<string> = new Set([
  'secret',
  'secretPublicPrice',
  'secretNoQuestion',
]);
const THEME_TYPES: ReadonlySet<string> = new Set(['secret', 'secretPublicPrice']);
const STAKE_VISIBILITY_TYPES: ReadonlySet<string> = new Set(['stake', 'stakeAll']);
const COMPLETION_MODE_TYPES: ReadonlySet<string> = new Set(['forAll']);

const TYPE_PARAMS_BY_TYPE: Readonly<Record<string, readonly string[]>> = {
  secret: ['theme', 'price', 'selectionMode'],
  secretPublicPrice: ['theme', 'price', 'selectionMode'],
  secretNoQuestion: ['price', 'selectionMode'],
  forAll: ['completionMode'],
  stake: ['stakeVisibility'],
  stakeAll: ['stakeVisibility'],
};

const SELECTION_MODES = ['any', 'highest', 'allPossible', 'exceptCurrent'] as const;
const STAKE_VISIBILITIES = ['visible', 'hidden'] as const;
const ANSWER_TYPES = ['text', 'number', 'point', 'select'] as const;

/** Every parameter name whose presence depends on the question type. */
const TYPE_SPECIFIC_PARAMS = [
  'theme',
  'price',
  'selectionMode',
  'completionMode',
  'stakeVisibility',
] as const;

const NumberSetInputSchema = z.strictObject({
  minimum: z.number().int(),
  maximum: z.number().int(),
  step: z.number().int(),
});

function disallowParam(name: string, type: string): never {
  throw new OpError(
    'op.paramNotAllowed',
    `Parameter "${name}" is not allowed for question type "${type}"`,
    name,
  );
}

function assertType(question: Question, allowed: ReadonlySet<string>, name: string): void {
  if (!allowed.has(question.type)) {
    disallowParam(name, question.type);
  }
}

export const questionSetPriceOp = defineOp({
  name: 'question.setPrice',
  description:
    'Set the question price. The price is the cost shown on the board; -1 marks an ' +
    'empty table cell. Errors: op.invalidParams, node.notFound, node.wrongKind.',
  params: z.strictObject({
    question: NodeRefSchema,
    price: z.number().int().min(-1),
  }),
  apply(pkg, params) {
    const question = requireNode(pkg, params.question, 'question');
    return replaceQuestion(pkg, question, { ...question.node, price: params.price });
  },
});

export const questionSetTypeOp = defineOp({
  name: 'question.setType',
  description:
    'Set a question type. Type-specific parameters that the new type does not use ' +
    'are removed; the inverse restores the whole question. ' +
    'Errors: op.invalidParams, node.notFound, node.wrongKind.',
  params: z.strictObject({
    question: NodeRefSchema,
    type: z.enum(QUESTION_TYPES),
  }),
  apply(pkg, params) {
    const question = requireNode(pkg, params.question, 'question');
    const previous = question.node;
    const allowed = new Set(TYPE_PARAMS_BY_TYPE[params.type] ?? []);
    const obsolete = new Set(TYPE_SPECIFIC_PARAMS.filter((name) => !allowed.has(name)));
    return replaceQuestion(pkg, question, {
      ...previous,
      type: params.type,
      params: removeParams(previous.params, obsolete),
    });
  },
});

export const questionSetTypeParamsOp = defineOp({
  name: 'question.setTypeParams',
  description:
    'Set type-specific question parameters: `theme`, `price` (number set), ' +
    '`selectionMode`, `completionMode`, `stakeVisibility`. Each parameter is ' +
    'allowed only for its question types (content-xml.md §4); null removes ' +
    '`completionMode` or `stakeVisibility`. ' +
    'Errors: op.invalidParams, op.paramNotAllowed, node.notFound, node.wrongKind.',
  params: z.strictObject({
    question: NodeRefSchema,
    theme: z.string().optional(),
    price: NumberSetInputSchema.optional(),
    selectionMode: z.enum(SELECTION_MODES).optional(),
    completionMode: z.literal('firstCorrect').nullable().optional(),
    stakeVisibility: z.enum(STAKE_VISIBILITIES).nullable().optional(),
  }),
  apply(pkg, params) {
    const question = requireNode(pkg, params.question, 'question');
    const current = question.node;

    // Removing a parameter (null) is always safe; writing a value is not.
    if (params.theme !== undefined) {
      assertType(current, THEME_TYPES, 'theme');
    }
    if (params.price !== undefined) {
      assertType(current, SECRET_TYPES, 'price');
    }
    if (params.selectionMode !== undefined) {
      assertType(current, SECRET_TYPES, 'selectionMode');
    }
    if (params.completionMode !== undefined && params.completionMode !== null) {
      assertType(current, COMPLETION_MODE_TYPES, 'completionMode');
    }
    if (params.stakeVisibility !== undefined && params.stakeVisibility !== null) {
      assertType(current, STAKE_VISIBILITY_TYPES, 'stakeVisibility');
    }

    let nextParams = current.params;
    if (params.theme !== undefined) {
      nextParams = replaceParam(nextParams, 'theme', simpleParam('theme', params.theme));
    }
    if (params.price !== undefined) {
      nextParams = replaceParam(
        nextParams,
        'price',
        numberSetParam('price', params.price.minimum, params.price.maximum, params.price.step),
      );
    }
    if (params.selectionMode !== undefined) {
      nextParams = replaceParam(
        nextParams,
        'selectionMode',
        simpleParam('selectionMode', params.selectionMode),
      );
    }
    if (params.completionMode !== undefined) {
      nextParams = replaceParam(
        nextParams,
        'completionMode',
        params.completionMode === null
          ? null
          : simpleParam('completionMode', params.completionMode),
      );
    }
    if (params.stakeVisibility !== undefined) {
      nextParams = replaceParam(
        nextParams,
        'stakeVisibility',
        params.stakeVisibility === null
          ? null
          : simpleParam('stakeVisibility', params.stakeVisibility),
      );
    }

    return replaceQuestion(pkg, question, { ...current, params: nextParams });
  },
});

/** Option labels follow SIQuester: A..Z, then A1, A2, … for further options. */
function optionLabel(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : `A${index - 25}`;
}

function answerOptionsParam(options: readonly string[]) {
  return {
    name: 'answerOptions',
    isRef: false,
    kind: 'group' as const,
    params: options.map((value, index) => contentParam(optionLabel(index), [textItem(value)])),
  };
}

export const questionSetAnswerTypeOp = defineOp({
  name: 'question.setAnswerType',
  description:
    'Set how the answer is entered: `number`, `point`, `select`, or ' +
    '`text`/null for the default text answer. `options` builds the labelled ' +
    '`select` choices, `deviation` sets the numeric tolerance. ' +
    'Errors: op.invalidParams, op.paramNotAllowed, node.notFound, node.wrongKind.',
  params: z.strictObject({
    question: NodeRefSchema,
    answerType: z.enum(ANSWER_TYPES).nullable(),
    options: z.array(z.string()).optional(),
    deviation: z.number().int().optional(),
  }),
  apply(pkg, params) {
    const question = requireNode(pkg, params.question, 'question');
    const current = question.node;
    const { answerType } = params;

    if (answerType === null) {
      if (params.options !== undefined || params.deviation !== undefined) {
        throw new OpError(
          'op.paramNotAllowed',
          '`options` and `deviation` cannot be set with a null answer type',
        );
      }
      return replaceQuestion(pkg, question, {
        ...current,
        params: removeParams(
          current.params,
          new Set(['answerType', 'answerOptions', 'answerDeviation']),
        ),
      });
    }

    if (params.options !== undefined && answerType !== 'select') {
      throw new OpError(
        'op.paramNotAllowed',
        '`options` is only allowed when the answer type is "select"',
        'options',
      );
    }
    if (params.deviation !== undefined && answerType !== 'number' && answerType !== 'point') {
      throw new OpError(
        'op.paramNotAllowed',
        '`deviation` is only allowed for "number" and "point" answer types',
        'deviation',
      );
    }

    // `text` is the default answer type, so it is represented by the absence of
    // the parameter (same as SIQuester), not by an explicit `answerType="text"`.
    let nextParams =
      answerType === 'text'
        ? current.params
        : replaceParam(current.params, 'answerType', simpleParam('answerType', answerType));

    switch (answerType) {
      case 'select':
        if (params.options !== undefined) {
          nextParams = replaceParam(
            nextParams,
            'answerOptions',
            params.options.length === 0 ? null : answerOptionsParam(params.options),
          );
        }
        nextParams = replaceParam(nextParams, 'answerDeviation', null);
        break;
      case 'number':
      case 'point':
        nextParams = replaceParam(nextParams, 'answerOptions', null);
        if (params.deviation !== undefined) {
          nextParams = replaceParam(
            nextParams,
            'answerDeviation',
            simpleParam('answerDeviation', String(params.deviation)),
          );
        }
        break;
      case 'text':
        nextParams = replaceParam(nextParams, 'answerType', null);
        nextParams = replaceParam(nextParams, 'answerOptions', null);
        nextParams = replaceParam(nextParams, 'answerDeviation', null);
        break;
    }

    return replaceQuestion(pkg, question, { ...current, params: nextParams });
  },
});
