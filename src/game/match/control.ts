/**
 * Ball contacts: goalkeeper saves & claims, headers, pass reception /
 * interception / deflections, and loose-ball claims. Runs each tick while the
 * ball is not owned (and no shot is being resolved by the keeper).
 */
import type { TeamSide } from '../types';
import {
  computeXG,
  executePass,
  executeShot,
  giveBallTo,
  pressureOn,
  resolveWoodworkMiss,
  setAnim,
  setLastTouch,
} from './actions';
import { awardOffside } from './restarts';
import { emitEvent, otherSide, progressOf, teamOf } from './state';
import { adjustRating } from './ratings';
import { BALL, CADENCE, FIELD, PRESSING_VALUE } from './constants';
import { clamp } from './math';
import type { MatchState, PlayerState } from './types';

const R = BALL.radius;

/** Chance that defender p cuts out pass when the ball is distToBall away. */
function interceptionProb(state: MatchState, p: PlayerState, pass: NonNullable<MatchState['pendingPass']>, distToBall: number): number {
  const speed = Math.hypot(state.ball.vx, state.ball.vy);
  const def = p.attrs.defending;
  let intP =
    0.024 +
    (def - 50) * 0.0032 +
    (p.attrs.decisions - 50) * 0.0018 +
    (p.attrs.vision - 50) * 0.001 +
    (p.attrs.physical - 50) * 0.0006;
  intP -= clamp((speed - 14) * 0.012, 0, 0.2);
  intP += clamp((1.35 - distToBall) * 0.22, 0, 0.22);
  if (pass.kind === 'throw') intP -= 0.04;
  return clamp(intP, 0.03, 0.72);
}

/** Defender p wins the ball from the pass. */
function completeInterception(state: MatchState, p: PlayerState, pass: NonNullable<MatchState['pendingPass']>): void {
  const defTeam = teamOf(state, p.team);
  const atkTeam = teamOf(state, pass.fromTeam);
  defTeam.stats.interceptions++;
  state.debug.interceptions++;
  state.debug.passIntercepted++;
  adjustRating(state, p, 0.06);
  state.pendingPass = null;
  state.lastPass = null;
  state.deflectedShot = null;
  giveBallTo(state, p);
  p.actionCooldown = state.time + state.rng.range(0.12, 0.26);
  atkTeam.pressUntil = state.time + 2.0 + PRESSING_VALUE[atkTeam.tactics.pressing] * 0.35;
  defTeam.wonBallAt = state.time;
}

// ─────────────────────────────────────────────────────────────────────────────
// Keeper save resolution (for shots in flight)
// ─────────────────────────────────────────────────────────────────────────────

