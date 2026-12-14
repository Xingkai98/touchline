/**
 * TOUCHLINE match engine tests.
 *
 * Covers: determinism, full public-API match flow (kickoff → half-time →
 * second half → full-time), snapshot/event invariants, event↔stats
 * consistency, substitutions (user + AI), live tactics, penalties, red cards /
 * 10 men, and realistic aggregate stat bounds.
 *
 * All fixtures are self-contained (tests/engine-helpers.ts); seeds are fixed so
 * every assertion is deterministic. Full 90' matches are shared where possible
 * to keep the suite fast (~7 matches total).
 */
import { describe, expect, it } from 'vitest';
import { createMatchEngine, simulateFullMatch } from '../src/game/match/engine';
import { handleFoulRestart } from '../src/game/match/restarts';
import { buildFixture, configFor } from './engine-helpers';
import type { MatchEvent, MatchResult, MatchSnapshot, TeamSide, TeamStats } from '../src/game/types';

const HALF = 45 * 60;
const FULL = 90 * 60;

function count(events: MatchEvent[], type: string): number {
  return events.filter((e) => e.type === type).length;
}

function teamStats(result: MatchResult, side: TeamSide): TeamStats {
  return side === 'home' ? result.stats.home : result.stats.away;
}

// Full-match results shared between tests so the suite runs only a handful of
// complete 90' matches: `detResult` comes from the determinism pair (seed 1),
// `flowResult` from the public-API flow test (seed 11).
let detResult: MatchResult | null = null;
let flowResult: MatchResult | null = null;
let sharedResults: MatchResult[] | null = null;
function getSharedResults(): MatchResult[] {
  if (!sharedResults) {
    sharedResults = [
      detResult ?? simulateFullMatch(configFor({ seed: 1 })).result,
      flowResult ?? simulateFullMatch(configFor({ seed: 11 })).result,
    ];
  }
  return sharedResults;
}

describe('match engine — determinism', () => {
  it('two engines with the same config produce identical snapshots, events and result', () => {
    const config = configFor({ seed: 1 });
    const a = createMatchEngine(config);
    const b = createMatchEngine(config);
    const checkpoints = [15, 30 * 60, HALF + 15, 70 * 60, FULL + 45];
    let ci = 0;
    for (let elapsed = 15; elapsed < 106 * 60; elapsed += 15) {
      a.step(15);
      b.step(15);
      if (ci < checkpoints.length && elapsed >= checkpoints[ci]) {
        expect(JSON.stringify(a.getSnapshot())).toBe(JSON.stringify(b.getSnapshot()));
        ci++;
      }
      const sa = a.getSnapshot();
      if (sa.phase === 'halftime') {
        a.startSecondHalf();
        b.startSecondHalf();
      }
      if (sa.phase === 'fulltime') break;
    }
    expect(a.getSnapshot().phase).toBe('fulltime');
    expect(JSON.stringify(a.getResult())).toBe(JSON.stringify(b.getResult()));
    detResult = a.getResult();
  }, 40_000);
});

