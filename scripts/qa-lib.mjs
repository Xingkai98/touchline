/**
 * TOUCHLINE QA — shared helpers for independent E2E / visual / realism scripts.
 * Owned by `qa` (scripts/qa-*.mjs). Not imported by application code.
 *
 * Usage:
 *   import { launch, newPage, createHarness, BASE_URL } from './qa-lib.mjs';
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BROWSER_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
export const CHROME = BROWSER_CANDIDATES.find((p) => existsSync(p)) ?? BROWSER_CANDIDATES[0];
export const BASE_URL = process.env.QA_BASE_URL || 'http://127.0.0.1:5188';
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SHOT_DIR = resolve(REPO_ROOT, 'shots/qa-screens');
export const SAVE_KEY = 'touchline.career.v1';

mkdirSync(SHOT_DIR, { recursive: true });

/** Launch system Chrome headless. Default GPU path (RTX/ANGLE D3D11) — no SwiftShader. */
export async function launch() {
  return chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox'],
  });
}

export async function newPage(browser, width = 1440, height = 900, label = '') {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.setDefaultNavigationTimeout(45000);
  const errors = [];
  page.on('pageerror', (e) => {
    const msg = String(e && e.message ? e.message : e).slice(0, 500);
    errors.push(`[pageerror] ${msg}`);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const text = m.text().slice(0, 400);
      // Ignore benign dev-server noise if any; report everything else.
      errors.push(`[console.error] ${text}`);
    }
  });
  page.on('requestfailed', (req) => {
    const url = req.url();
    const err = req.failure()?.errorText ?? '';
    if (/favicon/.test(url)) return;
    // Font requests aborted by a page reload/HMR navigation are benign; real asset failures are not.
    if (/\/@fontsource\//.test(url) && /ERR_ABORTED/.test(err)) return;
    errors.push(`[requestfailed] ${url} ${err}`);
  });
  page._qaErrors = errors;
  page._qaLabel = label;
  return page;
}

export function rectsOverlap(a, b, pad = 0) {
  if (!a || !b) return false;
  return (
    a.left < b.right - pad &&
    a.right > b.left + pad &&
    a.top < b.bottom - pad &&
    a.bottom > b.top + pad
  );
}

export async function box(page, selector) {
  const loc = page.locator(selector).first();
  if ((await loc.count()) === 0) return null;
  const r = await loc.boundingBox();
  if (!r) return null;
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    w: Math.round(r.width),
    h: Math.round(r.height),
    left: Math.round(r.x),
    top: Math.round(r.y),
    right: Math.round(r.x + r.width),
    bottom: Math.round(r.y + r.height),
  };
}

/** Remove saved career + reload to a clean Start screen. */
export async function resetToStart(page, { reload = true } = {}) {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.evaluate((key) => {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }, SAVE_KEY);
  if (reload) {
    await page.reload({ waitUntil: 'domcontentloaded' });
  }
  await page.waitForSelector('.start', { timeout: 20000 });
  await page.waitForTimeout(350);
}

/** Read the world JSON persisted in localStorage. */
export async function readWorld(page) {
  return page.evaluate((key) => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.world ? parsed.world : null;
    } catch {
      return null;
    }
  }, SAVE_KEY);
}

export function fmtPct(n) {
  return `${(n * 100).toFixed(1)}%`;
}

function stamp() {
  return new Date().toISOString().slice(11, 19);
}

/**
 * Test harness: PASS/FAIL checks, failure screenshots, QA error collection,
 * console summary + JSON result file for the report.
 */
