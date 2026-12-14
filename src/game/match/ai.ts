/**
 * Team shape, pressing/marking plans, off-ball movement targets, on-ball
 * decisions (pass / cross / through ball / shot / clearance / dribble) and AI
 * substitutions.
 *
 * Design notes:
 *  - Run targets for attackers are clamped to the offside line while the ball
 *    is not in flight; once a pass is played they burst into the box freely.
 *  - Every decision uses player attributes + tactics + game state + seeded rng.
 *  - Targets are refreshed at 10 Hz (`updateAIDecisions`); movement integration
 *    runs every tick in engine.ts.
 */
import type { TeamSide } from '../types';
import {
  goalX,
  otherSide,
  progressOf,
  teamOf,
  xFromProgress,
} from './state';
import {
  computeXG,
  executePass,
  executeShot,
  isOffsidePosition,
  keeperOf,
  offsideCandidatesFor,
  pressureOn,
  setAnim,
  offsideLineAdv,
  passSigma,
} from './actions';
import {
  CADENCE,
  FIELD,
  LOCO,
  MENTALITY_VALUE,
  PASSING_VALUE,
  PRESSING_VALUE,
  TEMPO_VALUE,
  LINE_VALUE,
  WIDTH_VALUE,
  MAX_SUBS,
} from './constants';
import { clamp, dist as distance, lerp, pointSegmentDist2, round } from './math';
import { predictBall } from './physics';
import { adjustRating } from './ratings';
import type {
  EffectiveTactics,
  MatchState,
  PassKind,
  PlayerState,
  Role,
  TeamState,
} from './types';
import { performSubstitution } from './actions';

// ─────────────────────────────────────────────────────────────────────────────
// Effective tactics
// ─────────────────────────────────────────────────────────────────────────────

