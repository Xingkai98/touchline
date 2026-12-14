/**
 * TOUCHLINE QA — independent engine realism + consistency audit.
 *
 * Runs full engine matches headlessly via tests/engine-helpers.ts + simulateFullMatch,
 * independent of the engine's own scripts/tests. Summarises per-team metrics vs the
 * ARCHITECTURE.md realism targets, checks event/result consistency and flags absurdities.
 *
 * Run:  npx tsx scripts/qa-realism.mjs [--even=16] [--strength=5] [--tactics=6] [--quick]
 * Writes shots/qa-screens/realism-metrics.json and prints a report.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFixture } from '../tests/engine-helpers.ts';
import { simulateFullMatch } from '../src/game/match/engine.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(ROOT, 'shots/qa-screens');
mkdirSync(OUT_DIR, { recursive: true });

function argNum(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? Number(hit.split('=')[1]) : dflt;
}
const QUICK = process.argv.includes('--quick');
const N_EVEN = argNum('even', QUICK ? 6 : 16);
const N_STRENGTH = argNum('strength', QUICK ? 3 : 5);
const N_TACTICS = argNum('tactics', QUICK ? 3 : 6);

const RANGES = {
  goals: [1.0, 2.2],
  shots: [8, 16],
  shotsOnTarget: [3, 7],
  xg: [0.8, 2.0],
  passes: [320, 620],
  passPct: [74, 88],
  tackles: [12, 28],
  fouls: [8, 16],
  corners: [2, 7],
  offsides: [1, 4],
  saves: [2, 6],
  yellowCards: [0, 3],
};
const HARD = {
  maxGoalsMatch: 8,
  maxFoulsTeam: 30,
  minCornersMatch: 0, // flag 0-corner matches
  maxRedsMatch: 4,
  maxOffsidesTeam: 8,
  maxShotsTeam: 24,
  maxSotTeam: 12,
  maxPassesTeam: 720,
  minPassesTeam: 230,
  minPassPct: 68,
  maxPassPct: 94,
};

const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r2 = (n) => Math.round(n * 100) / 100;

/** Collect and validate one finished match. */
function analyze(label, fx, result) {
  const cfg = fx.config;
  const st = result.stats;
  const h = st.home;
  const a = st.away;
  const anomalies = [];
  const sides = ['home', 'away'];
  const club = { home: cfg.homeClub.name, away: cfg.awayClub.name };
  const clubId = { home: cfg.homeClub.id, away: cfg.awayClub.id };

  // ── numeric sanity ────────────────────────────────────────────────────────
  for (const side of sides) {
    const s = st[side];
    for (const [k, v] of Object.entries(s)) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) anomalies.push(`NaN/negative stat ${side}.${k}=${v}`);
    }
  }
  for (const side of sides) {
    if (result.ratings[side]) {
      for (const [id, r] of Object.entries(result.ratings[side])) {
        if (!Number.isFinite(r) || r < 4 || r > 10) anomalies.push(`rating out of range ${id}=${r}`);
      }
    }
    for (const [id, m] of Object.entries(result.minutes[side] ?? {})) {
      if (!Number.isFinite(m) || m < 0 || m > 90) anomalies.push(`minutes out of range ${id}=${m}`);
    }
  }

  // ── score vs shots / xG ───────────────────────────────────────────────────
  if (result.homeGoals > h.shotsOnTarget) anomalies.push(`homeGoals ${result.homeGoals} > home SOT ${h.shotsOnTarget}`);
  if (result.awayGoals > a.shotsOnTarget) anomalies.push(`awayGoals ${result.awayGoals} > away SOT ${a.shotsOnTarget}`);
  if (h.shotsOnTarget > h.shots) anomalies.push(`home SOT ${h.shotsOnTarget} > shots ${h.shots}`);
  if (a.shotsOnTarget > a.shots) anomalies.push(`away SOT ${a.shotsOnTarget} > shots ${a.shots}`);
  if (h.passesCompleted > h.passes) anomalies.push(`home passesCompleted > passes`);
  if (a.passesCompleted > a.passes) anomalies.push(`away passesCompleted > passes`);
  if (Math.abs(h.possession + a.possession - 100) > 1) anomalies.push(`possession sums to ${h.possession + a.possession}`);

  // ── goals: scorers / events / score progression ───────────────────────────
  const events = result.events ?? [];
  const goalEvents = events.filter((e) => e.type === 'goal');
  const scorers = result.scorers ?? [];
  const homeScorers = scorers.filter((s) => s.team === 'home');
  const awayScorers = scorers.filter((s) => s.team === 'away');
  if (homeScorers.length !== result.homeGoals) anomalies.push(`home scorers ${homeScorers.length} != homeGoals ${result.homeGoals}`);
  if (awayScorers.length !== result.awayGoals) anomalies.push(`away scorers ${awayScorers.length} != awayGoals ${result.awayGoals}`);
  if (goalEvents.length !== scorers.length) anomalies.push(`goal events ${goalEvents.length} != scorers ${scorers.length}`);
  // multiset compare (team, playerId, minute, stoppage)
  const keyOf = (o) => `${o.team}|${o.playerId}|${o.minute}|${o.stoppage ?? 0}`;
  const scKeys = scorers.map(keyOf).sort();
  const evKeys = goalEvents.map(keyOf).sort();
  if (JSON.stringify(scKeys) !== JSON.stringify(evKeys)) {
    anomalies.push(`goal event/scorer mismatch: scorers=[${scKeys.join(',')}] events=[${evKeys.join(',')}]`);
  }
  // own-goal attribution: non-OG scorer must belong to scoring side; OG scorer must belong to opponent
  for (const s of scorers) {
    const p = cfg.players[s.playerId];
    if (!p) {
      anomalies.push(`scorer ${s.playerName} (${s.playerId}) not in config.players`);
      continue;
    }
    if (p.team && p.team !== s.team) anomalies.push(`scorer ${s.playerName} team mismatch`);
    const pClub = p.clubId;
    const scoringClub = s.team === 'home' ? clubId.home : clubId.away;
    if (!s.ownGoal && pClub !== scoringClub) anomalies.push(`non-own-goal scorer ${s.playerName} (${pClub}) credited to ${s.team} (${scoringClub})`);
    if (s.ownGoal && pClub === scoringClub) anomalies.push(`own goal ${s.playerName} belongs to scoring side ${s.team}`);
    if (s.assistPlayerId) {
      if (s.assistPlayerId === s.playerId) anomalies.push(`assist == scorer ${s.playerName}`);
      const ap = cfg.players[s.assistPlayerId];
      if (ap && ap.clubId !== scoringClub) anomalies.push(`assist ${ap.name} not from scoring side ${s.team}`);
    }
  }
  // running score from goal events
  let rh = 0;
  let ra = 0;
  let monotonic = true;
  let lastMin = -1;
  for (const ev of goalEvents) {
    if (ev.team === 'home') rh++;
    else ra++;
    const dh = ev.detail?.homeGoals;
    const da = ev.detail?.awayGoals;
    if (dh !== undefined && (Number(dh) !== rh || Number(da) !== ra)) anomalies.push(`goal event ${ev.id} running score detail ${dh}-${da} != ${rh}-${ra}`);
    const mn = (ev.minute ?? 0) * 100 + (ev.stoppage ?? 0);
    if (mn < lastMin) monotonic = false;
    lastMin = mn;
  }
  if (rh !== result.homeGoals || ra !== result.awayGoals) anomalies.push(`goal events score ${rh}-${ra} != final ${result.homeGoals}-${result.awayGoals}`);
  if (!monotonic) anomalies.push('goal events not in chronological order');

  // duplicate goals: identical (team, player, minute, stoppage). Two goals by the same player in the
  // same clock minute can be legitimate (distinct events, consistent running score) → heuristic note.
  const notes = [];
  const seen = new Map();
  for (const s of scorers) {
    const k = `${s.team}|${s.playerId}|${s.minute}|${s.stoppage ?? 0}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  for (const [k, n] of seen) if (n > 1) notes.push(`same player scored x${n} in the same minute (${k}) — distinct events, running score consistent`);
  // event ids must be unique & strictly increasing
  const evIds = events.map((e) => e.id);
  if (new Set(evIds).size !== evIds.length) anomalies.push(`duplicate event ids: ${evIds.length - new Set(evIds).size}`);
  for (let i = 1; i < evIds.length; i++) if (evIds[i] <= evIds[i - 1]) {
    anomalies.push(`event ids not strictly increasing at #${i}: ${evIds[i - 1]} → ${evIds[i]}`);
    break;
  }

  // ── cards ────────────────────────────────────────────────────────────────
  const cards = result.cards ?? [];
  const yc = cards.filter((c) => c.color === 'yellow');
  const rc = cards.filter((c) => c.color === 'red');
  const ycH = yc.filter((c) => c.team === 'home').length;
  const ycA = yc.filter((c) => c.team === 'away').length;
  const rcH = rc.filter((c) => c.team === 'home').length;
  const rcA = rc.filter((c) => c.team === 'away').length;
  if (ycH !== h.yellowCards || ycA !== a.yellowCards) anomalies.push(`cards yellow ${ycH}/${ycA} != stats ${h.yellowCards}/${a.yellowCards}`);
  if (rcH !== h.redCards || rcA !== a.redCards) anomalies.push(`cards red ${rcH}/${rcA} != stats ${h.redCards}/${a.redCards}`);
  const evYc = events.filter((e) => e.type === 'yellow_card');
  const evRc = events.filter((e) => e.type === 'red_card');
  if (evYc.length !== yc.length) anomalies.push(`yellow events ${evYc.length} != card records ${yc.length}`);
  if (evRc.length !== rc.length) anomalies.push(`red events ${evRc.length} != card records ${rc.length}`);
  // second-yellow = yellow event + red event for same player/minute
  for (const e of evYc) {
    if (e.detail?.secondYellow && !evRc.some((r) => r.playerId === e.playerId && r.minute === e.minute && r.detail?.secondYellow)) {
      anomalies.push(`second yellow for ${e.playerName} without matching red event`);
    }
  }

  // ── events vs stats (counts) ──────────────────────────────────────────────
  const cnt = (type, team) => events.filter((e) => e.type === type && (!team || e.team === team)).length;
  const diffs = [];
  const cmp = (name, evH, evA, stH, stA) => {
    if (evH !== stH || evA !== stA) diffs.push(`${name}: events ${evH}/${evA} vs stats ${stH}/${stA}`);
  };
  cmp('corners', cnt('corner', 'home'), cnt('corner', 'away'), h.corners, a.corners);
  cmp('offsides', cnt('offside', 'home'), cnt('offside', 'away'), h.offsides, a.offsides);
  cmp('fouls', cnt('foul', 'home'), cnt('foul', 'away'), h.fouls, a.fouls);
  cmp('saves', cnt('save', 'home'), cnt('save', 'away'), h.saves, a.saves);
  cmp('shots', cnt('shot', 'home'), cnt('shot', 'away'), h.shots, a.shots);
  cmp('tackles', cnt('key_tackle', 'home'), cnt('key_tackle', 'away'), h.tackles, a.tackles);
  // Note: these are reported as "soft" diffs (event conventions may legitimately differ), not hard anomalies.

  // saves relation: opponent SOT = goals + saves + (on-target shots not saved?) — report residual
  const homeResidual = a.shotsOnTarget - result.awayGoals - h.saves;
  const awayResidual = h.shotsOnTarget - result.homeGoals - a.saves;

  // ── timeline / completion ─────────────────────────────────────────────────
  const hasHT = events.some((e) => e.type === 'half_time');
  const hasFT = events.some((e) => e.type === 'full_time');
  if (!hasHT) anomalies.push('missing half_time event');
  if (!hasFT) anomalies.push('missing full_time event');
  // subs: events by side vs (AI subs 2-4, user 0..5)
  const subEvents = events.filter((e) => e.type === 'substitution');
  const subH = subEvents.filter((e) => e.team === 'home').length;
  const subA = subEvents.filter((e) => e.team === 'away').length;
  if (subH > 5 || subA > 5) anomalies.push(`subs > 5: ${subH}/${subA}`);
  // minutes: all players in ratings have minutes; bench unused omitted
  const homeMinutes = Object.keys(result.minutes.home ?? {}).length;
  const awayMinutes = Object.keys(result.minutes.away ?? {}).length;
  if (homeMinutes < 11 || awayMinutes < 11) anomalies.push(`too few players with minutes: ${homeMinutes}/${awayMinutes}`);
  if (homeMinutes > 16 || awayMinutes > 16) anomalies.push(`too many players with minutes: ${homeMinutes}/${awayMinutes}`);
  // starters who never played? impossible unless sent off before minute? Allow >= 11.
  for (const side of sides) {
    const mins = result.minutes[side] ?? {};
    const ratings = result.ratings[side] ?? {};
    for (const id of Object.keys(ratings)) if (!(id in mins)) anomalies.push(`rating without minutes ${side}:${id}`);
  }
  // full-time engine state must be reported
  if (result.engine !== 'live') anomalies.push(`engine=${result.engine}`);

  // ── hard absurdity flags ──────────────────────────────────────────────────
  if (h.saves > a.shotsOnTarget + 1) anomalies.push(`home saves ${h.saves} > away SOT ${a.shotsOnTarget}+1`);
  if (a.saves > h.shotsOnTarget + 1) anomalies.push(`away saves ${a.saves} > home SOT ${h.shotsOnTarget}+1`);

  const totalGoals = result.homeGoals + result.awayGoals;
  const totalCards = cards.length;
  const reds = rc.length;
  if (totalGoals > HARD.maxGoalsMatch) anomalies.push(`ABSURD: ${totalGoals} goals in one match (${result.homeGoals}-${result.awayGoals})`);
  if (h.fouls > HARD.maxFoulsTeam || a.fouls > HARD.maxFoulsTeam) anomalies.push(`ABSURD: fouls ${h.fouls}/${a.fouls} (>${HARD.maxFoulsTeam}/team)`);
  if (h.corners + a.corners === 0) anomalies.push(`ABSURD?: 0 corners in match`);
  if (h.corners > 12 || a.corners > 12) anomalies.push(`ABSURD: corners ${h.corners}/${a.corners}`);
  if (reds > HARD.maxRedsMatch) anomalies.push(`ABSURD: ${reds} reds in one match`);
  if (h.offsides > HARD.maxOffsidesTeam || a.offsides > HARD.maxOffsidesTeam) anomalies.push(`ABSURD: offsides ${h.offsides}/${a.offsides}`);
  if (h.shots > HARD.maxShotsTeam || a.shots > HARD.maxShotsTeam) anomalies.push(`ABSURD: shots ${h.shots}/${a.shots}`);
  if (h.shotsOnTarget > HARD.maxSotTeam || a.shotsOnTarget > HARD.maxSotTeam) anomalies.push(`ABSURD: SOT ${h.shotsOnTarget}/${a.shotsOnTarget}`);
  if (h.passes > HARD.maxPassesTeam || a.passes > HARD.maxPassesTeam) anomalies.push(`ABSURD: passes ${h.passes}/${a.passes}`);
  if (h.passes < HARD.minPassesTeam || a.passes < HARD.minPassesTeam) anomalies.push(`ABSURD?: passes ${h.passes}/${a.passes} (<${HARD.minPassesTeam})`);
  const passPctH = h.passes ? (h.passesCompleted / h.passes) * 100 : 0;
  const passPctA = a.passes ? (a.passesCompleted / a.passes) * 100 : 0;
  if (passPctH < HARD.minPassPct || passPctA < HARD.minPassPct || passPctH > HARD.maxPassPct || passPctA > HARD.maxPassPct) anomalies.push(`ABSURD?: pass% ${passPctH.toFixed(0)}/${passPctA.toFixed(0)}`);

  // ── metrics record ────────────────────────────────────────────────────────
  const team = (s, g, passPct) => ({
    goals: g,
    shots: s.shots,
    shotsOnTarget: s.shotsOnTarget,
    xg: s.xg,
    passes: s.passes,
    passPct,
    possession: s.possession,
    tackles: s.tackles,
    interceptions: s.interceptions,
    fouls: s.fouls,
    corners: s.corners,
    offsides: s.offsides,
    saves: s.saves,
    yellowCards: s.yellowCards,
    redCards: s.redCards,
  });
  return {
    label,
    score: `${result.homeGoals}-${result.awayGoals}`,
    totalGoals,
    totalCards,
    reds,
    home: team(h, result.homeGoals, passPctH),
    away: team(a, result.awayGoals, passPctA),
    anomalies,
    notes,
    softDiffs: diffs,
    homeResidual,
    awayResidual,
    subH,
    subA,
    goalMinutes: scorers.map((s) => ({ minute: s.minute, stoppage: s.stoppage ?? 0, team: s.team, penalty: !!s.penalty, ownGoal: !!s.ownGoal })),
  };
}

