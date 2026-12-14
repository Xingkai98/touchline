import type { FormationId, Player, Position, Tactics, TeamSetup, World } from './types';
import { BENCH_SIZE } from './constants';
import { getFormation } from './formations';
import { getSquad } from './selectors';

/**
 * Position familiarity matrix. 1.0 = natural, 0.8+ = comfortable, 0.6–0.8 = emergency,
 * below 0.5 = badly out of position.
 */
const FIT: Record<Position, Partial<Record<Position, number>>> = {
  GK: { GK: 1 },
  CB: { CB: 1, DM: 0.82, LB: 0.72, RB: 0.72, CM: 0.62, ST: 0.42 },
  LB: { LB: 1, RB: 0.72, LW: 0.8, CB: 0.76, DM: 0.64, CM: 0.62, AM: 0.55, ST: 0.42, GK: 0.1 },
  RB: { RB: 1, LB: 0.72, RW: 0.8, CB: 0.76, DM: 0.64, CM: 0.62, AM: 0.55, ST: 0.42, GK: 0.1 },
  DM: { DM: 1, CM: 0.9, CB: 0.78, AM: 0.7, LB: 0.62, RB: 0.62, LW: 0.5, RW: 0.5, ST: 0.45 },
  CM: { CM: 1, DM: 0.88, AM: 0.88, LW: 0.68, RW: 0.68, ST: 0.6, LB: 0.55, RB: 0.55, CB: 0.5 },
  AM: { AM: 1, CM: 0.9, LW: 0.84, RW: 0.84, ST: 0.78, DM: 0.68, LB: 0.45, RB: 0.45 },
  LW: { LW: 1, RW: 0.88, AM: 0.82, ST: 0.78, LB: 0.64, CM: 0.66, DM: 0.45, CB: 0.35 },
  RW: { RW: 1, LW: 0.88, AM: 0.82, ST: 0.78, RB: 0.64, CM: 0.66, DM: 0.45, CB: 0.35 },
  ST: { ST: 1, LW: 0.78, RW: 0.78, AM: 0.76, CM: 0.58, DM: 0.4, CB: 0.32 },
};

export function positionFit(playerPosition: Position, slotPosition: Position): number {
  if (playerPosition === slotPosition) return 1;
  const direct = FIT[playerPosition]?.[slotPosition];
  if (direct !== undefined) return direct;
  if (slotPosition === 'GK') return 0.08;
  if (playerPosition === 'GK') return 0.08;
  return 0.38;
}

export function fitLabel(fit: number): string {
  if (fit >= 0.98) return '本位';
  if (fit >= 0.8) return '熟练';
  if (fit >= 0.62) return '可客串';
  return '不熟悉';
}

export function isPlayerAvailable(p: Player): boolean {
  return p.injuryWeeks <= 0 && p.suspension <= 0;
}

function playerScore(p: Player, slotPosition: Position, fit: number): number {
  let score = fit * 100 + (p.ovr - 60) * 1.3;
  score += (p.fitness - 70) * 0.14;
  score += (p.form - 50) * 0.1;
  score += (p.morale - 60) * 0.04;
  if (!isPlayerAvailable(p)) score -= 140;
  // Natural-position players should not be displaced by a slightly higher OVR
  // out-of-position player.
  if (fit < 0.6) score -= 25;
  return score;
}

