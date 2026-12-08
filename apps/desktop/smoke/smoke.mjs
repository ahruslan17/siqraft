import { _electron as electron } from '@playwright/test';
import { statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = resolve(HERE, '..');
const REPO_ROOT = resolve(APP_ROOT, '../..');
const MAIN = join(APP_ROOT, 'dist/main.js');
const FIXTURE = join(REPO_ROOT, 'fixtures/si/test.siq');
const PACKAGE = resolve(process.env['SIQRAFT_SMOKE_PACKAGE'] ?? FIXTURE);
const ARTIFACTS_DIR = join(process.env['HOME'] ?? '.', 'personal/siqraft/Artifacts/P01');
const SANDBOX_HELPER = join(REPO_ROOT, 'node_modules/electron/dist/chrome-sandbox');

/** Chromium needs either user namespaces or a root-owned SUID sandbox helper. */
function hasUsableSandbox() {
  try {
    const info = statSync(SANDBOX_HELPER);
    return info.uid === 0 && (info.mode & 0o4000) !== 0;
  } catch {
    return false;
  }
}

// P02 packages the SUID helper; in an uninstalled development tree Chromium
// cannot start its sandbox, so the smoke run opts out. The window itself still
// creates a sandboxed renderer (`webPreferences.sandbox: true`).
const extraArgs =
  process.env['SIQRAFT_SMOKE_NO_SANDBOX'] === '1' || !hasUsableSandbox() ? ['--no-sandbox'] : [];

const app = await electron.launch({
  args: [...extraArgs, MAIN, PACKAGE],
  cwd: REPO_ROOT,
  env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
});

try {
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await page.getByTestId('editor-pane').waitFor({ state: 'visible', timeout: 30_000 });
  await page.getByTestId('tree-panel').waitFor({ state: 'visible', timeout: 30_000 });
  await page
    .locator('[data-kind="question"]')
    .first()
    .waitFor({ state: 'visible', timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);

  const bridge = await page.evaluate(() => ({
    present: typeof window.siqraftDesktop === 'object',
    openDialog: typeof window.siqraftDesktop?.openDialog === 'function',
    saveDialog: typeof window.siqraftDesktop?.saveDialog === 'function',
    setDirty: typeof window.siqraftDesktop?.setDirty === 'function',
    cancelPendingClose: typeof window.siqraftDesktop?.cancelPendingClose === 'function',
  }));
  if (
    !bridge.present ||
    !bridge.openDialog ||
    !bridge.saveDialog ||
    !bridge.setDirty ||
    !bridge.cancelPendingClose
  ) {
    throw new Error(`preload bridge is incomplete: ${JSON.stringify(bridge)}`);
  }

  await mkdir(ARTIFACTS_DIR, { recursive: true });
  const screenshot = join(ARTIFACTS_DIR, 'desktop-smoke.png');
  await page.screenshot({ path: screenshot, animations: 'disabled' });
  console.log(`screenshot: ${screenshot}`);
} finally {
  await app.close().catch(() => {});
}

console.log('electron smoke: ok');
