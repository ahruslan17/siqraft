import { describe, expect, it } from 'vitest';

import { decodeUtf8 } from '../container/utf8.js';
import type { Package } from '../model/index.js';
import { readPackage } from './read.js';
import { childElements, firstChild, parseXml } from './tree.js';
import { writeContentXml, type FileHash } from './write.js';

/**
 * INV-M6 forbids `node:*` imports in `packages/core`, including tests, so the
 * oracle test obtains the builtins through `process.getBuiltinModule` (Node 22)
 * without a static dependency edge.
 */
interface ExecOptions {
  readonly cwd?: string;
  readonly stdio?: 'ignore';
  readonly maxBuffer?: number;
}

interface FsModule {
  existsSync(path: string): boolean;
  readFileSync(path: string): Uint8Array;
  readdirSync(path: string): string[];
  mkdtempSync(prefix: string): string;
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
  execFileSync(file: string, args: readonly string[], options?: ExecOptions): Uint8Array;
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

/** `<files>` entries from the oracle output, in the order the oracle wrote them. */
function fileHashesFromXml(contentXml: Uint8Array): FileHash[] {
  const root = parseXml(contentXml);
  const files = firstChild(root, 'files');
  if (files === undefined) {
    return [];
  }
  return childElements(files, 'file').map((file) => ({
    key: file.attributes.get('name') ?? '',
    sha256: file.attributes.get('hash') ?? '',
  }));
}

/** Content fields only, without in-memory node ids. */
function contentModel(pkg: Package): unknown {
  return {
    name: pkg.name,
    packageId: pkg.packageId,
    restriction: pkg.restriction,
    date: pkg.date,
    publisher: pkg.publisher,
    contactUri: pkg.contactUri,
    difficulty: pkg.difficulty,
    logo: pkg.logo,
    language: pkg.language,
    tags: pkg.tags,
    global: pkg.global,
    info: pkg.info,
    rounds: pkg.rounds.map((round) => ({
      name: round.name,
      type: round.type,
      info: round.info,
      themes: round.themes.map((theme) => ({
        name: theme.name,
        info: theme.info,
        questions: theme.questions.map((question) => ({
          price: question.price,
          type: question.type,
          info: question.info,
          script: question.script,
          params: question.params,
          right: question.right,
          wrong: question.wrong,
        })),
      })),
    })),
  };
}

function describeDifference(actual: Uint8Array, expected: Uint8Array): string | undefined {
  const length = Math.max(actual.length, expected.length);
  for (let index = 0; index < length; index += 1) {
    if (actual[index] !== expected[index]) {
      const start = Math.max(0, index - 60);
      const end = index + 60;
      const actualSnippet = decodeUtf8(actual.subarray(start, end), false);
      const expectedSnippet = decodeUtf8(expected.subarray(start, end), false);
      return (
        `First difference at byte ${index} (actual ${actual.length} bytes, ` +
        `expected ${expected.length} bytes)\nactual:   ${JSON.stringify(actualSnippet)}\n` +
        `expected: ${JSON.stringify(expectedSnippet)}`
      );
    }
  }
  return undefined;
}

const oracle = resolveOracle();
const fixtures = collectFixtures();

describe.skipIf(oracle === undefined)('writeContentXml vs oracle', () => {
  for (const fixture of fixtures) {
    it(`writes ${fixture.name} like oracle reemit`, (ctx) => {
      if (oracle === undefined || fs === undefined || path === undefined || os === undefined) {
        throw new Error('Oracle is not available');
      }
      const childProcess = nodeProcess?.getBuiltinModule?.('node:child_process') as
        ChildProcessModule | undefined;
      if (childProcess === undefined) {
        throw new Error('node:child_process is not available');
      }

      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'siqraft-c04-'));
      try {
        const reemitted = path.join(dir, 'reemitted.siq');
        childProcess.execFileSync(oracle.dotnet, [oracle.dll, 'reemit', fixture.file, reemitted], {
          stdio: 'ignore',
          maxBuffer: 256 * 1024 * 1024,
        });
        const oracleBytes = childProcess.execFileSync(
          oracle.dotnet,
          [oracle.dll, 'content-xml', reemitted],
          { maxBuffer: 256 * 1024 * 1024 },
        );

        const original = readPackage(fs.readFileSync(fixture.file)).package;
        // SIPackages 5bf9de6 misreads pretty-printed `script` fixtures (it
        // merges steps and drops later questions), so for those its output is
        // not a reference for the model we read. Only compare when the oracle
        // itself read the same model from the package.
        const reintroduced = readPackage(fs.readFileSync(reemitted)).package;
        if (JSON.stringify(contentModel(original)) !== JSON.stringify(contentModel(reintroduced))) {
          ctx.skip();
          return;
        }

        const actual = writeContentXml(original, {
          fileHashes: fileHashesFromXml(oracleBytes),
        });

        expect(describeDifference(actual, oracleBytes)).toBeUndefined();
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});
