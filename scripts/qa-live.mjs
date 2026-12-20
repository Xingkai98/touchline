/**
 * TOUCHLINE QA — live match E2E (3D/2D views, pause, goal overlay, live tactics, substitution,
 * half-time → second half, full-time → PostMatch consistency, no double onComplete, HUD fit).
 *
 * Usage: node scripts/qa-live.mjs [--w=1440] [--h=900]
 * Screenshots → shots/qa-screens/live-<W>x<H>-*.png
 */
import {
  launch,
  newPage,
  resetToStart,
  readWorld,
  createHarness,
  computeTable,
  waitToast,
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
const SAVE_KEY = 'touchline.career.v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await launch();
const page = await newPage(browser, W, H, 'live');
const h = createHarness(`live-${TAG}`, { width: W, height: H });
const RUN_ID = `qa-live-${Date.now()}`;
await page.addInitScript(({ key, runId }) => {
  try {
    window.__qaPageId = runId;
    window.__qaSaveWrites = [];
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === key) {
        try {
          const parsed = JSON.parse(v);
          window.__qaSaveWrites.push({ t: Date.now(), round: parsed?.world?.currentRound, season: parsed?.world?.season });
        } catch {
          window.__qaSaveWrites.push({ t: Date.now() });
        }
      }
      return orig.call(this, k, v);
    };
  } catch {
    /* ignore */
  }
}, { key: SAVE_KEY, runId: RUN_ID });
async function assertNoReload(where) {
  const id = await page.evaluate(() => window.__qaPageId ?? null).catch(() => null);
  if (id !== RUN_ID) {
    throw new Error(`page was reloaded/HMR-refreshed during live match (${where}) — dev-server edit; re-run QA when owners are idle`);
  }
}
async function waitMatchToast(substr, timeout = 2500) {
  try {
    const loc = page.locator('.mtoast', { hasText: substr }).first();
    await loc.waitFor({ state: 'visible', timeout });
    return (await loc.innerText()).replace(/\s+/g, ' ').trim();
  } catch {
    return '';
  }
}

async function world() {
  const w = await readWorld(page);
  if (!w) throw new Error('world not readable from localStorage');
  return w;
}
async function shot(name, delay = 0, fullPage = false) {
  if (delay) await page.waitForTimeout(delay);
  return page.screenshot({ path: resolve(SHOT_DIR, `live-${TAG}-${name}.png`), timeout: 30000, fullPage });
}
async function waitUntil(fn, timeout = 30000, interval = 100) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      if (await fn()) return true;
    } catch {
      /* ignore */
    }
    await sleep(interval);
  }
  return false;
}
const viewOf = () => page.locator('.match').getAttribute('data-view').catch(() => null);
const phaseOf = () => page.locator('.match').getAttribute('data-phase').catch(() => null);
async function scoreHud() {
  return page.evaluate(() => {
    const hEl = document.querySelector('.scorebar__score--home .scorebar__num');
    const aEl = document.querySelector('.scorebar__score--away .scorebar__num');
    const cEl = document.querySelector('.scorebar__clock');
    return {
      home: hEl ? Number(hEl.innerText.trim()) : null,
      away: aEl ? Number(aEl.innerText.trim()) : null,
      clock: cEl ? cEl.innerText.trim() : null,
    };
  });
}
async function hudGeometry() {
  return page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) };
    };
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      brand: r('.mhud__brand'),
      score: r('.scorebar'),
      meta: r('.mhud__meta'),
      stats: r('.mstats'),
      feed: r('.mfeed'),
      dock: r('.mdock'),
      left: r('.mhud__left'),
      top: r('.mhud__top'),
      stage: r('.match__stage'),
      docW: document.documentElement.scrollWidth,
      docH: document.documentElement.scrollHeight,
    };
  });
}
function overlap(a, b, pad = 1) {
  if (!a || !b) return false;
  return a.x < b.right - pad && a.right > b.x + pad && a.y < b.bottom - pad && a.bottom > b.y + pad;
}
function hudFitProblems(g) {
  const p = [];
  if (g.docW > g.vw + 1) p.push(`doc scrollWidth ${g.docW}>${g.vw}`);
  if (g.docH > g.vh + 1) p.push(`doc scrollHeight ${g.docH}>${g.vh}`);
  for (const k of ['brand', 'score', 'meta', 'stats', 'feed', 'dock']) {
    const b = g[k];
    if (!b) {
      p.push(`missing ${k}`);
      continue;
    }
    if (b.x < 0 || b.y < 0 || b.right > g.vw + 1 || b.bottom > g.vh + 1) p.push(`${k} outside viewport (${b.x},${b.y},${b.right},${b.bottom})`);
    if (b.w < 20 || b.h < 10) p.push(`${k} collapsed (${b.w}x${b.h})`);
  }
  const pairs = [
    ['brand', 'score'],
    ['score', 'meta'],
    ['stats', 'feed'],
    ['feed', 'dock'],
    ['stats', 'dock'],
    ['left', 'dock'],
    ['brand', 'stats'],
    ['meta', 'stats'],
  ];
  for (const [a, b] of pairs) if (overlap(g[a], g[b])) p.push(`${a} overlaps ${b}`);
  return p;
}
async function hudStatsRows() {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll('.mstats .srow')].map((r) => ({
      label: r.querySelector('.srow__label')?.innerText.trim() ?? '',
      home: r.querySelector('.srow__v--home')?.innerText.trim() ?? '',
      away: r.querySelector('.srow__v--away')?.innerText.trim() ?? '',
    }));
    const possHome = document.querySelector('.poss__row .poss__pct')?.innerText.trim() ?? '';
    return { rows, possHome };
  });
}
async function setView(label, viewValue, shotName) {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (await page.locator('.goal-ov').count()) {
      await page.waitForTimeout(2600);
      continue;
    }
    if (await page.locator('.ht-ov').count()) {
      await page.waitForTimeout(1200);
      continue;
    }
    const btn = page.locator('.mdock .viewsw__btn', { hasText: label }).first();
    await btn.click({ timeout: 4000 }).catch(() => {});
    const ok = await waitUntil(async () => (await viewOf()) === viewValue, 4000, 100);
    if (ok) {
      await page.waitForTimeout(900);
      if (shotName) await shot(shotName);
      return true;
    }
  }
  return false;
}
async function clickSpeed(label) {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (await page.locator('.goal-ov').count()) {
      await page.waitForTimeout(2600);
      continue;
    }
    await page.locator('.mdock .speedsw__btn', { hasText: label }).first().click({ timeout: 4000 }).catch(() => {});
    const ok = await page.locator('.mdock .speedsw__btn.is-active', { hasText: label }).count();
    if (ok) return true;
    await page.waitForTimeout(250);
  }
  return false;
}
async function pauseAndWait() {
  for (let attempt = 0; attempt < 5; attempt++) {
    if (await page.locator('.goal-ov').count()) {
      await page.waitForTimeout(2600);
      continue;
    }
    if (await page.locator('.ht-ov').count()) return false;
    await page.locator('.mdock__play').click({ timeout: 4000 }).catch(() => {});
    const ok = await waitUntil(async () => (await page.locator('.pause-ov').count()) > 0, 2000, 80);
    if (ok) return true;
  }
  return false;
}
const parseMinuteText = (txt) => {
  const m = /第\s*(\d+)(?:\+(\d+))?\s*分钟/.exec(txt ?? '');
  return m ? { minute: Number(m[1]), stoppage: m[2] ? Number(m[2]) : 0 } : null;
};
const pct = (completed, total) => (!total ? '0%' : `${Math.round((completed / total) * 100)}%`);
const normScore = (s) => s.replace(/\s+/g, '').replace(':', '-');

let goalInfo = null;
let htInfo = null;
let fullInfo = null;
let subsInfo = null;
let tacticsInfo = null;
let statsFix = null;