/** Pick the best available XI for a formation, then a balanced 7-man bench. */
export function autoPickSetup(
  world: World,
  clubId: string,
  formationOverride?: FormationId,
  tacticsOverride?: Tactics,
): TeamSetup {
  const current = world.setups[clubId];
  const formationId = formationOverride ?? current?.formation ?? '4-3-3';
  const formation = getFormation(formationId);
  const tactics = tacticsOverride ?? current?.tactics ?? world.clubs[clubId]?.tactics ?? {
    mentality: 'balanced',
    pressing: 'mid',
    tempo: 'normal',
    width: 'normal',
    line: 'standard',
    passing: 'mixed',
  };
  const squad = getSquad(world, clubId);
  const available = squad.filter(isPlayerAvailable);
  // If a club is somehow short of available players, fall back to the full squad.
  const pool = available.length >= 11 ? available : squad;

  interface Pair {
    slotId: string;
    playerId: string;
    score: number;
  }
  const pairs: Pair[] = [];
  for (const slot of formation.slots) {
    for (const p of pool) {
      const fit = positionFit(p.position, slot.position);
      pairs.push({ slotId: slot.id, playerId: p.id, score: playerScore(p, slot.position, fit) });
    }
  }
  pairs.sort((a, b) => b.score - a.score || a.playerId.localeCompare(b.playerId));

  const starters: Record<string, string> = {};
  const used = new Set<string>();
  for (const pair of pairs) {
    if (starters[pair.slotId] || used.has(pair.playerId)) continue;
    starters[pair.slotId] = pair.playerId;
    used.add(pair.playerId);
  }
  // Defensive fallback: fill any remaining slots with unused players (ignoring availability).
  for (const slot of formation.slots) {
    if (!starters[slot.id]) {
      const fallback = squad
        .filter((p) => !used.has(p.id))
        .sort((a, b) => positionFit(b.position, slot.position) - positionFit(a.position, slot.position) || b.ovr - a.ovr)[0];
      if (fallback) {
        starters[slot.id] = fallback.id;
        used.add(fallback.id);
      }
    }
  }
  const bench = buildBench(world, clubId, starters);
  return { formation: formationId, starters, bench, tactics };
}

/** Choose up to 7 substitutes: a backup GK, cover across lines, then best remaining. */
export function buildBench(world: World, clubId: string, starters: Record<string, string>): string[] {
  const starterIds = new Set(Object.values(starters));
  const squad = getSquad(world, clubId);
  const available = squad.filter((p) => !starterIds.has(p.id) && isPlayerAvailable(p));
  const pool = available.length >= Math.min(BENCH_SIZE, squad.length - starterIds.size) ? available : squad.filter((p) => !starterIds.has(p.id));
  const bench: string[] = [];
  const add = (p: Player | undefined) => {
    if (p && !bench.includes(p.id) && !starterIds.has(p.id) && bench.length < BENCH_SIZE) bench.push(p.id);
  };

  // 1. Cover across lines first: one defender, one midfielder, one forward.
  //    Outfielders are deliberately listed before the backup goalkeeper so the
  //    first substitute option is not a keeper (a GK may still be selected
  //    manually, but this avoids accidental GK-for-striker swaps in the UI and
  //    in AI auto-subs).
  const byLine = (positions: Position[]) =>
    pool
      .filter((p) => positions.includes(p.position))
      .sort((a, b) => b.ovr - a.ovr || a.age - b.age)[0];
  add(byLine(['CB', 'LB', 'RB']));
  add(byLine(['DM', 'CM', 'AM']));
  add(byLine(['ST', 'LW', 'RW']));

  // 2. Fill the rest by overall, leaving one slot for the backup goalkeeper.
  const gk = pool.filter((p) => p.position === 'GK').sort((a, b) => b.ovr - a.ovr)[0];
  const reserveForGk = gk ? 1 : 0;
  const rest = pool
    .filter((p) => !bench.includes(p.id) && p.id !== gk?.id)
    .sort((a, b) => b.ovr - a.ovr || b.form - a.form);
  for (const p of rest) {
    if (bench.length >= BENCH_SIZE - reserveForGk) break;
    add(p);
  }

  // 3. Backup goalkeeper last (if one is available).
  add(gk);
  return bench;
}

/**
 * Repair a club's setup in place after transfers, injuries, suspensions or a new
 * season. Keeps valid starters where possible and fills holes using the best
 * available players, then rebuilds the bench.
 */
