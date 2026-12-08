import { McpServer } from '@modelcontextprotocol/server';
import { OpError } from '@siqraft/core';
import { z } from 'zod';

import type { ApplyReport, McpBackend, SaveReport } from './backend.js';
import { GUIDE_TEXT } from './guide.js';
import type { IssueView } from './issues.js';
import { GUIDE_HINT, registerPrompts } from './prompts.js';
import type { CreatedRefView, NodeRefView } from './refs.js';
import {
  opToolDefinitions,
  queryToolDefinitions,
  type ToolDefinition,
} from './tool-definitions.js';

const GUIDE_URI = 'siqraft://guide';
const TREE_URI = 'siqraft://package/tree';
const GUIDE_TOOL = 'get_guide';
const SAVE_TOOL = 'save';
const VALIDATE_TOOL = 'validate';

function refLabel(ref: NodeRefView): string {
  return ref.path === '' ? ref.id : ref.path;
}

function createdLabel(report: ApplyReport): string | undefined {
  const created: CreatedRefView | undefined = report.created;
  if (created === undefined) {
    return undefined;
  }
  if ('category' in created) {
    return `${created.category}/${created.name}`;
  }
  return created.path === '' ? created.id : created.path;
}

function issuesText(issues: readonly IssueView[]): string {
  return JSON.stringify(issues, null, 2);
}

function applyResult(report: ApplyReport): {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent: ApplyReport;
} {
  const changed = report.changed.map(refLabel);
  const created = createdLabel(report);
  const parts = [`Changed: ${changed.length === 0 ? 'nothing' : changed.join(', ')}.`];
  if (created !== undefined) {
    parts.push(`Created: ${created}.`);
  }
  parts.push(
    report.issues.length === 0
      ? 'No new errors.'
      : `New errors: ${String(report.issues.length)}; run validate for details.`,
  );

  return {
    content: [{ type: 'text', text: parts.join(' ') }],
    structuredContent: report,
  };
}

function toolError(error: unknown): {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent: { error: { code: string; message: string; path?: string } };
  isError: boolean;
} {
  let code = 'internal';
  let message = String(error);
  let path: string | undefined;

  if (error instanceof Error) {
    message = error.message;
    const codeValue = (error as { code?: unknown }).code;
    if (typeof codeValue === 'string') {
      code = codeValue;
    }
  }
  if (error instanceof OpError && error.path !== undefined) {
    path = error.path;
  }

  const body = path === undefined ? { code, message } : { code, message, path };
  return {
    content: [{ type: 'text', text: `${code}: ${message}` }],
    structuredContent: { error: body },
    isError: true,
  };
}

/** `get_node` for a package returns metadata only, without the round tree. */
function shapeQueryResult(source: string, result: unknown): unknown {
  if (source !== 'node.get' || typeof result !== 'object' || result === null) {
    return result;
  }
  const node = (result as { node?: unknown; kind?: unknown }).node;
  if (
    (result as { kind?: unknown }).kind !== 'package' ||
    typeof node !== 'object' ||
    node === null
  ) {
    return result;
  }
  const metadata: Record<string, unknown> = { ...(node as Record<string, unknown>) };
  delete metadata['rounds'];
  return { ...result, node: metadata };
}

function registerDefinition(
  server: McpServer,
  backend: McpBackend,
  definition: ToolDefinition,
): void {
  if (definition.kind === 'op') {
    server.registerTool(
      definition.name,
      { description: definition.description, inputSchema: definition.inputSchema },
      async (args) => {
        try {
          return applyResult(await backend.apply({ op: definition.source, params: args }));
        } catch (error) {
          return toolError(error);
        }
      },
    );
    return;
  }

  server.registerTool(
    definition.name,
    { description: definition.description, inputSchema: definition.inputSchema },
    async (args) => {
      try {
        const result = await backend.query({ query: definition.source, params: args });
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(shapeQueryResult(definition.source, result), null, 2),
            },
          ],
        };
      } catch (error) {
        return toolError(error);
      }
    },
  );
}

function registerValidate(server: McpServer, backend: McpBackend): void {
  server.registerTool(
    VALIDATE_TOOL,
    {
      description:
        'Validate the open package. Returns issues with stable codes, English messages and document paths. Errors block save.',
      inputSchema: z.strictObject({}),
    },
    async () => {
      const issues = await backend.validate();
      return {
        content: [{ type: 'text' as const, text: issuesText(issues) }],
        structuredContent: { issues },
      };
    },
  );
}

function registerSave(server: McpServer, save: NonNullable<McpBackend['save']>): void {
  server.registerTool(
    SAVE_TOOL,
    {
      description:
        'Write the open package to its .siq file. Validation errors stop the write unless `force` is true; they are returned as issues.',
      inputSchema: z.strictObject({ force: z.boolean().optional() }),
    },
    async (args) => {
      try {
        const report: SaveReport = await save({
          ...(args.force === undefined ? {} : { force: args.force }),
        });
        const text = report.saved
          ? `Saved ${report.path}.${report.issues.length === 0 ? '' : ` ${String(report.issues.length)} error(s) were ignored because force is set.`}`
          : `Not saved: ${String(report.issues.length)} validation error(s). Fix them or pass force.`;
        return {
          content: [{ type: 'text' as const, text }],
          structuredContent: report,
          ...(report.saved ? {} : { isError: true }),
        };
      } catch (error) {
        return toolError(error);
      }
    },
  );
}

/**
 * The guide is a tool as well as a resource: some MCP clients work with tools
 * better than with resources. It ships as code, so this tool cannot fail.
 */
function registerGuide(server: McpServer): void {
  server.registerTool(
    GUIDE_TOOL,
    {
      description:
        'Return the Siqraft package guide: package structure, addressing, question types, media limits and workflow. Same text as the siqraft://guide resource.',
      inputSchema: z.strictObject({}),
    },
    () => {
      if (GUIDE_TEXT.trim() === '') {
        return toolError(
          new Error(
            `The guide is missing from this build; read the resource ${GUIDE_URI} or reinstall Siqraft.`,
          ),
        );
      }
      return { content: [{ type: 'text' as const, text: GUIDE_TEXT }] };
    },
  );
}

function registerResources(server: McpServer, backend: McpBackend): void {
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
      const tree = await backend.query({ query: 'tree', params: { depth: 3 } });
      return {
        contents: [
          { uri: uri.href, mimeType: 'application/json', text: JSON.stringify(tree, null, 2) },
        ],
      };
    },
  );
}

/**
 * Builds the MCP server over any backend. Live and file backends share the
 * same definitions; `save` appears only when the backend implements it.
 */
export function createMcpServer(backend: McpBackend): McpServer {
  const info = backend.snapshotInfo();
  const server = new McpServer(
    { name: 'siqraft', version: '0.0.0' },
    {
      instructions:
        `Edit the SIGame package "${info.name}" (${info.path}) through ops. ` +
        `${GUIDE_HINT} Finish with validate; save only writes the file.`,
    },
  );

  const definitions = [...opToolDefinitions(), ...queryToolDefinitions()];
  for (const definition of definitions) {
    registerDefinition(server, backend, definition);
  }
  registerValidate(server, backend);
  registerGuide(server);
  if (backend.save !== undefined) {
    registerSave(server, backend.save.bind(backend));
  }
  registerResources(server, backend);
  registerPrompts(server);

  return server;
}