export function effectiveTactics(state: MatchState, side: TeamSide): EffectiveTactics {
  const team = teamOf(state, side);
  const opp = teamOf(state, otherSide(side));
  const t = team.tactics;
  let mentality = MENTALITY_VALUE[t.mentality] ?? 0;
  let pressing = PRESSING_VALUE[t.pressing] ?? 1;
  let tempo = TEMPO_VALUE[t.tempo] ?? 0;
  let width = WIDTH_VALUE[t.width] ?? 0;
  let line = LINE_VALUE[t.line] ?? 0;
  let passing = PASSING_VALUE[t.passing] ?? 0;
  let push = 0;
  let urgency = 0;

  const minute = state.time / 60;
  const diff = team.score - opp.score;
  if (minute > 56) {
    if (diff < 0) {
      const k = clamp((minute - 56) / 22, 0, 1);
      const chase = Math.min(2, -diff + 0.35);
      push += 0.05 * k * chase;
      mentality += 0.95 * k * Math.min(1.6, chase);
      tempo += 0.35 * k;
      pressing += 0.4 * k;
      passing += 0.45 * k;
      line += 0.3 * k;
      urgency += 0.55 * k;
    } else if (diff > 0) {
      const k = clamp((minute - 54) / 24, 0, 1);
      push -= 0.032 * k;
      mentality -= 0.6 * k;
      tempo -= 0.32 * k;
      line -= 0.32 * k;
      passing -= 0.28 * k;
      urgency += 0.12 * k;
    }
  }
  // Counter-attack: just won the ball.
  if (team.wonBallAt > 0 && state.time - team.wonBallAt < 4.6) {
    const k = 1 - (state.time - team.wonBallAt) / 4.6;
    tempo += 0.5 * k;
    passing += 0.42 * k;
    urgency += 0.45 * k;
    push += 0.022 * k;
  }
  // Stale possession in own half → more directness.
  let stale = 0;
  if (team.ownHalfSince > 0) {
    stale = clamp((state.time - team.ownHalfSince - 7) / 9, 0, 1);
    urgency += 0.35 * stale;
    passing += 0.3 * stale;
    tempo += 0.15 * stale;
  }
  // Counter-press window.
  const pressingNow = state.time < team.pressUntil ? Math.max(pressing, 2.15) : pressing;
  const pressUrgency = state.time < team.pressUntil ? clamp((team.pressUntil - state.time) / 2.2, 0, 1) : 0;

  void stale;
  return {
    mentality: clamp(mentality, -2.3, 2.3),
    pressing: clamp(pressingNow, 0, 3.2),
    tempo: clamp(tempo, -1.25, 1.45),
    width: clamp(width, -1, 1),
    line: clamp(line, -1.4, 1.4),
    passing: clamp(passing, -1.2, 1.5),
    push: clamp(push, -0.055, 0.085),
    pressUrgency,
    urgency: clamp(urgency, 0, 1.5),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Contexts & plans
// ─────────────────────────────────────────────────────────────────────────────

interface SideCtx {
  state: MatchState;
  team: TeamState;
  side: TeamSide;
  opp: TeamState;
  dir: 1 | -1;
  poss: boolean;
  bp: number;
  ballX: number;
  ballY: number;
  eff: EffectiveTactics;
  carrier: PlayerState | null;
  plan: TeamPlan;
  passFromUs: boolean;
  passToUs: boolean;
  shotLive: boolean;
}

interface TeamPlan {
  presserIds: string[];
  chaserIds: string[];
  marks: Map<string, string>;
  chaseX: number;
  chaseY: number;
  targetIsCarrier: boolean;
}

const ROLE_MARK_COST: Partial<Record<Role, Partial<Record<Role, number>>>> = {
  CB: { ST: 0, AM: 5, W: 10, CM: 9, FB: 13, DM: 11 },
  FB: { W: 0, FB: 2, ST: 13, AM: 8, CM: 8, DM: 10 },
  DM: { AM: 0, CM: 2, ST: 7, W: 11, FB: 11, DM: 4 },
  CM: { CM: 0, AM: 2, DM: 2, ST: 11, W: 8, FB: 8 },
  W: { FB: 0, W: 2, CM: 9, AM: 9, ST: 15, DM: 13 },
  AM: { CM: 4, AM: 4, DM: 5, FB: 9, W: 8, ST: 13 },
  ST: { CM: 7, FB: 13, DM: 10, AM: 11, W: 11, ST: 20 },
};

function sideHasPossession(state: MatchState, side: TeamSide): boolean {
  if (state.mode === 'restart' && state.restart) return state.restart.team === side;
  if (state.mode === 'goal' && state.goalFor) return state.goalFor !== side;
  if (state.mode === 'ended') return true;
  const ownerId = state.ball.ownerId;
  if (ownerId) {
    const o = state.byId.get(ownerId);
    if (o) return o.team === side;
  }
  if (state.pendingPass) return state.pendingPass.fromTeam === side;
  if (state.pendingShot) return state.pendingShot.team === side;
  return (state.ball.lastTouchTeam ?? 'home') === side;
}

function chasePoint(state: MatchState): { x: number; y: number; isCarrier: boolean } {
  const b = state.ball;
  if (b.ownerId) {
    const c = state.byId.get(b.ownerId);
    if (c && c.onPitch) return { x: c.x + c.vx * 0.1, y: c.y + c.vy * 0.1, isCarrier: true };
  }
  const t = 0.32;
  const p = predictBall(b, t);
  return { x: clamp(p.x, -FIELD.halfLength + 0.5, FIELD.halfLength - 0.5), y: clamp(p.y, -FIELD.halfWidth + 0.5, FIELD.halfWidth - 0.5), isCarrier: false };
}

function buildPlan(state: MatchState, side: TeamSide, eff: EffectiveTactics, poss: boolean): TeamPlan {
  const team = teamOf(state, side);
  const dir = team.attackDir;
  const cp = chasePoint(state);
  const plan: TeamPlan = {
    presserIds: [],
    chaserIds: [],
    marks: new Map<string, string>(),
    chaseX: cp.x,
    chaseY: cp.y,
    targetIsCarrier: cp.isCarrier,
  };
  const outfield: PlayerState[] = [];
  const opps: PlayerState[] = [];
  for (const p of state.onPitch) {
    if (p.team === side) {
      if (!p.isGK) outfield.push(p);
    } else if (!p.isGK) {
      opps.push(p);
    }
  }
  if (outfield.length === 0) return plan;
  const carrierId = poss ? null : state.ball.ownerId;
  const pendingPass = state.pendingPass;
  const shotLive = !!state.pendingShot;

  if (poss) {
    // Attacking side: only chase a genuinely loose ball (not a pass in flight).
    if (!state.ball.ownerId && !pendingPass && !shotLive) {
      outfield.sort((a, b) => distance(a.x, a.y, cp.x, cp.y) - distance(b.x, b.y, cp.x, cp.y));
      for (let i = 0; i < Math.min(2, outfield.length); i++) plan.chaserIds.push(outfield[i].id);
    }
    return plan;
  }

  // Defending side. Pressers: nearest outfielders to the ball / carrier.
  if (!shotLive) {
    outfield.sort((a, b) => distance(a.x, a.y, cp.x, cp.y) - distance(b.x, b.y, cp.x, cp.y));
    const wantPress = eff.pressing >= 0.45 || eff.pressUrgency > 0.15 || progressOf(state.ball.x, dir) < 0.6;
    if (wantPress) {
      plan.presserIds.push(outfield[0].id);
      const bp = progressOf(state.ball.x, dir);
      const second =
        eff.pressing >= 1.5 ||
        (eff.pressUrgency > 0.2 && eff.pressing >= 0.9) ||
        (pendingPass && eff.pressing >= 0.9 && bp < 0.56) ||
        (pendingPass && eff.pressUrgency > 0.1);
      if (second && outfield.length > 1) plan.presserIds.push(outfield[1].id);
    }
  }

  // Man-marking assignments for the remaining defenders.
  const pressSet = new Set(plan.presserIds);
  const defenders = outfield.filter((p) => !pressSet.has(p.id));
  if (defenders.length === 0) return plan;
  const ownGoal = -dir * FIELD.halfLength;
  const threats = opps
    .filter((o) => o.id !== carrierId)
    .filter((o) => {
      // Distance from our goal along the pitch.
      const dGoal = dir * (o.x - ownGoal);
      return dGoal < 58;
    })
    .sort((a, b) => dir * (a.x - ownGoal) - dir * (b.x - ownGoal));
  const usedDef = new Set<string>();
  const assignedOpp = new Set<string>();
  const ballDeep = progressOf(state.ball.x, dir) < 0.42;
  const maxMarks = 6;
  let markCount = 0;
  for (const opp of threats) {
    if (markCount >= maxMarks) break;
    if (assignedOpp.has(opp.id)) continue;
    let best: PlayerState | null = null;
    let bestCost = 1e9;
    for (const def of defenders) {
      if (usedDef.has(def.id)) continue;
      let cost = ROLE_MARK_COST[def.role]?.[opp.role] ?? 11;
      if ((def.role === 'ST' || def.role === 'AM') && !ballDeep) cost += 6;
      if (def.role === 'W' && !ballDeep && opp.role !== 'FB' && opp.role !== 'W') cost += 4;
      // Which side of the pitch?
      if (opp.role === 'W' || opp.role === 'FB') {
        const sameSide = Math.sign(def.slotY * dir) === Math.sign(opp.y || 1);
        cost += sameSide ? -3 : 5;
      }
      cost += distance(def.x, def.y, opp.x, opp.y) * 0.17;
      if (cost < bestCost) {
        bestCost = cost;
        best = def;
      }
    }
    if (best && bestCost < 19.5) {
      usedDef.add(best.id);
      assignedOpp.add(opp.id);
      plan.marks.set(best.id, opp.id);
      markCount++;
    }
  }
  return plan;
}

function makeCtx(state: MatchState, side: TeamSide, eff: EffectiveTactics, plan: TeamPlan): SideCtx {
  const team = teamOf(state, side);
  const dir = team.attackDir;
  const poss = sideHasPossession(state, side);
  const ball = state.ball;
  const carrier = ball.ownerId ? (state.byId.get(ball.ownerId) ?? null) : null;
  const pendingPass = state.pendingPass;
  return {
    state,
    team,
    side,
    opp: teamOf(state, otherSide(side)),
    dir,
    poss,
    bp: clamp(progressOf(ball.x, dir), 0, 1),
    ballX: ball.x,
    ballY: ball.y,
    eff,
    carrier,
    plan,
    passFromUs: !!pendingPass && pendingPass.fromTeam === side,
    passToUs: !!pendingPass && pendingPass.fromTeam !== side,
    shotLive: !!state.pendingShot,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Shape targets
// ─────────────────────────────────────────────────────────────────────────────

interface ShapeResult {
  x: number;
  y: number;
  /** true when the target is an attacking run (offside line applies). */
  run: boolean;
}

function clampPitch(x: number, y: number): { x: number; y: number } {
  return {
    x: clamp(x, -FIELD.halfLength + 1.0, FIELD.halfLength - 1.0),
    y: clamp(y, -FIELD.halfWidth + 1.2, FIELD.halfWidth - 1.2),
  };
}

function shapeTarget(state: MatchState, p: PlayerState, ctx: SideCtx): ShapeResult {
  const { dir, eff, poss, bp, ballX, ballY, team } = ctx;
  const ownX = -dir * FIELD.halfLength;
  const gx = dir * FIELD.halfLength;
  const ballSide = ballY >= 0 ? 1 : -1;
  const myBaseY = p.slotY * 31 * dir;
  const myWorldSide = Math.sign(p.slotY * dir) || ballSide;
  const onBallSide = myWorldSide === ballSide;
  const widthMul = 1 + eff.width * 0.13;
  const deepBall = poss && (state.ball.ownerId === null || ctx.passFromUs || progressOf(state.ball.x, dir) < 0.4);
  const buildUp = poss && bp < 0.4;
  const finalThird = bp > 0.68;
  const wideBall = Math.abs(ballY) > 11;

  const worldX = (norm: number) => ownX + dir * clamp(norm, 0.02, 0.965) * FIELD.halfLength * 2;
  const clampX = (x: number) => clamp(x, -FIELD.halfLength + 1.5, FIELD.halfLength - 1.5);

  // Defensive line (in progress units, 0..1 from own goal).
  let defLine: number;
  if (poss) {
    defLine = 0.245 + (bp - 0.45) * 0.42 + eff.mentality * 0.034 + eff.line * 0.038 + eff.push * 0.55;
  } else {
    defLine = 0.135 + bp * 0.34 + eff.mentality * 0.026 + eff.line * 0.048 + eff.push * 0.55 + Math.max(0, eff.pressing - 1) * 0.018;
  }
  defLine = clamp(defLine, 0.085, 0.64);

  let x = 0;
  let y = 0;
  let run = false;

  switch (p.role) {
    case 'GK': {
      // Handled by caller (gkTarget); fallback position.
      x = ownX + dir * 3;
      y = clamp(ballY * 0.12, -3, 3);
      return { x, y, run: false };
    }
    case 'CB': {
      let norm = defLine + (p.slotX - 0.19) * 0.28;
      y = myBaseY * 0.92 + (ballY - myBaseY) * (poss ? 0.14 : 0.22);
      if (poss && buildUp) {
        // Split the centre-backs to give the GK/CB a wide passing angle.
        y = myBaseY * 1.05 + (p.slotY < 0 ? -3.2 : 3.2);
        norm = defLine + 0.015;
      }
      if (poss && bp > 0.62 && eff.mentality > 0.5) norm += 0.02;
      x = worldX(norm);
      break;
    }
    case 'FB': {
      const wingBack = p.slotLine === 'MID';
      let norm: number;
      if (poss) {
        if (bp < 0.42) {
          norm = defLine + 0.035;
          y = myBaseY * 0.95 * widthMul + (ballY - myBaseY) * 0.08;
        } else if (bp < 0.68) {
          const flank = onBallSide;
          norm = defLine + 0.10 + (flank ? 0.075 : 0.01);
          y = myBaseY * 0.98 * widthMul + (ballY - myBaseY) * 0.09 + (flank ? myWorldSide * 1.5 : 0);
        } else {
          const flank = onBallSide;
          if (flank) {
            norm = 0.88;
            y = myWorldSide * (25.5 + eff.width * 1.5);
          } else {
            norm = 0.78 + (wingBack ? 0.04 : 0);
            y = myBaseY * (0.88 * widthMul);
          }
          if (eff.mentality <= -1) norm -= 0.05;
          if (eff.mentality >= 1.2) norm += 0.02;
        }
        x = worldX(norm);
      } else {
        norm = defLine - 0.005 + (p.slotX - 0.24) * 0.2 + (wingBack ? 0.03 : 0);
        x = worldX(norm);
        y = myBaseY * 0.8 + (ballY - myBaseY) * 0.18;
      }
      break;
    }
    case 'DM': {
      let norm: number;
      if (poss) {
        const owner = state.ball.ownerId ? state.byId.get(state.ball.ownerId) : null;
        if (buildUp && owner && (owner.isGK || owner.role === 'CB' || owner.role === 'FB')) {
          // Drop between/alongside the CBs to receive.
          norm = defLine + 0.07;
          y = clamp(ballY * 0.25 + (p.slotY * 31 * dir) * 0.4, -12, 12);
        } else if (finalThird) {
          norm = clamp(0.62 + (bp - 0.72) * 0.3, 0.6, 0.72) + eff.urgency * 0.02;
          y = myBaseY * 0.3 + ballY * 0.32;
        } else {
          norm = clamp(defLine + 0.12 + Math.max(0, bp - 0.45) * 0.24, 0.3, 0.68) + eff.urgency * 0.025;
          y = myBaseY * 0.5 + ballY * 0.3;
        }
        x = worldX(norm);
      } else {
        let norm = clamp(defLine + 0.085 + (bp - 0.3) * 0.05, 0.12, 0.48);
        if (bp < 0.2) norm = Math.min(norm, 0.12);
        x = worldX(norm);
        y = clamp(myBaseY * 0.45 + ballY * 0.4, -14, 14);
      }
      break;
    }
    case 'CM': {
      let norm: number;
      if (poss) {
        if (finalThird) {
          const far = myWorldSide !== ballSide;
          norm = far ? 0.82 + (bp - 0.72) * 0.1 : 0.74 + (bp - 0.72) * 0.14;
          y = far ? -ballSide * 6.5 : ballSide * 8.5;
          run = far;
        } else {
          norm = clamp(bp + 0.02 + (bp < 0.4 ? 0.09 : 0), 0.34, 0.82) + eff.urgency * 0.03;
          y = myBaseY * 0.7 + ballY * 0.28;
        }
        x = worldX(norm);
      } else {
        x = worldX(clamp(defLine + 0.145 + Math.max(0, bp - 0.35) * 0.12, 0.16, 0.56));
        y = clamp(myBaseY * 0.58 + ballY * 0.36, -20, 20);
      }
      break;
    }
    case 'AM': {
      let norm: number;
      if (poss) {
        if (finalThird) {
          norm = 0.84 + (bp - 0.72) * 0.15;
          y = clamp(ballY * 0.28 + p.runSide * 4.5, -12, 12);
          run = true;
        } else {
          norm = clamp(bp + 0.1 + (bp < 0.4 ? 0.06 : 0), 0.42, 0.82) + eff.urgency * 0.035;
          y = myBaseY * 0.5 + ballY * 0.3;
        }
        x = worldX(norm);
      } else {
        x = worldX(clamp(defLine + 0.17 + bp * 0.05, 0.18, 0.56));
        y = clamp(myBaseY * 0.42 + ballY * 0.36, -16, 16);
      }
      break;
    }
    case 'W': {
      let norm: number;
      if (poss) {
        if (bp < 0.55) {
          norm = clamp(0.48 + (bp - 0.3) * 0.55, 0.45, 0.67) + eff.urgency * 0.02;
          y = myBaseY * widthMul + (ballY - myBaseY) * 0.06;
          if (onBallSide) y += myWorldSide * 1.5;
          else y *= 0.9;
        } else if (bp < 0.72) {
          norm = 0.72 + (bp - 0.55) * 0.5;
          y = onBallSide ? myBaseY * 1.02 * widthMul : myBaseY * 0.82;
          run = true;
        } else {
          if (onBallSide) {
            // Wide byline for the cross / cutback.
            norm = 0.9 + (bp - 0.72) * 0.12;
            y = myWorldSide * (24.5 + 2 * eff.width);
          } else {
            // Far winger attacks the back post / edge of box.
            norm = 0.885 + (bp - 0.72) * 0.1;
            y = -ballSide * 6.5 + p.runSide * 1.4;
          }
          run = true;
        }
        x = worldX(norm);
      } else {
        x = worldX(defLine + 0.075 + (bp < 0.45 ? 0.025 : 0.055));
        y = clamp(myBaseY * 0.72 * widthMul + ballY * 0.14, -28, 28);
      }
      break;
    }
    case 'ST':
    default: {
      let norm: number;
      if (poss) {
        if (bp > 0.68) {
          norm = 0.885 + clamp((bp - 0.68) * 0.18, 0, 0.05);
          if (wideBall) {
            y = (p.runSide >= 0 ? ballSide : -ballSide) * (p.runSide === 0 ? 5.0 : 6.5);
          } else {
            y = p.runSide * 6.2 + ballY * 0.18;
          }
          if (Math.abs(y) < 1.8) y = ballSide * 2.6;
          run = true;
        } else if (bp > 0.55) {
          norm = clamp(0.72 + (bp - 0.55) * 0.72, 0.7, 0.83) + eff.urgency * 0.025;
          y = myBaseY * 0.45 + ballY * 0.14 + p.runSide * 2.2;
          run = true;
        } else {
          norm = clamp(0.58 + (bp - 0.3) * 0.45, 0.52, 0.69) + eff.urgency * 0.03;
          y = myBaseY * 0.4 + ballY * 0.18 + p.runSide * 1.2;
        }
        x = worldX(norm);
      } else {
        norm = clamp(0.43 + 0.2 * bp + 0.06 + eff.push * 1.2, 0.38, 0.6);
        x = worldX(norm);
        y = clamp(myBaseY * 0.45 + ballY * 0.2, -12, 12);
      }
      break;
    }
  }

  // Marking: blend the shape target toward the goal-side of the marked opponent.
  if (!poss) {
    const markId = ctx.plan.marks.get(p.id);
    if (markId) {
      const opp = state.byId.get(markId);
      if (opp && opp.onPitch) {
        const oppNorm = progressOf(opp.x, dir);
        // Tighter marking inside our own box so attackers cannot camp on the
        // six-yard line unopposed; markers may follow right to the goal line.
        const inOwnBox = oppNorm < 0.17;
        const goalSide = inOwnBox ? 0.58 : 1.02 + (p.role === 'CB' ? 0.22 : p.role === 'FB' ? 0.08 : 0.32);
        let mx = opp.x - dir * goalSide;
        // Do not get dragged behind our own goal line.
        mx = clamp(mx, -FIELD.halfLength + 0.9, FIELD.halfLength - 0.9);
        if (inOwnBox) {
          // Straight to the goal-side shoulder of the attacker (in behind).
          const myBox = clamp(opp.y * 0.97 + ballY * 0.03, -28, 28);
          x = lerp(x, mx, 0.96);
          y = lerp(y, myBox, 0.9);
          const cpx = clampPitch(clampX(x), y);
          return { x: cpx.x, y: cpx.y, run };
        }
        // Hold the line unless the opponent is closer to our goal than the line.
        if (p.role === 'CB' || p.role === 'FB') {
          const lineX = worldX(defLine + 0.035);
          if (dir * (opp.x - lineX) > 0) {
            // Opponent is upfield of our line: stay on/just ahead of the line.
            mx = dir === 1 ? Math.min(mx, lineX) : Math.max(mx, lineX);
          }
        }
        const my = clamp(opp.y * 0.9 + ballY * 0.06, -29, 29);
        const w = p.role === 'CB' ? 0.94 : p.role === 'FB' ? 0.94 : p.role === 'DM' ? 0.8 : p.role === 'W' ? 0.72 : 0.68;
        x = lerp(x, mx, w);
        y = lerp(y, my, w);
        void oppNorm;
      }
    }
    // Defensive shape shift when no mark: compress toward ball side.
    if (p.role === 'CM' || p.role === 'AM') {
      y = clamp(y, -24, 24);
    }
  }

  // Attacking runs: keep runs in behind onside until the pass is actually played.
  if (poss && run && !ctx.passFromUs && !ctx.shotLive) {
    const adv = dir * x;
    if (adv > 0.5) {
      const line = offsideLineAdv(state, team.side);
      const limit = line + p.runSlack;
      if (adv > limit) x = dir * limit;
    }
  }

  const cp = clampPitch(clampX(x), y);
  return { x: cp.x, y: cp.y, run };
}

/** Publish a shape-only target (used by restarts to organise players). */
export function restartShapeTarget(
  state: MatchState,
  p: PlayerState,
  side: TeamSide,
  poss: boolean,
  spotX: number,
  spotY: number,
): { x: number; y: number } {
  const eff = effectiveTactics(state, side);
  const team = teamOf(state, side);
  const dir = team.attackDir;
  const plan: TeamPlan = { presserIds: [], chaserIds: [], marks: new Map(), chaseX: spotX, chaseY: spotY, targetIsCarrier: false };
  const ctx: SideCtx = {
    state,
    team,
    side,
    opp: teamOf(state, otherSide(side)),
    dir,
    poss,
    bp: clamp(progressOf(spotX, dir), 0, 1),
    ballX: spotX,
    ballY: spotY,
    eff,
    carrier: null,
    plan,
    passFromUs: false,
    passToUs: false,
    shotLive: false,
  };
  const r = shapeTarget(state, p, ctx);
  return { x: r.x, y: r.y };
}

// ─────────────────────────────────────────────────────────────────────────────
// Goalkeeper positioning
// ─────────────────────────────────────────────────────────────────────────────

function gkTarget(state: MatchState, p: PlayerState, ctx: SideCtx): { x: number; y: number; intent: number } {
  const { dir, poss } = ctx;
  const ownX = -dir * FIELD.halfLength;
  const ball = state.ball;
  const dx = Math.abs(ball.x - ownX);
  const b = state.ball;
  // If the keeper owns the ball, move to a distribution spot (or hold).
  if (b.ownerId === p.id) {
    const tx = ownX + dir * clamp(2.6 + (progressOf(b.x, dir) * 105) * 0.08, 2.6, 5.8);
    return { x: tx, y: clamp(ball.y * 0.2, -5, 5), intent: 1 };
  }
  // Claim loose balls in the six-yard area and crosses into the box; otherwise
  // hold a sensible line and narrow the angle (do NOT charge out at a shooter).
  const incomingCross =
    !!state.pendingPass &&
    state.pendingPass.fromTeam !== p.team &&
    (state.pendingPass.kind === 'cross' || state.pendingPass.kind === 'lofted') &&
    Math.abs(state.pendingPass.targetX - ownX) < 7.0 &&
    Math.abs(state.pendingPass.targetY) < 4.6;
  const ballSpeed = Math.hypot(b.vx, b.vy);
  const looseInBox = !b.ownerId && ((dx < 6.0 && Math.abs(ball.y) < 4.6 && ballSpeed < 7) || incomingCross);
  if (looseInBox) {
    const target = predictBall(b, 0.36);
    const gkMin = Math.min(ownX + dir * 1.0, ownX + dir * 1.9);
    const gkMax = Math.max(ownX + dir * 1.0, ownX + dir * 1.9);
    const tx = clamp(target.x, gkMin, gkMax);
    const ty = clamp(target.y, -2.6, 2.6);
    return { x: tx, y: ty, intent: 3 };
  }
  // Normal positioning: narrow the angle, come off the line proportionally.
  let off = clamp(1.25 + (dx - 9) * 0.11, 1.0, 5.6);
  if (dx < 12) off = clamp(1.0 + dx * 0.09, 1.0, 2.4);
  if (poss) off = Math.min(off, 4.0);
  const tx = ownX + dir * off;
  // Narrow the angle: stand on the line between the ball and the goal centre.
  const ty = clamp((ball.y * off * 1.12) / (dx + 1.5), -3.4, 3.4);
  return { x: tx, y: ty, intent: 2 };
}

// ─────────────────────────────────────────────────────────────────────────────
// Off-ball target computation
// ─────────────────────────────────────────────────────────────────────────────

function computeTarget(state: MatchState, p: PlayerState, ctx: SideCtx): { x: number; y: number; intent: number } {
  const { plan, dir, team, poss, eff } = ctx;
  const b = state.ball;
  const time = state.time;

  // Goalkeeper is special (but must still come out to meet a back-pass).
  if (p.isGK) {
    const bp0 = state.pendingPass;
    if (bp0 && bp0.fromTeam === team.side && bp0.targetId === p.id) {
      const bd = Math.hypot(state.ball.x - p.x, state.ball.y - p.y);
      const pred = predictBall(state.ball, clamp(bd / 8, 0.08, 0.8));
      return { x: clamp(pred.x, -FIELD.halfLength + 1, FIELD.halfLength - 1), y: clamp(pred.y, -FIELD.halfWidth + 1, FIELD.halfWidth - 1), intent: 3 };
    }
    const gk = gkTarget(state, p, ctx);
    const d = distance(p.x, p.y, gk.x, gk.y);
    return { x: gk.x, y: gk.y, intent: d > 7 ? 3 : gk.intent };
  }

  const owner = b.ownerId ? state.byId.get(b.ownerId) : null;
  if (owner && owner.id === p.id) {
    // Carrier target is handled in carrier logic; keep current target.
    return { x: p.targetX, y: p.targetY, intent: p.intent };
  }

  // 1. Intended receiver of our pass: chase the actual ball (not just the
  //    original aim point) so misplaced / under-hit passes are still met.
  const pass = state.pendingPass;
  if (pass && pass.fromTeam === team.side && pass.targetId === p.id) {
    const bd = Math.hypot(b.x - p.x, b.y - p.y);
    const lead = clamp(bd / 9.5, 0.06, 0.75);
    const pred = predictBall(b, lead);
    let tx = clamp(pred.x, -FIELD.halfLength + 1, FIELD.halfLength - 1);
    let ty = clamp(pred.y, -FIELD.halfWidth + 1, FIELD.halfWidth - 1);
    // When the ball is almost at our feet just go to it.
    if (bd < 3.2) {
      tx = clamp(b.x + b.vx * 0.12, -FIELD.halfLength + 1, FIELD.halfLength - 1);
      ty = clamp(b.y + b.vy * 0.12, -FIELD.halfWidth + 1, FIELD.halfWidth - 1);
    }
    return { x: tx, y: ty, intent: 3 };
  }

  // 2. Presser / chaser: go for the ball or jockey the carrier from the goal side.
  const pressRank = plan.presserIds.indexOf(p.id);
  if (pressRank >= 0 || plan.chaserIds.includes(p.id)) {
    let tx = plan.chaseX;
    let ty = plan.chaseY;
    if (plan.targetIsCarrier && owner && owner.onPitch) {
      // Hold a standoff on the goal side of the carrier; only the carrier
      // running at the defender creates a tackle contact.
      const ownX = -dir * FIELD.halfLength;
      const gdx = ownX - owner.x;
      const gdy = 0 - owner.y;
      const gl = Math.hypot(gdx, gdy) || 1;
      // Jockey when the carrier is running in midfield; step in and challenge
      // when the carrier is slow (receiving, turning) OR is in a dangerous area
      // near our goal (you cannot let him walk into the box).
      const slow = owner.speed < 3.6;
      const danger = progressOf(owner.x, dir) < 0.34;
      const lead = danger ? 0.05 : 0.14;
      let standoff: number;
      if (pressRank <= 0) standoff = slow ? 1.08 : danger ? 1.28 : 2.25;
      else standoff = slow ? 1.9 : danger ? 1.5 : 2.9;
      tx = owner.x + owner.vx * lead + (gdx / gl) * standoff;
      ty = owner.y + owner.vy * lead + (gdy / gl) * standoff;
      if (state.pendingPass && state.pendingPass.fromTeam !== team.side) {
        const pb = predictBall(b, 0.38);
        tx = pb.x;
        ty = pb.y;
      }
    }
    const d = distance(p.x, p.y, tx, ty);
    // Sprint to the jockeying spot; arrival logic slows the last metre.
    const intent = d > 0.6 ? 3 : 2;
    return { x: clamp(tx, -FIELD.halfLength + 0.5, FIELD.halfLength - 0.5), y: clamp(ty, -FIELD.halfWidth + 0.5, FIELD.halfWidth - 0.5), intent };
  }

  // 3. Shape / run / mark.
  const shape = shapeTarget(state, p, ctx);
  let intent = 2;
  const d = distance(p.x, p.y, shape.x, shape.y);
  if (shape.run || d > 9.5) intent = 3;
  else if (d > 2.8) intent = 2;
  else intent = 1;

  // Panic clearance / safety: defenders under heavy pressure near own goal
  // still get their shape target; the carrier logic handles clearances.

  void poss;
  void eff;
  void time;
  return { x: shape.x, y: shape.y, intent };
}

// ─────────────────────────────────────────────────────────────────────────────
// On-ball decisions
// ─────────────────────────────────────────────────────────────────────────────

interface PassOption {
  receiver: PlayerState;
  tx: number;
  ty: number;
  dist: number;
  score: number;
  laneMin: number;
  openness: number;
  offside: boolean;
  progressGain: number;
  toBox: boolean;
}

function laneInfo(state: MatchState, from: PlayerState, tx: number, ty: number): { laneMin: number; laneCount: number } {
  let laneMin = 99;
  let laneCount = 0;
  for (const o of state.onPitch) {
    if (o.team === from.team || o.isGK) continue;
    const r = pointSegmentDist2(o.x, o.y, from.x, from.y, tx, ty);
    const d = Math.sqrt(r.d2);
    if (d < laneMin) laneMin = d;
    if (d < 2.3) laneCount++;
  }
  return { laneMin, laneCount };
}

function evalPasses(state: MatchState, carrier: PlayerState, ctx: SideCtx, pressure: number, style: 'normal' | 'through' | 'keeper' = 'normal'): PassOption[] {
  const { dir, eff } = ctx;
  const out: PassOption[] = [];
  const gx = dir * FIELD.halfLength;
  const ownX = -dir * FIELD.halfLength;
  const cProg = progressOf(carrier.x, dir);
  const carrierGoals = state.ball.ownerId === carrier.id ? progressOf(carrier.x, dir) : cProg;

  for (const t of state.onPitch) {
    if (t.id === carrier.id || t.team !== carrier.team || t.sentOff) continue;
    if (style === 'keeper') {
      if (t.role !== 'CB' && t.role !== 'FB' && t.role !== 'DM') continue;
    }
    if (t.isGK) {
      if (style !== 'normal' || t.team !== carrier.team) continue;
      // Only pass back to the keeper from our own half and with some safety.
      if (carrierGoals > 0.48) continue;
    }
    const rawDist = distance(carrier.x, carrier.y, t.x, t.y);
    if (rawDist < 2.2) continue;
    if (rawDist > 55) continue;
    // Aim at the receiver's predicted position; lead a running receiver, but
    // never aim a pass into the six-yard area (attackers can still dribble in).
    const lead = clamp(rawDist / 19, 0.12, 0.6);
    let tx = t.x + t.vx * lead;
    let ty = t.y + t.vy * lead;
    // If the receiver is running forward, lead them into space slightly.
    if (t.vx * dir > 1.5) tx += dir * 0.5;
    tx = clamp(tx, -FIELD.halfLength + 1.5, FIELD.halfLength - 1.5);
    ty = clamp(ty, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);
    if (FIELD.halfLength - tx * dir < 7.0) tx = dir * (FIELD.halfLength - 7.0);
    const d = Math.hypot(tx - carrier.x, ty - carrier.y);
    if (d < 2.0) continue;

    const lane = laneInfo(state, carrier, tx, ty);
    let openness = 99;
    for (const o of state.onPitch) {
      if (o.team === carrier.team || o.isGK) continue;
      const od = Math.hypot(o.x - tx, o.y - ty);
      if (od < openness) openness = od;
    }
    const offside = isOffsidePosition(state, t, carrier);
    const tProg = progressOf(tx, dir);
    const progressGain = tProg - cProg;

    // Weights from tactics.
    const wProg = 0.85 + eff.tempo * 0.28 + eff.mentality * 0.13 + eff.passing * 0.18 + eff.urgency * 0.35;
    const wSafe = 1.0 - eff.mentality * 0.05 - eff.tempo * 0.05;

    let score = 0;
    score += progressGain * 1.75 * wProg;
    // Distance risk.
    if (d > 22) score -= (d - 22) * 0.07 * (1.4 - eff.passing * 0.35);
    if (eff.passing < 0 && d > 20) score -= (d - 20) * 0.05;
    if (eff.passing < 0.3 && d > 34) score -= 0.6;
    if (eff.passing > 0 && d < 9) score -= 0.1;
    // Lane risk.
    const laneRisk = clamp(1 - lane.laneMin / 3.2, 0, 1);
    score -= laneRisk * 1.15 * wSafe;
    // Openness of the receiver.
    score += clamp(openness / 8, 0, 1) * 0.5 * wSafe;
    if (openness < 2.2) score -= 0.4;
    // Backward passes: allowed but penalised unless under pressure / protecting a lead.
    if (progressGain < -0.015) {
      score += progressGain * 1.5 * wProg;
      if (pressure > 0.52 || eff.mentality < -0.6) score += 0.38;
    }
    // Danger zone bonus (reduced sharply when the receiver is tightly marked).
    const boxPass = tProg > 0.84 && Math.abs(ty) < 12;
    const tight = clamp((3.0 - openness) / 1.8, 0, 1);
    if (tProg > 0.76 && Math.abs(ty) < 14) score += 0.16 - tight * 0.3;
    if (tProg > 0.86 && Math.abs(ty) < 10) score += 0.16 - tight * 0.42;
    if (boxPass && tight > 0.3) score -= 0.35;
    if (boxPass && lane.laneMin < 2.2) score -= 0.3;
    if (t.isGK) score -= 0.75;
    // Do not pass to a player in an offside position... usually.
    if (offside) score -= 0.72 + (carrier.attrs.decisions - 50) * 0.008;
    // A runner in behind with space is valuable even if not yet in the box.
    if (tProg > cProg + 0.12 && openness > 4.5) score += 0.18 * wProg;
    // Random variation keeps attacks varied.
    score += state.rng.range(-0.2, 0.2);
    // Through-ball mode: only runners ahead of the ball.
    if (style === 'through') {
      if (tProg < 0.56 || tProg < cProg + 0.04) continue;
      if (t.role === 'CB' || t.role === 'FB' || t.role === 'DM') continue;
    }
    out.push({ receiver: t, tx, ty, dist: d, score, laneMin: lane.laneMin, openness, offside, progressGain, toBox: tProg > 0.84 && Math.abs(ty) < 12 });
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}

function bestPass(state: MatchState, carrier: PlayerState, ctx: SideCtx, pressure: number): PassOption | null {
  const opts = evalPasses(state, carrier, ctx, pressure);
  return opts.length > 0 ? opts[0] : null;
}

/** Choose a shot placement target (y, z) and return aim + error sigma. */
function chooseShotAim(
  state: MatchState,
  shooter: PlayerState,
  dir: 1 | -1,
  distGoal: number,
  pressure: number,
): { aimY: number; aimZ: number; errY: number; errZ: number; xg: number } {
  const gk = keeperOf(state, otherSide(shooter.team));
  const keeperY = gk ? gk.y : 0;
  // Prefer the far corner from the keeper; sometimes go near or central.
  let side: number;
  if (state.rng.chance(0.58)) side = keeperY >= 0 ? -1 : 1;
  else side = state.rng.chance(0.5) ? 1 : -1;
  let aimY: number;
  if (state.rng.chance(0.2)) aimY = state.rng.range(-0.9, 0.9);
  else aimY = side * state.rng.range(1.95, 2.95);
  const zRoll = state.rng.next();
  let aimZ: number;
  if (zRoll < 0.52) aimZ = state.rng.range(0.28, 0.85);
  else if (zRoll < 0.86) aimZ = state.rng.range(0.85, 1.55);
  else aimZ = state.rng.range(1.55, 2.15);
  const xg = computeXG(shooter.x, shooter.y, dir, false);
  const skill = (shooter.attrs.shooting * 0.6 + shooter.attrs.composure * 0.4) / 100;
  const errScale = clamp(1.62 - skill * 1.02, 0.42, 1.32);
  const fatigue = 1 + (1 - shooter.stamina / 100) * 0.25;
  const errY = (1.78 + distGoal * 0.19 + pressure * 1.15) * errScale * fatigue;
  const errZ = (0.98 + distGoal * 0.1 + pressure * 0.62) * errScale * fatigue;
  return { aimY, aimZ, errY, errZ, xg };
}

function shoot(state: MatchState, shooter: PlayerState, dir: 1 | -1, distGoal: number, pressure: number): void {
  const aim = chooseShotAim(state, shooter, dir, distGoal, pressure);
  state.pendingShot = null;
  executeShot(state, shooter, {
    aimY: aim.aimY,
    aimZ: aim.aimZ,
    xg: aim.xg,
    errorY: aim.errY,
    errorZ: aim.errZ,
    speed: 23 + shooter.attrs.shooting * 0.035 + state.rng.range(0, 2.5),
  });
}

function crossTarget(state: MatchState, crosser: PlayerState, dir: 1 | -1, ballSide: number): { x: number; y: number; receiverId: string | null } {
  const gx = dir * FIELD.halfLength;
  const roll = state.rng.next();
  let tx: number;
  let ty: number;
  if (roll < 0.34) {
    // Near post.
    tx = gx - dir * state.rng.range(8.4, 9.8);
    ty = ballSide * state.rng.range(4.0, 6.6);
  } else if (roll < 0.68) {
    // Far post / back post.
    tx = gx - dir * state.rng.range(9.8, 11.8);
    ty = -ballSide * state.rng.range(4.8, 8.2);
  } else if (roll < 0.88) {
    // Penalty spot area.
    tx = gx - dir * state.rng.range(11.2, 13.2);
    ty = state.rng.range(-3.2, 3.2);
  } else {
    // Cutback to the edge of the box.
    tx = gx - dir * state.rng.range(14.2, 17.0);
    ty = state.rng.range(-5, 5);
  }
  // Find the attacker closest to the target to designate as receiver.
  let best: PlayerState | null = null;
  let bd = 99;
  for (const t of state.onPitch) {
    if (t.team !== crosser.team || t.id === crosser.id || t.isGK) continue;
    const d = Math.hypot(t.x - tx, t.y - ty);
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  return { x: tx, y: ty, receiverId: best ? best.id : null };
}

function doCross(state: MatchState, crosser: PlayerState, ctx: SideCtx, pressure: number): void {
  const dir = ctx.dir;
  const ballSide = state.ball.y >= 0 ? 1 : -1;
  const target = crossTarget(state, crosser, dir, ballSide);
  const d = Math.hypot(target.x - crosser.x, target.y - crosser.y);
  const sigma = passSigma(state, crosser, d, 'cross') * 1.38;
  executePass(state, crosser, {
    kind: 'cross',
    targetX: target.x,
    targetY: target.y,
    targetZ: state.rng.range(1.9, 2.5),
    lofted: true,
    flightTime: clamp(d / 14.5, 0.9, 1.75),
    receiverId: target.receiverId,
    counted: true,
    errorSigma: sigma,
    backspin: 20,
    sideSpin: state.rng.range(-8, 8),
  });
  void pressure;
}

function doThroughBall(state: MatchState, carrier: PlayerState, ctx: SideCtx, option: PassOption, pressure: number): void {
  const dir = ctx.dir;
  const run = option.receiver;
  const gx = dir * FIELD.halfLength;
  const lofted = state.rng.chance(0.24);
  let tx = run.x + dir * state.rng.range(2.2, 4.8);
  let ty = run.y + state.rng.range(-2.0, 2.0) + (run.role === 'W' ? (run.y >= 0 ? -2 : 2) : 0);
  // Aim into the space between the defence and the keeper, not straight at the keeper.
  tx = Math.min(dir === 1 ? tx : -tx, FIELD.halfLength - 4.0) * dir;
  if (dir === 1) tx = Math.min(tx, gx - 4.0);
  else tx = Math.max(tx, gx + 4.0);
  tx = clamp(tx, -FIELD.halfLength + 5, FIELD.halfLength - 5);
  ty = clamp(ty, -20, 20);
  const d = Math.hypot(tx - carrier.x, ty - carrier.y);
  const sigma = passSigma(state, carrier, d, 'through') * (lofted ? 1.05 : 1);
  executePass(state, carrier, {
    kind: 'through',
    targetX: tx,
    targetY: ty,
    receiverId: run.id,
    counted: true,
    lofted,
    targetZ: lofted ? 0.45 : undefined,
    flightTime: lofted ? clamp(d / 15.5, 0.8, 1.7) : undefined,
    errorSigma: sigma,
    backspin: lofted ? 8 : 0,
    sideSpin: state.rng.range(-4, 4),
  });
  void pressure;
}

function doClearance(state: MatchState, carrier: PlayerState, ctx: SideCtx): void {
  const dir = ctx.dir;
  const gx = dir * FIELD.halfLength;
  // Hoof it upfield toward a wide channel / the striker.
  const side = state.rng.chance(0.5) ? 1 : -1;
  const targetX = clamp(gx - dir * state.rng.range(22, 34), -FIELD.halfLength + 8, FIELD.halfLength - 8);
  const targetY = side * state.rng.range(10, 24);
  const d = Math.hypot(targetX - carrier.x, targetY - carrier.y);
  // Pick the nearest forward as nominal receiver so they chase.
  let recv: PlayerState | null = null;
  let bd = 99;
  for (const t of state.onPitch) {
    if (t.team !== carrier.team || t.id === carrier.id || t.isGK) continue;
    if (t.role !== 'ST' && t.role !== 'W' && t.role !== 'AM') continue;
    const dd = Math.hypot(t.x - targetX, t.y - targetY) + Math.abs(t.x - (carrier.x + dir * 25)) * 0.3;
    if (dd < bd) {
      bd = dd;
      recv = t;
    }
  }
  state.debug.clearances++;
  executePass(state, carrier, {
    kind: 'clearance',
    targetX,
    targetY,
    targetZ: state.rng.range(0.5, 1.2),
    lofted: true,
    flightTime: clamp(d / 18, 1.1, 2.3),
    receiverId: recv ? recv.id : null,
    counted: false,
    offsideExempt: true,
    errorSigma: state.rng.range(2.2, 4.0),
    backspin: 8,
    sideSpin: state.rng.range(-10, 10),
  });
}

function keeperDistribute(state: MatchState, gk: PlayerState, ctx: SideCtx): void {
  if (state.time < gk.holdUntil) return;
  const pressure = pressureOn(state, gk);
  // Prefer a short pass to a defender if it is safe and we are not instructed direct.
  const shortOpts = evalPasses(state, gk, ctx, pressure, 'keeper');
  const bestShort = shortOpts.length ? shortOpts[0] : null;
  const goLong =
    pressure > 0.62 ||
    ctx.eff.passing > 0.45 ||
    ctx.eff.urgency > 0.75 ||
    !bestShort ||
    bestShort.laneMin < 1.8 ||
    bestShort.openness < 1.8 ||
    ctx.eff.tempo > 0.85 ||
    state.rng.chance(0.08);
  if (!goLong && bestShort) {
    executePass(state, gk, {
      kind: 'ground',
      targetX: bestShort.tx,
      targetY: bestShort.ty,
      receiverId: bestShort.receiver.id,
      counted: true,
      errorSigma: passSigma(state, gk, bestShort.dist, 'ground') * 0.9,
    });
    return;
  }
  // Long distribution: aim for a striker / midfielder in a useful area.
  const dir = ctx.dir;
  const gx = dir * FIELD.halfLength;
  let targetX = gx - dir * state.rng.range(42, 56);
  let targetY = state.rng.range(-17, 17);
  let recv: PlayerState | null = null;
  let bd = 99;
  for (const t of state.onPitch) {
    if (t.team !== gk.team || t.id === gk.id || t.isGK) continue;
    if (t.role !== 'ST' && t.role !== 'CM' && t.role !== 'AM' && t.role !== 'W') continue;
    const dd = Math.hypot(t.x - targetX, t.y - targetY);
    if (dd < bd) {
      bd = dd;
      recv = t;
    }
  }
  if (recv) {
    targetX = clamp(recv.x + dir * state.rng.range(2, 7), -FIELD.halfLength + 12, FIELD.halfLength - 9);
    targetY = clamp(recv.y + state.rng.range(-4, 4), -22, 22);
  }
  const d = Math.hypot(targetX - gk.x, targetY - gk.y);
  executePass(state, gk, {
    kind: 'lofted',
    targetX,
    targetY,
    targetZ: state.rng.range(0.4, 0.9),
    lofted: true,
    flightTime: clamp(d / 17, 1.2, 2.4),
    receiverId: recv ? recv.id : null,
    counted: true,
    backspin: 11,
    errorSigma: passSigma(state, gk, d, 'lofted') * 0.85,
  });
}

/** Carrier movement: drive toward goal while avoiding the nearest opponent. */
function carrierMovement(state: MatchState, p: PlayerState, ctx: SideCtx, pressure: number): { x: number; y: number; intent: number } {
  const { dir, eff } = ctx;
  const gx = dir * FIELD.halfLength;
  const ownX = -dir * FIELD.halfLength;
  const bp = clamp(progressOf(p.x, dir), 0, 1);
  // Find nearest opponent.
  let near: PlayerState | null = null;
  let nd = 99;
  for (const o of state.onPitch) {
    if (o.team === p.team) continue;
    const d = Math.hypot(o.x - p.x, o.y - p.y);
    if (d < nd) {
      nd = d;
      near = o;
    }
  }
  // Base drive direction: toward goal, slightly toward the centre.
  let dx = gx - p.x;
  let dy = (0 - p.y) * 0.55;
  let l = Math.hypot(dx, dy) || 1;
  dx /= l;
  dy /= l;
  // Avoid the nearest opponent by curving around them, keeping forward drive
  // (do not turn back / stall in front of the presser).
  if (near && nd < 5.0) {
    const w = (5.0 - nd) / 5.0;
    let ax = p.x - near.x;
    let ay = p.y - near.y;
    const al = Math.hypot(ax, ay) || 1;
    ax /= al;
    ay /= al;
    // Perpendicular component relative to the drive direction, picking the
    // side away from the defender.
    const along = ax * dx + ay * dy;
    let px = ax - along * dx;
    let py = ay - along * dy;
    let pl = Math.hypot(px, py);
    if (pl < 0.25) {
      px = -dy;
      py = dx;
      if (ax * px + ay * py < 0) {
        px = -px;
        py = -py;
      }
      pl = 1;
    } else {
      px /= pl;
      py /= pl;
    }
    dx += px * 1.45 * w;
    dy += py * 1.45 * w;
    if (nd < 1.6) {
      dx += ax * 0.8;
      dy += ay * 0.8;
    }
    l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
  }
  // Wide in the final third: head for the byline for a cross, not behind the goal.
  if (bp > 0.7 && Math.abs(p.y) > 17) {
    const side = Math.sign(p.y) || 1;
    dx = dir * 0.55;
    dy = side * 0.55 + (near && nd < 4 ? -Math.sign(near.y - p.y) * 0.25 : 0);
    l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
  }
  // In the final third centrally: drive at the box.
  let step = 7.5;
  let tx = p.x + dx * step;
  let ty = p.y + dy * step;
  // Do not run out of the pitch or into the goal.
  tx = clamp(tx, -FIELD.halfLength + 3, FIELD.halfLength - 2.5);
  ty = clamp(ty, -FIELD.halfWidth + 1.8, FIELD.halfWidth - 1.8);
  // Near the byline: stop and cross.
  if (bp > 0.86 && Math.abs(p.y) > 20) {
    tx = clamp(p.x + dir * 1.2, -FIELD.halfLength + 3, FIELD.halfLength - 2.0);
    ty = p.y;
  }
  const d = Math.hypot(tx - p.x, ty - p.y);
  // Sprint into space, jog when tightly marked.
  let intent = 3;
  if (pressure > 0.65 || d < 1.5) intent = 2;
  if (eff.tempo < -0.5 && pressure < 0.3) intent = 2;
  return { x: tx, y: ty, intent };
}

function carrierDecision(state: MatchState, p: PlayerState, ctx: SideCtx): void {
  const { dir, eff, team } = ctx;
  const gx = dir * FIELD.halfLength;
  const ownX = -dir * FIELD.halfLength;
  const distGoal = Math.hypot(gx - p.x, p.y);
  const bp = clamp(progressOf(p.x, dir), 0, 1);
  const pressure = pressureOn(state, p);
  const nearestOpp = (() => {
    let d = 99;
    for (const o of state.onPitch) {
      if (o.team === p.team) continue;
      const dd = Math.hypot(o.x - p.x, o.y - p.y);
      if (dd < d) d = dd;
    }
    return d;
  })();

  // Keeper with ball in hands / at feet.
  if (p.isGK) {
    keeperDistribute(state, p, ctx);
    return;
  }

  // Best pass option (also used to compare with shooting / crossing).
  const passes = evalPasses(state, p, ctx, pressure);
  const bestP = passes.length ? passes[0] : null;

  // ── 1. Shot ───────────────────────────────────────────────────────────────
  // Settling-in period after a kickoff: teams feel their way into the match
  // instead of launching a shot / through ball straight from the restart.
  const settleIn = clamp(1 - (state.time - state.lastKickoffAt) / 18, 0, 1);
  const wideAngle = Math.abs(p.y) > 9 || (Math.abs(p.y) > 7 && distGoal < 12);
  const maxRange = wideAngle ? 18 : 25;
  // No shots from impossible angles (near the byline / tight against the post).
  const tooTight = Math.abs(p.y) > 5.2 + Math.max(0, distGoal - 6) * 0.55;
  const inRange = distGoal < maxRange && distGoal > 2.5 && !tooTight;
  if (inRange) {
    let desire: number;
    const d = distGoal;
    if (d < 8) desire = 0.36;
    else if (d < 11) desire = 0.27;
    else if (d < 14) desire = 0.19;
    else if (d < 17) desire = 0.13;
    else if (d < 20) desire = 0.08;
    else if (d < 23) desire = 0.045;
    else if (d < 26) desire = 0.025;
    else desire = 0.012;
    desire *= 0.72 + (p.attrs.shooting / 100) * 0.68;
    desire *= 0.78 + (p.attrs.composure / 100) * 0.42;
    desire *= 1 - pressure * 0.62;
    // Do not shoot into a crowd: a defender right in front of the shooter
    // blocks the angle / puts the shot under pressure.
    if (nearestOpp < 1.4) desire *= 0.12;
    else if (nearestOpp < 2.3) desire *= 0.28;
    else if (nearestOpp < 3.2) desire *= 0.55;
    if (wideAngle) desire *= Math.abs(p.y) > 22 ? 0.22 : 0.42;
    if (nearestOpp > 4.0 && p.attrs.shooting > 70 && d > 21) desire += 0.035;
    desire *= 1 - 0.7 * settleIn;
    if (eff.mentality > 1) desire *= 1.22;
    else if (eff.mentality < -1) desire *= 0.72;
    else if (eff.mentality > 0.5) desire *= 1.1;
    if (eff.tempo > 0.5) desire *= 1.08;
    if (eff.tempo < -0.5) desire *= 0.92;
    // Compare with the best pass: if a teammate is clearly better placed, pass.
    const xgNow = computeXG(p.x, p.y, dir, false);
    let passValue = 0;
    if (bestP) {
      if (bestP.toBox) passValue = 0.42;
      else if (bestP.progressGain > 0.08 && bestP.openness > 4) passValue = 0.18;
      else passValue = 0.07 + Math.max(0, bestP.score) * 0.05;
    }
    if (passValue > xgNow * 1.4 + 0.04) desire *= 0.36;
    // Slight persistence so attacks do not stall in the box.
    desire = clamp(desire + Math.max(0, d < 10 ? 0.05 : 0), 0, 0.92);
    if (state.rng.chance(desire)) {
      shoot(state, p, dir, distGoal, pressure);
      return;
    }
  }

  // ── 2. Cross ──────────────────────────────────────────────────────────────
  const wideZone = Math.abs(p.y) > 21 && bp > 0.74 && distGoal < 29;
  if (wideZone) {
    let crossChance = 0.028 + (bp > 0.9 ? 0.045 : 0) + pressure * 0.035 + (p.attrs.passing - 60) * 0.002;
    if (eff.passing > 0.4) crossChance += 0.06;
    if (eff.mentality < -0.5) crossChance -= 0.08;
    // Don't cross from a terrible angle if a pass is clearly better.
    if (bestP && bestP.toBox === false && bestP.progressGain > 0.08 && bp < 0.78) crossChance -= 0.12;
    crossChance *= 1 - 0.7 * settleIn;
    if (state.rng.chance(clamp(crossChance, 0.05, 0.6))) {
      doCross(state, p, ctx, pressure);
      return;
    }
  }

  // ── 3. Through ball ───────────────────────────────────────────────────────
  if (bp > 0.3 && distGoal > 9) {
    let throughChance =
      0.028 + (p.attrs.passing - 55) * 0.0012 + (p.attrs.vision - 55) * 0.0012 + eff.tempo * 0.035 + eff.passing * 0.05 + eff.urgency * 0.06;
    if (state.time - team.wonBallAt < 4.5) throughChance += 0.12;
    if (pressure > 0.5) throughChance += 0.04;
    if (bp > 0.74) throughChance *= 0.4;
    throughChance *= 1 - 0.85 * settleIn;
    const runners = evalPasses(state, p, ctx, pressure, 'through').filter((o) => !o.offside && o.openness > 3.0 && o.laneMin > 1.7 && o.progressGain > 0.08);
    if (runners.length > 0) {
      const run = runners[0];
      // Offside-ish passes are handled by regular pass evaluation (penalised);
      // through balls only go to onside runners unless the carrier misreads it.
      if (state.rng.chance(clamp(throughChance, 0.02, 0.42))) {
        doThroughBall(state, p, ctx, run, pressure);
        return;
      }
    }
  }

  // ── 4. Normal pass ────────────────────────────────────────────────────────
  let passWanted = false;
  if (bestP) {
    const scoreOK = bestP.score > 0.04;
    const underPressure = pressure > 0.55;
    const stale = eff.urgency > 0.6 && bp < 0.55;
    if (scoreOK || underPressure || stale) {
      // Carry the ball when there is space and the pass is not clearly on;
      // release it quickly when pressed or when a team-mate is in the box.
      const dribbleBias = 0.26 + (p.attrs.dribbling - 60) * 0.005 - pressure * 0.35 + (bestP.score < 0.3 ? 0.1 : 0);
      let pPass = 0.15 + bestP.score * 0.32 + pressure * 0.72 + (bestP.toBox ? 0.22 : 0) - dribbleBias * 0.46 + (bp > 0.72 ? 0.06 : 0);
      if (eff.tempo > 0.4) pPass += 0.08;
      if (eff.tempo < -0.4) pPass -= 0.07;
      if (bestP.openness < 2.4) pPass -= 0.12;
      pPass = clamp(pPass, 0.05, 0.93);
      passWanted =
        state.rng.chance(pPass) ||
        pressure > 0.72 ||
        (bestP.toBox && bestP.openness > 3.0 && state.rng.chance(0.55)) ||
        (stale && state.rng.chance(0.5));
    }
  }
  if (bestP && passWanted) {
    const d = bestP.dist;
    const laneBlocked = bestP.laneMin < 1.4 && bestP.openness > 5.0;
    let lofted = false;
    if (d > 36 && (eff.passing > 0.35 || laneBlocked || state.rng.chance(0.12))) lofted = true;
    else if (laneBlocked && d > 18 && state.rng.chance(0.25)) lofted = true;
    else if (bestP.receiver.isGK) lofted = false;
    if (lofted) {
      executePass(state, p, {
        kind: d > 32 ? 'lofted' : 'lofted',
        targetX: bestP.tx,
        targetY: bestP.ty,
        targetZ: bestP.toBox ? 1.6 : 0.55,
        lofted: true,
        flightTime: clamp(d / 16, 0.9, 2.3),
        receiverId: bestP.receiver.id,
        counted: true,
        errorSigma: passSigma(state, p, d, 'lofted') * 0.95,
        backspin: bestP.toBox ? 14 : 10,
        sideSpin: state.rng.range(-5, 5),
      });
    } else {
      executePass(state, p, {
        kind: 'ground',
        targetX: bestP.tx,
        targetY: bestP.ty,
        receiverId: bestP.receiver.id,
        counted: true,
        errorSigma: passSigma(state, p, d, 'ground'),
      });
    }
    return;
  }

  // ── 5. Clearance when trapped in our own third ────────────────────────────
  if (bp < 0.24 && pressure > 0.6 && (!bestP || bestP.score < 0.08 || nearestOpp < 1.9)) {
    if (state.rng.chance(0.4) || bp < 0.14) {
      doClearance(state, p, ctx);
      return;
    }
  }

  // Otherwise keep dribbling; carrier movement target set by caller. Wait a
  // little before re-evaluating so attacks can build and dribbles happen.
  p.actionCooldown = Math.max(p.actionCooldown, state.time + state.rng.range(0.85, 1.6));
  void ownX;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main AI update — called at ~10 Hz while the ball is in play
// ─────────────────────────────────────────────────────────────────────────────

export function updateAIDecisions(state: MatchState): void {
  if (state.mode !== 'play') return;
  const b = state.ball;
  const owner = b.ownerId ? state.byId.get(b.ownerId) : null;

  // 1. On-ball decision first (may release the ball and change possession flow).
  if (owner && owner.onPitch) {
    const side = owner.team;
    const eff = effectiveTactics(state, side);
    const emptyPlan: TeamPlan = { presserIds: [], chaserIds: [], marks: new Map(), chaseX: b.x, chaseY: b.y, targetIsCarrier: true };
    const ctxO = makeCtx(state, side, eff, emptyPlan);
    const move = checkCarrierMovement(state, owner, ctxO);
    owner.targetX = move.x;
    owner.targetY = move.y;
    owner.intent = move.intent;
    if (state.time >= owner.actionCooldown) {
      carrierDecision(state, owner, ctxO);
    }
    // If the carrier released the ball, fall through to compute targets.
  }

  // 2. Possession & plans for both sides (after any on-ball action).
  const effHome = effectiveTactics(state, 'home');
  const effAway = effectiveTactics(state, 'away');
  const possHome = sideHasPossession(state, 'home');
  const possAway = sideHasPossession(state, 'away');
  const planHome = buildPlan(state, 'home', effHome, possHome);
  const planAway = buildPlan(state, 'away', effAway, possAway);
  const ctxHome = makeCtx(state, 'home', effHome, planHome);
  const ctxAway = makeCtx(state, 'away', effAway, planAway);

  // 3. Per-player targets.
  const currentOwner = state.ball.ownerId ? state.byId.get(state.ball.ownerId) : null;
  // Attackers periodically refresh their run timing: mostly staying onside, but
  // sometimes drifting beyond the last defender (which can produce an offside).
  for (const p of state.onPitch) {
    if (p.isGK) continue;
    if (state.time < p.runTimer) continue;
    if (p.role === 'ST' || p.role === 'W' || p.role === 'AM' || p.role === 'CM') {
      p.runTimer = state.time + state.rng.range(0.9, 2.5);
      const r = state.rng.next();
      if (r < 0.34) {
        p.runSlack = state.rng.range(0.5, 1.8);
      } else {
        p.runSlack = state.rng.range(-1.9, 0.12);
      }
      const sr = state.rng.next();
      p.runSide = sr < 0.36 ? -1 : sr < 0.72 ? 1 : 0;
    }
  }
  for (const p of state.onPitch) {
    if (state.time < p.overrideUntil) continue; // keeper diving / scripted movement
    if (currentOwner && currentOwner.id === p.id) {
      // Carrier target: set below (it may be a new carrier after a pass).
      const ctx = p.team === 'home' ? ctxHome : ctxAway;
      const move = checkCarrierMovement(state, p, ctx);
      p.targetX = move.x;
      p.targetY = move.y;
      p.intent = move.intent;
      continue;
    }
    const ctx = p.team === 'home' ? ctxHome : ctxAway;
    const t = computeTarget(state, p, ctx);
    p.targetX = t.x;
    p.targetY = t.y;
    p.intent = t.intent;
  }
  state.aiDirty = false;
}

/** Carrier movement wrapper kept separate so the first pass can use it too. */
function checkCarrierMovement(state: MatchState, p: PlayerState, ctx: SideCtx): { x: number; y: number; intent: number } {
  if (p.isGK) {
    const gk = gkTarget(state, p, ctx);
    return { x: gk.x, y: gk.y, intent: gk.intent };
  }
  return carrierMovement(state, p, ctx, pressureOn(state, p));
}

// ─────────────────────────────────────────────────────────────────────────────
// AI substitutions
// ─────────────────────────────────────────────────────────────────────────────

const ROLE_GROUP_OF: Record<Role, 'GK' | 'DEF' | 'MID' | 'FWD'> = {
  GK: 'GK',
  CB: 'DEF',
  FB: 'DEF',
  DM: 'MID',
  CM: 'MID',
  AM: 'MID',
  W: 'FWD',
  ST: 'FWD',
};

export function maybeAISubstitutions(state: MatchState): void {
  if (state.phase !== 'first_half' && state.phase !== 'second_half') return;
  for (const side of ['home', 'away'] as const) {
    if (side === state.userSide) continue;
    const team = teamOf(state, side);
    if (!team.subPlan.length) continue;
    for (const win of team.subPlan) {
      if (win.done || state.time < win.at) continue;
      win.done = true;
      if (team.subsUsed >= MAX_SUBS || team.bench.length === 0) continue;
      // Pick the most tired / underperforming outfield player who came on as a starter or is not a recent sub.
      let outP: PlayerState | null = null;
      let outScore = -1e9;
      for (const p of state.onPitch) {
        if (p.team !== side || p.isGK || p.subbedIn || p.sentOff) continue;
        const need = (100 - p.stamina) * 1.0 + Math.max(0, 6.6 - p.rating) * 9 + (p.role === 'ST' || p.role === 'W' ? 2 : 0);
        if (need > outScore) {
          outScore = need;
          outP = p;
        }
      }
      if (!outP) continue;
      if (outScore < 18 && state.time < 70 * 60) continue;
      // Pick a replacement: same role group preferred, then highest ovr fresh legs.
      const outGroup = ROLE_GROUP_OF[outP.role];
      let bestIn: PlayerState | null = null;
      let bestScore = -1e9;
      for (const id of team.bench) {
        const cand = state.byId.get(id);
        if (!cand || cand.onPitch || cand.isGK) continue;
        const g = ROLE_GROUP_OF[cand.role];
        let s = cand.attrs ? (cand.attrs.pace + cand.attrs.passing + cand.attrs.defending + cand.attrs.shooting) * 0.01 : 0;
        s += 2.2 - Math.abs((cand.position === 'ST' ? 3 : cand.position === 'LW' || cand.position === 'RW' ? 2 : cand.position === 'AM' ? 2 : cand.position === 'CM' ? 1 : cand.position === 'DM' ? 1 : 0) - (outP.role === 'ST' ? 3 : outP.role === 'W' ? 2 : outP.role === 'AM' ? 2 : outP.role === 'CM' ? 1 : outP.role === 'DM' ? 1 : 0)) * 0.4;
        if (g === outGroup) s += 2.4;
        // Prefer players with fresh stamina.
        s += (cand.stamina / 100) * 0.8;
        if (s > bestScore) {
          bestScore = s;
          bestIn = cand;
        }
      }
      if (!bestIn) continue;
      performSubstitution(state, side, outP.id, bestIn.id);
    }
  }
}

/** AI tactical reaction at half-time (non-user side). */
export function aiHalftimeAdjust(state: MatchState): void {
  const side = otherSide(state.userSide);
  const team = teamOf(state, side);
  const opp = teamOf(state, state.userSide);
  const diff = team.score - opp.score;
  const order = ['defensive', 'cautious', 'balanced', 'positive', 'attacking'] as const;
  let idx = order.indexOf(team.tactics.mentality);
  if (diff < 0) idx = Math.min(order.length - 1, idx + 1);
  else if (diff > 0) idx = Math.max(0, idx - 1);
  if (idx !== order.indexOf(team.tactics.mentality)) {
    team.tactics = { ...team.tactics, mentality: order[idx] };
  }
  state.aiDirty = true;
}

export { CADENCE };
