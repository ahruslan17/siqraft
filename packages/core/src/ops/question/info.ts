import { z } from 'zod';

import type { NodeRef } from '../../model/refs.js';
import { NodeRefSchema } from '../../model/schemas.js';
import type { Info } from '../../model/types.js';
import { defineOp } from '../types.js';
import { withRound, withTheme } from '../mutate.js';
import { nodeIndex, nodeRef, requireNode } from '../refs.js';
import { withQuestion } from './helpers.js';

/**
 * Partial `info` update for every node level. The inverse is the same public
 * operation with all four fields filled from the previous state.
 */
const INFO_FIELDS = {
  authors: z.array(z.string()).optional(),
  sources: z.array(z.string()).optional(),
  comments: z.string().optional(),
  showmanComments: z.string().optional(),
};

interface InfoPatch {
  readonly authors?: readonly string[] | undefined;
  readonly sources?: readonly string[] | undefined;
  readonly comments?: string | undefined;
  readonly showmanComments?: string | undefined;
}

function nextInfo(info: Info, patch: InfoPatch): Info {
  return {
    authors: patch.authors ?? info.authors,
    sources: patch.sources ?? info.sources,
    comments: patch.comments ?? info.comments,
    showmanComments: patch.showmanComments ?? info.showmanComments,
  };
}

function restoreParams(node: NodeRef, info: Info): Record<string, unknown> {
  return {
    node,
    authors: [...info.authors],
    sources: [...info.sources],
    comments: info.comments,
    showmanComments: info.showmanComments,
  };
}

export const questionSetInfoOp = defineOp({
  name: 'question.setInfo',
  description:
    'Update question info: authors, sources, comments, showman comments. ' +
    'Errors: op.invalidParams, node.notFound, node.wrongKind.',
  params: z.strictObject({ node: NodeRefSchema, ...INFO_FIELDS }),
  apply(pkg, params) {
    const question = requireNode(pkg, params.node, 'question');
    return {
      pkg: withQuestion(pkg, question, {
        ...question.node,
        info: nextInfo(question.node.info, params),
      }),
      inverse: {
        op: 'question.setInfo',
        params: restoreParams(nodeRef(question.node), question.node.info),
      },
      changed: [nodeRef(question.node)],
    };
  },
});

export const themeSetInfoOp = defineOp({
  name: 'theme.setInfo',
  description:
    'Update theme info: authors, sources, comments, showman comments. ' +
    'Errors: op.invalidParams, node.notFound, node.wrongKind.',
  params: z.strictObject({ node: NodeRefSchema, ...INFO_FIELDS }),
  apply(pkg, params) {
    const theme = requireNode(pkg, params.node, 'theme');
    const roundIndex = nodeIndex(theme, 0);
    const themeIndex = nodeIndex(theme, 1);
    return {
      pkg: withTheme(pkg, roundIndex, themeIndex, {
        ...theme.node,
        info: nextInfo(theme.node.info, params),
      }),
      inverse: {
        op: 'theme.setInfo',
        params: restoreParams(nodeRef(theme.node), theme.node.info),
      },
      changed: [nodeRef(theme.node)],
    };
  },
});

export const roundSetInfoOp = defineOp({
  name: 'round.setInfo',
  description:
    'Update round info: authors, sources, comments, showman comments. ' +
    'Errors: op.invalidParams, node.notFound, node.wrongKind.',
  params: z.strictObject({ node: NodeRefSchema, ...INFO_FIELDS }),
  apply(pkg, params) {
    const round = requireNode(pkg, params.node, 'round');
    const roundIndex = nodeIndex(round, 0);
    return {
      pkg: withRound(pkg, roundIndex, {
        ...round.node,
        info: nextInfo(round.node.info, params),
      }),
      inverse: {
        op: 'round.setInfo',
        params: restoreParams(nodeRef(round.node), round.node.info),
      },
      changed: [nodeRef(round.node)],
    };
  },
});
