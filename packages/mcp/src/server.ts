import { McpServer } from '@modelcontextprotocol/server';
import { OpError } from '@siqraft/core';
import {
  CommandError,
  commandRegistry,
  type CommandBackend,
  type CommandRegistry,
  type CommandResult,
  type MutationStepReport,
} from '@siqraft/commands';

import { GUIDE_TEXT } from './guide.js';
import { toIssueView } from './issues.js';
import { GUIDE_HINT, registerPrompts } from './prompts.js';
import { toolDefinitions, type ToolDefinition } from './tool-definitions.js';

const GUIDE_URI = 'siqraft://guide';
const TREE_URI = 'siqraft://package/tree';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function refLabel(ref: { readonly id: string; readonly path: string }): string {
  return ref.path === '' ? ref.id : ref.path;
}

function createdLabel(
  created:
    | { readonly id: string; readonly path: string }
    | { readonly category: string; readonly name: string },
): string {
  return 'category' in created ? `${created.category}/${created.name}` : refLabel(created);
}

function stepLabel(step: MutationStepReport): string {
  if (step.created !== undefined) {
    return 'category' in step.created
      ? `${step.created.category}/${step.created.name}`
      : refLabel(step.created);
  }
  const changed =
    step.changed.length === 0 ? 'nothing' : step.changed.map((ref) => refLabel(ref)).join(', ');
  return `changed ${changed}`;
}

function mutationText(result: Extract<CommandResult, { kind: 'mutation' }>): string {
  const changed =
    result.changed.length === 0 ? 'nothing' : result.changed.map((ref) => refLabel(ref)).join(', ');
  const parts = [`Changed: ${changed}.`];
  if (result.created !== undefined) {
    parts.push(`Created: ${createdLabel(result.created)}.`);
  }
  if (result.dryRun === true) {
    parts.push('Dry run: nothing was written.');
  }
  if (result.steps !== undefined && result.steps.length > 0) {
    const steps = ['Steps:'];
    for (const [index, step] of result.steps.entries()) {
      steps.push(`  ${String(index + 1)}. ${step.cmd} → ${stepLabel(step)}`);
    }
    parts.push(steps.join('\n'));
  }
  parts.push(
    result.issues.length === 0
      ? 'No new issues.'
      : `New issues: ${String(result.issues.length)}; run validate for details.`,
  );
  if (result.hint !== undefined) {
    parts.push(result.hint);
  }
  return parts.join(' ');
}

type ToolReply = {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

function mutationResult(result: Extract<CommandResult, { kind: 'mutation' }>): ToolReply {
  return {
    content: [{ type: 'text', text: mutationText(result) }],
    structuredContent: {
      changed: result.changed.map((ref) => ({ ...ref })),
      ...(result.created === undefined ? {} : { created: result.created }),
      ...(result.steps === undefined
        ? {}
        : {
            steps: result.steps.map((step) => ({
              cmd: step.cmd,
              changed: step.changed.map((ref) => ({ ...ref })),
              ...(step.created === undefined ? {} : { created: step.created }),
            })),
          }),
      issues: result.issues.map(toIssueView),
      ...(result.dryRun === true ? { dryRun: true } : {}),
      ...(result.hint === undefined ? {} : { hint: result.hint }),
    },
  };
}

function readResult(data: unknown): ToolReply {
  const structured = isRecord(data) ? data : { data };
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: structured,
  };
}

function issuesResult(result: Extract<CommandResult, { kind: 'issues' }>): ToolReply {
  const issues = result.issues.map(toIssueView);
  const structured = isRecord(result.data)
    ? { ...result.data, issues }
    : { issues, ...(result.data === undefined ? {} : { data: result.data }) };
  return {
    content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
    structuredContent: structured,
  };
}

function textResult(result: Extract<CommandResult, { kind: 'text' }>): ToolReply {
  const structured = isRecord(result.data)
    ? { text: result.text, ...result.data }
    : { text: result.text };
  return {
    content: [{ type: 'text', text: result.text }],
    structuredContent: structured,
  };
}

function toToolReply(result: CommandResult): ToolReply {
  switch (result.kind) {
    case 'mutation':
      return mutationResult(result);
    case 'read':
      return readResult(result.data);
    case 'issues':
      return issuesResult(result);
    case 'text':
      return textResult(result);
  }
}

function toolError(error: unknown): ToolReply {
  let body: Record<string, unknown>;
  if (error instanceof CommandError) {
    body = {
      code: error.code,
      message: error.message,
      hint: error.hint,
      see: error.see,
      ...(error.nearby.length === 0 ? {} : { nearby: [...error.nearby] }),
    };
  } else if (error instanceof OpError) {
    body = {
      code: error.code,
      message: error.message,
      hint: 'Run `siqraft help` to see the available commands.',
      see: 'siqraft help',
      ...(error.path === undefined ? {} : { path: error.path }),
    };
  } else {
    body = {
      code: 'internal',
      message: error instanceof Error ? error.message : String(error),
      hint: 'Retry the command; if it keeps failing, run `siqraft help`.',
      see: 'siqraft help',
    };
  }

  const hint = typeof body['hint'] === 'string' ? `\nHint: ${body['hint']}` : '';
  const see = typeof body['see'] === 'string' ? `\nSee: ${body['see']}` : '';
  return {
    content: [
      { type: 'text', text: `${String(body['code'])}: ${String(body['message'])}${hint}${see}` },
    ],
    structuredContent: { error: body },
    isError: true,
  };
}

function registerDefinition(
  server: McpServer,
  backend: CommandBackend,
  registry: CommandRegistry,
  definition: ToolDefinition,
): void {
  server.registerTool(
    definition.name,
    { description: definition.description, inputSchema: definition.inputSchema },
    async (args) => {
      try {
        const result = await registry.run(definition.definition, backend, args ?? {});
        return toToolReply(result);
      } catch (error) {
        return toolError(error);
      }
    },
  );
}

function registerResources(
  server: McpServer,
  backend: CommandBackend,
  registry: CommandRegistry,
): void {
  server.registerResource(
    'guide',
    GUIDE_URI,
    {
      title: 'Siqraft package guide',
      description: 'Package structure, addressing, question types, media limits and workflow.',
      mimeType: 'text/markdown',
    },
    (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'text/markdown', text: GUIDE_TEXT }],
    }),
  );

  server.registerResource(
    'package-tree',
    TREE_URI,
    {
      title: 'Open package tree',
      description: 'Current package tree with ids, canonical paths, prices and question types.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const tree = registry.get('tree');
      if (tree === undefined) {
        throw new Error('The registry does not contain the `tree` command.');
      }
      const result = await registry.run(tree, backend, { depth: 3 });
      const data = result.kind === 'read' ? result.data : result;
      return {
        contents: [
          { uri: uri.href, mimeType: 'application/json', text: JSON.stringify(data, null, 2) },
        ],
      };
    },
  );
}

/**
 * Builds the MCP server over any command backend. File and live backends run
 * exactly the same registry code; the only difference is where the document
 * lives (K07, INV-K1).
 */
export function createMcpServer(
  backend: CommandBackend,
  registry: CommandRegistry = commandRegistry,
): McpServer {
  const server = new McpServer(
    { name: 'siqraft', version: '0.0.0' },
    {
      instructions:
        `Edit the SIGame package "${backend.pkg.name}" through the Siqraft commands. ` +
        `${GUIDE_HINT} Finish with validate; save writes the document.`,
    },
  );

  for (const definition of toolDefinitions(registry)) {
    registerDefinition(server, backend, registry, definition);
  }
  registerResources(server, backend, registry);
  registerPrompts(server);

  return server;
}
