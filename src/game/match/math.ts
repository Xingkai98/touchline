/**
 * Small, allocation-free math helpers for the match engine.
 * Pure functions only; no DOM, no randomness (RNG lives in state).
 */

export const TAU = Math.PI * 2;

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function sign(v: number): number {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

export function dist2(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

/** Alias of `dist` for readability at call sites. */
export const distance = dist;

export function len(x: number, y: number): number {
  return Math.hypot(x, y);
}

/** Normalize angle to (-PI, PI]. */
export function wrapAngle(a: number): number {
  let r = a % TAU;
  if (r > Math.PI) r -= TAU;
  if (r <= -Math.PI) r += TAU;
  return r;
}

/** Rotate `current` toward `target` by at most `maxDelta` radians. */
export function turnToward(current: number, target: number, maxDelta: number): number {
  const diff = wrapAngle(target - current);
  if (Math.abs(diff) <= maxDelta) return target;
  return wrapAngle(current + Math.sign(diff) * maxDelta);
}

/**
 * Squared distance from point P to segment AB, plus the parameter t (0..1)
 * of the closest point on the segment. Used for pass lanes and shot blocks.
 */
export function pointSegmentDist2(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { d2: number; t: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const l2 = abx * abx + aby * aby;
  if (l2 < 1e-9) return { d2: dist2(px, py, ax, ay), t: 0 };
  let t = ((px - ax) * abx + (py - ay) * aby) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  return { d2: dist2(px, py, cx, cy), t };
}

/** Clamp a point inside a rectangle with the given margin. */
export function clampPoint(x: number, y: number, minX: number, maxX: number, minY: number, maxY: number): [number, number] {
  return [clamp(x, minX, maxX), clamp(y, minY, maxY)];
}

/** Round to n decimals (stable output for snapshots/metrics). */
export function round(v: number, n = 2): number {
  const f = 10 ** n;
  return Math.round(v * f) / f;
}

/** Guard a finite number (fallback when something exploded numerically). */
export function finite(v: number, fallback = 0): number {
  return Number.isFinite(v) ? v : fallback;
}
