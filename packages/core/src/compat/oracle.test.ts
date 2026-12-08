import { zipSync } from 'fflate';
import { afterAll, describe, expect, it } from 'vitest';

import { writePackage } from '../container/index.js';
import { decodeUtf8 } from '../container/utf8.js';
import { dumpPackage } from '../dump/index.js';
import type { Package } from '../model/index.js';
import { readPackage } from '../xml/index.js';

/**
 * INV-M6 keeps `packages/core` free of `node:*` imports, so the suite obtains
 * Node built-ins through `process.getBuiltinModule` (Node 22) with local types.
 */
interface FsModule {
  existsSync(path: string): boolean;
  readFileSync(path: string): Uint8Array;
  writeFileSync(path: string, data: string | Uint8Array): void;
  mkdirSync(path: string, options: { recursive: boolean }): void;
  mkdtempSync(prefix: string): string;
  rmSync(path: string, options: { recursive: boolean; force: boolean }): void;
}

interface PathModule {
  join(...parts: string[]): string;
  dirname(path: string): string;
  relative(from: string, to: string): string;
}

interface OsModule {
  homedir(): string;
  tmpdir(): string;
}

interface SpawnResult {
  status: number | null;
  stdout: string | Uint8Array | null;
  stderr: string | Uint8Array | null;
}

interface ChildProcessModule {
  spawnSync(
    file: string,
    args: readonly string[],
    options: { maxBuffer: number; encoding: 'utf8' },
  ): SpawnResult;
}

interface NodeProcess {
  cwd(): string;
  readonly env: Readonly<Record<string, string | undefined>>;
  getBuiltinModule?(id: string): unknown;
}

interface ConsoleLike {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
}

const nodeProcess = (globalThis as { process?: NodeProcess }).process;
const nodeConsole = (globalThis as { console?: ConsoleLike }).console;
const fs = nodeProcess?.getBuiltinModule?.('node:fs') as FsModule | undefined;
const path = nodeProcess?.getBuiltinModule?.('node:path') as PathModule | undefined;
const os = nodeProcess?.getBuiltinModule?.('node:os') as OsModule | undefined;
const childProcess = nodeProcess?.getBuiltinModule?.('node:child_process') as
  ChildProcessModule | undefined;

/** docs/tickets/C07.md: the suite runs only on demand or in `make oracle-test`. */
const SKIP_ENV = nodeProcess?.env.SIQRAFT_ORACLE === '0';
const IS_CI = nodeProcess?.env.CI === 'true';

const MANIFEST_PATH = 'fixtures/manifest.json';
const ORACLE_DLL = 'tools/oracle/bin/Release/net10.0/oracle.dll';

function findRepoRoot(): string {
  const start = nodeProcess?.cwd();
  if (start === undefined || fs === undefined || path === undefined) {
    return '';
  }
  let dir = start;
  while (true) {
    if (fs.existsSync(path.join(dir, MANIFEST_PATH))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return start;
    }
    dir = parent;
  }
}

const REPO_ROOT = findRepoRoot();
const MANIFEST = path === undefined ? MANIFEST_PATH : path.join(REPO_ROOT, MANIFEST_PATH);
const ORACLE_DLL_PATH = path === undefined ? ORACLE_DLL : path.join(REPO_ROOT, ORACLE_DLL);
const ARTIFACTS_DIR =
  nodeProcess?.env.ARTIFACTS_DIR ??
  (path === undefined ? 'Artifacts/C07' : path.join(REPO_ROOT, 'Artifacts/C07'));
const EXTERNAL_DIR =
  nodeProcess?.env.FIXTURES_EXTERNAL ??
  (os === undefined || path === undefined
    ? ''
    : path.join(os.homedir(), '.cache/siqraft/fixtures-external'));
const BUILT_DIR =
  nodeProcess?.env.FIXTURES_BUILT ??
  (os === undefined || path === undefined
    ? ''
    : path.join(os.homedir(), '.cache/siqraft/fixtures-built'));

