/**
 * Low-level player actions: passes, crosses, shots, headers, blocks, tackles /
 * fouls, and substitutions. All randomness comes from state.rng.
 */
import type { TeamSide } from '../types';
import { emitEvent, otherSide, playerOf, teamOf, xFromProgress, goalX } from './state';
import { adjustRating } from './ratings';
import {
  BALL,
  CADENCE,
  FIELD,
  MAX_SUBS,
  MENTALITY_VALUE,
  PASSING_VALUE,
  PRESSING_VALUE,
  TEMPO_VALUE,
} from './constants';
import { backspin, solveLaunch } from './physics';
import { clamp, round, dist as distance } from './math';
import type {
  MatchState,
  PassKind,
  PassState,
  PlayerState,
  ShotState,
  TeamState,
} from './types';

const R = BALL.radius;

// ─────────────────────────────────────────────────────────────────────────────
// Small shared helpers
// ─────────────────────────────────────────────────────────────────────────────

export function setAnim(p: PlayerState, anim: PlayerState['anim'], duration: number, now: number): void {
  p.anim = anim;
  p.animUntil = now + duration;
}

export function setLastTouch(state: MatchState, p: PlayerState): void {
  state.ball.lastTouchTeam = p.team;
  state.ball.lastTouchPlayerId = p.id;
}

/** 0..1 pressure on a player from nearby opponents. */
export function pressureOn(state: MatchState, p: PlayerState): number {
  let nearest = 30;
  let close = 0;
  for (const o of state.onPitch) {
    if (o.team === p.team) continue;
    const d = Math.hypot(o.x - p.x, o.y - p.y);
    if (d < nearest) nearest = d;
    if (d < 4.6) close++;
  }
  const near = clamp(1 - nearest / 5.2, 0, 1);
  return clamp(near * 0.78 + Math.min(1, Math.max(0, close - 1)) * 0.2, 0, 1);
}

/** Second-last defender's x in the attacking direction (offside line). */
export function offsideLineAdv(state: MatchState, attackingSide: TeamSide): number {
  const dir = teamOf(state, attackingSide).attackDir;
  let first = -Infinity;
  let second = -Infinity;
  for (const o of state.onPitch) {
    if (o.team === attackingSide) continue;
    const adv = dir * o.x;
    if (adv > first) {
      second = first;
      first = adv;
    } else if (adv > second) {
      second = adv;
    }
  }
  return second === -Infinity ? -FIELD.halfLength : second;
}

/** Is `attacker` in an offside position right now (with the ball where it is)? */
export function isOffsidePosition(state: MatchState, attacker: PlayerState, passer: PlayerState): boolean {
  const dir = teamOf(state, attacker.team).attackDir;
  const adv = dir * attacker.x;
  if (adv <= 0.5) return false; // in own half
  const ballAdv = dir * state.ball.x;
  if (adv <= ballAdv + 0.15) return false; // level with or behind the ball
  const line = offsideLineAdv(state, attacker.team);
  return adv > line + 0.25;
}

export function offsideCandidatesFor(state: MatchState, passer: PlayerState): string[] {
  const out: string[] = [];
  for (const p of state.onPitch) {
    if (p.team !== passer.team || p.id === passer.id || p.isGK) continue;
    if (isOffsidePosition(state, p, passer)) out.push(p.id);
  }
  return out;
}

/** Estimate xG for a shot from (x, y) by a team attacking in `dir`. */
export function computeXG(x: number, y: number, dir: 1 | -1, header: boolean): number {
  const gx = goalX(dir);
  const dx = Math.abs(gx - x);
  const d = Math.hypot(dx, y);
  const central = clamp(1 - Math.abs(y) / 22, 0, 1);
  const distFactor = Math.exp(-Math.max(0, d - 5) / 7.5);
  let xg = 0.32 * distFactor * (0.3 + 0.7 * central);
  if (header) xg *= 0.46;
  return clamp(xg, 0.008, 0.54);
}

export function passSigma(state: MatchState, from: PlayerState, d: number, kind: PassKind): number {
  const pressure = pressureOn(state, from);
  const acc =
    (from.attrs.passing * 0.55 + from.attrs.vision * 0.25 + from.attrs.composure * 0.2) / 100;
  const base = 0.185 + d * 0.0235;
  let factor = 1.8 - acc * 1.24;
  if (kind === 'cross') factor *= 1.14;
  if (kind === 'through') factor *= 1.25;
  if (kind === 'header') factor *= 1.2;
  if (kind === 'clearance') factor *= 0.9;
  if (kind === 'throw') factor *= 0.8;
  const fatigue = 1 + (1 - from.stamina / 100) * 0.2;
  return base * factor * (1 + pressure * 0.7) * fatigue;
}

/** Trajectory start point for a kick: ball at feet if owned / restart, else player. */
function kickOrigin(state: MatchState, p: PlayerState, fromAir: boolean): { x: number; y: number; z: number } {
  const b = state.ball;
  if (fromAir || b.ownerId === p.id || Math.hypot(b.x - p.x, b.y - p.y) < 2.6) {
    return { x: b.x, y: b.y, z: fromAir ? Math.max(R, b.z) : R };
  }
  const fx = Math.cos(p.facing);
  const fy = Math.sin(p.facing);
  return { x: clamp(p.x + fx * 0.35, -FIELD.halfLength + 0.3, FIELD.halfLength - 0.3), y: clamp(p.y + fy * 0.35, -FIELD.halfWidth + 0.3, FIELD.halfWidth - 0.3), z: R };
}

