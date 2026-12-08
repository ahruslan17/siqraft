/**
 * Dependency boundaries from docs/architecture.md ("Пакеты репозитория").
 * INV-M6: core and apps/web must not import Node built-ins or Electron.
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular dependencies make the module graph hard to reason about.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'core-no-node-builtins',
      severity: 'error',
      comment:
        'INV-M6: packages/core must stay platform-independent (no node:* imports); tests and test utilities may use them.',
      from: { path: '^packages/core/', pathNot: '\\.test\\.ts$|/test-utils' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'core-no-electron',
      severity: 'error',
      comment: 'INV-M6: packages/core must not depend on Electron.',
      from: { path: '^packages/core/' },
      to: { path: '^node_modules/electron' },
    },
    {
      name: 'core-no-workspace-packages',
      severity: 'error',
      comment: 'packages/core may depend only on pure JS libraries, not on other workspaces.',
      from: { path: '^packages/core/' },
      to: { path: '^(packages/(?!core/)|apps/)' },
    },
    {
      name: 'model-no-ops',
      severity: 'error',
      comment: 'INV-M1: the model must not depend on operations; ops depend on the model.',
      from: { path: '^packages/core/src/model/' },
      to: { path: '^packages/core/src/ops/' },
    },
    {
      name: 'ops-mutations-private',
      severity: 'error',
      comment:
        'INV-M1: model mutations live in ops/; mutation helpers may only be imported inside ops/.',
      from: { pathNot: '^packages/core/src/ops/' },
      to: { path: '^packages/core/src/ops/(mutate|refs|internal)\\.ts$' },
    },
    {
      name: 'protocol-only-core',
      severity: 'error',
      comment: 'packages/protocol may depend only on core.',
      from: { path: '^packages/protocol/' },
      to: { path: '^(packages/(server|mcp|cli)/|apps/)' },
    },
    {
      name: 'server-core-protocol-mcp',
      severity: 'error',
      comment: 'packages/server may depend on core, protocol and mcp only.',
      from: { path: '^packages/server/' },
      to: { path: '^(packages/cli/|apps/|tools/)' },
    },
    {
      name: 'commands-only-core',
      severity: 'error',
      comment:
        'packages/commands may depend only on core: it describes commands over ops and queries and owns no transport.',
      from: { path: '^packages/commands/' },
      to: { path: '^(packages/(?!core/|commands/)|apps/|tools/)' },
    },
    {
      name: 'mcp-core-commands',
      severity: 'error',
      comment: 'packages/mcp may depend on core and commands only.',
      from: { path: '^packages/mcp/' },
      to: { path: '^(packages/(protocol|server|cli)/|apps/|tools/)' },
    },
    {
      name: 'cli-core-server-mcp',
      severity: 'error',
      comment: 'packages/cli may depend on core, commands, server and mcp only.',
      from: { path: '^packages/cli/' },
      to: { path: '^(packages/protocol/|apps/|tools/)' },
    },
    {
      name: 'web-no-node-builtins',
      severity: 'error',
      comment:
        'INV-M6: apps/web runs in the browser and must not import node:* built-ins; tests may use them.',
      from: { path: '^apps/web/', pathNot: '\\.test\\.ts$|/test-utils' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'web-no-electron',
      severity: 'error',
      comment: 'INV-M6: apps/web must not depend on Electron.',
      from: { path: '^apps/web/' },
      to: { path: '^node_modules/electron' },
    },
    {
      name: 'web-only-core-protocol',
      severity: 'error',
      comment: 'apps/web may depend on core and protocol only.',
      from: { path: '^apps/web/' },
      to: { path: '^(packages/(server|mcp|cli)/|apps/desktop/|tools/)' },
    },
    {
      name: 'desktop-only-server',
      severity: 'error',
      comment: 'apps/desktop may depend on server only.',
      from: { path: '^apps/desktop/' },
      to: { path: '^(packages/(core|protocol|mcp|cli)/|apps/web/|tools/)' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: 'node_modules|dist|coverage|Artifacts' },
    tsConfig: { fileName: 'tsconfig.base.json' },
  },
};
