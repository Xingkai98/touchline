import type {
  CardRecord,
  Club,
  Fixture,
  GoalRecord,
  MatchResult,
  Player,
  Position,
  TeamSetup,
  TeamSide,
  TeamStats,
} from './types';
import { getFormation } from './formations';
import { clamp } from './format';
import { createRng, type Rng } from './rng';

/**
 * Fast, statistical simulation used for:
 *  - the other five fixtures in a matchday,
 *  - the user's "快速模拟" option.
 * The full 22-player engine is used for live user matches. This model is
 * calibrated to the same strength scale so tables stay coherent.
 */

const ATT_WEIGHT: Record<Position, number> = {
  GK: 0.02,
  CB: 0.08,
  LB: 0.28,
  RB: 0.28,
  DM: 0.22,
  CM: 0.45,
  AM: 0.72,
  LW: 0.8,
  RW: 0.8,
  ST: 1,
};

const MID_WEIGHT: Record<Position, number> = {
  GK: 0.04,
  CB: 0.26,
  LB: 0.46,
  RB: 0.46,
  DM: 0.86,
  CM: 1,
  AM: 0.9,
  LW: 0.56,
  RW: 0.56,
  ST: 0.32,
};

const DEF_WEIGHT: Record<Position, number> = {
  GK: 0.06,
  CB: 1,
  LB: 0.86,
  RB: 0.86,
  DM: 0.8,
  CM: 0.46,
  AM: 0.2,
  LW: 0.2,
  RW: 0.2,
  ST: 0.1,
};

const GOAL_WEIGHT: Record<Position, number> = {
  GK: 0,
  CB: 0.16,
  LB: 0.22,
  RB: 0.22,
  DM: 0.35,
  CM: 1,
  AM: 2.8,
  LW: 3.2,
  RW: 3.2,
  ST: 5,
};

const ASSIST_WEIGHT: Record<Position, number> = {
  GK: 0.05,
  CB: 0.25,
  LB: 0.9,
  RB: 0.9,
  DM: 0.7,
  CM: 2,
  AM: 3.2,
  LW: 2.8,
  RW: 2.8,
  ST: 1.4,
};

const YELLOW_WEIGHT: Record<Position, number> = {
  GK: 0.08,
  CB: 1.1,
  LB: 1,
  RB: 1,
  DM: 1.5,
  CM: 1.1,
  AM: 0.7,
  LW: 0.55,
  RW: 0.55,
  ST: 0.5,
};

function wavg(entries: { value: number; weight: number }[]): number {
  let s = 0;
  let w = 0;
  for (const e of entries) {
    s += e.value * e.weight;
    w += e.weight;
  }
  return w > 0 ? s / w : 0;
}

function poisson(lambda: number, rng: Rng): number {
  if (lambda <= 0) return 0;
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng.next();
  } while (p > L && k < 15);
  return k - 1;
}

interface TeamPower {
  att: number;
  mid: number;
  def: number;
  gk: number;
  overall: number;
  tempo: number;
  pressing: number;
  passing: string;
  mentality: string;
  starters: Player[];
  bench: Player[];
  setup: TeamSetup;
}

function getStarters(players: Record<string, Player>, setup: TeamSetup): Player[] {
  const formation = getFormation(setup.formation);
  const out: Player[] = [];
  for (const slot of formation.slots) {
    const p = players[setup.starters[slot.id]];
    if (p) out.push(p);
  }
  return out;
}

function getBenchPlayers(players: Record<string, Player>, setup: TeamSetup, starters: Player[]): Player[] {
  const ids = new Set(starters.map((p) => p.id));
  return setup.bench.map((id) => players[id]).filter((p): p is Player => !!p && !ids.has(p.id));
}

