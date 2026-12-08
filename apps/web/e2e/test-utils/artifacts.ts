import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

/**
 * X06: acceptance screenshots are opt-in. `make e2e-web` and CI run the
 * functional project without writing `Artifacts/*`; set `SIQRAFT_SHOTS=1` to
 * capture the review shots locally.
 */
export function shotsEnabled(): boolean {
  return process.env['SIQRAFT_SHOTS'] === '1';
}

/** `<home>/personal/siqraft/Artifacts/<ticket>`, where the review docs expect it. */
export function artifactDir(ticket: string): string {
  return join(homedir(), 'personal', 'siqraft', 'Artifacts', ticket);
}

/** Creates a screenshot folder (with parents) and returns its path. */
export async function ensureDir(dir: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  return dir;
}

/**
 * Writes one acceptance screenshot for `ticket` when `SIQRAFT_SHOTS=1`.
 * Returns whether a file was written, so the run reports skipped shots.
 */
export async function capture(page: Page, ticket: string, name: string): Promise<boolean> {
  if (!shotsEnabled()) {
    return false;
  }
  const dir = await ensureDir(artifactDir(ticket));
  await page.screenshot({ path: join(dir, name), animations: 'disabled' });
  return true;
}

/**
 * Writes a README/itch screenshot. The `screenshots` Playwright project is
 * started explicitly to generate these files, so they are always written.
 */
export async function writeShot(page: Page, dir: string, name: string): Promise<void> {
  await ensureDir(dir);
  await page.screenshot({ path: join(dir, name), animations: 'disabled' });
}
