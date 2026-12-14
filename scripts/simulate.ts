/**
 * TOUCHLINE match-engine batch simulator (`npm run sim`).
 *
 * Runs full 90' matches headlessly and prints:
 *   1. aggregate per-team-per-match metrics over real world fixtures
 *      (createWorld + buildMatchConfig from the game data layer),
 *   2. strength separation (86 vs 67) home & away,
 *   3. tactic effects (attacking/high press vs defensive/low block).
 *
 * Everything is deterministic for a fixed set of seeds. No UI/browser code
 * is touched: this only imports the pure engine and the data fixtures.
 *
 * Usage: npx tsx scripts/simulate.ts [--quick]
 */
import { createWorld } from '../src/game/world';
import { buildMatchConfig } from '../src/game/matchConfig';
import { simulateFullMatch } from '../src/game/match/engine';
import { buildFixture } from '../tests/engine-helpers';
import type { MatchConfig, TeamStats } from '../src/game/types';

const QUICK = process.argv.includes('--quick');

interface MatchOutcome {
  label: string;
  home: string;
  away: string;
  homeGoals: number;
  awayGoals: number;
  ms: number;
  homeStats: TeamStats;
  awayStats: TeamStats;
  homePossession: number;
  awayPossession: number;
  homeXg: number;
  awayXg: number;
}

function run(label: string, config: MatchConfig): MatchOutcome {
  const t0 = performance.now();
  const { result } = simulateFullMatch(config);
  const ms = performance.now() - t0;
  return {
    label,
    home: config.homeClub.name,
    away: config.awayClub.name,
    homeGoals: result.homeGoals,
    awayGoals: result.awayGoals,
    ms,
    homeStats: result.stats.home,
    awayStats: result.stats.away,
    homePossession: result.stats.home.possession,
    awayPossession: result.stats.away.possession,
    homeXg: result.stats.home.xg,
    awayXg: result.stats.away.xg,
  };
}

function mean(nums: number[]): number {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
}
function sd(nums: number[]): number {
  if (nums.length < 2) return 0;
  const m = mean(nums);
  return Math.sqrt(nums.reduce((a, b) => a + (b - m) ** 2, 0) / (nums.length - 1));
}
function f(n: number, digits = 2): string {
  return n.toFixed(digits);
}
function pad(s: string | number, w: number): string {
  const t = String(s);
  return t.length >= w ? t : t + ' '.repeat(w - t.length);
}
function lpad(s: string | number, w: number): string {
  const t = String(s);
  return t.length >= w ? t : ' '.repeat(w - t.length) + t;
}

function perTeam(o: MatchOutcome, side: 'home' | 'away', prev: MatchOutcome | null): TeamStats {
  return side === 'home' ? o.homeStats : o.awayStats;
}

function aggregate(outcomes: MatchOutcome[]): void {
  const sides: Array<{ side: 'home' | 'away'; label: string }> = [
    { side: 'home', label: 'home' },
    { side: 'away', label: 'away' },
  ];
  const rows: Array<[string, (t: TeamStats) => number, (t: TeamStats) => string]> = [
    ['goals', (t) => 0, () => ''],
  ];
  void rows;
  for (const { side, label } of sides) {
    const stats = outcomes.map((o) => perTeam(o, side, null));
    const goals = outcomes.map((o) => (side === 'home' ? o.homeGoals : o.awayGoals));
    const cols: Array<[string, number[], (t: TeamStats) => number, boolean]> = [
      ['goals', goals, () => 0, true],
      ['shots', stats.map((s) => s.shots), (s) => s.shots, false],
      ['on target', stats.map((s) => s.shotsOnTarget), (s) => s.shotsOnTarget, false],
      ['xG', stats.map((s) => s.xg), (s) => s.xg, false],
      ['saves', stats.map((s) => s.saves), (s) => s.saves, false],
      ['passes', stats.map((s) => s.passes), (s) => s.passes, false],
      ['pass %', stats.map((s) => (s.passes ? (100 * s.passesCompleted) / s.passes : 0)), (s) => (s.passes ? (100 * s.passesCompleted) / s.passes : 0), false],
      ['tackles', stats.map((s) => s.tackles), (s) => s.tackles, false],
      ['fouls', stats.map((s) => s.fouls), (s) => s.fouls, false],
      ['corners', stats.map((s) => s.corners), (s) => s.corners, false],
      ['offsides', stats.map((s) => s.offsides), (s) => s.offsides, false],
      ['yellows', stats.map((s) => s.yellowCards), (s) => s.yellowCards, false],
      ['reds', stats.map((s) => s.redCards), (s) => s.redCards, false],
      ['possession %', stats.map((s) => s.possession), (s) => s.possession, false],
    ];
    console.log(`  ${label}:`);
    for (const [name, values, , isGoals] of cols) {
      if (isGoals) {
        console.log(`    ${pad(name, 12)} mean ${lpad(f(mean(values)), 6)}  sd ${f(sd(values))}  range ${Math.min(...values)}-${Math.max(...values)}`);
      } else {
        const digits = name === 'xG' || name === 'possession %' ? 2 : name === 'pass %' ? 1 : 1;
        console.log(`    ${pad(name, 12)} mean ${lpad(f(mean(values), digits), 6)}  sd ${f(sd(values), digits)}  range ${f(Math.min(...values), digits)}-${f(Math.max(...values), digits)}`);
      }
    }
  }
}