describe('match engine — full match flow & snapshot invariants', () => {
  it('runs kickoff → half-time → second half → full-time with valid snapshots throughout', () => {
    const config = configFor({ seed: 11 });
    const engine = createMatchEngine(config);
    // startSecondHalf outside half-time is a no-op.
    expect(() => engine.startSecondHalf()).not.toThrow();
    expect(engine.getSnapshot().half).toBe(1);
    expect(engine.getSnapshot().phase).toBe('first_half');

    const snapshots: MatchSnapshot[] = [];
    let guard = 0;
    for (;;) {
      engine.step(5);
      const snap = engine.getSnapshot();
      snapshots.push(snap);
      if (snap.phase === 'halftime') {
        expect(snap.half).toBe(1);
        expect(snap.attackDir).toEqual({ home: -1, away: 1 });
        engine.startSecondHalf();
        const s2 = engine.getSnapshot();
        expect(s2.half).toBe(2);
        expect(s2.phase).toBe('second_half');
        expect(s2.time).toBe(HALF);
        snapshots.push(s2);
        continue;
      }
      if (snap.phase === 'fulltime') break;
      guard++;
      if (guard > 1500) throw new Error('match did not finish within 7500 seconds of simulated time');
    }
    const result = engine.getResult();
    const finalSnap = engine.getSnapshot();
    const events = result.events ?? [];
    flowResult = result;

    // Phases and clock.
    const phases = new Set(snapshots.map((s) => s.phase));
    for (const required of ['first_half', 'halftime', 'second_half', 'fulltime'] as const) {
      expect(phases.has(required)).toBe(true);
    }
    expect(finalSnap.phase).toBe('fulltime');
    expect(finalSnap.half).toBe(2);
    expect(finalSnap.time).toBeGreaterThanOrEqual(FULL);
    expect(finalSnap.time).toBeLessThanOrEqual(FULL + 12 * 60);
    expect(finalSnap.score).toEqual({ home: result.homeGoals, away: result.awayGoals });
    expect(result.engine).toBe('live');
    expect(result.fixtureId).toBe('fixture-test-11');

    // Kickoffs: one at the start and one to begin the second half.
    const kickoffs = events.filter((e) => e.type === 'kickoff');
    expect(kickoffs.length).toBeGreaterThanOrEqual(2);
    expect(kickoffs[0].detail?.half).toBe(1);
    expect(kickoffs[0].team).toBe('home');
    const secondHalfKickoff = kickoffs.find((e) => e.detail?.half === 2);
    expect(secondHalfKickoff).toBeTruthy();
    expect(secondHalfKickoff!.team).toBe('away');
    expect(secondHalfKickoff!.minute).toBe(46);

    // half_time / full_time events and their scores.
    expect(count(events, 'half_time')).toBe(1);
    expect(count(events, 'full_time')).toBe(1);
    const htIdx = events.findIndex((e) => e.type === 'half_time');
    const htEvent = events[htIdx];
    expect(htEvent.detail?.addedTime).toBeGreaterThanOrEqual(1);
    const htSnap = snapshots.find((s) => s.phase === 'halftime')!;
    expect(htSnap.score).toEqual({ home: htEvent.detail?.homeGoals, away: htEvent.detail?.awayGoals });
    const ftEvent = events.find((e) => e.type === 'full_time')!;
    expect(ftEvent.detail?.homeGoals).toBe(result.homeGoals);
    expect(ftEvent.detail?.awayGoals).toBe(result.awayGoals);
    expect(events[events.length - 1].type).toBe('full_time');
    expect(htEvent.minute).toBe(45);
    expect(ftEvent.minute).toBe(90);

    // Event ids increase strictly; minutes stay within 1..90 and are
    // non-decreasing inside each half.
    for (let i = 0; i < events.length; i++) {
      if (i > 0) {
        expect(events[i].id).toBeGreaterThan(events[i - 1].id);
        if (i < htIdx || i > htIdx) {
          // minute can only move forward (half-time resets to 45 then 46).
          if (i !== htIdx + 1) expect(events[i].minute).toBeGreaterThanOrEqual(events[i - 1].minute);
        }
      }
      expect(events[i].minute).toBeGreaterThanOrEqual(1);
      expect(events[i].minute).toBeLessThanOrEqual(90);
    }

    // Walk every 5-second snapshot: nothing NaN, nobody off the pitch, scores
    // monotonic, ball inside the field of play.
    let prevHome = 0;
    let prevAway = 0;
    for (const snap of snapshots) {
      expect(Number.isFinite(snap.time)).toBe(true);
      expect(Number.isFinite(snap.ball.x)).toBe(true);
      expect(Number.isFinite(snap.ball.y)).toBe(true);
      expect(Number.isFinite(snap.ball.z)).toBe(true);
      expect(snap.ball.x).toBeGreaterThanOrEqual(-53.5);
      expect(snap.ball.x).toBeLessThanOrEqual(53.5);
      expect(snap.ball.y).toBeGreaterThanOrEqual(-35);
      expect(snap.ball.y).toBeLessThanOrEqual(35);
      expect(snap.ball.z).toBeGreaterThanOrEqual(-0.01);
      expect(snap.ball.z).toBeLessThanOrEqual(25);
      const reds = snap.events.filter((e) => e.type === 'red_card');
      const homeReds = reds.filter((e) => e.team === 'home').length;
      const awayReds = reds.filter((e) => e.team === 'away').length;
      expect(snap.players.length).toBe(22 - reds.length);
      expect(snap.players.filter((p) => p.team === 'home').length).toBe(11 - homeReds);
      expect(snap.players.filter((p) => p.team === 'away').length).toBe(11 - awayReds);
      for (const p of snap.players) {
        expect(Number.isFinite(p.x)).toBe(true);
        expect(Number.isFinite(p.y)).toBe(true);
        expect(p.x).toBeGreaterThanOrEqual(-54);
        expect(p.x).toBeLessThanOrEqual(54);
        expect(p.y).toBeGreaterThanOrEqual(-35);
        expect(p.y).toBeLessThanOrEqual(35);
        expect(p.stamina).toBeGreaterThanOrEqual(0);
        expect(p.stamina).toBeLessThanOrEqual(100);
        expect(p.rating).toBeGreaterThanOrEqual(4);
        expect(p.rating).toBeLessThanOrEqual(10);
      }
      expect(snap.score.home).toBeGreaterThanOrEqual(prevHome);
      expect(snap.score.away).toBeGreaterThanOrEqual(prevAway);
      prevHome = snap.score.home;
      prevAway = snap.score.away;
      // During a dead-ball restart the snapshot exposes a countdown.
      if (snap.restart) {
        expect(snap.restart.timer).toBeGreaterThanOrEqual(0);
        expect(['kickoff', 'throw_in', 'corner', 'goal_kick', 'free_kick', 'penalty']).toContain(snap.restart.type);
      }
    }

    // Full-time: result ratings/minutes, subs rejected.
    for (const side of ['home', 'away'] as const) {
      const ids = Object.keys(result.ratings[side]);
      expect(ids.length).toBeGreaterThanOrEqual(11);
      for (const id of ids) {
        expect(result.ratings[side][id]).toBeGreaterThanOrEqual(4);
        expect(result.ratings[side][id]).toBeLessThanOrEqual(10);
        expect(result.minutes[side][id]).toBeGreaterThanOrEqual(1);
        expect(result.minutes[side][id]).toBeLessThanOrEqual(90);
      }
    }
    const outId = finalSnap.players.find((p) => p.team === 'home' && p.position !== 'GK')!.id;
    if (finalSnap.bench.home.length > 0) {
      expect(engine.makeSubstitution('home', outId, finalSnap.bench.home[0])).toBe(false);
    }
    // Engine is inert after full-time.
    engine.step(5);
    expect(engine.getSnapshot().time).toBe(finalSnap.time);
  }, 40_000);
});