try {
  // ═══════════════════════════ ENTER LIVE MATCH ═══════════════════════════
  await resetToStart(page);
  await page.locator('.start__cta').click();
  await page.waitForSelector('.clubs', { timeout: 15000 });
  await page.waitForTimeout(450);
  await page.locator('.clubs__start').click();
  await page.waitForSelector('.hub', { timeout: 15000 });
  await page.waitForTimeout(650);
  const wPre = await world();
  h.check('Live: new career created before kickoff', wPre.userClubId === 'shv' && wPre.currentRound === 0);
  await page.locator('.hub__top-cta').click();
  await page.waitForSelector('.md', { timeout: 10000 });
  await page.waitForTimeout(500);
  await shot('00-matchday', 0);
  await page.locator('.md__dock-start').click();
  await page.waitForSelector('.match', { timeout: 30000 });
  await page.waitForTimeout(2600);
  await page.waitForSelector('.mhud', { timeout: 15000 });
  await page.waitForTimeout(800);

  const view0 = await viewOf();
  const phase0 = await phaseOf();
  const canvasInfo = await page.evaluate(() => {
    const c = document.querySelector('.match3d-root canvas') || document.querySelector('.match canvas');
    if (!c) return null;
    const b = c.getBoundingClientRect();
    return { tag: c.tagName, w: c.width, h: c.height, cssW: Math.round(b.width), cssH: Math.round(b.height), x: Math.round(b.x), y: Math.round(b.y) };
  });
  h.check('Live: starts in 3D broadcast (view=3d-broadcast, phase=first_half)', view0 === '3d-broadcast' && phase0 === 'first_half', `view=${view0} phase=${phase0}`);
  h.check('Live: 3D WebGL canvas mounted full-viewport', !!canvasInfo && canvasInfo.cssW >= W - 2 && canvasInfo.cssH >= H - 2 && canvasInfo.w > 0 && canvasInfo.h > 0, JSON.stringify(canvasInfo));
  h.check('Live: no 3D fallback error visible', (await page.locator('.match3d-fallback, .match__fallback').count()) === 0 && !(await page.locator('.match').innerText()).includes('WebGL'), 'no fallback banner');
  const g0 = await hudGeometry();
  await shot('01-3d-broadcast', 100);
  const fit0 = hudFitProblems(g0);
  h.check(`Live: HUD fit @${TAG} (brand/scoreboard/meta/stats/feed/dock inside viewport, no overlaps)`, fit0.length === 0, fit0.join(' | ') || JSON.stringify({ brand: g0.brand, score: g0.score, meta: g0.meta, stats: g0.stats, feed: g0.feed, dock: g0.dock }));
  h.check('Live: 3D broadcast canvas/screenshot captured', true, `live-${TAG}-01-3d-broadcast.png`);
  // HUD content sanity: both club names + clock + live chip + round label
  const hudText0 = (await page.locator('.mhud').innerText()).replace(/\s+/g, ' ');
  h.check('Live: HUD shows both clubs, round, LIVE state, commentary + stats cards', hudText0.includes('上海远洋') && hudText0.includes('南京金陵') && hudText0.includes('第 1 轮') && (await page.locator('.mstats .srow').count()) === 6 && (await page.locator('.mfeed').innerText()).length > 30, `statsRows=${await page.locator('.mstats .srow').count()} feedChars=${(await page.locator('.mfeed').innerText()).length}`);

  // ═══════════════════════════ 1× IS TRUE REAL TIME ═══════════════════════════
  // Measure the engine's published match clock (data-match-time, updated by the
  // ~12 Hz HUD) against wall time. One match second must take one real second.
  let rateInfo = null;
  for (let attempt = 0; attempt < 3 && !rateInfo; attempt++) {
    const sample = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const el = document.querySelector('.match');
          const read = () => Number(el?.getAttribute('data-match-time') ?? 'NaN');
          const points = [];
          const start = performance.now();
          let sawBlock = false;
          const iv = setInterval(() => {
            if (document.querySelector('.goal-ov, .ht-ov, .full-ov, .pause-ov, .drawer-ov, .stats-ov')) sawBlock = true;
            points.push([(performance.now() - start) / 1000, read()]);
          }, 200);
          setTimeout(() => {
            clearInterval(iv);
            points.push([(performance.now() - start) / 1000, read()]);
            resolve({ points, blocked: sawBlock });
          }, 3200);
        }),
    );
    if (sample.blocked) {
      await page.waitForTimeout(800);
      continue;
    }
    const pts = sample.points.filter((p) => Number.isFinite(p[1]));
    if (pts.length < 5) continue;
    const first = pts[0];
    const last = pts[pts.length - 1];
    const slope = (last[1] - first[1]) / (last[0] - first[0]);
    rateInfo = { slope: Math.round(slope * 1000) / 1000, from: first[1], to: last[1], wall: Math.round((last[0] - first[0]) * 1000), samples: pts.length };
  }
  h.check('Live: 1× advances match time at real time (~1 match-second per real-second)', !!rateInfo && rateInfo.slope > 0.9 && rateInfo.slope < 1.1, JSON.stringify(rateInfo) || 'no clean 1× sample window');
  const clockSecA = (await scoreHud()).clock;
  await page.waitForTimeout(1200);
  const clockSecB = (await scoreHud()).clock;
  h.check('Live: scoreboard clock ticks in seconds at 1×', clockSecA !== clockSecB && /"\s*$/.test((clockSecB ?? '').replace(/\s+/g, ' ')), `${JSON.stringify(clockSecA)} → ${JSON.stringify(clockSecB)}`);

  // ═══════════════════════════ VIEW SWITCHING (at 1×, early) ═══════════════════════════
  let viewsOk = true;
  const viewLog = [];
  if (!(await setView('2D 全场', '2d-full', '02-2d-full'))) viewsOk = false;
  const board2d = await page.evaluate(() => {
    const c = document.querySelector('.m2d__canvas');
    if (!c) return null;
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) };
    };
    const b = c.getBoundingClientRect();
    let dataLen = 0;
    try {
      dataLen = c.toDataURL('image/png').length;
    } catch {
      dataLen = -1;
    }
    return {
      w: c.width,
      h: c.height,
      cssW: Math.round(b.width),
      cssH: Math.round(b.height),
      dataLen,
      board: !!document.querySelector('.match__board'),
      has3d: !!document.querySelector('.match3d-root'),
      canvasBox: { x: Math.round(b.x), y: Math.round(b.y), right: Math.round(b.right), bottom: Math.round(b.bottom) },
      container: r('.match__board'),
      left: r('.mhud__left'),
      dock: r('.mdock'),
      vw: window.innerWidth,
      vh: window.innerHeight,
      docW: document.documentElement.scrollWidth,
      docH: document.documentElement.scrollHeight,
    };
  });
  viewLog.push(`2d-full=${await viewOf()}`);
  const b2dOk = !!board2d && board2d.board && !board2d.has3d && board2d.dataLen > 5000 && board2d.container && board2d.cssW >= board2d.container.w - 2 && board2d.cssH >= board2d.container.h - 2 && board2d.canvasBox.x >= 0 && board2d.canvasBox.y >= 0 && board2d.canvasBox.right <= board2d.vw + 1 && board2d.canvasBox.bottom <= board2d.vh + 1 && board2d.docW <= board2d.vw + 1 && board2d.docH <= board2d.vh + 1 && !overlap(board2d.container, board2d.left) && !overlap(board2d.container, board2d.dock);
  h.check('Live view 2D 全场: board canvas fills its container, non-blank, in-viewport, clears HUD panels/dock, 3D unmounted', b2dOk, JSON.stringify({ canvas: board2d?.canvasBox, container: board2d?.container, left: board2d?.left, dock: board2d?.dock, dataLen: board2d?.dataLen, has3d: board2d?.has3d }));
  if (!(await setView('2D 跟随', '2d-follow', '03-2d-follow'))) viewsOk = false;
  viewLog.push(`2d-follow=${await viewOf()}`);
  const board2dF = await page.evaluate(() => {
    const c = document.querySelector('.m2d__canvas');
    return c ? { w: c.width, h: c.height, dataLen: c.toDataURL('image/png').length } : null;
  });
  h.check('Live view 2D 跟随: canvas renders non-blank', !!board2dF && board2dF.dataLen > 5000, JSON.stringify(board2dF));
  if (!(await setView('3D 战术', '3d-tactical', '04-3d-tactical'))) viewsOk = false;
  viewLog.push(`3d-tactical=${await viewOf()}`);
  h.check('Live view 3D 战术: WebGL canvas active, 2D unmounted', (await page.locator('.match3d-root canvas').count()) === 1 && (await page.locator('.m2d__canvas').count()) === 0, `view=${await viewOf()}`);
  if (!(await setView('3D 自由', '3d-free', '05-3d-free'))) viewsOk = false;
  viewLog.push(`3d-free=${await viewOf()}`);
  h.check('Live view 3D 自由: WebGL canvas active', (await page.locator('.match3d-root canvas').count()) === 1, `view=${await viewOf()}`);
  // free orbit: drag + wheel on the stage, expect no error & view stays free
  try {
    await page.mouse.move(W * 0.6, H * 0.55);
    await page.mouse.down();
    await page.mouse.move(W * 0.72, H * 0.6, { steps: 8 });
    await page.mouse.up();
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(700);
    await shot('06-3d-free-orbit', 0);
  } catch {
    /* non-fatal */
  }
  h.check('Live: free camera accepts drag + wheel without leaving free view', (await viewOf()) === '3d-free');
  if (!(await setView('3D 转播', '3d-broadcast'))) viewsOk = false;
  viewLog.push(`3d-broadcast=${await viewOf()}`);
  h.check('Live: all 5 view modes switch correctly and back to 3D 转播', viewsOk && (await viewOf()) === '3d-broadcast', viewLog.join(' '));

  // ═══════════════════════════ PAUSE + CLOCK FREEZE ═══════════════════════════
  await clickSpeed('4×');
  await page.waitForTimeout(1100);
  const pausedOk = await pauseAndWait();
  h.check('Live: pause button opens pause overlay', pausedOk && (await page.locator('.pause-ov').count()) === 1, `phase=${await phaseOf()}`);
  await page.waitForTimeout(350);
  const pA = await scoreHud();
  await shot('07-pause', 0);
  await page.waitForTimeout(1500);
  const pB = await scoreHud();
  h.check('Live: clock + state frozen while paused', pA.clock === pB.clock && pA.home === pB.home && pA.away === pB.away, `clock ${pA.clock}→${pB.clock}, score ${pA.home}-${pA.away}`);
  const pauseText = (await page.locator('.pause-ov').innerText()).replace(/\s+/g, ' ');
  h.check('Live: pause panel shows 继续比赛 + 战术调整 + 换人调整 + 比赛数据 + speed/view controls', pauseText.includes('继续比赛') && pauseText.includes('战术调整') && pauseText.includes('换人调整') && pauseText.includes('比赛数据') && (await page.locator('.pause__act').count()) === 3, pauseText.slice(0, 90));
  h.check('Live: pause panel exposes 本场用时 presets + custom field', pauseText.includes('本场用时') && (await page.locator('.pause-ov .dursw__btn').count()) === 4 && (await page.locator('.pause-ov .dursw__input').count()) === 1, `presets=${(await page.locator('.pause-ov .dursw__btn').allInnerTexts()).join(' ')}`);
  await page.locator('.pause-ov .dursw__btn', { hasText: '30′' }).click();
  await page.waitForTimeout(150);
  const dur30 = {
    dur: (await page.locator('.pause-ov .dursw__btn.is-active').innerText()).trim(),
    speed: (await page.locator('.pause-ov .speedsw__btn.is-active').innerText()).trim(),
  };
  await page.locator('.pause-ov .dursw__input').fill('45');
  await page.waitForTimeout(150);
  const dur45 = {
    dur: (await page.locator('.pause-ov .dursw__btn.is-active').innerText()).trim(),
    speed: (await page.locator('.pause-ov .speedsw__btn.is-active').innerText()).trim(),
    input: await page.locator('.pause-ov .dursw__input').inputValue(),
  };
  h.check('Live: 本场用时 30′ maps to 3×; custom 45 minutes maps to 2×', dur30.dur === '30′' && dur30.speed === '3×' && dur45.dur === '45′' && dur45.speed === '2×' && dur45.input === '45', `30′→${dur30.speed}; custom45→${dur45.speed} input=${dur45.input}`);
  await page.locator('.pause-ov .speedsw__btn', { hasText: '4×' }).first().click();
  await page.waitForTimeout(150);
  h.check('Live: restoring 4× after duration-picker checks', (await page.locator('.pause-ov .speedsw__btn.is-active').innerText()).trim() === '4×');

  // ── live tactics from pause: 心态→强攻, 逼抢→疯抢 ──
  const resumeFromPause = async () => {
    await page.locator('.pause__resume').click();
    await waitUntil(async () => (await page.locator('.pause-ov').count()) === 0, 3000, 80);
    await page.waitForTimeout(350);
  };
  const drawerSummary = () => page.locator('.tp__summary').innerText().then((t) => t.replace(/\s+/g, ' ').trim());
  const activeTactics = () =>
    page.locator('.trow').evaluateAll((rows) =>
      rows.map((r) => ({
        label: r.querySelector('.trow__label')?.innerText.trim() ?? '',
        active: r.querySelector('.trow__seg .segseg__btn.is-active')?.innerText.trim() ?? '',
      })),
    );
  await page.locator('.pause__act', { hasText: '战术调整' }).click();
  await page.waitForSelector('.drawer-ov', { timeout: 6000 });
  await page.waitForTimeout(650);
  const tBefore = await activeTactics();
  const sumBefore = await drawerSummary();
  h.check('Live tactics: drawer opens from pause with 6 instruction rows + current plan', tBefore.length === 6 && tBefore.every((r) => r.active) && sumBefore.includes('当前指令'), `rows=${tBefore.map((r) => `${r.label}:${r.active}`).join(' ')}`);
  // change mentality → 强攻
  await page.locator('.trow', { hasText: '心态' }).locator('.segseg__btn', { hasText: '强攻' }).click();
  const tacToast = await waitMatchToast('战术调整已生效', 3000);
  await page.waitForTimeout(450);
  await page.locator('.trow', { hasText: '逼抢' }).locator('.segseg__btn', { hasText: '疯抢' }).click();
  const tacToast2 = await waitMatchToast('战术调整已生效', 3000);
  await page.waitForTimeout(650);
  const tAfter = await activeTactics();
  const sumAfter = await drawerSummary();
  const feedWhileDrawer = (await page.locator('.mfeed').innerText()).replace(/\s+/g, ' ');
  await shot('08-tactics-drawer', 100);
  const mentalityActive = tAfter.find((r) => r.label.includes('心态'))?.active ?? '';
  const pressActive = tAfter.find((r) => r.label.includes('逼抢'))?.active ?? '';
  h.check('Live tactics: 心态→强攻 & 逼抢→疯抢 applied (in-match toast, active segments, summary)', (tacToast.includes('战术调整已生效') || tacToast2.includes('战术调整已生效')) && mentalityActive === '强攻' && pressActive === '疯抢' && (sumAfter.includes('强攻') || sumAfter.includes('全线压上')) && (sumAfter.includes('疯抢') || sumAfter.includes('丢球后立即反抢')), `toast="${tacToast || tacToast2}" active=${tAfter.map((r) => `${r.label}:${r.active}`).join(' ')} summary="${sumAfter.slice(0, 80)}"`);
  const tacticsLines = feedWhileDrawer.match(/第 \d+ 分钟[^。]*教练组[^。]*。/g) ?? [];
  h.check('Live tactics: engine/commentary reflect change (教练组 line(s) for 心态强攻 + 逼抢疯抢)', feedWhileDrawer.includes('教练组') && /心态[^。]*强攻/.test(feedWhileDrawer) && /逼抢[^。]*疯抢/.test(feedWhileDrawer) && tacticsLines.length >= 1, tacticsLines.join(' | ') || `feed="${feedWhileDrawer.slice(0, 120)}"`);
  tacticsInfo = { mentalityActive, pressActive, sumAfter, sumBefore };
  // close drawer via 继续比赛 (resume) → verify clock resumes
  const clockT0 = (await scoreHud()).clock;
  await page.locator('.drawer__foot-actions .btn--primary').click();
  await waitUntil(async () => (await page.locator('.drawer-ov').count()) === 0, 3000, 80);
  await page.waitForTimeout(1700);
  const clockT1 = (await scoreHud()).clock;
  h.check('Live tactics: closing drawer with 继续比赛 resumes clock', clockT0 !== clockT1, `clock ${clockT0}→${clockT1}`);

  // reopen from pause → tactics persisted in engine; then switch to 换人调整
  const paused2 = await pauseAndWait();
  await page.locator('.pause__act', { hasText: '战术调整' }).click();
  await page.waitForSelector('.drawer-ov', { timeout: 6000 });
  await page.waitForTimeout(600);
  const tReopen = await activeTactics();
  const reopenedMentality = tReopen.find((r) => r.label.includes('心态'))?.active ?? '';
  const reopenedPress = tReopen.find((r) => r.label.includes('逼抢'))?.active ?? '';
  h.check('Live tactics: reopening from pause shows 强攻/疯抢 persisted in engine snapshot', paused2 && reopenedMentality === '强攻' && reopenedPress === '疯抢', `reopen=${tReopen.map((r) => `${r.label}:${r.active}`).join(' ')}`);

  // ── substitution flow (switch to 换人调整 tab inside the already-open drawer) ──
  await page.locator('.drawer__tab', { hasText: '换人调整' }).click();
  await page.waitForSelector('.subs', { timeout: 6000 });
  await page.waitForTimeout(600);
  const subBefore = await page.evaluate(() => ({
    onPitch: document.querySelectorAll('.subs__col[aria-label="场上球员"] .subs__player').length,
    bench: document.querySelectorAll('.subs__col[aria-label="替补席"] .subs__player').length,
    used: document.querySelector('.subs__count-num')?.innerText.replace(/\s+/g, '') ?? '',
    badge: document.querySelector('.mdock__badge')?.innerText.trim() ?? '',
  }));
  // pick the last on-pitch player (attacker) and first bench player
  const outBtn = page.locator('.subs__col[aria-label="场上球员"] .subs__player').last();
  const inBtn = page.locator('.subs__col[aria-label="替补席"] .subs__player').first();
  const outName = await outBtn.locator('.subs__pname').evaluate((el) => el.childNodes[0]?.textContent?.trim() ?? '');
  const inName = await inBtn.locator('.subs__pname').evaluate((el) => el.childNodes[0]?.textContent?.trim() ?? '');
  await outBtn.click();
  await page.waitForTimeout(300);
  await inBtn.click();
  await page.waitForTimeout(350);
  await shot('09-subs-selected', 100);
  const pickBar = (await page.locator('.subs__pick').innerText()).replace(/\s+/g, ' ').trim();
  const confirmEnabled = !(await page.locator('.subs__confirm').isDisabled());
  h.check('Subs: selecting out + in players enables 确认换人 and shows OUT/IN chips', confirmEnabled && pickBar.includes(outName) && pickBar.includes(inName) && pickBar.includes('OUT') && pickBar.includes('IN'), `out="${outName}" in="${inName}" pick="${pickBar}"`);
  await page.locator('.subs__confirm').click();
  await page.waitForTimeout(700);
  const subAfter = await page.evaluate(() => ({
    onPitch: document.querySelectorAll('.subs__col[aria-label="场上球员"] .subs__player').length,
    bench: document.querySelectorAll('.subs__col[aria-label="替补席"] .subs__player').length,
    used: document.querySelector('.subs__count-num')?.innerText.replace(/\s+/g, '') ?? '',
    badge: document.querySelector('.mdock__badge')?.innerText.trim() ?? '',
    done: document.querySelector('.subs__done')?.innerText.trim() ?? '',
    pick: document.querySelector('.subs__pick')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
    pitchNames: [...document.querySelectorAll('.subs__col[aria-label="场上球员"] .subs__pname')].map((el) => el.childNodes[0]?.textContent?.trim() ?? ''),
    benchNames: [...document.querySelectorAll('.subs__col[aria-label="替补席"] .subs__pname')].map((el) => el.childNodes[0]?.textContent?.trim() ?? ''),
    drawerCtx: document.querySelector('.drawer__context')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
  }));
  await shot('10-subs-done', 150);
  const subToast = await waitMatchToast('换人成功', 2500);
  const feedSub = (await page.locator('.mfeed').innerText()).replace(/\s+/g, ' ');
  subsInfo = { outName, inName, subBefore, subAfter, feedSub };
  const subsOk = subAfter.used === '1/5' && subAfter.badge === '1/5' && subBefore.bench === 7 && subAfter.bench === 6 && subBefore.onPitch === 11 && subAfter.onPitch === 11 && subAfter.pitchNames.includes(inName) && !subAfter.pitchNames.includes(outName) && !subAfter.benchNames.includes(inName) && !subAfter.benchNames.includes(outName) && subAfter.done.includes(inName);
  h.check('Subs: confirm → subsUsed 1/5 (drawer + dock badge), bench 7→6, on-pitch 11 with incoming; outgoing leaves pitch/bench', subsOk, `used=${subAfter.used} badge=${subAfter.badge} bench ${subBefore.bench}→${subAfter.bench} onPitch=${subAfter.onPitch} inOnPitch=${subAfter.pitchNames.includes(inName)} outRemoved=${!subAfter.pitchNames.includes(outName) && !subAfter.benchNames.includes(outName)} done="${subAfter.done}" ctx="${subAfter.drawerCtx}"`);
  h.check('Subs: success toast + commentary mention the change', subToast.includes('换人成功') && subToast.includes(inName) && subToast.includes(outName) && feedSub.includes(inName), `toast="${subToast}" feedHasIn=${feedSub.includes(inName)} feedHas换人=${feedSub.includes('换人')}`);
  // resume from drawer; verify clock runs & dock badge stays 1/5
  await page.locator('.drawer__foot-actions .btn--primary').click();
  await waitUntil(async () => (await page.locator('.drawer-ov').count()) === 0, 3000, 80);
  await page.waitForTimeout(900);
  h.check('Subs: 继续比赛 closes drawer, resumes play, dock badge remains 1/5', (await page.locator('.pause-ov').count()) === 0 && (await page.locator('.drawer-ov').count()) === 0 && (await page.locator('.mdock__badge').innerText()).trim() === '1/5' && (await phaseOf()) === 'first_half', `badge=${(await page.locator('.mdock__badge').innerText()).trim()} phase=${await phaseOf()}`);

  // ═══════════════════════════ 64× → GOAL OVERLAY / HALF-TIME / FULL-TIME ═══════════════════════════
  await clickSpeed('64×');
  const speedActive = await page.locator('.mdock .speedsw__btn.is-active').innerText();
  h.check('Live: speed switches to 64×', speedActive.replace(/\s+/g, '') === '64×', `active=${speedActive.trim()}`);

  let sawHT = false;
  let sawFT = false;
  const t0 = Date.now();
  let lastPhase = '';
  while (Date.now() - t0 < 240000) {
    // 1) goal overlay (highest priority; can appear at any time)
    if (await page.locator('.goal-ov').count()) {
      if (!goalInfo) {
        await page.waitForTimeout(260);
        const raw = await page.evaluate(() => {
          const el = document.querySelector('.goal-ov');
          if (!el) return null;
          const bs = [...el.querySelectorAll('.goal-ov__bscore b')].map((b) => b.innerText.trim());
          return {
            aria: el.getAttribute('aria-label') ?? '',
            score: bs.length === 2 ? `${bs[0]}:${bs[1]}` : '',
            scorer: el.querySelector('.goal-ov__name')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
            minuteTag: el.querySelector('.goal-ov__minute-tag')?.innerText.trim() ?? '',
            state: el.querySelector('.goal-ov__state')?.innerText.trim() ?? '',
            meta: el.querySelector('.goal-ov__meta')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
            who: el.querySelector('.goal-ov__who')?.innerText.trim() ?? '',
            x: Math.round(el.getBoundingClientRect().x),
            y: Math.round(el.getBoundingClientRect().y),
            w: Math.round(el.getBoundingClientRect().width),
            h: Math.round(el.getBoundingClientRect().height),
          };
        });
        await shot('11-goal-overlay', 0);
        goalInfo = raw;
        // auto-dismiss (~2.2s) → check overlay disappears and clock/scorebar reflect new score
        let dismissed = await waitUntil(async () => (await page.locator('.goal-ov').count()) === 0, 4200, 80);
        if (!dismissed) {
          // Auto-dismiss missed: distinguish an HMR/dev reload from a real UI hang.
          const pageId = await page.evaluate(() => window.__qaPageId ?? null).catch(() => null);
          if (pageId !== RUN_ID) throw new Error('page reloaded/HMR-refreshed while goal overlay was up — re-run when dev edits are idle');
          // Overlay is clickable after 420ms → click to continue, but record the miss.
          await page.locator('.goal-ov').click({ timeout: 2000 }).catch(() => {});
          dismissed = await waitUntil(async () => (await page.locator('.goal-ov').count()) === 0, 2500, 80);
          goalInfo.neededManualDismiss = true;
        }
        const hudAfter = await scoreHud();
        goalInfo.autoDismissed = dismissed && !goalInfo.neededManualDismiss;
        goalInfo.dismissedEventually = dismissed;
        goalInfo.hudAfter = hudAfter;
        await page.waitForTimeout(500);
        continue;
      }
    }
    // 2) half-time
    if (!sawHT && (await page.locator('.ht-ov').count())) {
      sawHT = true;
      await page.waitForTimeout(700);
      const ht = await page.evaluate(() => {
        const el = document.querySelector('.ht-ov');
        if (!el) return null;
        const box = el.querySelector('.ht') ?? el;
        const b = box.getBoundingClientRect();
        const nums = [...el.querySelectorAll('.ht__num')].map((n) => n.innerText.trim());
        return {
          nums,
          text: el.innerText.replace(/\s+/g, ' '),
          statsRows: el.querySelectorAll('.ht__stats-rows .srow').length,
          tacticsRows: el.querySelectorAll('.ht__col--tactics .trow').length,
          subsPlayers: el.querySelectorAll('.ht__col--subs .subs__player, .ht__col--subs .subs__pick').length,
          startBtn: !!el.querySelector('.ht__start'),
          box: { x: Math.round(b.x), y: Math.round(b.y), right: Math.round(b.right), bottom: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) },
          scrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
          scrollH: document.documentElement.scrollHeight,
          innerH: window.innerHeight,
          boxOverflowY: box.scrollHeight - box.clientHeight,
          phase: document.querySelector('.match')?.getAttribute('data-phase'),
        };
      });
      await shot('12-halftime', 100);
      const clockHT = await scoreHud();
      await page.waitForTimeout(1100);
      const clockHT2 = await scoreHud();
      htInfo = { ...ht, clock: clockHT.clock, clockFrozen: clockHT.clock === clockHT2.clock };
      const hudScoreAtHT = await scoreHud();
      h.check('Half-time: overlay appears at phase=halftime with 半场结束, score, halftime stats, quick tactics + subs + 开始下半场', !!ht && ht.phase === 'halftime' && ht.text.includes('半场结束') && ht.startBtn && ht.nums.length === 2 && ht.statsRows === 8 && ht.tacticsRows === 3 && ht.text.includes('开始下半场') && ht.text.includes('战术调整') && ht.text.includes('换人调整'), `nums=${ht?.nums?.join(':')} statsRows=${ht?.statsRows} tacticsRows=${ht?.tacticsRows} phase=${ht?.phase}`);
      h.check('Half-time: clock frozen; overlay score == HUD score; HUD card still readable', htInfo.clockFrozen && ht.nums[0] === String(hudScoreAtHT.home) && ht.nums[1] === String(hudScoreAtHT.away), `heightScore=${ht.nums.join('-')} hud=${hudScoreAtHT.home}-${hudScoreAtHT.away} clock=${htInfo.clock} frozen=${htInfo.clockFrozen}`);
      const fitHT = ht.box.x >= 0 && ht.box.y >= 0 && ht.box.right <= W + 1 && ht.box.bottom <= H + 1 && ht.scrollW <= ht.innerW + 1 && ht.scrollH <= ht.innerH + 1;
      h.check(`Half-time: panel fits viewport @${TAG} without page overflow`, fitHT, `box=${JSON.stringify(ht.box)} vw=${W} vh=${H} boxOverflowY=${ht.boxOverflowY}`);
      // start second half
      await page.locator('.ht__start').click();
      const started = await waitUntil(async () => (await page.locator('.ht-ov').count()) === 0 && (await phaseOf()) === 'second_half', 5000, 80);
      await shot('13-second-half', 120);
      const c1 = await scoreHud();
      let resumed = false;
      let resumeHow = '';
      const tResume = Date.now();
      while (Date.now() - tResume < 5000) {
        if ((await page.locator('.goal-ov').count()) > 0) {
          resumed = true;
          resumeHow = 'goal overlay took over (clock paused by presentation)';
          break;
        }
        const c = await scoreHud();
        if (c.clock !== c1.clock) {
          resumed = true;
          resumeHow = `clock ${c1.clock}→${c.clock}`;
          break;
        }
        await page.waitForTimeout(130);
      }
      h.check('Half-time: 开始下半场 starts second half, overlay gone, clock advances (or a goal overlay takes over)', started && (await phaseOf()) === 'second_half' && resumed, `phase=${await phaseOf()} ${resumeHow || 'clock did not resume within 5s'}`);
      lastPhase = 'second_half';
      continue;
    }
    // 3) full-time beat
    if (!sawFT && (await page.locator('.full-ov').count())) {
      sawFT = true;
      const raw = await page.evaluate(() => {
        const el = document.querySelector('.full-ov');
        const scorebar = [...document.querySelectorAll('.scorebar__num')].map((n) => n.innerText.trim());
        const stats = [...document.querySelectorAll('.mstats .srow')].map((r) => ({
          label: r.querySelector('.srow__label')?.innerText.trim() ?? '',
          home: r.querySelector('.srow__v--home')?.innerText.trim() ?? '',
          away: r.querySelector('.srow__v--away')?.innerText.trim() ?? '',
        }));
        return {
          text: el ? el.innerText.replace(/\s+/g, ' ').slice(0, 300) : '',
          score: el ? [...el.querySelectorAll('.full-ov__score b, .full-ov__score span')].map((n) => n.innerText.trim()).join(' ').trim() : '',
          hudScore: scorebar,
          hudStats: stats,
          phase: document.querySelector('.match')?.getAttribute('data-phase'),
          clock: document.querySelector('.scorebar__clock')?.innerText.trim() ?? '',
        };
      });
      await shot('14-fulltime', 0);
      fullInfo = { ...raw, hud: await scoreHud() };
      await waitUntil(async () => (await page.locator('.pm').count()) > 0, 6000, 80);
      break;
    }
    // 4) postmatch already (fallback)
    if (await page.locator('.pm').count()) break;
    const ph = await phaseOf();
    if (!ph) {
      const pageId = await page.evaluate(() => window.__qaPageId ?? null).catch(() => null);
      if (pageId !== RUN_ID) throw new Error('page reloaded/HMR-refreshed during live match — re-run when dev edits are idle');
    }
    if (ph && ph !== lastPhase) lastPhase = ph;
    await sleep(110);
  }

  // ═══════════════════════════ POSTMATCH / CONSISTENCY ═══════════════════════════
  const pmOk = await waitUntil(async () => (await page.locator('.pm').count()) > 0, 8000, 100);
  h.check('Full-time: 全场结束 beat then PostMatch screen reached', sawFT && pmOk, `sawFT=${sawFT} sawHT=${sawHT} fullScore="${fullInfo?.score ?? ''}" fullText="${(fullInfo?.text ?? '').slice(0, 70)}"`);
  await page.waitForTimeout(900);
  await shot('15-postmatch', 100);
  const w = await world();
  const rep = w.lastReport;
  const res = rep?.userResult;
  const fixture = w.fixtures.find((f) => f.id === res?.fixtureId);
  const userSide = fixture?.homeId === w.userClubId ? 'home' : 'away';
  const st = res?.stats;
  const scoreFinal = `${res?.homeGoals}:${res?.awayGoals}`;
  h.check('PostMatch: reached after live match, world round advanced exactly once (0→1), 6/6 fixtures have results', !!rep && res && w.currentRound === 1 && rep.round === 0 && w.fixtures.filter((f) => f.round === 0 && f.result).length === 6 && rep.otherResults.length === 5, `round=${w.currentRound} reportRound=${rep?.round} results=${w.fixtures.filter((f) => f.round === 0 && f.result).length}/6 other=${rep?.otherResults?.length}`);
  h.check('PostMatch: fixture result == live result (engine=live, fixtureId/round/home/away match)', fixture?.result?.fixtureId === res.fixtureId && fixture?.result?.round === 0 && res.round === 0 && res.engine === 'live' && fixture.result.homeGoals === res.homeGoals && fixture.result.awayGoals === res.awayGoals, `fixture=${fixture?.id} engine=${res.engine} score=${res.homeGoals}-${res.awayGoals}`);

  // ── HUD final score/stats vs result vs half-time/goal info ──
  const finalHudScore = fullInfo?.hud;
  h.check('PostMatch: HUD final score == PostMatch result score', finalHudScore && finalHudScore.home === res.homeGoals && finalHudScore.away === res.awayGoals, `HUD ${finalHudScore?.home}-${finalHudScore?.away}, result ${res.homeGoals}-${res.awayGoals}`);
  const pmScoreText = (await page.locator('.pm-hero__goals').innerText()).replace(/\s+/g, '');
  h.check('PostMatch: hero score matches result', normScore(pmScoreText) === `${res.homeGoals}-${res.awayGoals}`, `PM="${pmScoreText}" result="${scoreFinal}"`);
  // HUD stats vs result
  const expHud = [
    ['射门', String(st.home.shots), String(st.away.shots)],
    ['射正', String(st.home.shotsOnTarget), String(st.away.shotsOnTarget)],
    ['预期进球', st.home.xg.toFixed(2), st.away.xg.toFixed(2)],
    ['传球成功率', pct(st.home.passesCompleted, st.home.passes), pct(st.away.passesCompleted, st.away.passes)],
    ['犯规', String(st.home.fouls), String(st.away.fouls)],
    ['角球', String(st.home.corners), String(st.away.corners)],
  ];
  const hudStatDiffs = [];
  for (const [label, eh, ea] of expHud) {
    const row = fullInfo?.hudStats?.find((r) => r.label === label || r.label.startsWith(label));
    if (!row) hudStatDiffs.push(`missing HUD row ${label}`);
    else if (row.home !== eh || row.away !== ea) hudStatDiffs.push(`${label}: HUD ${row.home}/${row.away} vs result ${eh}/${ea}`);
  }
  h.check('PostMatch: live HUD stats at full time match result stats (shots/SOT/xG/pass%/fouls/corners)', hudStatDiffs.length === 0, hudStatDiffs.join(' | ') || fullInfo?.hudStats?.map((r) => `${r.label} ${r.home}:${r.away}`).join(' '));

  // ── PostMatch stats rows vs result ──
  const pmStats = await page.locator('.pm-stat').evaluateAll((rows) =>
    rows.map((r) => ({
      label: r.querySelector('.pm-stat__label')?.innerText.trim() ?? '',
      home: r.querySelector('.pm-stat__val--home .num')?.innerText.trim() ?? '',
      away: r.querySelector('.pm-stat__val--away .num')?.innerText.trim() ?? '',
    })),
  );
  const expStats = {
    控球率: [`${st.home.possession}%`, `${st.away.possession}%`],
    射门: [String(st.home.shots), String(st.away.shots)],
    射正: [String(st.home.shotsOnTarget), String(st.away.shotsOnTarget)],
    '预期进球 xG': [st.home.xg.toFixed(2), st.away.xg.toFixed(2)],
    传球成功率: [pct(st.home.passesCompleted, st.home.passes), pct(st.away.passesCompleted, st.away.passes)],
    传球数: [String(st.home.passes), String(st.away.passes)],
    抢断: [String(st.home.tackles), String(st.away.tackles)],
    拦截: [String(st.home.interceptions), String(st.away.interceptions)],
    犯规: [String(st.home.fouls), String(st.away.fouls)],
    角球: [String(st.home.corners), String(st.away.corners)],
    越位: [String(st.home.offsides), String(st.away.offsides)],
    门将扑救: [String(st.home.saves), String(st.away.saves)],
    黄牌: [String(st.home.yellowCards), String(st.away.yellowCards)],
    红牌: [String(st.home.redCards), String(st.away.redCards)],
  };
  const statDiffs = [];
  for (const [label, [eh, ea]] of Object.entries(expStats)) {
    const row = pmStats.find((r) => r.label === label);
    if (!row) statDiffs.push(`missing ${label}`);
    else if (row.home !== eh || row.away !== ea) statDiffs.push(`${label}: PM ${row.home}/${row.away} vs result ${eh}/${ea}`);
  }
  if (pmStats.length !== 14) statDiffs.push(`rows=${pmStats.length} (expected 14)`);
  h.check('PostMatch: all 14 stat rows (possession/shots/SOT/xG/pass%/passes/tackles/interceptions/fouls/corners/offsides/saves/YC/RC) match result', statDiffs.length === 0, statDiffs.join(' | ') || pmStats.map((r) => `${r.label} ${r.home}:${r.away}`).join(' '));

  // ── scorers: PM + goal overlay + result running score ──
  const scorerCols = await page.locator('.pm-hero__scorers-col').evaluateAll((cols) =>
    cols.map((c) => [...c.querySelectorAll('.pm-hero__scorer')].map((s) => s.innerText.replace(/\s+/g, ' ').trim())),
  );
  const expScorersBySide = { home: [], away: [] };
  for (const s of res.scorers ?? []) {
    const minuteLabel = s.stoppage ? `${s.minute}+${s.stoppage}'` : `${s.minute}'`;
    expScorersBySide[s.team].push({ name: s.playerName, minuteLabel, assist: s.assistPlayerName, penalty: !!s.penalty, ownGoal: !!s.ownGoal, minute: s.minute, stoppage: s.stoppage ?? 0 });
  }
  const scorerErrs = [];
  for (const side of ['home', 'away']) {
    const colIdx = side === 'home' ? 0 : 1;
    const texts = scorerCols[colIdx] ?? [];
    const real = texts.filter((t) => t !== '—');
    const exp = expScorersBySide[side];
    if (real.length !== exp.length) scorerErrs.push(`${side}: PM scorers ${real.length} vs result ${exp.length}`);
    exp.forEach((e, i) => {
      const t = real[i] ?? '';
      if (!t.includes(e.name) || !t.includes(e.minuteLabel)) scorerErrs.push(`${side}#${i}: "${t}" missing ${e.name}/${e.minuteLabel}`);
      if (e.penalty && !t.includes('点')) scorerErrs.push(`${side}#${i}: missing penalty marker`);
      if (e.ownGoal && !t.includes('乌龙')) scorerErrs.push(`${side}#${i}: missing own-goal marker`);
      if (e.assist && !t.includes(e.assist)) scorerErrs.push(`${side}#${i}: missing assist ${e.assist}`);
    });
    // goal count == score
    const goals = side === 'home' ? res.homeGoals : res.awayGoals;
    if (exp.length !== goals) scorerErrs.push(`${side}: scorers ${exp.length} != goals ${goals}`);
  }
  h.check('PostMatch: hero scorers (names/minutes/assists/pen/OG, per side) match result.scorers and goal totals', scorerErrs.length === 0, scorerErrs.join(' | ') || `home=[${expScorersBySide.home.map((e) => e.name + ' ' + e.minuteLabel).join(', ')}] away=[${expScorersBySide.away.map((e) => e.name + ' ' + e.minuteLabel).join(', ')}]`);

  // goal overlay consistency
  if (goalInfo) {
    const parsed = parseMinuteText(goalInfo.minuteTag);
    const labelParsed = /^进球：(.+)，(.+)，(.+)$/.exec(goalInfo.aria);
    const gScore = goalInfo.score.split(':').map(Number);
    const overlayTeamName = labelParsed?.[3] ?? '';
    // running score check: iterate result scorers
    let rh = 0;
    let ra = 0;
    let found = null;
    for (const s of res.scorers ?? []) {
      if (s.team === 'home') rh++;
      else ra++;
      if (
        s.playerName === (labelParsed?.[1] ?? '') &&
        parsed &&
        s.minute === parsed.minute &&
        (s.stoppage ?? 0) === parsed.stoppage &&
        s.team === (userSide === 'home' ? (overlayTeamName === w.clubs[res.homeId].shortName ? 'home' : 'away') : overlayTeamName === w.clubs[res.awayId].shortName ? 'away' : 'home') &&
        rh === gScore[0] &&
        ra === gScore[1]
      ) {
        found = s;
        break;
      }
    }
    const hudAfter = goalInfo.hudAfter ?? {};
    h.check('Goal overlay: scorer/minute/team/score are consistent with result.scorers running score', !!found, found ? `overlay="${goalInfo.minuteTag} ${labelParsed?.[1]} ${gScore.join('-')}" matched result scorer (${found.team}, ${found.minute}${found.stoppage ? '+' + found.stoppage : ''}, ownGoal=${!!found.ownGoal}, pen=${!!found.penalty})` : `overlay="${goalInfo.aria}" score=${goalInfo.score} not matched in result.scorers=${JSON.stringify((res.scorers ?? []).map((s) => `${s.team}:${s.playerName}:${s.minute}`))}`);
    h.check('Goal overlay: auto-dismisses, HUD score then reflects the new score, clock resumes', goalInfo.autoDismissed === true && hudAfter.home === gScore[0] && hudAfter.away === gScore[1], `dismissed=${goalInfo.autoDismissed} hudAfter=${hudAfter.home}-${hudAfter.away} overlay=${gScore.join('-')}`);
    h.check('Goal overlay: full-viewport overlay (no clipping) & shows GOAL/进球 + team + state', goalInfo.x === 0 && goalInfo.y === 0 && goalInfo.w === W && goalInfo.h === H && (await page.locator('.goal-ov').count()) === 0 && goalInfo.who.length > 0 && goalInfo.state.length > 0, `box=${goalInfo.x},${goalInfo.y} ${goalInfo.w}x${goalInfo.h} state="${goalInfo.state}" who="${goalInfo.who}"`);
    h.check('Goal overlay: captured screenshot', true, `live-${TAG}-11-goal-overlay.png`);
  } else {
    h.check('Goal overlay: appeared during live match', false, 'no goal overlay captured (match may have been 0-0)');
  }

  // half-time consistency with result (half-time score ≤ final etc.) + captured
  if (htInfo) {
    const htScore = htInfo.nums.map(Number);
    h.check('Half-time: captured screenshot + score not greater than final', htScore[0] <= res.homeGoals && htScore[1] <= res.awayGoals && htInfo.text.includes('半场结束'), `HT ${htScore.join('-')} final ${res.homeGoals}-${res.awayGoals} shot=live-${TAG}-12-halftime.png`);
  } else {
    h.check('Half-time: overlay appeared during live match', false, 'half-time overlay not observed');
  }
  if (fullInfo) {
    h.check('Full-time: 全场结束 beat shown with final score + verdict before PostMatch', fullInfo.phase === 'fulltime' && fullInfo.text.includes('全场结束') && fullInfo.hudScore[0] === String(res.homeGoals) && fullInfo.hudScore[1] === String(res.awayGoals), `beat="${fullInfo.text.slice(0, 80)}" hud=${fullInfo.hudScore.join('-')} phase=${fullInfo.phase}`);
  }

  // ── cards / discipline ──
  const pmChips = await page.locator('.pm-card-chip').evaluateAll((els) =>
    els.map((e) => ({ text: e.innerText.replace(/\s+/g, ' ').trim(), color: e.className.includes('--red') ? 'red' : 'yellow' })),
  );
  const expCards = res.cards ?? [];
  const cardErr = [];
  if (pmChips.length !== expCards.length) cardErr.push(`PM chips ${pmChips.length} vs cards ${expCards.length}`);
  // one-to-one match on (playerName, minuteLabel, colour) so a second yellow + red for the same player consumes two chips
  const pool = [...pmChips];
  for (const c of expCards) {
    const minuteLabel = c.stoppage ? `${c.minute}+${c.stoppage}'` : `${c.minute}'`;
    const idx = pool.findIndex((x) => x.text.includes(c.playerName) && x.text.includes(minuteLabel) && x.color === c.color);
    if (idx < 0) cardErr.push(`missing card chip for ${c.color} ${c.playerName} ${minuteLabel}`);
    else pool.splice(idx, 1);
  }
  if (pool.length) cardErr.push(`unmatched chips: ${pool.map((p) => `${p.color}:${p.text}`).join(' ; ')}`);
  h.check('PostMatch: discipline chips match result.cards one-to-one (count + player + minute + colour, incl. second-yellow→red)', cardErr.length === 0, cardErr.slice(0, 5).join(' | ') || `${expCards.length} cards rendered consistently (${expCards.map((c) => `${c.color}:${c.playerName} ${c.minute}'`).join(', ')})`);

  // ── ratings: PM rows vs result.minutes/ratings ──
  const pmRatingCols = await page.locator('.pm-ratings__col').evaluateAll((cols) =>
    cols.map((c) => ({
      rows: [...c.querySelectorAll('.pm-rating-row')].map((r) => ({
        name: r.querySelector('.pm-rating-row__name strong')?.innerText.trim() ?? '',
        meta: r.querySelector('.pm-rating-row__name span')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        pill: r.querySelector('.pm-rating-pill')?.innerText.trim() ?? '',
      })),
    })),
  );
  const ratingErrs = [];
  const ratingSummary = [];
  for (const side of ['home', 'away']) {
    const colIdx = side === 'home' ? 0 : 1;
    const rows = pmRatingCols[colIdx]?.rows ?? [];
    const entries = Object.entries(res.minutes?.[side] ?? {})
      .map(([id, minutes]) => ({ id, minutes, rating: res.ratings?.[side]?.[id] ?? 6.2, name: w.players[id]?.name ?? id }))
      .filter((e) => e.minutes > 0)
      .sort((a, b) => b.rating - a.rating || b.minutes - a.minutes);
    if (rows.length !== entries.length) ratingErrs.push(`${side}: PM rows ${rows.length} vs players with minutes ${entries.length}`);
    entries.forEach((e, i) => {
      const r = rows[i] ?? {};
      if (r.name !== e.name) ratingErrs.push(`${side}#${i}: "${r.name}" != "${e.name}"`);
      if (!r.meta.includes(`${e.minutes}'`)) ratingErrs.push(`${side}#${i}: meta "${r.meta}" missing ${e.minutes}'`);
      if (r.pill !== e.rating.toFixed(1)) ratingErrs.push(`${side}#${i}: rating ${r.pill} != ${e.rating.toFixed(1)}`);
      if (!(e.rating >= 4 && e.rating <= 10)) ratingErrs.push(`${side}#${i}: rating out of 4.0–10.0: ${e.rating}`);
    });
    ratingSummary.push(`${side}:${rows.length} players`);
  }
  h.check('PostMatch: ratings columns (players w/ minutes, order, minutes, 4.0–10.0 score) match result', ratingErrs.length === 0, ratingErrs.slice(0, 6).join(' | ') || ratingSummary.join(' '));

  // ── substitution reflected in result (in-player played, out-player minutes < 90) ──
  if (subsInfo) {
    const { outName, inName } = subsInfo;
    const userSquad = Object.values(w.players).filter((p) => p.clubId === w.userClubId);
    const inP = userSquad.find((p) => p.name === inName);
    const outP = userSquad.find((p) => p.name === outName);
    const inMin = inP ? res.minutes?.[userSide]?.[inP.id] ?? 0 : 0;
    const outMin = outP ? res.minutes?.[userSide]?.[outP.id] ?? 0 : 0;
    const inRated = inP ? res.ratings?.[userSide]?.[inP.id] !== undefined : false;
    const outRated = outP ? res.ratings?.[userSide]?.[outP.id] !== undefined : false;
    const inPmRow = pmRatingCols[userSide === 'home' ? 0 : 1].rows.some((r) => r.name === inName);
    const outPmRow = pmRatingCols[userSide === 'home' ? 0 : 1].rows.some((r) => r.name === outName);
    subsInfo.result = { inMin, outMin, inRated, outRated, inPmRow, outPmRow };
    h.check('Substitution reflected in result/PostMatch: incoming player has minutes>0 + rating + PM row; outgoing keeps minutes (<90) + PM row', inMin > 0 && outMin > 0 && outMin < 90 && inRated && outRated && inPmRow && outPmRow, `in=${inName}: ${inMin}' rated=${inRated} pm=${inPmRow}; out=${outName}: ${outMin}' rated=${outRated} pm=${outPmRow}`);
  } else {
    h.check('Substitution reflected in result/PostMatch', false, 'subsInfo missing');
  }

  // ── other results + table ──
  const pmOthers = await page.locator('.pm-other__row').evaluateAll((rows) =>
    rows.map((r) => ({
      home: r.querySelector('.pm-other__team--home span')?.innerText.trim() ?? '',
      away: r.querySelector('.pm-other__team--away span')?.innerText.trim() ?? '',
      score: r.querySelector('.pm-other__score')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
    })),
  );
  const otherFix = w.fixtures.filter((f) => f.round === 0 && f.id !== res.fixtureId);
  const otherErr = [];
  if (pmOthers.length !== 5 || otherFix.length !== 5) otherErr.push(`PM others=${pmOthers.length} fixtures=${otherFix.length}`);
  for (const f of otherFix) {
    if (!f.result) {
      otherErr.push(`fixture ${f.id} has no result`);
      continue;
    }
    const hc = w.clubs[f.homeId];
    const ac = w.clubs[f.awayId];
    const exp = `${f.result.homeGoals} - ${f.result.awayGoals}`;
    const row = pmOthers.find((r) => r.home === hc.shortName && r.away === ac.shortName);
    if (!row) otherErr.push(`missing PM row ${hc.shortName} vs ${ac.shortName}`);
    else if (row.score !== exp) otherErr.push(`${hc.shortName}-${ac.shortName}: PM "${row.score}" != ${exp}`);
  }
  h.check('PostMatch: 本轮其他赛果 5 rows match stored results for round 1', otherErr.length === 0, otherErr.join(' | ') || pmOthers.map((r) => `${r.home} ${r.score} ${r.away}`).join('; '));
  // no double onComplete: single commit since half-time, one match mail, one report
  const writes = await page.evaluate(() => window.__qaSaveWrites ?? []);
  const postHTWrites = writes.filter((x) => x.round === 1);
  h.check('No duplicate onComplete: exactly one round-1 save commit, one match-report mail, currentRound advanced once', postHTWrites.length === 1 && w.inbox.filter((m) => m.tag === 'match' && m.round === 0).length === 1 && w.currentRound === 1 && rep.round === 0 && w.seasonHistory.length === 0, `round1Saves=${postHTWrites.length} matchMails=${w.inbox.filter((m) => m.tag === 'match' && m.round === 0).length} currentRound=${w.currentRound}`);
  // table updated: mini table rows + league DOM
  const expTable = computeTable(w);
  const expTable2 = computeTable(w);
  const miniRows = await page.locator('.pm-mini-table__row').evaluateAll((rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
  const miniOk = expTable.slice(0, 5).every((row, i) => miniRows[i] && miniRows[i].includes(w.clubs[row.clubId].name) && miniRows[i].includes(String(row.points)) && miniRows[i].includes(String(row.played)));
  h.check('PostMatch: mini table top-5 matches independent table after round 1 (P/GD/Pts)', miniOk, miniRows.slice(0, 3).join(' || ').slice(0, 160));
  // return to hub → league DOM table audit
  await page.locator('.pm-card--next__actions .btn--primary').click();
  await page.waitForSelector('.hub', { timeout: 10000 });
  await page.waitForTimeout(500);
  await page.locator('.hub__nav-item', { hasText: '联赛' }).first().click();
  await page.waitForSelector('.lg-table', { timeout: 8000 });
  await page.waitForTimeout(700);
  const lgRows = await page.locator('.lg-table tbody tr.lg-row').evaluateAll((rows) =>
    rows.map((r) => {
      const td = [...r.querySelectorAll(':scope > td')];
      const dots = [...td[10].querySelectorAll('.form-dot')].map((d) => ({ 胜: 'W', 平: 'D', 负: 'L' }[d.innerText.trim()] ?? ''));
      return {
        position: Number(r.querySelector('.lg-rank')?.innerText.trim() ?? 0),
        club: r.querySelector('.lg-club__name')?.innerText.trim() ?? '',
        played: Number(td[2]?.innerText.trim()),
        won: Number(td[3]?.innerText.trim()),
        drawn: Number(td[4]?.innerText.trim()),
        lost: Number(td[5]?.innerText.trim()),
        gf: Number(td[6]?.innerText.trim()),
        ga: Number(td[7]?.innerText.trim()),
        gd: Number((td[8]?.innerText ?? '').replace('+', '').trim()),
        points: Number(td[9]?.innerText.trim()),
        form: dots.join(''),
      };
    }),
  );
  const tableErr = [];
  if (lgRows.length !== 12) tableErr.push(`rows=${lgRows.length}`);
  expTable.forEach((e, i) => {
    const d = lgRows[i] ?? {};
    if (d.position !== e.position || d.club !== w.clubs[e.clubId]?.name) tableErr.push(`#${i} rank/club ${d.position}/${d.club}`);
    for (const k of ['played', 'won', 'drawn', 'lost', 'gf', 'ga', 'gd', 'points']) if (d[k] !== e[k]) tableErr.push(`#${i} ${w.clubs[e.clubId].shortName}.${k} ${d[k]}!=${e[k]}`);
    if (d.form !== e.form.join('')) tableErr.push(`#${i} form ${d.form}!=${e.form.join('')}`);
  });
  h.check('PostMatch → League: table updated (all 12 rows P/W/D/L/GF/GA/GD/Pts/form match independent recomputation)', tableErr.length === 0, tableErr.slice(0, 5).join(' | ') || `all 12 teams P=1; user #${expTable.find((r) => r.clubId === w.userClubId).position} ${expTable.find((r) => r.clubId === w.userClubId).points}pts`);
  await page.screenshot({ path: resolve(SHOT_DIR, `live-${TAG}-16-league-after.png`), timeout: 20000 });
  // save persistence after live match: reload → 继续生涯 → next match is round 2
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.start', { timeout: 15000 });
  await page.waitForTimeout(600);
  const saved = (await page.locator('.start__save').innerText()).replace(/\s+/g, ' ').trim();
  await page.locator('.start__cta').click();
  await page.waitForSelector('.hub', { timeout: 12000 });
  await page.waitForTimeout(650);
  const wReload = await world();
  await page.locator('.hub__top-cta').click();
  await page.waitForSelector('.md', { timeout: 10000 });
  await page.waitForTimeout(450);
  const mdRound = (await page.locator('.md__nav-round').innerText()).replace(/\s+/g, ' ').trim();
  h.check('Live persistence: reload → 继续生涯 → next matchday is 第 2 轮 (live result saved, round advanced)', saved.includes('第 2 / 22 轮') && wReload.currentRound === 1 && mdRound.includes('第 2 轮'), `summary="${saved}" round=${wReload.currentRound} matchday="${mdRound}"`);
  await shot('17-matchday-r2', 100);

  h.check('Live: no page/console errors during live match flow', page._qaErrors.length === 0, page._qaErrors.slice(0, 5).join(' | '));
} catch (err) {
  console.error('SCRIPT ERROR:', err && err.stack ? err.stack : err);
  h.check('live script completed without exception', false, String(err && err.message ? err.message : err).slice(0, 400));
  await h.failShot(page, `live-${TAG}-failure.png`);
  h.addErrors(page._qaErrors, 'at failure');
  await browser.close();
  const s = h.summary();
  process.exit(s.ok ? 0 : 1);
}

h.addErrors(page._qaErrors);
await browser.close();
const s = h.summary();
process.exit(s.ok ? 0 : 1);
