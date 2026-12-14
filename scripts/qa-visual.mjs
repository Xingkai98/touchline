/**
 * TOUCHLINE QA — visual sweep at a given viewport: Start, ClubSelect, all 8 Hub tabs (top + lower),
 * Matchday, PostMatch (after 1 quick-sim round), League after round 1. Layout audit per screen.
 * Live match / goal / half-time / SeasonEnd screenshots are produced by qa-live.mjs / qa-season.mjs.
 *
 * Usage: node scripts/qa-visual.mjs [--w=1440] [--h=900]
 * Screenshots → shots/qa-screens/visual-<W>x<H>-*.png
 */
import {
  launch,
  newPage,
  resetToStart,
  createHarness,
  layoutAudit,
  auditSummary,
  SHOT_DIR,
} from './qa-lib.mjs';
import { resolve } from 'node:path';

const arg = (name, dflt) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? Number(hit.split('=')[1]) : dflt;
};
const W = arg('w', 1440);
const H = arg('h', 900);
const TAG = `${W}x${H}`;

const browser = await launch();
const page = await newPage(browser, W, H, 'visual');
const h = createHarness(`visual-${TAG}`, { width: W, height: H });

async function snap(name, { fullPage = false, delay = 300 } = {}) {
  if (delay) await page.waitForTimeout(delay);
  await page.screenshot({ path: resolve(SHOT_DIR, `visual-${TAG}-${name}.png`), timeout: 30000, fullPage });
}
async function audit(label, { strict = true } = {}) {
  const a = await layoutAudit(page);
  const { problems, warnings } = auditSummary(a, label);
  h.check(`Visual @${TAG} ${label}: no page/content horizontal overflow, no elements outside viewport`, strict ? problems.length === 0 : true, problems.slice(0, 5).join(' | ') || `docW=${a.docW} contentOverflowX=${a.contentOverflowX}`);
  if (warnings.length) h.note(`Visual warnings ${label}`, warnings.slice(0, 6).join(' | '));
  return a;
}
async function scrollHub(y) {
  await page.evaluate((v) => {
    const el = document.querySelector('.hub__content');
    if (el) el.scrollTop = v;
  }, y);
  await page.waitForTimeout(380);
}
async function hubLower(label, shotName, strict = true) {
  const scrollable = await page.evaluate(() => {
    const el = document.querySelector('.hub__content');
    if (!el) return 0;
    el.scrollTop = el.scrollHeight;
    return el.scrollHeight - el.clientHeight;
  });
  await page.waitForTimeout(450);
  const a = await audit(`${label} (scrolled)`, { strict });
  await snap(shotName, { delay: 120 });
  await scrollHub(0);
  return { a, scrollable };
}

