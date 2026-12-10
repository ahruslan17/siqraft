/**
 * Drives one demo take of the packaged Siqraft app on Xvfb: configures the live
 * DeepSeek provider through the app RPC (the key never reaches the screen or the
 * recording), then plays the scenario with real X input (`xdotool`) while
 * `ffmpeg -f x11grab` records the display.
 *
 * A scenario is a module in `tools/demo/scenarios/`. It declares the package
 * seed and the prompt, and provides hooks: what to select before the prompt,
 * what "the agent finished" means (a content check, never a timer), and the
 * final frame. See `tools/demo/README.md`.
 *
 * Usage: node tools/demo/driver.mjs --repo <checkout> --scenario <file.mjs>
 *        --out <take-dir> --take N [--pack <seed.siq>] [--model deepseek-v4-pro]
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
const scenarioFile = arg('scenario', join(repo, 'tools/demo/scenarios/readme.mjs'));
const out = arg('out', '/tmp/siqraft-demo/take');
const packSrc = arg('pack', '/tmp/siqraft-demo/quiz-prague.siq');
const model = arg('model', 'deepseek-v4-pro');
const take = arg('take', '1');
const display = process.env['DISPLAY'] ?? ':99';
const keyFile = process.env['SIQRAFT_DEMO_KEY_FILE'];
const appBinary = join(repo, 'dist/linux-unpacked/siqraft-desktop');
const baseURL = 'https://api.deepseek.com/v1';

if (keyFile === undefined) {
  throw new Error('SIQRAFT_DEMO_KEY_FILE is not set');
}

const scenario = (await import(pathToFileURL(scenarioFile).href)).default;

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
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function focusMain() {
  const ids = xdo('search', '--name', '^Siqraft$').toString().trim().split('\n').filter(Boolean);
  const id = ids[ids.length - 1];
  if (id === undefined) throw new Error('the Siqraft window is gone');
  xdo('windowraise', id);
  xdo('windowfocus', id);
  return id;
}
function mousePosition() {
  const text = xdo('getmouselocation', '--shell').toString();
  const read = (key) => Number(text.match(new RegExp(`${key}=(-?\\d+)`))?.[1] ?? 0);
  return { x: read('X'), y: read('Y') };
}
/** Moves the real X cursor in a few steps so the recording shows the motion. */
async function moveMouse(x, y) {
  const from = mousePosition();
  for (let step = 1; step <= 3; step += 1) {
    const nextX = Math.round(from.x + ((x - from.x) * step) / 3);
    const nextY = Math.round(from.y + ((y - from.y) * step) / 3);
    xdo('mousemove', String(nextX), String(nextY));
    await sleep(70);
  }
}
/** Clicks a locator with the real cursor (not Playwright's synthetic click). */
async function clickLocator(locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box === null) throw new Error('the element to click is not visible');
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  await moveMouse(x, y);
  xdo('click', '1');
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

log(`[take ${take}] launching app (${scenario.name})`);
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

// The open document lets a scenario check the live (unsaved) package model:
// `ctx.query` runs the core read-only queries through the app RPC.
const { docs } = await rpc.call('doc.list', {});
const docId = docs.find((doc) => typeof doc.path === 'string')?.docId ?? docs[0]?.docId;
if (docId === undefined) {
  throw new Error('the app has no open document');
}
log(`document ${docId}`);

// Fullscreen hides the menu bar: View -> Full Screen.
xdo('mousemove', '85', '12', 'sleep', '0.25', 'click', '1');
await sleep(900);
xdo('mousemove', '120', '272', 'sleep', '0.3', 'click', '1');
await sleep(1200);
xdo('mousemove', '640', '760');
await sleep(300);

log('fullscreen done, recording');
const framesDir = join(out, 'frames');
await mkdir(framesDir, { recursive: true });
const events = { take: Number(take), model, scenario: scenario.name, prompt: scenario.prompt };
const recStart = Date.now();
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
// A failed take must not leave an x11grab recorder behind.
process.once('exit', () => {
  try {
    ffmpeg.kill('SIGINT');
  } catch {
    /* already gone */
  }
});

/* ------------------------------------------------------------ helpers */
const treeText = async () => page.getByTestId('tree-panel').innerText();
const editorText = async () => page.getByTestId('editor-pane').innerText();
const composerDisabled = async () =>
  page.evaluate(() => {
    const area = document.querySelector('[data-testid="chat-composer"] textarea');
    return area instanceof HTMLTextAreaElement ? area.disabled : false;
  });
/** True when the open question already renders a loaded image item. */
const editorImageLoaded = async () =>
  page.evaluate(() => {
    const images = [
      ...document.querySelectorAll(
        '[data-testid="editor-pane"] img[data-testid^="content-media-"]',
      ),
    ];
    return images.some((img) => img.complete && img.naturalWidth > 0);
  });
