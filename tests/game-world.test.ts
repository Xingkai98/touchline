import { describe, expect, it } from 'vitest';
import { createWorld } from '../src/game/world';
import { CLUB_DEFS, CLUB_IDS } from '../src/game/data';
import { getFormation } from '../src/game/formations';
import { getTable, getTotalRounds, getUserFixture, getWageBill, getWageSpace, getTransferMarket } from '../src/game/selectors';
import { createFixtures } from '../src/game/league';
import { autoPickSetup } from '../src/game/tactics';

describe('world generation', () => {
  it('creates 12 clubs, 286 players, 132 fixtures and valid setups', () => {
    const world = createWorld('shv', '测试主帅', 2027);
    expect(Object.keys(world.clubs)).toHaveLength(12);
    expect(Object.values(world.players)).toHaveLength(12 * 23 + 10);
    expect(world.fixtures).toHaveLength(22 * 6);
    expect(getTotalRounds(world)).toBe(22);
    expect(world.userClubId).toBe('shv');
    expect(world.managerName).toBe('测试主帅');
    expect(world.season).toBe(2027);
    expect(world.currentRound).toBe(0);

    for (const clubId of CLUB_IDS) {
      const squad = Object.values(world.players).filter((p) => p.clubId === clubId);
      expect(squad, `${clubId} squad size`).toHaveLength(23);
      const setup = world.setups[clubId];
      const formation = getFormation(setup.formation);
      for (const slot of formation.slots) {
        expect(setup.starters[slot.id], `${clubId} ${slot.id}`).toBeTruthy();
      }
      expect(Object.keys(setup.starters)).toHaveLength(11);
      expect(new Set(Object.values(setup.starters)).size).toBe(11);
      expect(setup.bench.length).toBeGreaterThanOrEqual(6);
      expect(setup.bench.length).toBeLessThanOrEqual(7);
      for (const id of [...Object.values(setup.starters), ...setup.bench]) {
        expect(world.players[id]?.clubId).toBe(clubId);
      }
      // Every starter should be available at the start of the season.
      for (const id of Object.values(setup.starters)) {
        expect(world.players[id].injuryWeeks).toBe(0);
        expect(world.players[id].suspension).toBe(0);
      }
    }
  });

  it('is deterministic for the same seed and differs across seeds', () => {
    const a = createWorld('cdp', 'A', 2027);
    const b = createWorld('cdp', 'A', 2027);
    const c = createWorld('cdp', 'A', 2028);
    const names = (w: typeof a) => Object.values(w.players).map((p) => `${p.id}:${p.name}:${p.ovr}`).sort();
    expect(names(a)).toEqual(names(b));
    expect(names(c)).not.toEqual(names(a));
    const odds = (w: typeof a) => Object.values(w.players).map((p) => p.attrs.shooting).sort((x, y) => x - y);
    expect(odds(a)).toEqual(odds(b));
  });

  it('fills a valid starting XI and bench for every formation', () => {
    const world = createWorld('qdb', '测试', 2027);
    for (const formationId of ['4-3-3', '4-2-3-1', '4-4-2', '3-5-2', '5-3-2', '4-1-4-1'] as const) {
      const setup = autoPickSetup(world, 'qdb', formationId);
      const formation = getFormation(formationId);
      expect(Object.keys(setup.starters)).toHaveLength(11);
      for (const slot of formation.slots) expect(setup.starters[slot.id]).toBeTruthy();
      expect(new Set(Object.values(setup.starters)).size).toBe(11);
      // A specialist goalkeeper should be selected for the GK slot.
      expect(world.players[setup.starters.gk].position).toBe('GK');
      expect(setup.bench.length).toBeLessThanOrEqual(7);
      const all = new Set([...Object.values(setup.starters), ...setup.bench]);
      expect(all.size).toBe(Object.values(setup.starters).length + setup.bench.length);
    }
  });

  it('publishes a coherent transfer market and budgets', () => {
    const world = createWorld('shv', '测试', 2027);
    const market = getTransferMarket(world);
    expect(market.length).toBeGreaterThanOrEqual(30);
    expect(market.every((t) => t.player.clubId !== 'shv')).toBe(true);
    expect(market.some((t) => t.player.clubId === 'free' && t.askingPrice === 0)).toBe(true);
    const userClub = world.clubs.shv;
    const bill = getWageBill(world, 'shv');
    expect(bill).toBeGreaterThan(0);
    expect(bill).toBeLessThanOrEqual(userClub.wageBudget);
    expect(getWageSpace(world, 'shv')).toBe(userClub.wageBudget - bill);
    // Initial inbox has the welcome messages.
    expect(world.inbox.length).toBeGreaterThanOrEqual(3);
    expect(world.inbox.some((m) => m.tag === 'board')).toBe(true);
    expect(world.inbox.some((m) => m.tag === 'transfer')).toBe(true);
  });

  it('builds a balanced double round-robin schedule', () => {
    const fixtures = createFixtures(CLUB_IDS, 2027);
    expect(fixtures).toHaveLength(132);
    const rounds = new Set(fixtures.map((f) => f.round));
    expect(rounds.size).toBe(22);
    for (const clubId of CLUB_IDS) {
      const games = fixtures.filter((f) => f.homeId === clubId || f.awayId === clubId);
      expect(games, `${clubId} games`).toHaveLength(22);
      expect(games.filter((f) => f.homeId === clubId)).toHaveLength(11);
      expect(games.filter((f) => f.awayId === clubId)).toHaveLength(11);
      // Each round exactly one match per club.
      for (let r = 0; r < 22; r++) {
        expect(games.filter((f) => f.round === r)).toHaveLength(1);
      }
    }
    // Every pair meets exactly twice (once home, once away).
    const pairs = new Map<string, number>();
    for (const f of fixtures) {
      const key = [f.homeId, f.awayId].sort().join('|');
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
    expect(pairs.size).toBe((12 * 11) / 2);
    for (const count of pairs.values()) expect(count).toBe(2);
    // Each round has 6 distinct fixtures; user has exactly one game per round.
    for (let r = 0; r < 22; r++) {
      expect(fixtures.filter((f) => f.round === r)).toHaveLength(6);
    }
  });

  it('starts every club with a distinct identity and colours', () => {
    expect(new Set(CLUB_DEFS.map((c) => c.id)).size).toBe(12);
    expect(new Set(CLUB_DEFS.map((c) => c.emblemChar)).size).toBe(12);
    expect(new Set(CLUB_DEFS.map((c) => c.colors.primary)).size).toBe(12);
    const world = createWorld('gzl', '测试', 2027);
    expect(world.inbox.length).toBeGreaterThanOrEqual(3);
    const fixture = getUserFixture(world, 0);
    expect(fixture).toBeTruthy();
    expect([fixture!.homeId, fixture!.awayId]).toContain('gzl');
    // Initial table is sorted and fully populated.
    const table = getTable(world);
    expect(table).toHaveLength(12);
    expect(table.every((r) => r.played === 0 && r.points === 0 && r.gd === 0)).toBe(true);
    // Pre-season ties are broken by board expectation; Shanghai are among the title favourites.
    expect(table.find((r) => r.clubId === 'shv')?.position).toBeLessThanOrEqual(2);
  });
});
