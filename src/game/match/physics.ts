/**
 * 3D ball physics at 90 Hz: gravity, quadratic drag, Magnus from spin,
 * ground bounce, rolling resistance. Also swept goal / touchline detection and
 * kick solvers used by pass / cross / shot execution.
 */
import { BALL, FIELD, MATCH_TICK } from './constants';
import { clamp } from './math';
import type { MatchState } from './types';

export interface PhysicsBall {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spinX: number;
  spinY: number;
  spinZ: number;
}

export interface BallOutcome {
  /** +1: ball crossed x=+52.5 inside the goal; -1: crossed x=-52.5. */
  goalAt: 1 | -1 | null;
  frameHit: boolean;
  out: { kind: 'goal_line'; side: 1 | -1; x: number; y: number } | { kind: 'throw_in'; x: number; y: number; side: 1 | -1 } | null;
}

const R = BALL.radius;

/** Advance one ball by dt without any out-of-play logic. Mutates b. */
export function advanceBallPhysics(b: PhysicsBall, dt: number): void {
  // A ball on the turf with no upward velocity is rolling.
  const grounded = b.z <= R + 0.003 && b.vz <= 0.05;
  if (grounded) {
    b.z = R;
    b.vz = 0;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0.02) {
      const decel = BALL.drag * sp * sp + BALL.rollRes;
      const ns = sp - decel * dt;
      if (ns <= 0) {
        b.vx = 0;
        b.vy = 0;
      } else {
        const k = ns / sp;
        b.vx *= k;
        b.vy *= k;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      // Rolling visual spin (omega = v / r about the horizontal axis).
      b.spinX = -b.vy / R;
      b.spinY = b.vx / R;
      b.spinZ = 0;
    } else {
      b.vx = 0;
      b.vy = 0;
      b.spinX = 0;
      b.spinY = 0;
      b.spinZ = 0;
    }
    return;
  }

  const sp = Math.hypot(b.vx, b.vy, b.vz);
  // Quadratic drag + gravity.
  let ax = -BALL.drag * sp * b.vx;
  let ay = -BALL.drag * sp * b.vy;
  let az = -BALL.gravity - BALL.drag * sp * b.vz;
  // Magnus: a = k * (omega x v).
  if (sp > 0.1) {
    const wx = b.spinX;
    const wy = b.spinY;
    const wz = b.spinZ;
    ax += BALL.magnus * (wy * b.vz - wz * b.vy);
    ay += BALL.magnus * (wz * b.vx - wx * b.vz);
    az += BALL.magnus * (wx * b.vy - wy * b.vx);
  }
  b.vx += ax * dt;
  b.vy += ay * dt;
  b.vz += az * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;

  // Spin decay.
  const sd = Math.exp(-BALL.spinDecay * dt);
  b.spinX *= sd;
  b.spinY *= sd;
  b.spinZ *= sd;

  // Ground contact.
  if (b.z <= R) {
    if (b.vz < -BALL.settleVz) {
      const impact = -b.vz;
      b.z = R;
      b.vz = impact * BALL.bounce;
      b.vx *= BALL.bounceHoriz;
      b.vy *= BALL.bounceHoriz;
      // Friction converts some spin; spin partly killed / converted to roll.
      b.spinX *= 0.5;
      b.spinY *= 0.5;
      b.spinZ *= 0.5;
    } else {
      b.z = R;
      if (b.vz < 0) b.vz = 0;
      b.vx *= 0.92;
      b.vy *= 0.92;
    }
  }
}

/** Simulate a free ball for `time` seconds and return the end position. */
export function simulateBall(
  x0: number, y0: number, z0: number,
  vx: number, vy: number, vz: number,
  spinX: number, spinY: number, spinZ: number,
  time: number,
): { x: number; y: number; z: number } {
  const b: PhysicsBall = { x: x0, y: y0, z: z0, vx, vy, vz, spinX, spinY, spinZ };
  const n = Math.max(1, Math.ceil(time / MATCH_TICK));
  const dt = time / n;
  for (let i = 0; i < n; i++) advanceBallPhysics(b, dt);
  return { x: b.x, y: b.y, z: b.z };
}