async function saveDocument() {
  focusMain();
  xdo('key', 'ctrl+s');
  const deadline = Date.now() + 20_000;
  let saved = false;
  for (;;) {
    const text = await page.locator('header').innerText();
    if (!text.includes('не сохранено')) {
      saved = true;
      break;
    }
    if (Date.now() > deadline) break;
    await sleep(150);
  }
  log(`saved=${saved}`);
  if (!saved) throw new Error('Ctrl+S did not clear the unsaved marker');
}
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
async function scrollChatToEnd() {
  focusMain();
  xdo('mousemove', '1120', '420', 'sleep', '0.2');
  for (let step = 0; step < 40; step += 1) {
    const box = await chatScroll();
    if (box === null || box.top + box.view >= box.height - 4) break;
    xdo('click', '5');
    await sleep(120);
  }
  await sleep(500);
}
async function showEditorImage() {
  const image = page
    .locator('[data-testid="editor-pane"] img[data-testid^="content-media-"]')
    .first();
  if ((await image.count()) > 0) await image.scrollIntoViewIfNeeded();
  await sleep(300);
}
const ctx = {
  page,
  sleep,
  log,
  frame,
  events,
  clickTestId: (testId) => clickLocator(page.getByTestId(testId)),
  clickLocator,
  query: (call) => rpc.call('doc.query', { docId, call }),
  treeText,
  editorText,
  editorImageLoaded,
  saveDocument,
  scrollChatToEnd,
  showEditorImage,
};

/* -------------------------------------------------------------- take */
await sleep(600);
await frame('01-start');
if (scenario.setup !== undefined) await scenario.setup(ctx);
await sleep(400);

// The prompt is typed into the chat, visibly.
await clickLocator(page.locator('[data-testid="chat-composer"] textarea'));
await sleep(400);
xdo('type', '--delay', '55', scenario.prompt);
await sleep(500);
await frame('02-typed');
xdo('key', 'Return');
events.sentAt = Number(((Date.now() - recStart) / 1000).toFixed(3));

// Watch the agent: tool cards, the content the scenario waits for, then the
// end of the turn. The turn ends when the composer leaves the disabled
// "thinking" state; the `idle` row is only a fallback once the composer is
// enabled.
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
const idleBefore = Math.max(idleCount(), 0);
let firstCard = false;
let thinkingSeen = false;
let progressSeen = false;
const deadline = Date.now() + (scenario.timeoutMs ?? 300_000);
let lastLog = 0;
while (Date.now() < deadline) {
  const cards = await page.locator('[data-testid="chat-tool-card"]').count();
  if (!firstCard && cards >= (scenario.cardsForFrame ?? 3)) {
    firstCard = true;
    await frame('03-cards');
  }
  if (!progressSeen && (await scenario.progress(ctx))) {
    progressSeen = true;
    await frame('04-progress');
  }
  const disabled = await composerDisabled();
  if (disabled) thinkingSeen = true;
  const idle = idleCount();
  // The composer is disabled exactly while a turn runs. The `idle` row alone is
  // not a turn boundary: the agent may emit one between tool calls, so it only
  // counts once the composer is enabled again.
  if (!disabled && (thinkingSeen || (idle >= 0 && idle > idleBefore))) break;
  if (Date.now() - lastLog > 5000) {
    lastLog = Date.now();
    log(`waiting: cards=${cards} progress=${progressSeen} disabled=${disabled} idle=${idle}`);
  }
  await sleep(250);
}
events.doneAt = Number(((Date.now() - recStart) / 1000).toFixed(3));
if (await composerDisabled()) {
  throw new Error(`the agent turn of ${scenario.name} did not finish before the timeout`);
}

if (!progressSeen) {
  // The final update may land between the last poll and the end of the turn.
  const grace = Date.now() + 10_000;
  while (Date.now() < grace && !progressSeen) {
    if (await scenario.progress(ctx)) {
      progressSeen = true;
      await frame('04-progress');
      break;
    }
    await sleep(250);
  }
}
if (!progressSeen) throw new Error(`the agent did not reach the goal of ${scenario.name}`);
log(`agent finished: idle=${idleCount()} disabled=${await composerDisabled()}`);

await sleep(1500);
await frame('05-final-answer');
events.finaleStart = Number(((Date.now() - recStart) / 1000).toFixed(3));
await scenario.finale(ctx);

ffmpeg.kill('SIGINT');
await new Promise((resolve) => ffmpeg.once('exit', resolve));
events.endedAt = Number(((Date.now() - recStart) / 1000).toFixed(3));

// Collected evidence for the report (no keys involved).
const tree = await treeText();
const editor = await editorText();
const chat = await page.evaluate(() => document.body.innerText);
const savedFile = await readFile(pack);
await writeFile(
  join(out, 'take.json'),
  `${JSON.stringify({ ...events, tree, editor: editor.slice(0, 4000) }, null, 2)}\n`,
);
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
