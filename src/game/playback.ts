/**
 * Playback-time helpers.
 *
 * The match engine is authored in real seconds (m/s, 1/90 s ticks), so `1×`
 * means one match second per real second. Faster options are pure
 * fast-forward: they change how many fixed engine ticks run per frame, never
 * the engine rules or results.
 */
export const PLAYBACK_SPEEDS = [1, 2, 4, 8, 16, 32, 64] as const;
export type PlaybackSpeed = number;

/** Regulation match length used to translate a wall-clock target into speed. */
export const MATCH_REGULATION_MINUTES = 90;
export const TARGET_DURATION_PRESETS = [90, 45, 30, 15] as const;
export const MIN_TARGET_MINUTES = 1;
export const MAX_TARGET_MINUTES = 90;
export const MAX_PLAYBACK_SPEED = 90;

export function speedForTargetMinutes(minutes: number): number {
  const clamped = Math.min(MAX_TARGET_MINUTES, Math.max(MIN_TARGET_MINUTES, minutes));
  return MATCH_REGULATION_MINUTES / clamped;
}

export function targetMinutesForSpeed(speed: number): number {
  return MATCH_REGULATION_MINUTES / speed;
}

export function formatPlaybackSpeed(speed: number): string {
  const rounded = Math.round(speed * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}×`;
}