function findDotnet(): string | undefined {
  if (fs === undefined || os === undefined || path === undefined || childProcess === undefined) {
    return undefined;
  }
  const local = path.join(os.homedir(), '.dotnet/dotnet');
  const candidate = fs.existsSync(local) ? local : 'dotnet';
  const probe = childProcess.spawnSync(candidate, ['--version'], {
    maxBuffer: 8 * 1024 * 1024,
    encoding: 'utf8',
  });
  return probe.status === 0 ? candidate : undefined;
}

const DOTNET = findDotnet();

function skipReason(): string | undefined {
  if (
    fs === undefined ||
    path === undefined ||
    os === undefined ||
    childProcess === undefined ||
    nodeProcess === undefined
  ) {
    return 'Node built-ins are not available';
  }
  if (SKIP_ENV) {
    return 'SIQRAFT_ORACLE=0';
  }
  if (DOTNET === undefined) {
    return 'dotnet not found (see tools/oracle/README.md)';
  }
  if (!fs.existsSync(ORACLE_DLL_PATH)) {
    return 'oracle is not built (run make oracle)';
  }
  return undefined;
}

type Origin = 'repo' | 'external' | 'built';

interface ManifestEntry {
  readonly path: string;
  readonly origin: Origin;
  readonly version: number;
  readonly features?: readonly string[];
  readonly expect?: { readonly oracleCheck?: string };
}

interface Fixture {
  readonly entry: ManifestEntry;
  readonly source: string;
}

function loadFixtures(): Fixture[] {
  if (fs === undefined || path === undefined || !fs.existsSync(MANIFEST)) {
    return [];
  }
  const entries = JSON.parse(decodeUtf8(fs.readFileSync(MANIFEST), false)) as ManifestEntry[];
  const roots: Record<Origin, string> = {
    repo: REPO_ROOT,
    external: EXTERNAL_DIR,
    built: BUILT_DIR,
  };
  return entries.map((entry) => ({
    entry,
    source: path.join(roots[entry.origin], entry.path),
  }));
}

interface KnownOracleDefect {
  readonly reason: string;
  /** The defect is only expected while the parsed package still shows its trigger. */
  present(pkg: Package): boolean;
  /** Phases whose comparison the defect corrupts beyond a single known path. */
  readonly skipPhases?: readonly Phase[];
  /** A phase where only differences under `pathPrefix` are caused by the defect. */
  readonly toleratedDifference?: { readonly phase: Phase; readonly pathPrefix: string };
}

type Phase = 'read' | 'roundtrip' | 'play';

