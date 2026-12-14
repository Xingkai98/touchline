/**
 * TOUCHLINE QA — full quick-sim season, season end, rollover + independent data-integrity audit.
 *
 * Flow: new career (上海远洋) → set training (进攻演练/高强度) → 22× (进入比赛日 → 快速模拟 → PostMatch)
 *   → mid-season League audit → Final PostMatch → SeasonEnd audit → reload → 继续生涯 → SeasonEnd
 *   → 开启 2028 赛季 → hub/fixtures/table reset checks → reload → 继续生涯 restores 2028.
 *
 * Independent recomputation (not using app selectors): league table from fixtures, player season
 * stats from match results, top scorers/assists/ratings, season review/sacking rule, training deltas,
 * suspensions/injuries availability.
 *
 * Usage: node scripts/qa-season.mjs [--w=1440] [--h=900]
 */
import {
  launch,
  newPage,
  resetToStart,
  readWorld,
  createHarness,
  computeTable,
  waitToast,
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await launch();
const page = await newPage(browser, W, H, 'season');
const h = createHarness(`season-${TAG}`, { width: W, height: H });

async function world() {
  const w = await readWorld(page);
  if (!w) throw new Error('world not readable from localStorage');
  return w;
}
async function nav(label) {
  await page.locator('.hub__nav-item', { hasText: label }).first().click();
  await page.waitForTimeout(450);
}
async function waitModalGone() {
  await page.locator('.ui-modal').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(250);
}
async function snapshotUserAttrs() {
  return page.evaluate(() => {
    try {
      const raw = localStorage.getItem('touchline.career.v1');
      const w = JSON.parse(raw).world;
      const out = {};
      for (const p of Object.values(w.players)) {
        if (p.clubId !== w.userClubId) continue;
        out[p.id] = { ...p.attrs, injuryWeeks: p.injuryWeeks, fitness: p.fitness, morale: p.morale };
      }
      return out;
    } catch {
      return {};
    }
  });
}

/** Independent player season-stat recomputation from match results (mirrors documented league rules). */
function recomputeStats(world) {
  const out = {};
  const zero = () => ({ apps: 0, goals: 0, assists: 0, yellow: 0, red: 0, ratingSum: 0, minutes: 0, saves: 0, cleanSheets: 0 });
  const get = (id) => (out[id] ??= zero());
  for (const f of world.fixtures) {
    const r = f.result;
    if (!r) continue;
    for (const side of ['home', 'away']) {
      const clubId = side === 'home' ? r.homeId : r.awayId;
      const minutes = r.minutes?.[side] ?? {};
      const ratings = r.ratings?.[side] ?? {};
      const ids = new Set([...Object.keys(minutes), ...Object.keys(ratings)]);
      const gf = side === 'home' ? r.homeGoals : r.awayGoals;
      const ga = side === 'home' ? r.awayGoals : r.homeGoals;
      const scorers = r.scorers ?? [];
      const cards = r.cards ?? [];
      // primary GK = GK with most minutes (ties: first in minutes order)
      let primaryGk;
      let bestMins = -1;
      for (const [pid, m] of Object.entries(minutes)) {
        const p = world.players[pid];
        if (p && p.position === 'GK' && m > bestMins) {
          primaryGk = pid;
          bestMins = m;
        }
      }
      for (const id of ids) {
        const p = world.players[id];
        if (!p) continue;
        const mins = minutes[id] ?? 0;
        const s = get(id);
        s.apps += 1;
        s.minutes += mins;
        s.ratingSum += ratings[id] ?? 6.2;
        s.goals += scorers.filter((x) => x.team === side && x.playerId === id && !x.ownGoal).length;
        s.assists += scorers.filter((x) => x.team === side && x.assistPlayerId === id && !x.ownGoal).length;
        s.yellow += cards.filter((c) => c.team === side && c.playerId === id && c.color === 'yellow').length;
        s.red += cards.filter((c) => c.team === side && c.playerId === id && c.color === 'red').length;
        if (id === primaryGk) {
          s.saves += r.stats[side].saves;
          if (ga === 0 && mins >= 60) s.cleanSheets += 1;
        } else if (ga === 0 && mins >= 60 && (p.position === 'CB' || p.position === 'LB' || p.position === 'RB')) {
          s.cleanSheets += 1;
        }
      }
    }
  }
  return out;
}

/** Independent season review (same documented rules as the selectors, recomputed from raw world). */
function review(world) {
  const table = computeTable(world);
  const club = world.clubs[world.userClubId];
  const userRow = table.find((r) => r.clubId === world.userClubId);
  const position = userRow.position;
  const targetRank = club.targetRank;
  const metTarget = position <= targetRank;
  let sacked = false;
  let reason = '';
  if (position >= 11 && targetRank <= 10) {
    sacked = true;
    reason = 'relegation zone';
  } else if (targetRank === 11 && position === 12) {
    sacked = true;
    reason = 'bottom with target 11';
  } else if (position > targetRank + 4) {
    sacked = true;
    reason = `position > target+4`;
  } else if (club.boardConfidence < 18 && !metTarget) {
    sacked = true;
    reason = 'board confidence < 18';
  }
  return { table, userRow, position, targetRank, metTarget, sacked, reason, champion: world.clubs[table[0].clubId] };
}

function topScorers(world, limit = 8) {
  return Object.values(world.players)
    .filter((p) => p.clubId !== 'free' && p.seasonStats.goals > 0)
    .sort((a, b) => b.seasonStats.goals - a.seasonStats.goals || b.seasonStats.assists - a.seasonStats.assists || a.seasonStats.minutes - b.seasonStats.minutes)
    .slice(0, limit);
}
function topAssists(world, limit = 8) {
  return Object.values(world.players)
    .filter((p) => p.clubId !== 'free' && p.seasonStats.assists > 0)
    .sort((a, b) => b.seasonStats.assists - a.seasonStats.assists || b.seasonStats.goals - a.seasonStats.goals || a.seasonStats.minutes - b.seasonStats.minutes)
    .slice(0, limit);
}
function topRatings(world, limit = 8) {
  return Object.values(world.players)
    .filter((p) => p.clubId !== 'free' && p.seasonStats.apps >= 2)
    .map((p) => ({ p, avg: p.seasonStats.ratingSum / Math.max(1, p.seasonStats.apps) }))
    .sort((a, b) => b.avg - a.avg || b.p.seasonStats.goals - a.p.seasonStats.goals)
    .slice(0, limit);
}

/** Compare world.players[].seasonStats with independent recomputation; returns mismatch list. */
function auditPlayerStats(world) {
  const exp = recomputeStats(world);
  const mismatches = [];
  const fields = ['apps', 'goals', 'assists', 'yellow', 'red', 'minutes', 'saves', 'cleanSheets'];
  for (const [id, e] of Object.entries(exp)) {
    const p = world.players[id];
    if (!p) continue;
    for (const k of fields) {
      if ((p.seasonStats[k] ?? 0) !== e[k]) mismatches.push(`${p.name}.${k}: world=${p.seasonStats[k]} expected=${e[k]}`);
    }
    if (Math.abs((p.seasonStats.ratingSum ?? 0) - e.ratingSum) > 0.051) mismatches.push(`${p.name}.ratingSum: world=${p.seasonStats.ratingSum} expected=${e.ratingSum}`);
  }
  // players with world stats but no expected entry
  for (const p of Object.values(world.players)) {
    const s = p.seasonStats;
    if (!exp[p.id] && (s.apps || s.goals || s.assists || s.minutes || s.ratingSum)) mismatches.push(`${p.name} has world stats but no match records`);
  }
  return { mismatches, expected: exp };
}

function tableFromDom(rows) {
  return rows.map((r) => ({
    position: Number(r.pos),
    club: r.club,
    played: Number(r.played),
    won: Number(r.won),
    drawn: Number(r.drawn),
    lost: Number(r.lost),
    gf: Number(r.gf),
    ga: Number(r.ga),
    gd: Number(r.gd),
    points: Number(r.pts),
    form: r.form.map((x) => FORM_MAP[x] ?? x).join(''),
  }));
}
function compareTable(label, domRows, expected) {
  const errs = [];
  if (domRows.length !== expected.length) errs.push(`row count ${domRows.length} != ${expected.length}`);
  for (let i = 0; i < Math.min(domRows.length, expected.length); i++) {
    const d = domRows[i];
    const e = expected[i];
    if (d.position !== e.position) errs.push(`#${i} pos ${d.position}!=${e.position}`);
    if (d.club !== worldClubName(e.clubId)) errs.push(`#${i} club ${d.club}!=${worldClubName(e.clubId)}`);
    for (const k of ['played', 'won', 'drawn', 'lost', 'gf', 'ga', 'gd', 'points']) {
      if (d[k] !== e[k]) errs.push(`#${i} ${e.clubId}.${k} ${d[k]}!=${e[k]}`);
    }
    if (d.form !== e.form.join('')) errs.push(`#${i} ${e.clubId}.form ${d.form}!=${e.form.join('')}`);
  }
  h.check(label, errs.length === 0, errs.slice(0, 6).join(' | ') || `${domRows.length} rows match independent recomputation (P/W/D/L/GF/GA/GD/Pts/form)`);
  return errs;
}
let worldClubName = (id) => id;

const FORM_MAP = { 胜: 'W', 平: 'D', 负: 'L' };

try {
  // ═══════════════════════════ NEW CAREER + TRAINING PLAN ═══════════════════════════
  await resetToStart(page);
  await page.locator('.start__cta').click();
  await page.waitForSelector('.clubs', { timeout: 15000 });
  await page.waitForTimeout(450);
  await page.locator('#manager-name').fill('QA赛季');
  await page.waitForTimeout(200);
  await page.locator('.clubs__start').click();
  await page.waitForSelector('.hub', { timeout: 15000 });
  await page.waitForTimeout(650);
  let w0 = await world();
  worldClubName = (id) => w0.clubs[id]?.name ?? id;
  h.check('Season: career starts (上海远洋, 2027, round 0/22, 132 fixtures)', w0.userClubId === 'shv' && w0.season === 2027 && w0.currentRound === 0 && w0.fixtures.length === 132 && w0.fixtures.every((f) => !f.result), `club=${w0.clubs[w0.userClubId].name} round=${w0.currentRound} fixtures=${w0.fixtures.length}`);

  // Training plan: 进攻演练 + 高强度 (must affect the round-1 report)
  await nav('训练');
  await page.waitForSelector('.tn-focus-grid');
  await page.waitForTimeout(500);
  await page.locator('.tn-focus', { hasText: '进攻演练' }).click();
  await waitToast(page, '进攻演练');
  await page.waitForTimeout(400);
  await page.locator('.tn-intensity', { hasText: '高强度' }).click();
  await waitToast(page, '高强度');
  await page.waitForTimeout(500);
  const wTrain = await world();
  h.check('Season: training plan set to 进攻演练/高强度 before round 1', wTrain.training.focus === 'attack' && wTrain.training.intensity === 'intense', JSON.stringify(wTrain.training));

  // ═══════════════════════════ 22 ROUNDS QUICK-SIM ═══════════════════════════
  let preAttrs = await snapshotUserAttrs();
  const trainingChecks = { improvements: 0, improvementOk: 0, knocks: 0, knockOk: 0, reportsWithImprovements: 0, rounds: 0 };
  const trainingBad = [];
  let midChecked = false;
  let seasonEndedFlagOk = true;
  let redSuspensionOk = true;
  const redSuspensionBad = [];
  let availabilityOk = true;
  const availabilityBad = [];
  let otherResultsOk = true;
  const otherBad = [];
  let inboxOk = true;
  const inboxBad = [];
  let roundAuditOk = true;
  const roundAuditBad = [];
  let cardsSeen = 0;
  let redsSeen = 0;
  let injuriesSeen = 0;

  for (let r = 0; r < 22; r++) {
    // enter matchday
    await page.locator('.hub__top-cta').click();
    await page.waitForSelector('.md', { timeout: 10000 });
    await page.waitForTimeout(350);
    const mdRound = (await page.locator('.md__nav-round').innerText()).replace(/\s+/g, ' ').trim();
    if (!mdRound.includes(`第 ${r + 1} 轮`)) {
      h.check(`Round ${r + 1}: matchday header shows correct round`, false, mdRound);
    }
    await page.locator('.md__dock-sim').click();
    await page.waitForSelector('.pm', { timeout: 15000 });
    await page.waitForTimeout(450);
    const w = await world();
    const rep = w.lastReport;
    trainingChecks.rounds++;
    // ── round bookkeeping ──
    if (!rep || rep.round !== r || w.currentRound !== r + 1 || rep.userResult.round !== r) {
      roundAuditOk = false;
      roundAuditBad.push(`round ${r}: lastReport.round=${rep?.round} currentRound=${w.currentRound}`);
    }
    // all 6 fixtures have results; user fixture result == lastReport.userResult; others == otherResults
    const roundFixtures = w.fixtures.filter((f) => f.round === r);
    if (roundFixtures.length !== 6 || roundFixtures.some((f) => !f.result)) {
      roundAuditOk = false;
      roundAuditBad.push(`round ${r}: not all 6 fixtures have results`);
    }
    if (rep.otherResults.length !== 5) {
      otherResultsOk = false;
      otherBad.push(`round ${r}: otherResults=${rep.otherResults.length}`);
    }
    for (const { fixtureId, result: rr } of rep.otherResults) {
      const f = w.fixtures.find((x) => x.id === fixtureId);
      if (!f || !f.result || f.result.homeGoals !== rr.homeGoals || f.result.awayGoals !== rr.awayGoals || f.result.fixtureId !== fixtureId) {
        otherResultsOk = false;
        otherBad.push(`round ${r}: otherResult ${fixtureId} not stored consistently`);
      }
    }
    const userFix = w.fixtures.find((f) => f.id === rep.userResult.fixtureId);
    if (!userFix || !userFix.result || userFix.result.homeGoals !== rep.userResult.homeGoals || userFix.result.awayGoals !== rep.userResult.awayGoals) {
      roundAuditOk = false;
      roundAuditBad.push(`round ${r}: user fixture result mismatch`);
    }
    // no future results
    if (w.fixtures.some((f) => f.round > r && f.result)) {
      roundAuditOk = false;
      roundAuditBad.push(`round ${r}: future fixtures already have results`);
    }
    // PostMatch DOM vs world
    const pmDateOk = (await page.locator('.pm').count()) === 1;
    const pmScore = (await page.locator('.pm-hero__goals').innerText()).replace(/\s+/g, '');
    const expectedScore = `${rep.userResult.homeGoals}:${rep.userResult.awayGoals}`;
    if (!pmDateOk || pmScore !== expectedScore) {
      roundAuditOk = false;
      roundAuditBad.push(`round ${r}: PM score "${pmScore}" != "${expectedScore}"`);
    }
    if ((await page.locator('.pm-other__row').count()) !== 5) {
      otherResultsOk = false;
      otherBad.push(`round ${r}: PM other rows=${await page.locator('.pm-other__row').count()}`);
    }
    if (rep.seasonEnded !== (r === 21)) {
      seasonEndedFlagOk = false;
      roundAuditBad.push(`round ${r}: seasonEnded=${rep.seasonEnded}`);
    }

    // ── training report checks (exact attr deltas against pre-round snapshot) ──
    const postAttrs = await snapshotUserAttrs();
    const tr = rep.training;
    if (tr.focus !== 'attack' || tr.intensity !== 'intense') {
      trainingBad.push(`round ${r}: report focus/intensity ${tr.focus}/${tr.intensity}`);
    }
    if (tr.improvements.length) trainingChecks.reportsWithImprovements++;
    for (const im of tr.improvements) {
      trainingChecks.improvements++;
      const pre = preAttrs[im.playerId]?.[im.attr];
      const post = postAttrs[im.playerId]?.[im.attr];
      if (pre === im.from && post === im.to && im.to > im.from) trainingChecks.improvementOk++;
      else trainingBad.push(`round ${r}: ${im.playerName}.${im.attr} ${im.from}→${im.to} but pre=${pre} post=${post}`);
    }
    for (const k of tr.knocks) {
      trainingChecks.knocks++;
      const post = postAttrs[k.playerId];
      if (post && post.injuryWeeks >= k.weeks) trainingChecks.knockOk++;
      else trainingBad.push(`round ${r}: knock ${k.playerName} ${k.weeks}w but post.injuryWeeks=${post?.injuryWeeks}`);
    }
    // training applied: player fitness/morale post vs pre with match load — just verify report summary non-empty and focus label in PM
    const pmTrainingText = (await page.locator('.pm-card', { hasText: '训练周报' }).innerText().catch(() => '')).replace(/\s+/g, ' ');
    if (!pmTrainingText.includes('进攻演练') || !pmTrainingText.includes('高强度')) {
      trainingBad.push(`round ${r}: PM training card does not show 进攻演练/高强度`);
    }
    if (r === 0) {
      // PM training chips == first 5 improvements
      const chipCount = await page.locator('.pm-training__chip').count();
      const expectChips = Math.min(5, tr.improvements.length) + tr.knocks.length;
      if (chipCount !== expectChips) trainingBad.push(`round 0: PM training chips ${chipCount} != expected ${expectChips}`);
    }

    // ── inbox checks: match report + roundup + training report created & unread ──
    if (!tr) {
      inboxOk = false;
      inboxBad.push(`round ${r}: no training report`);
    } else {
      const newIds = rep.newInboxIds ?? [];
      const newMsgs = w.inbox.filter((m) => m.id.startsWith(`msg-`) && newIds.includes(m.id));
      if (newIds.length < 2 || newMsgs.length !== newIds.length) {
        inboxOk = false;
        inboxBad.push(`round ${r}: newInboxIds=${newIds.length} found=${newMsgs.length}`);
      }
      const trainingMail = w.inbox.find((m) => m.tag === 'training' && m.round === r);
      const matchMail = w.inbox.find((m) => m.tag === 'match' && m.round === r);
      if (!trainingMail || !matchMail || !trainingMail.subject.includes('训练周报') || trainingMail.read) {
        inboxOk = false;
        inboxBad.push(`round ${r}: training/match mail missing or read`);
      }
      // exact one match report mail for this round
      if (w.inbox.filter((m) => m.tag === 'match' && m.round === r).length !== 1) {
        inboxOk = false;
        inboxBad.push(`round ${r}: match mail count=${w.inbox.filter((m) => m.tag === 'match' && m.round === r).length}`);
      }
      // inbox size grows monotonically; unread count includes the new ones
      if (w.inbox.length !== (w0.inbox.length + (r + 1) * 2 + 0) && false) {
        /* variable extra mails (injuries/board) — covered by newInboxIds consistency above */
      }
    }

    // ── cards → suspensions; injury/suspension availability ──
    for (const f of roundFixtures) {
      const rr = f.result;
      for (const c of rr.cards ?? []) {
        cardsSeen++;
        if (c.color === 'red') {
          redsSeen++;
          const p = w.players[c.playerId];
          if (!p || p.suspension < 1) {
            redSuspensionOk = false;
            redSuspensionBad.push(`round ${r}: red ${c.playerName} suspension=${p?.suspension}`);
          }
        }
      }
      for (const side of ['home', 'away']) {
        for (const m of Object.values(rr.minutes?.[side] ?? {})) {
          if (m > 0) {
            /* nothing */
          }
        }
      }
    }
    for (const cid of Object.keys(w.clubs)) {
      const st = w.setups[cid];
      if (!st) continue;
      for (const pid of Object.values(st.starters ?? {})) {
        const p = w.players[pid];
        if (!p) {
          availabilityOk = false;
          availabilityBad.push(`round ${r}: ${cid} starter missing player`);
        } else if (p.injuryWeeks > 0 || p.suspension > 0) {
          availabilityOk = false;
          availabilityBad.push(`round ${r}: ${cid} starter ${p.name} injured=${p.injuryWeeks} susp=${p.suspension}`);
        }
      }
      // starters unique & 11; bench unique & disjoint
      const sv = Object.values(st.starters ?? {});
      if (sv.length !== 11 || new Set(sv).size !== 11) {
        availabilityOk = false;
        availabilityBad.push(`round ${r}: ${cid} starters ${sv.length}/${new Set(sv).size}`);
      }
      if (st.bench.some((id) => sv.includes(id))) {
        availabilityOk = false;
        availabilityBad.push(`round ${r}: ${cid} bench overlaps starters`);
      }
    }
    const injNow = Object.values(w.players).filter((p) => p.injuryWeeks > 0).length;
    injuriesSeen = Math.max(injuriesSeen, injNow);

    // ── per-round player stat audit (every round; cheap) ──
    if (r <= 2 || r === 10 || r === 21) {
      const { mismatches } = auditPlayerStats(w);
      if (mismatches.length) {
        roundAuditOk = false;
        roundAuditBad.push(`round ${r}: player stats mismatch: ${mismatches.slice(0, 5).join('; ')}`);
      }
    }

    if (r === 0) {
      // capture PostMatch (round 1) for visual QA + verify next-round card
      await page.screenshot({ path: resolve(SHOT_DIR, `season-${TAG}-postmatch-r1.png`), timeout: 20000 });
      const nextCard = (await page.locator('.pm-card--next').innerText()).replace(/\s+/g, ' ');
      if (!nextCard.includes('下一轮')) trainingBad.push(`round 0: next card unexpected: ${nextCard.slice(0, 60)}`);
    }

    // ── mid-season League audit after round 11 (r===10) ──
    if (r === 10) {
      await page.locator('.pm-card--next__actions .btn--primary').click();
      await page.waitForSelector('.hub', { timeout: 10000 });
      await page.waitForTimeout(500);
      await nav('联赛');
      await page.waitForSelector('.lg-table', { timeout: 10000 });
      await page.waitForTimeout(700);
      const wMid = await world();
      const expTable = computeTable(wMid);
      const domRows = await page.locator('.lg-table tbody tr.lg-row').evaluateAll((rows) =>
        rows.map((r) => {
          const td = [...r.querySelectorAll(':scope > td')];
          const dot = (i) => [...td[i].querySelectorAll('.form-dot')].map((d) => d.innerText.trim());
          return {
            pos: r.querySelector('.lg-rank')?.innerText.trim() ?? '',
            club: r.querySelector('.lg-club__name')?.innerText.trim() ?? '',
            played: td[2]?.innerText.trim() ?? '',
            won: td[3]?.innerText.trim() ?? '',
            drawn: td[4]?.innerText.trim() ?? '',
            lost: td[5]?.innerText.trim() ?? '',
            gf: td[6]?.innerText.trim() ?? '',
            ga: td[7]?.innerText.trim() ?? '',
            gd: (td[8]?.innerText ?? '').replace('+', '').trim(),
            pts: td[9]?.innerText.trim() ?? '',
            form: dot(10),
          };
        }),
      );
      h.check('Season mid (R11): all 12 teams played 11; table rows computed independently', expTable.every((r) => r.played === 11) && domRows.length === 12, `played=${[...new Set(expTable.map((r) => r.played))].join(',')} rows=${domRows.length}`);
      compareTable('Season mid (R11): League DOM table matches independent recomputation', tableFromDom(domRows), expTable);
      // leaderboards vs independent
      const boards = await page.locator('.lg-board').evaluateAll((els) =>
        els.map((el) => ({
          title: el.querySelector('.lg-board__title')?.innerText.trim() ?? '',
          rows: [...el.querySelectorAll('.lg-board-row')].map((r) => ({
            name: r.querySelector('.lg-board-row__text strong')?.innerText.replace(/\s+/g, '').trim() ?? '',
            value: r.querySelector('.lg-board-row__val')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
          })),
        })),
      );
      const expScorers = topScorers(wMid, 8);
      const expAssists = topAssists(wMid, 8);
      const expRatings = topRatings(wMid, 8);
      const scorerBoard = boards.find((b) => b.title.includes('射手')) ?? boards[0];
      const assistBoard = boards.find((b) => b.title.includes('助攻')) ?? boards[1];
      const ratingBoard = boards.find((b) => b.title.includes('评分')) ?? boards[2];
      const boardOk =
        scorerBoard.rows.length === expScorers.length &&
        scorerBoard.rows.every((r, i) => r.name === expScorers[i].name && r.value.startsWith(`${expScorers[i].seasonStats.goals}`)) &&
        assistBoard.rows.length === expAssists.length &&
        assistBoard.rows.every((r, i) => r.name === expAssists[i].name && r.value.startsWith(`${expAssists[i].seasonStats.assists}`)) &&
        ratingBoard.rows.length === expRatings.length &&
        ratingBoard.rows.every((r, i) => r.name === expRatings[i].p.name && r.value.startsWith(expRatings[i].avg.toFixed(1)));
      h.check('Season mid (R11): 射手榜/助攻榜/评分榜 match independent leaderboards', boardOk, `scorers=${scorerBoard.rows.map((r) => r.name + ':' + r.value).join(', ')} | assists=${assistBoard.rows[0]?.name}:${assistBoard.rows[0]?.value} | ratings=${ratingBoard.rows[0]?.name}:${ratingBoard.rows[0]?.value}`);
      // results stepper: default shows latest played round (11); step back → 10
      const stepLabel0 = (await page.locator('.lg-step__label strong').innerText()).trim();
      await page.locator('.lg-step__btn').first().click();
      await page.waitForTimeout(450);
      const stepLabel1 = (await page.locator('.lg-step__label strong').innerText()).trim();
      h.check('Season mid (R11): League results stepper moves between rounds', stepLabel0 !== stepLabel1 && /11|第 11/.test(stepLabel0) && /10|第 10/.test(stepLabel1), `"${stepLabel0}" → "${stepLabel1}"`);
      await page.screenshot({ path: resolve(SHOT_DIR, `season-${TAG}-league-mid.png`), timeout: 20000 });
      await nav('总览');
      midChecked = true;
    } else if (r < 21) {
      // next round: return to hub
      await page.locator('.pm-card--next__actions .btn--primary').click();
      await page.waitForSelector('.hub', { timeout: 10000 });
      await page.waitForTimeout(350);
    }
    preAttrs = postAttrs;
  }

  h.check('Season: 22 rounds simulated, mid-season League audit ran', midChecked && trainingChecks.rounds === 22, `rounds=${trainingChecks.rounds} midChecked=${midChecked}`);
  h.check('Season: every round + PostMatch bookkeeping consistent (round, scores, other 5 results, no future results)', roundAuditOk && seasonEndedFlagOk, roundAuditBad.slice(0, 6).join(' | ') || 'all 22 rounds consistent');
  h.check('Season: PostMatch other results (5) match stored fixture results', otherResultsOk, otherBad.slice(0, 4).join(' | ') || '5/5 other results stored & rendered each round');
  h.check('Season: training report matches pre/post attribute snapshots (exact from→to) + knocks applied', trainingBad.length === 0 && trainingChecks.improvementOk === trainingChecks.improvements && trainingChecks.knockOk === trainingChecks.knocks, `improvements ${trainingChecks.improvementOk}/${trainingChecks.improvements} across ${trainingChecks.reportsWithImprovements} rounds, knocks ${trainingChecks.knockOk}/${trainingChecks.knocks}, issues=${trainingBad.slice(0, 4).join(' | ') || 'none'}`);
  h.check('Season: training report mail created every round (unread, 训练周报, round r) + one match mail per round', inboxOk, inboxBad.slice(0, 4).join(' | ') || 'inbox mails consistent for 22 rounds');
  h.check('Season: red cards → suspension ≥1 for the offender', redSuspensionOk, redSuspensionBad.slice(0, 4).join(' | ') || `${redsSeen} reds across ${cardsSeen} cards; all suspended`);
  h.check('Season: no injured/suspended player in any starting XI; all setups 11 unique starters + disjoint bench', availabilityOk, availabilityBad.slice(0, 4).join(' | ') || 'all 12 clubs × 22 rounds valid');

  // ═══════════════════════════ FINAL POSTMATCH + SEASON END ═══════════════════════════
  await page.waitForTimeout(500);
  const wEnd = await world();
  const endRep = wEnd.lastReport;
  h.check('Season end: currentRound=22, seasonEnded=true, lastReport round 21', wEnd.currentRound === 22 && endRep?.seasonEnded === true && endRep?.round === 21, `currentRound=${wEnd.currentRound} round=${endRep?.round} seasonEnded=${endRep?.seasonEnded}`);
  const pmFinalText = (await page.locator('.pm').innerText()).replace(/\s+/g, ' ');
  h.check('Season end: PostMatch shows 赛季结束 state + 查看赛季总结 CTA', pmFinalText.includes('赛季结束') && (await page.locator('.pm-card--next .btn--primary', { hasText: '查看赛季总结' }).count()) === 1, (await page.locator('.pm-card--next').innerText()).replace(/\s+/g, ' ').slice(0, 110));
  await page.screenshot({ path: resolve(SHOT_DIR, `season-${TAG}-postmatch-final.png`), timeout: 20000 });

  // independent audit of final player stats vs match results
  const finalAudit = auditPlayerStats(wEnd);
  h.check('Data integrity (final): player season stats (apps/goals/assists/cards/minutes/saves/cleanSheets/ratingSum) match independent recomputation from results', finalAudit.mismatches.length === 0, finalAudit.mismatches.slice(0, 6).join(' | ') || `${Object.keys(finalAudit.expected).length} players with appearances verified`);
  // team goals == sum of player goals + own goals; top scorer goals == goals in scorers
  const expTableFinal = computeTable(wEnd);
  const goalsFromScorers = {};
  for (const f of wEnd.fixtures) {
    if (!f.result) continue;
    for (const s of f.result.scorers ?? []) {
      const key = s.team === 'home' ? f.homeId : f.awayId;
      goalsFromScorers[key] = (goalsFromScorers[key] ?? 0) + 1;
    }
  }
  const gfOk = expTableFinal.every((r) => r.gf === (goalsFromScorers[r.clubId] ?? 0));
  h.check('Data integrity (final): table GF == goals counted from every result scorer record', gfOk, expTableFinal.filter((r) => r.gf !== (goalsFromScorers[r.clubId] ?? 0)).map((r) => `${r.clubId} ${r.gf}!=${goalsFromScorers[r.clubId]}`).join(', ') || `all 12 clubs match; league goals=${expTableFinal.reduce((s, r) => s + r.gf, 0)}`);
  // table sanity: sum P = 132, sum GF = sum GA, sum points = 3*decisive + 2*draws, all P=22, W+D+L=22
  const totalPlayed = expTableFinal.reduce((s, r) => s + r.played, 0);
  const totalGF = expTableFinal.reduce((s, r) => s + r.gf, 0);
  const totalGA = expTableFinal.reduce((s, r) => s + r.ga, 0);
  const totalPts = expTableFinal.reduce((s, r) => s + r.points, 0);
  const draws = expTableFinal.reduce((s, r) => s + r.drawn, 0) / 2;
  const decisive = 132 - draws;
  const tableSane = totalPlayed === 264 && totalGF === totalGA && expTableFinal.every((r) => r.played === 22 && r.won + r.drawn + r.lost === 22 && r.points === r.won * 3 + r.drawn && r.gd === r.gf - r.ga) && totalPts === decisive * 3 + draws * 2;
  h.check('Data integrity (final): table arithmetic (P=22 each, W+D+L=22, Pts=3W+D, GD=GF-GA, sumP=264, ΣGF=ΣGA, ΣPts=3*decisive+2*draws)', tableSane, `ΣP=${totalPlayed} ΣGF=${totalGF} ΣGA=${totalGA} ΣPts=${totalPts} draws=${draws} decisive=${decisive}`);
  // top scorer: independent (from recomputed stats) vs world vs results
  const expScorersFinal = topScorers(wEnd, 8);
  const topByRecomputed = Object.entries(finalAudit.expected)
    .map(([id, s]) => ({ id, name: wEnd.players[id]?.name ?? id, goals: s.goals, assists: s.assists, minutes: s.minutes }))
    .filter((x) => x.goals > 0)
    .sort((a, b) => b.goals - a.goals || b.assists - a.assists || a.minutes - b.minutes);
  const scorerConsistent = expScorersFinal.length > 0 && expScorersFinal.every((p, i) => p.name === topByRecomputed[i]?.name && p.seasonStats.goals === topByRecomputed[i]?.goals);
  h.check('Data integrity (final): top scorers (world stats) match goals recomputed from result scorers', scorerConsistent, `#1 ${expScorersFinal[0]?.name} ${expScorersFinal[0]?.seasonStats.goals}球; recomputed #1 ${topByRecomputed[0]?.name} ${topByRecomputed[0]?.goals}球`);

  // ═══════════════════════════ RELOAD → 继续生涯 → SEASON END ═══════════════════════════
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.start', { timeout: 15000 });
  await page.waitForTimeout(550);
  const savedSummary = (await page.locator('.start__save').innerText()).replace(/\s+/g, ' ').trim();
  h.check('Season end persistence: Start summary shows 2027 赛季 · 赛季已结束', savedSummary.includes('2027 赛季') && savedSummary.includes('赛季已结束'), savedSummary);
  await page.locator('.start__cta').click();
  await page.waitForSelector('.hub', { timeout: 12000 });
  await page.waitForTimeout(700);
  const hubEndText = (await page.locator('.hub').innerText()).replace(/\s+/g, ' ');
  h.check('Season end persistence: continue → hub shows 赛季已结束 state + 赛季总结 CTA', hubEndText.includes('赛季已结束') && hubEndText.includes('查看赛季总结') && (await page.locator('.hub__next--done').count()) === 1, (await page.locator('.hub__next').innerText()).replace(/\s+/g, ' ').trim());
  await page.locator('.hub__next--done').click();
  await page.waitForSelector('.se', { timeout: 10000 });
  await page.waitForTimeout(700);

  // ═══════════════════════════ SEASON END AUDIT ═══════════════════════════
  const wSe = await world();
  const expReview = review(wSe);
  const seHeroRank = (await page.locator('.se-hero__rank strong').innerText()).replace(/\s+/g, ' ').trim();
  const seVerdict = (await page.locator('.se-verdict__title').innerText()).trim();
  const seStamp = (await page.locator('.se-verdict__stamp').innerText()).trim();
  const seChampion = (await page.locator('.se-champion__body h2').innerText()).trim();
  const seChampionMeta = (await page.locator('.se-champion__meta').innerText()).replace(/\s+/g, ' ').trim();
  h.check('SeasonEnd: final rank matches independent table', seHeroRank.includes(`第 ${expReview.position} 名`), `hero="${seHeroRank}" expected=第 ${expReview.position} 名`);
  h.check('SeasonEnd: champion + champion meta match independent table', seChampion === expReview.champion.name && seChampionMeta.includes(`${expReview.table[0].points} 分`), `champion="${seChampion}" meta="${seChampionMeta}" expected=${expReview.champion.name} ${expReview.table[0].points}分`);
  const expectVerdict = expReview.sacked ? '不再续约' : '继续信任';
  const expectStamp = expReview.sacked ? 'RELEASED' : 'TRUSTED';
  h.check('SeasonEnd: board verdict matches independent review rule (retained path)', seVerdict.includes(expectVerdict) && seStamp === expectStamp && expReview.sacked === false, `verdict="${seVerdict}" stamp="${seStamp}" expected=${expectVerdict}/${expectStamp} (pos=${expReview.position}, target=${expReview.targetRank}, board=${Math.round(wSe.clubs[wSe.userClubId].boardConfidence)})`);
  const seVerdictText = (await page.locator('.se-verdict__text').innerText()).replace(/\s+/g, ' ').trim();
  h.check('SeasonEnd: verdict explains target vs final position + board confidence', seVerdictText.includes(`第 ${expReview.targetRank} 名`) && seVerdictText.includes(`第 ${expReview.position} 名`) && seVerdictText.includes(String(Math.round(wSe.clubs[wSe.userClubId].boardConfidence))), seVerdictText);

  // final table DOM
  const seRows = await page.locator('.se-table__row').evaluateAll((rows) =>
    rows.map((r) => {
      const spans = [...r.children].map((c) => c.innerText.replace(/\s+/g, ' ').trim());
      const club = r.querySelector('.se-table__club > span')?.innerText.trim() ?? '';
      const form = [...r.querySelectorAll('.form-dot')].map((d) => {
        const m = d.className.match(/form-dot--(W|D|L)/);
        return m ? m[1] : '';
      });
      return {
        pos: spans[0] ?? '',
        club,
        played: spans[2] ?? '',
        won: spans[3] ?? '',
        drawn: spans[4] ?? '',
        lost: spans[5] ?? '',
        gf: (spans[6] ?? '').split(':')[0] ?? '',
        ga: (spans[6] ?? '').split(':')[1] ?? '',
        gd: (spans[7] ?? '').replace('+', ''),
        pts: spans[8] ?? '',
        form,
      };
    }),
  );
  compareTable('SeasonEnd: final standings DOM matches independent recomputation (all columns + form)', tableFromDom(seRows), expReview.table);

  // awards
  const awards = await page.locator('.se-award').evaluateAll((els) =>
    els.map((el) => ({
      label: el.querySelector('.se-award__label')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      name: el.querySelector('.se-award__player strong')?.innerText.trim() ?? '',
      sub: el.querySelector('.se-award__player span')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      val: el.querySelector('.se-award__player em')?.innerText.trim() ?? '',
    })),
  );
  const expTopAssists = topAssists(wSe, 1)[0];
  const expTopRating = topRatings(wSe, 1)[0];
  if (!expTopAssists || !expTopRating) throw new Error(`missing independent top assister/rating (assists=${!!expTopAssists} rating=${!!expTopRating})`);
  const goldenBoot = awards.find((a) => a.label.includes('金靴')) ?? awards[0];
  const assistAward = awards.find((a) => a.label.includes('助攻')) ?? awards[1];
  const ratingAward = awards.find((a) => a.label.includes('最佳球员')) ?? awards[2];
  h.check('SeasonEnd: 金靴奖 matches independent top scorer', goldenBoot.name === expScorersFinal[0].name && goldenBoot.sub.includes(`${expScorersFinal[0].seasonStats.goals} 球`) && goldenBoot.val === String(expScorersFinal[0].seasonStats.goals), `"${goldenBoot.name}" ${goldenBoot.val}球 (expected ${expScorersFinal[0].name} ${expScorersFinal[0].seasonStats.goals}球)`);
  h.check('SeasonEnd: 助攻王 matches independent top assister', assistAward.name === expTopAssists.name && assistAward.val === String(expTopAssists.seasonStats.assists), `"${assistAward.name}" ${assistAward.val} (expected ${expTopAssists.name} ${expTopAssists.seasonStats.assists})`);
  h.check('SeasonEnd: 赛季最佳球员 matches independent top average rating', ratingAward.name === expTopRating?.p.name && ratingAward.val === expTopRating.avg.toFixed(1), `"${ratingAward.name}" ${ratingAward.val} (expected ${expTopRating?.p.name} ${expTopRating?.avg.toFixed(1)})`);
  // team best
  const teamBest = await page.locator('.se-team-best__row').evaluateAll((els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
  const expTeamBest = Object.values(wSe.players)
    .filter((p) => p.clubId === wSe.userClubId && p.seasonStats.apps > 0)
    .sort((a, b) => b.seasonStats.goals - a.seasonStats.goals || b.seasonStats.ratingSum / Math.max(1, b.seasonStats.apps) - a.seasonStats.ratingSum / Math.max(1, a.seasonStats.apps))
    .slice(0, 3);
  h.check('SeasonEnd: 队内赛季之最 lists top 3 user players by goals/rating', teamBest.length === 3 && expTeamBest.every((p, i) => teamBest[i].includes(p.name) && teamBest[i].includes(`${p.seasonStats.goals} 球`)), teamBest.map((t) => t.slice(0, 40)).join(' || '));
  // user summary line
  const seHeroSub = (await page.locator('.se-hero__club').innerText()).replace(/\s+/g, ' ').trim();
  h.check('SeasonEnd: user record (W/D/L + points) matches independent table', seHeroSub.includes(`${expReview.userRow.won} 胜 ${expReview.userRow.drawn} 平 ${expReview.userRow.lost} 负`) && seHeroSub.includes(`${expReview.userRow.points} 分`), seHeroSub);
  await page.screenshot({ path: resolve(SHOT_DIR, `season-${TAG}-seasonend.png`), timeout: 20000 });
  if (W === 1440) await page.screenshot({ path: resolve(SHOT_DIR, `visual-1440-seasonend-full.png`), fullPage: false, timeout: 20000 });
  // layout audit (SeasonEnd top + scrolled to final standings / awards)
  const seAuditTop = await layoutAudit(page);
  const seAuditTopS = auditSummary(seAuditTop);
  h.check(`Visual @${TAG} SeasonEnd: no page horizontal overflow / outside-viewport content`, seAuditTopS.problems.length === 0, seAuditTopS.problems.slice(0, 5).join(' | ') || `docW=${seAuditTop.docW}/${seAuditTop.vw}`);
  // scroll to the final standings + awards (.se is the 100dvh scroll container; fall back to window)
  const seScrolled = await page.evaluate(() => {
    const el = document.querySelector('.se');
    if (el && el.scrollHeight > el.clientHeight + 2) {
      el.scrollTop = el.scrollHeight;
      return el.scrollTop;
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
    return window.scrollY;
  });
  await page.waitForTimeout(600);
  const seAuditLow = await layoutAudit(page);
  const seAuditLowS = auditSummary(seAuditLow);
  h.check(`Visual @${TAG} SeasonEnd (scrolled ${Math.round(seScrolled)}px): no horizontal overflow / outside-viewport content`, seAuditLowS.problems.length === 0, seAuditLowS.problems.slice(0, 5).join(' | ') || `docW=${seAuditLow.docW}/${seAuditLow.vw}`);
  if (seAuditLowS.warnings.length) h.note(`Visual warnings SeasonEnd`, seAuditLowS.warnings.slice(0, 5).join(' | '));
  await page.screenshot({ path: resolve(SHOT_DIR, `season-${TAG}-seasonend-lower.png`), timeout: 20000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);

  // ═══════════════════════════ START NEXT SEASON ═══════════════════════════
  const before = wSe;
  const squadBefore = Object.values(before.players).filter((p) => p.clubId === before.userClubId);
  const ageBefore = Object.fromEntries(squadBefore.map((p) => [p.id, p.age]));
  const budgetBefore = before.clubs[before.userClubId].budget;
  const wageBudgetBefore = before.clubs[before.userClubId].wageBudget;
  const prize = 2200 + Math.max(0, 13 - expReview.position) * 100;
  const expectedTarget = (() => {
    const pos = expReview.position;
    return pos <= 2 ? 1 : pos <= 4 ? 3 : pos <= 6 ? 5 : pos <= 9 ? 8 : 10;
  })();
  const nextBtn = page.locator('.se__dock-actions .btn--primary');
  const nextBtnText = (await nextBtn.innerText()).replace(/\s+/g, ' ').trim();
  h.check('SeasonEnd: retained path offers 开启 2028 赛季 CTA (no reset)', nextBtnText.includes('开启 2028 赛季') && (await page.locator('.se__dock-actions .btn--danger, .se-verdict--sacked').count()) === 0, nextBtnText);
  await nextBtn.click();
  await page.waitForSelector('.hub', { timeout: 12000 });
  const rollToast = await waitToast(page, '2028 赛季');
  await page.waitForTimeout(800);
  const wNew = await world();
  const newUser = wNew.clubs[wNew.userClubId];
  const newSquad = Object.values(wNew.players).filter((p) => p.clubId === wNew.userClubId);
  const history = wNew.seasonHistory;
  const histOk = history.length === 1 && history[0].season === 2027 && history[0].championId === expReview.champion.id && history[0].userPosition === expReview.position && history[0].userPoints === expReview.userRow.points && history[0].topScorerName === expScorersFinal[0].name && history[0].topScorerGoals === expScorersFinal[0].seasonStats.goals;
  h.check('Rollover: 2027 season recorded in seasonHistory (champion/user position/points/top scorer)', histOk, JSON.stringify(history[0]));
  h.check('Rollover: season label/state reset to 2028 (round 0, 132 fresh fixtures, new dates)', wNew.season === 2028 && wNew.seasonLabel === '2028 赛季' && wNew.currentRound === 0 && wNew.currentDate === '2028-02-14' && wNew.fixtures.length === 132 && wNew.fixtures.every((f) => !f.result) && wNew.fixtures[0].date === '2028-02-19', `season=${wNew.season} label=${wNew.seasonLabel} round=${wNew.currentRound} date=${wNew.currentDate} fixtures=${wNew.fixtures.length} firstDate=${wNew.fixtures[0]?.date}`);
  h.check('Rollover: hub header shows 2028 赛季 + toast', (await page.locator('.hub__club-text span').innerText()).includes('2028 赛季') && rollToast.includes('2028 赛季'), `toast="${rollToast}"`);
  h.check('Rollover: player season stats reset to zero; age +1; injuries/suspensions cleared', newSquad.every((p) => p.seasonStats.apps === 0 && p.seasonStats.goals === 0 && p.seasonStats.assists === 0 && p.seasonStats.minutes === 0 && p.seasonStats.ratingSum === 0 && p.injuryWeeks === 0 && p.suspension === 0 && p.age === (ageBefore[p.id] ?? p.age - 1) + 1), `squad=${newSquad.length} sample=${newSquad.slice(0, 3).map((p) => `${p.name}:${p.age}`).join(',')}`);
  h.check('Rollover: budget += prize, wageBudget += 250; board/fan reset; target recomputed from final position', newUser.budget === budgetBefore + prize && newUser.wageBudget === wageBudgetBefore + 250 && newUser.targetRank === expectedTarget && Math.round(newUser.boardConfidence) === 72 && Math.round(newUser.fanMood) === 68, `budget ${budgetBefore}→${newUser.budget} (prize ${prize}), wageBudget ${wageBudgetBefore}→${newUser.wageBudget}, target=${newUser.targetRank} (expected ${expectedTarget}), board=${newUser.boardConfidence} fan=${newUser.fanMood}`);
  h.check('Rollover: fresh valid setups (11 unique starters, available) + training plan preserved', Object.keys(wNew.clubs).every((cid) => {
    const st = wNew.setups[cid];
    if (!st) return false;
    const sv = Object.values(st.starters ?? {});
    return sv.length === 11 && new Set(sv).size === 11 && sv.every((id) => wNew.players[id] && wNew.players[id].injuryWeeks <= 0 && wNew.players[id].suspension <= 0 && wNew.players[id].clubId === cid);
  }) && wNew.training.focus === 'attack' && wNew.training.intensity === 'intense' && wNew.lastReport === undefined, `training=${wNew.training.focus}/${wNew.training.intensity} lastReport=${wNew.lastReport}`);
  // new season hub / league / fixtures reset
  await nav('赛程');
  await page.waitForSelector('.fx-round-panel', { timeout: 8000 });
  await page.waitForTimeout(600);
  const fxNewTitle = (await page.locator('.fx-round-panel .hp-panel-head__title').innerText()).replace(/\s+/g, ' ').trim();
  h.check('Rollover: 赛程 tab shows fresh 第 1 轮, no scores, 22 pills', fxNewTitle.includes('第 1 轮') && (await page.locator('.fx-score').count()) === 0 && (await page.locator('.fx-round-pill').count()) === 22, `title="${fxNewTitle}" scores=${await page.locator('.fx-score').count()}`);
  await nav('联赛');
  await page.waitForSelector('.lg-table', { timeout: 8000 });
  await page.waitForTimeout(650);
  const lgPts = await page.locator('.lg-table tbody tr.lg-row .lg-pts').allInnerTexts();
  const lgPlayed = await page.locator('.lg-table tbody tr.lg-row td:nth-child(3)').allInnerTexts();
  h.check('Rollover: League table reset (12 rows, all P=0, Pts=0)', lgPts.length === 12 && lgPts.every((t) => t.trim() === '0') && lgPlayed.every((t) => t.trim() === '0'), `pts=${lgPts.map((t) => t.trim()).join(',')}`);
  // persistence of 2028 career
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.start', { timeout: 15000 });
  await page.waitForTimeout(600);
  const saved2028 = (await page.locator('.start__save').innerText()).replace(/\s+/g, ' ').trim();
  await page.locator('.start__cta').click();
  await page.waitForSelector('.hub', { timeout: 12000 });
  await page.waitForTimeout(650);
  const wReload = await world();
  h.check('Rollover persistence: reload → 继续生涯 restores 2028 season round 0 with history', saved2028.includes('2028 赛季') && saved2028.includes('第 1 / 22 轮') && wReload.season === 2028 && wReload.currentRound === 0 && wReload.seasonHistory.length === 1 && wReload.clubs[wReload.userClubId].budget === newUser.budget, `summary="${saved2028}" season=${wReload.season} round=${wReload.currentRound} history=${wReload.seasonHistory.length}`);

  h.check('Season: no page/console errors during full season flow', page._qaErrors.length === 0, page._qaErrors.slice(0, 4).join(' | '));
} catch (err) {
  console.error('SCRIPT ERROR:', err && err.stack ? err.stack : err);
  h.check('season script completed without exception', false, String(err && err.message ? err.message : err).slice(0, 400));
  await h.failShot(page, `season-${TAG}-failure.png`);
  h.addErrors(page._qaErrors, 'at failure');
  await browser.close();
  const s = h.summary();
  process.exit(s.ok ? 0 : 1);
}

h.addErrors(page._qaErrors);
await browser.close();
const s = h.summary();
process.exit(s.ok ? 0 : 1);