// ─────────────────────────────────────────────────────────────────────────────
// Passes / crosses / clearances / throws
// ─────────────────────────────────────────────────────────────────────────────

export interface PassOptions {
  kind: PassKind;
  targetX: number;
  targetY: number;
  targetZ?: number;
  lofted?: boolean;
  flightTime?: number;
  speed?: number;
  receiverId?: string | null;
  counted?: boolean;
  offsideExempt?: boolean;
  errorSigma?: number;
  backspin?: number;
  sideSpin?: number;
  fromAir?: boolean;
  /** Overrides the default error; useful for throw-ins. */
  extraError?: number;
}

function finalizeStaleShot(state: MatchState): void {
  const s = state.pendingShot;
  if (!s) return;
  if (!s.resolved) {
    const dir = teamOf(state, s.team).attackDir;
    const gx = goalX(dir);
    const distGoal = round(Math.hypot(gx - s.fromX, s.fromY), 1);
    if (s.woodwork) {
      emitEvent(state, 'shot_missed', {
        team: s.team,
        playerId: s.shooterId,
        detail: { woodwork: true, distance: distGoal, ...(s.header ? { header: true } : {}), ...(s.freeKick ? { freeKick: true } : {}) },
      });
    } else {
      emitEvent(state, 'shot_missed', {
        team: s.team,
        playerId: s.shooterId,
        detail: { distance: distGoal, ...(s.header ? { header: true } : {}) },
      });
    }
  }
  state.pendingShot = null;
}

/**
 * A shot that struck the frame is over once the rebound is touched by anyone
 * or goes out. Emits the deferred `shot_missed` (woodwork: true) event.
 */
export function resolveWoodworkMiss(state: MatchState): void {
  const w = state.woodworkShot;
  if (!w) return;
  state.woodworkShot = null;
  if (state.deflectedShot && state.deflectedShot.kind === 'woodwork') state.deflectedShot = null;
  const dir = teamOf(state, w.team).attackDir;
  const gx = goalX(dir);
  emitEvent(state, 'shot_missed', {
    team: w.team,
    playerId: w.shooterId,
    detail: {
      woodwork: true,
      distance: round(Math.hypot(gx - w.fromX, w.fromY), 1),
      ...(w.header ? { header: true } : {}),
      ...(w.freeKick ? { freeKick: true } : {}),
    },
  });
}

/** Reset short-lived state when possession changes via a kick. */
function beginKick(state: MatchState, from: PlayerState): void {
  state.ball.ownerId = null;
  state.ball.lastTouchTeam = from.team;
  state.ball.lastTouchPlayerId = from.id;
  state.ball.lastKickId = from.id;
  state.ball.lastKickTime = state.time;
  state.ball.noControlUntil = state.time + 0.12;
  state.ball.looseSince = state.time;
  from.actionCooldown = state.time + 0.18;
  from.controlCooldown = state.time + 0.38;
  setAnim(from, 'kick', 0.24, state.time);
}

