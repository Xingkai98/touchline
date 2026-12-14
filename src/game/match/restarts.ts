/**
 * Dead-ball flow: kickoffs, throw-ins, corners, goal kicks, free kicks,
 * penalties; goal / out-of-play / foul / offside handling; half ending on dead
 * balls. Also owns goal celebration timing and penalty planning.
 */
import type { CardRecord, GoalRecord, RestartType, TeamSide } from '../types';
import {
  emitEvent,
  eventClock,
  finishHalf,
  goalX,
  inOwnPenaltyArea,
  otherSide,
  ownGoalX,
  progressOf,
  teamOf,
  xFromProgress,
  playerOf,
} from './state';
import {
  computeXG,
  executePass,
  executeShot,
  keeperOf,
  passSigma,
  pressureOn,
  setAnim,
  setLastTouch,
  offsideCandidatesFor,
} from './actions';
import { effectiveTactics, restartShapeTarget } from './ai';
import { adjustRating, rateConceded } from './ratings';
import { BALL, CADENCE, FIELD, MAX_YELLOWS_PER_TEAM, PRESSING_VALUE } from './constants';
import { clamp, distance, round } from './math';
import type { FoulInfo } from './actions';
import type { MatchState, PlayerState, RestartState, Role, TeamState } from './types';

const R = BALL.radius;

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function moveTo(p: PlayerState, x: number, y: number, intent = 2): void {
  p.restartX = clamp(x, -FIELD.halfLength + 1.0, FIELD.halfLength - 1.0);
  p.restartY = clamp(y, -FIELD.halfWidth + 1.0, FIELD.halfWidth - 1.0);
  p.restartIntent = intent;
}

function sideLabelFor(team: TeamState, worldY: number): 'left' | 'right' {
  return worldY * team.attackDir < 0 ? 'left' : 'right';
}

function zeroBallAt(state: MatchState, x: number, y: number): void {
  const b = state.ball;
  b.ownerId = null;
  b.x = clamp(x, -FIELD.halfLength + 0.4, FIELD.halfLength - 0.4);
  b.y = clamp(y, -FIELD.halfWidth + 0.4, FIELD.halfWidth - 0.4);
  b.z = R;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.spinX = 0;
  b.spinY = 0;
  b.spinZ = 0;
  b.rolling = true;
  b.noControlUntil = 0;
  b.looseSince = 0;
  b.lastKickId = null;
  b.lastKickTime = -10;
}

function initRestart(
  state: MatchState,
  type: RestartType,
  teamSide: TeamSide,
  x: number,
  y: number,
  taker: PlayerState,
  total: number,
  extra: Partial<RestartState> = {},
): RestartState {
  const r: RestartState = {
    type,
    team: teamSide,
    timer: total,
    total,
    x: clamp(x, -FIELD.halfLength + 0.3, FIELD.halfLength - 0.3),
    y: clamp(y, -FIELD.halfWidth + 0.3, FIELD.halfWidth - 0.3),
    takerId: taker.id,
    direct: false,
    spotSide: y >= 0 ? 1 : -1,
    penaltyTakerId: null,
    penaltyKeeperId: null,
    allowEnd: false,
    setup: true,
    penaltyPlan: null,
    penaltyAimY: 0,
    penaltyAimZ: 0,
    penaltyKeeperDiveY: 0,
    penaltyKeeperDiveAt: 0,
    executeAt: 0,
    ...extra,
  };
  state.restart = r;
  state.mode = 'restart';
  state.pendingPass = null;
  state.pendingShot = null;
  state.deflectedShot = null;
  state.woodworkShot = null;
  state.lastPass = null;
  state.goalFor = null;
  state.goalCelebrantId = null;
  state.goalTimer = 0;
  state.endAfterPenalty = false;
  state.possessionTeam = teamSide;
  zeroBallAt(state, r.x, r.y);
  // Default every player to their shape position for this restart; the
  // type-specific setup below overrides takers, box runners and walls.
  for (const p of state.onPitch) {
    p.targetX = p.x;
    p.targetY = p.y;
    p.overrideUntil = 0;
    p.anim = null;
    p.animUntil = 0;
  }
  return r;
}

