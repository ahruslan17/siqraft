import { zipSync } from 'fflate';
import { afterAll, describe, expect, it } from 'vitest';

import { writePackage } from '../container/index.js';
import { decodeUtf8 } from '../container/utf8.js';
import { dumpPackage } from '../dump/index.js';
import type { Package } from '../model/index.js';
import { readPackage } from '../xml/index.js';
import {
  DOTNET,
  IS_CI,
  ORACLE_DLL_PATH,
  REPO_ROOT,
  dumpDifferences,
  firstDifference,
  fs,
  nodeConsole,
  nodeProcess,
  oracleCheck,
  oracleDump,
  oraclePlay,
  oracleSkipReason,
  os,
  path,
  repoArtifacts,
  type PlayReport,
} from './test-utils.js';

const MANIFEST_PATH = 'fixtures/manifest.json';
const MANIFEST = path === undefined ? MANIFEST_PATH : path.join(REPO_ROOT, MANIFEST_PATH);
const ARTIFACTS_DIR = repoArtifacts('C07');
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
  const join = path.join.bind(path);
  const entries = JSON.parse(decodeUtf8(fs.readFileSync(MANIFEST), false)) as ManifestEntry[];
  const roots: Record<Origin, string> = {
    repo: REPO_ROOT,
    external: EXTERNAL_DIR,
    built: BUILT_DIR,
  };
  return entries.map((entry) => ({
    entry,
    source: join(roots[entry.origin], entry.path),
  }));
}

interface KnownOracleDefect {
  readonly reason: string;
  /** The defect is only expected while the parsed package still shows its trigger. */
  present(pkg: Package): boolean;
  /** Phases whose comparison the defect corrupts beyond a single known path. */
  readonly skipPhases?: readonly Phase[];
  /** Phases where only differences under `pathPrefix` are caused by the defect. */
  readonly toleratedDifference?: { readonly phases: readonly Phase[]; readonly pathPrefix: string };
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
    // `read` loses `info`; `roundtrip` now differs in the other direction
    // because writePackage adds the `</global>`/`<info>` separator
    // (R-ORACLE-INFO-FIX), so the oracle reads `info` from our file but not
    // from the source.
    toleratedDifference: { phases: ['read', 'roundtrip'], pathPrefix: '$.package.info' },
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
const reason = oracleSkipReason();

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
            tolerated?.phases.includes('read') === true &&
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
          const roundtripDifferences = dumpDifferences(oracleSourceDump, writtenDump);
          const roundtripTolerated =
            tolerated?.phases.includes('roundtrip') === true &&
            known?.present(pkg) === true &&
            roundtripDifferences.length > 0 &&
            roundtripDifferences.every((difference) => difference.startsWith(tolerated.pathPrefix));
          if ((roundtripDifferences.length > 0 && !roundtripTolerated) || !check.ok) {
            const dir = saveDumps(fixture, 'roundtrip', oracleSourceDump, writtenDump);
            const detail = [
              roundtripDifferences.length === 0
                ? undefined
                : `dump ${roundtripDifferences[0] ?? '$: mismatch'}`,
              check.ok ? undefined : `oracle check failed: ${JSON.stringify(check.errors ?? [])}`,
              `dumps: ${dir}`,
            ]
              .filter((part) => part !== undefined)
              .join('; ');
            phase('roundtrip', false, detail);
          } else if (roundtripTolerated) {
            const dir = saveDumps(fixture, 'roundtrip', oracleSourceDump, writtenDump);
            phaseResults.push({
              fixture: name,
              phase: 'roundtrip',
              status: 'skip',
              detail: `${roundtripDifferences[0] ?? tolerated.pathPrefix} (${known.reason}; dumps: ${dir})`,
            });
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