function agg(matches) {
  const keys = ['goals', 'shots', 'shotsOnTarget', 'xg', 'passes', 'passPct', 'possession', 'tackles', 'interceptions', 'fouls', 'corners', 'offsides', 'saves', 'yellowCards', 'redCards'];
  const out = {};
  for (const k of keys) {
    const vals = [];
    for (const m of matches) {
      vals.push(m.home[k], m.away[k]);
    }
    out[k] = { mean: mean(vals), median: median(vals), min: Math.min(...vals), max: Math.max(...vals) };
  }
  return out;
}

const results = [];
const allAnomalies = [];
const allNotes = [];
const softDiffs = [];
const runOne = (label, opts, meta = {}) => {
  const fx = buildFixture(opts);
  const t0 = performance.now();
  let result;
  try {
    ({ result } = simulateFullMatch(fx.config));
  } catch (e) {
    allAnomalies.push(`${label}: THREW ${e && e.message ? e.message : e}`);
    return null;
  }
  const ms = performance.now() - t0;
  const a = analyze(label, fx, result);
  a.ms = Math.round(ms);
  a.meta = meta;
  results.push(a);
  for (const x of a.anomalies) allAnomalies.push(`${label} [${a.score}]: ${x}`);
  for (const x of a.notes) allNotes.push(`${label} [${a.score}]: ${x}`);
  for (const x of a.softDiffs) softDiffs.push(`${label} [${a.score}]: ${x}`);
  return a;
};

