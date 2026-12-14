/**
 * Headless full-season smoke test for the management layer + quick simulation.
 * Usage: npx tsx scripts/simulate-season.ts [clubId] [seasons]
 */
import { createWorld } from '../src/game/world';
import {
  applyMatchday,
  simulateOtherFixtures,
  simulateUserQuick,
  startNextSeason,
} from '../src/game/league';
import { ensureWorldSetups } from '../src/game/matchConfig';
import { getSeasonReview, getTable, getUserFixture, getTotalRounds, getTopScorers } from '../src/game/selectors';

const clubId = process.argv[2] || 'shv';
const seasons = Number(process.argv[3] || 1);

const world = createWorld(clubId, '测试主帅', 2027);
ensureWorldSetups(world);

for (let s = 0; s < seasons; s++) {
  const total = getTotalRounds(world);
  const t0 = Date.now();
  let totalGoals = 0;
  let totalCards = 0;
  let totalShots = 0;
  let totalPasses = 0;
  let totalPassCompleted = 0;
  for (let r = 0; r < total; r++) {
    const fixture = getUserFixture(world, r);
    if (!fixture) throw new Error(`No user fixture in round ${r}`);
    const userResult = simulateUserQuick(world, fixture);
    const otherResults = simulateOtherFixtures(world, r, fixture.id);
    if (otherResults.length !== 5) throw new Error(`Expected 5 other results in round ${r}, got ${otherResults.length}`);
    const report = applyMatchday(world, userResult, otherResults);
    for (const res of [userResult, ...otherResults]) {
      totalGoals += res.homeGoals + res.awayGoals;
      totalShots += res.stats.home.shots + res.stats.away.shots;
      totalPasses += res.stats.home.passes + res.stats.away.passes;
      totalPassCompleted += res.stats.home.passesCompleted + res.stats.away.passesCompleted;
      totalCards += res.cards.length;
    }
    if (report.seasonEnded !== (r === total - 1)) throw new Error(`seasonEnded mismatch at round ${r}`);
  }
  const review = getSeasonReview(world);
  const table = getTable(world);
  const ms = Date.now() - t0;
  console.log(`\n=== ${world.seasonLabel} (${clubId}) · ${ms}ms ===`);
  console.log(`goals/match ${(totalGoals / (total * 6)).toFixed(2)} · shots/match ${(totalShots / (total * 6)).toFixed(1)} · pass% ${((totalPassCompleted / totalPasses) * 100).toFixed(1)} · cards/match ${(totalCards / (total * 6)).toFixed(2)}`);
  console.log(`champion: ${review.champion.name} (${table[0].points} pts) · user: #${review.userPosition} ${world.clubs[world.userClubId].name} (${review.userRow.points} pts) · target #${review.targetRank} · met=${review.metTarget} · sacked=${review.sacked}`);
  console.log(`top scorer: ${getTopScorers(world, 1)[0]?.player.name ?? '—'} (${getTopScorers(world, 1)[0]?.player.seasonStats.goals ?? 0})`);
  console.log(table.map((r) => `${r.position}. ${world.clubs[r.clubId].shortName} ${r.points}`).join('  '));
  if (s < seasons - 1) {
    if (review.sacked) {
      console.log('SACKED — stopping rollover test (would restart career).');
      break;
    }
    startNextSeason(world);
    ensureWorldSetups(world);
    console.log(`-- rolled over to ${world.seasonLabel}, fixtures: ${world.fixtures.length}, currentRound: ${world.currentRound} --`);
  }
}
