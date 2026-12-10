import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';

import { creditBlockFor } from '../credit.js';
import { dumpPackage } from '../dump/index.js';
import type { Package } from '../model/index.js';
import { createTestPackage } from '../model/test-fixtures.js';
import { applyOp } from '../ops/test-utils.js';
import { arbPackage } from '../testing/arbitrary.js';
import { validate } from '../validate/index.js';
import { writePackage } from '../container/index.js';
import {
  dumpDifferences,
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
} from './test-utils.js';

/** C13.md: 50 runs for the oracle properties. */
const NUM_RUNS = 50;
/** Fixed by default so `make oracle-test` is reproducible; override to explore. */
const DEFAULT_SEED = 20_261_208;
const MIN_VALID_SHARE = 0.7;

function resolveSeed(): number {
  const raw = nodeProcess?.env.SIQRAFT_FC_SEED;
  const parsed = raw === undefined || raw.trim() === '' ? Number.NaN : Number(raw);
  return Number.isInteger(parsed) ? parsed : DEFAULT_SEED;
}

const SEED = resolveSeed();
const reason = oracleSkipReason();

interface Stats {
  f1Runs: number;
  f1Failures: number;
  playRuns: number;
  playValid: number;
  playSkipped: number;
  playFailures: number;
}

const stats: Stats = {
  f1Runs: 0,
  f1Failures: 0,
  playRuns: 0,
  playValid: 0,
  playSkipped: 0,
  playFailures: 0,
};

let lastBytes: Uint8Array | undefined;
let lastCoreDump: string | undefined;
let lastOracleDump: string | undefined;
let lastPlayReport: string | undefined;

function writeArtifact(name: string, data: string | Uint8Array): void {
  if (fs === undefined || path === undefined) {
    return;
  }
  const dir = repoArtifacts('C13');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), data);
}

function saveFailure(prefix: string): void {
  if (lastBytes !== undefined) {
    writeArtifact(`${prefix}-counterexample.siq`, lastBytes);
  }
  if (lastCoreDump !== undefined) {
    writeArtifact(`${prefix}-core.json`, lastCoreDump);
  }
  if (lastOracleDump !== undefined) {
    writeArtifact(`${prefix}-oracle.json`, lastOracleDump);
  }
  if (lastPlayReport !== undefined) {
    writeArtifact(`${prefix}-play.json`, lastPlayReport);
  }
}