console.log(`QA realism run: even=${N_EVEN} strength=${N_STRENGTH}x2 tactics=${N_TACTICS}x2 (+determinism) — engine loaded from src/game/match`);

// 1) evenly matched baseline
const even = [];
for (let i = 0; i < N_EVEN; i++) {
  const m = runOne(`even-${i + 1}`, { seed: 1001 + i, homeStrength: 76, awayStrength: 76 });
  if (m) even.push(m);
}

// 2) strength separation: strong home vs weak away, and the reverse
const strongHome = [];
const strongAway = [];
for (let i = 0; i < N_STRENGTH; i++) {
  const a = runOne(`strongHome-${i + 1}`, { seed: 2001 + i, homeStrength: 86, awayStrength: 67 });
  if (a) strongHome.push(a);
  const b = runOne(`strongAway-${i + 1}`, { seed: 2101 + i, homeStrength: 67, awayStrength: 86 });
  if (b) strongAway.push(b);
}

// 3) tactic effects: attacking mentality & high pressing (home) vs balanced baseline
const attack = [];
const press = [];
for (let i = 0; i < N_TACTICS; i++) {
  const a = runOne(`attack-${i + 1}`, { seed: 3001 + i, homeStrength: 76, awayStrength: 76, homeTactics: { mentality: 'attacking' } });
  if (a) attack.push(a);
  const b = runOne(`press-${i + 1}`, { seed: 3101 + i, homeStrength: 76, awayStrength: 76, homeTactics: { pressing: 'high' } });
  if (b) press.push(b);
}

