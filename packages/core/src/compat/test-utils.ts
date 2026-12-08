/**
 * Shared oracle process helpers for C07/C13/C14 suites.
 *
 * INV-M6 keeps `packages/core` free of `node:*` imports, so the module obtains
 * Node built-ins through `process.getBuiltinModule` (Node 22) with local types.
 * dependency-cruiser allows this file: its path matches `/test-utils`.
 */

export interface FsModule {
  existsSync(path: string): boolean;
  readFileSync(path: string): Uint8Array;
  writeFileSync(path: string, data: string | Uint8Array): void;
  mkdirSync(path: string, options: { recursive: boolean }): void;
  mkdtempSync(prefix: string): string;
  rmSync(path: string, options: { recursive: boolean; force: boolean }): void;
}

export interface PathModule {
  join(...parts: string[]): string;
  dirname(path: string): string;
  relative(from: string, to: string): string;
}

export interface OsModule {
  homedir(): string;
  tmpdir(): string;
}

export interface SpawnResult {
  status: number | null;
  stdout: string | Uint8Array | null;
  stderr: string | Uint8Array | null;
}

export interface ChildProcessModule {
  spawnSync(
    file: string,
    args: readonly string[],
    options: { maxBuffer: number; encoding: 'utf8' },
  ): SpawnResult;
}

export interface NodeProcess {
  cwd(): string;
  readonly env: Readonly<Record<string, string | undefined>>;
  getBuiltinModule?(id: string): unknown;
}

export interface ConsoleLike {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
}

export const nodeProcess = (globalThis as { process?: NodeProcess }).process;
export const nodeConsole = (globalThis as { console?: ConsoleLike }).console;
export const fs = nodeProcess?.getBuiltinModule?.('node:fs') as FsModule | undefined;
export const path = nodeProcess?.getBuiltinModule?.('node:path') as PathModule | undefined;
export const os = nodeProcess?.getBuiltinModule?.('node:os') as OsModule | undefined;
export const childProcess = nodeProcess?.getBuiltinModule?.('node:child_process') as
  ChildProcessModule | undefined;

/** docs/tickets/C07.md: oracle suites run only on demand or in `make oracle-test`. */
const SKIP_ENV = nodeProcess?.env.SIQRAFT_ORACLE === '0';
export const IS_CI = nodeProcess?.env.CI === 'true';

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

export const REPO_ROOT = findRepoRoot();
export const ORACLE_DLL_PATH = path === undefined ? ORACLE_DLL : path.join(REPO_ROOT, ORACLE_DLL);

/** `ARTIFACTS_DIR` overrides the repo folder, mirroring the C07 Makefile targets. */
export function repoArtifacts(name: string): string {
  const override = nodeProcess?.env.ARTIFACTS_DIR;
  if (override !== undefined && override !== '') {
    return override;
  }
  return path === undefined ? `Artifacts/${name}` : path.join(REPO_ROOT, 'Artifacts', name);
}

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

export const DOTNET = findDotnet();

/** Reason to skip an oracle suite, or `undefined` when it can run. */
export function oracleSkipReason(): string | undefined {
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

export interface OracleRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export function oracle(args: readonly string[]): OracleRun {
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

export function oracleDump(file: string): string {
  const result = oracle(['dump', file]);
  if (result.status !== 0) {
    throw new Error(`oracle dump ${file} exited with ${result.status}: ${result.stderr}`);
  }
  return result.stdout;
}

export interface CheckReport {
  readonly ok: boolean;
  readonly errors?: readonly { readonly code: string; readonly path: string }[];
}

export function oracleCheck(file: string): CheckReport {
  const result = oracle(['check', file]);
  try {
    return JSON.parse(result.stdout) as CheckReport;
  } catch {
    throw new Error(`oracle check ${file} returned no JSON: ${result.stderr}`);
  }
}

export interface PlayResult {
  readonly rules?: string;
  readonly unsupported?: readonly string[];
  readonly missingMedia?: readonly string[];
  readonly errors?: readonly string[];
}

export interface PlayReport {
  readonly ok: boolean;
  readonly results?: readonly PlayResult[];
}

export function oraclePlay(file: string): PlayReport {
  const result = oracle(['play', file]);
  try {
    return JSON.parse(result.stdout) as PlayReport;
  } catch {
    throw new Error(`oracle play ${file} returned no JSON: ${result.stderr}`);
  }
}

/** First difference between two parsed values, reported as a JSON path. */
export function firstDifference(
  expected: unknown,
  actual: unknown,
  where = '$',
): string | undefined {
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

export function dumpDifferences(coreDump: string, oracleReport: string): string[] {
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

export function dumpDifference(coreDump: string, oracleReport: string): string | undefined {
  return dumpDifferences(coreDump, oracleReport)[0];
}
