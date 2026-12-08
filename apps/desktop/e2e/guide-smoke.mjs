#!/usr/bin/env node
/**
 * X09 regression: the packaged `@siqraft/mcp` must serve the editor guide from
 * code, without reading `guide.md` from disk.
 *
 * Runs against the electron-builder staging directory (`apps/desktop/build/app`)
 * produced by `npm run pack:app -w @siqraft/desktop`. Starts the MCP server from
 * the staged CLI (file backend, empty package in a temp folder) and checks that
 * both `siqraft://guide` and the `get_guide` tool return the same non-empty text.
 *
 *   node apps/desktop/e2e/guide-smoke.mjs
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const HERE = dirname(fileURLToPath(import.meta.url));
const STAGING = resolve(HERE, '../build/app');
const CLI_MAIN = join(STAGING, 'node_modules/@siqraft/cli/dist/main.js');
const GUIDE_MARKER = '# Siqraft package guide';

function fail(message) {
  process.stderr.write(`guide-smoke: FAIL ${message}\n`);
  process.exit(1);
}

function contentText(content) {
  if (!Array.isArray(content)) {
    return '';
  }
  return content.map((item) => (typeof item?.text === 'string' ? item.text : '')).join('\n');
}

if (!existsSync(CLI_MAIN)) {
  fail(`missing ${CLI_MAIN}; run "npm run pack:app -w @siqraft/desktop" first`);
}

const work = mkdtempSync(join(tmpdir(), 'siqraft-guide-smoke-'));
const file = join(work, 'pack.siq');
const client = new Client({ name: 'siqraft-guide-smoke', version: '0.0.0' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [CLI_MAIN, 'mcp', '--file', file, '--create'],
  cwd: STAGING,
});

let failed = false;
let resourceText = '';
let toolText = '';
try {
  await client.connect(transport);

  try {
    const guide = await client.readResource({ uri: 'siqraft://guide' });
    resourceText = contentText(guide.contents);
  } catch (error) {
    process.stderr.write(
      `guide-smoke: siqraft://guide failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    failed = true;
  }

  try {
    const result = await client.callTool({ name: 'get_guide', arguments: {} });
    toolText = contentText(result.content);
    if (result.isError === true) {
      process.stderr.write(`guide-smoke: get_guide returned isError: ${toolText}\n`);
      failed = true;
    }
  } catch (error) {
    process.stderr.write(
      `guide-smoke: get_guide failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    failed = true;
  }

  for (const [label, text] of [
    ['siqraft://guide', resourceText],
    ['get_guide', toolText],
  ]) {
    if (text.trim() === '') {
      process.stderr.write(`guide-smoke: ${label} returned an empty guide\n`);
      failed = true;
    } else if (!text.includes(GUIDE_MARKER)) {
      process.stderr.write(`guide-smoke: ${label} does not start with the guide marker\n`);
      failed = true;
    }
  }

  if (!failed && resourceText !== toolText) {
    process.stderr.write('guide-smoke: siqraft://guide and get_guide return different text\n');
    failed = true;
  }
} finally {
  await client.close().catch(() => {});
  rmSync(work, { recursive: true, force: true });
}

if (failed) {
  process.exit(1);
}
process.stdout.write(
  `guide-smoke: OK (${resourceText.length} chars from siqraft://guide and get_guide)\n`,
);