// 4) determinism: same config twice
let determinism = null;
{
  const f1 = buildFixture({ seed: 4242, homeStrength: 76, awayStrength: 76 });
  const f2 = buildFixture({ seed: 4242, homeStrength: 76, awayStrength: 76 });
  const r1 = simulateFullMatch(f1.config).result;
  const r2 = simulateFullMatch(f2.config).result;
  const strip = (r) => JSON.stringify({ hg: r.homeGoals, ag: r.awayGoals, stats: r.stats, scorers: r.scorers, cards: r.cards, minutes: r.minutes, ratings: r.ratings });
  determinism = { identical: strip(r1) === strip(r2), score: `${r1.homeGoals}-${r1.awayGoals}` };
  if (!determinism.identical) allAnomalies.push('DETERMINISM: identical seed/config produced different results');
}

// ── report ────────────────────────────────────────────────────────────────────
const evenAgg = agg(even);
const report = { ranAt: new Date().toISOString(), counts: { even: even.length, strongHome: strongHome.length, strongAway: strongAway.length, attack: attack.length, press: press.length }, evenAgg, matches: results, anomalies: allAnomalies, notes: allNotes, softDiffs, determinism };

const fmt = (v) => (typeof v === 'number' ? v.toFixed(2) : String(v));
const row = (metric, target) => {
  const s = evenAgg[metric];
  const lo = target?.[0];
  const hi = target?.[1];
  const inRange = lo === undefined || (s.mean >= lo && s.mean <= hi);
  return `${metric.padEnd(15)} mean ${fmt(s.mean).padStart(6)}  median ${fmt(s.median).padStart(6)}  range ${fmt(s.min)}–${fmt(s.max).padStart(5)}  target ${target ? `${lo}–${hi}` : '—'}  ${target ? (inRange ? 'IN-RANGE' : 'OUT-OF-RANGE') : ''}`;
};