export function createHarness(name, { width, height } = {}) {
  const results = [];
  const pageErrors = [];
  const t0 = Date.now();
  const harness = {
    name,
    width,
    height,
    results,
    pageErrors,
    addErrors(errors, context = '') {
      for (const e of errors) pageErrors.push(context ? `${context}: ${e}` : e);
    },
    check(label, ok, detail = '') {
      const row = { label, ok: !!ok, detail: String(detail ?? '').slice(0, 700) };
      results.push(row);
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${row.detail}` : ''}`);
      return !!ok;
    },
    note(label, detail = '') {
      results.push({ label, ok: true, detail: String(detail ?? '').slice(0, 700), note: true });
      console.log(`NOTE  ${label}${detail ? ` — ${detail}` : ''}`);
    },
    async shot(page, file, { fullPage = false, delay = 220 } = {}) {
      if (delay) await page.waitForTimeout(delay);
      const target = resolve(SHOT_DIR, file);
      await page.screenshot({ path: target, fullPage, timeout: 30000 });
      return target;
    },
    /** Capture a failure screenshot (only when a check fails or a script errors). */
    async failShot(page, file) {
      try {
        const target = resolve(SHOT_DIR, file);
        await page.screenshot({ path: target, timeout: 15000 });
        return target;
      } catch {
        return null;
      }
    },
    summary(extra = {}) {
      const failed = results.filter((r) => !r.ok);
      const passed = results.filter((r) => r.ok && !r.note).length;
      const total = results.filter((r) => !r.note).length;
      const ms = Date.now() - t0;
      const payload = {
        name,
        viewport: width && height ? `${width}x${height}` : undefined,
        ranAt: new Date().toISOString(),
        durationMs: ms,
        passed,
        total,
        failed: failed.map((f) => ({ label: f.label, detail: f.detail })),
        pageErrors,
        ...extra,
      };
      const jsonPath = resolve(SHOT_DIR, `results-${name}.json`);
      try {
        writeFileSync(jsonPath, JSON.stringify(payload, null, 2));
      } catch {
        /* ignore */
      }
      console.log(`\n=== ${name}${width ? ` @ ${width}x${height}` : ''} — ${passed}/${total} passed in ${(ms / 1000).toFixed(1)}s ===`);
      if (failed.length) {
        console.log('FAILED:');
        for (const f of failed) console.log(`  - ${f.label}${f.detail ? ` :: ${f.detail}` : ''}`);
      }
      if (pageErrors.length) {
        console.log(`PAGE/CONSOLE ERRORS (${pageErrors.length}):`);
        for (const e of [...new Set(pageErrors)].slice(0, 20)) console.log(`  - ${e}`);
      } else {
        console.log('No page/console errors captured.');
      }
      return { ok: failed.length === 0 && pageErrors.length === 0, failed, pageErrors, payload };
    },
  };
  return harness;
}

/** Wait for the global toast (`.ui-toast`) containing substring; returns text or ''. */
export async function waitToast(page, substr, timeout = 5000) {
  try {
    const loc = page.locator('.ui-toast', { hasText: substr }).first();
    await loc.waitFor({ state: 'visible', timeout });
    const text = (await loc.innerText()).trim();
    return text;
  } catch {
    return '';
  }
}

/** Current toast text (or ''). */
export async function toastText(page) {
  try {
    const loc = page.locator('.ui-toast').first();
    if ((await loc.count()) === 0) return '';
    return (await loc.innerText()).trim();
  } catch {
    return '';
  }
}

/**
 * Visual layout audit for the current page: document overflow, content overflow, elements outside
 * the viewport (ignoring aria-hidden decoration and horizontally scrollable table wrappers) and
 * leaf text that is clipped without an ellipsis. Returns structured findings for the QA report.
 */
