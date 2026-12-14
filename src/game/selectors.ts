import type {
  Club,
  Fixture,
  InboxMessage,
  LeagueRow,
  MatchResult,
  Player,
  TeamSetup,
  World,
} from './types';
import { BENCH_SIZE, FREE_AGENT_CLUB_ID } from './constants';
import { getFormation } from './formations';
import { formatDateShort } from './format';

export const FREE_AGENT_ID = FREE_AGENT_CLUB_ID;

export function getUserClub(world: World): Club {
  return world.clubs[world.userClubId];
}

export function getClub(world: World, clubId: string): Club | undefined {
  return world.clubs[clubId];
}

export function getSquad(world: World, clubId: string): Player[] {
  return Object.values(world.players).filter((p) => p.clubId === clubId);
}

export function getUserSquad(world: World): Player[] {
  return getSquad(world, world.userClubId);
}

export function getPlayer(world: World, playerId: string): Player | undefined {
  return world.players[playerId];
}

export function getSetup(world: World, clubId: string): TeamSetup {
  return world.setups[clubId];
}

export function getUserSetup(world: World): TeamSetup {
  return world.setups[world.userClubId];
}

export function getFixturesByRound(world: World, round: number): Fixture[] {
  return world.fixtures.filter((f) => f.round === round);
}

export function getUserFixture(world: World, round = world.currentRound): Fixture | undefined {
  return world.fixtures.find(
    (f) => f.round === round && (f.homeId === world.userClubId || f.awayId === world.userClubId),
  );
}

export function getUserNextFixture(world: World): Fixture | undefined {
  return getUserFixture(world, world.currentRound);
}

export function isSeasonOver(world: World): boolean {
  return world.currentRound >= Math.max(...world.fixtures.map((f) => f.round), 0) + 1;
}

export function getTotalRounds(world: World): number {
  return Math.max(...world.fixtures.map((f) => f.round), 0) + 1;
}

export function getSeasonProgress(world: World): { round: number; total: number; pct: number } {
  const total = getTotalRounds(world);
  return { round: Math.min(world.currentRound, total), total, pct: Math.min(1, world.currentRound / total) };
}

export function getNextFixtureDate(world: World): string {
  const next = getUserNextFixture(world);
  return next?.date ?? world.currentDate;
}

export function getFixtureForClubInRound(world: World, clubId: string, round: number): Fixture | undefined {
  return world.fixtures.find((f) => f.round === round && (f.homeId === clubId || f.awayId === clubId));
}

/** Build the current league table from completed fixtures. */
export function getTable(world: World): LeagueRow[] {
  const rows = new Map<string, LeagueRow>();
  for (const clubId of Object.keys(world.clubs)) {
    rows.set(clubId, {
      position: 0,
      clubId,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      gf: 0,
      ga: 0,
      gd: 0,
      points: 0,
      form: [],
    });
  }
  const played = world.fixtures
    .filter((f) => f.result)
    .sort((a, b) => a.round - b.round || a.date.localeCompare(b.date));

  for (const f of played) {
    const r = f.result as MatchResult;
    const home = rows.get(f.homeId);
    const away = rows.get(f.awayId);
    if (!home || !away) continue;
    home.played++;
    away.played++;
    home.gf += r.homeGoals;
    home.ga += r.awayGoals;
    away.gf += r.awayGoals;
    away.ga += r.homeGoals;
    if (r.homeGoals > r.awayGoals) {
      home.won++;
      home.points += 3;
      away.lost++;
      home.form.push('W');
      away.form.push('L');
    } else if (r.homeGoals < r.awayGoals) {
      away.won++;
      away.points += 3;
      home.lost++;
      home.form.push('L');
      away.form.push('W');
    } else {
      home.drawn++;
      away.drawn++;
      home.points += 1;
      away.points += 1;
      home.form.push('D');
      away.form.push('D');
    }
  }

  for (const row of rows.values()) {
    row.gd = row.gf - row.ga;
  }
  const sorted = [...rows.values()].sort(
    (a, b) =>
      b.points - a.points ||
      b.gd - a.gd ||
      b.gf - a.gf ||
      b.won - a.won ||
      (world.clubs[a.clubId]?.targetRank ?? 99) - (world.clubs[b.clubId]?.targetRank ?? 99) ||
      a.clubId.localeCompare(b.clubId),
  );
  sorted.forEach((row, i) => {
    row.position = i + 1;
    row.form = row.form.slice(-5);
  });
  return sorted;
}

export function getPosition(world: World, clubId: string): number {
  return getTable(world).find((r) => r.clubId === clubId)?.position ?? 12;
}

export function getUserPosition(world: World): number {
  return getPosition(world, world.userClubId);
}

export function getRecentForm(world: World, clubId: string, count = 5): ('W' | 'D' | 'L')[] {
  const row = getTable(world).find((r) => r.clubId === clubId);
  return row ? row.form.slice(-count) : [];
}

