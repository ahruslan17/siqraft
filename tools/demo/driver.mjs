/**
 * Drives one demo take of the packaged Siqraft app on Xvfb: configures the live
 * DeepSeek provider through the app RPC (the key never reaches the screen or the
 * recording), then plays the ticket scenario with real X input (`xdotool`) while
 * `ffmpeg -f x11grab` records the display.
 *
 * Usage: node tools/demo/driver.mjs --repo <checkout> --out <take-dir> --take N
 *        [--pack <seed.siq>] [--model deepseek-v4-pro]
 *
 * Requires: DISPLAY (Xvfb already running), siqraft key file path in
 * SIQRAFT_DEMO_KEY_FILE, xdotool, ffmpeg.
 */
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, createWriteStream } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const args = process.argv.slice(2);
function arg(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
}

const repo = arg('repo', process.cwd());
const out = arg('out', '/tmp/siqraft-demo-next/take');
const packSrc = arg('pack', '/tmp/siqraft-demo/prague.siq');
const model = arg('model', 'deepseek-v4-pro');
const take = arg('take', '1');
const display = process.env['DISPLAY'] ?? ':99';
const keyFile = process.env['SIQRAFT_DEMO_KEY_FILE'];
const appBinary = join(repo, 'dist/linux-unpacked/siqraft-desktop');
const baseURL = 'https://api.deepseek.com/v1';

if (keyFile === undefined) {
  throw new Error('SIQRAFT_DEMO_KEY_FILE is not set');
}

const { _electron: electron } = await import(
  pathToFileURL(join(repo, 'node_modules/@playwright/test/index.mjs')).href
);
const { default: WebSocket } = await import(
  pathToFileURL(join(repo, 'node_modules/ws/index.js')).href
);

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const progressFile = join(out, 'progress.log');
function log(message) {
  console.log(message);
  appendFileSync(progressFile, `${new Date().toISOString()} ${message}\n`);
}
const root = join(out, 'profile');
const pack = join(out, `quiz-prague-take-${take}.siq`);
await copyFile(packSrc, pack);

function xdo(...argv) {
  return execFileSync('xdotool', argv, { env: { ...process.env, DISPLAY: display } });
}
function focusMain() {
  const ids = xdo('search', '--name', '^Siqraft$').toString().trim().split('\n').filter(Boolean);
  const id = ids[ids.length - 1];
  if (id === undefined) throw new Error('the Siqraft window is gone');
  xdo('windowraise', id);
  xdo('windowfocus', id);
  return id;
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class Rpc {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.pending = new Map();
    ws.on('message', (data) => {
      const text = Array.isArray(data) ? Buffer.concat(data).toString() : data.toString();
      const message = JSON.parse(text);
      if (message.method !== undefined || typeof message.id !== 'number') return;
      const pending = this.pending.get(message.id);
      if (pending === undefined) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
  }
  static async connect(page) {
    const url = new URL(page.url());
    const token = new URLSearchParams(url.hash.replace(/^#/, '')).get('token');
    const ws = new WebSocket(`ws://127.0.0.1:${url.port}/ws`, {
      origin: `http://127.0.0.1:${url.port}`,
    });
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    const rpc = new Rpc(ws);
    await rpc.call('auth', { token });
    return rpc;
  }
  call(method, params) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    });
  }
}

const env = { ...process.env, DISPLAY: display };
for (const name of ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME']) {
  env[name] = join(root, name.toLowerCase());
}
env['HOME'] = join(root, 'home');
env['ELECTRON_DISABLE_SECURITY_WARNINGS'] = '1';
await mkdir(env['HOME'], { recursive: true });
const dataDir = join(env['XDG_DATA_HOME'], 'siqraft');

log(`[take ${take}] launching app`);
const app = await electron.launch({
  executablePath: appBinary,
  args: ['--no-sandbox', pack],
  cwd: repo,
  env,
  timeout: 120_000,
});
const appLog = createWriteStream(join(out, 'app.log'));
app.process().stderr?.on('data', (chunk) => appLog.write(chunk));
app.process().stdout?.on('data', (chunk) => appLog.write(chunk));
const page = await app.firstWindow({ timeout: 60_000 });
await page.waitForLoadState('domcontentloaded');
await page.evaluate(() => {
  localStorage.setItem('siqraft.lang', 'ru');
  localStorage.setItem('siqraft.theme', 'dark');
});
await page.reload({ waitUntil: 'domcontentloaded' });
log('window ready');
await page.getByTestId('tree-panel').waitFor({ timeout: 60_000 });

const win = await app.browserWindow(page);
await win.evaluate((w) => w.setBounds({ x: 0, y: 0, width: 1280, height: 800 }));

log('connecting rpc');
const rpc = await Rpc.connect(page);
const key = (await readFile(keyFile, 'utf8')).trim();
const set = await rpc.call('settings.setCustom', { baseURL, apiKey: key });
if (!set.models.includes(model)) {
  throw new Error(`model ${model} is not offered: ${set.models.join(', ')}`);
}
await rpc.call('settings.setDefaultModel', { model });
log('settings saved, reloading');
await page.reload({ waitUntil: 'domcontentloaded' });
await page.getByTestId('tree-panel').waitFor({ timeout: 60_000 });
await page
  .locator('[data-testid="chat-model"]')
  .filter({ hasNotText: 'не подключена' })
  .first()
  .waitFor({ timeout: 30_000 });
await sleep(800);

// Fullscreen hides the menu bar: View -> Full Screen.
xdo('mousemove', '85', '12', 'sleep', '0.25', 'click', '1');
await sleep(900);
xdo('mousemove', '120', '272', 'sleep', '0.3', 'click', '1');
await sleep(1200);
xdo('mousemove', '640', '760');
await sleep(300);

log('fullscreen done, recording');
// Seed frames dir and contact timing log.
const framesDir = join(out, 'frames');
await mkdir(framesDir, { recursive: true });
const events = { take: Number(take), model, startedAt: new Date().toISOString() };
async function frame(name) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(framesDir, `${name}.png`) });
  events[name] = Number(((Date.now() - recStart) / 1000).toFixed(3));
}