export async function layoutAudit(page, { allowScrollX = [] } = {}) {
  return page.evaluate(({ allowScrollX }) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const out = {
      vw,
      vh,
      docW: document.documentElement.scrollWidth,
      docH: document.documentElement.scrollHeight,
      contentOverflowX: 0,
      contentOverflowY: 0,
      outside: [],
      clipped: [],
      tableScroll: [],
    };
    const content = document.querySelector('.hub__content');
    if (content) {
      out.contentOverflowX = content.scrollWidth - content.clientWidth;
      out.contentOverflowY = content.scrollHeight - content.clientHeight;
    }
    const desc = (el) => {
      const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
      const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 42);
      return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}${txt ? ` "${txt}"` : ''}`;
    };
    const hiddenDecor = (el) => el.getAttribute('aria-hidden') === 'true' || !!el.closest('[aria-hidden="true"]');
    const inScrollX = (el) => {
      let p = el.parentElement;
      while (p && p !== document.body && p !== document.documentElement) {
        const cs = getComputedStyle(p);
        if (/(auto|scroll)/.test(cs.overflowX) && p.scrollWidth > p.clientWidth + 1) {
          const cls = typeof p.className === 'string' ? p.className : '';
          if (!allowScrollX.some((a) => cls.includes(a))) return true;
        }
        p = p.parentElement;
      }
      return false;
    };
    const all = [...document.querySelectorAll('body *')];
    for (const el of all) {
      if (!(el instanceof HTMLElement) && !(el instanceof SVGElement)) continue;
      if (el instanceof SVGElement && !(el instanceof SVGSVGElement)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      if (hiddenDecor(el)) continue;
      const scrollX = inScrollX(el);
      // Only flag content-bearing or interactive elements that leave the viewport; decorative glows/
      // backgrounds are clipped by design (document scrollWidth is checked separately).
      const hasText = ((el.innerText || el.textContent || '').trim().length > 0);
      const interactive = /^(A|BUTTON|INPUT|SELECT|TEXTAREA|IMG|CANVAS|TABLE|VIDEO)$/.test(el.tagName);
      if (!scrollX && hasText && interactive === false && el.children.length > 0) continue; // container: children are flagged
      if (!scrollX && (r.right > vw + 2 || r.left < -2) && (hasText || interactive)) {
        out.outside.push(`${desc(el)} @ x=${Math.round(r.x)}..${Math.round(r.right)} (vw=${vw})`);
        if (out.outside.length >= 12) break;
      }
    }
    // leaf text clipping (no ellipsis / line-clamp → likely unintended)
    for (const el of all) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.children.length > 0) continue;
      const txt = (el.innerText || '').trim();
      if (!txt) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (hiddenDecor(el)) continue;
      const ellipsis = cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none';
      const clipX = /(hidden|clip)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 3;
      const clipY = /(hidden|clip)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 3;
      if ((clipX || clipY) && !ellipsis && el.clientWidth > 0) {
        // ignore known tiny badges/dots
        out.clipped.push(`${desc(el)} sw=${el.scrollWidth}/cw=${el.clientWidth} sh=${el.scrollHeight}/ch=${el.clientHeight}`);
        if (out.clipped.length >= 12) break;
      }
    }
    // horizontally scrollable table wrappers (allowed by design, reported for awareness)
    for (const el of document.querySelectorAll('.hp-table-wrap, .sq-table-wrap, .tr-table-wrap, .lg-table-wrap')) {
      if (el.scrollWidth > el.clientWidth + 2) {
        const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
        out.tableScroll.push(`${cls} ${el.scrollWidth}>${el.clientWidth}`);
      }
    }
    return out;
  }, { allowScrollX });
}

/** Summarise a layoutAudit into pass/warn lists (does not throw). */
export function auditSummary(a, tag = '') {
  const problems = [];
  const warnings = [];
  if (!a) return { problems: ['audit returned null'], warnings };
  if (a.docW > a.vw + 1) problems.push(`page scrollWidth ${a.docW}>${a.vw}`);
  if (a.contentOverflowX > 1) problems.push(`content scrollWidth overflow +${a.contentOverflowX}`);
  for (const o of a.outside) problems.push(`outside viewport: ${o}`);
  for (const c of a.clipped) warnings.push(`clipped text: ${c}`);
  for (const t of a.tableScroll) warnings.push(`table horizontal scroll: ${t}`);
  return { problems, warnings };
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Compute independent league table from world fixtures. */
export function computeTable(world) {
  const rows = {};
  for (const id of Object.keys(world.clubs)) {
    rows[id] = { clubId: id, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, gd: 0, points: 0, form: [] };
  }
  const playedFixtures = world.fixtures
    .filter((f) => f.result)
    .sort((a, b) => a.round - b.round || String(a.date).localeCompare(String(b.date)));
  for (const f of playedFixtures) {
    const r = f.result;
    const h = rows[f.homeId];
    const a = rows[f.awayId];
    if (!h || !a) continue;
    h.played++;
    a.played++;
    h.gf += r.homeGoals;
    h.ga += r.awayGoals;
    a.gf += r.awayGoals;
    a.ga += r.homeGoals;
    if (r.homeGoals > r.awayGoals) {
      h.won++;
      h.points += 3;
      a.lost++;
      h.form.push('W');
      a.form.push('L');
    } else if (r.homeGoals < r.awayGoals) {
      a.won++;
      a.points += 3;
      h.lost++;
      h.form.push('L');
      a.form.push('W');
    } else {
      h.drawn++;
      a.drawn++;
      h.points += 1;
      a.points += 1;
      h.form.push('D');
      a.form.push('D');
    }
  }
  for (const r of Object.values(rows)) {
    r.gd = r.gf - r.ga;
    r.form = r.form.slice(-5);
  }
  const sorted = Object.values(rows).sort(
    (a, b) =>
      b.points - a.points ||
      b.gd - a.gd ||
      b.gf - a.gf ||
      b.won - a.won ||
      (world.clubs[a.clubId]?.targetRank ?? 99) - (world.clubs[b.clubId]?.targetRank ?? 99) ||
      a.clubId.localeCompare(b.clubId),
  );
  sorted.forEach((r, i) => (r.position = i + 1));
  return sorted;
}

export { resolve as resolvePath };