try {
  // ═══════════════ START ═══════════════
  await resetToStart(page);
  await page.waitForTimeout(650);
  await audit('Start');
  await snap('01-start');
  // guide modal
  await page.getByRole('button', { name: /看看这游戏怎么玩/ }).click();
  await page.waitForSelector('.ui-modal');
  await page.waitForTimeout(450);
  const modalBox = await page.locator('.ui-modal').boundingBox();
  const modalFits = modalBox && modalBox.x >= 0 && modalBox.y >= 0 && modalBox.x + modalBox.width <= W + 1 && modalBox.y + modalBox.height <= H + 1;
  h.check(`Visual @${TAG} Start guide modal fits viewport`, !!modalFits, JSON.stringify(modalBox && { x: Math.round(modalBox.x), y: Math.round(modalBox.y), w: Math.round(modalBox.width), h: Math.round(modalBox.height) }));
  await snap('01b-start-guide-modal', { delay: 100 });
  await page.getByRole('button', { name: /明白了/ }).click();
  await page.waitForTimeout(350);

  // ═══════════════ CLUB SELECT ═══════════════
  await page.locator('.start__cta').click();
  await page.waitForSelector('.clubs', { timeout: 15000 });
  await page.waitForTimeout(800);
  await audit('ClubSelect');
  await snap('02-clubselect');
  // detail panel lower portion if scrollable
  const clubsScroll = await page.evaluate(() => {
    const el = document.querySelector('.clubs__main') || document.scrollingElement;
    return el ? el.scrollHeight - el.clientHeight : 0;
  });
  if (clubsScroll > 4) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(500);
    await audit('ClubSelect (scrolled)');
    await snap('02b-clubselect-lower', { delay: 120 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
  }

  // ═══════════════ HUB TABS ═══════════════
  await page.locator('.clubs__start').click();
  await page.waitForSelector('.hub', { timeout: 15000 });
  await page.waitForTimeout(800);
  const tabs = [
    ['总览', '03-dashboard', '.dash'],
    ['球队', '04-squad', '.sq-table'],
    ['战术', '05-tactics', '.tp-pitch'],
    ['转会', '06-transfers', '.tr-market-table'],
    ['联赛', '07-league', '.lg-table'],
    ['训练', '08-training', '.tn-focus-grid'],
    ['赛程', '09-fixtures', '.fx-round-panel'],
    ['收件箱', '10-inbox', '.ib-layout'],
  ];
  for (const [label, file, sel] of tabs) {
    await page.locator('.hub__nav-item', { hasText: label }).first().click();
    await page.waitForSelector(sel, { timeout: 10000 });
    await page.waitForTimeout(750);
    await audit(`Hub ${label}`);
    await snap(file, { delay: 120 });
    const { a, scrollable } = await hubLower(`Hub ${label}`, `${file}-lower`);
    if (scrollable < 4) {
      // page fits fully; lower shot unnecessary — remove duplicate by re-saving top is fine
      h.note(`Visual @${TAG} Hub ${label}: fits without vertical scroll (${a.contentOverflowY}px)`, '');
    }
  }

  // ═══════════════ MATCHDAY ═══════════════
  await page.locator('.hub__nav-item', { hasText: '总览' }).first().click();
  await page.waitForTimeout(400);
  await page.locator('.hub__top-cta').click();
  await page.waitForSelector('.md', { timeout: 10000 });
  await page.waitForTimeout(800);
  await audit('Matchday');
  await snap('11-matchday');
  const mdScroll = await page.evaluate(() => {
    const el = document.querySelector('.md');
    return el ? el.scrollHeight - el.clientHeight : 0;
  });
  if (mdScroll > 4) {
    await page.evaluate(() => {
      const el = document.querySelector('.md');
      if (el) el.scrollTop = el.scrollHeight;
    });
    await page.waitForTimeout(500);
    await audit('Matchday (scrolled)');
    await snap('11b-matchday-lower', { delay: 120 });
    await page.evaluate(() => {
      const el = document.querySelector('.md');
      if (el) el.scrollTop = 0;
    });
    await page.waitForTimeout(300);
  }

  // ═══════════════ QUICK-SIM → POSTMATCH ═══════════════
  await page.locator('.md__dock-sim').click();
  await page.waitForSelector('.pm', { timeout: 15000 });
  await page.waitForTimeout(900);
  await audit('PostMatch');
  await snap('12-postmatch');
  // scroll PostMatch lower content (.pm is the 100dvh scroll container; fall back to window)
  const pmScrolled = await page.evaluate(() => {
    const el = document.querySelector('.pm');
    if (el && el.scrollHeight > el.clientHeight + 2) {
      el.scrollTop = el.scrollHeight;
      return el.scrollTop;
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
    return window.scrollY;
  });
  await page.waitForTimeout(600);
  const pmAudit = await audit('PostMatch (scrolled)');
  await snap('12b-postmatch-lower', { delay: 120 });
  h.note(`Visual @${TAG} PostMatch scroll`, `scrolled=${Math.round(pmScrolled)}px; audit=${JSON.stringify(auditSummary(pmAudit).problems)}`);

  // ═══════════════ LEAGUE AFTER ROUND 1 ═══════════════
  await page.locator('.pm-card--next__actions .btn--primary').click();
  await page.waitForSelector('.hub', { timeout: 10000 });
  await page.waitForTimeout(500);
  await page.locator('.hub__nav-item', { hasText: '联赛' }).first().click();
  await page.waitForSelector('.lg-table', { timeout: 8000 });
  await page.waitForTimeout(850);
  await audit('League after R1');
  await snap('13-league-after-r1', { delay: 120 });
  await hubLower('League after R1', '13b-league-after-r1-lower');
  // inbox after round 1 (new mails)
  await page.locator('.hub__nav-item', { hasText: '收件箱' }).first().click();
  await page.waitForSelector('.ib-layout', { timeout: 8000 });
  await page.waitForTimeout(750);
  await audit('Inbox after R1');
  await snap('14-inbox-after-r1', { delay: 120 });

  h.check('Visual sweep: no page/console errors', page._qaErrors.length === 0, page._qaErrors.slice(0, 5).join(' | '));
} catch (err) {
  console.error('SCRIPT ERROR:', err && err.stack ? err.stack : err);
  h.check('visual script completed without exception', false, String(err && err.message ? err.message : err).slice(0, 400));
  await h.failShot(page, `visual-${TAG}-failure.png`);
  h.addErrors(page._qaErrors, 'at failure');
  await browser.close();
  const s = h.summary();
  process.exit(s.ok ? 0 : 1);
}

h.addErrors(page._qaErrors);
await browser.close();
const s = h.summary();
process.exit(s.ok ? 0 : 1);
