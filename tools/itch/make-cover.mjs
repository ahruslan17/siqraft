// Builds the 630x500 itch.io cover from design/icon.svg and a real UI frame.
// Usage: node tools/itch/make-cover.mjs
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const icon = await readFile(path.join(root, 'design/icon.svg'), 'utf8');
const shot = await readFile(path.join(root, 'docs/itch/04-question-editor.png'));
const shotData = `data:image/png;base64,${shot.toString('base64')}`;

const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 630px; height: 500px; }
  body {
    background: #14161a;
    color: #f2f4f8;
    font-family: "Noto Sans", "DejaVu Sans", sans-serif;
    padding: 30px;
    position: relative;
    overflow: hidden;
  }
  body::before {
    content: "";
    position: absolute;
    inset: -140px -40px auto -140px;
    height: 420px;
    background: radial-gradient(circle at 30% 30%, rgba(37, 99, 235, 0.34), transparent 68%);
    pointer-events: none;
  }
  body::after {
    content: "";
    position: absolute;
    right: -120px;
    bottom: -180px;
    width: 360px;
    height: 360px;
    background: radial-gradient(circle, rgba(109, 40, 217, 0.30), transparent 66%);
    pointer-events: none;
  }
  .head { position: relative; display: flex; align-items: center; gap: 16px; height: 56px; }
  .icon { width: 56px; height: 56px; flex: none; }
  .icon svg { display: block; width: 100%; height: 100%; }
  h1 { margin: 0; font-size: 46px; line-height: 1; font-weight: 700; letter-spacing: -0.02em; }
  .tagline {
    position: relative;
    margin: 10px 0 0;
    font-size: 19px;
    line-height: 1.45;
    color: #a8b0be;
    max-width: 560px;
  }
  .shot {
    position: relative;
    margin-top: 20px;
    width: 570px;
    height: 324px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 10px;
    overflow: hidden;
    background: #0f1115;
    box-shadow: 0 22px 44px rgba(0, 0, 0, 0.5);
  }
  .shot img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top center; }
</style></head>
<body>
  <div class="head"><div class="icon">${icon}</div><h1>Siqraft</h1></div>
  <p class="tagline">A SIGame pack editor with an AI agent</p>
  <div class="shot"><img src="${shotData}" alt=""></div>
</body></html>`;

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 630, height: 500 }, deviceScaleFactor: 1 });
await page.setContent(html, { waitUntil: 'load' });
const png = await page.screenshot({ type: 'png' });
await browser.close();

const out = path.join(root, 'docs/itch/cover.png');
await writeFile(out, png);
console.log(`wrote ${path.relative(root, out)} (${png.length} bytes)`);
