import type { Fixture, MatchConfig, TeamSetup, World } from './types';
import { getFormation } from './formations';
import { hashString, createRng } from './rng';
import { autoPickSetup, repairSetup } from './tactics';
import { getUserFixture } from './selectors';

function isSetupUsable(world: World, clubId: string, setup: TeamSetup | undefined): boolean {
  if (!setup) return false;
  const formation = getFormation(setup.formation);
  if (formation.slots.some((slot) => !world.players[setup.starters?.[slot.id]])) return false;
  return true;
}

export function ensureWorldSetups(world: World): void {
  for (const clubId of Object.keys(world.clubs)) {
    const existing = world.setups[clubId] as TeamSetup | undefined;
    if (!isSetupUsable(world, clubId, existing)) {
      world.setups[clubId] = autoPickSetup(world, clubId, existing?.formation ?? world.clubs[clubId].formation, existing?.tactics ?? world.clubs[clubId].tactics);
    } else {
      repairSetup(world, clubId);
    }
  }
}

export function estimateAttendance(world: World, fixture: Fixture): number {
  const home = world.clubs[fixture.homeId];
  if (!home) return 20000;
  const rng = createRng(`${world.seed}:att:${fixture.id}`);
  const base = home.capacity * Math.min(0.99, Math.max(0.56, 0.7 + (home.fanMood - 50) / 240 + (home.reputation - 3) * 0.035));
  return Math.round((base * rng.range(0.94, 1.0)) / 100) * 100;
}

/** Build the live engine config for the user's upcoming fixture. */
export function buildMatchConfig(world: World, fixtureId?: string): MatchConfig {
  const fixture = fixtureId
    ? world.fixtures.find((f) => f.id === fixtureId)
    : getUserFixture(world);
  if (!fixture) throw new Error('No user fixture available');
  const homeClub = world.clubs[fixture.homeId];
  const awayClub = world.clubs[fixture.awayId];
  const makeSetup = (clubId: string): TeamSetup => {
    const existing = world.setups[clubId] as TeamSetup | undefined;
    if (existing && isSetupUsable(world, clubId, existing)) return existing;
    return autoPickSetup(world, clubId, existing?.formation ?? world.clubs[clubId].formation, existing?.tactics ?? world.clubs[clubId].tactics);
  };
  return {
    fixtureId: fixture.id,
    round: fixture.round,
    seed: hashString(`${world.seed}:${world.season}:live:${fixture.id}`),
    userSide: fixture.homeId === world.userClubId ? 'home' : 'away',
    homeClub,
    awayClub,
    homeSetup: makeSetup(fixture.homeId),
    awaySetup: makeSetup(fixture.awayId),
    players: world.players,
    attendance: estimateAttendance(world, fixture),
  };
}
