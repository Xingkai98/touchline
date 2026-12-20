/**
 * capture-gallery.mjs — drives the real app in Chrome and captures the final
 * delivery screenshots into `screenshots/` (1440×900).
 *
 * Prereq: `npm run dev` is running at http://127.0.0.1:5188.
 * Run:    node scripts/capture-gallery.mjs
 *
 * The tour: Start → ClubSelect → Hub tabs → player drawer → Matchday →
 * live match (3D broadcast, 2D full/follow, goal, half-time, full-time →
 * PostMatch) → quick-sim remaining rounds → SeasonEnd.
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5188';
const OUT = 'screenshots';
const CHROME_CANDIDATES = [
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
const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!executablePath) {
  console.error('No Chrome/Edge found. Set CHROME_PATH.');
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });

const errors = [];
const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
page.setDefaultTimeout(15000);
page.on('pageerror', (e) => {
  errors.push(`pageerror: ${e.message}`);
  console.log('[pageerror]', e.message.slice(0, 300));
});
page.on('console', (m) => {
  if (m.type() === 'error') {
    const t = m.text();
    if (!/Failed to load resource.*favicon/.test(t)) {
      errors.push(`console: ${t}`);
      console.log('[console.error]', t.slice(0, 240));
    }
  }
});

const shots = [];
async function shot(name, opts = {}) {
  const file = path.join(OUT, name);
  await page.waitForTimeout(opts.wait ?? 350);
  await page.screenshot({ path: file, timeout: 30000 });
  shots.push(name);
  console.log('shot', name);
}
async function click(selector) {
  await page.locator(selector).first().click({ force: true });
}
async function clickText(scope, text) {
  await page.locator(scope).filter({ hasText: text }).first().click({ force: true });
}

// ── 1. Start screen ─────────────────────────────────────────────────────────
await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.evaluate(() => localStorage.removeItem('touchline.career.v1'));
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await shot('01-start.png', { wait: 1400 });

// ── 2. Club select ──────────────────────────────────────────────────────────
await click('.start__cta');
await page.waitForSelector('.clubs__start', { timeout: 10000 });
await page.waitForTimeout(650);
await shot('02-club-select.png');

// ── 3. Create career → Hub ──────────────────────────────────────────────────
await click('.clubs__start');
await page.waitForSelector('.hub__top-cta', { timeout: 15000 });
await page.waitForTimeout(1100);
await shot('03-dashboard.png');

const tabs = [
  ['球队', '04-squad.png'],
  ['战术', '05-tactics.png'],
  ['转会', '06-transfers.png'],
  ['联赛', '07-league.png'],
  ['训练', '08-training.png'],
  ['赛程', '09-fixtures.png'],
  ['收件箱', '10-inbox.png'],
];
for (const [label, file] of tabs) {
  await clickText('.hub__nav-item', label);
  await page.waitForTimeout(1000);
  await shot(file, { wait: 250 });
}

// ── 4. Player drawer ────────────────────────────────────────────────────────
await clickText('.hub__nav-item', '球队');
await page.waitForSelector('.sq-row', { timeout: 10000 });
await page.waitForTimeout(600);
await click('.sq-row');
await page.waitForSelector('.ui-drawer', { timeout: 8000 });
await page.waitForTimeout(650);
await shot('18-player-drawer.png');
await page.keyboard.press('Escape');
await page.waitForTimeout(450);

// ── 5. Matchday ─────────────────────────────────────────────────────────────
await click('.hub__top-cta');
await page.waitForSelector('.md__dock-start', { timeout: 10000 });
await page.waitForTimeout(900);
await shot('11-matchday.png');

// ── 6. Live match ───────────────────────────────────────────────────────────
await click('.md__dock-start');
await page.waitForSelector('.match', { timeout: 15000 });
await page.waitForTimeout(2400);
if (await page.locator('.goal-ov').count()) {
  await page.waitForTimeout(2600);
}
await shot('12-live-3d.png', { wait: 300 });

const dock = page.locator('.mdock');
/** Wait out a goal overlay (the engine may score while we tour the cameras). */
async function clearGoalOverlay() {
  for (let i = 0; i < 6; i++) {
    if (!(await page.locator('.goal-ov').count())) return;
    await page.waitForTimeout(2500);
  }
}
// Switch views while play continues. (Do not press Space here: clicking a view
// button moves focus to the dock and a later Space would pause the match.)
await clearGoalOverlay();
await dock.getByRole('button', { name: '3D 战术' }).click({ force: true });
await page.waitForTimeout(900);
await clearGoalOverlay();
await shot('19-3d-tactical.png', { wait: 200 });
await dock.getByRole('button', { name: '3D 自由' }).click({ force: true });
await page.waitForTimeout(900);
await clearGoalOverlay();
await shot('20-3d-free.png', { wait: 200 });
await dock.getByRole('button', { name: '2D 全场' }).click({ force: true });
await page.waitForTimeout(900);
await clearGoalOverlay();
await shot('13-live-2d.png', { wait: 200 });
await dock.getByRole('button', { name: '2D 跟随' }).click({ force: true });
await page.waitForTimeout(900);
await clearGoalOverlay();
await shot('21-live-2d-follow.png', { wait: 200 });
await dock.getByRole('button', { name: '2D 全场' }).click({ force: true });
await page.waitForTimeout(450);
await page.keyboard.press('7'); // 64×

