import { z } from 'zod';

import { NodeRefSchema, QuestionSchema, RoundSchema, ThemeSchema } from '../model/schemas.js';
import { defineOp } from './types.js';
import { insertQuestion, insertRound, insertTheme, withRound } from './mutate.js';
import { insertionIndex, nodeIndex, nodeRef, requireNode } from './refs.js';

const IndexSchema = z.number().int().min(0);

/**
 * Internal insert operations. They carry a complete subtree with its original
 * ids, which is what makes `remove` reversible and redo id-stable.
 */

export const insertRoundOp = defineOp({
  name: '_round.insert',
  description: 'Internal: insert a complete round subtree at an index.',
  internal: true,
  params: z.strictObject({ round: RoundSchema, index: IndexSchema }),
  apply(pkg, params) {
    insertionIndex(params.index, pkg.rounds.length);
    return {
      pkg: insertRound(pkg, params.index, params.round),
      inverse: { op: 'round.remove', params: { round: nodeRef(params.round) } },
      changed: [nodeRef(params.round)],
      created: nodeRef(params.round),
    };
  },
});

export const insertThemeOp = defineOp({
  name: '_theme.insert',
  description: 'Internal: insert a complete theme subtree into a round at an index.',
  internal: true,
  params: z.strictObject({
    round: NodeRefSchema,
    theme: ThemeSchema,
    index: IndexSchema,
  }),
  apply(pkg, params) {
    const round = requireNode(pkg, params.round, 'round');
    insertionIndex(params.index, round.node.themes.length);
    const roundIndex = nodeIndex(round, 0);
    return {
      pkg: insertTheme(pkg, roundIndex, params.index, params.theme),
      inverse: { op: 'theme.remove', params: { theme: nodeRef(params.theme) } },
      changed: [nodeRef(params.theme)],
      created: nodeRef(params.theme),
    };
  },
});

export const insertQuestionOp = defineOp({
  name: '_question.insert',
  description: 'Internal: insert a complete question subtree into a theme at an index.',
  internal: true,
  params: z.strictObject({
    theme: NodeRefSchema,
    question: QuestionSchema,
    index: IndexSchema,
  }),
  apply(pkg, params) {
    const theme = requireNode(pkg, params.theme, 'theme');
    insertionIndex(params.index, theme.node.questions.length);
    const roundIndex = nodeIndex(theme, 0);
    const themeIndex = nodeIndex(theme, 1);
    return {
      pkg: insertQuestion(pkg, roundIndex, themeIndex, params.index, params.question),
      inverse: { op: 'question.remove', params: { question: nodeRef(params.question) } },
      changed: [nodeRef(params.question)],
      created: nodeRef(params.question),
    };
  },
});

/**
 * Raw type assignment, used as the inverse of `round.setType`: a model loaded
 * from disk may carry a round type the public op does not accept.
 */
export const setRoundTypeOp = defineOp({
  name: '_round.setType',
  description: 'Internal: set a round type without validating the value.',
  internal: true,
  params: z.strictObject({ round: NodeRefSchema, type: z.string() }),
  apply(pkg, params) {
    const round = requireNode(pkg, params.round, 'round');
    const roundIndex = nodeIndex(round, 0);
    return {
      pkg: withRound(pkg, roundIndex, { ...round.node, type: params.type }),
      inverse: {
        op: '_round.setType',
        params: { round: nodeRef(round.node), type: round.node.type },
      },
      changed: [nodeRef(round.node)],
    };
  },
});

/**
 * Raw logo assignment, used as the inverse of `package.setMeta`: a model may
 * legitimately hold a logo that points at a missing Images file
 * (`media.remove --force`, or a package read from disk), and undo must restore
 * it verbatim instead of re-running the public logo validation.
 */
export const setLogoOp = defineOp({
  name: '_package.setLogo',
  description: 'Internal: set the package logo without validating media references.',
  internal: true,
  params: z.strictObject({ logo: z.string() }),
  apply(pkg, params) {
    return {
      pkg: { ...pkg, logo: params.logo },
      inverse: { op: '_package.setLogo', params: { logo: pkg.logo } },
      changed: [nodeRef(pkg)],
    };
  },
});

export const internalOps = [
  insertRoundOp,
  insertThemeOp,
  insertQuestionOp,
  setRoundTypeOp,
  setLogoOp,
];
