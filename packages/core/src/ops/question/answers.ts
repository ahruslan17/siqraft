import { z } from 'zod';

import { NodeRefSchema } from '../../model/schemas.js';
import { OpError } from '../errors.js';
import { requireNode } from '../refs.js';
import { defineOp } from '../types.js';
import { replaceQuestion } from './helpers.js';

function nonEmptyAnswers(answers: readonly string[]): string[] {
  return answers.filter((answer) => answer !== '');
}

export const questionSetAnswersOp = defineOp({
  name: 'question.setAnswers',
  description:
    'Replace the right answers and, when given, the wrong answers. Empty ' +
    'strings are dropped; at least one right answer is required. ' +
    'Errors: op.invalidParams, op.rightRequired, node.notFound, node.wrongKind.',
  params: z.strictObject({
    question: NodeRefSchema,
    right: z.array(z.string()),
    wrong: z.array(z.string()).optional(),
  }),
  apply(pkg, params) {
    const question = requireNode(pkg, params.question, 'question');
    const right = nonEmptyAnswers(params.right);
    if (right.length === 0) {
      throw new OpError('op.rightRequired', 'At least one right answer is required', 'right');
    }
    const wrong = params.wrong === undefined ? question.node.wrong : nonEmptyAnswers(params.wrong);

    return replaceQuestion(pkg, question, { ...question.node, right, wrong });
  },
});