console.log('\n=== EVENLY MATCHED (per team per match, n=%d matches) ===', even.length);
for (const k of Object.keys(RANGES)) console.log('  ' + row(k, RANGES[k]));

const goalsList = even.map((m) => m.totalGoals);
const scoreDist = {};
for (const m of even) scoreDist[m.score] = (scoreDist[m.score] ?? 0) + 1;
const homeWins = even.filter((m) => m.score.split('-').map(Number)[0] > m.score.split('-').map(Number)[1]).length;
const draws = even.filter((m) => m.score.split('-')[0] === m.score.split('-')[1]).length;
const awayWins = even.length - homeWins - draws;
console.log('\n=== SCORE / GOAL DISTRIBUTION (even) ===');
console.log(`  goals/match: mean ${mean(goalsList).toFixed(2)} median ${median(goalsList)} min ${Math.min(...goalsList)} max ${Math.max(...goalsList)}`);
console.log(`  home wins ${homeWins} / draws ${draws} / away wins ${awayWins} of ${even.length}`);
console.log(`  scorelines: ${Object.entries(scoreDist).map(([k, v]) => `${k}×${v}`).join('  ')}`);
const minuteBuckets = { '1-15': 0, '16-30': 0, '31-45': 0, '46-60': 0, '61-75': 0, '76-90': 0, '90+': 0 };
for (const m of even) {
  for (const g of m.goalMinutes) {
    const base = g.minute;
    let b;
    if (g.stoppage > 0 && base >= 90) b = '90+';
    else if (base <= 15) b = '1-15';
    else if (base <= 30) b = '16-30';
    else if (base <= 45) b = '31-45';
    else if (base <= 60) b = '46-60';
    else if (base <= 75) b = '61-75';
    else b = '76-90';
    minuteBuckets[b]++;
  }
}
console.log(`  goal timing: ${Object.entries(minuteBuckets).map(([k, v]) => `${k}:${v}`).join('  ')}`);
const penCount = even.reduce((s, m) => s + m.goalMinutes.filter((g) => g.penalty).length, 0);
const ogCount = even.reduce((s, m) => s + m.goalMinutes.filter((g) => g.ownGoal).length, 0);
console.log(`  penalties scored: ${penCount}, own goals: ${ogCount}`);
// kickoff / post-goal clustering (heuristic)
const allEvenGoals = even.flatMap((m) => m.goalMinutes.map((g) => ({ ...g, match: m.label })));
const firstMinute = allEvenGoals.filter((g) => g.minute <= 1).length;
let quickResponse = 0;
for (const m of even) {
  const goals = [...m.goalMinutes].sort((a, b) => a.minute * 100 + a.stoppage - (b.minute * 100 + b.stoppage));
  for (let i = 1; i < goals.length; i++) {
    const dt = goals[i].minute * 100 + goals[i].stoppage - (goals[i - 1].minute * 100 + goals[i - 1].stoppage);
    if (dt <= 2) quickResponse++;
  }
}
const zeroZero = even.filter((m) => m.totalGoals === 0).length;
const overSix = even.filter((m) => m.totalGoals > 6).length;
console.log(`  clustering: goals in 1' = ${firstMinute}/${allEvenGoals.length}; goals within 2 min after a goal = ${quickResponse}/${allEvenGoals.length}; 0-0 matches = ${zeroZero}/${even.length}; >6-goal matches = ${overSix}/${even.length}`);
// on-target invariant: opponent SOT ≈ saves + goals (goals from own goals/crosses may not be on target)
const residuals = even.flatMap((m) => [m.homeResidual, m.awayResidual]);
console.log(`  SOT decomposition residual (opp SOT − goals − saves): mean ${mean(residuals).toFixed(2)}, min ${Math.min(...residuals)}, max ${Math.max(...residuals)} (parry-rebound/own-goal/woodwork terms explain non-zero)`);

