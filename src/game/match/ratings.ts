/**
 * Live match ratings. Start ~6.2–6.6; goals / assists / key actions raise,
 * cards / errors / conceding lower; final clamped to 4.0–10.0.
 */
import type { MatchState, PlayerState } from './types';
import { clamp, round } from './math';

export const RATING_MIN = 4.0;
export const RATING_MAX = 10.0;

export function makeBaseRating(rngValue: number, ovr: number, form: number, morale: number): number {
  // rngValue: 0..1 from seeded rng at construction.
  const base = 6.08 + rngValue * 0.26;
  const ovrAdj = clamp((ovr - 70) * 0.011, -0.16, 0.28);
  const formAdj = clamp((form - 50) * 0.0018, -0.08, 0.08);
  const moraleAdj = clamp((morale - 50) * 0.001, -0.04, 0.04);
  return clamp(base + ovrAdj + formAdj + moraleAdj, 6.0, 6.85);
}

export function adjustRating(state: MatchState, p: PlayerState | null | undefined, delta: number): void {
  if (!p || !p.onPitch) return;
  p.rating = clamp(p.rating + delta, RATING_MIN, RATING_MAX);
}

export function setRating(p: PlayerState, value: number): void {
  p.rating = clamp(value, RATING_MIN, RATING_MAX);
}

/** Rating effects for a goal being conceded (applied at goal time). */
export function rateConceded(state: MatchState, concedingTeam: 'home' | 'away'): void {
  for (const p of state.onPitch) {
    if (p.team !== concedingTeam) continue;
    if (p.isGK) adjustRating(state, p, -0.2);
    else if (p.role === 'CB' || p.role === 'FB' || p.role === 'DM') adjustRating(state, p, -0.06);
  }
}

/**
 * Final adjustments at full time: clean sheets, result bonus. Mutates live
 * ratings exactly once when the match ends, so snapshot/result agree.
 */
export function applyFulltimeRatings(state: MatchState): void {
  for (const side of ['home', 'away'] as const) {
    const team = state[side];
    const opp = side === 'home' ? state.away : state.home;
    const diff = team.score - opp.score;
    const cleanSheet = opp.score === 0;
    for (const p of state.onPitch) {
      if (p.team !== side) continue;
      let delta = 0;
      if (diff > 0) delta += 0.12;
      else if (diff < 0) delta -= 0.06;
      if (cleanSheet) {
        if (p.isGK) delta += 0.45;
        else if (p.role === 'CB' || p.role === 'FB') delta += 0.22;
        else if (p.role === 'DM') delta += 0.1;
      }
      if (delta !== 0) adjustRating(state, p, delta);
    }
    // Players who already left the pitch (subbed off / sent off) keep their
    // live rating, with the result bonus only.
    for (const p of state.allPlayers) {
      if (p.team !== side || p.onPitch) continue;
      if (deltaForResultOnly(p, diff, cleanSheet) !== 0) {
        p.rating = clamp(p.rating + deltaForResultOnly(p, diff, cleanSheet), RATING_MIN, RATING_MAX);
      }
    }
  }
}

function deltaForResultOnly(p: PlayerState, diff: number, cleanSheet: boolean): number {
  let delta = 0;
  if (diff > 0) delta += 0.1;
  else if (diff < 0) delta -= 0.05;
  if (cleanSheet && p.isGK) delta += 0.3;
  return delta;
}

export function finalRating(p: PlayerState): number {
  return round(clamp(p.rating, RATING_MIN, RATING_MAX), 1);
}

export function minutesFor(p: PlayerState): number {
  const mins = Math.round(p.secondsPlayed / 60);
  return clamp(mins, 1, 90);
}
