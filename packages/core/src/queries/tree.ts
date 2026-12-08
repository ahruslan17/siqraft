import { z } from 'zod';

import {
  InvalidPathError,
  NodeRefSchema,
  resolveRef,
  type NodeId,
  type NodeKind,
  type ResolvedNode,
} from '../model/index.js';
import { questionFlags, questionTitle, type QuestionFlag } from './helpers.js';
import { defineQuery, QueryError } from './registry.js';

export const TREE_DEPTHS = [1, 2, 3] as const;
export type TreeDepth = (typeof TREE_DEPTHS)[number];

const treeParams = z.strictObject({
  /** Levels below the root to include; the root itself is always present. */
  depth: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  /** Subtree root; the package when omitted. */
  under: NodeRefSchema.optional(),
});

export type TreeParams = z.infer<typeof treeParams>;

export interface TreeNode {
  readonly id: NodeId;
  readonly path: string;
  readonly kind: NodeKind;
  readonly title: string;
  readonly price?: number;
  readonly type?: string;
  readonly flags: QuestionFlag[];
  readonly children: TreeNode[];
}

function childNodes(node: ResolvedNode): ResolvedNode[] {
  switch (node.kind) {
    case 'package':
      return node.node.rounds.map((round, index) => ({
        kind: 'round',
        node: round,
        path: `r${index + 1}`,
        indices: [index],
      }));
    case 'round':
      return node.node.themes.map((theme, index) => ({
        kind: 'theme',
        node: theme,
        path: `${node.path}.t${index + 1}`,
        indices: [...node.indices, index],
      }));
    case 'theme':
      return node.node.questions.map((question, index) => ({
        kind: 'question',
        node: question,
        path: `${node.path}.q${index + 1}`,
        indices: [...node.indices, index],
      }));
    case 'question':
      return [];
  }
}

function nodeBase(node: ResolvedNode): Omit<TreeNode, 'children'> {
  switch (node.kind) {
    case 'package':
      return {
        id: node.node.id,
        path: node.path,
        kind: node.kind,
        title: node.node.name,
        flags: [],
      };
    case 'round':
      return {
        id: node.node.id,
        path: node.path,
        kind: node.kind,
        title: node.node.name,
        type: node.node.type,
        flags: [],
      };
    case 'theme':
      return {
        id: node.node.id,
        path: node.path,
        kind: node.kind,
        title: node.node.name,
        flags: [],
      };
    case 'question':
      return {
        id: node.node.id,
        path: node.path,
        kind: node.kind,
        title: questionTitle(node.node),
        price: node.node.price,
        ...(node.node.type === '' ? {} : { type: node.node.type }),
        flags: questionFlags(node.node),
      };
  }
}

function buildTree(node: ResolvedNode, depth: TreeDepth, level = 0): TreeNode {
  const children =
    level < depth ? childNodes(node).map((child) => buildTree(child, depth, level + 1)) : [];

  return { ...nodeBase(node), children };
}

export const treeQuery = defineQuery({
  name: 'tree',
  description: 'Return the package tree or a subtree, up to three levels deep',
  params: treeParams,
  run(pkg, { depth = 3, under }): TreeNode {
    let root: ResolvedNode | undefined;
    try {
      root = under === undefined ? resolveRef(pkg, { path: '' }) : resolveRef(pkg, under);
    } catch (error) {
      if (error instanceof InvalidPathError) {
        throw new QueryError('node.notFound', error.message);
      }
      throw error;
    }

    if (root === undefined) {
      throw new QueryError(
        'node.notFound',
        `Node not found: ${under === undefined ? 'package' : JSON.stringify(under)}`,
      );
    }

    return buildTree(root, depth);
  },
});