export function getTeamRecord(world: World, clubId: string): { played: number; won: number; drawn: number; lost: number; gf: number; ga: number; points: number } {
  const row = getTable(world).find((r) => r.clubId === clubId);
  if (!row) return { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 };
  return { played: row.played, won: row.won, drawn: row.drawn, lost: row.lost, gf: row.gf, ga: row.ga, points: row.points };
}

// ── Squad / wages ────────────────────────────────────────────────────────────

export function getWageBill(world: World, clubId: string): number {
  return getSquad(world, clubId).reduce((sum, p) => sum + p.wage, 0);
}

export function getWageSpace(world: World, clubId: string): number {
  const club = world.clubs[clubId];
  if (!club) return 0;
  return Math.max(0, club.wageBudget - getWageBill(world, clubId));
}

export function getSquadAverageOvr(world: World, clubId: string): number {
  const squad = getSquad(world, clubId);
  if (!squad.length) return 0;
  return squad.reduce((s, p) => s + p.ovr, 0) / squad.length;
}

export function getSquadAverageAge(world: World, clubId: string): number {
  const squad = getSquad(world, clubId);
  if (!squad.length) return 0;
  return squad.reduce((s, p) => s + p.age, 0) / squad.length;
}

/** Best XI average OVR, used for strength comparisons in UI and quick sim. */
export function getBestElevenAverage(world: World, clubId: string): number {
  const setup = world.setups[clubId];
  if (!setup) return getSquadAverageOvr(world, clubId);
  const players = Object.values(setup.starters)
    .map((id) => world.players[id])
    .filter(Boolean);
  if (!players.length) return getSquadAverageOvr(world, clubId);
  return players.reduce((s, p) => s + p.ovr, 0) / players.length;
}

export function getTeamStrength(world: World, clubId: string): number {
  const setup = world.setups[clubId];
  const formation = getFormation(setup?.formation ?? '4-3-3');
  const players = Object.values(setup?.starters ?? {})
    .map((id) => world.players[id])
    .filter(Boolean);
  if (!players.length) return 65;
  return players.reduce((s, p) => s + p.ovr, 0) / players.length;
}

// ── Transfers ────────────────────────────────────────────────────────────────

export function getAskingPrice(player: Player): number {
  if (player.clubId === FREE_AGENT_CLUB_ID) return 0;
  return Math.max(10, Math.round((player.value * 1.25) / 10) * 10);
}

export interface TransferTarget {
  player: Player;
  club?: Club;
  askingPrice: number;
}

export function getTransferMarket(world: World): TransferTarget[] {
  return Object.values(world.players)
    .filter((p) => p.transferListed && p.clubId !== world.userClubId)
    .map((p) => ({
      player: p,
      club: world.clubs[p.clubId],
      askingPrice: getAskingPrice(p),
    }))
    .sort((a, b) => b.player.ovr - a.player.ovr || a.player.value - b.player.value);
}

export function getUserTransferHistory(world: World): World['transfers']['history'] {
  return world.transfers.history;
}

// ── Leaderboards ─────────────────────────────────────────────────────────────

export interface PlayerLeader {
  player: Player;
  club?: Club;
}

export function getTopScorers(world: World, limit = 10): PlayerLeader[] {
  return Object.values(world.players)
    .filter((p) => p.clubId !== FREE_AGENT_CLUB_ID && p.seasonStats.goals > 0)
    .sort(
      (a, b) =>
        b.seasonStats.goals - a.seasonStats.goals ||
        b.seasonStats.assists - a.seasonStats.assists ||
        a.seasonStats.minutes - b.seasonStats.minutes,
    )
    .slice(0, limit)
    .map((p) => ({ player: p, club: world.clubs[p.clubId] }));
}

export function getTopAssists(world: World, limit = 10): PlayerLeader[] {
  return Object.values(world.players)
    .filter((p) => p.clubId !== FREE_AGENT_CLUB_ID && p.seasonStats.assists > 0)
    .sort(
      (a, b) =>
        b.seasonStats.assists - a.seasonStats.assists ||
        b.seasonStats.goals - a.seasonStats.goals ||
        a.seasonStats.minutes - b.seasonStats.minutes,
    )
    .slice(0, limit)
    .map((p) => ({ player: p, club: world.clubs[p.clubId] }));
}

export function getTopRatings(world: World, limit = 10): (PlayerLeader & { avgRating: number })[] {
  return Object.values(world.players)
    .filter((p) => p.clubId !== FREE_AGENT_CLUB_ID && p.seasonStats.apps >= 2)
    .map((p) => ({ player: p, club: world.clubs[p.clubId], avgRating: p.seasonStats.ratingSum / Math.max(1, p.seasonStats.apps) }))
    .sort((a, b) => b.avgRating - a.avgRating || b.player.seasonStats.goals - a.player.seasonStats.goals)
    .slice(0, limit);
}

// ── Inbox ────────────────────────────────────────────────────────────────────

export function getUnreadCount(world: World): number {
  return world.inbox.filter((m) => !m.read).length;
}

