import { describe, expect, it } from 'vitest';
import { createWorld } from '../src/game/world';
import { getFormation } from '../src/game/formations';
import { autoPickSetup, assignPlayerToSlot, buildBench, isPlayerAvailable, positionFit, repairSetup, setFormation } from '../src/game/tactics';

const FORMATIONS = ['4-3-3', '4-2-3-1', '4-4-2', '3-5-2', '5-3-2', '4-1-4-1'] as const;

function assertValidXI(world: ReturnType<typeof createWorld>, clubId: string) {
  const setup = world.setups[clubId];
  const formation = getFormation(setup.formation);
  expect(Object.keys(setup.starters)).toHaveLength(11);
  expect(new Set(Object.values(setup.starters)).size).toBe(11);
  for (const slot of formation.slots) {
    const p = world.players[setup.starters[slot.id]];
    expect(p, `${clubId} ${slot.id}`).toBeTruthy();
    expect(p.clubId).toBe(clubId);
  }
  for (const id of setup.bench) {
    expect(world.players[id].clubId).toBe(clubId);
  }
  expect(new Set([...Object.values(setup.starters), ...setup.bench]).size).toBe(11 + setup.bench.length);
}

describe('tactics and lineup management', () => {
  it('matches natural positions perfectly and rates out-of-position fit lower', () => {
    expect(positionFit('ST', 'ST')).toBe(1);
    expect(positionFit('GK', 'GK')).toBe(1);
    expect(positionFit('CB', 'ST')).toBeLessThan(0.5);
    expect(positionFit('GK', 'ST')).toBeLessThan(0.2);
    expect(positionFit('CM', 'DM')).toBeGreaterThan(0.6);
    expect(positionFit('LB', 'RB')).toBeGreaterThan(0.4);
  });

  it('auto-picks a legal XI for every formation and keeps a goalkeeper in goal', () => {
    const world = createWorld('shv', '测试', 2027);
    for (const formationId of FORMATIONS) {
      const setup = autoPickSetup(world, 'shv', formationId);
      world.setups.shv = setup;
      expect(setup.formation).toBe(formationId);
      assertValidXI(world, 'shv');
      expect(world.players[setup.starters.gk].position).toBe('GK');
      expect(isPlayerAvailable(world.players[setup.starters.gk])).toBe(true);
    }
  });

  it('never selects injured or suspended players and repairs the lineup after an injury', () => {
    const world = createWorld('cdp', '测试', 2027);
    const starterId = Object.values(world.setups.cdp.starters)[0];
    world.players[starterId].injuryWeeks = 3;
    repairSetup(world, 'cdp');
    assertValidXI(world, 'cdp');
    expect(Object.values(world.setups.cdp.starters)).not.toContain(starterId);
    expect(world.setups.cdp.bench).not.toContain(starterId);

    // An auto-pick must also avoid suspended players.
    const other = Object.values(world.setups.cdp.starters).find((id) => id !== starterId)!;
    world.players[other].suspension = 2;
    const setup = autoPickSetup(world, 'cdp', '4-2-3-1');
    world.setups.cdp = setup;
    assertValidXI(world, 'cdp');
    expect(Object.values(setup.starters)).not.toContain(starterId);
    expect(Object.values(setup.starters)).not.toContain(other);
    expect(isPlayerAvailable(world.players[starterId])).toBe(false);
    expect(isPlayerAvailable(world.players[other])).toBe(false);
  });

  it('swaps a reserve into the XI and moves the replaced starter out of the XI', () => {
    const world = createWorld('gzl', '测试', 2027);
    const setup = world.setups.gzl;
    const slotId = Object.keys(setup.starters).find((id) => id !== 'gk')!;
    const outId = setup.starters[slotId];
    const inId = setup.bench.find((id) => world.players[id].position !== 'GK')!;
    world.setups.gzl = assignPlayerToSlot(world, 'gzl', slotId, inId);
    const after = world.setups.gzl;
    expect(Object.keys(after.starters)).toHaveLength(11);
    expect(new Set(Object.values(after.starters)).size).toBe(11);
    expect(after.starters[slotId]).toBe(inId);
    expect(Object.values(after.starters)).not.toContain(outId);
    expect(after.bench).not.toContain(inId);
    for (const id of [...Object.values(after.starters), ...after.bench]) {
      expect(world.players[id].clubId).toBe('gzl');
    }
    // Swapping two starters exchanges their slots.
    const [s1, s2] = Object.keys(after.starters).filter((id) => id !== 'gk');
    const p1 = after.starters[s1];
    const p2 = after.starters[s2];
    world.setups.gzl = assignPlayerToSlot(world, 'gzl', s1, p2);
    expect(world.setups.gzl.starters[s1]).toBe(p2);
    expect(world.setups.gzl.starters[s2]).toBe(p1);
  });

  it('orders the bench with outfield cover before the backup goalkeeper', () => {
    const world = createWorld('shv', '测试', 2027);
    const setup = autoPickSetup(world, 'shv', '4-3-3');
    expect(setup.bench.length).toBe(7);
    // The first option off the bench should be an outfielder, not a keeper.
    expect(world.players[setup.bench[0]].position).not.toBe('GK');
    const gkIdx = setup.bench.findIndex((id) => world.players[id].position === 'GK');
    expect(gkIdx).toBeGreaterThan(0);
    expect(gkIdx).toBe(setup.bench.length - 1);
    // At most one backup goalkeeper is carried on the bench.
    expect(setup.bench.filter((id) => world.players[id].position === 'GK')).toHaveLength(1);
    // Every bench player is available and distinct from the XI.
    const starters = new Set(Object.values(setup.starters));
    for (const id of setup.bench) {
      expect(starters.has(id)).toBe(false);
      expect(isPlayerAvailable(world.players[id])).toBe(true);
    }
  });

  it('changes formation while keeping a legal selection', () => {
    const world = createWorld('jns', '测试', 2027);
    for (const formationId of ['4-4-2', '5-3-2', '4-2-3-1', '3-5-2', '4-3-3'] as const) {
      setFormation(world, 'jns', formationId);
      expect(world.setups.jns.formation).toBe(formationId);
      assertValidXI(world, 'jns');
    }
    // Bench never exceeds seven and is drawn from the squad.
    const setup = world.setups.jns;
    const bench = buildBench(world, 'jns', setup.starters);
    expect(bench.length).toBeLessThanOrEqual(7);
    expect(new Set(bench).size).toBe(bench.length);
    for (const id of bench) {
      expect(world.players[id].clubId).toBe('jns');
      expect(Object.values(setup.starters)).not.toContain(id);
    }
  });
});