function workDir(prefix: string): string {
  if (fs === undefined || os === undefined || path === undefined) {
    throw new Error('node:fs is not available');
  }
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function packagePath(dir: string): string {
  if (path === undefined) {
    throw new Error('node:path is not available');
  }
  return path.join(dir, 'package.siq');
}

function validatorErrors(pkg: Package): readonly string[] {
  return validate(pkg)
    .filter((issue) => issue.severity === 'error')
    .map((issue) => `${issue.code}@${issue.path}`);
}

describe.skipIf(reason !== undefined)(
  `generated packages vs oracle${reason ? ` (skipped: ${reason})` : ''}`,
  () => {
    it(
      `INV-F1: oracle dump(writePackage(p)) equals dumpPackage(p) (seed ${SEED}, ${NUM_RUNS} runs)`,
      { timeout: 300_000 },
      () => {
        const dir = workDir('siqraft-c13-f1-');
        const file = packagePath(dir);
        stats.f1Runs = 0;
        stats.f1Failures = 0;
        lastBytes = undefined;
        lastCoreDump = undefined;
        lastOracleDump = undefined;

        try {
          fc.assert(
            fc.property(arbPackage(), (pkg) => {
              stats.f1Runs += 1;
              const bytes = writePackage(pkg);
              lastBytes = bytes;
              lastCoreDump = dumpPackage(pkg);
              fs?.writeFileSync(file, bytes);
              lastOracleDump = oracleDump(file);
              const differences = dumpDifferences(lastCoreDump, lastOracleDump);
              if (differences.length > 0) {
                saveFailure('inv-f1');
              }
              expect(differences, differences.join('\n')).toEqual([]);
            }),
            { numRuns: NUM_RUNS, seed: SEED },
          );
        } catch (error) {
          stats.f1Failures += 1;
          saveFailure('inv-f1');
          throw error;
        } finally {
          fs?.rmSync(dir, { recursive: true, force: true });
        }
      },
    );

    it(
      `INV-G2: validator-clean packages play in the oracle (seed ${SEED + 1}, ${NUM_RUNS} runs)`,
      { timeout: 300_000 },
      () => {
        const dir = workDir('siqraft-c13-g2-');
        const file = packagePath(dir);
        stats.playRuns = 0;
        stats.playValid = 0;
        stats.playSkipped = 0;
        stats.playFailures = 0;
        lastBytes = undefined;
        lastPlayReport = undefined;

        try {
          fc.assert(
            fc.property(arbPackage(), (pkg) => {
              stats.playRuns += 1;
              const errors = validatorErrors(pkg);
              if (errors.length > 0) {
                stats.playSkipped += 1;
                return;
              }

              stats.playValid += 1;
              const bytes = writePackage(pkg);
              lastBytes = bytes;
              fs?.writeFileSync(file, bytes);
              const report = oraclePlay(file);
              lastPlayReport = `${JSON.stringify(report, null, 2)}\n`;
              if (
                !report.ok ||
                (report.results ?? []).some(
                  (result) =>
                    (result.unsupported ?? []).length > 0 ||
                    (result.missingMedia ?? []).length > 0 ||
                    (result.errors ?? []).length > 0,
                )
              ) {
                saveFailure('inv-g2');
              }

              expect(report.ok, lastPlayReport).toBe(true);
              for (const result of report.results ?? []) {
                expect(result.unsupported ?? []).toEqual([]);
                expect(result.missingMedia ?? []).toEqual([]);
                expect(result.errors ?? []).toEqual([]);
              }
            }),
            { numRuns: NUM_RUNS, seed: SEED + 1 },
          );
        } catch (error) {
          stats.playFailures += 1;
          saveFailure('inv-g2');
          throw error;
        } finally {
          fs?.rmSync(dir, { recursive: true, force: true });
        }

        const share = stats.playValid / Math.max(1, stats.playRuns);
        expect(
          share,
          `valid share ${share.toFixed(2)} (${stats.playValid}/${stats.playRuns})`,
        ).toBeGreaterThanOrEqual(MIN_VALID_SHARE);
      },
    );

    it(
      'R-CREDIT-1: a package with global authors and the Siqraft credit block dumps and plays',
      { timeout: 300_000 },
      () => {
        const dir = workDir('siqraft-credit-oracle-');
        const file = packagePath(dir);
        try {
          for (const language of ['ru', 'en']) {
            const base = createTestPackage();
            // The common shape of a real package: global authors, the credit
            // block in `info.comments`, one ordinary round with typed questions
            // and no media. Typed script steps are a separate SIPackages defect
            // (R-ORACLE-INFO §1.2), so drop the fixture's `script`; typed
            // question types without a script are the case under test.
            const ordinaryRound = base.rounds.slice(0, 1).map((round) => ({
              ...round,
              themes: round.themes.map((theme) => ({
                ...theme,
                questions: theme.questions.map((question) => ({ ...question, script: null })),
              })),
            }));
            const pkg = applyOp({ ...base, language, rounds: ordinaryRound }, 'package.setCredit', {
              enabled: true,
            }).pkg;

            expect(pkg.global.authors.length).toBeGreaterThan(0);
            expect(pkg.info.comments).toContain(creditBlockFor(language));
            expect(pkg.rounds.map((round) => round.type)).toEqual(['standart']);
            expect(
              pkg.rounds[0]?.themes.flatMap((theme) =>
                theme.questions.map((question) => question.type),
              ),
            ).toContain('secret');

            fs?.writeFileSync(file, writePackage(pkg));

            const coreDump = dumpPackage(pkg);
            const oracle = oracleDump(file);
            expect(dumpDifferences(coreDump, oracle), language).toEqual([]);

            // SIPackages keeps both halves only because the writer puts a
            // whitespace node between `</global>` and `<info>`
            // (docs/research/oracle-info.md §4).
            const dumped = JSON.parse(oracle) as {
              package: {
                global: { authors: readonly { id: string }[] };
                info: { comments: string };
              };
            };
            expect(
              dumped.package.global.authors.map((author) => author.id),
              language,
            ).toEqual(['a1']);
            expect(dumped.package.info.comments, language).toContain(creditBlockFor(language));

            const check = oracleCheck(file);
            expect(check.ok, `${language}: ${JSON.stringify(check.errors ?? [])}`).toBe(true);

            const report = oraclePlay(file);
            const detail = `${language}: ${JSON.stringify(report, null, 2)}\n`;
            expect(report.ok, detail).toBe(true);
            // oraclePlay runs `--rules all`, i.e. the simple and classic sets.
            expect((report.results ?? []).map((result) => result.rules)).toEqual([
              'simple',
              'classic',
            ]);
            for (const result of report.results ?? []) {
              expect(result.unsupported ?? [], detail).toEqual([]);
              expect(result.missingMedia ?? [], detail).toEqual([]);
              expect(result.errors ?? [], detail).toEqual([]);
            }
          }
        } finally {
          fs?.rmSync(dir, { recursive: true, force: true });
        }
      },
    );

    afterAll(() => {
      if (fs === undefined || path === undefined) {
        return;
      }
      const summary = {
        generatedAt: new Date().toISOString(),
        seed: SEED,
        numRuns: NUM_RUNS,
        invF1: {
          runs: stats.f1Runs,
          failures: stats.f1Failures,
        },
        invG2: {
          runs: stats.playRuns,
          valid: stats.playValid,
          skipped: stats.playSkipped,
          failures: stats.playFailures,
          validShare: stats.playValid / Math.max(1, stats.playRuns),
        },
      };
      writeArtifact('oracle-summary.json', `${JSON.stringify(summary, null, 2)}\n`);
      nodeConsole?.info(`C13: seed ${SEED}, summary in ${repoArtifacts('C13')}`);
    });
  },
);
