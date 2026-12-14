import type {
  AttrKey,
  CardRecord,
  Club,
  Fixture,
  InboxMessage,
  InboxTag,
  MatchResult,
  MatchdayReport,
  Player,
  SeasonRecord,
  TeamSide,
  TrainingReport,
  World,
} from './types';
import {
  ATTR_KEYS,
  BENCH_SIZE,
  FREE_AGENT_CLUB_ID,
  POSITION_LABELS,
  TRAINING_FOCUS_LABELS,
  TRAINING_FOCUS_OPTIONS,
  TRAINING_INTENSITY_LABELS,
  TRAINING_INTENSITY_OPTIONS,
} from './constants';
import { getFormation } from './formations';
import { addDays, clamp, formatDate, formatEventMinute } from './format';
import { simulateQuickMatch } from './quickSim';
import { calcOverall } from './rating';
import { createRng } from './rng';
import {
  getSeasonReview,
  getTable,
  getTopScorers,
  getUserClub,
  getUserFixture,
  getUserPosition,
  getUserSquad,
  getTeamStrength,
  type SeasonReview,
} from './selectors';
import { autoPickSetup, isPlayerAvailable, repairSetup } from './tactics';

export const SEASON_START_DATE = '2027-02-20';
export const PRESEASON_DATE = '2027-02-14';

// ─────────────────────────────────────────────────────────────────────────────
// Fixture generation (double round-robin via the circle method)
// ─────────────────────────────────────────────────────────────────────────────

export function createFixtures(
  clubIds: string[],
  seed: number | string,
  startDate: string = SEASON_START_DATE,
): Fixture[] {
  const rng = createRng(`fixtures:${seed}`);
  const ids = rng.shuffle(clubIds);
  const n = ids.length;
  if (n < 2 || n % 2 !== 0) throw new Error('createFixtures requires an even number of clubs');
  const half = n - 1;
  const firstHalf: { round: number; homeId: string; awayId: string }[] = [];
  let arr = ids.slice();

  for (let r = 0; r < half; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i];
      const b = arr[n - 1 - i];
      let homeId: string;
      let awayId: string;
      if (i === 0) {
        if (r % 2 === 0) {
          homeId = a;
          awayId = b;
        } else {
          homeId = b;
          awayId = a;
        }
      } else if ((r + i) % 2 === 0) {
        homeId = a;
        awayId = b;
      } else {
        homeId = b;
        awayId = a;
      }
      firstHalf.push({ round: r, homeId, awayId });
    }
    const fixed = arr[0];
    const rest = arr.slice(1);
    rest.unshift(rest.pop() as string);
    arr = [fixed, ...rest];
  }

  const fixtures: Fixture[] = [];
  for (const f of firstHalf) {
    fixtures.push({
      id: `r${f.round + 1}-${f.homeId}-${f.awayId}`,
      round: f.round,
      date: addDays(startDate, f.round * 7),
      homeId: f.homeId,
      awayId: f.awayId,
    });
  }
  for (const f of firstHalf) {
    const round = f.round + half;
    fixtures.push({
      id: `r${round + 1}-${f.awayId}-${f.homeId}`,
      round,
      date: addDays(startDate, round * 7),
      homeId: f.awayId,
      awayId: f.homeId,
    });
  }
  return fixtures.sort((a, b) => a.round - b.round || a.id.localeCompare(b.id));
}

// ─────────────────────────────────────────────────────────────────────────────
// Quick simulations
// ─────────────────────────────────────────────────────────────────────────────

function getSetupForSim(world: World, clubId: string) {
  const setup = world.setups[clubId];
  if (setup && Object.keys(setup.starters ?? {}).length === 11) return setup;
  return autoPickSetup(world, clubId, world.clubs[clubId]?.formation, world.clubs[clubId]?.tactics);
}

export function simulateUserQuick(world: World, fixture: Fixture): MatchResult {
  const homeClub = world.clubs[fixture.homeId];
  const awayClub = world.clubs[fixture.awayId];
  return simulateQuickMatch({
    fixture,
    homeClub,
    awayClub,
    homeSetup: getSetupForSim(world, fixture.homeId),
    awaySetup: getSetupForSim(world, fixture.awayId),
    players: world.players,
    seed: `${world.seed}:${world.season}`,
  });
}

