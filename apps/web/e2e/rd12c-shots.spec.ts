import { expect, test, type Page } from '@playwright/test';

import { artifactDir, writeShot } from './test-utils/artifacts.js';
import { createTempDir, removeTempDir, startDirServer } from './test-utils/dir-server.js';

/**
 * RD12c acceptance shots: the start screen with three recent packages (light
 * and dark), the start screen without recents (light), and the recovery banner
 * (light).
 */

interface RecentSeed {
  readonly name: string;
  readonly daysAgo: number;
  readonly hour: number;
}

const RECENTS: readonly RecentSeed[] = [
  { name: 'Пражский замок.siq', daysAgo: 0, hour: 11 },
  { name: 'Космос.siq', daysAgo: 1, hour: 18 },
  { name: 'История России.siq', daysAgo: 3, hour: 9 },
];

async function prepare(
  page: Page,
  theme: 'light' | 'dark',
  recents: readonly RecentSeed[] = RECENTS,
): Promise<void> {
  const seed = recents.map((entry) => {
    const date = new Date();
    date.setDate(date.getDate() - entry.daysAgo);
    date.setHours(entry.hour, 0, 0, 0);
    return { name: entry.name, openedAt: date.getTime() };
  });
  await page.addInitScript(
    ({ mode, list }: { mode: string; list: readonly { name: string; openedAt: number }[] }) => {
      window.localStorage.setItem('siqraft.theme', mode);
      window.localStorage.setItem('siqraft.lang', 'ru');
      window.localStorage.setItem('siqraft.recent', JSON.stringify(list));
    },
    { mode: theme, list: seed },
  );
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate(() => document.fonts.ready);
  await writeShot(page, artifactDir('RD12c'), name);
}

/** JSON-RPC over the page's own WebSocket, so the Origin check passes. */
async function rpc(page: Page, method: string, params: Record<string, unknown>): Promise<unknown> {
  return page.evaluate(
    async ({ rpcMethod, rpcParams }: { rpcMethod: string; rpcParams: Record<string, unknown> }) => {
      const token = new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
      const socket = new WebSocket(`ws://${window.location.host}/ws`);
      await new Promise<void>((resolve, reject) => {
        socket.onopen = () => resolve();
        socket.onerror = () => reject(new Error('WS connect failed'));
      });

      let nextId = 1;
      const pending = new Map<number, (message: Record<string, unknown>) => void>();
      socket.onmessage = (event: MessageEvent) => {
        const message = JSON.parse(String(event.data)) as Record<string, unknown>;
        const id = message['id'];
        if (typeof id === 'number') {
          pending.get(id)?.(message);
        }
      };

      const call = (name: string, args: unknown): Promise<unknown> =>
        new Promise((resolve, reject) => {
          const id = nextId;
          nextId += 1;
          pending.set(id, (message) => {
            if (message['error'] !== undefined) {
              reject(new Error(JSON.stringify(message['error'])));
            } else {
              resolve(message['result']);
            }
          });
          socket.send(JSON.stringify({ jsonrpc: '2.0', id, method: name, params: args }));
        });

      try {
        await call('auth', { token });
        return await call(rpcMethod, rpcParams);
      } finally {
        socket.close();
      }
    },
    { rpcMethod: method, rpcParams: params },
  );
}

for (const theme of ['light', 'dark'] as const) {
  test(`RD12c start screen with three recents, ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await page.goto('/');
    await expect(page.getByText('Пражский замок.siq')).toBeVisible();
    await expect(page.getByText('Космос.siq')).toBeVisible();
    await expect(page.getByText('История России.siq')).toBeVisible();
    await screenshot(page, `start-recents-${theme}.png`);
    if (theme === 'light') {
      await writeShot(page, artifactDir('RDP2'), 'start-light.png');
    }
  });
}

test('RD12c start screen without recents, light', async ({ page }) => {
  await prepare(page, 'light', []);
  await page.goto('/');
  await expect(page.getByText('Пусто. Откройте файл .siq — он появится здесь.')).toBeVisible();
  await screenshot(page, 'start-no-recents-light.png');
});

test('RD12c recovery banner, light', async ({ page }) => {
  test.setTimeout(120_000);
  const dir = await createTempDir();
  let server = await startDirServer(dir);

  try {
    await prepare(page, 'light', []);
    await page.goto(server.url);
    const created = (await rpc(page, 'doc.new', { name: '' })) as { readonly docId: string };
    await rpc(page, 'doc.apply', {
      docId: created.docId,
      call: { op: 'round.add', params: { name: 'Draft round' } },
    });
    // Give the coalescing journal writer time to reach the disk before SIGKILL.
    await page.waitForTimeout(900);

    await server.kill();
    server = await startDirServer(dir);
    await page.goto(server.url);
    const banner = page.getByTestId('recovery-banner');
    await expect(banner).toBeVisible();
    await expect(page.getByTestId('recovery-item')).toContainText('Без названия');
    await screenshot(page, 'recovery-light.png');
  } finally {
    await server.stop();
    await removeTempDir(dir);
  }
});