function fmtResult(o: MatchOutcome): string {
  return `${o.label}: ${o.home} ${o.homeGoals}-${o.awayGoals} ${o.away}  (xG ${f(o.homeXg)}-${f(o.awayXg)}, poss ${o.homePossession}/${o.awayPossession}, ${Math.round(o.ms)}ms)`;
}

async function main(): Promise<void> {
  const all: MatchOutcome[] = [];
  const tStart = performance.now();

  // ── 1. Real world fixtures ────────────────────────────────────────────────
  console.log('== TOUCHLINE match engine simulation ==\n');
  console.log('1) World fixtures (createWorld + buildMatchConfig, user club 上海远洋)');
  const worldSeeds = QUICK ? [2027] : [2027, 2028];
  const perWorld = QUICK ? 3 : 4;
  for (const ws of worldSeeds) {
    const world = createWorld('shv', '林澈', ws);
    const fixtures = world.fixtures.slice(0, perWorld);
    for (let i = 0; i < fixtures.length; i++) {
      const fixture = fixtures[i];
      const config = buildMatchConfig(world, fixture.id);
      const out = run(`W${ws}#${i + 1}`, config);
      all.push(out);
      console.log('   ' + fmtResult(out));
    }
  }
  console.log('');
  console.log('   Aggregate (per team per match):');
  aggregate(all);

  // ── 2. Strength separation ────────────────────────────────────────────────
  console.log('\n2) Strength separation (86 vs 67, same formation/tactics, 3 matches each way)');
  const strength: MatchOutcome[] = [];
  const nStrength = QUICK ? 2 : 3;
  for (let i = 0; i < nStrength; i++) {
    const strongHomeCfg = buildFixture({
      seed: 500 + i,
      homeStrength: 86,
      awayStrength: 67,
      userSide: 'away',
      homeName: '强队(主)',
      awayName: '弱队(客)',
    }).config;
    const outHome = run(`S-home#${i + 1}`, strongHomeCfg);
    strength.push(outHome);
    console.log('   ' + fmtResult(outHome));

    const strongAwayCfg = buildFixture({
      seed: 600 + i,
      homeStrength: 67,
      awayStrength: 86,
      userSide: 'home',
      homeName: '弱队(主)',
      awayName: '强队(客)',
    }).config;
    const outAway = run(`S-away#${i + 1}`, strongAwayCfg);
    strength.push(outAway);
    console.log('   ' + fmtResult(outAway));
  }
  {
    const strongGoals: number[] = [];
    const weakGoals: number[] = [];
    const strongWins = { wins: 0, draws: 0, losses: 0 };
    for (const o of strength) {
      const strongIsHome = o.home === '强队(主)';
      const sg = strongIsHome ? o.homeGoals : o.awayGoals;
      const wg = strongIsHome ? o.awayGoals : o.homeGoals;
      strongGoals.push(sg);
      weakGoals.push(wg);
      if (sg > wg) strongWins.wins++;
      else if (sg === wg) strongWins.draws++;
      else strongWins.losses++;
      const sXg = strongIsHome ? o.homeXg : o.awayXg;
      const wXg = strongIsHome ? o.awayXg : o.homeXg;
      const sShots = strongIsHome ? o.homeStats.shots : o.awayStats.shots;
      const wShots = strongIsHome ? o.awayStats.shots : o.homeStats.shots;
      const sPoss = strongIsHome ? o.homePossession : o.awayPossession;
      void sXg;
      void wXg;
      void sShots;
      void wShots;
      void sPoss;
    }
    const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
    console.log(
      `   Strong: ${strongWins.wins}W ${strongWins.draws}D ${strongWins.losses}L, goals ${avg(strongGoals).toFixed(2)} vs ${avg(weakGoals).toFixed(2)} per match`,
    );
    let sShots = 0;
    let wShots = 0;
    let sXg = 0;
    let wXg = 0;
    let sPoss = 0;
    for (const o of strength) {
      const strongIsHome = o.home === '强队(主)';
      sShots += strongIsHome ? o.homeStats.shots : o.awayStats.shots;
      wShots += strongIsHome ? o.awayStats.shots : o.homeStats.shots;
      sXg += strongIsHome ? o.homeXg : o.awayXg;
      wXg += strongIsHome ? o.awayXg : o.homeXg;
      sPoss += strongIsHome ? o.homePossession : o.awayPossession;
    }
    const n = strength.length;
    console.log(
      `   Strong average: shots ${(sShots / n).toFixed(1)}, xG ${(sXg / n).toFixed(2)}, possession ${(sPoss / n).toFixed(1)}% | Weak: shots ${(wShots / n).toFixed(1)}, xG ${(wXg / n).toFixed(2)}`,
    );
    all.push(...strength);
  }

  // ── 3. Tactic effects ─────────────────────────────────────────────────────
  console.log('\n3) Tactic effects (same squads 78 vs 78): attacking/high press vs defensive/low block');
  const tactics: MatchOutcome[] = [];
  const nTactics = QUICK ? 2 : 3;
  for (let i = 0; i < nTactics; i++) {
    const cfg = buildFixture({
      seed: 700 + i,
      homeStrength: 78,
      awayStrength: 78,
      userSide: 'home',
      homeName: '强攻高压(主)',
      awayName: '防反低位(客)',
      homeTactics: { mentality: 'attacking', pressing: 'ultra', tempo: 'fast', line: 'high', passing: 'mixed', width: 'wide' },
      awayTactics: { mentality: 'defensive', pressing: 'low', tempo: 'slow', line: 'deep', passing: 'direct', width: 'narrow' },
    }).config;
    const out = run(`T#${i + 1}`, cfg);
    tactics.push(out);
    all.push(out);
    console.log('   ' + fmtResult(out));
  }
  {
    const n = tactics.length;
    const sum = (pick: (o: MatchOutcome) => number) => tactics.reduce((a, o) => a + pick(o), 0) / n;
    console.log(
      `   Aggressive home: goals ${sum((o) => o.homeGoals).toFixed(2)}, shots ${sum((o) => o.homeStats.shots).toFixed(1)}, xG ${sum((o) => o.homeXg).toFixed(2)}, possession ${sum((o) => o.homePossession).toFixed(1)}%, tackles ${sum((o) => o.homeStats.tackles).toFixed(1)}, fouls ${sum((o) => o.homeStats.fouls).toFixed(1)}`,
    );
    console.log(
      `   Low-block away: goals ${sum((o) => o.awayGoals).toFixed(2)}, shots ${sum((o) => o.awayStats.shots).toFixed(1)}, xG ${sum((o) => o.awayXg).toFixed(2)}, possession ${sum((o) => o.awayPossession).toFixed(1)}%, tackles ${sum((o) => o.awayStats.tackles).toFixed(1)}, fouls ${sum((o) => o.awayStats.fouls).toFixed(1)}`,
    );
  }

  // ── 4. Totals ─────────────────────────────────────────────────────────────
  const totalMs = performance.now() - tStart;
  const runs = all.length;
  console.log(`\nTotal: ${runs} matches in ${(totalMs / 1000).toFixed(1)}s (${Math.round(totalMs / Math.max(1, runs))}ms avg per match, including setup).`);
  const allGoals = all.map((o) => o.homeGoals + o.awayGoals);
  console.log(
    `Goals per match: mean ${mean(allGoals).toFixed(2)} (range ${Math.min(...allGoals)}-${Math.max(...allGoals)}); draws ${all.filter((o) => o.homeGoals === o.awayGoals).length}/${runs}.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