function pickNearest(state: MatchState, side: TeamSide, x: number, y: number, opts: { allowGK?: boolean; excludeId?: string } = {}): PlayerState {
  let best: PlayerState | null = null;
  let bd = 1e9;
  for (const p of state.onPitch) {
    if (p.team !== side || p.sentOff) continue;
    if (p.id === opts.excludeId) continue;
    if (p.isGK && !opts.allowGK) continue;
    const d = distance(p.x, p.y, x, y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  if (!best) {
    // Fall back to anyone on that side, then anyone at all.
    for (const p of state.onPitch) {
      if (p.team === side && p.id !== opts.excludeId) return p;
    }
    best = state.onPitch[0];
  }
  return best;
}

function gkOf(state: MatchState, side: TeamSide): PlayerState | null {
  return keeperOf(state, side);
}

function applyShapeRestart(state: MatchState, r: RestartState): void {
  for (const p of state.onPitch) {
    const isAtk = p.team === r.team;
    const shape = restartShapeTarget(state, p, p.team, isAtk, r.x, r.y);
    const d = distance(p.x, p.y, shape.x, shape.y);
    moveTo(p, shape.x, shape.y, d > 9 ? 3 : 2);
  }
}

const PRIO: Record<Role, number> = { ST: 0, W: 1, AM: 2, CB: 3, CM: 4, FB: 5, DM: 6, GK: 9 };

/**
 * Set the restart countdown so that the taker and the key receivers have time
 * to reach their restart positions before the ball is played.
 */
function setRestartTimer(state: MatchState, r: RestartState, keyIds: (string | null | undefined)[], base: number, min: number, max: number): void {
  let maxDist = 0;
  for (const id of keyIds) {
    if (!id) continue;
    const p = state.byId.get(id);
    if (!p || !p.onPitch) continue;
    const d = Math.hypot(p.x - p.restartX, p.y - p.restartY);
    if (d > maxDist) maxDist = d;
  }
  const total = clamp(Math.max(base, 0.32 + maxDist / 7.2), min, max);
  r.timer = total;
  r.total = total;
}

/**
 * Shared kickoff positioning (used by setupKickoff and by the goal celebration
 * so players start jogging back into position while celebrating).
 */
function assignKickoffPositions(state: MatchState, kickingTeam: TeamSide): { taker: PlayerState; second: PlayerState | null } {
  const team = teamOf(state, kickingTeam);
  const dir = team.attackDir;
  let taker: PlayerState | null = null;
  let best = -1e9;
  for (const p of state.onPitch) {
    if (p.team !== kickingTeam || p.isGK) continue;
    let s = -distance(p.x, p.y, 0, 0) * 0.08;
    if (p.role === 'ST') s += 3;
    else if (p.role === 'AM' || p.role === 'CM') s += 2;
    if (s > best) {
      best = s;
      taker = p;
    }
  }
  if (!taker) taker = pickNearest(state, kickingTeam, 0, 0, { allowGK: true });
  let second: PlayerState | null = null;
  let sd = 1e9;
  for (const p of state.onPitch) {
    if (p.team !== kickingTeam || p.id === taker.id || p.isGK) continue;
    const d = distance(p.x, p.y, 0, 0) + (p.role === 'ST' || p.role === 'AM' || p.role === 'CM' ? -3 : 0);
    if (d < sd) {
      sd = d;
      second = p;
    }
  }
  for (const p of state.onPitch) {
    if (p.id === taker.id) {
      moveTo(p, -dir * 0.9, 0, 3);
    } else if (second && p.id === second.id) {
      moveTo(p, -dir * 2.4, 1.6, 3);
    } else {
      const td = teamOf(state, p.team).attackDir;
      const ownHalfSign = -td;
      let x = ownGoalX(td) + td * (p.slotX * 0.44 * 105 + 1.5);
      let y = p.slotY * 31 * td * 0.92;
      if (p.team !== kickingTeam) {
        // Opponents must be outside the centre circle and in their own half.
        const need = Math.sqrt(Math.max(0, 9.7 * 9.7 - y * y));
        x = ownHalfSign * Math.max(Math.abs(x), need);
      } else {
        x = ownHalfSign * Math.abs(x);
      }
      moveTo(p, x, y, 2);
    }
  }
  return { taker, second };
}

// ─────────────────────────────────────────────────────────────────────────────
// Kickoff
// ─────────────────────────────────────────────────────────────────────────────

export function setupKickoff(state: MatchState, kickingTeam: TeamSide, emit: boolean): void {
  const { taker, second } = assignKickoffPositions(state, kickingTeam);
  state.lastKickoffAt = state.time;
  // Reset both teams to their kickoff formation (players sprint back / the
  // match cuts to the restart after a goal) so nobody is caught out of shape.
  for (const p of state.onPitch) {
    p.x = clamp(p.restartX, -FIELD.halfLength + 0.5, FIELD.halfLength - 0.5);
    p.y = clamp(p.restartY, -FIELD.halfWidth + 0.5, FIELD.halfWidth - 0.5);
    p.vx = 0;
    p.vy = 0;
    p.speed = 0;
    p.targetX = p.x;
    p.targetY = p.y;
    p.intent = p.restartIntent;
    p.tackleCooldown = 0;
    p.slideCooldown = 0;
    p.controlCooldown = 0;
    p.overrideUntil = 0;
    p.actionCooldown = state.time + 0.4;
    p.runTimer = 0;
    p.runSlack = 0;
    p.runSide = 0;
  }
  for (const side of ['home', 'away'] as const) {
    const t = teamOf(state, side);
    t.tackleLockUntil = -10;
    t.pressUntil = 0;
    t.ownHalfSince = 0;
  }
  const r = initRestart(state, 'kickoff', kickingTeam, 0, 0, taker, 1.35);
  r.spotSide = 1;
  setRestartTimer(state, r, [taker.id, second ? second.id : null], 1.1, 1.1, 1.9);
  if (emit) {
    emitEvent(state, 'kickoff', {
      team: kickingTeam,
      playerId: taker.id,
      detail: { half: state.half },
    });
  }
}

function executeKickoff(state: MatchState, r: RestartState): void {
  const team = teamOf(state, r.team);
  const dir = team.attackDir;
  const taker = state.byId.get(r.takerId ?? '');
  if (!taker || !taker.onPitch) return;
  // Snap the taker to the ball if they are late.
  taker.x = -dir * 0.75;
  taker.y = 0;
  taker.vx = 0;
  taker.vy = 0;
  let best: PlayerState | null = null;
  let bs = -1e9;
  for (const p of state.onPitch) {
    if (p.team !== r.team || p.id === taker.id || p.isGK) continue;
    const d = distance(taker.x, taker.y, p.x, p.y);
    if (d > 20) continue;
    let s = -d * 0.1;
    if (progressOf(p.x, dir) < 0.5) s += 0.6;
    if (p.role === 'CM' || p.role === 'DM' || p.role === 'AM') s += 0.5;
    if (s > bs) {
      bs = s;
      best = p;
    }
  }
  if (!best) return;
  const tx = clamp(best.x + best.vx * 0.2, -FIELD.halfLength + 2, FIELD.halfLength - 2);
  const ty = clamp(best.y + best.vy * 0.2, -FIELD.halfWidth + 2, FIELD.halfWidth - 2);
  executePass(state, taker, {
    kind: 'ground',
    targetX: tx,
    targetY: ty,
    receiverId: best.id,
    counted: true,
    speed: 13.5,
    errorSigma: 0.35,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Throw-in
// ─────────────────────────────────────────────────────────────────────────────

export function setupThrowIn(state: MatchState, teamSide: TeamSide, x: number, y: number): void {
  const team = teamOf(state, teamSide);
  const dir = team.attackDir;
  const sx = clamp(x, -FIELD.halfLength + 1.2, FIELD.halfLength - 1.2);
  const sy = Math.sign(y || 1) * (FIELD.halfWidth - 0.25);
  const taker = pickNearest(state, teamSide, sx, sy, {});
  const r = initRestart(state, 'throw_in', teamSide, sx, sy, taker, 1.0);
  r.spotSide = Math.sign(sy) || 1;
  applyShapeRestart(state, r);
  // Taker at the touchline; a couple of teammates come short to offer options.
  moveTo(taker, sx, sy - Math.sign(sy) * 0.85, 3);
  const mates = state.onPitch
    .filter((p) => p.team === teamSide && p.id !== taker.id && !p.isGK)
    .sort((a, b) => distance(a.x, a.y, sx, sy) - distance(b.x, b.y, sx, sy));
  const inward = -Math.sign(sy);
  if (mates[0]) moveTo(mates[0], sx + dir * 4.2, clamp(sy + inward * 6.0, -FIELD.halfWidth + 2, FIELD.halfWidth - 2), 3);
  if (mates[1]) moveTo(mates[1], sx - dir * 2.2, clamp(sy + inward * 9.5, -FIELD.halfWidth + 2, FIELD.halfWidth - 2), 3);
  setRestartTimer(state, r, [taker.id, mates[0]?.id, mates[1]?.id], 0.85, 0.95, 2.6);
  emitEvent(state, 'throw_in', {
    team: teamSide,
    playerId: taker.id,
    detail: { side: sideLabelFor(team, sy) },
  });
}

function executeThrowIn(state: MatchState, r: RestartState): void {
  const team = teamOf(state, r.team);
  const dir = team.attackDir;
  const taker = state.byId.get(r.takerId ?? '');
  if (!taker || !taker.onPitch) return;
  const inward = -Math.sign(r.y) || 1;
  taker.x = clamp(r.x, -FIELD.halfLength + 1, FIELD.halfLength - 1);
  taker.y = r.y - Math.sign(r.y) * 0.7;
  taker.vx = 0;
  taker.vy = 0;
  setAnim(taker, 'throw', 0.4, state.time);
  // Choose the best throw target: prefer a short, open, forward option.
  let best: PlayerState | null = null;
  let bs = -1e9;
  for (const p of state.onPitch) {
    if (p.team !== r.team || p.id === taker.id || p.isGK) continue;
    const d = Math.hypot(p.x - r.x, p.y - r.y);
    if (d < 3.5 || d > 24) continue;
    let openness = 99;
    let lane = 99;
    for (const o of state.onPitch) {
      if (o.team === r.team) continue;
      const od = Math.hypot(o.x - p.x, o.y - p.y);
      if (od < openness) openness = od;
      // distance from opponent to throw line
      const abx = p.x - r.x;
      const aby = p.y - r.y;
      const l2 = abx * abx + aby * aby || 1;
      let t = ((o.x - r.x) * abx + (o.y - r.y) * aby) / l2;
      t = clamp(t, 0, 1);
      const ld = Math.hypot(o.x - (r.x + abx * t), o.y - (r.y + aby * t));
      if (ld < lane) lane = ld;
    }
    const gain = progressOf(p.x, dir) - progressOf(r.x, dir);
    let s = gain * 1.5 + Math.min(openness, 7) * 0.18 - d * 0.035;
    if (lane < 1.8) s -= 0.8;
    if (s > bs) {
      bs = s;
      best = p;
    }
  }
  if (!best) best = pickNearest(state, r.team, r.x, r.y, { excludeId: taker.id });
  const tx = clamp(best.x + best.vx * 0.25, -FIELD.halfLength + 1, FIELD.halfLength - 1);
  const ty = clamp(best.y + best.vy * 0.25, -FIELD.halfWidth + 1.2, FIELD.halfWidth - 1.2);
  const d = Math.hypot(tx - r.x, ty - r.y);
  void inward;
  executePass(state, taker, {
    kind: 'throw',
    targetX: tx,
    targetY: ty,
    targetZ: 0.72,
    lofted: true,
    flightTime: clamp(d / 12.5, 0.45, 1.05),
    receiverId: best.id,
    counted: false,
    offsideExempt: true,
    errorSigma: clamp(0.45 + d * 0.028, 0.5, 1.25),
    backspin: 4,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Set-piece box / wall organisation (corners, attacking free kicks)
// ─────────────────────────────────────────────────────────────────────────────

interface BoxPlan {
  /** Attacking target points (world) inside the box. */
  points: { x: number; y: number }[];
}

function boxPlan(state: MatchState, r: RestartState, dir: 1 | -1, cs: number): BoxPlan {
  const gx = goalX(dir);
  return {
    points: [
      { x: gx - dir * 5.0, y: cs * 4.8 },
      { x: gx - dir * 7.7, y: -cs * 6.2 },
      { x: gx - dir * 9.8, y: cs * 1.8 },
      { x: gx - dir * 8.8, y: -cs * 7.6 },
      { x: gx - dir * 6.4, y: cs * 2.6 },
      { x: gx - dir * 12.8, y: -cs * 3.4 },
    ],
  };
}

function arrangeSetPieceBox(state: MatchState, r: RestartState, wallCount: number, takerX: number, takerY: number): void {
  const team = teamOf(state, r.team);
  const opp = teamOf(state, otherSide(r.team));
  const dir = team.attackDir;
  const gx = goalX(dir);
  const cs = r.spotSide || 1;
  const plan = boxPlan(state, r, dir, cs);
  const taker = state.byId.get(r.takerId ?? '');
  const atk = state.onPitch.filter((p) => p.team === r.team && !p.isGK && p.id !== r.takerId).sort((a, b) => PRIO[a.role] - PRIO[b.role]);
  const def = state.onPitch.filter((p) => p.team === opp.side && !p.isGK);
  const gk = gkOf(state, opp.side);

  // Attacking players: first five attack the box, rest hold the edge / cover.
  for (let i = 0; i < atk.length; i++) {
    const p = atk[i];
    if (i < plan.points.length && i < 5) {
      moveTo(p, plan.points[i].x + (i === 0 ? -dir * 0.0 : 0), plan.points[i].y, 3);
    } else if (i === 5) {
      moveTo(p, gx - dir * 16.8, -cs * 7.5, 2);
    } else if (i === 6) {
      moveTo(p, gx - dir * 34, -cs * 6, 2);
    } else if (i === 7) {
      moveTo(p, gx - dir * 29, cs * 5, 2);
    } else {
      moveTo(p, gx - dir * 24, 0, 2);
    }
  }

  // Wall: nearest defenders to the ball.
  let wallSet = new Set<string>();
  if (wallCount > 0) {
    const wallDefs = def.slice().sort((a, b) => distance(a.x, a.y, r.x, r.y) - distance(b.x, b.y, r.x, r.y)).slice(0, wallCount);
    const dx = gx - r.x;
    const dy = -r.y;
    const dl = Math.hypot(dx, dy) || 1;
    const ux = dx / dl;
    const uy = dy / dl;
    const baseX = r.x + ux * 9.15;
    const baseY = r.y + uy * 9.15;
    for (let i = 0; i < wallDefs.length; i++) {
      const off = (i - (wallDefs.length - 1) / 2) * 0.95;
      const wx = baseX + -uy * off;
      const wy = baseY + ux * off;
      moveTo(wallDefs[i], wx, wy, 3);
      wallSet.add(wallDefs[i].id);
    }
  }
  // Remaining defenders mark the box runners goal-side.
  const markers = def.filter((p) => !wallSet.has(p.id)).sort((a, b) => PRIO[a.role] - PRIO[b.role]);
  for (let i = 0; i < markers.length; i++) {
    const p = markers[i];
    if (i < 5) {
      const pt = plan.points[i];
      moveTo(p, pt.x + dir * 1.35, pt.y * 0.9 + cs * 0.25, 3);
    } else if (i === 5) {
      moveTo(p, gx - dir * 1.1, cs * 2.6, 3);
    } else if (i === 6) {
      moveTo(p, gx - dir * 15.2, 0, 2);
    } else if (i === 7) {
      moveTo(p, gx - dir * 33, -cs * 5, 2);
    } else {
      moveTo(p, gx - dir * 28, cs * 4, 2);
    }
  }
  if (gk) moveTo(gk, gx - dir * 0.7, cs * 0.8, 3);
  const takerP = taker && taker.onPitch ? taker : null;
  if (takerP) moveTo(takerP, takerX, takerY, 3);
}

// ─────────────────────────────────────────────────────────────────────────────
// Corner
// ─────────────────────────────────────────────────────────────────────────────

export function setupCorner(state: MatchState, teamSide: TeamSide, goalSide: 1 | -1, ySign: number): void {
  const team = teamOf(state, teamSide);
  const dir = team.attackDir;
  const gx = goalX(dir);
  const cs = ySign >= 0 ? 1 : -1;
  const sx = gx - dir * 0.25;
  const sy = cs * (FIELD.halfWidth - 0.25);
  // Taker: a good crosser near the corner (winger / full-back / midfielder).
  let taker: PlayerState | null = null;
  let best = -1e9;
  for (const p of state.onPitch) {
    if (p.team !== teamSide || p.isGK) continue;
    const d = distance(p.x, p.y, sx, sy);
    const s = (p.attrs.passing * 0.6 + p.attrs.vision * 0.4) * 0.035 - d * 0.06;
    if (s > best) {
      best = s;
      taker = p;
    }
  }
  if (!taker) taker = pickNearest(state, teamSide, sx, sy, {});
  const r = initRestart(state, 'corner', teamSide, sx, sy, taker, 1.8);
  r.spotSide = cs;
  void goalSide;
  arrangeSetPieceBox(state, r, 0, gx - dir * 1.0, sy - cs * 0.85);
  const keyIds: (string | null)[] = [taker.id];
  for (const p of state.onPitch) {
    if (p.team === teamSide && !p.isGK && p.id !== taker.id && keyIds.length < 6) keyIds.push(p.id);
  }
  setRestartTimer(state, r, keyIds, 1.35, 1.8, 3.3);
  team.stats.corners++;
  state.debug.cornersTaken++;
  emitEvent(state, 'corner', {
    team: teamSide,
    playerId: taker.id,
    detail: { side: sideLabelFor(team, sy) },
  });
}

function executeCorner(state: MatchState, r: RestartState): void {
  const team = teamOf(state, r.team);
  const dir = team.attackDir;
  const gx = goalX(dir);
  const cs = r.spotSide || 1;
  const taker = state.byId.get(r.takerId ?? '');
  if (!taker || !taker.onPitch) return;
  taker.x = gx - dir * 0.9;
  taker.y = cs * (FIELD.halfWidth - 0.8);
  taker.vx = 0;
  taker.vy = 0;
  const roll = state.rng.next();
  let tx: number;
  let ty: number;
  if (roll < 0.3) {
    tx = gx - dir * 7.0;
    ty = cs * 4.8;
  } else if (roll < 0.62) {
    tx = gx - dir * 9.2;
    ty = -cs * 6.4;
  } else if (roll < 0.82) {
    tx = gx - dir * 11.0;
    ty = cs * 1.6;
  } else if (roll < 0.92) {
    tx = gx - dir * 9.6;
    ty = -cs * 7.6;
  } else {
    // Short corner: find the nearest teammate outside the box.
    let short: PlayerState | null = null;
    let bd = 99;
    for (const p of state.onPitch) {
      if (p.team !== r.team || p.id === taker.id || p.isGK) continue;
      if (Math.hypot(p.x - r.x, p.y - r.y) > 14) continue;
      if (progressOf(p.x, dir) > 0.9) continue;
      const d = Math.hypot(p.x - r.x, p.y - r.y);
      if (d < bd) {
        bd = d;
        short = p;
      }
    }
    if (short) {
      const d = Math.hypot(short.x - r.x, short.y - r.y);
      executePass(state, taker, {
        kind: 'ground',
        targetX: short.x + short.vx * 0.2,
        targetY: short.y + short.vy * 0.2,
        receiverId: short.id,
        counted: false,
        offsideExempt: true,
        speed: 14,
        errorSigma: 0.4,
      });
      void d;
      return;
    }
    tx = gx - dir * 8.0;
    ty = -cs * 6.3;
  }
  // Receiver: nearest attacker to the target point.
  let recv: PlayerState | null = null;
  let rd = 99;
  for (const p of state.onPitch) {
    if (p.team !== r.team || p.id === taker.id || p.isGK) continue;
    const d = Math.hypot(p.x - tx, p.y - ty);
    if (d < rd) {
      rd = d;
      recv = p;
    }
  }
  const d = Math.hypot(tx - taker.x, ty - taker.y);
  executePass(state, taker, {
    kind: 'cross',
    targetX: tx,
    targetY: ty,
    targetZ: state.rng.range(1.85, 2.4),
    lofted: true,
    flightTime: clamp(d / 14.5, 0.85, 1.6),
    receiverId: recv ? recv.id : null,
    counted: false,
    offsideExempt: true,
    errorSigma: passSigma(state, taker, d, 'cross') * 1.28,
    backspin: 20,
    sideSpin: state.rng.range(-8, 8),
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Goal kick
// ─────────────────────────────────────────────────────────────────────────────

export function setupGoalKick(state: MatchState, teamSide: TeamSide, goalSide: 1 | -1, crossingY: number): void {
  const team = teamOf(state, teamSide);
  const dir = team.attackDir;
  const gx = goalX(dir);
  const sx = gx - dir * 5.2;
  const sy = clamp(crossingY * 0.25, -4.5, 4.5);
  let taker = gkOf(state, teamSide);
  if (!taker) taker = pickNearest(state, teamSide, sx, sy, {});
  const r = initRestart(state, 'goal_kick', teamSide, sx, sy, taker, 1.4);
  r.spotSide = sy >= 0 ? 1 : -1;

  // Attacking team (taking the goal kick): spread out to offer options.
  const ownX = -dir * FIELD.halfLength;
  const atk = state.onPitch.filter((p) => p.team === teamSide && !p.isGK);
  for (const p of atk) {
    let nx: number;
    let ny: number;
    switch (p.role) {
      case 'CB':
        nx = ownX + dir * (13.5 + (p.slotX < 0.18 ? 1.5 : 0));
        ny = (p.slotY < 0 ? -1 : 1) * 10.5;
        break;
      case 'FB':
        nx = ownX + dir * 19.5;
        ny = (p.slotY < 0 ? -1 : 1) * (21 + 2.5 * ((p.slotX * 10) % 1));
        break;
      case 'DM':
        nx = ownX + dir * 21;
        ny = clamp(p.slotY * 18, -8, 8);
        break;
      case 'CM':
        nx = ownX + dir * 29;
        ny = p.slotY * 24;
        break;
      case 'AM':
        nx = ownX + dir * 35;
        ny = p.slotY * 20;
        break;
      case 'W':
        nx = ownX + dir * 41;
        ny = (p.slotY < 0 ? -1 : 1) * 22;
        break;
      default:
        nx = ownX + dir * 43;
        ny = p.slotY * 14;
    }
    moveTo(p, nx + dir * 0.4, ny, 2);
  }
  if (taker) moveTo(taker, sx - dir * 0.6, sy, 3);
  // Opponents: press or drop according to their tactics.
  const opp = teamOf(state, otherSide(teamSide));
  const eff = effectiveTactics(state, opp.side);
  for (const p of state.onPitch) {
    if (p.team !== opp.side) continue;
    if (p.isGK) {
      moveTo(p, gx + dir * 4.5, 0, 2);
      continue;
    }
    const shape = restartShapeTarget(state, p, opp.side, false, sx, sy);
    let x = shape.x;
    let y = shape.y;
    if (eff.pressing >= 1.5) {
      // High press: strikers and attacking mids push up toward the box.
      if (p.role === 'ST' || p.role === 'W' || p.role === 'AM') {
        x = ownX + dir * (30 + (p.role === 'ST' ? 6 : 0));
        y = p.slotY * 20 + (p.role === 'ST' ? 0 : 0);
      } else if (p.role === 'CM' && eff.pressing >= 2.2) {
        x = ownX + dir * 27;
      }
    }
    moveTo(p, x, y, 2);
  }
  setRestartTimer(state, r, [taker.id], 1.25, 1.35, 2.4);
  emitEvent(state, 'goal_kick', { team: teamSide, playerId: taker.id });
}

function executeGoalKick(state: MatchState, r: RestartState): void {
  const team = teamOf(state, r.team);
  const dir = team.attackDir;
  const gk = state.byId.get(r.takerId ?? '');
  if (!gk || !gk.onPitch) return;
  gk.x = r.x - dir * 0.6;
  gk.y = r.y;
  gk.vx = 0;
  gk.vy = 0;
  const eff = effectiveTactics(state, r.team);
  const pressure = pressureOn(state, gk);
  // Find a short option among CB/FB/DM.
  let short: PlayerState | null = null;
  let shortScore = -1e9;
  let shortLane = 99;
  for (const p of state.onPitch) {
    if (p.team !== r.team || p.id === gk.id || p.isGK) continue;
    if (p.role !== 'CB' && p.role !== 'FB' && p.role !== 'DM') continue;
    const d = Math.hypot(p.x - r.x, p.y - r.y);
    if (d > 36) continue;
    let openness = 99;
    let lane = 99;
    for (const o of state.onPitch) {
      if (o.team === r.team) continue;
      const od = Math.hypot(o.x - p.x, o.y - p.y);
      if (od < openness) openness = od;
      const abx = p.x - r.x;
      const aby = p.y - r.y;
      const l2 = abx * abx + aby * aby || 1;
      let t = ((o.x - r.x) * abx + (o.y - r.y) * aby) / l2;
      t = clamp(t, 0, 1);
      const ld = Math.hypot(o.x - (r.x + abx * t), o.y - (r.y + aby * t));
      if (ld < lane) lane = ld;
    }
    const s = Math.min(openness, 8) * 0.16 - d * 0.03 + (lane > 2.6 ? 0.5 : -0.9) + (p.role === 'CB' ? 0.25 : 0);
    if (s > shortScore) {
      shortScore = s;
      short = p;
      shortLane = lane;
    }
  }
  const wantShort =
    !!short &&
    shortScore > 0.2 &&
    shortLane > 2.4 &&
    pressure < 0.4 &&
    eff.passing < 0.5 &&
    (eff.passing < -0.3 || state.rng.chance(0.55));
  if (wantShort && short) {
    const tx = clamp(short.x + short.vx * 0.25, -FIELD.halfLength + 2, FIELD.halfLength - 2);
    const ty = clamp(short.y + short.vy * 0.25, -FIELD.halfWidth + 2, FIELD.halfWidth - 2);
    const d = Math.hypot(tx - r.x, ty - r.y);
    executePass(state, gk, {
      kind: 'ground',
      targetX: tx,
      targetY: ty,
      receiverId: short.id,
      counted: true,
      offsideExempt: true,
      speed: clamp(11 + d * 0.3, 12, 19),
      errorSigma: passSigma(state, gk, d, 'ground') * 0.9,
    });
    return;
  }
  // Long kick: aim for a forward / midfielder around the halfway line.
  const gx = goalX(dir);
  const targetX = clamp(gx - dir * state.rng.range(40, 54), -FIELD.halfLength + 14, FIELD.halfLength - 12);
  const targetY = state.rng.range(-17, 17);
  let recv: PlayerState | null = null;
  let bd = 99;
  for (const p of state.onPitch) {
    if (p.team !== r.team || p.id === gk.id || p.isGK) continue;
    if (p.role !== 'ST' && p.role !== 'CM' && p.role !== 'AM' && p.role !== 'W') continue;
    const d = Math.hypot(p.x - targetX, p.y - targetY) + Math.abs(p.y - targetY) * 0.2;
    if (d < bd) {
      bd = d;
      recv = p;
    }
  }
  let tx = targetX;
  let ty = targetY;
  if (recv) {
    tx = clamp(recv.x + dir * state.rng.range(2, 7), -FIELD.halfLength + 12, FIELD.halfLength - 8);
    ty = clamp(recv.y + state.rng.range(-4, 4), -22, 22);
  }
  const d = Math.hypot(tx - r.x, ty - r.y);
  executePass(state, gk, {
    kind: 'goal_kick',
    targetX: tx,
    targetY: ty,
    targetZ: state.rng.range(0.45, 0.95),
    lofted: true,
    flightTime: clamp(d / 17, 1.2, 2.45),
    receiverId: recv ? recv.id : null,
    counted: true,
    offsideExempt: true,
    errorSigma: passSigma(state, gk, d, 'lofted') * 0.85,
    backspin: 10,
    sideSpin: state.rng.range(-6, 6),
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Free kick
// ─────────────────────────────────────────────────────────────────────────────

export function setupFreeKick(state: MatchState, teamSide: TeamSide, x: number, y: number): void {
  const team = teamOf(state, teamSide);
  const dir = team.attackDir;
  const gx = goalX(dir);
  const sx = clamp(x, -FIELD.halfLength + 2, FIELD.halfLength - 2);
  const sy = clamp(y, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);
  const distGoal = Math.hypot(gx - sx, sy);
  const prog = progressOf(sx, dir);
  const directRange = distGoal < 30 && Math.abs(sy) < 16 && prog > 0.55;
  // Taker: best set-piece exponent; for deep free kicks the nearest player.
  let taker: PlayerState | null = null;
  let best = -1e9;
  for (const p of state.onPitch) {
    if (p.team !== teamSide || p.isGK) continue;
    let s: number;
    if (directRange || prog > 0.62) {
      s = p.attrs.shooting * 0.42 + p.attrs.passing * 0.36 + p.attrs.vision * 0.14 + p.attrs.composure * 0.08;
    } else {
      s = -distance(p.x, p.y, sx, sy) * 0.6 + p.attrs.passing * 0.25;
    }
    if (s > best) {
      best = s;
      taker = p;
    }
  }
  if (!taker) taker = pickNearest(state, teamSide, sx, sy, {});
  const r = initRestart(state, 'free_kick', teamSide, sx, sy, taker, 1.4, { direct: directRange });
  r.spotSide = sy >= 0 ? 1 : -1;
  state.debug.freeKicks++;
  if (directRange || prog > 0.62) {
    arrangeSetPieceBox(state, r, directRange ? 3 : 0, sx - dir * 0.95, sy);
    const keyIds: (string | null)[] = [taker.id];
    for (const p of state.onPitch) {
      if (p.team === teamSide && !p.isGK && p.id !== taker.id && keyIds.length < 6) keyIds.push(p.id);
    }
    setRestartTimer(state, r, keyIds, 1.3, 1.7, 3.2);
  } else {
    applyShapeRestart(state, r);
    moveTo(taker, sx - dir * 0.95, sy, 3);
    // Two nearest teammates offer short options.
    const mates = state.onPitch
      .filter((p) => p.team === teamSide && p.id !== taker.id && !p.isGK)
      .sort((a, b) => distance(a.x, a.y, sx, sy) - distance(b.x, b.y, sx, sy));
    if (mates[0]) moveTo(mates[0], sx + dir * 5, clamp(sy - 5, -FIELD.halfWidth + 2, FIELD.halfWidth - 2), 3);
    if (mates[1]) moveTo(mates[1], sx - dir * 3, clamp(sy + 6, -FIELD.halfWidth + 2, FIELD.halfWidth - 2), 3);
    setRestartTimer(state, r, [taker.id, mates[0]?.id, mates[1]?.id], 1.05, 1.25, 2.9);
  }
}

function executeFreeKick(state: MatchState, r: RestartState): void {
  const team = teamOf(state, r.team);
  const dir = team.attackDir;
  const gx = goalX(dir);
  const taker = state.byId.get(r.takerId ?? '');
  if (!taker || !taker.onPitch) return;
  taker.x = r.x - dir * 0.85;
  taker.y = r.y;
  taker.vx = 0;
  taker.vy = 0;
  const distGoal = Math.hypot(gx - r.x, r.y);
  const prog = progressOf(r.x, dir);
  const eff = effectiveTactics(state, r.team);
  const shooting = taker.attrs.shooting;
  const composure = taker.attrs.composure;
  const cs = r.spotSide || 1;

  if (r.direct && distGoal < 30 && Math.abs(r.y) < 17) {
    let shootChance = clamp(0.62 - Math.max(0, distGoal - 17) * 0.034, 0.16, 0.72) * (0.72 + shooting * 0.006) + (eff.mentality > 0.5 ? 0.08 : 0) + (eff.mentality < -0.5 ? -0.08 : 0);
    if (Math.abs(r.y) > 12) shootChance *= 0.45;
    if (state.rng.chance(clamp(shootChance, 0.07, 0.84))) {
      const xg = computeXG(taker.x, taker.y, dir, false) * 0.85;
      const side = state.rng.chance(0.5) ? 1 : -1;
      const aimY = side * state.rng.range(2.25, 3.15);
      const aimZ = state.rng.range(0.8, 2.15);
      const skill = (shooting * 0.5 + composure * 0.5) / 100;
      const errScale = clamp(1.95 - skill * 1.12, 0.55, 1.5);
      executeShot(state, taker, {
        aimY,
        aimZ,
        xg,
        errorY: (0.56 + distGoal * 0.055) * errScale,
        errorZ: (0.36 + distGoal * 0.04) * errScale,
        speed: 24.5 + shooting * 0.025,
        freeKick: true,
        noBlock: true,
      });
      return;
    }
  }

  if (prog > 0.62 && distGoal < 44) {
    // Cross into the box.
    const roll = state.rng.next();
    let tx: number;
    let ty: number;
    if (roll < 0.34) {
      tx = gx - dir * 7.4;
      ty = cs * 4.8;
    } else if (roll < 0.68) {
      tx = gx - dir * 9.4;
      ty = -cs * 6.2;
    } else if (roll < 0.88) {
      tx = gx - dir * 11.2;
      ty = cs * 1.5;
    } else {
      tx = gx - dir * 14.0;
      ty = -cs * 3.0;
    }
    let recv: PlayerState | null = null;
    let rd = 99;
    for (const p of state.onPitch) {
      if (p.team !== r.team || p.id === taker.id || p.isGK) continue;
      const d = Math.hypot(p.x - tx, p.y - ty);
      if (d < rd) {
        rd = d;
        recv = p;
      }
    }
    const d = Math.hypot(tx - r.x, ty - r.y);
    executePass(state, taker, {
      kind: 'cross',
      targetX: tx,
      targetY: ty,
      targetZ: state.rng.range(1.85, 2.4),
      lofted: true,
      flightTime: clamp(d / 14.5, 0.9, 1.8),
      receiverId: recv ? recv.id : null,
      counted: true,
      errorSigma: passSigma(state, taker, d, 'cross') * 1.24,
      backspin: 18,
      sideSpin: state.rng.range(-8, 8),
    });
    return;
  }

  // Otherwise play a pass: find the best open teammate.
  let best: PlayerState | null = null;
  let bs = -1e9;
  let bestLane = 0;
  for (const p of state.onPitch) {
    if (p.team !== r.team || p.id === taker.id || p.isGK) continue;
    const d = Math.hypot(p.x - r.x, p.y - r.y);
    if (d < 4 || d > 46) continue;
    let openness = 99;
    let lane = 99;
    for (const o of state.onPitch) {
      if (o.team === r.team) continue;
      const od = Math.hypot(o.x - p.x, o.y - p.y);
      if (od < openness) openness = od;
      const abx = p.x - r.x;
      const aby = p.y - r.y;
      const l2 = abx * abx + aby * aby || 1;
      let t = ((o.x - r.x) * abx + (o.y - r.y) * aby) / l2;
      t = clamp(t, 0, 1);
      const ld = Math.hypot(o.x - (r.x + abx * t), o.y - (r.y + aby * t));
      if (ld < lane) lane = ld;
    }
    const gain = progressOf(p.x, dir) - progressOf(r.x, dir);
    let s = gain * 1.4 + Math.min(openness, 8) * 0.12 - d * 0.025 + (lane > 2.5 ? 0.5 : -0.8);
    if (p.role === 'ST' || p.role === 'W') s += 0.2;
    if (s > bs) {
      bs = s;
      best = p;
      bestLane = lane;
    }
  }
  if (!best) {
    executePass(state, taker, { kind: 'lofted', targetX: gx - dir * 35, targetY: 0, lofted: true, targetZ: 0.5, counted: true, offsideExempt: false, errorSigma: 2.5 });
    return;
  }
  const d = Math.hypot(best.x - r.x, best.y - r.y);
  // Only loft it when the pass is long enough or the lane is blocked; short
  // free-kick passes are played along the ground.
  const lofted = (d > 24 && (prog < 0.4 || eff.passing > 0.1 || state.rng.chance(0.45))) || (d > 30 && state.rng.chance(0.6)) || (bestLane < 1.6 && d > 14);
  const lead = clamp(d / 18, 0.15, 0.7);
  const tx = clamp(best.x + best.vx * lead + dir * (lofted ? 2.5 : 0.6), -FIELD.halfLength + 1.5, FIELD.halfLength - 1.5);
  const ty = clamp(best.y + best.vy * lead, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);
  if (lofted) {
    executePass(state, taker, {
      kind: 'lofted',
      targetX: tx,
      targetY: ty,
      targetZ: 0.5,
      lofted: true,
      flightTime: clamp(d / 16, 0.9, 2.2),
      receiverId: best.id,
      counted: true,
      offsideExempt: false,
      errorSigma: passSigma(state, taker, d, 'lofted') * 0.95,
      backspin: 10,
      sideSpin: state.rng.range(-5, 5),
    });
  } else {
    executePass(state, taker, {
      kind: 'ground',
      targetX: tx,
      targetY: ty,
      receiverId: best.id,
      counted: true,
      offsideExempt: false,
      errorSigma: passSigma(state, taker, d, 'ground'),
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Penalty
// ─────────────────────────────────────────────────────────────────────────────

export function setupPenalty(state: MatchState, attackingSide: TeamSide): void {
  const team = teamOf(state, attackingSide);
  const opp = teamOf(state, otherSide(attackingSide));
  const dir = team.attackDir;
  const gx = goalX(dir);
  const spotX = gx - dir * FIELD.penaltySpot;
  const spotY = 0;
  // Taker: best shooter / composure on the pitch.
  let taker: PlayerState | null = null;
  let best = -1e9;
  for (const p of state.onPitch) {
    if (p.team !== attackingSide || p.isGK) continue;
    const s = p.attrs.shooting * 0.6 + p.attrs.composure * 0.4 + (p.role === 'ST' ? 2 : 0);
    if (s > best) {
      best = s;
      taker = p;
    }
  }
  if (!taker) taker = pickNearest(state, attackingSide, gx - dir * 11, 0, {});
  const keeper = gkOf(state, opp.side);
  const total = 2.5;
  const r = initRestart(state, 'penalty', attackingSide, spotX, spotY, taker, total, {
    penaltyTakerId: taker.id,
    penaltyKeeperId: keeper ? keeper.id : null,
    allowEnd: state.endPending,
  });
  r.spotSide = 1;

  // Place everyone: taker behind the ball, keeper on the line, rest outside the box.
  moveTo(taker, spotX - dir * 2.6, 0, 3);
  if (keeper) moveTo(keeper, gx - dir * 0.35, 0, 3);
  for (const side of ['home', 'away'] as const) {
    const list = state.onPitch.filter((p) => p.team === side && p.id !== taker.id && (!keeper || p.id !== keeper.id));
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const p = list[i];
      const y = n > 1 ? -13 + (i / (n - 1)) * 26 : 0;
      const x = gx - dir * (18.6 + (i % 2) * 1.8 + (side === attackingSide ? 0 : 0.5));
      moveTo(p, x, y, 2);
    }
  }

  // Plan the kick: conversion ~76-82% depending on taker vs keeper.
  const gkAttr = keeper ? keeper.attrs.goalkeeping : 50;
  const takerSkill = taker.attrs.shooting * 0.6 + taker.attrs.composure * 0.4;
  const pScore = clamp(0.758 + (takerSkill - 72) * 0.0024 - (gkAttr - 72) * 0.0017, 0.66, 0.9);
  const roll = state.rng.next();
  let plan: 'goal' | 'save' | 'miss';
  if (roll < pScore) plan = 'goal';
  else if (roll < pScore + (1 - pScore) * 0.66) plan = 'save';
  else plan = 'miss';
  const side = state.rng.chance(0.5) ? 1 : -1;
  let aimY = side * state.rng.range(2.25, 3.05);
  let aimZ = state.rng.range(0.3, 1.25);
  let diveY: number;
  if (plan === 'goal') {
    diveY = -side * state.rng.range(1.5, 2.9);
  } else if (plan === 'save') {
    diveY = aimY;
  } else {
    aimY = side * state.rng.range(4.1, 5.0);
    aimZ = state.rng.chance(0.45) ? state.rng.range(2.8, 3.3) : state.rng.range(0.5, 1.4);
    diveY = side * state.rng.range(1.0, 2.6);
  }
  r.penaltyPlan = plan;
  r.penaltyAimY = aimY;
  r.penaltyAimZ = aimZ;
  r.penaltyKeeperDiveY = diveY;
  state.debug.penalties++;
}

function executePenalty(state: MatchState, r: RestartState): void {
  const dir = teamOf(state, r.team).attackDir;
  const gx = goalX(dir);
  const taker = state.byId.get(r.penaltyTakerId ?? r.takerId ?? '');
  if (!taker || !taker.onPitch) return;
  taker.x = r.x - dir * 0.8;
  taker.y = r.y;
  taker.vx = 0;
  taker.vy = 0;
  taker.facing = dir === 1 ? 0 : Math.PI;
  const keeper = r.penaltyKeeperId ? state.byId.get(r.penaltyKeeperId) : null;
  if (keeper && keeper.onPitch) {
    keeper.x = gx - dir * 0.4;
    keeper.y = 0;
    keeper.vx = 0;
    keeper.vy = 0;
    keeper.facing = dir === 1 ? Math.PI : 0;
  }
  state.ball.x = r.x;
  state.ball.y = r.y;
  state.ball.z = R;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  const plan = r.penaltyPlan ?? 'goal';
  executeShot(state, taker, {
    aimY: r.penaltyAimY,
    aimZ: r.penaltyAimZ,
    xg: 0.78,
    penalty: true,
    noBlock: true,
    speed: 26,
    errorY: 0,
    errorZ: 0,
    keeperDiveY: r.penaltyKeeperDiveY,
    keeperSaveForced: plan === 'save',
    forcedOffTarget: plan === 'miss',
  });
  state.aiDirty = true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Restart update (called every tick while mode === 'restart')
// ─────────────────────────────────────────────────────────────────────────────

export function updateRestart(state: MatchState, dt: number): void {
  const r = state.restart;
  if (!r || state.mode !== 'restart') return;
  if (state.endPending && r.type !== 'penalty') {
    finishHalf(state);
    return;
  }
  r.timer -= dt;
  if (r.timer > 0) return;

  const taker = state.byId.get(r.takerId ?? '');
  if (taker && taker.onPitch && taker.id !== r.penaltyTakerId) {
    // Make sure the taker is at the ball even if they were blocked / slow.
    const targetX = r.type === 'throw_in' ? r.x : r.x - teamOf(state, r.team).attackDir * 0.75;
    const targetY = r.type === 'throw_in' ? r.y - Math.sign(r.y || 1) * 0.75 : r.y;
    if (Math.hypot(taker.x - r.x, taker.y - r.y) > 2.6) {
      taker.x = targetX;
      taker.y = targetY;
      taker.vx = 0;
      taker.vy = 0;
    }
  }

  switch (r.type) {
    case 'kickoff':
      executeKickoff(state, r);
      break;
    case 'throw_in':
      executeThrowIn(state, r);
      break;
    case 'corner':
      executeCorner(state, r);
      break;
    case 'goal_kick':
      executeGoalKick(state, r);
      break;
    case 'free_kick':
      executeFreeKick(state, r);
      break;
    case 'penalty':
      executePenalty(state, r);
      break;
    default:
      break;
  }
  state.restart = null;
  state.mode = 'play';
  state.aiDirty = true;
  if (state.endAfterPenalty) state.endAfterPenalty = false;
}

// ─────────────────────────────────────────────────────────────────────────────
// Goal handling
// ─────────────────────────────────────────────────────────────────────────────

function pickScorerFallback(state: MatchState, scoringSide: TeamSide, goalXWorld: number): PlayerState | null {
  let best: PlayerState | null = null;
  let bd = 1e9;
  for (const p of state.onPitch) {
    if (p.team !== scoringSide || p.isGK) continue;
    const d = Math.hypot(p.x - goalXWorld, p.y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best ?? state.onPitch.find((p) => p.team === scoringSide) ?? null;
}

export function handleGoal(state: MatchState, goalSide: 1 | -1): void {
  const scoringSide: TeamSide = state.home.attackDir === goalSide ? 'home' : 'away';
  const concedingSide = otherSide(scoringSide);
  const scoring = teamOf(state, scoringSide);
  const conceding = teamOf(state, concedingSide);
  const dir = scoring.attackDir;
  const gx = goalX(dir);
  const shot = state.pendingShot && !state.pendingShot.resolved ? state.pendingShot : null;
  const defl = state.deflectedShot;

  let scorer: PlayerState | null = null;
  let ownGoal = false;
  let penalty = false;
  let header = false;
  let freeKick = false;
  let xg: number | null = null;
  let countShot = false;
  let countOnTarget = false;

  if (shot && shot.team === scoringSide) {
    scorer = state.byId.get(shot.shooterId) ?? null;
    if (!scorer || scorer.team !== scoringSide || !scorer.onPitch) scorer = pickScorerFallback(state, scoringSide, gx);
    penalty = shot.penalty;
    header = shot.header;
    freeKick = shot.freeKick;
    xg = shot.xg;
    countOnTarget = true; // live shot on target -> goal
  } else if (defl && state.time - defl.time < 2.5 && defl.team === scoringSide && defl.kind !== 'parry') {
    // Blocked shot or a shot that came back off the frame and went in: credit the shooter.
    scorer = state.byId.get(defl.shooterId) ?? null;
    if (!scorer || scorer.team !== scoringSide) scorer = pickScorerFallback(state, scoringSide, gx);
    countOnTarget = true;
  } else if (defl && state.time - defl.time < 2.5 && defl.team === scoringSide && defl.kind === 'parry') {
    // Parried shot bundled in: on-target was already counted at the save.
    scorer = state.byId.get(defl.shooterId) ?? null;
    if (!scorer || scorer.team !== scoringSide) scorer = pickScorerFallback(state, scoringSide, gx);
  } else {
    const lastId = state.ball.lastTouchPlayerId;
    const lastTeam = state.ball.lastTouchTeam;
    const lastP = lastId ? state.byId.get(lastId) : null;
    // Not a shot: own goal, a cross/pass that went straight in, or a rebound
    // bundled in after a save. These do not add to shots / shots on target
    // (the preceding save was already counted as on target).
    if (lastTeam === concedingSide && lastP) {
      ownGoal = true;
      scorer = lastP;
      countShot = false;
      countOnTarget = false;
    } else if (lastTeam === scoringSide && lastP) {
      scorer = lastP;
      countShot = false;
      countOnTarget = false;
    } else {
      scorer = pickScorerFallback(state, scoringSide, gx);
      countShot = false;
      countOnTarget = false;
    }
  }
  if (!scorer) scorer = pickScorerFallback(state, scoringSide, gx);
  if (scorer && scorer.team !== scoringSide) ownGoal = true;

  // Assist: last pass by a teammate within the window, not the scorer.
  let assist: PlayerState | null = null;
  const lp = state.lastPass;
  if (!ownGoal && !penalty && lp && lp.fromTeam === scoringSide && scorer && lp.fromId !== scorer.id && state.time - lp.time <= 8.0) {
    const fromP = state.byId.get(lp.fromId);
    if (fromP && fromP.onPitch && fromP.team === scoringSide && fromP.id !== scorer.id) assist = fromP;
  }

  // Score & stats.
  if (countShot) scoring.stats.shots++;
  if (countOnTarget) scoring.stats.shotsOnTarget++;
  scoring.score++;
  scoring.lastShotAt = state.time;
  const clock = eventClock(state);
  const record: GoalRecord = {
    team: scoringSide,
    playerId: scorer ? scorer.id : '',
    playerName: scorer ? scorer.name : '未知球员',
    minute: clock.minute,
    ...(clock.stoppage ? { stoppage: clock.stoppage } : {}),
    ...(assist ? { assistPlayerId: assist.id, assistPlayerName: assist.name } : {}),
    ...(ownGoal ? { ownGoal: true } : {}),
    ...(penalty ? { penalty: true } : {}),
  };
  state.scorers.push(record);
  state.lastGoal = record;

  // Ratings.
  if (scorer) {
    if (ownGoal) adjustRating(state, scorer, -0.7);
    else adjustRating(state, scorer, penalty ? 0.75 : header ? 0.95 : 0.9);
  }
  if (assist) adjustRating(state, assist, 0.5);
  rateConceded(state, concedingSide);
  if (ownGoal && scorer) adjustRating(state, scorer, 0);

  // Event.
  const detail: Record<string, string | number | boolean | null> = {
    homeGoals: state.home.score,
    awayGoals: state.away.score,
  };
  if (xg !== null) detail.xg = round(xg, 2);
  if (penalty) detail.penalty = true;
  if (ownGoal) detail.ownGoal = true;
  if (header) detail.header = true;
  if (freeKick) detail.freeKick = true;
  emitEvent(state, 'goal', {
    team: scoringSide,
    playerId: scorer ? scorer.id : undefined,
    secondaryPlayerId: assist ? assist.id : undefined,
    detail,
  });

  // Celebration state (kickoff happens when the timer expires).
  state.mode = 'goal';
  state.restart = null;
  state.pendingShot = null;
  state.pendingPass = null;
  state.deflectedShot = null;
  state.woodworkShot = null;
  state.lastPass = null;
  state.goalTimer = 1.65;
  state.goalFor = scoringSide;
  state.goalCelebrantId = scorer ? scorer.id : null;
  state.goalKickoffTeam = concedingSide;
  const b = state.ball;
  b.ownerId = null;
  b.x = clamp(gx + dir * 0.9, -FIELD.halfLength - 1.2, FIELD.halfLength + 1.2);
  b.y = clamp(b.y, -FIELD.goalHalf + 0.5, FIELD.goalHalf - 0.5);
  b.z = R;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.spinX = 0;
  b.spinY = 0;
  b.spinZ = 0;
  b.rolling = true;
  state.possessionTeam = concedingSide;
  // Players jog back toward their kickoff positions while celebrating; the
  // scorer stays put to celebrate.
  assignKickoffPositions(state, concedingSide);
  for (const p of state.onPitch) {
    if (p.id === state.goalCelebrantId && p.team === scoringSide) {
      p.targetX = p.x;
      p.targetY = p.y;
      p.intent = 0;
      p.vx = 0;
      p.vy = 0;
    } else {
      p.targetX = p.restartX;
      p.targetY = p.restartY;
      p.intent = 2;
    }
  }
  void conceding;
}

// ─────────────────────────────────────────────────────────────────────────────
// Out of play
// ─────────────────────────────────────────────────────────────────────────────

export function handleOut(
  state: MatchState,
  out: { kind: 'goal_line'; side: 1 | -1; x: number; y: number } | { kind: 'throw_in'; x: number; y: number; side: 1 | -1 },
): void {
  state.debug.lastBallOutAt = state.time;
  if (state.pendingPass) state.debug.passOut++;
  // A live shot that misses the target: record shot_missed before the restart.
  const liveShot = state.pendingShot && !state.pendingShot.resolved ? state.pendingShot : null;
  if (liveShot) {
    const sdir = teamOf(state, liveShot.team).attackDir;
    const sgx = goalX(sdir);
    emitEvent(state, 'shot_missed', {
      team: liveShot.team,
      playerId: liveShot.shooterId,
      detail: {
        distance: round(Math.hypot(sgx - liveShot.fromX, liveShot.fromY), 1),
        ...(liveShot.header ? { header: true } : {}),
        ...(liveShot.freeKick ? { freeKick: true } : {}),
        ...(liveShot.penalty ? { penalty: true } : {}),
      },
    });
  }
  // A shot that hit the frame and then went out of play.
  if (state.woodworkShot) {
    const w = state.woodworkShot;
    state.woodworkShot = null;
    const wdir = teamOf(state, w.team).attackDir;
    const wgx = goalX(wdir);
    emitEvent(state, 'shot_missed', {
      team: w.team,
      playerId: w.shooterId,
      detail: {
        woodwork: true,
        distance: round(Math.hypot(wgx - w.fromX, w.fromY), 1),
        ...(w.header ? { header: true } : {}),
        ...(w.freeKick ? { freeKick: true } : {}),
      },
    });
  }
  state.pendingShot = null;
  state.pendingPass = null;
  state.lastPass = null;
  state.deflectedShot = null;
  const lastTeam = state.ball.lastTouchTeam;
  if (state.endPending) {
    finishHalf(state);
    return;
  }
  if (out.kind === 'throw_in') {
    const toTeam: TeamSide = lastTeam ? otherSide(lastTeam) : 'home';
    state.debug.outThrowIn++;
    setupThrowIn(state, toTeam, out.x, out.y);
    return;
  }
  // Goal line: which team attacks that goal?
  const attackingSide: TeamSide = state.home.attackDir === out.side ? 'home' : 'away';
  const defendingSide = otherSide(attackingSide);
  const last = lastTeam;
  if (last === attackingSide) {
    // Goal kick to the defending side.
    state.debug.outGoalKick++;
    setupGoalKick(state, defendingSide, out.side, out.y);
  } else if (last === defendingSide) {
    state.debug.outCorner++;
    setupCorner(state, attackingSide, out.side, out.y >= 0 ? 1 : -1);
  } else {
    state.debug.outGoalKick++;
    setupGoalKick(state, defendingSide, out.side, out.y);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Fouls / cards / offside
// ─────────────────────────────────────────────────────────────────────────────

function sendOff(state: MatchState, p: PlayerState): void {
  p.sentOff = true;
  p.onPitch = false;
  p.vx = 0;
  p.vy = 0;
  p.speed = 0;
  p.sentOff = true;
  const idx = state.onPitch.indexOf(p);
  if (idx >= 0) state.onPitch.splice(idx, 1);
  if (state.ball.ownerId === p.id) {
    state.ball.ownerId = null;
    state.ball.looseSince = state.time;
    state.ball.vx = 0;
    state.ball.vy = 0;
    state.ball.vz = 0;
  }
  state.aiDirty = true;
  // If the keeper is sent off, the team plays without a recognised GK.
  state.debug.redCards++;
}

export function handleFoulRestart(state: MatchState, foul: FoulInfo): void {
  const off = state.byId.get(foul.offenderId);
  const vic = state.byId.get(foul.victimId);
  if (!off || !vic) return;
  const offTeam = teamOf(state, off.team);
  const vicTeam = teamOf(state, otherSide(off.team));
  const inBox = inOwnPenaltyArea(offTeam, foul.x, foul.y);
  offTeam.stats.fouls++;
  emitEvent(state, 'foul', {
    team: off.team,
    playerId: off.id,
    secondaryPlayerId: vic.id,
    detail: { reason: foul.slide ? 'slide' : 'tackle', ...(inBox ? { penalty: true } : {}) },
  });
  adjustRating(state, off, -0.08);

  // ── Cards ────────────────────────────────────────────────────────────────
  const totalReds = state.home.stats.redCards + state.away.stats.redCards;
  const redsAllowed = offTeam.stats.redCards < 1 && totalReds < 2 && !off.isGK;
  const agg = off.attrs.aggression;
  let doYellow = false;
  let doRed = false;
  let secondYellow = false;

  // Straight red: very rare, slightly more likely for reckless slides.
  let straightRedChance = 0;
  if (redsAllowed) straightRedChance = foul.slide ? 0.007 + Math.max(0, agg - 70) * 0.0003 : 0.0012;
  if (redsAllowed && state.rng.chance(straightRedChance)) {
    doRed = true;
    secondYellow = false;
  } else {
    let baseYellow = 0.09 + (agg - 50) * 0.0016 + (foul.slide ? 0.07 : 0) + (inBox ? 0.015 : 0);
    let yc = baseYellow;
    if (off.yellowCount >= 1) yc *= 0.24;
    // Team yellow cap only blocks a player's FIRST booking; a player already on
    // a yellow can still receive a second yellow (and be sent off).
    if (offTeam.stats.yellowCards >= MAX_YELLOWS_PER_TEAM && off.yellowCount === 0) yc = 0;
    if (off.yellowCount >= 1 && !redsAllowed) yc = 0;
    if (state.rng.chance(clamp(yc, 0, 0.75))) {
      doYellow = true;
      if (off.yellowCount >= 1) {
        doRed = true;
        secondYellow = true;
      }
    }
  }

  const clock = eventClock(state);
  if (doYellow) {
    off.yellowCount++;
    offTeam.stats.yellowCards++;
    const rec: CardRecord = {
      team: off.team,
      playerId: off.id,
      playerName: off.name,
      minute: clock.minute,
      ...(clock.stoppage ? { stoppage: clock.stoppage } : {}),
      color: 'yellow',
    };
    state.cards.push(rec);
    emitEvent(state, 'yellow_card', {
      team: off.team,
      playerId: off.id,
      detail: { reason: 'foul', ...(secondYellow ? { secondYellow: true } : {}) },
    });
    adjustRating(state, off, -0.32);
  }
  if (doRed) {
    offTeam.stats.redCards++;
    const rec: CardRecord = {
      team: off.team,
      playerId: off.id,
      playerName: off.name,
      minute: clock.minute,
      ...(clock.stoppage ? { stoppage: clock.stoppage } : {}),
      color: 'red',
    };
    state.cards.push(rec);
    emitEvent(state, 'red_card', {
      team: off.team,
      playerId: off.id,
      detail: secondYellow
        ? { secondYellow: true, reason: 'second_yellow' }
        : { reason: inBox ? 'dogso' : 'serious_foul' },
    });
    adjustRating(state, off, -0.8);
    sendOff(state, off);
  }

  // ── Restart ──────────────────────────────────────────────────────────────
  if (inBox) {
    setupPenalty(state, vic.team);
    emitEvent(state, 'penalty_awarded', {
      team: vic.team,
      playerId: vic.id,
      secondaryPlayerId: off.id,
      detail: { reason: 'foul' },
    });
    if (state.endPending) state.endAfterPenalty = true;
    return;
  }
  if (state.endPending) {
    finishHalf(state);
    return;
  }
  setupFreeKick(state, vic.team, foul.x, foul.y);
}

/** Offside flagged: indirect free kick to the defending side. */
export function awardOffside(state: MatchState, offender: PlayerState): void {
  const atk = teamOf(state, offender.team);
  const defSide = otherSide(offender.team);
  atk.stats.offsides++;
  state.debug.offsideFlags++;
  const passerId = state.pendingPass ? state.pendingPass.fromId : undefined;
  emitEvent(state, 'offside', {
    team: offender.team,
    playerId: offender.id,
    secondaryPlayerId: passerId,
  });
  const sx = clamp(offender.x, -FIELD.halfLength + 2, FIELD.halfLength - 2);
  const sy = clamp(offender.y, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);
  state.ball.ownerId = null;
  state.ball.x = sx;
  state.ball.y = sy;
  state.ball.z = R;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  state.pendingPass = null;
  state.lastPass = null;
  state.ball.lastTouchTeam = offender.team;
  state.ball.lastTouchPlayerId = offender.id;
  if (state.endPending) {
    finishHalf(state);
    return;
  }
  setupFreeKick(state, defSide, sx, sy);
}

/** Kickoff after a goal celebration. */
export function startKickoffAfterGoal(state: MatchState): void {
  const kickingTeam: TeamSide = state.goalKickoffTeam ?? 'home';
  state.goalFor = null;
  state.goalCelebrantId = null;
  state.goalTimer = 0;
  setupKickoff(state, kickingTeam, false);
  state.possessionTeam = kickingTeam;
}

export { offsideCandidatesFor, setLastTouch, CADENCE, PRESSING_VALUE, xFromProgress, playerOf, round };
