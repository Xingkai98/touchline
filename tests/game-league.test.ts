import { describe, expect, it } from 'vitest';
import { createWorld } from '../src/game/world';
import {
  applyMatchday,
  simulateOtherFixtures,
  simulateUserQuick,
  startNextSeason,
} from '../src/game/league';
import { ensureWorldSetups } from '../src/game/matchConfig';
import {
  getSeasonReview,
  getTable,
  getTopScorers,
  getTotalRounds,
  getUserFixture,
  getUserSquad,
  getUserPosition,
  getWageBill,
} from '../src/game/selectors';
import { simulateQuickMatch } from '../src/game/quickSim';
import { getFormation } from '../src/game/formations';

function playRound(world: ReturnType<typeof createWorld>) {
  const fixture = getUserFixture(world);
  if (!fixture) throw new Error('No user fixture');
  const userResult = simulateUserQuick(world, fixture);
  const otherResults = simulateOtherFixtures(world, fixture.round, fixture.id);
  const report = applyMatchday(world, userResult, otherResults);
  return { userResult, otherResults, report };
}

describe('quick simulation', () => {
  it('is deterministic per fixture seed and keeps sane per-team stats', () => {
    const world = createWorld('shv', '测试', 2027);
    ensureWorldSetups(world);
    const fixture = getUserFixture(world)!;
    const a = simulateUserQuick(world, fixture);
    const b = simulateUserQuick(world, fixture);
    expect(a).toEqual(b);
    expect(a.engine).toBe('quick');
    expect(a.homeGoals).toBeGreaterThanOrEqual(0);
    expect(a.awayGoals).toBeGreaterThanOrEqual(0);
    for (const side of ['home', 'away'] as const) {
      const s = a.stats[side];
      expect(s.possession).toBeGreaterThanOrEqual(30);
      expect(s.possession).toBeLessThanOrEqual(70);
      expect(a.stats.home.possession + a.stats.away.possession).toBe(100);
      expect(s.shots).toBeGreaterThanOrEqual(3);
      expect(s.shots).toBeLessThanOrEqual(30);
      expect(s.shotsOnTarget).toBeGreaterThanOrEqual(s.shots > 0 ? 0 : 0);
      expect(s.shotsOnTarget).toBeLessThanOrEqual(s.shots);
      expect(s.xg).toBeGreaterThan(0.1);
      expect(s.passes).toBeGreaterThan(200);
      expect(s.passesCompleted).toBeLessThanOrEqual(s.passes);
      expect(s.fouls).toBeGreaterThanOrEqual(4);
      expect(s.fouls).toBeLessThanOrEqual(22);
      expect(s.yellowCards).toBeLessThanOrEqual(4);
    }
    expect(a.homeGoals).toBeLessThanOrEqual(8);
    expect(a.awayGoals).toBeLessThanOrEqual(8);
    expect(a.scorers.length).toBe(a.homeGoals + a.awayGoals);
    expect(Object.keys(a.ratings.home).length).toBeGreaterThanOrEqual(11);
    expect(Object.keys(a.ratings.away).length).toBeGreaterThanOrEqual(11);
    expect(a.minutes.home[Object.keys(a.minutes.home)[0]]).toBeGreaterThan(0);
    expect(a.attendance).toBeGreaterThan(15000);
    expect(a.attendance).toBeLessThanOrEqual(world.clubs[fixture.homeId].capacity);
  });

  it('makes the stronger side more likely to win over a batch', () => {
    const world = createWorld('shv', '测试', 2027);
    ensureWorldSetups(world);
    // Shanghai (85) vs Xi'an (69).
    const fixture = {
      id: 'test-strong-vs-weak',
      round: 0,
      date: '2027-02-20',
      homeId: 'shv',
      awayId: 'xac',
    };
    let homeWins = 0;
    let awayWins = 0;
    let goalsFor = 0;
    let goalsAgainst = 0;
    for (let i = 0; i < 40; i++) {
      const r = simulateQuickMatch({
        fixture,
        homeClub: world.clubs.shv,
        awayClub: world.clubs.xac,
        homeSetup: world.setups.shv,
        awaySetup: world.setups.xac,
        players: world.players,
        seed: 1000 + i,
      });
      if (r.homeGoals > r.awayGoals) homeWins++;
      if (r.awayGoals > r.homeGoals) awayWins++;
      goalsFor += r.homeGoals;
      goalsAgainst += r.awayGoals;
    }
    expect(homeWins).toBeGreaterThan(awayWins * 2);
    expect(goalsFor / 40).toBeGreaterThan(goalsAgainst / 40 + 1);
    expect(homeWins + awayWins).toBeGreaterThan(20);
  });
});