function hasTypedScriptStep(pkg: Package): boolean {
  for (const round of pkg.rounds) {
    for (const theme of round.themes) {
      for (const question of theme.questions) {
        if (question.script?.some((step) => step.type !== '') === true) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * SIPackages defects at the pinned SHA, not siqraft behavior. Each entry names
 * the phases whose comparison the defect makes meaningless; every other phase
 * still runs strictly. If the oracle starts reading such a fixture correctly the
 * phase is recorded as a normal pass, so the allowance cannot hide improvements.
 */
const KNOWN_ORACLE_DEFECTS: Record<string, KnownOracleDefect> = {
  'fixtures/si/ScriptTest.xml': {
    skipPhases: ['read', 'roundtrip'],
    reason:
      'SIPackages Step.ReadXml (SI pin 5bf9de6) consumes the rest of the document when a script step has a type attribute (docs/format/content-xml.md §13)',
    present: hasTypedScriptStep,
  },
  'ScriptTest.siq': {
    skipPhases: ['read', 'roundtrip'],
    reason:
      'SIPackages Step.ReadXml (SI pin 5bf9de6) consumes the rest of the document when a script step has a type attribute (docs/format/content-xml.md §13)',
    present: hasTypedScriptStep,
  },
  'src/SIGame/SIGame/Data/pack4-07.siq': {
    toleratedDifference: { phase: 'read', pathPrefix: '$.package.info' },
    reason:
      'SIPackages Package.ReadXml (SI pin 5bf9de6) skips <info> when <global> is immediately followed by it with no whitespace between the elements, so the oracle loses package.info',
    present: (pkg) => pkg.global.authors.length > 0 && pkg.info.authors.length > 0,
  },
};

interface PhaseResult {
  readonly fixture: string;
  readonly phase: Phase;
  readonly status: 'pass' | 'skip' | 'fail' | 'missing';
  readonly detail?: string | undefined;
}

const phaseResults: PhaseResult[] = [];

interface OracleRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function oracle(args: readonly string[]): OracleRun {
  if (DOTNET === undefined || childProcess === undefined) {
    throw new Error('dotnet is not available');
  }
  const result = childProcess.spawnSync(DOTNET, [ORACLE_DLL_PATH, ...args], {
    maxBuffer: 512 * 1024 * 1024,
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: typeof result.stdout === 'string' ? result.stdout : '',
    stderr: typeof result.stderr === 'string' ? result.stderr : '',
  };
}

function oracleDump(file: string): string {
  const result = oracle(['dump', file]);
  if (result.status !== 0) {
    throw new Error(`oracle dump ${file} exited with ${result.status}: ${result.stderr}`);
  }
  return result.stdout;
}

interface CheckReport {
  readonly ok: boolean;
  readonly errors?: readonly { readonly code: string; readonly path: string }[];
}

function oracleCheck(file: string): CheckReport {
  const result = oracle(['check', file]);
  try {
    return JSON.parse(result.stdout) as CheckReport;
  } catch {
    throw new Error(`oracle check ${file} returned no JSON: ${result.stderr}`);
  }
}

interface PlayReport {
  readonly ok: boolean;
  readonly results?: readonly { readonly unsupported?: readonly string[] }[];
}

function oraclePlay(file: string): PlayReport {
  const result = oracle(['play', file]);
  try {
    return JSON.parse(result.stdout) as PlayReport;
  } catch {
    throw new Error(`oracle play ${file} returned no JSON: ${result.stderr}`);
  }
}

/** First difference between two parsed values, reported as a JSON path. */
function firstDifference(expected: unknown, actual: unknown, where = '$'): string | undefined {
  const differences: string[] = [];
  collectDifferences(expected, actual, where, differences, 1);
  return differences[0];
}

function collectDifferences(
  expected: unknown,
  actual: unknown,
  where: string,
  differences: string[],
  limit = 64,
): void {
  if (differences.length >= limit) {
    return;
  }
  if (
    expected === null ||
    actual === null ||
    typeof expected !== 'object' ||
    typeof actual !== 'object'
  ) {
    if (!Object.is(expected, actual)) {
      differences.push(
        `${where}: core ${JSON.stringify(expected)}, oracle ${JSON.stringify(actual)}`,
      );
    }
    return;
  }
  const expectedArray = Array.isArray(expected) ? expected : undefined;
  const actualArray = Array.isArray(actual) ? actual : undefined;
  if ((expectedArray === undefined) !== (actualArray === undefined)) {
    differences.push(`${where}: one side is an array, the other is not`);
    return;
  }
  if (expectedArray !== undefined && actualArray !== undefined) {
    if (expectedArray.length !== actualArray.length) {
      differences.push(
        `${where}.length: core ${expectedArray.length}, oracle ${actualArray.length}`,
      );
      return;
    }
    for (let index = 0; index < expectedArray.length && differences.length < limit; index++) {
      collectDifferences(
        expectedArray[index],
        actualArray[index],
        `${where}[${index}]`,
        differences,
        limit,
      );
    }
    return;
  }

  const expectedObject = expected as Record<string, unknown>;
  const actualObject = actual as Record<string, unknown>;
  const expectedKeys = Object.keys(expectedObject);
  const actualKeys = Object.keys(actualObject);
  for (let index = 0; index < Math.max(expectedKeys.length, actualKeys.length); index++) {
    if (expectedKeys[index] !== actualKeys[index]) {
      differences.push(
        `${where}: key ${index} is ${JSON.stringify(expectedKeys[index])} in core, ${JSON.stringify(actualKeys[index])} in oracle`,
      );
      return;
    }
  }
  for (const key of expectedKeys) {
    if (differences.length >= limit) {
      return;
    }
    collectDifferences(
      expectedObject[key],
      actualObject[key],
      `${where}.${key}`,
      differences,
      limit,
    );
  }
}

function dumpDifferences(coreDump: string, oracleReport: string): string[] {
  if (coreDump === oracleReport) {
    return [];
  }
  try {
    const differences: string[] = [];
    collectDifferences(
      JSON.parse(coreDump) as unknown,
      JSON.parse(oracleReport) as unknown,
      '$',
      differences,
    );
    return differences.length > 0
      ? differences
      : ['$: dumps are semantically equal but differ as text'];
  } catch {
    return ['$: one of the dumps is not valid JSON'];
  }
}

function dumpDifference(coreDump: string, oracleReport: string): string | undefined {
  return dumpDifferences(coreDump, oracleReport)[0];
}

function artifactDir(fixture: Fixture): string {
  if (path === undefined) {
    return ARTIFACTS_DIR;
  }
  return path.join(ARTIFACTS_DIR, fixture.entry.path.replace(/[/\\]/g, '__'));
}

function saveDumps(fixture: Fixture, name: string, core: string, oracleText: string): string {
  const dir = artifactDir(fixture);
  if (fs === undefined || path === undefined) {
    return dir;
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}-core.json`), core);
  fs.writeFileSync(path.join(dir, `${name}-oracle.json`), oracleText);
  return dir;
}

/** Wrap a bare content.xml fixture the same way scripts/fixtures.sh does. */
function archiveSource(fixture: Fixture, workDir: string): string {
  if (!fixture.source.endsWith('.xml')) {
    return fixture.source;
  }
  if (fs === undefined || path === undefined) {
    throw new Error('node:fs is not available');
  }
  const target = path.join(workDir, 'source.siq');
  fs.writeFileSync(target, zipSync({ 'content.xml': fs.readFileSync(fixture.source) }));
  return target;
}

function playSummary(report: PlayReport): object {
  return {
    ok: report.ok,
    unsupported: (report.results ?? []).map((result) => result.unsupported ?? []),
  };
}

const fixtures = loadFixtures();
const reason = skipReason();

describe.skipIf(reason !== undefined)(
  `oracle compatibility${reason ? ` (skipped: ${reason})` : ''}`,
  () => {
    for (const fixture of fixtures) {
      it(`${fixture.entry.origin}: ${fixture.entry.path}`, { timeout: 300_000 }, () => {
        const name = fixture.entry.path;

        if (fs === undefined || path === undefined) {
          throw new Error('node:fs is not available');
        }

        if (!fs.existsSync(fixture.source)) {
          const detail = `missing ${fixture.entry.origin} fixture: ${fixture.source}`;
          phaseResults.push({ fixture: name, phase: 'read', status: 'missing', detail });
          if (IS_CI || fixture.entry.origin === 'repo') {
            throw new Error(detail);
          }
          nodeConsole?.warn(`C07: ${detail} (skipped)`);
          return;
        }

        const known = KNOWN_ORACLE_DEFECTS[name];
        const failures: string[] = [];
        const workDir = fs.mkdtempSync(path.join(os?.tmpdir() ?? '', 'siqraft-c07-'));

        try {
          const source = archiveSource(fixture, workDir);
          const pkg = readPackage(fs.readFileSync(source)).package;
          const oracleSourceDump = oracleDump(source);

          const phase = (value: Phase, ok: boolean, detail?: string): void => {
            if (ok) {
              phaseResults.push({ fixture: name, phase: value, status: 'pass' });
              return;
            }
            if (known?.skipPhases?.includes(value) === true && known.present(pkg)) {
              phaseResults.push({
                fixture: name,
                phase: value,
                status: 'skip',
                detail: known.reason,
              });
              return;
            }
            phaseResults.push({ fixture: name, phase: value, status: 'fail', detail });
            failures.push(`${value}: ${detail ?? 'failed'}`);
          };

          const coreDump = dumpPackage(pkg);
          const readDifferences = dumpDifferences(coreDump, oracleSourceDump);
          const tolerated = known?.toleratedDifference;
          if (readDifferences.length === 0) {
            phase('read', true);
          } else if (
            tolerated?.phase === 'read' &&
            known?.present(pkg) === true &&
            readDifferences.every((difference) => difference.startsWith(tolerated.pathPrefix))
          ) {
            const dir = saveDumps(fixture, 'read', coreDump, oracleSourceDump);
            phaseResults.push({
              fixture: name,
              phase: 'read',
              status: 'skip',
              detail: `${readDifferences[0] ?? tolerated.pathPrefix} (${known.reason}; dumps: ${dir})`,
            });
          } else {
            const dir = saveDumps(fixture, 'read', coreDump, oracleSourceDump);
            phase('read', false, `${readDifferences[0] ?? '$: mismatch'} (dumps: ${dir})`);
          }

          const writtenPath = path.join(workDir, 'written.siq');
          fs.writeFileSync(writtenPath, writePackage(pkg));
          const writtenDump = oracleDump(writtenPath);
          const check = oracleCheck(writtenPath);
          const roundtripDifference = dumpDifference(oracleSourceDump, writtenDump);
          if (roundtripDifference !== undefined || !check.ok) {
            const dir = saveDumps(fixture, 'roundtrip', oracleSourceDump, writtenDump);
            const detail = [
              roundtripDifference === undefined ? undefined : `dump ${roundtripDifference}`,
              check.ok ? undefined : `oracle check failed: ${JSON.stringify(check.errors ?? [])}`,
              `dumps: ${dir}`,
            ]
              .filter((part) => part !== undefined)
              .join('; ');
            phase('roundtrip', false, detail);
          } else {
            phase('roundtrip', true);
          }

          const sourcePlay = playSummary(oraclePlay(source));
          const writtenPlay = playSummary(oraclePlay(writtenPath));
          const playDifference = firstDifference(sourcePlay, writtenPlay);
          phase('play', playDifference === undefined, playDifference);

          expect(failures, failures.join('\n')).toEqual([]);
        } finally {
          fs.rmSync(workDir, { recursive: true, force: true });
        }
      });
    }

    afterAll(() => {
      if (fixtures.length === 0 || fs === undefined || path === undefined) {
        return;
      }
      fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
      const counts = new Map<string, Record<string, number>>();
      for (const result of phaseResults) {
        const perPhase = counts.get(result.phase) ?? {};
        perPhase[result.status] = (perPhase[result.status] ?? 0) + 1;
        counts.set(result.phase, perPhase);
      }
      const summary = {
        generatedAt: new Date().toISOString(),
        oracle: { dotnet: DOTNET ?? null, dll: path.relative(REPO_ROOT, ORACLE_DLL_PATH) },
        fixtures: fixtures.length,
        counts: Object.fromEntries(counts) as Record<string, Record<string, number>>,
        results: phaseResults,
      };
      fs.writeFileSync(
        path.join(ARTIFACTS_DIR, 'oracle-summary.json'),
        `${JSON.stringify(summary, null, 2)}\n`,
      );

      const lines = ['# C07 oracle compatibility', '', `Fixtures: ${fixtures.length}`, ''];
      for (const [phaseName, perPhase] of [...counts].sort()) {
        const parts = Object.entries(perPhase)
          .sort()
          .map(([status, count]) => `${status} ${count}`);
        lines.push(`- ${phaseName}: ${parts.join(', ')}`);
      }
      const notPassed = phaseResults.filter((result) => result.status !== 'pass');
      if (notPassed.length > 0) {
        lines.push(
          '',
          '## Known oracle defects',
          '',
          'These comparisons are skipped because SIPackages at the pinned SHA misreads the',
          'package; core follows docs/format/dump.md and docs/format/content-xml.md §13.',
          '',
        );
        for (const result of notPassed) {
          lines.push(
            `- ${result.status} ${result.phase} ${result.fixture}: ${result.detail ?? ''}`,
          );
        }
      }
      fs.writeFileSync(path.join(ARTIFACTS_DIR, 'summary.md'), `${lines.join('\n')}\n`);
      nodeConsole?.info(`C07: summary written to ${path.join(ARTIFACTS_DIR, 'summary.md')}`);
    });
  },
);