export function tryKeeperSave(state: MatchState): void {
  const shot = state.pendingShot;
  // The keeper reacts to the ACTUAL trajectory, not the intended aim: any shot
  // heading towards the frame gets a save attempt.
  if (!shot || shot.resolved || shot.keeperDone) return;
  const b = state.ball;
  const dir = teamOf(state, shot.team).attackDir;
  const keeper = shot.keeperId ? state.byId.get(shot.keeperId) : null;
  if (!keeper || !keeper.onPitch || shot.keeperDone) return;

  // Only evaluate when the ball is at the keeper's plane.
  const rel = (b.x - keeper.x) * dir; // >0 means the ball is already past the keeper
  if (rel < -0.75 || rel > 0.9) return;
  if (b.vx * dir <= 0) return;
  const tToPlane = (keeper.x - b.x) / (b.vx || 1e-6);
  if (tToPlane < -0.07 || tToPlane > 0.12) return;
  // Judge the shot by where it crosses the GOAL LINE (the keeper's dive target
  // is set to that crossing point), not by where it passes the keeper's plane.
  state.debug.gkWindow++;
  const gx = dir * FIELD.halfLength;
  const tGoal = clamp((gx - b.x) / (b.vx || 1e-6), 0, 0.5);
  const yC = b.y + b.vy * tGoal;
  const zC = b.z + b.vz * tGoal - 0.5 * BALL.gravity * tGoal * tGoal;
  // Heading wide / over: no save needed (it will be a goal kick / corner).
  if (zC > FIELD.goalHeight + 0.1 || Math.abs(yC) > FIELD.goalHalf + 0.12) {
    shot.keeperDone = true;
    return;
  }
  const dy = Math.abs(yC - keeper.y);
  const gk = keeper.attrs.goalkeeping;
  const reachY = 2.42 + gk * 0.0044; // ~2.7-2.85 m
  const reachZ = 2.3 + gk * 0.0015;
  const withinReach = dy <= reachY && zC <= reachZ;
  if (state.debug.gkLog.length < 60) {
    state.debug.gkLog.push(
      `${shot.penalty ? 'PEN' : shot.header ? 'HDR' : 'SHOT'} from(${shot.fromX.toFixed(0)},${shot.fromY.toFixed(0)}) k=(${keeper.x.toFixed(1)},${keeper.y.toFixed(1)}) ov=(${keeper.overrideX.toFixed(1)},${keeper.overrideY.toFixed(1)}) yC=${yC.toFixed(2)} zC=${zC.toFixed(2)} dy=${dy.toFixed(2)} reach=${reachY.toFixed(2)} t=${(state.time - shot.launchedAt).toFixed(2)} ${withinReach ? '' : 'NO_REACH'}`,
    );
  }
  if (!withinReach && !shot.forcedSave) {
    state.debug.gkNoReach++;
    shot.keeperDone = true;
    return;
  }

  // Save probability: keeper quality, placement, power, reaction time, proximity.
  const placement = clamp(Math.abs(yC) / FIELD.goalHalf, 0, 1);
  const speed = Math.hypot(b.vx, b.vy, b.vz);
  const power = clamp((speed - 18) / 14, 0, 1);
  const flight = state.time - shot.launchedAt;
  const timeFactor = clamp((flight - 0.2) / 0.55, 0, 1);
  const proximity = clamp(1 - dy / Math.max(0.35, reachY), 0, 1);
  let saveP =
    0.34 +
    gk * 0.005 +
    (1 - placement) * 0.26 +
    timeFactor * 0.17 -
    power * 0.1 +
    proximity * 0.18;
  if (shot.header) saveP += 0.1;
  if (shot.freeKick) saveP += 0.02;
  if (shot.penalty) saveP = 0.99;
  saveP = clamp(saveP, 0.12, 0.96);

  const saved = shot.forcedSave || state.rng.chance(saveP);
  if (!saved) {
    state.debug.gkBeaten++;
    shot.keeperDone = true;
    setAnim(keeper, 'dive', 0.55, state.time);
    return;
  }

  // ── SAVE ──────────────────────────────────────────────────────────────────
  state.debug.gkSaved++;
  shot.resolved = true;
  shot.keeperDone = true;
  const shootingTeam = teamOf(state, shot.team);
  const keeperTeam = teamOf(state, keeper.team);
  shootingTeam.stats.shotsOnTarget++;
  keeperTeam.stats.saves++;
  state.pendingShot = null;
  state.pendingPass = null;
  state.lastPass = null;
  keeper.overrideUntil = 0;
  keeper.vx = 0;
  keeper.vy = 0;
  keeper.x = clamp(keeper.x, -FIELD.halfLength + 0.6, FIELD.halfLength - 0.6);
  keeper.y = clamp(yC, -FIELD.goalHalf - 0.3, FIELD.goalHalf + 0.3);

  const speedNow = Math.hypot(b.vx, b.vy);
  const catchP = clamp(0.82 - (speedNow - 19) * 0.012 + (gk - 60) * 0.003 - placement * 0.13, 0.38, 0.95);
  const parry = shot.penalty ? state.rng.chance(0.25) : !state.rng.chance(catchP);
  emitSave(state, keeper, shot.shooterId, shot.penalty, parry);
  adjustRating(state, keeper, parry ? 0.17 : 0.25);
  if (shot.penalty) adjustRating(state, keeper, 0.18);
  adjustRating(state, state.byId.get(shot.shooterId), -0.04);
  setAnim(keeper, 'dive', 0.65, state.time);

  if (!parry) {
    // Clean catch: keeper takes possession and will distribute.
    state.deflectedShot = null;
    giveBallTo(state, keeper);
    keeper.holdUntil = state.time + state.rng.range(CADENCE.keeperHoldMin, CADENCE.keeperHoldMax);
    keeper.anim = 'dive';
    keeper.animUntil = state.time + 0.6;
    state.debug.savesCaught++;
    state.aiDirty = true;
    return;
  }

  // Parry: push the ball back into play; rebound is live. Sometimes the keeper
  // turns it behind for a corner.
  state.deflectedShot = { shooterId: shot.shooterId, team: shot.team, time: state.time, kind: 'parry' };
  // Push the rebound away from the danger zone and towards the side it is
  // already on (not back through the middle for a tap-in).
  const awaySide = yC >= 0 ? 1 : -1;
  const side = state.rng.chance(0.78) ? awaySide : -awaySide;
  b.x = clamp(keeper.x + dir * 0.25, -FIELD.halfLength + 0.6, FIELD.halfLength - 0.6);
  b.y = clamp(yC + side * state.rng.range(0.2, 0.8), -FIELD.halfWidth + 0.5, FIELD.halfWidth - 0.5);
  b.z = state.rng.range(0.2, 0.7);
  if (state.rng.chance(0.2)) {
    // Parried behind for a corner: always away from the centre of the goal.
    b.vx = dir * state.rng.range(5.5, 9.0);
    b.vy = awaySide * state.rng.range(4.6, 7.4);
    b.vz = state.rng.range(0.5, 2.0);
  } else {
    b.vx = -dir * state.rng.range(4.0, 9.0);
    b.vy = side * state.rng.range(3.5, 8.0);
    b.vz = state.rng.range(0.6, 2.8);
  }
  b.spinX = 0;
  b.spinY = 0;
  b.spinZ = 0;
  b.rolling = false;
  b.lastTouchTeam = keeper.team;
  b.lastTouchPlayerId = keeper.id;
  b.lastKickId = keeper.id;
  b.lastKickTime = state.time;
  b.noControlUntil = state.time + 0.1;
  b.looseSince = state.time;
  state.debug.savesParried++;
  state.aiDirty = true;
}

