import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';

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
      'R-CREDIT-1: a package with the Siqraft credit block dumps and plays',
      { timeout: 300_000 },
      () => {
        const dir = workDir('siqraft-credit-oracle-');
        const file = packagePath(dir);
        try {
          for (const language of ['ru', 'en']) {
            const base = createTestPackage();
            // Keep the credit the only thing under test: the pinned SIPackages
            // consumes the rest of the document on a typed script step and
            // misreads `<info>` right after a non-empty `<global>` (the known
            // defects in oracle.test.ts), so use the final round, which has
            // neither, and no global authors.
            const pkg = applyOp(
              {
                ...base,
                language,
                global: { authors: [], sources: [] },
                rounds: base.rounds.slice(1),
              },
              'package.setCredit',
              { enabled: true },
            ).pkg;
            fs?.writeFileSync(file, writePackage(pkg));

            const coreDump = dumpPackage(pkg);
            const oracle = oracleDump(file);
            expect(dumpDifferences(coreDump, oracle), language).toEqual([]);

            const report = oraclePlay(file);
            const detail = `${language}: ${JSON.stringify(report, null, 2)}\n`;
            expect(report.ok, detail).toBe(true);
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
