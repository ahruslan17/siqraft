import { z } from 'zod';

import { NodeRefSchema } from '../model/schemas.js';
import {
  emptyInfo,
  ROUND_TYPES,
  type ContentItem,
  type Question,
  type Round,
  type Theme,
} from '../model/types.js';
import { OpError } from './errors.js';
import { defineOp } from './types.js';
import {
  insertAt,
  insertQuestion,
  moveItem,
  removeAt,
  replaceAt,
  withRound,
  withTheme,
} from './mutate.js';
import { existingIndex, insertionIndex, nodeIndex, nodeRef, requireNode } from './refs.js';

const IndexSchema = z.number().int().min(0);

const RoundAddParams = z.strictObject({
  index: IndexSchema.optional(),
  name: z.string(),
  type: z.enum(ROUND_TYPES).optional(),
});

const ThemeAddParams = z.strictObject({
  round: NodeRefSchema,
  index: IndexSchema.optional(),
  name: z.string(),
});

const ThemeMoveParams = z.strictObject({
  theme: NodeRefSchema,
  toRound: NodeRefSchema.optional(),
  toIndex: IndexSchema.optional(),
});

const QuestionAddParams = z.strictObject({
  theme: NodeRefSchema,
  index: IndexSchema.optional(),
  price: z.number().int().min(0).optional(),
  type: z.string().optional(),
  text: z.string().optional(),
  answers: z.array(z.string()).optional(),
});

const QuestionMoveParams = z.strictObject({
  question: NodeRefSchema,
  toTheme: NodeRefSchema.optional(),
  toIndex: IndexSchema.optional(),
});

function textItem(value: string): ContentItem {
  return {
    type: 'text',
    value,
    isRef: false,
    placement: 'screen',
    durationMs: 0,
    waitForFinish: true,
  };
}

/**
 * Price of a new question when `price` is omitted: the most expensive question
 * in the theme plus 100, or 100 in an empty theme. Final-round questions cost 0.
 * The invalid price -1 is ignored rather than counted as the cheapest one.
 */
function nextQuestionPrice(roundType: string, theme: Theme): number {
  if (roundType === 'final') {
    return 0;
  }
  const prices = theme.questions.map((question) => question.price).filter((price) => price >= 0);
  return prices.length === 0 ? 100 : Math.max(...prices) + 100;
}

export const roundAddOp = defineOp({
  name: 'round.add',
  description: 'Add an empty round. `index` is a 0-based insertion position; the default appends.',
  params: RoundAddParams,
  apply(pkg, params, ctx) {
    const index = insertionIndex(params.index ?? pkg.rounds.length, pkg.rounds.length);
    const round: Round = {
      id: ctx.newId(),
      name: params.name,
      type: params.type ?? 'standart',
      info: emptyInfo(),
      themes: [],
    };
    return {
      pkg: { ...pkg, rounds: insertAt(pkg.rounds, index, round) },
      inverse: { op: 'round.remove', params: { round: nodeRef(round) } },
      changed: [nodeRef(round)],
      created: nodeRef(round),
    };
  },
});

export const roundRemoveOp = defineOp({
  name: 'round.remove',
  description: 'Remove a round with all themes and questions. Reversible through an internal op.',
  params: z.strictObject({ round: NodeRefSchema }),
  apply(pkg, params) {
    const round = requireNode(pkg, params.round, 'round');
    const roundIndex = nodeIndex(round, 0);
    return {
      pkg: { ...pkg, rounds: removeAt(pkg.rounds, roundIndex) },
      inverse: {
        op: '_round.insert',
        params: { round: round.node, index: roundIndex },
      },
      changed: [nodeRef(pkg)],
    };
  },
});

export const roundMoveOp = defineOp({
  name: 'round.move',
  description:
    'Move a round to a 0-based final position `toIndex`. `toIndex` must be in 0..count-1.',
  params: z.strictObject({ round: NodeRefSchema, toIndex: IndexSchema }),
  apply(pkg, params) {
    const round = requireNode(pkg, params.round, 'round');
    const fromIndex = nodeIndex(round, 0);
    const toIndex = existingIndex(params.toIndex, pkg.rounds.length);
    return {
      pkg: { ...pkg, rounds: moveItem(pkg.rounds, fromIndex, toIndex) },
      inverse: {
        op: 'round.move',
        params: { round: nodeRef(round.node), toIndex: fromIndex },
      },
      changed: [nodeRef(round.node), nodeRef(pkg)],
    };
  },
});