describe('match engine — event ↔ stats consistency & realism envelopes', () => {
  it('stats match the event stream and on-target accounting is coherent', () => {
    for (const result of getSharedResults()) {
      const events = result.events ?? [];
      for (const side of ['home', 'away'] as const) {
        const s = teamStats(result, side);
        const opp = teamStats(result, side === 'home' ? 'away' : 'home');
        const teamEvents = events.filter((e) => e.team === side);
        expect(s.shots).toBe(teamEvents.filter((e) => e.type === 'shot').length);
        expect(s.corners).toBe(events.filter((e) => e.type === 'corner' && e.team === side).length);
        expect(s.offsides).toBe(events.filter((e) => e.type === 'offside' && e.team === side).length);
        expect(s.saves).toBe(events.filter((e) => e.type === 'save' && e.team === side).length);
        expect(s.fouls).toBe(events.filter((e) => e.type === 'foul' && e.team === side).length);
        expect(s.yellowCards).toBe(events.filter((e) => e.type === 'yellow_card' && e.team === side).length);
        expect(s.redCards).toBe(events.filter((e) => e.type === 'red_card' && e.team === side).length);
        expect(s.shotsOnTarget).toBeLessThanOrEqual(s.shots);
        expect(s.shotsOnTarget).toBeGreaterThanOrEqual(0);
        expect(s.shots).toBeGreaterThan(0);
        expect(s.passes).toBeGreaterThanOrEqual(s.passesCompleted);
        expect(s.passesCompleted).toBeGreaterThan(0);
        expect(s.xg).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(s.xg)).toBe(true);

        // `saves` are made by THIS team's keeper, so the opponent's on-target
        // shots are this team's saves + goals scored from shots. Goals from
        // non-shot routes (own goal, cross in, parry rebound tap-in) add to the
        // score but not to shots on target.
        const goals = events.filter((e) => e.type === 'goal' && e.team === side);
        const noXgGoals = goals.filter((g) => g.detail?.xg === undefined).length;
        expect(s.shotsOnTarget).toBeGreaterThanOrEqual(opp.saves + goals.length - noXgGoals - 1);
        expect(s.shotsOnTarget).toBeLessThanOrEqual(opp.saves + goals.length + 1);
        // Own saves are made against the opponent's on-target shots.
        expect(s.saves).toBeLessThanOrEqual(opp.shotsOnTarget + 1);
      }
      // Score equals goal events; scorers list is consistent.
      const goalEvents = events.filter((e) => e.type === 'goal');
      expect(result.homeGoals).toBe(goalEvents.filter((e) => e.team === 'home').length);
      expect(result.awayGoals).toBe(goalEvents.filter((e) => e.team === 'away').length);
      expect(result.scorers.filter((s) => s.team === 'home').length).toBe(result.homeGoals);
      expect(result.scorers.filter((s) => s.team === 'away').length).toBe(result.awayGoals);
      // Cards lists match events.
      expect(result.cards.filter((c) => c.color === 'yellow').length).toBe(count(events, 'yellow_card'));
      expect(result.cards.filter((c) => c.color === 'red').length).toBe(count(events, 'red_card'));
      // Possession is reported as a percentage and sums to 100.
      const totalPoss = result.stats.home.possession + result.stats.away.possession;
      expect(totalPoss).toBeGreaterThanOrEqual(99.5);
      expect(totalPoss).toBeLessThanOrEqual(100.5);
      expect(result.stats.home.possession).toBeGreaterThan(20);
      expect(result.stats.away.possession).toBeGreaterThan(20);
      // Every shot is followed by exactly one outcome before the next shot.
      const shotIdx = events.map((e, i) => (e.type === 'shot' ? i : -1)).filter((i) => i >= 0);
      for (const idx of shotIdx) {
        let outcomes = 0;
        for (let j = idx + 1; j < events.length; j++) {
          if (events[j].type === 'shot') break;
          if (['goal', 'save', 'shot_missed', 'shot_blocked'].includes(events[j].type)) outcomes++;
        }
        expect(outcomes).toBe(1);
      }
    }
  }, 40_000);

  it('produces football-like aggregate statistics', () => {
    const results = getSharedResults();
    const n = results.length;
    const perTeam = (pick: (s: TeamStats) => number) => {
      const vals: number[] = [];
      for (const r of results) vals.push(pick(r.stats.home), pick(r.stats.away));
      return vals.reduce((a, b) => a + b, 0) / (n * 2);
    };
    const goalValues: number[] = [];
    for (const r of results) goalValues.push(r.homeGoals, r.awayGoals);
    const meanGoals = goalValues.reduce((a, b) => a + b, 0) / goalValues.length;
    const meanShots = perTeam((s) => s.shots);
    const meanOnTarget = perTeam((s) => s.shotsOnTarget);
    const meanXg = perTeam((s) => s.xg);
    const meanSaves = perTeam((s) => s.saves);
    const meanPasses = perTeam((s) => s.passes);
    const meanPassPct = perTeam((s) => (s.passes ? (100 * s.passesCompleted) / s.passes : 0));
    const meanFouls = perTeam((s) => s.fouls);
    const meanTackles = perTeam((s) => s.tackles);
    const meanCorners = perTeam((s) => s.corners);
    const meanYellows = perTeam((s) => s.yellowCards);
    const meanPossession = perTeam((s) => s.possession);

    // Broad, football-like bands. Deliberately generous compared to the tight
    // tuning targets (see docs/MATCH_ENGINE.md + `npm run sim`) so ordinary
    // seed variance does not flake.
    expect(meanGoals).toBeGreaterThanOrEqual(0.5);
    expect(meanGoals).toBeLessThanOrEqual(2.8);
    expect(meanShots).toBeGreaterThanOrEqual(6);
    expect(meanShots).toBeLessThanOrEqual(17);
    expect(meanOnTarget).toBeGreaterThanOrEqual(2.5);
    expect(meanOnTarget).toBeLessThanOrEqual(9);
    expect(meanOnTarget).toBeLessThanOrEqual(meanShots);
    expect(meanXg).toBeGreaterThanOrEqual(0.6);
    expect(meanXg).toBeLessThanOrEqual(2.4);
    expect(meanSaves).toBeGreaterThanOrEqual(1.5);
    expect(meanSaves).toBeLessThanOrEqual(7);
    expect(meanPasses).toBeGreaterThanOrEqual(350);
    expect(meanPasses).toBeLessThanOrEqual(720);
    expect(meanPassPct).toBeGreaterThanOrEqual(68);
    expect(meanPassPct).toBeLessThanOrEqual(88);
    expect(meanFouls).toBeGreaterThanOrEqual(4);
    expect(meanFouls).toBeLessThanOrEqual(18);
    expect(meanTackles).toBeGreaterThanOrEqual(10);
    expect(meanTackles).toBeLessThanOrEqual(34);
    expect(meanCorners).toBeGreaterThanOrEqual(1.5);
    expect(meanCorners).toBeLessThanOrEqual(7.5);
    expect(meanYellows).toBeGreaterThanOrEqual(0.2);
    expect(meanYellows).toBeLessThanOrEqual(3.5);
    expect(meanPossession).toBeGreaterThanOrEqual(40);
    expect(meanPossession).toBeLessThanOrEqual(60);
    for (const total of results.map((r) => r.homeGoals + r.awayGoals)) {
      expect(total).toBeGreaterThanOrEqual(0);
      expect(total).toBeLessThanOrEqual(10);
    }
    // Overall conversion of on-target shots is football-like (well under 50%).
    const totalOnTarget = results.reduce((a, r) => a + r.stats.home.shotsOnTarget + r.stats.away.shotsOnTarget, 0);
    const totalSaves = results.reduce((a, r) => a + r.stats.home.saves + r.stats.away.saves, 0);
    const totalGoals = results.reduce((a, r) => a + r.homeGoals + r.awayGoals, 0);
    expect(totalOnTarget).toBeGreaterThan(0);
    expect(totalSaves).toBeGreaterThan(0);
    expect(totalGoals / Math.max(1, totalOnTarget)).toBeLessThanOrEqual(0.5);
  }, 40_000);

  it('a stronger side dominates a weaker side (strength separation)', () => {
    const strongHome = simulateFullMatch(
      buildFixture({ seed: 501, homeStrength: 86, awayStrength: 67, userSide: 'away' }).config,
    ).result;
    // The strong side out-creates the weak side.
    expect(strongHome.stats.home.xg).toBeGreaterThan(strongHome.stats.away.xg);
    expect(strongHome.stats.home.shots).toBeGreaterThanOrEqual(strongHome.stats.away.shots);
    expect(strongHome.stats.home.possession).toBeGreaterThan(strongHome.stats.away.possession);
    expect(strongHome.homeGoals).toBeGreaterThanOrEqual(strongHome.awayGoals);
  }, 30_000);
});