export function computeTeamPower(
  club: Club,
  setup: TeamSetup,
  players: Record<string, Player>,
): TeamPower {
  const starters = getStarters(players, setup);
  const bench = getBenchPlayers(players, setup, starters);
  const tactics = setup.tactics ?? club.tactics;

  const attrsAtt = wavg(
    starters.map((p) => ({
      weight: ATT_WEIGHT[p.position],
      value: p.attrs.shooting * 0.42 + p.attrs.dribbling * 0.24 + p.attrs.pace * 0.18 + p.attrs.passing * 0.16,
    })),
  );
  const attrsMid = wavg(
    starters.map((p) => ({
      weight: MID_WEIGHT[p.position],
      value: p.attrs.passing * 0.34 + p.attrs.vision * 0.26 + p.attrs.decisions * 0.18 + p.attrs.stamina * 0.12 + p.attrs.defending * 0.1,
    })),
  );
  const attrsDef = wavg(
    starters.map((p) => ({
      weight: DEF_WEIGHT[p.position],
      value: p.attrs.defending * 0.42 + p.attrs.physical * 0.2 + p.attrs.decisions * 0.15 + p.attrs.pace * 0.12 + p.attrs.teamwork * 0.11,
    })),
  );
  const gkPlayers = starters.filter((p) => p.position === 'GK');
  const gk = gkPlayers.length
    ? wavg(
        gkPlayers.map((p) => ({
          weight: 1,
          value: p.attrs.goalkeeping * 0.55 + p.attrs.decisions * 0.15 + p.attrs.composure * 0.15 + p.attrs.physical * 0.1 + p.attrs.passing * 0.05,
        })),
      )
    : 60;
  const overall = starters.length ? starters.reduce((s, p) => s + p.ovr, 0) / starters.length : 65;

  let att = overall * 0.52 + attrsAtt * 0.48;
  let mid = overall * 0.45 + attrsMid * 0.55;
  let def = overall * 0.48 + attrsDef * 0.52;
  let gkP = gk;

  // Condition & mood.
  const avgMorale = starters.length ? starters.reduce((s, p) => s + p.morale, 0) / starters.length : 70;
  const avgFitness = starters.length ? starters.reduce((s, p) => s + p.fitness, 0) / starters.length : 90;
  const condition = (avgMorale - 65) * 0.035 + (avgFitness - 82) * 0.05;
  att += condition;
  mid += condition;
  def += condition;

  // Tactical modifiers.
  const ment = tactics.mentality;
  const mentMod: Record<string, [number, number, number]> = {
    defensive: [-4, -1, 4.6],
    cautious: [-2, 0, 2.6],
    balanced: [0, 0, 0],
    positive: [2.6, 0.6, -2.4],
    attacking: [4.8, 1.2, -5.2],
  };
  const [mA, mM, mD] = mentMod[ment] ?? [0, 0, 0];
  att += mA;
  mid += mM;
  def += mD;

  const pressMod: Record<string, [number, number, number]> = {
    low: [-0.6, -0.4, 1.4],
    mid: [0, 0, 0],
    high: [1.4, 0.5, 0.4],
    ultra: [2.6, 1, 0],
  };
  const [pA, pM, pD] = pressMod[tactics.pressing] ?? [0, 0, 0];
  att += pA;
  mid += pM;
  def += pD;

  if (tactics.tempo === 'fast') {
    att += 1.2;
    def -= 0.5;
  } else if (tactics.tempo === 'slow') {
    att -= 0.7;
    mid += 0.8;
  }
  if (tactics.width === 'wide') {
    att += 0.8;
    mid -= 0.4;
  } else if (tactics.width === 'narrow') {
    mid += 0.8;
    def += 0.3;
  }
  if (tactics.line === 'high') {
    att += 0.7;
    def -= 1.1;
  } else if (tactics.line === 'deep') {
    att -= 0.6;
    def += 1.7;
  }
  if (tactics.passing === 'short') {
    mid += 1.1;
    att -= 0.4;
  } else if (tactics.passing === 'direct') {
    att += 0.9;
    mid -= 0.5;
  }

  // Goalkeeper quality also lifts the defence a little.
  def += (gkP - 72) * 0.12;

  return {
    att,
    mid,
    def,
    gk: gkP,
    overall,
    tempo: tactics.tempo === 'fast' ? 1 : tactics.tempo === 'slow' ? -1 : 0,
    pressing: tactics.pressing === 'ultra' ? 4 : tactics.pressing === 'high' ? 2 : tactics.pressing === 'low' ? -2 : 0,
    passing: tactics.passing,
    mentality: tactics.mentality,
    starters,
    bench,
    setup,
  };
}

