#!/usr/bin/env node
/**
 * X13 — Linux window/desktop integration regression.
 *
 * Checks the built .deb and AppImage:
 *  - the installed `.desktop` entry's `StartupWMClass` matches the window's
 *    `WM_CLASS` (the second value, which desktop environments compare);
 *  - the running window has `_NET_WM_ICON` (decoded into a PNG artifact);
 *  - `WM_CLASS` equals the `desktopName` from `electron-builder.yml`, so the
 *    entry, the Electron `app_id` and the X11 class cannot drift apart.
 *
 * Run with `make desktop-integration` after `npm run dist:linux`. Artifacts
 * default to `dist/desktop-integration`; set `ARTIFACTS_DIR` to override.
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const DIST_DIR = resolve(process.env['DIST_DIR'] ?? join(REPO_ROOT, 'dist'));
const ARTIFACTS_DIR = resolve(
  process.env['ARTIFACTS_DIR'] ?? join(REPO_ROOT, 'dist/desktop-integration'),
);

function fail(message) {
  throw new Error(message);
}

process.on('uncaughtException', (error) => {
  process.stderr.write(
    `desktop-integration: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
});

function expectedAppId() {
  const yml = readFileSync(join(REPO_ROOT, 'apps/desktop/electron-builder.yml'), 'utf8');
  const match = /^\s*desktopName:\s*(\S+)\s*$/m.exec(yml);
  if (match === null) {
    fail('electron-builder.yml has no desktopName');
  }
  return match[1].replace(/\.desktop$/, '');
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.error !== undefined) {
    fail(`${command}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    fail(`${command} ${args.join(' ')} exited ${result.status}\n${result.stderr ?? ''}`);
  }
  return result.stdout ?? '';
}

function findFiles(directory, suffix) {
  if (!existsSync(directory)) {
    return [];
  }
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      found.push(...findFiles(path, suffix));
    } else if (entry.name.endsWith(suffix)) {
      found.push(path);
    }
  }
  return found;
}

function readDesktopEntry(path) {
  const entry = {};
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const match = /^([A-Za-z][A-Za-z0-9]*)=(.*)$/.exec(line);
    if (match !== null) {
      entry[match[1]] = match[2];
    }
  }
  return entry;
}

function readOnlyDesktopEntry(directory, label) {
  const entries = findFiles(directory, '.desktop');
  if (entries.length !== 1) {
    fail(`${label}: expected one .desktop file, found ${entries.length}`);
  }
  return entries[0];
}

/**
 * Starts `app` under its own Xvfb, waits for the Siqraft window and records
 * WM_CLASS and _NET_WM_ICON. The package is started exactly as a user would
 * launch it (plus `--no-sandbox`, because the test host has no SUID helper).
 */
function inspectWindow(app, args, outputDir, label) {
  const home = mkdtempSync(join(tmpdir(), `siqraft-x13-${label}-`));
  const script = join(outputDir, `launch-${label}.sh`);
  writeFileSync(
    script,
    `#!/usr/bin/env bash
set -u
app=$1
out=$2
log=$3
shift 3
setsid "$app" "$@" >"$log" 2>&1 &
pid=$!
cleanup() {
  kill -- -"$pid" 2>/dev/null || true
  sleep 0.5
  kill -9 -- -"$pid" 2>/dev/null || true
}
trap cleanup EXIT
wid=""
for _ in $(seq 1 120); do
  wid=$(xdotool search --onlyvisible --name 'Siqraft' 2>/dev/null | tail -n 1 || true)
  [ -n "$wid" ] && break
  sleep 0.5
done
if [ -z "$wid" ]; then
  echo "X13: no Siqraft window appeared" >&2
  exit 1
fi
# Xvfb has no usable GPU; wait until Chromium has set the window properties.
sleep 1
xprop -id "$wid" WM_CLASS > "$out/${label}-wmclass.txt"
xprop -id "$wid" -f _NET_WM_ICON 32c _NET_WM_ICON > "$out/${label}-icon.txt"
`,
  );
  const env = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_DATA_HOME: join(home, 'data'),
    XDG_CACHE_HOME: join(home, 'cache'),
    XDG_STATE_HOME: join(home, 'state'),
    TMPDIR: home,
  };
  delete env['WAYLAND_DISPLAY'];
  delete env['SIQRAFT_WAYLAND'];
  try {
    run(
      'xvfb-run',
      ['-a', 'bash', script, app, outputDir, join(outputDir, `${label}-app.log`), ...args],
      { env },
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }

  const wmClassText = readFileSync(join(outputDir, `${label}-wmclass.txt`), 'utf8');
  const wmClass = /WM_CLASS\(STRING\) = "([^"]*)", "([^"]*)"/.exec(wmClassText);
  if (wmClass === null) {
    fail(`${label}: cannot parse WM_CLASS:\n${wmClassText}`);
  }

  const iconPath = join(outputDir, `${label}-icon.txt`);
  const iconText = readFileSync(iconPath, 'utf8');
  const numbers = (iconText.split('=')[1] ?? '').match(/\d+/g)?.map(Number) ?? [];
  const width = numbers[0] ?? 0;
  const height = numbers[1] ?? 0;
  if (width <= 0 || height <= 0 || numbers.length < 2 + width * height) {
    fail(`${label}: _NET_WM_ICON is missing or truncated`);
  }
  const pixels = Buffer.alloc(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    const argb = numbers[2 + index];
    pixels[index * 4] = (argb >>> 16) & 0xff;
    pixels[index * 4 + 1] = (argb >>> 8) & 0xff;
    pixels[index * 4 + 2] = argb & 0xff;
    pixels[index * 4 + 3] = (argb >>> 24) & 0xff;
  }
  writeFileSync(join(outputDir, `${label}-window-icon.png`), encodePng(pixels, width, height));
  // The raw array is megabytes; keep a truncated xprop excerpt as the artifact
  // and the decoded PNG as the visual proof.
  const preview = numbers.slice(0, 16).join(', ');
  writeFileSync(
    join(outputDir, `${label}-xprop.txt`),
    `${wmClassText.trim()}\n_NET_WM_ICON(CARDINAL) = ${preview}, …\n` +
      `# ${width}x${height}, ${numbers.length - 2} values (truncated)\n`,
  );
  rmSync(iconPath, { force: true });
  process.stdout.write(
    `X13: ${label} window "${wmClass[1]}" / "${wmClass[2]}", _NET_WM_ICON ${width}x${height}\n`,
  );
  return { instance: wmClass[1], windowClass: wmClass[2], icon: `${width}x${height}` };
}

/** Minimal RGBA PNG encoder so the check needs no image tooling. */
function encodePng(pixels, width, height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let row = 0; row < height; row += 1) {
    raw[row * (stride + 1)] = 0;
    pixels.copy(raw, row * (stride + 1) + 1, row * stride, (row + 1) * stride);
  }
  const table = new Int32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value;
  }
  const crc32 = (buffer) => {
    let crc = -1;
    for (const byte of buffer) {
      crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ -1) >>> 0;
  };
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([length, body, crc]);
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const expected = expectedAppId();
if (!existsSync(DIST_DIR)) {
  fail(`missing ${DIST_DIR}; run "npm run dist:linux" (or "make dist-linux") first`);
}
const deb = readdirSync(DIST_DIR).find(
  (name) => name.startsWith('siqraft_') && name.endsWith('_amd64.deb'),
);
const appImage = readdirSync(DIST_DIR).find(
  (name) => name.startsWith('Siqraft-') && name.endsWith('.AppImage'),
);
if (deb === undefined || appImage === undefined) {
  fail(
    `dist/ needs siqraft_*_amd64.deb and Siqraft-*.AppImage; ` +
      `run "npm run dist:linux" (or "make dist-linux") first`,
  );
}