export const roundRenameOp = defineOp({
  name: 'round.rename',
  description: 'Rename a round.',
  params: z.strictObject({ round: NodeRefSchema, name: z.string() }),
  apply(pkg, params) {
    const round = requireNode(pkg, params.round, 'round');
    const roundIndex = nodeIndex(round, 0);
    return {
      pkg: withRound(pkg, roundIndex, { ...round.node, name: params.name }),
      inverse: {
        op: 'round.rename',
        params: { round: nodeRef(round.node), name: round.node.name },
      },
      changed: [nodeRef(round.node)],
    };
  },
});

export const roundSetTypeOp = defineOp({
  name: 'round.setType',
  description: "Set a round type: 'standart' or 'final'.",
  params: z.strictObject({
    round: NodeRefSchema,
    type: z.enum(ROUND_TYPES),
  }),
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

export const themeAddOp = defineOp({
  name: 'theme.add',
  description:
    'Add an empty theme to a round. `index` is a 0-based insertion position; the default appends.',
  params: ThemeAddParams,
  apply(pkg, params, ctx) {
    const round = requireNode(pkg, params.round, 'round');
    const roundIndex = nodeIndex(round, 0);
    const index = insertionIndex(
      params.index ?? round.node.themes.length,
      round.node.themes.length,
    );
    const theme: Theme = {
      id: ctx.newId(),
      name: params.name,
      info: emptyInfo(),
      questions: [],
    };
    return {
      pkg: withRound(pkg, roundIndex, {
        ...round.node,
        themes: insertAt(round.node.themes, index, theme),
      }),
      inverse: { op: 'theme.remove', params: { theme: nodeRef(theme) } },
      changed: [nodeRef(theme)],
      created: nodeRef(theme),
    };
  },
});

export const themeRemoveOp = defineOp({
  name: 'theme.remove',
  description: 'Remove a theme with all questions. Reversible through an internal op.',
  params: z.strictObject({ theme: NodeRefSchema }),
  apply(pkg, params) {
    const theme = requireNode(pkg, params.theme, 'theme');
    const roundIndex = nodeIndex(theme, 0);
    const themeIndex = nodeIndex(theme, 1);
    const round = pkg.rounds[roundIndex];
    if (round === undefined) {
      throw new OpError('node.notFound', 'Resolved node disappeared during the operation');
    }
    return {
      pkg: withRound(pkg, roundIndex, {
        ...round,
        themes: removeAt(round.themes, themeIndex),
      }),
      inverse: {
        op: '_theme.insert',
        params: { round: nodeRef(round), theme: theme.node, index: themeIndex },
      },
      changed: [nodeRef(round)],
    };
  },
});

export const themeMoveOp = defineOp({
  name: 'theme.move',
  description:
    'Move a theme within or to another round. `toIndex` is a 0-based final position; ' +
    'the default appends to the target round.',
  params: ThemeMoveParams,
  apply(pkg, params) {
    const theme = requireNode(pkg, params.theme, 'theme');
    const sourceRoundIndex = nodeIndex(theme, 0);
    const sourceThemeIndex = nodeIndex(theme, 1);
    const requestedTarget =
      params.toRound === undefined ? undefined : requireNode(pkg, params.toRound, 'round');
    const targetRound = requestedTarget?.node ?? pkg.rounds[sourceRoundIndex];
    if (targetRound === undefined) {
      throw new OpError('node.notFound', 'Resolved node disappeared during the operation');
    }
    const targetRoundIndex =
      requestedTarget === undefined ? sourceRoundIndex : nodeIndex(requestedTarget, 0);
    const sameRound = targetRoundIndex === sourceRoundIndex;
    const toIndex =
      params.toIndex ?? (sameRound ? targetRound.themes.length - 1 : targetRound.themes.length);
    existingIndex(toIndex, sameRound ? targetRound.themes.length : targetRound.themes.length + 1);

    const sourceRound = pkg.rounds[sourceRoundIndex];
    if (sourceRound === undefined) {
      throw new OpError('node.notFound', 'Resolved node disappeared during the operation');
    }

    if (sameRound) {
      return {
        pkg: withRound(pkg, sourceRoundIndex, {
          ...sourceRound,
          themes: moveItem(sourceRound.themes, sourceThemeIndex, toIndex),
        }),
        inverse: {
          op: 'theme.move',
          params: {
            theme: nodeRef(theme.node),
            toRound: nodeRef(sourceRound),
            toIndex: sourceThemeIndex,
          },
        },
        changed: [nodeRef(theme.node), nodeRef(sourceRound)],
      };
    }

    const sourceWithout = {
      ...sourceRound,
      themes: removeAt(sourceRound.themes, sourceThemeIndex),
    };
    const destinationRound = pkg.rounds[targetRoundIndex];
    if (destinationRound === undefined) {
      throw new OpError('node.notFound', 'Resolved node disappeared during the operation');
    }
    const destinationWith = {
      ...destinationRound,
      themes: insertAt(destinationRound.themes, toIndex, theme.node),
    };
    let rounds = replaceAt(pkg.rounds, sourceRoundIndex, sourceWithout);
    rounds = replaceAt(rounds, targetRoundIndex, destinationWith);
    return {
      pkg: { ...pkg, rounds },
      inverse: {
        op: 'theme.move',
        params: {
          theme: nodeRef(theme.node),
          toRound: nodeRef(sourceRound),
          toIndex: sourceThemeIndex,
        },
      },
      changed: [nodeRef(theme.node), nodeRef(sourceRound), nodeRef(destinationRound)],
    };
  },
});

export const themeRenameOp = defineOp({
  name: 'theme.rename',
  description: 'Rename a theme.',
  params: z.strictObject({ theme: NodeRefSchema, name: z.string() }),
  apply(pkg, params) {
    const theme = requireNode(pkg, params.theme, 'theme');
    const roundIndex = nodeIndex(theme, 0);
    const themeIndex = nodeIndex(theme, 1);
    return {
      pkg: withTheme(pkg, roundIndex, themeIndex, { ...theme.node, name: params.name }),
      inverse: {
        op: 'theme.rename',
        params: { theme: nodeRef(theme.node), name: theme.node.name },
      },
      changed: [nodeRef(theme.node)],
    };
  },
});

export const questionAddOp = defineOp({
  name: 'question.add',
  description:
    'Add a question to a theme. `index` is 0-based and defaults to append. ' +
    'Without `price` a standard-round question costs the most expensive question ' +
    'in the theme plus 100 (100 in an empty theme); final-round questions cost 0. ' +
    '`text` becomes the question content param, `answers` become right answers.',
  params: QuestionAddParams,
  apply(pkg, params, ctx) {
    const theme = requireNode(pkg, params.theme, 'theme');
    const roundIndex = nodeIndex(theme, 0);
    const themeIndex = nodeIndex(theme, 1);
    const index = insertionIndex(
      params.index ?? theme.node.questions.length,
      theme.node.questions.length,
    );
    const question: Question = {
      id: ctx.newId(),
      price: params.price ?? nextQuestionPrice(pkg.rounds[roundIndex]?.type ?? '', theme.node),
      type: params.type ?? '',
      info: emptyInfo(),
      script: null,
      params:
        params.text === undefined
          ? []
          : [
              {
                name: 'question',
                isRef: false,
                kind: 'content',
                items: [textItem(params.text)],
              },
            ],
      right: params.answers === undefined ? [] : [...params.answers],
      wrong: [],
    };
    return {
      pkg: withTheme(pkg, roundIndex, themeIndex, {
        ...theme.node,
        questions: insertAt(theme.node.questions, index, question),
      }),
      inverse: { op: 'question.remove', params: { question: nodeRef(question) } },
      changed: [nodeRef(question)],
      created: nodeRef(question),
    };
  },
});

const QuestionDuplicateParams = z.strictObject({
  question: NodeRefSchema,
  toTheme: NodeRefSchema.optional(),
  index: IndexSchema.optional(),
});

export const questionDuplicateOp = defineOp({
  name: 'question.duplicate',
  description:
    'Copy a question with all its content into the same or another theme. `index` is a ' +
    '0-based insertion position; the default appends. The copy gets a new id.',
  params: QuestionDuplicateParams,
  apply(pkg, params, ctx) {
    const question = requireNode(pkg, params.question, 'question');
    const sourceRoundIndex = nodeIndex(question, 0);
    const sourceThemeIndex = nodeIndex(question, 1);
    const requestedTarget =
      params.toTheme === undefined ? undefined : requireNode(pkg, params.toTheme, 'theme');
    const targetRoundIndex =
      requestedTarget === undefined ? sourceRoundIndex : nodeIndex(requestedTarget, 0);
    const targetThemeIndex =
      requestedTarget === undefined ? sourceThemeIndex : nodeIndex(requestedTarget, 1);
    const targetTheme = pkg.rounds[targetRoundIndex]?.themes[targetThemeIndex];
    if (targetTheme === undefined) {
      throw new OpError('node.notFound', 'Resolved node disappeared during the operation');
    }
    const index = insertionIndex(
      params.index ?? targetTheme.questions.length,
      targetTheme.questions.length,
    );
    const copy: Question = { ...question.node, id: ctx.newId() };
    return {
      pkg: insertQuestion(pkg, targetRoundIndex, targetThemeIndex, index, copy),
      inverse: { op: 'question.remove', params: { question: nodeRef(copy) } },
      changed: [nodeRef(copy)],
      created: nodeRef(copy),
    };
  },
});

export const questionRemoveOp = defineOp({
  name: 'question.remove',
  description: 'Remove a question. Reversible through an internal op.',
  params: z.strictObject({ question: NodeRefSchema }),
  apply(pkg, params) {
    const question = requireNode(pkg, params.question, 'question');
    const roundIndex = nodeIndex(question, 0);
    const themeIndex = nodeIndex(question, 1);
    const questionIndex = nodeIndex(question, 2);
    const theme = pkg.rounds[roundIndex]?.themes[themeIndex];
    if (theme === undefined) {
      throw new OpError('node.notFound', 'Resolved node disappeared during the operation');
    }
    return {
      pkg: withTheme(pkg, roundIndex, themeIndex, {
        ...theme,
        questions: removeAt(theme.questions, questionIndex),
      }),
      inverse: {
        op: '_question.insert',
        params: { theme: nodeRef(theme), question: question.node, index: questionIndex },
      },
      changed: [nodeRef(theme)],
    };
  },
});

export const questionMoveOp = defineOp({
  name: 'question.move',
  description:
    'Move a question within or to another theme. `toIndex` is a 0-based final position; ' +
    'the default appends to the target theme.',
  params: QuestionMoveParams,
  apply(pkg, params) {
    const question = requireNode(pkg, params.question, 'question');
    const sourceRoundIndex = nodeIndex(question, 0);
    const sourceThemeIndex = nodeIndex(question, 1);
    const sourceQuestionIndex = nodeIndex(question, 2);
    const requestedTarget =
      params.toTheme === undefined ? undefined : requireNode(pkg, params.toTheme, 'theme');
    const targetTheme =
      requestedTarget?.node ?? pkg.rounds[sourceRoundIndex]?.themes[sourceThemeIndex];
    if (targetTheme === undefined) {
      throw new OpError('node.notFound', 'Resolved node disappeared during the operation');
    }
    const targetRoundIndex =
      requestedTarget === undefined ? sourceRoundIndex : nodeIndex(requestedTarget, 0);
    const targetThemeIndex =
      requestedTarget === undefined ? sourceThemeIndex : nodeIndex(requestedTarget, 1);
    const sameTheme =
      targetRoundIndex === sourceRoundIndex && targetThemeIndex === sourceThemeIndex;
    const toIndex =
      params.toIndex ??
      (sameTheme ? targetTheme.questions.length - 1 : targetTheme.questions.length);
    existingIndex(
      toIndex,
      sameTheme ? targetTheme.questions.length : targetTheme.questions.length + 1,
    );

    const sourceTheme = pkg.rounds[sourceRoundIndex]?.themes[sourceThemeIndex];
    if (sourceTheme === undefined) {
      throw new OpError('node.notFound', 'Resolved node disappeared during the operation');
    }

    if (sameTheme) {
      return {
        pkg: withTheme(pkg, sourceRoundIndex, sourceThemeIndex, {
          ...sourceTheme,
          questions: moveItem(sourceTheme.questions, sourceQuestionIndex, toIndex),
        }),
        inverse: {
          op: 'question.move',
          params: {
            question: nodeRef(question.node),
            toTheme: nodeRef(sourceTheme),
            toIndex: sourceQuestionIndex,
          },
        },
        changed: [nodeRef(question.node), nodeRef(sourceTheme)],
      };
    }

    const sourceWithout = {
      ...sourceTheme,
      questions: removeAt(sourceTheme.questions, sourceQuestionIndex),
    };
    const destinationWith = {
      ...targetTheme,
      questions: insertAt(targetTheme.questions, toIndex, question.node),
    };
    let pkgWithSource = withTheme(pkg, sourceRoundIndex, sourceThemeIndex, sourceWithout);
    pkgWithSource = withTheme(pkgWithSource, targetRoundIndex, targetThemeIndex, destinationWith);
    return {
      pkg: pkgWithSource,
      inverse: {
        op: 'question.move',
        params: {
          question: nodeRef(question.node),
          toTheme: nodeRef(sourceTheme),
          toIndex: sourceQuestionIndex,
        },
      },
      changed: [nodeRef(question.node), nodeRef(sourceTheme), nodeRef(targetTheme)],
    };
  },
});

export const structuralOps = [
  roundAddOp,
  roundRemoveOp,
  roundMoveOp,
  roundRenameOp,
  roundSetTypeOp,
  themeAddOp,
  themeRemoveOp,
  themeMoveOp,
  themeRenameOp,
  questionAddOp,
  questionDuplicateOp,
  questionRemoveOp,
  questionMoveOp,
];