let goalShot = false;
let halfShot = false;
const t0 = Date.now();
while (Date.now() - t0 < 190000) {
  await page.waitForTimeout(450);
  if (await page.locator('.pm').count()) {
    console.log('live full-time reached in', Math.round((Date.now() - t0) / 1000) + 's');
    break;
  }
  if (await page.locator('.goal-ov').count()) {
    if (!goalShot) {
      await shot('14-goal.png', { wait: 450 });
      goalShot = true;
    }
    await page.waitForTimeout(2400);
    continue;
  }
  if (await page.getByRole('button', { name: /开始下半场/ }).count()) {
    if (!halfShot) {
      await page.waitForTimeout(400);
      await shot('15-halftime.png', { wait: 150 });
      halfShot = true;
    }
    await page.getByRole('button', { name: /开始下半场/ }).click({ force: true });
    await page.waitForTimeout(800);
    await page.keyboard.press('7');
    continue;
  }
}
await page.waitForTimeout(1400);
if (await page.locator('.pm').count()) {
  await shot('16-postmatch.png', { wait: 700 });
} else {
  console.log('WARN: live match did not reach PostMatch in time');
}

// ── 7. Finish the season with quick sims ────────────────────────────────────
if (await page.locator('.pm').count()) {
  // Leave the live PostMatch report and quick-sim rounds 2..22.
  await click('.pm-card--next__actions .btn--primary');
  await page.waitForSelector('.hub__top-cta', { timeout: 10000 });
  await page.waitForTimeout(500);
  let round = 2;
  while (round <= 22) {
    await page.waitForSelector('.hub__top-cta', { timeout: 10000 });
    await click('.hub__top-cta');
    await page.waitForSelector('.md__dock-sim', { timeout: 10000 });
    await page.waitForTimeout(300);
    await click('.md__dock-sim');
    await page.waitForSelector('.pm', { timeout: 10000 });
    await page.waitForTimeout(500);
    console.log('quick-sim round', round);
    if (round === 22) {
      await click('.pm-card--next .btn--primary');
      break;
    }
    await click('.pm-card--next__actions .btn--primary');
    await page.waitForTimeout(450);
    round += 1;
  }
  await page.waitForSelector('.se', { timeout: 15000 });
  await page.waitForTimeout(1300);
  await shot('17-season-end.png', { wait: 700 });
}

const summary = {
  shots,
  errors,
  url: page.url(),
  title: await page.title().catch(() => ''),
};
console.log(JSON.stringify(summary, null, 2));
await browser.close();
if (errors.length) process.exitCode = 1;