/**
 * Solve a launch velocity so that a free ball starting at (x0,y0,z0) arrives
 * at (tx,ty,tz) after `time` seconds, accounting for drag + spin. Iterative
 * correction; 3-4 passes are enough for pass/cross/shot ranges.
 */
export function solveLaunch(
  x0: number, y0: number, z0: number,
  tx: number, ty: number, tz: number,
  time: number,
  spinX: number, spinY: number, spinZ: number,
): { vx: number; vy: number; vz: number } {
  const T = Math.max(0.08, time);
  let vx = (tx - x0) / T;
  let vy = (ty - y0) / T;
  let vz = (tz - z0 + 0.5 * BALL.gravity * T * T) / T;
  for (let iter = 0; iter < 4; iter++) {
    const end = simulateBall(x0, y0, z0, vx, vy, vz, spinX, spinY, spinZ, T);
    const ex = tx - end.x;
    const ey = ty - end.y;
    const ez = tz - end.z;
    const k = iter === 0 ? 0.95 : iter === 1 ? 0.85 : 0.7;
    vx += (ex / T) * k;
    vy += (ey / T) * k;
    vz += (ez / T) * k;
    if (Math.abs(ex) < 0.02 && Math.abs(ey) < 0.02 && Math.abs(ez) < 0.03) break;
  }
  return { vx, vy, vz };
}

/** Backspin spin vector for a ball travelling along horizontal unit (ux, uy). */
export function backspin(ux: number, uy: number, strength: number): { sx: number; sy: number; sz: number } {
  return { sx: uy * strength, sy: -ux * strength, sz: 0 };
}

export function aimDirection(fromX: number, fromY: number, toX: number, toY: number): { ux: number; uy: number; dist: number } {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const dist = Math.hypot(dx, dy) || 1e-6;
  return { ux: dx / dist, uy: dy / dist, dist };
}

/**
 * Integrate the live ball and return swept goal / out-of-play outcomes.
 * Frame (post / crossbar) collisions are resolved in place and flagged.
 */
