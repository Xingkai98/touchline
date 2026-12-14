import type { AttrKey, Attributes, Position } from './types';
import { ATTR_KEYS } from './constants';

type WeightMap = Partial<Record<AttrKey, number>>;

/**
 * Position-specific weights for computing overall rating from attributes.
 * Weights sum to 1 within each position.
 */
export const POSITION_WEIGHTS: Record<Position, WeightMap> = {
  GK: { goalkeeping: 0.46, physical: 0.1, decisions: 0.12, composure: 0.1, passing: 0.08, vision: 0.04, pace: 0.04, teamwork: 0.06 },
  CB: { defending: 0.32, physical: 0.2, decisions: 0.11, composure: 0.08, pace: 0.1, passing: 0.08, stamina: 0.06, teamwork: 0.05 },
  LB: { defending: 0.22, pace: 0.17, stamina: 0.14, physical: 0.1, passing: 0.12, dribbling: 0.1, vision: 0.06, decisions: 0.09 },
  RB: { defending: 0.22, pace: 0.17, stamina: 0.14, physical: 0.1, passing: 0.12, dribbling: 0.1, vision: 0.06, decisions: 0.09 },
  DM: { defending: 0.24, passing: 0.18, physical: 0.13, stamina: 0.14, decisions: 0.12, vision: 0.08, composure: 0.06, dribbling: 0.05 },
  CM: { passing: 0.24, vision: 0.15, stamina: 0.14, dribbling: 0.12, defending: 0.12, decisions: 0.1, composure: 0.07, physical: 0.06 },
  AM: { passing: 0.2, vision: 0.19, dribbling: 0.18, shooting: 0.15, composure: 0.1, decisions: 0.08, pace: 0.05, physical: 0.05 },
  LW: { pace: 0.2, dribbling: 0.22, passing: 0.14, shooting: 0.14, vision: 0.1, composure: 0.08, stamina: 0.07, physical: 0.05 },
  RW: { pace: 0.2, dribbling: 0.22, passing: 0.14, shooting: 0.14, vision: 0.1, composure: 0.08, stamina: 0.07, physical: 0.05 },
  ST: { shooting: 0.31, composure: 0.16, pace: 0.16, physical: 0.14, dribbling: 0.1, decisions: 0.06, passing: 0.07 },
};

export function calcOverall(position: Position, attrs: Attributes): number {
  const weights = POSITION_WEIGHTS[position];
  let total = 0;
  let wsum = 0;
  for (const key of ATTR_KEYS) {
    const w = weights[key] ?? 0;
    if (w > 0) {
      total += attrs[key] * w;
      wsum += w;
    }
  }
  return Math.round(total / (wsum || 1));
}

/** Build attributes around a target overall for a position (used by data gen). */
export function makeAttributes(target: number, position: Position): Attributes {
  const weights = POSITION_WEIGHTS[position];
  const attrs = {} as Attributes;
  for (const key of ATTR_KEYS) {
    const w = weights[key] ?? 0;
    const bonus = w > 0 ? (w - 1 / ATTR_KEYS.length) * 22 * 2.2 : 0;
    attrs[key] = Math.max(30, Math.min(99, Math.round(target + bonus)));
  }
  // Goalkeeping is meaningless for outfielders; keep it low so it doesn't pollute.
  if (position !== 'GK') attrs.goalkeeping = Math.max(20, Math.min(55, Math.round(target * 0.42)));
  return attrs;
}