const video = join(out, `raw-take-${take}.mp4`);
const ffmpeg = spawn(
  'ffmpeg',
  [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'x11grab',
    '-draw_mouse',
    '1',
    '-video_size',
    '1280x800',
    '-framerate',
    '15',
    '-i',
    display,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    video,
  ],
  { env, stdio: ['ignore', 'ignore', 'inherit'] },
);
const recStart = Date.now();
await sleep(600);
await frame('01-start');

// 1. The cursor picks the round in the tree.
xdo(
  'mousemove',
  '420',
  '520',
  'sleep',
  '0.15',
  'mousemove',
  '190',
  '300',
  'sleep',
  '0.15',
  'mousemove',
  '95',
  '151',
  'sleep',
  '0.25',
  'click',
  '1',
);
await sleep(700);

// 2. The prompt is typed into the chat, visibly.
xdo(
  'mousemove',
  '910',
  '690',
  'sleep',
  '0.2',
  'mousemove',
  '1090',
  '718',
  'sleep',
  '0.3',
  'click',
  '1',
);
await sleep(500);
xdo('type', '--delay', '55', 'Сделай тему про пражское метро на 5 вопросов');
await sleep(500);
await frame('02-typed');
xdo('key', 'Return');
events.sentAt = Number(((Date.now() - recStart) / 1000).toFixed(3));

// 3. Watch the agent: first tool cards, new theme in the tree, final answer.
const dbPath = join(dataDir, 'agent/data/opencode/opencode.db');
function idleCount() {
  try {
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const row = db.prepare("select count(*) as c from session_message where type = 'idle'").get();
    db.close();
    return Number(row.c);
  } catch {
    return -1;
  }
}
const treeText = async () => page.getByTestId('tree-panel').innerText();
const composerDisabled = async () =>
  page.evaluate(() => {
    const area = document.querySelector('textarea[aria-label]');
    return area instanceof HTMLTextAreaElement ? area.disabled : false;
  });