export function executePass(state: MatchState, from: PlayerState, opts: PassOptions): void {
  if (!from.onPitch) return;
  finalizeStaleShot(state);
  resolveWoodworkMiss(state);
  state.pendingShot = null;
  state.deflectedShot = null;

  const origin = kickOrigin(state, from, !!opts.fromAir);
  const tx0 = clamp(opts.targetX, -FIELD.halfLength - 5, FIELD.halfLength + 5);
  const ty0 = clamp(opts.targetY, -FIELD.halfWidth - 5, FIELD.halfWidth + 5);
  const dx = tx0 - origin.x;
  const dy = ty0 - origin.y;
  const d = Math.hypot(dx, dy) || 1e-4;
  const ux = dx / d;
  const uy = dy / d;

  // Offside positions are judged at the moment of the pass.
  let offsideIds: string[] = [];
  if (!opts.offsideExempt && (opts.kind === 'ground' || opts.kind === 'lofted' || opts.kind === 'through' || opts.kind === 'cross' || opts.kind === 'header' || opts.kind === 'free_kick')) {
    offsideIds = offsideCandidatesFor(state, from);
  }

  const sigma = opts.errorSigma ?? passSigma(state, from, d, opts.kind);
  const lat = state.rng.gauss(0, sigma);
  const along = state.rng.gauss(0, sigma * 0.45);
  let aimX = tx0 + -uy * lat + ux * along;
  let aimY = ty0 + ux * lat + uy * along;

  const lofted =
    opts.lofted ??
    (opts.kind === 'lofted' || opts.kind === 'cross' || opts.kind === 'clearance' || opts.kind === 'goal_kick' || opts.kind === 'throw' || opts.kind === 'header' || (opts.targetZ ?? 0) > 0.55);

  let vx: number;
  let vy: number;
  let vz: number;
  let spinX = 0;
  let spinY = 0;
  let spinZ = 0;

  if (lofted) {
    let T: number;
    let targetZ: number;
    if (opts.flightTime !== undefined) T = opts.flightTime;
    else if (opts.kind === 'cross') T = clamp(d / 14.5, 0.95, 1.9);
    else if (opts.kind === 'throw') T = clamp(d / 12.5, 0.45, 1.05);
    else if (opts.kind === 'goal_kick') T = clamp(d / 17, 1.25, 2.5);
    else if (opts.kind === 'clearance') T = clamp(d / 18, 1.1, 2.4);
    else if (opts.kind === 'header') T = clamp(d / 13, 0.35, 1.0);
    else T = clamp(d / 16, 0.8, 2.2);
    targetZ = opts.targetZ ?? (opts.kind === 'cross' ? 2.05 : opts.kind === 'throw' ? 0.7 : opts.kind === 'header' ? 1.25 : 0.45);
    const back = opts.backspin ?? (opts.kind === 'cross' ? 20 : opts.kind === 'throw' ? 4 : opts.kind === 'header' ? 0 : 12);
    const side = opts.sideSpin ?? state.rng.range(-5, 5);
    const bs = backspin(ux, uy, back);
    spinX = bs.sx;
    spinY = bs.sy;
    spinZ = side;
    // Clamp absurd targets.
    aimX = clamp(aimX, -FIELD.halfLength - 6, FIELD.halfLength + 6);
    aimY = clamp(aimY, -FIELD.halfWidth - 6, FIELD.halfWidth + 6);
    const sol = solveLaunch(origin.x, origin.y, origin.z, aimX, aimY, targetZ, T, spinX, spinY, spinZ);
    vx = sol.vx;
    vy = sol.vy;
    vz = sol.vz;
  } else {
    const speed =
      opts.speed ??
      (opts.kind === 'through'
        ? clamp(15 + d * 0.2, 15, 23)
        : opts.kind === 'header'
          ? clamp(9 + d * 0.2, 9, 15)
          : clamp(13.5 + d * 0.26, 14, 25.5));
    vx = ux * speed;
    vy = uy * speed;
    vz = 0;
    aimX = origin.x + ux * Math.max(0, d + along) + -uy * lat;
    aimY = origin.y + uy * Math.max(0, d + along) + ux * lat;
  }

  const b = state.ball;
  b.x = origin.x;
  b.y = origin.y;
  b.z = origin.z;
  b.vx = vx;
  b.vy = vy;
  b.vz = vz;
  b.spinX = spinX;
  b.spinY = spinY;
  b.spinZ = spinZ;
  b.rolling = !lofted;
  beginKick(state, from);

  // Freeze the ball's position while computing nothing else; register pass.
  const counted = opts.counted ?? !(opts.kind === 'clearance' || opts.kind === 'throw');
  const pass: PassState = {
    id: ++state.passSeq,
    fromId: from.id,
    fromTeam: from.team,
    targetId: opts.receiverId ?? null,
    targetX: aimX,
    targetY: aimY,
    kind: opts.kind,
    counted,
    offsideIds,
    checkedIds: [],
    launchedAt: state.time,
    completed: false,
  };
  state.pendingPass = pass;
  if (counted) teamOf(state, from.team).stats.passes++;
  if (opts.kind !== 'clearance') {
    state.lastPass = { fromId: from.id, fromTeam: from.team, toId: opts.receiverId ?? null, time: state.time, kind: opts.kind };
  }
  if (opts.kind === 'cross') state.debug.crosses++;
  if (opts.kind === 'through') state.debug.throughBalls++;
  if (opts.kind === 'lofted' || opts.kind === 'goal_kick' || opts.kind === 'clearance') state.debug.longBalls++;
  if (opts.kind === 'header') state.debug.headers++;

  // Nudge the intended receiver to attack the ball immediately.
  if (opts.receiverId) {
    const r = state.byId.get(opts.receiverId);
    if (r && r.onPitch && r.team === from.team) {
      r.targetX = aimX;
      r.targetY = aimY;
      r.intent = 3;
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Shots & blocks
// ─────────────────────────────────────────────────────────────────────────────

export interface ShotOptions {
  aimY: number;
  aimZ: number;
  xg: number;
  errorY?: number;
  errorZ?: number;
  /** Average flight speed; default 24 + shooting*0.03 + rng. */
  speed?: number;
  header?: boolean;
  penalty?: boolean;
  freeKick?: boolean;
  fromAir?: boolean;
  /** Penalty: keeper is committed to a side (or forced save/miss). */
  keeperDiveY?: number;
  keeperDiveX?: number;
  keeperSaveForced?: boolean;
  /** Skip block check (penalties). */
  noBlock?: boolean;
  /** Add a fixed offset after error (used for penalty miss). */
  forcedOffTarget?: boolean;
}

/** Find the opposing goalkeeper on the pitch. */
export function keeperOf(state: MatchState, side: TeamSide): PlayerState | null {
  for (const p of state.onPitch) if (p.team === side && p.isGK) return p;
  return null;
}

function tryBlockShot(
  state: MatchState,
  shooter: PlayerState,
  startX: number,
  startY: number,
  targetX: number,
  targetY: number,
  speed: number,
): boolean {
  const dir = teamOf(state, shooter.team).attackDir;
  let best: PlayerState | null = null;
  let bestPerp = 99;
  let bestFwd = 0;
  const segX = targetX - startX;
  const segY = targetY - startY;
  const segLen2 = segX * segX + segY * segY || 1;
  for (const o of state.onPitch) {
    if (o.team === shooter.team || o.isGK) continue;
    const fwd = dir * (o.x - startX);
    if (fwd < 1.0 || fwd > 9.5) continue;
    let t = ((o.x - startX) * segX + (o.y - startY) * segY) / segLen2;
    t = clamp(t, 0, 1);
    const cx = startX + segX * t;
    const cy = startY + segY * t;
    const perp = Math.hypot(o.x - cx, o.y - cy);
    const reach = 1.12 + (o.attrs.defending - 50) * 0.004;
    if (perp < reach && perp < bestPerp) {
      best = o;
      bestPerp = perp;
      bestFwd = fwd;
    }
  }
  if (!best) return false;
  const def = best.attrs.defending;
  let chance = 0.44 + def * 0.0032 - speed * 0.007 + (1.3 - bestPerp) * 0.16 + (bestFwd < 4.5 ? 0.05 : 0);
  if (best.attrs.aggression > 70) chance += 0.04;
  chance = clamp(chance, 0.05, 0.72);
  if (!state.rng.chance(chance)) return false;

  // Deflect the shot.
  const b = state.ball;
  state.debug.shotsBlocked++;
  emitEvent(state, 'shot_blocked', {
    team: best.team,
    playerId: best.id,
    secondaryPlayerId: shooter.id,
  });
  const shot = state.pendingShot;
  const distGoal = round(Math.hypot(goalX(dir) - startX, startY), 1);
  state.deflectedShot = { shooterId: shooter.id, team: shooter.team, time: state.time, kind: 'block' };
  state.pendingShot = null;
  state.pendingPass = null;
  if (shot) shot.resolved = true;

  b.x = clamp(best.x + (startX - best.x) * 0.25, -FIELD.halfLength + 0.4, FIELD.halfLength - 0.4);
  b.y = clamp(best.y + (startY - best.y) * 0.25, -FIELD.halfWidth + 0.4, FIELD.halfWidth - 0.4);
  b.z = clamp(b.z, R, 1.6);
  const deflRoll = state.rng.next();
  // Always deflected away from the goal centre, so "behind" really is wide.
  const awaySide = b.y >= 0 ? 1 : -1;
  if (deflRoll < 0.28) {
    // Deflected behind for a corner: towards the goal line, wide of the posts.
    b.vx = dir * state.rng.range(6.5, 10.0);
    b.vy = awaySide * state.rng.range(4.8, 7.2);
    b.vz = state.rng.range(0.5, 2.2);
  } else if (deflRoll < 0.58) {
    // Deflection loops toward goal.
    b.vx = dir * state.rng.range(2.5, 8.5);
    b.vy = state.rng.range(-5, 5);
    b.vz = state.rng.range(0.6, 3.6);
  } else {
    b.vx = -dir * state.rng.range(1.0, 5.5);
    b.vy = state.rng.range(-1, 1) > 0 ? state.rng.range(2.5, 8) : -state.rng.range(2.5, 8);
    b.vz = state.rng.range(1.2, 5.0);
  }
  b.spinX = 0;
  b.spinY = 0;
  b.spinZ = 0;
  b.rolling = false;
  b.ownerId = null;
  b.lastTouchTeam = best.team;
  b.lastTouchPlayerId = best.id;
  b.lastKickId = best.id;
  b.lastKickTime = state.time;
  b.noControlUntil = state.time + 0.08;
  b.looseSince = state.time;
  setAnim(best, 'tackle', 0.32, state.time);
  state.debug.lastBlock = distGoal;
  return true;
}

export function executeShot(state: MatchState, shooter: PlayerState, opts: ShotOptions): void {
  if (!shooter.onPitch) return;
  const lp = state.lastPass;
  const originKey = state.pendingPass
    ? `pass:${state.pendingPass.kind}`
    : state.deflectedShot
      ? 'rebound'
      : lp && lp.toId === shooter.id && state.time - lp.time < 8
        ? `recv:${lp.kind ?? 'pass'}`
        : state.ball.ownerId === shooter.id
          ? 'dribble'
          : 'loose';
  state.debug.shotOrigins[originKey] = (state.debug.shotOrigins[originKey] ?? 0) + 1;
  if (state.debug.shotLog.length < 90) {
    let nopp = 99;
    for (const o of state.onPitch) {
      if (o.team === shooter.team) continue;
      const dd = Math.hypot(o.x - shooter.x, o.y - shooter.y);
      if (dd < nopp) nopp = dd;
    }
    const gx0 = goalX(teamOf(state, shooter.team).attackDir);
    state.debug.shotLog.push(
      `${state.time.toFixed(0)} ${shooter.team[0]} ${originKey} from(${shooter.x.toFixed(0)},${shooter.y.toFixed(0)}) d=${Math.hypot(gx0 - shooter.x, shooter.y).toFixed(0)} nopp=${nopp.toFixed(1)} sincePass=${lp ? (state.time - lp.time).toFixed(1) : '-'} ${opts.header ? 'HDR' : ''}${opts.penalty ? 'PEN' : ''}${opts.freeKick ? 'FK' : ''}`,
    );
  }
  finalizeStaleShot(state);
  resolveWoodworkMiss(state);
  state.deflectedShot = null;
  state.pendingPass = null;

  const team = teamOf(state, shooter.team);
  const dir = team.attackDir;
  const gx = goalX(dir);
  const origin = kickOrigin(state, shooter, !!opts.fromAir);
  const distGoal = Math.hypot(gx - origin.x, origin.y);
  const T = (() => {
    if (opts.penalty) return 0.42;
    if (opts.header) return clamp(distGoal / 20, 0.3, 1.15);
    const avg = opts.speed ?? 24 + shooter.attrs.shooting * 0.03 + state.rng.range(0, 2.5);
    return clamp(distGoal / (avg * 0.88), 0.22, 1.45);
  })();

  // Aim error.
  const errY = opts.errorY ?? 0;
  const errZ = opts.errorZ ?? 0;
  let aimY = opts.aimY + (opts.penalty ? 0 : state.rng.gauss(0, errY));
  let aimZ = opts.aimZ + (opts.penalty ? 0 : state.rng.gauss(0, errZ));
  if (opts.forcedOffTarget) {
    aimY = opts.aimY;
    aimZ = opts.aimZ;
  }
  aimY = clamp(aimY, -5.2, 5.2);
  aimZ = clamp(aimZ, 0.16, 3.4);
  const targetX = gx + dir * 0.45;
  const targetY = aimY;
  const targetZ = aimZ;

  // Spin: a little sidespin/backspin for flavour; solver accounts for it.
  const ux = (targetX - origin.x) / (Math.hypot(targetX - origin.x, targetY - origin.y) || 1);
  const uy = (targetY - origin.y) / (Math.hypot(targetX - origin.x, targetY - origin.y) || 1);
  const back = opts.header || opts.penalty ? 0 : state.rng.range(3, 11);
  const bs = backspin(ux, uy, back);
  let spinX = bs.sx;
  let spinY = bs.sy;
  let spinZ = opts.penalty || opts.header ? 0 : state.rng.range(-9, 9);
  if (opts.penalty && opts.keeperDiveY !== undefined) {
    // A bit of curl around the keeper for show.
    spinZ = state.rng.range(-6, 6);
  }

  const sol = solveLaunch(origin.x, origin.y, origin.z, clamp(targetX, -FIELD.halfLength - 0.8, FIELD.halfLength + 0.8), targetY, targetZ, T, spinX, spinY, spinZ);
  let vx = sol.vx;
  let vy = sol.vy;
  let vz = sol.vz;
  // Clamp launch speed to plausible shot range.
  const sp = Math.hypot(vx, vy, vz);
  const spMin = opts.header ? 12 : 21;
  const spMax = 33.5;
  if (sp > spMax) {
    const k = spMax / sp;
    vx *= k;
    vy *= k;
    vz *= k;
  } else if (sp < spMin && !opts.header) {
    const k = Math.min(1.2, spMin / Math.max(0.1, sp));
    vx *= k;
    vy *= k;
  }

  const onTarget = !opts.forcedOffTarget && Math.abs(aimY) <= FIELD.goalHalf - 0.12 && aimZ <= FIELD.goalHeight - 0.12;
  if (onTarget) state.debug.gkOnTarget++;

  const b = state.ball;
  b.x = origin.x;
  b.y = origin.y;
  b.z = origin.z;
  b.vx = vx;
  b.vy = vy;
  b.vz = vz;
  b.spinX = spinX;
  b.spinY = spinY;
  b.spinZ = spinZ;
  b.rolling = false;
  beginKick(state, shooter);
  setLastTouch(state, shooter);

  const shot: ShotState = {
    shooterId: shooter.id,
    team: shooter.team,
    xg: opts.xg,
    fromX: origin.x,
    fromY: origin.y,
    header: !!opts.header,
    penalty: !!opts.penalty,
    freeKick: !!opts.freeKick,
    onTarget,
    launchedAt: state.time,
    keeperId: null,
    keeperDone: false,
    woodwork: false,
    resolved: false,
    forcedSave: !!opts.keeperSaveForced,
  };
  state.pendingShot = shot;

  const keeper = keeperOf(state, otherSide(shooter.team));
  if (keeper) {
    shot.keeperId = keeper.id;
    if (opts.keeperDiveY !== undefined) {
      keeper.overrideX = keeper.x;
      keeper.overrideY = clamp(opts.keeperDiveY, -4.4, 4.4);
      keeper.overrideUntil = state.time + Math.max(0.6, T + 0.35);
      setAnim(keeper, 'dive', 0.7, state.time);
    } else {
      // Keeper reads the shot: dive toward the predicted crossing point with
      // an attribute-driven error.
      // Dive target = predicted crossing point on the goal line.
      const tK = vx !== 0 ? (gx - origin.x) / vx : 0.5;
      let predictedY = origin.y + vy * clamp(tK, 0.05, 1.6);
      const gkAttr = keeper.attrs.goalkeeping;
      const sigma = clamp(1.05 - gkAttr * 0.0095, 0.25, 0.9);
      predictedY += state.rng.gauss(0, sigma);
      // High shots are harder to reach: dive stays low but reach handles height.
      keeper.overrideX = keeper.x + dir * 0.15;
      keeper.overrideY = clamp(predictedY, -4.4, 4.4);
      keeper.overrideUntil = state.time + Math.max(0.65, T + 0.3);
      setAnim(keeper, 'dive', 0.65, state.time);
    }
  }

  // Stats + event at strike.
  team.stats.shots++;
  team.stats.xg += opts.xg;
  const detail: Record<string, string | number | boolean | null> = {
    xg: round(opts.xg, 2),
    distance: round(distGoal, 1),
  };
  if (opts.header) detail.header = true;
  if (opts.penalty) detail.penalty = true;
  if (opts.freeKick) detail.freeKick = true;
  emitEvent(state, 'shot', { team: shooter.team, playerId: shooter.id, detail });
  setAnim(shooter, 'kick', 0.28, state.time);
  shooter.actionCooldown = state.time + 0.25;

  if (!opts.penalty && !opts.noBlock) {
    const blocked = tryBlockShot(state, shooter, origin.x, origin.y, targetX, targetY, sp);
    if (blocked) return;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Owned ball / possession helpers
// ─────────────────────────────────────────────────────────────────────────────

export function giveBallTo(state: MatchState, p: PlayerState): void {
  const b = state.ball;
  b.ownerId = p.id;
  b.lastTouchTeam = p.team;
  b.lastTouchPlayerId = p.id;
  b.lastKickId = p.id;
  b.lastKickTime = state.time;
  b.z = R;
  b.vz = 0;
  b.spinX = 0;
  b.spinY = 0;
  b.spinZ = 0;
  const lead = 0.42;
  b.x = clamp(p.x + Math.cos(p.facing) * lead, -FIELD.halfLength + 0.5, FIELD.halfLength - 0.5);
  b.y = clamp(p.y + Math.sin(p.facing) * lead, -FIELD.halfWidth + 0.5, FIELD.halfWidth - 0.5);
  b.vx = p.vx;
  b.vy = p.vy;
  b.noControlUntil = 0;
  b.looseSince = 0;
  b.rolling = true;
  p.actionCooldown = Math.max(p.actionCooldown, state.time + CADENCE.settleMin);
  p.controlCooldown = 0;
  if (p.isGK) {
    p.holdUntil = state.time + state.rng.range(CADENCE.keeperHoldMin, CADENCE.keeperHoldMax);
  }
}

/** Keep the ball just ahead of the carrier's feet each tick. */
export function updateOwnedBall(state: MatchState, dt: number): void {
  const b = state.ball;
  if (!b.ownerId) return;
  const p = state.byId.get(b.ownerId);
  if (!p || !p.onPitch) {
    b.ownerId = null;
    b.looseSince = state.time;
    return;
  }
  const lead = p.isGK ? 0.28 : 0.36 + Math.min(0.34, p.speed * 0.05);
  const tx = clamp(p.x + Math.cos(p.facing) * lead, -FIELD.halfLength + 0.35, FIELD.halfLength - 0.35);
  const ty = clamp(p.y + Math.sin(p.facing) * lead, -FIELD.halfWidth + 0.35, FIELD.halfWidth - 0.35);
  const oldX = b.x;
  const oldY = b.y;
  const k = 1 - Math.exp(-26 * dt);
  b.x += (tx - b.x) * k;
  b.y += (ty - b.y) * k;
  b.z = R;
  b.vz = 0;
  const inv = 1 / Math.max(dt, 1e-4);
  b.vx = clamp((b.x - oldX) * inv, -12, 12);
  b.vy = clamp((b.y - oldY) * inv, -12, 12);
  b.spinX = -b.vy / R;
  b.spinY = b.vx / R;
  b.spinZ = 0;
  b.rolling = true;
  b.lastTouchTeam = p.team;
  b.lastTouchPlayerId = p.id;
}

// ─────────────────────────────────────────────────────────────────────────────
// Tackles & fouls
// ─────────────────────────────────────────────────────────────────────────────

export interface FoulInfo {
  offenderId: string;
  victimId: string;
  x: number;
  y: number;
  slide: boolean;
}

/**
 * Defender tackling logic. Called every few ticks. Returns foul info if a foul
 * was committed (the caller then awards the free kick / penalty).
 */
export function attemptTackles(state: MatchState): FoulInfo | null {
  if (state.mode !== 'play') return null;
  const b = state.ball;
  if (!b.ownerId) return null;
  const carrier = state.byId.get(b.ownerId);
  if (!carrier || !carrier.onPitch || carrier.isGK) return null;
  const carrierTeam = carrier.team;
  const defSide = otherSide(carrierTeam);
  const defTeam = teamOf(state, defSide);
  const dir = defTeam.attackDir;
  // Team-level challenge lock: defenders jockey and only commit occasionally.
  if (state.time < defTeam.tackleLockUntil) return null;

  // Only the closest defender challenges the carrier — others hold shape or
  // mark. Slide tackles can be launched from slightly further out.
  let best: PlayerState | null = null;
  let bestD = 99;
  let bestCanSlide = false;
  for (const o of state.onPitch) {
    if (o.team !== defSide) continue;
    if (o.tackleCooldown > 0) continue;
    const d = Math.hypot(o.x - carrier.x, o.y - carrier.y);
    const canSlide = !o.isGK && o.slideCooldown <= 0 && carrier.speed > 5.0;
    const reach = o.isGK
      ? 1.9
      : 1.12 + (o.attrs.defending - 50) * 0.0024 + (carrier.speed > 5 ? 0.2 : 0) + (canSlide ? 0.14 : 0);
    if (d > reach) continue;
    if (o.isGK) {
      // Keeper only comes out to challenge inside their own box.
      if (!inOwnBox(defTeam, carrier.x, carrier.y)) continue;
    }
    const score = d - (canSlide ? 0.12 : 0);
    if (score < bestD) {
      bestD = score;
      best = o;
      bestCanSlide = canSlide;
    }
  }
  if (!best) return null;
  const def = best;
  state.debug.tackleRolls++;
  if (state.debug.tackleLog.length < 80) {
    state.debug.tackleLog.push(`${state.time.toFixed(1)} ${defSide} spd=${carrier.speed.toFixed(1)} d=${bestD.toFixed(2)} role=${def.role} slide=${bestCanSlide} x=${carrier.x.toFixed(0)} y=${carrier.y.toFixed(0)} bp=${carrierProgress(state, carrier, dir).toFixed(2)}`);
  }
  // Commit roll: a defender jockeying a running carrier rarely dives in; a
  // slow / receiving carrier or one dribbling into a dangerous area is much
  // more likely to be challenged.
  const danger = carrierProgress(state, carrier, dir) < 0.34;
  const commitBase = carrier.speed < 3.6 ? 0.15 : danger ? 0.46 : 0.07;
  if (!state.rng.chance(clamp(commitBase + (def.attrs.aggression - 50) * 0.0026 + (def.attrs.decisions - 50) * 0.0014, 0.05, 0.9))) {
    state.debug.tackleCommitFails++;
    def.tackleCooldown = state.rng.range(4.5, 7.5);
    defTeam.tackleLockUntil = state.time + state.rng.range(5.0, 8.0);
    return null;
  }

  // Slide tackle decision: occasional, more likely against a breaking carrier.
  // Defenders are careful inside their own box (fewer penalties).
  const carrierInDefBox = inOwnBox(defTeam, carrier.x, carrier.y);
  let slide = false;
  if (bestCanSlide && carrier.speed > 4.6 && (!carrierInDefBox || state.rng.chance(0.05))) {
    const danger = carrierProgress(state, carrier, dir) > 0.52 || carrierInDefBox;
    if (danger && state.rng.chance(0.45 + (def.attrs.aggression - 50) * 0.003)) slide = true;
  }
  def.tackleCooldown = state.rng.range(26.0, 36.0) + (slide ? 2.0 : 0);
  def.lastTackleTime = state.time;
  defTeam.tackleLockUntil = state.time + state.rng.range(28.0, 42.0);
  state.debug.tackleAttempts++;
  if (slide) {
    def.slideCooldown = CADENCE.slideCooldown;
    setAnim(def, 'slide', 0.6, state.time);
  } else {
    setAnim(def, 'tackle', 0.34, state.time);
  }

  // Win probability.
  const defScore =
    def.attrs.defending * 0.56 + def.attrs.physical * 0.26 + def.attrs.decisions * 0.18 + (def.isGK ? def.attrs.goalkeeping * 0.2 : 0);
  const attScore =
    carrier.attrs.dribbling * 0.58 + carrier.attrs.physical * 0.18 + carrier.attrs.pace * 0.14 + carrier.attrs.composure * 0.1;
  const speedEdge = clamp((carrier.speed - 4.5) * 4.5, -6, 9);
  const stamDiff = (def.stamina - carrier.stamina) * 0.06;
  let successP = 0.46 + (defScore - attScore) * 0.0075 - speedEdge * 0.012 + stamDiff * 0.01;
  if (slide) successP += 0.08;
  if (def.isGK) successP = clamp(0.62 + (def.attrs.goalkeeping - 65) * 0.004, 0.45, 0.85);
  successP = clamp(successP, 0.2, 0.82);

  // Foul probability (conditional on an attempt).
  let foulP = 0.13 + (def.attrs.aggression - 50) * 0.0018 + (carrier.speed > 5.2 ? 0.025 : 0) - (def.attrs.defending - 50) * 0.001;
  if (slide) foulP += 0.09;
  if (def.isGK) foulP = 0.04;
  if (carrierInDefBox) foulP *= 0.07;
  foulP = clamp(foulP, 0.02, 0.5);

  const roll = state.rng.next();
  if (roll < foulP) {
    // FOUL
    state.debug.tackleFouls++;
    const fx = clamp(carrier.x, -FIELD.halfLength + 1.5, FIELD.halfLength - 1.5);
    const fy = clamp(carrier.y, -FIELD.halfWidth + 1, FIELD.halfWidth - 1);
    state.ball.ownerId = null;
    state.ball.x = fx;
    state.ball.y = fy;
    state.ball.z = R;
    state.ball.vx = 0;
    state.ball.vy = 0;
    state.ball.vz = 0;
    state.ball.looseSince = state.time;
    state.ball.lastTouchTeam = def.team;
    state.ball.lastTouchPlayerId = def.id;
    state.pendingPass = null;
    state.lastPass = null;
    setAnim(carrier, 'down', 0.55, state.time);
    adjustRating(state, carrier, -0.02);
    return { offenderId: def.id, victimId: carrier.id, x: fx, y: fy, slide };
  }

  if (roll < foulP + successP * (1 - foulP)) {
    // SUCCESSFUL TACKLE
    state.debug.tackleSuccess++;
    const wasCarrierInOwnThird = carrierProgress(state, carrier, dir) > 0.66;
    const inBox = inOwnBox(defTeam, carrier.x, carrier.y);
    defTeam.stats.tackles++;
    adjustRating(state, def, inBox || wasCarrierInOwnThird ? 0.14 : 0.07);
    adjustRating(state, carrier, -0.03);
    state.pendingPass = null;
    state.lastPass = null;
    state.deflectedShot = null;
    giveBallTo(state, def);
    def.actionCooldown = state.time + 0.16;
    setAnim(def, 'tackle', 0.3, state.time);
    // Counter-press window for the dispossessed side.
    const attTeam = teamOf(state, carrierTeam);
    attTeam.pressUntil = state.time + 2.0 + PRESSING_VALUE[attTeam.tactics.pressing] * 0.35;
    defTeam.wonBallAt = state.time;
    // Key tackle event in dangerous areas.
    if ((inBox || wasCarrierInOwnThird) && state.rng.chance(0.72)) {
      emitEvent(state, 'key_tackle', {
        team: def.team,
        playerId: def.id,
        secondaryPlayerId: carrier.id,
        detail: { zone: inBox ? 'box' : 'final_third' },
      });
      adjustRating(state, def, 0.08);
    } else if (state.time - defTeam.wonBallAt < 0.01 && state.rng.chance(0.18)) {
      // Quick counter-winning tackle.
      emitEvent(state, 'key_tackle', {
        team: def.team,
        playerId: def.id,
        secondaryPlayerId: carrier.id,
        detail: { zone: 'counter' },
      });
    }
    return null;
  }

  // MISSED TACKLE — carrier keeps going.
  state.debug.tackleMiss++;
  return null;
}

function inOwnBox(defTeam: TeamState, x: number, y: number): boolean {
  const ownX = -defTeam.attackDir * FIELD.halfLength;
  const dx = (x - ownX) * defTeam.attackDir;
  return dx >= 0 && dx <= FIELD.penaltyDepth && Math.abs(y) <= FIELD.penaltyHalfWidth;
}

/** 0 = own goal line, 1 = opponent goal line for `dir`. */
function carrierProgress(state: MatchState, carrier: PlayerState, dir: 1 | -1): number {
  return clamp(dir === 1 ? (carrier.x + FIELD.halfLength) / (FIELD.halfLength * 2) : (FIELD.halfLength - carrier.x) / (FIELD.halfLength * 2), 0, 1);
}

// ─────────────────────────────────────────────────────────────────────────────
// Substitutions
// ─────────────────────────────────────────────────────────────────────────────

export function performSubstitution(state: MatchState, team: TeamSide, outId: string, inId: string): boolean {
  // Substitutions are allowed during play and at half-time, never at full time.
  if (state.phase === 'fulltime') return false;
  if (team !== 'home' && team !== 'away') return false;
  const t = teamOf(state, team);
  if (t.subsUsed >= MAX_SUBS) return false;
  if (!outId || !inId || outId === inId) return false;
  if (!t.bench.includes(inId)) return false;
  const outP = state.byId.get(outId);
  const inP = state.byId.get(inId);
  if (!outP || !inP) return false;
  if (!outP.onPitch || outP.team !== team || outP.sentOff) return false;
  if (inP.onPitch || inP.team !== team) return false;
  const idx = state.onPitch.indexOf(outP);
  if (idx < 0) return false;

  // Inherit the outgoing player's role & slot (formation does not change in-match).
  inP.onPitch = true;
  inP.subbedIn = true;
  inP.role = outP.role;
  inP.isGK = outP.isGK;
  inP.slotId = outP.slotId;
  inP.slotX = outP.slotX;
  inP.slotY = outP.slotY;
  inP.slotLine = outP.slotLine;
  inP.x = outP.x;
  inP.y = outP.y;
  inP.vx = outP.vx;
  inP.vy = outP.vy;
  inP.facing = outP.facing;
  inP.targetX = outP.targetX;
  inP.targetY = outP.targetY;
  inP.restartX = outP.restartX;
  inP.restartY = outP.restartY;
  inP.restartIntent = outP.restartIntent;
  inP.overrideUntil = 0;
  inP.tackleCooldown = 0.4;
  inP.slideCooldown = 0;
  inP.controlCooldown = 0;
  inP.actionCooldown = state.time + 0.3;
  inP.anim = null;
  inP.animUntil = 0;
  inP.rating = inP.baseRating;
  inP.runTimer = 0;

  outP.onPitch = false;
  outP.secondsPlayed = Math.max(outP.secondsPlayed, 0);
  outP.vx = 0;
  outP.vy = 0;

  state.onPitch.splice(idx, 1, inP);
  t.bench = t.bench.filter((id) => id !== inId);
  t.subsUsed++;

  // If the outgoing player had the ball, the incoming player takes over.
  if (state.ball.ownerId === outId) {
    state.ball.ownerId = inId;
    state.ball.lastTouchPlayerId = inId;
  }

  emitEvent(state, 'substitution', {
    team,
    playerId: inId,
    secondaryPlayerId: outId,
    detail: { inId, outId },
  });
  return true;
}