function pickWeighted<T>(items: T[], weightOf: (item: T) => number, rng: Rng, exclude?: (item: T) => boolean): T | undefined {
  const pool = exclude ? items.filter((x) => !exclude(x)) : items;
  if (!pool.length) return undefined;
  const weights = pool.map((x) => Math.max(0.001, weightOf(x)));
  const total = weights.reduce((s, w) => s + w, 0);
  let roll = rng.next() * total;
  for (let i = 0; i < pool.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

export interface QuickSimInput {
  fixture: Fixture;
  homeClub: Club;
  awayClub: Club;
  homeSetup: TeamSetup;
  awaySetup: TeamSetup;
  players: Record<string, Player>;
  seed: number | string;
}

export function simulateQuickMatch(input: QuickSimInput): MatchResult {
  const { fixture, homeClub, awayClub, homeSetup, awaySetup, players } = input;
  const rng = createRng(`${input.seed}:${fixture.id}`);
  const home = computeTeamPower(homeClub, homeSetup, players);
  const away = computeTeamPower(awayClub, awaySetup, players);

  // Expected goals from attack/defence/midfield edges plus a modest home boost.
  const homeEdge = (home.att - away.def) * 0.8 + (home.mid - away.mid) * 0.45 + 1.7;
  const awayEdge = (away.att - home.def) * 0.8 + (away.mid - home.mid) * 0.45;
  const xgHome = clamp(1.24 * Math.exp(homeEdge * 0.064), 0.2, 3.55);
  const xgAway = clamp(0.94 * Math.exp(awayEdge * 0.064), 0.14, 2.95);

  const homeGoals = Math.min(8, poisson(xgHome, rng));
  const awayGoals = Math.min(8, poisson(xgAway, rng));

  const scorers: GoalRecord[] = [];
  const cards: CardRecord[] = [];

  const homeScorerPool = home.starters.length ? home.starters : [];
  const awayScorerPool = away.starters.length ? away.starters : [];

  const addGoals = (side: TeamSide, count: number, pool: Player[], goalXg: number, opponentXg: number) => {
    for (let i = 0; i < count; i++) {
      const scorer = pickWeighted(
        pool,
        (p) => GOAL_WEIGHT[p.position] * (0.55 + p.attrs.shooting / 110) * (0.7 + p.attrs.composure / 180),
        rng,
      );
      if (!scorer) continue;
      const assist = rng.chance(0.72)
        ? pickWeighted(
            pool,
            (p) => ASSIST_WEIGHT[p.position] * (0.45 + p.attrs.passing / 120) * (0.6 + p.attrs.vision / 160),
            rng,
            (p) => p.id === scorer.id,
          )
        : undefined;
      const penalty = rng.chance(0.075);
      const minute = rng.int(3, 90);
      scorers.push({
        team: side,
        playerId: scorer.id,
        playerName: scorer.name,
        minute,
        assistPlayerId: penalty ? undefined : assist?.id,
        assistPlayerName: penalty ? undefined : assist?.name,
        penalty,
      });
    }
    void goalXg;
    void opponentXg;
  };
  addGoals('home', homeGoals, homeScorerPool, xgHome, xgAway);
  addGoals('away', awayGoals, awayScorerPool, xgAway, xgHome);
  scorers.sort((a, b) => a.minute - b.minute);

  // Cards: yellows driven by fouls/pressing, rare straight reds.
  const addCards = (side: TeamSide, pool: Player[], pressing: number, baseFouls: number) => {
    const yellowCount = Math.min(4, poisson(baseFouls * 0.135 + (pressing > 0 ? 0.35 : 0), rng));
    const seen = new Set<string>();
    for (let i = 0; i < yellowCount; i++) {
      const p = pickWeighted(
        pool,
        (x) => YELLOW_WEIGHT[x.position] * (0.6 + x.attrs.aggression / 140),
        rng,
        (x) => seen.has(x.id),
      );
      if (!p) continue;
      seen.add(p.id);
      cards.push({ team: side, playerId: p.id, playerName: p.name, minute: rng.int(12, 90), color: 'yellow' });
    }
    if (rng.chance(0.045)) {
      const p = pickWeighted(
        pool,
        (x) => YELLOW_WEIGHT[x.position] * (0.4 + x.attrs.aggression / 160),
        rng,
        (x) => seen.has(x.id),
      );
      if (p) {
        cards.push({ team: side, playerId: p.id, playerName: p.name, minute: rng.int(35, 90), color: 'red' });
      }
    }
  };
  const homeFouls = clamp(Math.round(10.5 + home.pressing * 0.9 + (home.mentality === 'attacking' ? 1.5 : 0) + rng.range(-2, 2.5)), 4, 22);
  const awayFouls = clamp(Math.round(10.5 + away.pressing * 0.9 + (away.mentality === 'attacking' ? 1.5 : 0) + rng.range(-2, 2.5)), 4, 22);
  addCards('home', homeScorerPool, home.pressing, homeFouls);
  addCards('away', awayScorerPool, away.pressing, awayFouls);
  cards.sort((a, b) => a.minute - b.minute);

  // Shots / on target / saves.
  const homeSavesByAway = Math.round(clamp(xgHome * 1.55 + rng.range(-0.9, 1.1), 0, 8));
  const awaySavesByHome = Math.round(clamp(xgAway * 1.55 + rng.range(-0.9, 1.1), 0, 8));
  const homeOnTarget = Math.max(homeGoals, Math.min(12, homeGoals + homeSavesByAway + (rng.chance(0.22) ? 1 : 0)));
  const awayOnTarget = Math.max(awayGoals, Math.min(11, awayGoals + awaySavesByHome + (rng.chance(0.22) ? 1 : 0)));
  const homeShots = Math.max(homeOnTarget + 1, Math.round(8 + xgHome * 3.0 + rng.range(0, 4.5)));
  const awayShots = Math.max(awayOnTarget + 1, Math.round(7 + xgAway * 3.0 + rng.range(0, 4.5)));

  // Possession, passing, tackles, corners, offsides.
  const stylePossHome = home.passing === 'short' ? 3 : home.passing === 'direct' ? -2 : 0;
  const stylePossAway = away.passing === 'short' ? 3 : away.passing === 'direct' ? -2 : 0;
  const possHome = clamp(
    Math.round(50 + (home.mid - away.mid) * 1.15 + (stylePossHome - stylePossAway) + (home.tempo - away.tempo) * 0.8 + rng.range(-3.5, 3.5)),
    32,
    68,
  );
  const possAway = 100 - possHome;

  const passBase = (poss: number, tempo: number): number =>
    Math.round((290 + poss * 3.6) * (tempo > 0 ? 0.9 : tempo < 0 ? 1.1 : 1) + rng.range(-20, 20));
  const accBase = (mid: number, passing: string): number =>
    clamp(Math.round(78.5 + (mid - 75) * 0.34 + (passing === 'short' ? 3.5 : passing === 'direct' ? -3 : 0) + rng.range(-2, 2)), 66, 93);
  const homePasses = passBase(possHome, home.tempo);
  const awayPasses = passBase(possAway, away.tempo);
  const homeAcc = accBase(home.mid, home.passing);
  const awayAcc = accBase(away.mid, away.passing);
  const homeTackles = clamp(Math.round(14 + home.pressing * 2.1 + (possAway - 50) * 0.18 + rng.range(-2, 4)), 6, 34);
  const awayTackles = clamp(Math.round(14 + away.pressing * 2.1 + (possHome - 50) * 0.18 + rng.range(-2, 4)), 6, 34);
  const homeCorners = clamp(Math.round(3 + xgHome * 1.25 + rng.range(0, 2.2)), 1, 10);
  const awayCorners = clamp(Math.round(2.5 + xgAway * 1.25 + rng.range(0, 2.2)), 0, 10);
  const homeOffsides = rng.int(0, 3);
  const awayOffsides = rng.int(0, 3);

  const yellowHome = cards.filter((c) => c.team === 'home' && c.color === 'yellow').length;
  const yellowAway = cards.filter((c) => c.team === 'away' && c.color === 'yellow').length;
  const redHome = cards.filter((c) => c.team === 'home' && c.color === 'red').length;
  const redAway = cards.filter((c) => c.team === 'away' && c.color === 'red').length;

  const homeStats: TeamStats = {
    possession: possHome,
    shots: homeShots,
    shotsOnTarget: homeOnTarget,
    xg: Math.round(xgHome * 100) / 100,
    passes: homePasses,
    passesCompleted: Math.round((homePasses * homeAcc) / 100),
    tackles: homeTackles,
    interceptions: clamp(Math.round(9 + (possAway - 50) * 0.22 + rng.range(-2, 3)), 4, 24),
    fouls: homeFouls,
    corners: homeCorners,
    offsides: homeOffsides,
    yellowCards: yellowHome,
    redCards: redHome,
    saves: awaySavesByHome,
  };
  const awayStats: TeamStats = {
    possession: possAway,
    shots: awayShots,
    shotsOnTarget: awayOnTarget,
    xg: Math.round(xgAway * 100) / 100,
    passes: awayPasses,
    passesCompleted: Math.round((awayPasses * awayAcc) / 100),
    tackles: awayTackles,
    interceptions: clamp(Math.round(9 + (possHome - 50) * 0.22 + rng.range(-2, 3)), 4, 24),
    fouls: awayFouls,
    corners: awayCorners,
    offsides: awayOffsides,
    yellowCards: yellowAway,
    redCards: redAway,
    saves: homeSavesByAway,
  };

  // Ratings + minutes (with 2–4 subs per side).
  const ratings: MatchResult['ratings'] = { home: {}, away: {} };
  const minutes: MatchResult['minutes'] = { home: {}, away: {} };

  const buildTeamRatings = (
    side: TeamSide,
    team: TeamPower,
    goalsFor: number,
    goalsAgainst: number,
    stats: TeamStats,
    oppStats: TeamStats,
    cardList: CardRecord[],
  ) => {
    const resultAdj = goalsFor > goalsAgainst ? 0.42 : goalsFor === goalsAgainst ? 0 : -0.38;
    const cleanSheet = goalsAgainst === 0;
    const used = new Set<string>();
    for (const p of team.starters) {
      used.add(p.id);
      let r = 6.35 + resultAdj + (p.ovr - 74) * 0.014 + rng.gauss(0, 0.34);
      const g = scorers.filter((s) => s.playerId === p.id).length;
      const a = scorers.filter((s) => s.assistPlayerId === p.id).length;
      r += g * 0.95 + a * 0.48;
      if (cleanSheet && (p.position === 'GK' || p.position === 'CB' || p.position === 'LB' || p.position === 'RB')) r += 0.42;
      if (p.position === 'GK') r += Math.min(0.8, stats.saves * 0.1) - Math.max(0, goalsAgainst - 1) * 0.16;
      r -= cardList.filter((c) => c.playerId === p.id && c.color === 'yellow').length * 0.35;
      r -= cardList.filter((c) => c.playerId === p.id && c.color === 'red').length * 1.2;
      ratings[side][p.id] = Math.round(clamp(r, 4.6, 9.9) * 10) / 10;
      minutes[side][p.id] = 90;
    }

    // Substitutions: 2–4 bench players, mostly non-GK.
    const availableBench = team.bench.filter((p) => p.position !== 'GK');
    const subsCount = Math.min(availableBench.length, rng.int(2, 4));
    const outCandidates = team.starters
      .filter((p) => p.position !== 'GK')
      .map((p) => ({ p, score: ratings[side][p.id] - p.fitness * 0.012 + rng.range(-0.7, 0.7) }))
      .sort((a, b) => a.score - b.score)
      .slice(0, subsCount);
    const chosenBench = rng.shuffle(availableBench).slice(0, subsCount);
    for (let i = 0; i < outCandidates.length; i++) {
      const outP = outCandidates[i].p;
      const inP = chosenBench[i];
      if (!inP) continue;
      const outMin = rng.int(58, 82);
      minutes[side][outP.id] = outMin;
      minutes[side][inP.id] = 90 - outMin;
      used.add(inP.id);
      let r = 6.25 + resultAdj * 0.6 + rng.gauss(0, 0.45);
      if (goalsAgainst === 0 && (inP.position === 'CB' || inP.position === 'LB' || inP.position === 'RB')) r += 0.25;
      ratings[side][inP.id] = Math.round(clamp(r, 4.7, 9.5) * 10) / 10;
    }
    void used;
    void oppStats;
    void goalsFor;
  };

  buildTeamRatings('home', home, homeGoals, awayGoals, homeStats, awayStats, cards.filter((c) => c.team === 'home'));
  buildTeamRatings('away', away, awayGoals, homeGoals, awayStats, homeStats, cards.filter((c) => c.team === 'away'));

  const attendanceBase = homeClub.capacity * clamp(0.68 + (homeClub.fanMood - 50) / 260 + (homeClub.reputation - 3) * 0.035, 0.55, 0.98);
  const attendance = Math.round((attendanceBase * rng.range(0.93, 1.0)) / 100) * 100;

  return {
    fixtureId: fixture.id,
    round: fixture.round,
    homeId: fixture.homeId,
    awayId: fixture.awayId,
    homeGoals,
    awayGoals,
    stats: { home: homeStats, away: awayStats },
    scorers,
    cards,
    ratings,
    minutes,
    attendance,
    engine: 'quick',
  };
}
