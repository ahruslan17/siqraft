import { createHash } from 'node:crypto';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Points the pinned-agent check at a fake ACP script (H03). The server verifies
 * the digest from `opencode.lock.json` (INV-H3), so the wrapper is hashed and
 * the lock file is written next to it.
 */
export async function prepareFakeOpencode(
  dataDir: string,
  agentPath: string,
  scenario?: string,
  extraEnv: Readonly<Record<string, string>> = {},
): Promise<{ bin: string; lock: string }> {
  const bin = join(dataDir, 'opencode-fake.sh');
  const scenarioLine =
    scenario === undefined ? '' : `export FAKE_AGENT_SCRIPT=${JSON.stringify(scenario)}\n`;
  const envLines = Object.entries(extraEnv)
    .map(([name, value]) => `export ${name}=${JSON.stringify(value)}\n`)
    .join('');
  await writeFile(
    bin,
    `#!/bin/sh\n${scenarioLine}${envLines}exec ${JSON.stringify(process.execPath)} --experimental-strip-types ${JSON.stringify(agentPath)} "$@"\n`,
    'utf8',
  );
  await chmod(bin, 0o755);
  const digest = createHash('sha256')
    .update(await readFile(bin))
    .digest('hex');
  const lock = join(dataDir, 'opencode-fake.lock.json');
  await writeFile(
    lock,
    JSON.stringify({
      platforms: { [`${process.platform}-${process.arch}`]: { binarySha256: digest } },
    }),
    'utf8',
  );
  return { bin, lock };
}