console.log('\n=== STRENGTH SEPARATION ===');
const winRate = (arr, side) => {
  const parse = (m) => m.score.split('-').map(Number);
  let w = 0;
  for (const m of arr) {
    const [h, a] = parse(m);
    if (side === 'home' ? h > a : a > h) w++;
  }
  return w / Math.max(1, arr.length);
};
const sd = (arr, side) => mean(arr.map((m) => (side === 'home' ? m.home.goals : m.away.goals)));
console.log(`  strong HOME (86 vs 67): strong win rate ${(winRate(strongHome, 'home') * 100).toFixed(0)}% (n=${strongHome.length}), strong avg goals ${sd(strongHome, 'home').toFixed(2)} vs weak ${sd(strongHome, 'away').toFixed(2)}`);
console.log(`  strong AWAY (67 vs 86): strong win rate ${(winRate(strongAway, 'away') * 100).toFixed(0)}% (n=${strongAway.length}), strong avg goals ${sd(strongAway, 'away').toFixed(2)} vs weak ${sd(strongAway, 'home').toFixed(2)}`);

console.log('\n=== TACTIC EFFECTS (same 76-vs-76 players) ===');
const baseline = { shots: mean(even.map((m) => m.home.shots)), xg: mean(even.map((m) => m.home.xg)), goals: mean(even.map((m) => m.home.goals)), conceded: mean(even.map((m) => m.away.goals)), tackles: mean(even.map((m) => m.home.tackles)), fouls: mean(even.map((m) => m.home.fouls)), possession: mean(even.map((m) => m.home.possession)) };
const attackAvg = { shots: mean(attack.map((m) => m.home.shots)), xg: mean(attack.map((m) => m.home.xg)), goals: mean(attack.map((m) => m.home.goals)), conceded: mean(attack.map((m) => m.away.goals)), possession: mean(attack.map((m) => m.home.possession)) };
const pressAvg = { tackles: mean(press.map((m) => m.home.tackles)), fouls: mean(press.map((m) => m.home.fouls)), possession: mean(press.map((m) => m.home.possession)), shots: mean(press.map((m) => m.home.shots)) };
console.log(`  attacking vs balanced: shots ${baseline.shots.toFixed(1)}→${attackAvg.shots.toFixed(1)}, xG ${baseline.xg.toFixed(2)}→${attackAvg.xg.toFixed(2)}, goals ${baseline.goals.toFixed(2)}→${attackAvg.goals.toFixed(2)}, conceded ${baseline.conceded.toFixed(2)}→${attackAvg.conceded.toFixed(2)}`);
console.log(`  high press vs mid:     tackles ${baseline.tackles.toFixed(1)}→${pressAvg.tackles.toFixed(1)}, fouls ${baseline.fouls.toFixed(1)}→${pressAvg.fouls.toFixed(1)}, possession ${baseline.possession.toFixed(0)}%→${pressAvg.possession.toFixed(0)}%`);
const attackShotsUp = attackAvg.shots > baseline.shots;
const pressTacklesUp = pressAvg.tackles > baseline.tackles;
console.log(`  expected direction: attacking shots up=${attackShotsUp}, high-press tackles up=${pressTacklesUp}`);