describe('match engine — substitutions', () => {
  it('supports user subs during play and at half-time, AI auto-subs, and rejects invalid ones', () => {
    const fx = buildFixture({ seed: 14, userSide: 'home' });
    const engine = createMatchEngine(fx.config);
    engine.step(20);
    let snap = engine.getSnapshot();
    expect(snap.phase).toBe('first_half');
    // Track the original starters so later substitutions take off different
    // players (a subbed-on player is allowed to be subbed off again, but this
    // test wants five distinct starters replaced).
    const starters = new Set(snap.players.filter((p) => p.team === 'home').map((p) => p.id));
    const out1 = snap.players.find((p) => p.team === 'home' && p.position !== 'GK' && starters.has(p.id))!;
    const in1 = snap.bench.home[0];
    const benchBefore = snap.bench.home.length;
    expect(engine.makeSubstitution('home', out1.id, in1)).toBe(true);
    snap = engine.getSnapshot();
    expect(snap.subsUsed.home).toBe(1);
    expect(snap.bench.home.length).toBe(benchBefore - 1);
    expect(snap.bench.home).not.toContain(in1);
    expect(snap.players.length).toBe(22);
    expect(snap.players.some((p) => p.id === in1)).toBe(true);
    expect(snap.players.some((p) => p.id === out1.id)).toBe(false);

    // Invalid substitutions: outgoing not on pitch / incoming not on bench /
    // wrong team / same player.
    expect(engine.makeSubstitution('home', snap.bench.home[0], snap.bench.home[1])).toBe(false);
    expect(engine.makeSubstitution('home', snap.players.find((p) => p.team === 'home')!.id, 'nope')).toBe(false);
    const awayOut = snap.players.find((p) => p.team === 'away' && p.position !== 'GK')!.id;
    expect(engine.makeSubstitution('home', awayOut, in1)).toBe(false);
    expect(engine.makeSubstitution('home', in1, in1)).toBe(false);

    // Drive to half-time, then substitute at the break.
    let guard = 0;
    while (engine.getSnapshot().phase !== 'halftime' && guard < 3000) {
      engine.step(1);
      guard++;
    }
    expect(engine.getSnapshot().phase).toBe('halftime');
    const ht = engine.getSnapshot();
    const out2 = ht.players.find((p) => p.team === 'home' && p.position !== 'GK' && starters.has(p.id) && p.id !== out1.id)!.id;
    const in2 = ht.bench.home[0];
    expect(in2).toBeTruthy();
    expect(engine.makeSubstitution('home', out2, in2)).toBe(true);
    engine.startSecondHalf();
    let second = engine.getSnapshot();
    expect(second.subsUsed.home).toBe(2);
    expect(second.players.some((p) => p.id === in2)).toBe(true);
    expect(second.players.some((p) => p.id === out2)).toBe(false);

    // Fill up to 5 substitutions (distinct original starters); the 6th is rejected.
    const takenOff = new Set<string>([out1.id, out2]);
    let used = second.subsUsed.home;
    while (used < 5) {
      second = engine.getSnapshot();
      const out = second.players.find(
        (p) => p.team === 'home' && p.position !== 'GK' && starters.has(p.id) && !takenOff.has(p.id),
      )!;
      const inn = second.bench.home[0];
      expect(engine.makeSubstitution('home', out.id, inn)).toBe(true);
      takenOff.add(out.id);
      used++;
    }
    second = engine.getSnapshot();
    expect(second.subsUsed.home).toBe(5);
    if (second.bench.home.length > 0) {
      const out = second.players.find(
        (p) => p.team === 'home' && p.position !== 'GK' && starters.has(p.id) && !takenOff.has(p.id),
      )!;
      expect(engine.makeSubstitution('home', out.id, second.bench.home[0])).toBe(false);
    }

    // Finish the match: AI makes 2–4 substitutions; unused bench players are
    // omitted from ratings/minutes; used subs have minutes + ratings.
    guard = 0;
    while (engine.getSnapshot().phase !== 'fulltime' && guard < 3000) {
      engine.step(2);
      guard++;
    }
    expect(engine.getSnapshot().phase).toBe('fulltime');
    const result = engine.getResult();
    const finalSnap = engine.getSnapshot();
    expect(finalSnap.subsUsed.away).toBeGreaterThanOrEqual(2);
    expect(finalSnap.subsUsed.away).toBeLessThanOrEqual(4);
    expect(finalSnap.bench.away.length).toBe(fx.awayBench.length - finalSnap.subsUsed.away);
    expect(finalSnap.subsUsed.home).toBe(5);
    // 5 of the 7 home bench players came on; the 2 unused ones are omitted from
    // ratings/minutes. Every used sub has minutes + a rating.
    const unusedHome = finalSnap.bench.home;
    const usedHome = fx.homeBench.filter((id) => !unusedHome.includes(id));
    expect(usedHome.length).toBe(5);
    for (const id of unusedHome) {
      expect(result.ratings.home[id]).toBeUndefined();
      expect(result.minutes.home[id]).toBeUndefined();
    }
    for (const id of usedHome) {
      expect(result.ratings.home[id]).toBeGreaterThanOrEqual(4);
      expect(result.minutes.home[id]).toBeGreaterThanOrEqual(1);
      expect(result.minutes.home[id]).toBeLessThanOrEqual(90);
    }
    const allRated = { ...result.ratings.home, ...result.ratings.away };
    expect(Object.keys(allRated).length).toBe(22 + finalSnap.subsUsed.home + finalSnap.subsUsed.away);
    for (const id of Object.keys(allRated)) {
      expect(allRated[id]).toBeGreaterThanOrEqual(4);
      expect(allRated[id]).toBeLessThanOrEqual(10);
    }
  }, 40_000);
});

