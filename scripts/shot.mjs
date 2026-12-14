/**
 * Small screenshot helper used while building / reviewing the UI.
 *
 * Usage: node scripts/shot.mjs <url> <out.png> [width] [height] [waitMs]
 * Set CHROME_PATH to override the browser executable; otherwise the script
 * probes the usual Chrome/Edge/Chromium locations on Windows, macOS and Linux.
 *
 * NOTE: do not force SwiftShader here. On this machine headless Chrome already
 * gets a hardware ANGLE/D3D11 context; SwiftShader makes the 3D match ~100x slower.
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const url = process.argv[2] || 'http://127.0.0.1:5188';
const out = process.argv[3] || 'shots/start.png';
const width = Number(process.argv[4] || 1440);
const height = Number(process.argv[5] || 900);
const wait = Number(process.argv[6] || 1500);

const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const executablePath = candidates.find((p) => fs.existsSync(p));
if (!executablePath) {
  console.error('No Chrome/Edge executable found. Set CHROME_PATH=/path/to/chrome');
  process.exit(1);
}

fs.mkdirSync(path.dirname(out), { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
page.on('console', (msg) => {
  if (msg.type() === 'error' || msg.type() === 'warning') console.log(`[console.${msg.type()}]`, msg.text().slice(0, 300));
});
page.on('pageerror', (err) => console.log('[pageerror]', err.message.slice(0, 500)));
page.on('response', (res) => {
  if (res.status() >= 400) console.log('[http]', res.status(), res.url());
});
await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 }).catch((e) => console.log('goto:', e.message));
await page.waitForTimeout(wait);
await page.screenshot({ path: out, fullPage: false });
console.log('saved', out);
await browser.close();