mkdirSync(ARTIFACTS_DIR, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'siqraft-x13-'));
try {
  const debRoot = join(work, 'deb');
  run('dpkg-deb', ['-x', join(DIST_DIR, deb), debRoot]);
  const debDesktopPath = readOnlyDesktopEntry(join(debRoot, 'usr/share/applications'), '.deb');
  const debDesktop = readDesktopEntry(debDesktopPath);
  writeFileSync(join(ARTIFACTS_DIR, 'deb.desktop'), readFileSync(debDesktopPath));
  if (debDesktop['StartupWMClass'] !== expected) {
    fail(`deb: StartupWMClass=${debDesktop['StartupWMClass']}, expected ${expected}`);
  }
  const debWindow = inspectWindow(
    join(debRoot, 'opt/Siqraft/siqraft-desktop'),
    ['--disable-gpu', '--no-sandbox'],
    ARTIFACTS_DIR,
    'deb',
  );
  if (debWindow.windowClass !== debDesktop['StartupWMClass']) {
    fail(
      `deb: WM_CLASS "${debWindow.windowClass}" != StartupWMClass "${debDesktop['StartupWMClass']}"`,
    );
  }

  const appImageRoot = join(work, 'appimage');
  mkdirSync(appImageRoot);
  run(join(DIST_DIR, appImage), ['--appimage-extract'], { cwd: appImageRoot });
  const appImageDesktopPath = readOnlyDesktopEntry(join(appImageRoot, 'squashfs-root'), 'AppImage');
  const appImageDesktop = readDesktopEntry(appImageDesktopPath);
  writeFileSync(join(ARTIFACTS_DIR, 'appimage.desktop'), readFileSync(appImageDesktopPath));
  if (appImageDesktop['StartupWMClass'] !== expected) {
    fail(`AppImage: StartupWMClass=${appImageDesktop['StartupWMClass']}, expected ${expected}`);
  }
  const appImageWindow = inspectWindow(
    join(DIST_DIR, appImage),
    ['--appimage-extract-and-run', '--disable-gpu', '--no-sandbox'],
    ARTIFACTS_DIR,
    'appimage',
  );
  if (appImageWindow.windowClass !== appImageDesktop['StartupWMClass']) {
    fail(
      `AppImage: WM_CLASS "${appImageWindow.windowClass}" != StartupWMClass "${appImageDesktop['StartupWMClass']}"`,
    );
  }

  writeFileSync(
    join(ARTIFACTS_DIR, 'summary.txt'),
    [
      `X13 desktop integration — ${new Date().toISOString()}`,
      `expected app_id / StartupWMClass: ${expected}`,
      `deb: ${deb}`,
      `  StartupWMClass: ${debDesktop['StartupWMClass']}`,
      `  WM_CLASS: "${debWindow.instance}", "${debWindow.windowClass}"`,
      `  _NET_WM_ICON: ${debWindow.icon}`,
      `AppImage: ${appImage}`,
      `  StartupWMClass: ${appImageDesktop['StartupWMClass']}`,
      `  WM_CLASS: "${appImageWindow.instance}", "${appImageWindow.windowClass}"`,
      `  _NET_WM_ICON: ${appImageWindow.icon}`,
    ].join('\n') + '\n',
  );
  process.stdout.write(`X13: OK (${ARTIFACTS_DIR})\n`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