const idleBefore = Math.max(idleCount(), 0);
let firstCard = false;
let themeSeen = false;
const deadline = Date.now() + 180_000;
let lastLog = 0;
while (Date.now() < deadline) {
  const cards = await page.locator('[data-testid="chat-tool-card"]').count();
  const tree = await treeText();
  if (!firstCard && cards >= 3) {
    firstCard = true;
    await frame('03-cards');
  }
  if (!themeSeen && tree.includes('Пражское метро')) {
    themeSeen = true;
    await frame('04-theme-in-tree');
  }
  const idle = idleCount();
  if (idle >= 0 && idle > idleBefore) break;
  if (Date.now() - lastLog > 5000) {
    lastLog = Date.now();
    log(
      `waiting: cards=${cards} theme=${themeSeen} idle=${idle} disabled=${await composerDisabled()}`,
    );
  }
  await sleep(250);
}
events.doneAt = Number(((Date.now() - recStart) / 1000).toFixed(3));
if (!themeSeen) {
  // The apply step may land between the last poll and the idle event.
  const tree = await treeText();
  if (!tree.includes('Пражское метро')) throw new Error('the agent did not add the theme');
  await sleep(600);
  await frame('04-theme-in-tree');
  themeSeen = true;
}
log(`agent finished: idle=${idleCount()} disabled=${await composerDisabled()}`);
await sleep(1500);
await frame('05-final-answer');

// 4. Open one of the new questions.
focusMain();
xdo(
  'mousemove',
  '260',
  '420',
  'sleep',
  '0.2',
  'mousemove',
  '115',
  '372',
  'sleep',
  '0.3',
  'click',
  '1',
);
await sleep(900);
await frame('06-editor-question');
const editor = await page.getByTestId('editor-pane').innerText();
log(`editor after click: ${editor.slice(0, 60).replace(/\n/g, ' | ')}`);

// 5. Save and hold the saved state.
focusMain();
xdo('key', 'ctrl+s');
const saveDeadline = Date.now() + 20_000;
let saved = false;
for (;;) {
  const text = await page.locator('header').innerText();
  if (!text.includes('не сохранено')) {
    saved = true;
    break;
  }
  if (Date.now() > saveDeadline) break;
  await sleep(150);
}
log(`saved=${saved}`);
if (!saved) throw new Error('Ctrl+S did not clear the unsaved marker');
events.savedAt = Number(((Date.now() - recStart) / 1000).toFixed(3));

// 6. Bring the agent's closing summary into view: the chat can jump back to
// the top when a node is selected, and the final frame must show the answer.
function chatScroll() {
  return page.evaluate(() => {
    const cards = [...document.querySelectorAll('[data-testid="chat-tool-card"]')];
    const last = cards[cards.length - 1];
    let el = last?.parentElement ?? null;
    while (el !== null && el.scrollHeight <= el.clientHeight + 2) el = el.parentElement;
    if (el === null) return null;
    return { top: el.scrollTop, height: el.scrollHeight, view: el.clientHeight };
  });
}
focusMain();
xdo('mousemove', '1120', '420', 'sleep', '0.2');
for (let step = 0; step < 40; step += 1) {
  const box = await chatScroll();
  if (box === null || box.top + box.view >= box.height - 4) break;
  xdo('click', '5');
  await sleep(120);
}
await sleep(500);
events.scrolledAt = Number(((Date.now() - recStart) / 1000).toFixed(3));
await frame('07-saved');
await sleep(2500);

ffmpeg.kill('SIGINT');
await new Promise((resolve) => ffmpeg.once('exit', resolve));
events.endedAt = Number(((Date.now() - recStart) / 1000).toFixed(3));

// Collected evidence for the report (no keys involved).
const tree = await page.evaluate(
  () => document.querySelector('[data-testid="tree-panel"]')?.innerText ?? '',
);
const chat = await page.evaluate(() => document.body.innerText);
const savedFile = await readFile(pack);
await writeFile(join(out, 'take.json'), `${JSON.stringify({ ...events, tree }, null, 2)}\n`);
await writeFile(join(out, 'chat.txt'), chat);
await writeFile(join(out, 'saved-package.siq'), savedFile);

console.log(JSON.stringify(events, null, 1));
await page
  .evaluate(() => {
    window.siqraftDesktop?.setDirty?.(false);
  })
  .catch(() => {});
rpc.ws.terminate();
await app.close().catch(() => {});
console.log(`[take ${take}] done: ${video}`);