console.log('\n=== DETERMINISM ===');
console.log(`  same seed twice → identical: ${determinism.identical} (${determinism.score})`);

console.log('\n=== ANOMALIES / FLAGS ===');
if (!allAnomalies.length) console.log('  none');
for (const a of [...new Set(allAnomalies)]) console.log('  ! ' + a);

console.log('\n=== NOTES (heuristic / non-fatal) ===');
if (!allNotes.length) console.log('  none');
for (const a of [...new Set(allNotes)]) console.log('  i ' + a);

console.log('\n=== EVENT↔STAT SOFT DIFFS (informational; conventions may differ) ===');
if (!softDiffs.length) console.log('  none');
for (const a of softDiffs.slice(0, 20)) console.log('  ~ ' + a);
if (softDiffs.length > 20) console.log(`  … ${softDiffs.length - 20} more (see shots/qa-screens/realism-metrics.json)`);

console.log('\n=== PER-MATCH (even) ===');
for (const m of even) console.log(`  ${m.label.padEnd(8)} ${m.score.padEnd(5)} goals=${m.totalGoals} shots ${m.home.shots}/${m.away.shots} SOT ${m.home.shotsOnTarget}/${m.away.shotsOnTarget} xG ${m.home.xg.toFixed(2)}/${m.away.xg.toFixed(2)} poss ${m.home.possession}/${m.away.possession} fouls ${m.home.fouls}/${m.away.fouls} corners ${m.home.corners}/${m.away.corners} off ${m.home.offsides}/${m.away.offsides} yc ${m.home.yellowCards}/${m.away.yellowCards} rc ${m.home.redCards}/${m.away.redCards} saves ${m.home.saves}/${m.away.saves} ${m.ms}ms${m.anomalies.length ? '  [' + m.anomalies.length + ' anomaly]' : ''}`);

const msAll = results.map((m) => m.ms);
console.log(`\nperformance: ${results.length} matches, mean ${Math.round(mean(msAll))}ms, max ${Math.max(...msAll)}ms per full match`);
console.log(`TOTAL matches: ${results.length}; matches with anomalies: ${new Set([...allAnomalies].map((a) => a.split(' ')[0])).size}; anomaly entries: ${allAnomalies.length}`);

writeFileSync(resolve(OUT_DIR, 'realism-metrics.json'), JSON.stringify(report, null, 2));
console.log(`\nwrote ${resolve(OUT_DIR, 'realism-metrics.json')}`);

// Exit non-zero if hard anomalies exist (useful for CI-style gating), but print report regardless.
process.exitCode = allAnomalies.length ? 2 : 0;