export function integrateBall(state: MatchState, dt: number): BallOutcome {
  const b = state.ball;
  const px = b.x;
  const py = b.y;
  const pz = b.z;
  advanceBallPhysics(b, dt);

  // Numerical explosion guard.
  if (!Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.z) || !Number.isFinite(b.vx) || !Number.isFinite(b.vy) || !Number.isFinite(b.vz)) {
    b.x = 0;
    b.y = 0;
    b.z = R;
    b.vx = 0;
    b.vy = 0;
    b.vz = 0;
    b.z = R;
    b.spinX = 0;
    b.spinY = 0;
    b.spinZ = 0;
    state.pendingShot = null;
    return { goalAt: null, frameHit: false, out: null };
  }

  // Clamp absurd speeds (should never trigger in normal play).
  const speed = Math.hypot(b.vx, b.vy, b.vz);
  if (speed > BALL.maxSpeed) {
    const k = BALL.maxSpeed / speed;
    b.vx *= k;
    b.vy *= k;
    b.vz *= k;
  }
  if (speed > state.debug.maxBallSpeed) state.debug.maxBallSpeed = speed;

  const out: BallOutcome = { goalAt: null, frameHit: false, out: null };

  // ── Goal-line crossings ──────────────────────────────────────────────────
  let tGoal: number | null = null;
  let side: 1 | -1 = 1;
  if (px < FIELD.halfLength && b.x >= FIELD.halfLength) {
    side = 1;
    tGoal = (FIELD.halfLength - px) / (b.x - px);
  } else if (px > -FIELD.halfLength && b.x <= -FIELD.halfLength) {
    side = -1;
    tGoal = (-FIELD.halfLength - px) / (b.x - px);
  }

  // ── Touchline crossings ──────────────────────────────────────────────────
  let tTouch: number | null = null;
  let touchSide: 1 | -1 = 1;
  if (py < FIELD.halfWidth && b.y >= FIELD.halfWidth) {
    touchSide = 1;
    tTouch = (FIELD.halfWidth - py) / (b.y - py);
  } else if (py > -FIELD.halfWidth && b.y <= -FIELD.halfWidth) {
    touchSide = -1;
    tTouch = (-FIELD.halfWidth - py) / (b.y - py);
  }

  if (tGoal !== null && (tTouch === null || tGoal <= tTouch + 1e-6)) {
    const t = clamp(tGoal, 0, 1);
    const yC = py + (b.y - py) * t;
    const zC = pz + (b.z - pz) * t;
    const goalHalf = FIELD.goalHalf;
    const goalH = FIELD.goalHeight;
    const innerY = goalHalf - 0.1;
    const innerZ = goalH - 0.1;
    const frameY = goalHalf + 0.16;
    const frameZ = goalH + 0.16;

    if (Math.abs(yC) <= innerY && zC <= innerZ) {
      // GOAL — ball is left where it crossed; handler resets for kickoff.
      out.goalAt = side;
      out.frameHit = false;
      return out;
    }
    if (Math.abs(yC) <= frameY && zC <= frameZ && zC >= -0.2) {
      // Post / crossbar collision: rebound back into play.
      out.frameHit = true;
      const hitBar = zC > innerZ && Math.abs(yC) <= goalHalf;
      b.x = side * (FIELD.halfLength - 0.35);
      b.y = clamp(yC, -FIELD.halfWidth + 0.5, FIELD.halfWidth - 0.5);
      if (hitBar) {
        b.z = Math.max(R, goalH - 0.25);
        b.vx = -Math.abs(b.vx) * 0.5 * side;
        b.vy = b.vy * 0.35 + (yC >= 0 ? -1 : 1) * 0.8;
        b.vz = -Math.abs(b.vz) * 0.4 - 0.6;
      } else {
        b.z = clamp(zC, R, goalH - 0.1);
        b.vx = -Math.abs(b.vx) * 0.5 * side;
        b.vy = (yC >= 0 ? 1 : -1) * (1.4 + Math.abs(b.vy) * 0.25) - b.vy * 0.25;
        b.vz = Math.abs(b.vz) * 0.25 + 1.2;
      }
      b.spinX *= 0.4;
      b.spinY *= 0.4;
      b.spinZ *= 0.4;
      state.debug.woodwork++;
      return out;
    }
    // Wide / over the bar: out over the goal line.
    out.out = {
      kind: 'goal_line',
      side,
      x: side * FIELD.halfLength,
      y: clamp(yC, -FIELD.halfWidth, FIELD.halfWidth),
    };
    return out;
  }

  if (tTouch !== null) {
    const t = clamp(tTouch, 0, 1);
    const xC = px + (b.x - px) * t;
    out.out = {
      kind: 'throw_in',
      side: touchSide,
      x: clamp(xC, -FIELD.halfLength + 0.2, FIELD.halfLength - 0.2),
      y: touchSide * FIELD.halfWidth,
    };
    return out;
  }

  // Safety clamp (should be unreachable because crossings are caught above).
  if (Math.abs(b.x) > FIELD.halfLength + 4 || Math.abs(b.y) > FIELD.halfWidth + 4 || b.z > 40) {
    b.x = clamp(b.x, -FIELD.halfLength + 0.5, FIELD.halfLength - 0.5);
    b.y = clamp(b.y, -FIELD.halfWidth + 0.5, FIELD.halfWidth - 0.5);
    b.z = clamp(b.z, R, 3);
    b.vx = 0;
    b.vy = 0;
    b.vz = 0;
  }
  return out;
}

/** Simple linear-ish prediction used by chasers / keeper / pressers. */
export function predictBall(ball: { x: number; y: number; vx: number; vy: number; z: number; vz: number }, t: number): { x: number; y: number; z: number } {
  const sp = Math.hypot(ball.vx, ball.vy);
  // Rolling / drag deceleration approximation.
  const decel = sp > 0.1 ? BALL.drag * sp * sp + BALL.rollRes : 0;
  const tEff = decel > 0 ? Math.min(t, sp / decel) : t;
  const dist = sp * tEff - 0.5 * decel * tEff * tEff;
  const k = sp > 1e-5 ? dist / sp : 0;
  return {
    x: ball.x + ball.vx * k,
    y: ball.y + ball.vy * k,
    z: Math.max(R, ball.z + ball.vz * t - 0.5 * BALL.gravity * t * t),
  };
}
