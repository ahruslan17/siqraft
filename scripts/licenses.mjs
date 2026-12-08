#!/usr/bin/env node
/**
 * Collects licenses of production dependencies into the desktop notice file and
 * the static web copy. Fails when a dependency has no known license or uses a
 * copyleft license from the denied list (P05, INV-R3).
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LOCK_FILE = join(ROOT, 'package-lock.json');
const OPENCODE_LOCK = join(ROOT, 'apps/desktop/opencode.lock.json');
const OPENCODE_LICENSE = join(ROOT, 'apps/desktop/licenses/opencode-LICENSE');
const OUTPUTS = [
  // The desktop package ships the OpenCode binary (H01), the static web build
  // does not; keep the notice files honest about that difference.
  { path: join(ROOT, 'apps/desktop/build/THIRD_PARTY_NOTICES.txt'), binaries: true },
  { path: join(ROOT, 'apps/web/public/third-party.txt'), binaries: false },
];

/** SPDX identifiers accepted without review. */
const ALLOWED = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  '0BSD',
  'BlueOak-1.0.0',
  'CC0-1.0',
  'Python-2.0',
  'Unlicense',
]);

/** Copyleft identifiers rejected explicitly, with a clearer message. */
const COPYLEFT = new Set([
  'GPL-2.0',
  'GPL-2.0-only',
  'GPL-2.0-or-later',
  'GPL-3.0',
  'GPL-3.0-only',
  'GPL-3.0-or-later',
  'AGPL-1.0',
  'AGPL-1.0-only',
  'AGPL-1.0-or-later',
  'AGPL-3.0',
  'AGPL-3.0-only',
  'AGPL-3.0-or-later',
]);

const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\..*)?$/i;

/**
 * Splits an SPDX expression into license identifiers. `WITH` exceptions are
 * dropped: they modify the base license and do not change its obligations.
 */
function licenseAtoms(expression) {
  return expression
    .replace(/[()]/g, ' ')
    .replace(/\s+WITH\s+[A-Za-z0-9.+-]+/gi, ' ')
    .split(/\s+(?:AND|OR)\s+/i)
    .map((atom) => atom.trim())
    .filter((atom) => atom !== '');
}

function licenseExpression(pkg) {
  if (typeof pkg.license === 'string' && pkg.license.trim() !== '') {
    return pkg.license.trim();
  }
  if (
    pkg.license !== null &&
    typeof pkg.license === 'object' &&
    typeof pkg.license.type === 'string' &&
    pkg.license.type.trim() !== ''
  ) {
    return pkg.license.type.trim();
  }
  if (Array.isArray(pkg.licenses)) {
    const parts = pkg.licenses
      .map((entry) =>
        typeof entry === 'string'
          ? entry
          : entry !== null && typeof entry === 'object' && typeof entry.type === 'string'
            ? entry.type
            : '',
      )
      .filter((part) => part !== '');
    if (parts.length > 0) {
      return parts.join(' OR ');
    }
  }
  return null;
}

function checkExpression(name, expression) {
  const atoms = licenseAtoms(expression);
  if (atoms.length === 0) {
    throw new Error(`${name}: empty license expression "${expression}"`);
  }
  for (const atom of atoms) {
    if (COPYLEFT.has(atom)) {
      throw new Error(`${name}: copyleft license ${atom} is not allowed`);
    }
    if (!ALLOWED.has(atom)) {
      throw new Error(
        `${name}: license ${atom} is not in the allowlist (${[...ALLOWED].join(', ')})`,
      );
    }
  }
}

async function licenseText(packageDir) {
  const entries = await readdir(packageDir, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  if (files.length === 0) {
    return { files, text: 'The package does not include a license file.' };
  }
  const texts = await Promise.all(
    files.map(async (file) => {
      const text = await readFile(join(packageDir, file), 'utf8');
      return `--- ${file} ---\n\n${text.trim()}\n`;
    }),
  );
  return { files, text: texts.join('\n') };
}

async function productionPackages() {
  const lock = JSON.parse(await readFile(LOCK_FILE, 'utf8'));
  const packages = [];
  const seen = new Set();

  for (const [key, meta] of Object.entries(lock.packages ?? {})) {
    if (!key.startsWith('node_modules/') || meta.dev === true || meta.link === true) {
      continue;
    }
    const packageDir = join(ROOT, key);
    let pkg;
    try {
      pkg = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8'));
    } catch (error) {
      if (meta.optional === true && error instanceof Error && error.code === 'ENOENT') {
        continue;
      }
      throw error;
    }
    const name = typeof pkg.name === 'string' ? pkg.name : key.slice('node_modules/'.length);
    const version = typeof pkg.version === 'string' ? pkg.version : '0.0.0';
    if (seen.has(`${name}@${version}`)) {
      continue;
    }
    seen.add(`${name}@${version}`);

    const expression = licenseExpression(pkg);
    if (expression === null) {
      throw new Error(`${name}@${version}: license is unknown`);
    }
    checkExpression(`${name}@${version}`, expression);
    const license = await licenseText(packageDir);
    packages.push({ name, version, expression, files: license.files, text: license.text });
  }

  packages.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  return packages;
}

function render(packages) {
  const sections = packages.map((pkg) => {
    const files = pkg.files.length > 0 ? pkg.files.join(', ') : 'none';
    return [
      '-'.repeat(80),
      `${pkg.name} ${pkg.version}`,
      `License: ${pkg.expression}`,
      `Files: ${files}`,
      '-'.repeat(80),
      '',
      pkg.text.trim(),
      '',
    ].join('\n');
  });

  return [
    'SIQRAFT THIRD-PARTY NOTICES',
    '===========================',
    '',
    'This file lists the production dependencies bundled with Siqraft, their',
    'licenses and the license texts shipped by each package.',
    '',
    `Packages: ${packages.length}`,
    '',
    ...sections,
  ].join('\n');
}

/**
 * Bundled native binaries are not npm packages, so their pinned version and
 * vendored license are read from `opencode.lock.json` and `licenses/`.
 */
async function bundledBinaries() {
  const lock = JSON.parse(await readFile(OPENCODE_LOCK, 'utf8'));
  const text = await readFile(OPENCODE_LICENSE, 'utf8');
  return [
    {
      name: 'opencode',
      version: lock.version,
      expression: 'MIT',
      files: ['apps/desktop/licenses/opencode-LICENSE'],
      text,
    },
  ];
}

function renderBinaries(binaries) {
  if (binaries.length === 0) {
    return '';
  }
  const sections = binaries.map((pkg) =>
    [
      '-'.repeat(80),
      `${pkg.name} ${pkg.version}`,
      `License: ${pkg.expression}`,
      `Files: ${pkg.files.join(', ')}`,
      '-'.repeat(80),
      '',
      pkg.text.trim(),
      '',
    ].join('\n'),
  );
  return ['', '-'.repeat(80), 'Bundled binaries', '-'.repeat(80), '', ...sections].join('\n');
}

const binaries = await bundledBinaries();
const text = render(await productionPackages());
for (const output of OUTPUTS) {
  const rendered = `${text}${output.binaries ? renderBinaries(binaries) : ''}`;
  await mkdir(dirname(output.path), { recursive: true });
  await writeFile(output.path, rendered, 'utf8');
  console.log(`licenses: wrote ${output.path}`);
}