export function repairSetup(world: World, clubId: string): TeamSetup {
  const club = world.clubs[clubId];
  const existing = world.setups[clubId];
  if (!club) throw new Error(`Unknown club ${clubId}`);
  if (!existing) {
    const setup = autoPickSetup(world, clubId, club.formation, club.tactics);
    world.setups[clubId] = setup;
    return setup;
  }
  const formation = getFormation(existing.formation);
  const squad = getSquad(world, clubId);
  const squadById = new Map(squad.map((p) => [p.id, p]));
  const used = new Set<string>();
  const starters: Record<string, string> = {};

  for (const slot of formation.slots) {
    const pid = existing.starters?.[slot.id];
    if (!pid) continue;
    const p = squadById.get(pid);
    if (!p || used.has(pid) || !isPlayerAvailable(p)) continue;
    starters[slot.id] = pid;
    used.add(pid);
  }

  // Fill missing slots from available players, best fit/OVR first.
  const candidates = squad.filter((p) => !used.has(p.id) && isPlayerAvailable(p));
  const pairs: { slotId: string; playerId: string; score: number }[] = [];
  for (const slot of formation.slots) {
    if (starters[slot.id]) continue;
    for (const p of candidates) {
      pairs.push({
        slotId: slot.id,
        playerId: p.id,
        score: playerScore(p, slot.position, positionFit(p.position, slot.position)),
      });
    }
  }
  pairs.sort((a, b) => b.score - a.score || a.playerId.localeCompare(b.playerId));
  for (const pair of pairs) {
    if (starters[pair.slotId] || used.has(pair.playerId)) continue;
    starters[pair.slotId] = pair.playerId;
    used.add(pair.playerId);
  }
  // Last resort: allow unavailable players to fill holes.
  for (const slot of formation.slots) {
    if (starters[slot.id]) continue;
    const fallback = squad
      .filter((p) => !used.has(p.id))
      .sort((a, b) => positionFit(b.position, slot.position) - positionFit(a.position, slot.position) || b.ovr - a.ovr)[0];
    if (fallback) {
      starters[slot.id] = fallback.id;
      used.add(fallback.id);
    }
  }

  const bench = buildBench(world, clubId, starters);
  const next: TeamSetup = {
    formation: existing.formation,
    starters,
    bench,
    tactics: existing.tactics,
  };
  world.setups[clubId] = next;
  return next;
}

/**
 * Move a player into a starting slot (pure: returns the next setup; caller writes it).
 * - If the player is already a starter in another slot, the two players swap.
 * - Otherwise the player replaces the slot occupant; the old occupant drops to the bench pool.
 * - If `slotId` is empty/unknown, no change is made.
 */
export function assignPlayerToSlot(world: World, clubId: string, slotId: string, playerId: string): TeamSetup {
  const setup = world.setups[clubId];
  if (!setup) return autoPickSetup(world, clubId);
  const formation = getFormation(setup.formation);
  if (!formation.slots.some((s) => s.id === slotId)) return setup;
  const squad = getSquad(world, clubId);
  const squadById = new Map(squad.map((p) => [p.id, p]));
  const incoming = squadById.get(playerId);
  if (!incoming) return setup;

  const starters = { ...setup.starters };
  let displaced: string | undefined = starters[slotId];
  let sourceSlot: string | undefined;
  for (const [sid, pid] of Object.entries(starters)) {
    if (pid === playerId) {
      sourceSlot = sid;
      break;
    }
  }
  if (sourceSlot) {
    // Swap between two starting slots (or no-op if same slot).
    const outgoing = starters[slotId];
    starters[sourceSlot] = outgoing;
    starters[slotId] = playerId;
  } else {
    starters[slotId] = playerId;
  }
  const bench = buildBench(world, clubId, starters);
  void displaced;
  return { formation: setup.formation, starters, bench, tactics: setup.tactics };
}

export function setFormation(world: World, clubId: string, formation: FormationId): TeamSetup {
  const setup = autoPickSetup(world, clubId, formation, world.setups[clubId]?.tactics);
  world.setups[clubId] = setup;
  return setup;
}

export function getSquadFitness(squad: Player[]): number {
  if (!squad.length) return 100;
  return squad.reduce((s, p) => s + p.fitness, 0) / squad.length;
}

export function getSquadMorale(squad: Player[]): number {
  if (!squad.length) return 70;
  return squad.reduce((s, p) => s + p.morale, 0) / squad.length;
}