export function simulateOtherFixtures(world: World, round: number, excludeFixtureId?: string): MatchResult[] {
  const fixtures = world.fixtures.filter((f) => f.round === round && f.id !== excludeFixtureId && !f.result);
  return fixtures.map((fixture) =>
    simulateQuickMatch({
      fixture,
      homeClub: world.clubs[fixture.homeId],
      awayClub: world.clubs[fixture.awayId],
      homeSetup: getSetupForSim(world, fixture.homeId),
      awaySetup: getSetupForSim(world, fixture.awayId),
      players: world.players,
      seed: `${world.seed}:${world.season}`,
    }),
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Inbox helpers
// ─────────────────────────────────────────────────────────────────────────────

function pushInbox(
  world: World,
  msg: Omit<InboxMessage, 'id' | 'read'>,
  newIds: string[],
): InboxMessage {
  const id = `msg-${world.inbox.length + 1}-${msg.round ?? 'x'}-${msg.tag}`;
  const full: InboxMessage = { ...msg, id, read: false };
  world.inbox.unshift(full);
  newIds.push(id);
  return full;
}

// ─────────────────────────────────────────────────────────────────────────────
// Matchday processing
// ─────────────────────────────────────────────────────────────────────────────

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function resultForSide(result: MatchResult, side: TeamSide): { gf: number; ga: number; oppId: string } {
  return side === 'home'
    ? { gf: result.homeGoals, ga: result.awayGoals, oppId: result.awayId }
    : { gf: result.awayGoals, ga: result.homeGoals, oppId: result.homeId };
}

function updateClubMood(club: Club, gf: number, ga: number, opp: Club | undefined): void {
  const win = gf > ga;
  const draw = gf === ga;
  // Positive repDiff = opponent is stronger. Losing to a stronger side is expected;
  // dropping points against a weaker side costs more.
  const repDiff = (opp?.reputation ?? 3) - club.reputation;
  let boardDelta = win ? 4.8 : draw ? 0.4 : -5.2;
  boardDelta += repDiff * (win ? 1.15 : draw ? 0.75 : 1.55);
  if (win && gf - ga >= 3) boardDelta += 1.1;
  if (!win && ga - gf >= 3) boardDelta -= 1.4;
  // Lower-expectation clubs get a little more patience from the board.
  if (club.targetRank >= 10) boardDelta += win ? 0.6 : draw ? 0.5 : 0.9;
  club.boardConfidence = clamp(round1(club.boardConfidence + boardDelta), 5, 99);
  let fanDelta = win ? 7.5 + Math.min(4, (gf - ga) * 1.4) : draw ? 1 : -8.2 - Math.min(4, (ga - gf) * 1.2);
  fanDelta += repDiff * 1.8;
  if (club.targetRank >= 10 && !win) fanDelta += 1.2;
  club.fanMood = clamp(round1(club.fanMood + fanDelta), 5, 99);
}

function processTeamPlayers(world: World, result: MatchResult, side: TeamSide, rng: ReturnType<typeof createRng>): void {
  const clubId = side === 'home' ? result.homeId : result.awayId;
  const squad = Object.values(world.players).filter((p) => p.clubId === clubId);
  const { gf, ga } = resultForSide(result, side);
  const win = gf > ga;
  const draw = gf === ga;
  const played = new Set<string>(Object.keys(result.minutes[side] ?? {}));
  const teamStats = result.stats[side];
  const matchYellowByPlayer = new Map<string, number>();
  const matchRedByPlayer = new Map<string, number>();

  for (const c of result.cards ?? []) {
    if (c.team !== side) continue;
    if (c.color === 'yellow') matchYellowByPlayer.set(c.playerId, (matchYellowByPlayer.get(c.playerId) ?? 0) + 1);
    else matchRedByPlayer.set(c.playerId, (matchRedByPlayer.get(c.playerId) ?? 0) + 1);
  }

  // Primary goalkeeper (for saves/clean sheet credit).
  let primaryGkId: string | undefined;
  let primaryGkMinutes = -1;
  for (const [pid, mins] of Object.entries(result.minutes[side] ?? {})) {
    const p = world.players[pid];
    if (p && p.position === 'GK' && mins > primaryGkMinutes) {
      primaryGkId = pid;
      primaryGkMinutes = mins;
    }
  }

  for (const p of squad) {
    const mins = result.minutes[side]?.[p.id] ?? 0;
    const rating = result.ratings[side]?.[p.id];
    if (mins > 0 || rating !== undefined) {
      const used = Math.max(mins, 1);
      p.seasonStats.apps += 1;
      p.seasonStats.minutes += mins;
      p.seasonStats.ratingSum += rating ?? 6.2;
      const goals = (result.scorers ?? []).filter((s) => s.team === side && s.playerId === p.id && !s.ownGoal).length;
      const assists = (result.scorers ?? []).filter((s) => s.team === side && s.assistPlayerId === p.id && !s.ownGoal).length;
      p.seasonStats.goals += goals;
      p.seasonStats.assists += assists;
      const yc = matchYellowByPlayer.get(p.id) ?? 0;
      const rc = matchRedByPlayer.get(p.id) ?? 0;
      const yellowBefore = p.seasonStats.yellow;
      p.seasonStats.yellow += yc;
      p.seasonStats.red += rc;

      if (p.id === primaryGkId) {
        p.seasonStats.saves += teamStats.saves;
        if (ga === 0 && mins >= 60) p.seasonStats.cleanSheets += 1;
      } else if (ga === 0 && mins >= 60 && (p.position === 'CB' || p.position === 'LB' || p.position === 'RB')) {
        p.seasonStats.cleanSheets += 1;
      }

      // Form: blend recent form with this performance.
      const targetForm = clamp(40 + ((rating ?? 6.3) - 5.4) * 16, 18, 96);
      const formWeight = mins >= 35 ? 0.6 : 0.3;
      p.form = clamp(round1(p.form * (1 - formWeight) + targetForm * formWeight), 15, 99);

      // Morale.
      let moraleDelta = win ? 5 : draw ? 1 : -5;
      if (mins >= 45) moraleDelta += 2;
      moraleDelta += goals * 3 + assists * 2 - yc * 1 - rc * 7;
      p.morale = clamp(round1(p.morale + moraleDelta), 15, 98);

      // Fitness: match load; recovery is applied later/training.
      const load = 5 + used * 0.115;
      const performanceAdj = ((rating ?? 6.3) - 6.5) * 1.2;
      p.fitness = clamp(round1(p.fitness - load + performanceAdj), 24, 100);

      // Discipline.
      if (rc > 0) p.suspension = Math.max(p.suspension, 1);
      if (yc > 0 && Math.floor(p.seasonStats.yellow / 4) > Math.floor(yellowBefore / 4)) {
        p.suspension = Math.max(p.suspension, 1);
      }
    } else {
      // Unused player: gentle recovery and form drift.
      p.form = clamp(round1(p.form + (50 - p.form) * 0.08), 15, 99);
      p.morale = clamp(round1(p.morale + (win ? 1 : draw ? 0 : -1)), 15, 98);
      p.fitness = clamp(round1(p.fitness + 10), 24, 100);
    }
  }
}

function applyTraining(world: World, rng: ReturnType<typeof createRng>): TrainingReport {
  const plan = world.training;
  const focusOpt = TRAINING_FOCUS_OPTIONS.find((f) => f.value === plan.focus) ?? TRAINING_FOCUS_OPTIONS[0];
  const intensityOpt = TRAINING_INTENSITY_OPTIONS.find((i) => i.value === plan.intensity) ?? TRAINING_INTENSITY_OPTIONS[1];
  const squad = getUserSquad(world).sort((a, b) => b.ovr - a.ovr);
  const improvements: TrainingReport['improvements'] = [];
  const knocks: TrainingReport['knocks'] = [];

  for (const p of squad) {
    // Fitness recovery & intensity fatigue.
    const recovery = 10 + (plan.focus === 'recovery' ? 8 : 0) - intensityOpt.fatigue;
    if (p.injuryWeeks > 0) {
      p.fitness = clamp(round1(p.fitness + 8), 20, 100);
      p.morale = clamp(round1(p.morale + 1), 15, 98);
      continue;
    }
    p.fitness = clamp(round1(p.fitness + recovery), 20, 100);
    p.morale = clamp(round1(p.morale + (plan.focus === 'recovery' ? 3 : 1)), 15, 98);

    // Attribute growth.
    if (focusOpt.attrs.length) {
      const ageFactor = p.age <= 21 ? 1.25 : p.age <= 24 ? 1.05 : p.age <= 27 ? 0.78 : p.age <= 30 ? 0.45 : 0.18;
      const minutesFactor = 0.8 + Math.min(0.4, p.seasonStats.minutes / 1800);
      for (const attr of focusOpt.attrs) {
        const cap = p.position === 'GK' && attr !== 'goalkeeping' ? 72 : Math.min(99, p.potential + 5);
        if (p.attrs[attr] >= cap) continue;
        const chance = 0.2 * intensityOpt.growth * ageFactor * minutesFactor;
        if (rng.chance(chance)) {
          const from = p.attrs[attr];
          p.attrs[attr] = Math.min(99, from + 1);
          improvements.push({ playerId: p.id, playerName: p.name, attr, from, to: p.attrs[attr] });
        }
      }
      p.ovr = calcOverall(p.position, p.attrs);
    }

    // Training knocks.
    const knockChance = intensityOpt.knockRisk * 0.55 * (0.6 + (100 - p.fitness) / 130);
    if (rng.chance(knockChance)) {
      const weeks = rng.int(1, 2) + (plan.intensity === 'intense' ? 1 : 0);
      p.injuryWeeks = Math.max(p.injuryWeeks, Math.min(4, weeks));
      knocks.push({ playerId: p.id, playerName: p.name, weeks: p.injuryWeeks });
    }
  }

  // Keep growth monotonic per player/attr for the report.
  improvements.sort((a, b) => b.to - b.from || b.to - a.to);
  const topImprovements = improvements.slice(0, 8);
  const summaryParts: string[] = [];
  if (plan.focus === 'recovery') summaryParts.push('本周以恢复调整为主，全队体能明显回升。');
  else summaryParts.push(`本周重点演练${TRAINING_FOCUS_LABELS[plan.focus]}，强度为${TRAINING_INTENSITY_LABELS[plan.intensity]}。`);
  if (topImprovements.length) summaryParts.push(`共有 ${improvements.length} 项能力指标获得提升。`);
  else summaryParts.push('本周没有球员取得明显的属性突破。');
  if (knocks.length) summaryParts.push(`训练中有 ${knocks.length} 名球员出现伤情。`);

  return {
    round: world.currentRound,
    focus: plan.focus,
    intensity: plan.intensity,
    summary: summaryParts.join(''),
    improvements: topImprovements,
    knocks,
  };
}

function pickKnockVictim(
  squad: Player[],
  minutes: Record<string, number>,
  rng: ReturnType<typeof createRng>,
): Player | undefined {
  const eligible = squad.filter((p) => (minutes[p.id] ?? 0) >= 30 && p.injuryWeeks <= 0);
  if (!eligible.length) return undefined;
  const weights = eligible.map((p) => (minutes[p.id] ?? 0) * (1.25 - p.fitness / 130) * (p.age >= 31 ? 1.25 : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rng.next() * total;
  for (let i = 0; i < eligible.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return eligible[i];
  }
  return eligible[eligible.length - 1];
}

function buildMatchReport(
  world: World,
  result: MatchResult,
  userFixture: Fixture,
  review: SeasonReview,
  newInboxIds: string[],
): void {
  const userClub = getUserClub(world);
  const isHome = userFixture.homeId === world.userClubId;
  const oppId = isHome ? userFixture.awayId : userFixture.homeId;
  const opp = world.clubs[oppId];
  const userSide: TeamSide = isHome ? 'home' : 'away';
  const { gf, ga } = resultForSide(result, userSide);
  const win = gf > ga;
  const draw = gf === ga;
  const verdict = win ? '拿下三分' : draw ? '收获一分' : '遗憾告负';
  const scoreLine = `${world.clubs[result.homeId].name} ${result.homeGoals}-${result.awayGoals} ${world.clubs[result.awayId].name}`;
  const userStats = result.stats[userSide];
  const oppStats = result.stats[userSide === 'home' ? 'away' : 'home'];

  const scorerLines = (result.scorers ?? []).map((s) => {
    const club = world.clubs[s.team === 'home' ? result.homeId : result.awayId];
    const tags = [s.penalty ? '点球' : '', s.ownGoal ? '乌龙' : ''].filter(Boolean).join('·');
    return `${formatEventMinute(s)} ${s.playerName}（${club.shortName}${tags ? `，${tags}` : ''}）`;
  });

  let nextLine: string;
  const nextFixture = world.currentRound < Math.max(...world.fixtures.map((f) => f.round)) + 1
    ? getUserFixture(world, world.currentRound)
    : undefined;
  if (nextFixture) {
    const nextOpp = world.clubs[nextFixture.homeId === world.userClubId ? nextFixture.awayId : nextFixture.homeId];
    nextLine = `下一轮：${formatDate(nextFixture.date)}，${nextFixture.homeId === world.userClubId ? '主场' : '客场'}对阵${nextOpp.name}。`;
  } else {
    nextLine = '本赛季联赛已全部结束，请查看赛季总结。';
  }

  const body = [
    `主教练，${win ? '干得漂亮。' : draw ? '一分也是收获。' : '这场比赛值得好好复盘。'}我们在${isHome ? '主场' : '客场'}${verdict}，最终比分 ${scoreLine}。`,
    scorerLines.length ? `进球记录：${scorerLines.join('；')}。` : '本场比赛双方均未能取得进球。',
    `数据方面，我们控球率 ${userStats.possession}%，射门 ${userStats.shots} 次（射正 ${userStats.shotsOnTarget} 次），预期进球 ${userStats.xg.toFixed(2)}；对手射门 ${oppStats.shots} 次，预期进球 ${oppStats.xg.toFixed(2)}。`,
    `联赛排名：第 ${review.userPosition} 名。${nextLine}`,
    '—— 助理教练 · 周启明',
  ].join('\n');

  pushInbox(
    world,
    {
      date: userFixture.date,
      from: '周启明',
      fromRole: '助理教练',
      subject: `战报｜${scoreLine}，${verdict}`,
      body,
      tag: 'match',
      round: userFixture.round,
    },
    newInboxIds,
  );
  void opp;
}

function buildRoundup(world: World, round: number, userFixtureId: string, newInboxIds: string[]): void {
  const fixtures = world.fixtures.filter((f) => f.round === round);
  const lines: string[] = [];
  for (const f of fixtures) {
    if (!f.result) continue;
    const home = world.clubs[f.homeId];
    const away = world.clubs[f.awayId];
    const star = f.id === userFixtureId ? ' ★' : '';
    lines.push(`${home.name} ${f.result.homeGoals}-${f.result.awayGoals} ${away.name}${star}`);
  }
  const table = getTable(world).slice(0, 4);
  const tableLines = table.map((row, i) => `${i + 1}. ${world.clubs[row.clubId].name}  ${row.points} 分`).join('；');
  const date = fixtures[0]?.date ?? world.currentDate;
  pushInbox(
    world,
    {
      date,
      from: '联赛快讯',
      fromRole: '官方媒体',
      subject: `第 ${round + 1} 轮综述：积分榜风云`,
      body: [`本轮赛果：`, ...lines, '', `积分榜前四：${tableLines}。`, '—— 华夏超级联赛官方'].join('\n'),
      tag: 'media',
      round,
    },
    newInboxIds,
  );
}

function buildTrainingMessage(world: World, report: TrainingReport, date: string, newInboxIds: string[]): void {
  const improvementsText = report.improvements.length
    ? report.improvements
        .slice(0, 5)
        .map((i) => `${i.playerName} ${TRAINING_ATTR_LABEL[i.attr]} ${i.from}→${i.to}`)
        .join('；')
    : '暂无';
  const knocksText = report.knocks.length
    ? report.knocks.map((k) => `${k.playerName}（预计伤缺 ${k.weeks} 周）`).join('；')
    : '无';
  pushInbox(
    world,
    {
      date,
      from: '罗森',
      fromRole: '体能教练',
      subject: `训练周报｜${TRAINING_FOCUS_LABELS[report.focus]} · ${TRAINING_INTENSITY_LABELS[report.intensity]}`,
      body: [
        report.summary,
        '',
        `能力提升：${improvementsText}`,
        `训练伤情：${knocksText}`,
        '',
        '可以在「训练」页面调整下一周的训练重点与强度。',
        '—— 体能教练 · 罗森',
      ].join('\n'),
      tag: 'training',
      round: report.round,
    },
    newInboxIds,
  );
}

const TRAINING_ATTR_LABEL: Record<AttrKey, string> = {
  pace: '速度',
  shooting: '射门',
  passing: '传球',
  dribbling: '盘带',
  defending: '防守',
  physical: '身体',
  stamina: '体能',
  vision: '视野',
  decisions: '决断',
  composure: '冷静',
  teamwork: '团队',
  goalkeeping: '门将',
  aggression: '侵略性',
};

/**
 * Apply a completed round. Mutates the supplied world (store clones before calling).
 * `userResult` is the user's fixture result; `otherResults` are the remaining five.
 */
export function applyMatchday(
  world: World,
  userResult: MatchResult,
  otherResults: MatchResult[],
): MatchdayReport {
  const round = userResult.round;
  const userFixture = world.fixtures.find((f) => f.id === userResult.fixtureId);
  if (!userFixture) throw new Error(`Unknown fixture ${userResult.fixtureId}`);
  if (round !== world.currentRound) throw new Error(`Round mismatch: world is at ${world.currentRound}, result is ${round}`);
  const rng = createRng(`${world.seed}:${world.season}:matchday:${round}`);
  const newInboxIds: string[] = [];

  // Attach all results to fixtures.
  const allResults = [userResult, ...otherResults];
  for (const r of allResults) {
    const f = world.fixtures.find((x) => x.id === r.fixtureId);
    if (f) f.result = r;
  }

  // Decrement existing injury/suspension counters (they served their time this round).
  for (const p of Object.values(world.players)) {
    if (p.injuryWeeks > 0) p.injuryWeeks = Math.max(0, p.injuryWeeks - 1);
    if (p.suspension > 0) p.suspension = Math.max(0, p.suspension - 1);
  }

  // Player stats, form, morale, fitness, discipline.
  for (const r of allResults) {
    processTeamPlayers(world, r, 'home', rng);
    processTeamPlayers(world, r, 'away', rng);
  }

  // Clubs not playing this round? All 12 play in a 12-team league; still recover everyone else.
  const playingClubs = new Set<string>();
  for (const r of allResults) {
    playingClubs.add(r.homeId);
    playingClubs.add(r.awayId);
  }
  for (const p of Object.values(world.players)) {
    if (p.clubId === FREE_AGENT_CLUB_ID) {
      p.fitness = clamp(round1(p.fitness + 8), 20, 100);
      p.form = clamp(round1(p.form + (52 - p.form) * 0.1), 15, 99);
      continue;
    }
    if (!playingClubs.has(p.clubId)) {
      p.fitness = clamp(round1(p.fitness + 10), 20, 100);
      p.form = clamp(round1(p.form + (50 - p.form) * 0.08), 15, 99);
    }
  }

  // Post-match knocks (both sides of every fixture; inbox only for user players).
  const userClub = getUserClub(world);
  const injuryMessages: { player: Player; weeks: number; fixture: Fixture }[] = [];
  for (const r of allResults) {
    const fixture = world.fixtures.find((f) => f.id === r.fixtureId);
    if (!fixture) continue;
    for (const side of ['home', 'away'] as TeamSide[]) {
      const clubId = side === 'home' ? r.homeId : r.awayId;
      if (clubId === FREE_AGENT_CLUB_ID) continue;
      const chance = clubId === world.userClubId ? 0.08 : 0.055;
      if (!rng.chance(chance)) continue;
      const squad = Object.values(world.players).filter((p) => p.clubId === clubId);
      const victim = pickKnockVictim(squad, r.minutes[side] ?? {}, rng);
      if (!victim) continue;
      const weeks = Math.min(4, rng.int(1, 2) + (victim.fitness < 55 ? 1 : 0));
      victim.injuryWeeks = Math.max(victim.injuryWeeks, weeks);
      if (clubId === world.userClubId) injuryMessages.push({ player: victim, weeks, fixture });
    }
  }

  // User training week.
  const trainingReport = applyTraining(world, rng);

  // Club mood (board confidence / fan mood) for all clubs.
  for (const r of allResults) {
    const home = world.clubs[r.homeId];
    const away = world.clubs[r.awayId];
    if (home) updateClubMood(home, r.homeGoals, r.awayGoals, away);
    if (away) updateClubMood(away, r.awayGoals, r.homeGoals, home);
  }

  // Repair every setup (injuries, suspensions, and any invalid selections).
  for (const clubId of Object.keys(world.clubs)) {
    repairSetup(world, clubId);
  }

  // Advance the calendar.
  const totalRounds = Math.max(...world.fixtures.map((f) => f.round)) + 1;
  world.currentRound = round + 1;
  const seasonEnded = world.currentRound >= totalRounds;
  const nextUserFixture = seasonEnded ? undefined : getUserFixture(world, world.currentRound);
  world.currentDate = seasonEnded
    ? addDays(userFixture.date, 7)
    : (nextUserFixture?.date ?? addDays(userFixture.date, 7));

  const table = getTable(world);
  const userPosition = table.find((r) => r.clubId === world.userClubId)?.position ?? 12;
  if (seasonEnded) {
    // End-of-season board review: missing the target costs confidence; beating it earns credit.
    const gap = userPosition - userClub.targetRank;
    if (gap > 0) userClub.boardConfidence = clamp(userClub.boardConfidence - gap * 8.5, 5, 99);
    else if (gap < 0) userClub.boardConfidence = clamp(userClub.boardConfidence + Math.min(8, -gap * 2.5), 5, 99);
  }
  const review: SeasonReview = {
    table,
    champion: world.clubs[table[0].clubId],
    userRow: table.find((r) => r.clubId === world.userClubId) ?? table[table.length - 1],
    userPosition,
    targetRank: userClub.targetRank,
    expectationLabel: userClub.expectationLabel,
    metTarget: userPosition <= userClub.targetRank,
    sacked: false,
    sackedReason: '',
  };

  // Inbox.
  buildMatchReport(world, userResult, userFixture, review, newInboxIds);
  buildRoundup(world, round, userFixture.id, newInboxIds);
  buildTrainingMessage(world, trainingReport, userFixture.date, newInboxIds);
  for (const inj of injuryMessages) {
    const returnRound = round + 1 + inj.weeks;
    pushInbox(
      world,
      {
        date: userFixture.date,
        from: '陈静',
        fromRole: '队医',
        subject: `医疗报告｜${inj.player.name} 伤缺 ${inj.weeks} 周`,
        body: [
          `主教练，${inj.player.name} 在${formatDate(inj.fixture.date)}对阵${world.clubs[inj.fixture.homeId === world.userClubId ? inj.fixture.awayId : inj.fixture.homeId]?.name ?? '对手'}的比赛中出现伤情。`,
          `经检查，预计需要缺阵 ${inj.weeks} 周，将错过接下来的比赛。我们会为他制定恢复计划，请及时调整首发阵容。`,
          '—— 队医 · 陈静',
        ].join('\n'),
        tag: 'club',
        round,
      },
      newInboxIds,
    );
  }
  if (seasonEnded) {
    pushInbox(
      world,
      {
        date: world.currentDate,
        from: '董事会',
        fromRole: '俱乐部主席',
        subject: '赛季总结：感谢一个赛季的付出',
        body: `主教练，${world.seasonLabel}已经落幕。球队最终位列联赛第 ${userPosition} 名，董事会目标为${userClub.expectationLabel}（第 ${userClub.targetRank} 名）。请查看赛季总结，我们会在那里对本赛季做出完整评估。`,
        tag: 'board',
        round,
      },
      newInboxIds,
    );
  } else if (userClub.boardConfidence < 38 && world.currentRound % 3 === 0) {
    pushInbox(
      world,
      {
        date: world.currentDate,
        from: '董事会',
        fromRole: '俱乐部主席',
        subject: '董事会表达关切',
        body: `主教练，球队目前排名第 ${userPosition} 名，与赛季目标（${userClub.expectationLabel}）仍有差距。董事会理解重建需要时间，但希望尽快看到改观。接下来的比赛至关重要。`,
        tag: 'board',
        round,
      },
      newInboxIds,
    );
  }

  const report: MatchdayReport = {
    round,
    userFixtureId: userFixture.id,
    userResult,
    otherResults: otherResults.map((r) => ({ fixtureId: r.fixtureId, result: r })),
    userPosition,
    seasonEnded,
    training: trainingReport,
    newInboxIds,
  };
  world.lastReport = report;
  return report;
}

// ─────────────────────────────────────────────────────────────────────────────
// Season rollover
// ─────────────────────────────────────────────────────────────────────────────

export function startNextSeason(world: World): void {
  const review = getSeasonReview(world);
  const table = getTable(world);
  const champion = world.clubs[table[0].clubId];
  const userClub = getUserClub(world);
  const topScorer = getTopScorers(world, 1)[0];
  const rng = createRng(`${world.seed}:rollover:${world.season}`);

  const record: SeasonRecord = {
    season: world.season,
    championId: champion.id,
    championName: champion.name,
    userClubId: world.userClubId,
    userPosition: review.userPosition,
    userPoints: review.userRow.points,
    topScorerName: topScorer?.player.name ?? '—',
    topScorerGoals: topScorer?.player.seasonStats.goals ?? 0,
    topScorerClub: topScorer?.club?.name ?? '—',
  };
  world.seasonHistory.push(record);

  // Board expectations for the new season based on final position.
  for (const club of Object.values(world.clubs)) {
    const row = table.find((r) => r.clubId === club.id);
    const pos = row?.position ?? 8;
    const target = pos <= 2 ? 1 : pos <= 4 ? 3 : pos <= 6 ? 5 : pos <= 9 ? 8 : 10;
    club.targetRank = target;
    club.expectationLabel =
      target === 1 ? '赢得联赛冠军' : target === 3 ? '锁定亚冠资格' : target === 5 ? '争取前六' : target === 8 ? '稳居中游' : '完成保级';
    club.boardConfidence = 72;
    club.fanMood = 68;
  }
  const prize = 2200 + Math.max(0, 13 - review.userPosition) * 100;
  userClub.budget += prize;
  userClub.wageBudget += 250;

  // Age, develop/decline, reset players.
  for (const p of Object.values(world.players)) {
    const oldAge = p.age;
    p.age += 1;
    let delta: number;
    if (p.age <= 22) delta = rng.int(1, 4);
    else if (p.age <= 25) delta = rng.int(0, 3);
    else if (p.age <= 28) delta = rng.int(-1, 2);
    else if (p.age <= 31) delta = rng.int(-2, 1);
    else if (p.age <= 34) delta = -rng.int(1, 4);
    else delta = -rng.int(2, 5);
    if (delta > 0) delta = Math.min(delta, Math.max(0, p.potential - p.ovr + rng.int(0, 2)));
    if (delta !== 0) {
      for (const key of ATTR_KEYS) {
        if (p.position !== 'GK' && key === 'goalkeeping') continue;
        if (p.position === 'GK' && key !== 'goalkeeping' && key !== 'physical' && key !== 'decisions' && key !== 'composure' && key !== 'passing') continue;
        p.attrs[key] = clamp(Math.round(p.attrs[key] + delta), 28, 99);
      }
      p.ovr = calcOverall(p.position, p.attrs);
    }
    if (oldAge < 30) p.potential = Math.min(97, p.potential + rng.int(0, 2));
    else p.potential = Math.min(97, Math.max(p.ovr, p.potential - rng.int(0, 2)));
    p.contractYears = Math.max(0, p.contractYears - 1);
    if (p.contractYears === 0) {
      p.contractYears = 2;
      p.wage = Math.max(18, Math.round((p.wage * 1.08) / 5) * 5);
    }
    p.seasonStats = { apps: 0, goals: 0, assists: 0, yellow: 0, red: 0, ratingSum: 0, minutes: 0, cleanSheets: 0, saves: 0 };
    p.form = rng.int(52, 68);
    p.morale = rng.int(66, 82);
    p.fitness = rng.int(92, 100);
    p.injuryWeeks = 0;
    p.suspension = 0;
    p.transferListed = p.clubId === FREE_AGENT_CLUB_ID ? true : false;
  }

  // AI clubs list a few players again.
  for (const clubId of Object.keys(world.clubs)) {
    if (clubId === world.userClubId) continue;
    const squad = Object.values(world.players).filter((p) => p.clubId === clubId).sort((a, b) => b.ovr - a.ovr);
    for (const p of squad.slice(15, 19)) p.transferListed = true;
    const older = squad.filter((p) => p.age >= 31).sort((a, b) => b.age - a.age)[0];
    if (older) older.transferListed = true;
  }

  const newSeason = world.season + 1;
  world.season = newSeason;
  world.seasonLabel = `${newSeason} 赛季`;
  world.seed += 101;
  world.fixtures = createFixtures(Object.keys(world.clubs), world.seed, `${newSeason}-02-19`);
  world.currentRound = 0;
  world.currentDate = `${newSeason}-02-14`;
  world.lastReport = undefined;

  // Fresh setups for everyone (preserve user's formation and tactics).
  for (const clubId of Object.keys(world.clubs)) {
    const existing = world.setups[clubId];
    world.setups[clubId] = autoPickSetup(
      world,
      clubId,
      existing?.formation ?? world.clubs[clubId].formation,
      existing?.tactics ?? world.clubs[clubId].tactics,
    );
  }

  pushInbox(
    world,
    {
      date: `${newSeason}-02-14`,
      from: '董事会',
      fromRole: '俱乐部主席',
      subject: `${newSeason} 赛季目标：${userClub.expectationLabel}`,
      body: [
        `主教练，欢迎回到季前备战。`,
        `上赛季我们最终排名第 ${review.userPosition} 名${review.userPosition <= 4 ? '，拿到了亚冠资格' : ''}。董事会为${newSeason}赛季设定的目标是：${userClub.expectationLabel}（第 ${userClub.targetRank} 名）。`,
        `俱乐部已拨付赛季预算，转会预算增加，薪资空间也已更新。请尽快完成阵容磨合，新赛季首轮将在 ${formatDate(world.fixtures.find((f) => f.round === 0 && (f.homeId === world.userClubId || f.awayId === world.userClubId))?.date ?? '')} 打响。`,
        '—— 俱乐部主席',
      ].join('\n'),
      tag: 'board',
      round: 0,
    },
    [],
  );
  pushInbox(
    world,
    {
      date: `${newSeason}-02-14`,
      from: '周启明',
      fromRole: '助理教练',
      subject: '季前备战：阵容与体能已就绪',
      body: [
        '主教练，球队已经重新集结。',
        '经过一个夏天的调整，年轻球员有所成长，老将的状态需要关注。训练计划、首发阵容和战术都可以在对应页面调整。',
        '新赛季，我们一起干票大的。',
        '—— 助理教练 · 周启明',
      ].join('\n'),
      tag: 'club',
      round: 0,
    },
    [],
  );
}

// Re-export for convenience (some UI code imports from league).
export { getTeamStrength, getUserPosition, formatEventMinute };
