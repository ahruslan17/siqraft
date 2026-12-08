import { describe, expect, it } from 'vitest';

import { writePackage } from './write-siq.js';
import { decodeUtf8 } from './utf8.js';
import { readPackage } from '../xml/read.js';

/**
 * INV-M6 forbids `node:*` imports in `packages/core`, including tests, so the
 * oracle test obtains the builtins through `process.getBuiltinModule` (Node 22)
 * without a static dependency edge.
 */
interface ExecOptions {
  readonly cwd?: string;
  readonly stdio?: 'ignore';
  readonly maxBuffer?: number;
  readonly encoding?: 'utf8';
}

interface FsModule {
  existsSync(path: string): boolean;
  readFileSync(path: string): Uint8Array;
  readdirSync(path: string): string[];
  mkdtempSync(prefix: string): string;
  writeFileSync(path: string, data: Uint8Array): void;
  rmSync(path: string, options: { recursive: boolean; force: boolean }): void;
}

interface PathModule {
  join(...parts: string[]): string;
}

interface OsModule {
  homedir(): string;
  tmpdir(): string;
}

interface ChildProcessModule {
  execFileSync(file: string, args: readonly string[], options?: ExecOptions): Uint8Array | string;
}

interface NodeProcess {
  cwd(): string;
  readonly env: Readonly<Record<string, string | undefined>>;
  getBuiltinModule?(id: string): unknown;
}

const nodeProcess = (globalThis as { process?: NodeProcess }).process;
const fs = nodeProcess?.getBuiltinModule?.('node:fs') as FsModule | undefined;
const path = nodeProcess?.getBuiltinModule?.('node:path') as PathModule | undefined;
const os = nodeProcess?.getBuiltinModule?.('node:os') as OsModule | undefined;
const childProcess = nodeProcess?.getBuiltinModule?.('node:child_process') as
  ChildProcessModule | undefined;

function resolveOracle(): { dotnet: string; dll: string } | undefined {
  if (
    fs === undefined ||
    path === undefined ||
    os === undefined ||
    childProcess === undefined ||
    nodeProcess === undefined
  ) {
    return undefined;
  }

  const dll = path.join(nodeProcess.cwd(), 'tools/oracle/bin/Release/net10.0/oracle.dll');
  if (!fs.existsSync(dll)) {
    return undefined;
  }

  const localDotnet = path.join(os.homedir(), '.dotnet/dotnet');
  const dotnet = fs.existsSync(localDotnet) ? localDotnet : 'dotnet';

  try {
    childProcess.execFileSync(dotnet, ['--version'], { stdio: 'ignore' });
  } catch {
    return undefined;
  }

  return { dotnet, dll };
}

interface Fixture {
  readonly name: string;
  readonly file: string;
}

function collectFixtures(): Fixture[] {
  if (fs === undefined || path === undefined || os === undefined || nodeProcess === undefined) {
    return [];
  }

  const fixtures: Fixture[] = [];
  const repoSample = path.join(nodeProcess.cwd(), 'fixtures/si/test.siq');
  if (fs.existsSync(repoSample)) {
    fixtures.push({ name: 'fixtures/si/test.siq', file: repoSample });
  }

  const built =
    nodeProcess.env.FIXTURES_BUILT ?? path.join(os.homedir(), '.cache/siqraft/fixtures-built');
  if (fs.existsSync(built)) {
    for (const entry of fs.readdirSync(built).sort()) {
      if (entry.endsWith('.siq')) {
        fixtures.push({ name: `fixtures-built/${entry}`, file: path.join(built, entry) });
      }
    }
  }

  return fixtures;
}

interface CheckReport {
  readonly ok: boolean;
  readonly errors?: readonly { readonly code: string; readonly path: string }[];
}

const oracle = resolveOracle();
const fixtures = collectFixtures();

describe.skipIf(oracle === undefined)('writePackage vs oracle', () => {
  for (const fixture of fixtures) {
    it(`writes ${fixture.name} that oracle check accepts`, () => {
      if (
        oracle === undefined ||
        fs === undefined ||
        path === undefined ||
        os === undefined ||
        childProcess === undefined
      ) {
        throw new Error('Oracle is not available');
      }

      const original = readPackage(fs.readFileSync(fixture.file)).package;

      // Only packages the oracle itself accepts are meaningful fixtures for a
      // write-side check: an invalid source cannot be "fixed" by reserializing.
      const sourceCheck = runCheck(oracle, fixture.file);
      if (!sourceCheck.ok) {
        return;
      }

      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'siqraft-c06-'));
      try {
        const written = path.join(dir, 'written.siq');
        fs.writeFileSync(written, writePackage(original));

        const report = runCheck(oracle, written);
        expect(report.errors ?? []).toEqual([]);
        expect(report.ok).toBe(true);

        const dump = childProcess.execFileSync(oracle.dotnet, [oracle.dll, 'dump', written], {
          maxBuffer: 256 * 1024 * 1024,
          encoding: 'utf8',
        });
        expect(String(dump).length).toBeGreaterThan(0);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});

function runCheck(target: { dotnet: string; dll: string }, file: string): CheckReport {
  if (childProcess === undefined) {
    throw new Error('node:child_process is not available');
  }
  try {
    const stdout = childProcess.execFileSync(target.dotnet, [target.dll, 'check', file], {
      maxBuffer: 256 * 1024 * 1024,
      encoding: 'utf8',
    });
    return JSON.parse(
      typeof stdout === 'string' ? stdout : decodeUtf8(stdout, false),
    ) as CheckReport;
  } catch (error) {
    const stdout = (error as { stdout?: unknown }).stdout;
    if (typeof stdout === 'string' && stdout.trim() !== '') {
      return JSON.parse(stdout) as CheckReport;
    }
    throw error;
  }
}
