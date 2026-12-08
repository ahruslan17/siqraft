import { z } from 'zod';

import { NodeRefSchema, QuestionSchema } from '../../model/schemas.js';
import { defineOp } from '../types.js';
import { nodeRef, requireNode } from '../refs.js';
import { withQuestion } from './helpers.js';

/**
 * Internal primitives for question content operations. They are not exposed as
 * MCP tools; they exist so partial edits can be undone by restoring a complete
 * subtree (INV-M3).
 */

export const questionSetOp = defineOp({
  name: '_question.set',
  description: 'Internal: replace a question subtree with the given value.',
  internal: true,
  params: z.strictObject({ question: NodeRefSchema, value: QuestionSchema }),
  apply(pkg, params) {
    const question = requireNode(pkg, params.question, 'question');
    return {
      pkg: withQuestion(pkg, question, params.value),
      inverse: {
        op: '_question.set',
        params: { question: nodeRef(question.node), value: question.node },
      },
      changed: [nodeRef(question.node)],
    };
  },
});