describe('matchday processing', () => {
  it('attaches results, updates table, player stats, inbox and calendar', () => {
    const world = createWorld('shv', '测试', 2027);
    ensureWorldSetups(world);
    const round = world.currentRound;
    const { userResult, otherResults, report } = playRound(world);
    expect(world.currentRound).toBe(1);
    expect(otherResults).toHaveLength(5);
    expect(report.round).toBe(round);
    expect(report.otherResults).toHaveLength(5);
    expect(report.seasonEnded).toBe(false);
    expect(report.newInboxIds.length).toBeGreaterThanOrEqual(3);
    expect(world.lastReport?.userFixtureId).toBe(userResult.fixtureId);
    expect(world.currentDate).toBe(getUserFixture(world, 1)?.date);

    const roundFixtures = world.fixtures.filter((f) => f.round === round);
    expect(roundFixtures).toHaveLength(6);
    expect(roundFixtures.every((f) => !!f.result)).toBe(true);

    const table = getTable(world);
    expect(table).toHaveLength(12);
    for (const row of table) {
      expect(row.played).toBe(1);
      expect(row.gd).toBe(row.gf - row.ga);
      expect(row.points).toBe(row.won * 3 + row.drawn);
      expect(row.won + row.drawn + row.lost).toBe(1);
      expect(row.form).toHaveLength(1);
    }
    const totalPoints = table.reduce((s, r) => s + r.points, 0);
    const draws = roundFixtures.filter((f) => f.result!.homeGoals === f.result!.awayGoals).length;
    expect(totalPoints).toBe((6 - draws) * 3 + draws * 2);
    const totalGoals = roundFixtures.reduce((s, f) => s + f.result!.homeGoals + f.result!.awayGoals, 0);
    expect(table.reduce((s, r) => s + r.gf, 0)).toBe(totalGoals);
    expect(table.reduce((s, r) => s + r.ga, 0)).toBe(totalGoals);

    // Player stats should be updated for everyone who played, and goals should reconcile.
    let playerGoals = 0;
    for (const p of Object.values(world.players)) {
      if (p.clubId === 'free') continue;
      if (p.seasonStats.minutes > 0) {
        expect(p.seasonStats.apps).toBe(1);
        expect(p.seasonStats.ratingSum).toBeGreaterThan(0);
        playerGoals += p.seasonStats.goals;
      } else {
        expect(p.seasonStats.apps).toBe(0);
      }
    }
    const recordedGoals = roundFixtures.reduce(
      (s, f) => s + f.result!.scorers.filter((g) => !g.ownGoal).length,
      0,
    );
    expect(playerGoals).toBe(recordedGoals);

    // Inbox: match report + roundup + training report.
    const newMessages = world.inbox.filter((m) => report.newInboxIds.includes(m.id));
    expect(newMessages.some((m) => m.tag === 'match')).toBe(true);
    expect(newMessages.some((m) => m.tag === 'media')).toBe(true);
    expect(newMessages.some((m) => m.tag === 'training')).toBe(true);
    expect(getUserPosition(world)).toBeGreaterThanOrEqual(1);
    expect(getUserPosition(world)).toBeLessThanOrEqual(12);
  });

  it('applies training plans and reports improvements/knocks', () => {
    const world = createWorld('cdp', '测试', 2027);
    ensureWorldSetups(world);
    world.training = { focus: 'attack', intensity: 'intense' };
    const before = Object.fromEntries(getUserSquad(world).map((p) => [p.id, { ...p.attrs }]));
    const { report } = playRound(world);
    expect(report.training.focus).toBe('attack');
    expect(report.training.intensity).toBe('intense');
    expect(report.training.summary.length).toBeGreaterThan(5);
    // Intense attack training over a full week should produce at least some growth.
    let gains = 0;
    for (const p of getUserSquad(world)) {
      const b = before[p.id];
      if (!b) continue;
      for (const k of ['shooting', 'dribbling', 'composure'] as const) {
        if (p.attrs[k] > b[k]) gains++;
      }
    }
    expect(gains).toBeGreaterThanOrEqual(1);
    // Every player's fitness should remain within bounds.
    for (const p of Object.values(world.players)) {
      expect(p.fitness).toBeGreaterThanOrEqual(20);
      expect(p.fitness).toBeLessThanOrEqual(100);
      expect(p.morale).toBeGreaterThanOrEqual(15);
      expect(p.morale).toBeLessThanOrEqual(98);
    }
  });

  it('turns a red card into a suspension and repairs the setup', () => {
    const world = createWorld('njp', '测试', 2027);
    ensureWorldSetups(world);
    const fixture = getUserFixture(world)!;
    const userSide = fixture.homeId === world.userClubId ? 'home' : 'away';
    const setup = world.setups[world.userClubId];
    const starterId = Object.values(setup.starters)[0];
    const starter = world.players[starterId];
    const userResult = simulateUserQuick(world, fixture);
    userResult.cards.push({
      team: userSide,
      playerId: starter.id,
      playerName: starter.name,
      minute: 70,
      color: 'red',
    });
    const otherResults = simulateOtherFixtures(world, fixture.round, fixture.id);
    applyMatchday(world, userResult, otherResults);
    const p = world.players[starterId];
    expect(p.suspension).toBeGreaterThanOrEqual(1);
    expect(p.seasonStats.red).toBeGreaterThanOrEqual(1);
    const repaired = world.setups[world.userClubId];
    expect(Object.values(repaired.starters)).not.toContain(starterId);
    expect(repaired.bench).not.toContain(starterId);
    // Next round availability: suspended player must not be auto-selected.
    const next = playRound(world);
    expect(Object.values(world.setups[world.userClubId].starters)).not.toContain(starterId);
    expect(next.report.round).toBe(1);
  });

  it('completes a full 22-round season with coherent standings and rollover', () => {
    const world = createWorld('cdp', '测试', 2027);
    ensureWorldSetups(world);
    const total = getTotalRounds(world);
    expect(total).toBe(22);
    const startBudget = world.clubs.cdp.budget;
    for (let r = 0; r < total; r++) {
      const { report } = playRound(world);
      expect(report.seasonEnded).toBe(r === total - 1);
    }
    expect(world.currentRound).toBe(22);
    expect(getUserFixture(world)).toBeUndefined();
    const table = getTable(world);
    for (const row of table) {
      expect(row.played).toBe(22);
      expect(row.won + row.drawn + row.lost).toBe(22);
      expect(row.gd).toBe(row.gf - row.ga);
      expect(row.points).toBe(row.won * 3 + row.drawn);
      expect(row.form.length).toBeLessThanOrEqual(5);
    }
    // Sorted correctly.
    for (let i = 1; i < table.length; i++) {
      const a = table[i - 1];
      const b = table[i];
      const ok = a.points > b.points || (a.points === b.points && (a.gd > b.gd || (a.gd === b.gd && a.gf >= b.gf)));
      expect(ok, `table order at ${i}`).toBe(true);
    }
    const seasonGoals = world.fixtures.reduce((s, f) => s + (f.result ? f.result.homeGoals + f.result.awayGoals : 0), 0);
    const playerGoals = Object.values(world.players).reduce((s, p) => s + p.seasonStats.goals, 0);
    const ownGoals = world.fixtures.reduce(
      (s, f) => s + (f.result?.scorers.filter((g) => g.ownGoal).length ?? 0),
      0,
    );
    expect(playerGoals + ownGoals).toBe(seasonGoals);
    const top = getTopScorers(world, 1)[0];
    expect(top?.player.seasonStats.goals).toBeGreaterThan(0);

    const review = getSeasonReview(world);
    expect(review.champion.id).toBe(table[0].clubId);
    expect(review.userPosition).toBe(table.find((r) => r.clubId === 'cdp')!.position);
    expect(review.userRow.played).toBe(22);
    expect(review.sacked).toBe(false);

    const agesBefore = Object.fromEntries(Object.values(world.players).map((p) => [p.id, p.age]));
    startNextSeason(world);
    expect(world.season).toBe(2028);
    expect(world.seasonLabel).toBe('2028 赛季');
    expect(world.currentRound).toBe(0);
    expect(world.fixtures).toHaveLength(132);
    expect(world.seasonHistory).toHaveLength(1);
    expect(world.seasonHistory[0].championId).toBe(review.champion.id);
    expect(world.clubs.cdp.budget).toBeGreaterThan(startBudget);
    expect(world.lastReport).toBeUndefined();
    for (const p of Object.values(world.players)) {
      expect(p.age).toBe(agesBefore[p.id] + 1);
      expect(p.seasonStats.apps).toBe(0);
      expect(p.seasonStats.goals).toBe(0);
      expect(p.injuryWeeks).toBe(0);
      expect(p.suspension).toBe(0);
      expect(p.fitness).toBeGreaterThanOrEqual(85);
    }
    // New season fixtures are playable and the user's XI is valid.
    const nextFixture = getUserFixture(world)!;
    expect(nextFixture.round).toBe(0);
    const xi = world.setups.cdp.starters;
    expect(Object.keys(xi)).toHaveLength(11);
    const nextResult = simulateUserQuick(world, nextFixture);
    expect(nextResult.round).toBe(0);
    // Wage bill was recalculated from the retained squad.
    expect(getWageBill(world, 'cdp')).toBeGreaterThan(0);
  });

  it('flags a manager for dismissal when the board target is badly missed', () => {
    const world = createWorld('qdb', '测试', 2027);
    ensureWorldSetups(world);
    for (let r = 0; r < 22; r++) playRound(world);
    // Pretend the board demanded the title; 11th place is far below target and in the drop zone.
    world.clubs.qdb.targetRank = 1;
    world.clubs.qdb.expectationLabel = '赢得联赛冠军';
    world.clubs.qdb.boardConfidence = 40;
    const review = getSeasonReview(world);
    expect(review.sacked).toBe(true);
    expect(review.sackedReason.length).toBeGreaterThan(4);
  });
});