export function getSortedInbox(world: World): InboxMessage[] {
  return [...world.inbox].sort((a, b) => {
    const ra = a.round ?? -1;
    const rb = b.round ?? -1;
    if (ra !== rb) return rb - ra;
    return b.date.localeCompare(a.date);
  });
}

// ── Round labels / helpers ───────────────────────────────────────────────────

export function roundLabel(round: number): string {
  return `第 ${round + 1} 轮`;
}

export function fixtureOpponent(world: World, fixture: Fixture, clubId: string): Club {
  const oppId = fixture.homeId === clubId ? fixture.awayId : fixture.homeId;
  return world.clubs[oppId];
}

export function isHomeFixture(world: World, fixture: Fixture): boolean {
  return fixture.homeId === world.userClubId;
}

export function getFixtureDateLabel(fixture: Fixture): string {
  return formatDateShort(fixture.date);
}

export function getRoundDate(world: World, round: number): string | undefined {
  return getFixturesByRound(world, round)[0]?.date;
}

export function getSeasonStartDate(world: World): string {
  return getFixturesByRound(world, 0)[0]?.date ?? world.currentDate;
}

export function getNextRoundLabel(world: World): string {
  const total = getTotalRounds(world);
  if (world.currentRound >= total) return '赛季结束';
  return roundLabel(world.currentRound);
}

export function getMatchdayOtherFixtures(world: World, round: number): Fixture[] {
  return getFixturesByRound(world, round).filter(
    (f) => f.homeId !== world.userClubId && f.awayId !== world.userClubId,
  );
}

export function getSquadStatus(world: World): {
  available: number;
  injured: Player[];
  suspended: Player[];
  tired: Player[];
  total: number;
} {
  const squad = getUserSquad(world);
  return {
    available: squad.filter((p) => p.injuryWeeks <= 0 && p.suspension <= 0).length,
    injured: squad.filter((p) => p.injuryWeeks > 0),
    suspended: squad.filter((p) => p.suspension > 0),
    tired: squad.filter((p) => p.fitness < 65),
    total: squad.length,
  };
}

export function getBoardStatus(confidence: number): { label: string; tone: 'great' | 'good' | 'ok' | 'low' | 'danger' } {
  if (confidence >= 82) return { label: '全力支持', tone: 'great' };
  if (confidence >= 65) return { label: '信任', tone: 'good' };
  if (confidence >= 48) return { label: '观望', tone: 'ok' };
  if (confidence >= 32) return { label: '不满', tone: 'low' };
  return { label: '濒临解雇', tone: 'danger' };
}

export function getFanStatus(mood: number): { label: string; tone: 'great' | 'good' | 'ok' | 'low' | 'danger' } {
  if (mood >= 82) return { label: '狂热', tone: 'great' };
  if (mood >= 65) return { label: '满意', tone: 'good' };
  if (mood >= 48) return { label: '观望', tone: 'ok' };
  if (mood >= 32) return { label: '不满', tone: 'low' };
  return { label: '愤怒', tone: 'danger' };
}

export const BENCH_LIMIT = BENCH_SIZE;

export interface SeasonReview {
  table: LeagueRow[];
  champion: Club;
  userRow: LeagueRow;
  userPosition: number;
  targetRank: number;
  expectationLabel: string;
  metTarget: boolean;
  sacked: boolean;
  sackedReason: string;
  topScorer?: PlayerLeader;
  topAssists?: PlayerLeader;
  topRating?: PlayerLeader & { avgRating: number };
}

export function getSeasonReview(world: World): SeasonReview {
  const table = getTable(world);
  const userClub = getUserClub(world);
  const userRow = table.find((r) => r.clubId === world.userClubId) ?? table[table.length - 1];
  const champion = world.clubs[table[0]?.clubId] ?? userClub;
  const position = userRow.position;
  const targetRank = userClub.targetRank;
  const metTarget = position <= targetRank;
  let sacked = false;
  let sackedReason = '';
  if (position >= 11 && targetRank <= 10) {
    sacked = true;
    sackedReason = '球队跌入保级区，董事会认为赛季目标未能达成。';
  } else if (targetRank === 11 && position === 12) {
    sacked = true;
    sackedReason = '球队最终排名垫底，未能在保级战中站稳脚跟。';
  } else if (position > targetRank + 4) {
    sacked = true;
    sackedReason = `球队最终仅列第 ${position} 名，远低于董事会第 ${targetRank} 名的目标。`;
  } else if (userClub.boardConfidence < 18 && !metTarget) {
    sacked = true;
    sackedReason = '整个赛季董事会信心持续走低，最终决定更换主帅。';
  }
  return {
    table,
    champion,
    userRow,
    userPosition: position,
    targetRank,
    expectationLabel: userClub.expectationLabel,
    metTarget,
    sacked,
    sackedReason,
    topScorer: getTopScorers(world, 1)[0],
    topAssists: getTopAssists(world, 1)[0],
    topRating: getTopRatings(world, 1)[0],
  };
}