describe('match engine — live tactics', () => {
  it('applies valid tactic changes, ignores invalid values and reflects them in the snapshot', () => {
    const engine = createMatchEngine(configFor({ seed: 15 }));
    engine.step(20);
    const before = engine.getSnapshot().tactics.home;
    engine.updateTactics('home', { mentality: 'attacking', pressing: 'high', tempo: 'fast' });
    const after = engine.getSnapshot().tactics.home;
    expect(after.mentality).toBe('attacking');
    expect(after.pressing).toBe('high');
    expect(after.tempo).toBe('fast');
    expect(after.width).toBe(before.width);
    // Invalid values are ignored (not partially applied).
    engine.updateTactics('home', { mentality: 'nonsense' as never, width: 'wide' });
    const after2 = engine.getSnapshot().tactics.home;
    expect(after2.mentality).toBe('attacking');
    expect(after2.width).toBe('wide');
    // The match keeps running normally after the change.
    engine.step(10);
    expect(engine.getSnapshot().phase).toBe('first_half');
    expect(Number.isFinite(engine.getSnapshot().ball.x)).toBe(true);
  }, 20_000);
});

describe('match engine — disciplinary & set-piece edge cases', () => {
  it('sends a player off for a second yellow: team plays with 10 men and stats/cards stay consistent', () => {
    const fx = buildFixture({ seed: 16, userSide: 'home' });
    const engine = createMatchEngine(fx.config);
    engine.step(5);
    // Internal hook: tests may inspect state to force a specific edge case.
    const state = (engine as unknown as { __state: import('../src/game/match/types').MatchState }).__state;
    expect(state.mode).toBe('play');
    const offender = state.onPitch.find((p) => p.team === 'home' && p.role === 'CB')!;
    const victim = state.onPitch.find((p) => p.team === 'away' && p.role === 'ST')!;
    // Book the offender once, then keep fouling until the second yellow.
    offender.yellowCount = 1;
    state.home.stats.yellowCards = 1;
    let sentOff = false;
    for (let i = 0; i < 150 && !sentOff; i++) {
      handleFoulRestart(state, { offenderId: offender.id, victimId: victim.id, x: 0, y: 0, slide: true });
      sentOff = offender.sentOff;
    }
    expect(sentOff).toBe(true);
    expect(offender.onPitch).toBe(false);
    expect(state.home.stats.redCards).toBe(1);
    const snap = engine.getSnapshot();
    expect(snap.players.length).toBe(21);
    expect(snap.players.filter((p) => p.team === 'home').length).toBe(10);
    expect(snap.players.filter((p) => p.team === 'away').length).toBe(11);
    const reds = snap.events.filter((e) => e.type === 'red_card' && e.team === 'home');
    expect(reds.length).toBe(1);
    expect(reds[0].playerId).toBe(offender.id);
    expect(reds[0].detail?.secondYellow).toBe(true);
    expect(reds[0].detail?.reason).toBe('second_yellow');

    // Play continues with 10 men without crashing; no further red for the team.
    for (let i = 0; i < 6; i++) engine.step(1);
    expect(engine.getSnapshot().players.filter((p) => p.team === 'home').length).toBe(10);
    expect(engine.getSnapshot().stats.home.redCards).toBe(1);
    expect(Number.isFinite(engine.getSnapshot().ball.x)).toBe(true);
  }, 20_000);

  it('awards a penalty for a foul in the box and resolves it with exactly one shot outcome', () => {
    const fx = buildFixture({ seed: 17, userSide: 'home' });
    const engine = createMatchEngine(fx.config);
    engine.step(5);
    const state = (engine as unknown as { __state: import('../src/game/match/types').MatchState }).__state;
    const offender = state.onPitch.find((p) => p.team === 'home' && p.role === 'CB')!;
    const victim = state.onPitch.find((p) => p.team === 'away' && p.role === 'ST')!;
    // Home defend the -x goal in the first half: put the foul inside their box.
    handleFoulRestart(state, { offenderId: offender.id, victimId: victim.id, x: -45, y: 0, slide: false });
    let snap = engine.getSnapshot();
    expect(snap.events.some((e) => e.type === 'foul' && e.detail?.penalty === true)).toBe(true);
    expect(snap.events.some((e) => e.type === 'penalty_awarded' && e.team === 'away')).toBe(true);
    expect(snap.restart?.type).toBe('penalty');
    expect(snap.restart?.team).toBe('away');
    // Let the penalty be taken and resolved (the shot itself flies after the
    // restart countdown ends).
    let guard = 0;
    while (engine.getSnapshot().restart?.type === 'penalty' && guard < 400) {
      engine.step(0.25);
      guard++;
    }
    for (let k = 0; k < 40; k++) {
      const ev = engine.getSnapshot().events;
      const pi = ev.findIndex((e) => e.type === 'penalty_awarded');
      const resolved = ev.slice(pi).some((e) => ['goal', 'save', 'shot_missed', 'shot_blocked'].includes(e.type));
      if (resolved) break;
      engine.step(0.25);
    }
    snap = engine.getSnapshot();
    const penIdx = snap.events.findIndex((e) => e.type === 'penalty_awarded');
    expect(penIdx).toBeGreaterThanOrEqual(0);
    const after = snap.events.slice(penIdx);
    expect(after.some((e) => e.type === 'shot' && e.detail?.penalty === true)).toBe(true);
    const outcomes = after.filter((e) => ['goal', 'save', 'shot_missed', 'shot_blocked'].includes(e.type));
    expect(outcomes.length).toBe(1);
    // The penalty is reflected in the stats; an on-target outcome (goal/save)
    // must be counted as a shot on target.
    const st = engine.getSnapshot().stats.away;
    expect(st.shots).toBeGreaterThanOrEqual(1);
    if (outcomes[0].type === 'goal' || outcomes[0].type === 'save') {
      expect(st.shotsOnTarget).toBeGreaterThanOrEqual(1);
    }
    // No further penalty pending.
    expect(engine.getSnapshot().restart?.type).not.toBe('penalty');
  }, 20_000);
});