function emitSave(state: MatchState, keeper: PlayerState, shooterId: string, penalty: boolean, parry: boolean): void {
  emitEvent(state, 'save', {
    team: keeper.team,
    playerId: keeper.id,
    secondaryPlayerId: shooterId,
    detail: { ...(parry ? { parry: true } : {}), ...(penalty ? { penalty: true } : {}) },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Goalkeeper claiming crosses / loose balls
// ─────────────────────────────────────────────────────────────────────────────

function tryGKClaim(state: MatchState): boolean {
  const b = state.ball;
  if (b.z > 2.75) return false;
  for (const p of state.onPitch) {
    if (!p.isGK || p.controlCooldown > state.time) continue;
    if (p.id === b.lastKickId && state.time - b.lastKickTime < 0.25) continue;
    const team = teamOf(state, p.team);
    const inArea = Math.abs(b.x - -team.attackDir * FIELD.halfLength) < FIELD.penaltyDepth + 0.6 && Math.abs(b.y) < FIELD.penaltyHalfWidth + 0.8;
    if (!inArea) continue;
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    const reach = 1.85 + (p.attrs.goalkeeping - 60) * 0.004;
    if (d > reach) continue;
    // Claimed cleanly (keeper's hands).
    const pass = state.pendingPass;
    if (pass && pass.fromTeam !== p.team) {
      // Cross / through ball gathered by the keeper.
      adjustRating(state, p, 0.03);
    }
    resolveWoodworkMiss(state);
    if (state.pendingPass) state.debug.passGKClaim++;
    state.pendingPass = null;
    state.lastPass = null;
    state.deflectedShot = null;
    state.pendingShot = null;
    giveBallTo(state, p);
    p.holdUntil = state.time + state.rng.range(CADENCE.keeperHoldMin, CADENCE.keeperHoldMax);
    p.anim = null;
    p.animUntil = 0;
    state.aiDirty = true;
    return true;
  }
  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
// Headers
// ─────────────────────────────────────────────────────────────────────────────

function handleHeader(state: MatchState, p: PlayerState): void {
  const b = state.ball;
  const team = teamOf(state, p.team);
  const dir = team.attackDir;
  const gx = dir * FIELD.halfLength;
  const ownX = -dir * FIELD.halfLength;
  const distGoal = Math.hypot(gx - p.x, p.y);
  const prog = progressOf(p.x, dir);
  const pass = state.pendingPass;
  const attacking = pass ? pass.fromTeam === p.team : b.lastTouchTeam === p.team;
  const pressure = pressureOn(state, p);
  const physical = p.attrs.physical;
  const composure = p.attrs.composure;
  p.controlCooldown = state.time + 0.4;
  p.actionCooldown = state.time + 0.18;
  state.debug.headers++;
  setAnim(p, 'kick', 0.32, state.time);
  adjustRating(state, p, 0.02);

  // Attacker in the box: go for goal.
  // Do not attempt headers from impossible angles.
  const tightHeader = Math.abs(p.y) > 5.6 + Math.max(0, distGoal - 6) * 0.6;
  if (attacking && (prog > 0.68 || distGoal < 22) && !tightHeader) {
    let goForGoal = 0.36;
    if (distGoal > 13) goForGoal = 0.24;
    if (distGoal > 17) goForGoal = 0.14;
    goForGoal *= 0.72 + (physical / 100) * 0.36 + (composure / 100) * 0.2;
    if (state.rng.chance(clamp(goForGoal, 0.18, 0.9))) {
      const side = state.rng.chance(0.5) ? 1 : -1;
      const aimY = side * state.rng.range(1.85, 2.9);
      const aimZ = state.rng.range(0.35, 1.85);
      const xg = computeXG(p.x, p.y, dir, true);
      const skill = (physical * 0.5 + composure * 0.5) / 100;
      const errScale = clamp(1.85 - skill * 0.95, 0.6, 1.5);
      const fatigue = 1 + (1 - p.stamina / 100) * 0.25;
      executeShot(state, p, {
        aimY,
        aimZ,
        xg,
        header: true,
        fromAir: true,
        errorY: (1.24 + distGoal * 0.09 + pressure * 0.6) * errScale * fatigue,
        errorZ: (0.7 + distGoal * 0.055 + pressure * 0.35) * errScale * fatigue,
      });
      return;
    }
    // Otherwise try to head it down into a dangerous area for a teammate.
    let best: PlayerState | null = null;
    let bd = 1e9;
    for (const t of state.onPitch) {
      if (t.team !== p.team || t.id === p.id || t.isGK) continue;
      if (progressOf(t.x, dir) < 0.62) continue;
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      if (d < 3 || d > 18) continue;
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    if (best) {
      executePass(state, p, {
        kind: 'header',
        targetX: clamp(best.x + dir * 1.5, -FIELD.halfLength + 2, FIELD.halfLength - 2),
        targetY: clamp(best.y, -FIELD.halfWidth + 2, FIELD.halfWidth - 2),
        targetZ: 0.9,
        lofted: true,
        flightTime: clamp(bd / 13, 0.35, 0.9),
        receiverId: best.id,
        counted: true,
        fromAir: true,
        errorSigma: (1.2 + bd * 0.05) * (1.4 - physical * 0.004),
        backspin: 2,
      });
      return;
    }
    // No option: clear toward goal area edge.
    executePass(state, p, {
      kind: 'clearance',
      targetX: gx - dir * state.rng.range(12, 18),
      targetY: state.rng.range(-8, 8),
      targetZ: 0.8,
      lofted: true,
      flightTime: 0.8,
      counted: false,
      offsideExempt: true,
      fromAir: true,
      errorSigma: 2.2,
    });
    return;
  }

  // Under a high ball in our own box: sometimes head it behind for a corner
  // under pressure rather than risking a clearance straight to an attacker.
  if (!attacking && prog < 0.22 && state.rng.chance(0.08)) {
    const side = Math.sign(p.y || 0) || (state.rng.chance(0.5) ? 1 : -1);
    const targetX = ownX + dir * 0.6;
    const targetY = side * state.rng.range(7.6, 11.5);
    const d = Math.hypot(targetX - p.x, targetY - p.y);
    executePass(state, p, {
      kind: 'clearance',
      targetX,
      targetY,
      targetZ: 2.2,
      lofted: true,
      flightTime: clamp(d / 12, 0.7, 1.3),
      counted: false,
      offsideExempt: true,
      fromAir: true,
      errorSigma: 0.7,
      backspin: 2,
      sideSpin: state.rng.range(-3, 3),
    });
    return;
  }

  // Defending a ball in our own third: usually head clear, upfield and wide;
  // sometimes try to nod it to a team-mate instead of hoofing it.
  if (!attacking && (prog < 0.46 || distGoal < 30) && state.rng.chance(0.62)) {
    const side = Math.sign(p.y || 0) || (state.rng.chance(0.5) ? 1 : -1);
    const targetX = clamp(gx - dir * state.rng.range(26, 42), -FIELD.halfLength + 10, FIELD.halfLength - 8);
    const targetY = side * state.rng.range(8, 24);
    const d = Math.hypot(targetX - p.x, targetY - p.y);
    state.debug.clearances++;
    executePass(state, p, {
      kind: 'clearance',
      targetX,
      targetY,
      targetZ: state.rng.range(1.0, 2.0),
      lofted: true,
      flightTime: clamp(d / 13, 0.85, 1.9),
      counted: false,
      offsideExempt: true,
      fromAir: true,
      errorSigma: (2.4 + d * 0.03) * (1.25 - physical * 0.002),
      backspin: 6,
      sideSpin: state.rng.range(-8, 8),
    });
    return;
  }

  // Middle third: head to a teammate (or knock down into space).
  let best: PlayerState | null = null;
  let bd = 1e9;
  for (const t of state.onPitch) {
    if (t.team !== p.team || t.id === p.id || t.isGK) continue;
    const d = Math.hypot(t.x - p.x, t.y - p.y);
    if (d < 3 || d > 20) continue;
    let openness = 99;
    for (const o of state.onPitch) {
      if (o.team === p.team) continue;
      const od = Math.hypot(o.x - t.x, o.y - t.y);
      if (od < openness) openness = od;
    }
    const score = -d * 0.04 + Math.min(openness, 6) * 0.2 + (progressOf(t.x, dir) - prog) * 0.7;
    if (score < bd) {
      bd = score;
      best = t;
    }
  }
  if (best) {
    const d = Math.hypot(best.x - p.x, best.y - p.y);
    executePass(state, p, {
      kind: 'header',
      targetX: clamp(best.x + best.vx * 0.2, -FIELD.halfLength + 2, FIELD.halfLength - 2),
      targetY: clamp(best.y + best.vy * 0.2, -FIELD.halfWidth + 2, FIELD.halfWidth - 2),
      targetZ: 0.8,
      lofted: true,
      flightTime: clamp(d / 13, 0.35, 0.95),
      receiverId: best.id,
      counted: true,
      fromAir: true,
      errorSigma: (1.2 + d * 0.05) * (1.4 - physical * 0.004),
      backspin: 2,
    });
  } else {
    executePass(state, p, {
      kind: 'clearance',
      targetX: gx - dir * state.rng.range(22, 34),
      targetY: p.y * 0.5,
      targetZ: 1.2,
      lofted: true,
      flightTime: 1.0,
      counted: false,
      offsideExempt: true,
      fromAir: true,
      errorSigma: 2.6,
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Main contact resolution
// ─────────────────────────────────────────────────────────────────────────────

export function resolveBallContacts(state: MatchState): void {
  if (state.mode !== 'play') return;
  const b = state.ball;
  if (b.ownerId) return;
  // A live shot is resolved by the keeper / goal frame; no other contacts.
  if (state.pendingShot && !state.pendingShot.resolved) {
    tryKeeperSave(state);
    return;
  }
  if (b.noControlUntil > state.time) return;

  // A pass that has run out of steam or outlived its purpose becomes a loose
  // ball so that it can never sit unattended forever.
  if (state.pendingPass) {
    const passAge = state.time - state.pendingPass.launchedAt;
    const sp = Math.hypot(b.vx, b.vy);
    const target = state.byId.get(state.pendingPass.targetId ?? '');
    const targetDist = target && target.onPitch ? Math.hypot(b.x - target.x, b.y - target.y) : 99;
    if (passAge > 5.0 || (sp < 0.35 && passAge > 1.7 && targetDist > 2.4)) {
      state.debug.passDead++;
      state.pendingPass = null;
      state.lastPass = null;
    }
  }

  // 1. Keeper claims.
  if (tryGKClaim(state)) return;

  // 2. Headers on aerial balls.
  if (b.z >= 1.28 && b.z <= 2.65 && b.vz <= 2.8) {
    let best: PlayerState | null = null;
    let bd = 99;
    const hdrPass = state.pendingPass;
    for (const p of state.onPitch) {
      if (p.isGK || p.controlCooldown > state.time) continue;
      if (p.id === b.lastKickId && state.time - b.lastKickTime < 0.22) continue;
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (d > 1.42) continue;
      // The intended receiver lets a dipping ball come down to control it
      // instead of automatically heading it.
      if (hdrPass && hdrPass.targetId === p.id && b.z < 1.95) continue;
      // Prefer the player closest to the ball; defenders get an aerial edge
      // when contesting a cross / long ball in their own box.
      let score = d;
      if (hdrPass && p.team !== hdrPass.fromTeam) score -= 0.5;
      if (score < bd) {
        bd = score;
        best = p;
      }
    }
    if (best) {
      const pass = state.pendingPass;
      if (pass && pass.fromTeam === best.team && pass.offsideIds.includes(best.id)) {
        awardOffside(state, best);
        return;
      }
      resolveWoodworkMiss(state);
      if (pass) {
        // A team-mate winning the header counts as a completed pass.
        if (pass.fromTeam === best.team && pass.counted && !pass.completed) {
          pass.completed = true;
          state.debug.passCompleted++;
          teamOf(state, best.team).stats.passesCompleted++;
          state.lastPass = { fromId: pass.fromId, fromTeam: pass.fromTeam, toId: best.id, time: state.time, kind: pass.kind };
        }
        state.debug.passHeaderEnd++;
      }
      handleHeader(state, best);
      return;
    }
  }

  // 3. Feet / chest control, interceptions and loose-ball claims.
  if (b.z > 1.3) return;
  const pass = state.pendingPass;
  let candidate: PlayerState | null = null;
  let bestScore = 99;
  let bestDist = 0;

  for (const p of state.onPitch) {
    if (p.isGK) continue;
    if (p.controlCooldown > state.time) continue;
    if (p.id === b.lastKickId && state.time - b.lastKickTime < 0.34) continue;
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    let radius: number;
    if (pass) {
      if (pass.fromTeam === p.team) {
        radius = pass.targetId === p.id ? 1.38 : 1.16;
      } else {
        radius = 1.3 + (p.attrs.defending - 50) * 0.002 + (p.attrs.decisions - 50) * 0.0015;
      }
    } else {
      radius = 1.18;
    }
    if (d > radius) continue;
    const score = d / radius;
    if (score < bestScore) {
      bestScore = score;
      candidate = p;
      bestDist = d;
    }
  }
  if (!candidate) return;
  const p = candidate;
  resolveWoodworkMiss(state);

  if (!pass) {
    // Loose ball claim.
    state.debug.looseClaims++;
    state.lastPass = null;
    state.deflectedShot = null;
    giveBallTo(state, p);
    p.actionCooldown = state.time + state.rng.range(0.45, 0.95);
    adjustRating(state, p, 0.01);
    return;
  }

  if (pass.fromTeam === p.team) {
    // Teammate receiving: offside first.
    if (pass.offsideIds.includes(p.id)) {
      awardOffside(state, p);
      return;
    }
    // A defender who is close enough to the ball can cut the pass out before
    // the receiver controls it (contested reception).
    let marker: PlayerState | null = null;
    let md = 99;
    for (const o of state.onPitch) {
      if (o.team === p.team || o.isGK || o.controlCooldown > state.time) continue;
      if (pass.checkedIds.includes(o.id)) continue;
      const d = Math.hypot(b.x - o.x, b.y - o.y);
      const rad = 1.34 + (o.attrs.defending - 50) * 0.002 + (o.attrs.decisions - 50) * 0.0015;
      if (d <= rad && d < md) {
        md = d;
        marker = o;
      }
    }
    if (marker) {
      pass.checkedIds.push(marker.id);
      // Harder to intercept when the intended receiver is clearly closer.
      const factor = md <= bestDist + 0.3 ? 0.6 : 0.38;
      if (state.rng.chance(interceptionProb(state, marker, pass, md) * factor)) {
        completeInterception(state, marker, pass);
        return;
      }
    }
    const pressure = pressureOn(state, p);
    const isTarget = pass.targetId === p.id;
    let controlP =
      (isTarget ? 0.95 : 0.84) +
      (p.attrs.composure - 50) * 0.001 +
      (p.attrs.decisions - 50) * 0.0006 +
      (p.attrs.dribbling - 50) * 0.0004;
    controlP -= pressure * 0.1;
    if (pass.kind === 'throw') controlP += 0.05;
    controlP = clamp(controlP, 0.55, 0.98);
    if (state.rng.chance(controlP)) {
      if (pass.counted && !pass.completed) {
        pass.completed = true;
        state.debug.passCompleted++;
        teamOf(state, p.team).stats.passesCompleted++;
      }
      state.lastPass = { fromId: pass.fromId, fromTeam: pass.fromTeam, toId: p.id, time: state.time, kind: pass.kind };
      state.pendingPass = null;
      state.deflectedShot = null;
      giveBallTo(state, p);
      // Settle on the ball: better first touch / composure → quicker control.
      const settle = clamp(
        1.32 + state.rng.range(0, 0.95) - (p.attrs.composure - 50) * 0.004 - pressure * 0.75 - (pass.kind === 'cross' ? 0.15 : 0),
        0.3,
        2.2,
      );
      p.actionCooldown = state.time + settle;
      adjustRating(state, p, 0.012);
      return;
    }
    // Failed first touch: the ball squirts loose; the same player cannot retry at once.
    p.controlCooldown = state.time + 0.32;
    state.debug.ctrlFailures++;
    state.debug.passControlFail++;
    setAnim(p, 'kick', 0.18, state.time);
    b.vx += state.rng.range(-1.8, 1.8);
    b.vy += state.rng.range(-1.8, 1.8);
    b.vz = Math.min(b.vz, 0.4);
    b.noControlUntil = state.time + 0.03;
    return;
  }

  // Opponent interception attempt. One roll per defender per pass.
  if (pass.checkedIds.includes(p.id)) return;
  pass.checkedIds.push(p.id);
  if (state.rng.chance(interceptionProb(state, p, pass, bestDist) * 0.7)) {
    completeInterception(state, p, pass);
    return;
  }
  // Failed interception: occasional deflection.
  if (state.rng.chance(0.14)) {
    state.debug.passDeflected++;
    b.lastTouchTeam = p.team;
    b.lastTouchPlayerId = p.id;
    b.lastKickId = p.id;
    b.lastKickTime = state.time;
    const atkDir = teamOf(state, pass.fromTeam).attackDir;
    if (pass.kind === 'cross' && state.rng.chance(0.45)) {
      // Deflected behind for a corner: always away from the goal centre.
      const awaySide = b.y >= 0 ? 1 : -1;
      b.vx = atkDir * state.rng.range(6.0, 9.5);
      b.vy = awaySide * state.rng.range(4.6, 7.0);
      b.vz = state.rng.range(0.4, 2.0);
    } else {
      b.vx = state.rng.range(-6, 6);
      b.vy = state.rng.range(-6, 6);
      b.vz = Math.max(0.4, b.vz + 1.4);
    }
    b.noControlUntil = state.time + 0.06;
    state.pendingPass = null;
    state.lastPass = null;
    setAnim(p, 'tackle', 0.26, state.time);
    return;
  }
  void bestDist;
  void setLastTouch;
}
