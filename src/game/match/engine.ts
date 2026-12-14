/**
 * TOUCHLINE match engine — public entry point.
 *
 * Pure TypeScript, deterministic (seeded RNG only), DOM-free. Implements the
 * `MatchEngine` contract from `src/game/types.ts` and the realism targets in
 * `docs/ARCHITECTURE.md` §4.
 *
 *   const engine = createMatchEngine(config);
 *   engine.step();               // one fixed tick (1/90 s)
 *   engine.step(0.5);            // arbitrary dt, sub-stepped at 90 Hz
 *   const snap = engine.getSnapshot();
 *
 * See docs/MATCH_ENGINE.md for the design overview and measured metrics.
 */
import type {
  MatchConfig,
  MatchEngine,
  MatchResult,
  MatchSnapshot,
  Tactics,
  TeamSide,
} from '../types';
import { MATCH_TICK, MAX_SUBS, LINE_VALUE, MENTALITY_VALUE, PASSING_VALUE, PRESSING_VALUE, TEMPO_VALUE, WIDTH_VALUE } from './constants';
import {
  buildResult,
  buildSnapshot,
  createState,
  currentPossession,
  finishHalf,
  goalX,
  otherSide,
  progressOf,
  teamOf,
} from './state';
import { performSubstitution } from './actions';
import { maybeAISubstitutions, updateAIDecisions } from './ai';
import { resolveBallContacts } from './control';
import { integrateBall } from './physics';
import {
  attemptTackles,
  giveBallTo,
  updateOwnedBall,
} from './actions';
import {
  handleFoulRestart,
  handleGoal,
  handleOut,
  setupKickoff,
  startKickoffAfterGoal,
  updateRestart,
} from './restarts';
import { clamp } from './math';
import { BALL, FIELD, LOCO, STAMINA } from './constants';
import type { MatchState, PlayerState } from './types';

const R = BALL.radius;
const SECOND_HALF_START = 45 * 60;
const GRACE_SECONDS = 5.5;

/** Volatile phase check (prevents TS control-flow narrowing across stepOnce). */
function matchEnded(state: MatchState): boolean {
  return state.phase === 'halftime' || state.phase === 'fulltime';
}

/** Volatile mode read (mutated by updateRestart inside the tick). */
function modeOf(state: MatchState): MatchState['mode'] {
  return state.mode;
}

// ─────────────────────────────────────────────────────────────────────────────
// Movement & stamina
// ─────────────────────────────────────────────────────────────────────────────

function staminaSpeedFactor(p: PlayerState): number {
  return LOCO.minStaminaFactor + (1 - LOCO.minStaminaFactor) * (clamp(p.stamina, 0, 100) / 100);
}

function updateMovement(state: MatchState, dt: number): void {
  const mode = state.mode;
  const restart = state.restart;
  const ballOwner = state.ball.ownerId;
  for (const p of state.onPitch) {
    let tx = p.targetX;
    let ty = p.targetY;
    let intent = p.intent;
    if (mode === 'restart' && restart) {
      tx = p.restartX;
      ty = p.restartY;
      intent = p.restartIntent;
    } else if (mode === 'goal') {
      // Targets were set by handleGoal: non-scorers jog to kickoff spots, the
      // scorer stays put (intent 0).
      tx = p.targetX;
      ty = p.targetY;
      intent = p.intent;
    } else if (state.time < p.overrideUntil) {
      tx = p.overrideX;
      ty = p.overrideY;
      intent = 3;
    }
    const isCarrier = ballOwner === p.id;
    const stF = staminaSpeedFactor(p);
    const sprintBase = p.isGK ? LOCO.keeperSprintBase + p.attrs.pace * LOCO.keeperPace : LOCO.sprintBase + p.attrs.pace * LOCO.sprintPace;
    let maxSpeed = sprintBase * stF;
    // Goalkeeper dives: explosive lateral movement for a short window.
    const diving = mode === 'play' && state.time < p.overrideUntil && p.isGK;
    if (diving) maxSpeed = 9.4 + p.attrs.pace * 0.006;
    if (isCarrier) {
      const dribble = LOCO.dribbleBase + p.attrs.dribbling * LOCO.dribbleDribbling + p.attrs.pace * LOCO.dribblePace;
      maxSpeed = Math.min(maxSpeed, dribble * stF);
      if (p.isGK) maxSpeed = Math.min(maxSpeed, 3.4);
    }
    let cap: number;
    if (intent >= 3) cap = maxSpeed;
    else if (intent === 2) cap = Math.min(maxSpeed, (LOCO.jogBase + p.attrs.pace * LOCO.jogPace) * (0.82 + 0.18 * stF));
    else if (intent === 1) cap = LOCO.walkSpeed * (0.86 + 0.14 * stF);
    else cap = 0;
    if (p.stamina < LOCO.sprintFloor && cap > 4.2) cap = 4.2;

    let desVx = 0;
    let desVy = 0;
    const dx = tx - p.x;
    const dy = ty - p.y;
    const d = Math.hypot(dx, dy);
    if (d > 0.04 && cap > 0.01) {
      // Arrive behaviour: slow down near the target so shape players settle.
      const arrive = d < 1.4 ? d / 1.4 : 1;
      const speed = Math.min(cap, Math.max(cap * arrive, d * 1.9));
      desVx = (dx / d) * speed;
      desVy = (dy / d) * speed;
    }

    // Goalkeeper dives are explosive: high acceleration/deceleration so the
    // keeper can actually cover the goal mouth in the reaction window.
    const accel = diving
      ? 60
      : (LOCO.accelBase + p.attrs.pace * LOCO.accelPace) * (LOCO.minAccelFactor + (1 - LOCO.minAccelFactor) * (clamp(p.stamina, 0, 100) / 100));
    const decelRate = diving ? 60 : LOCO.decel;
    let dvx = desVx - p.vx;
    let dvy = desVy - p.vy;
    const dvMag = Math.hypot(dvx, dvy);
    if (dvMag > 1e-7) {
      const dot = dvx * p.vx + dvy * p.vy;
      const rate = (dot < 0 ? decelRate : accel) * dt;
      if (dvMag > rate) {
        const k = rate / dvMag;
        dvx *= k;
        dvy *= k;
      }
      p.vx += dvx;
      p.vy += dvy;
    }
    // Hard cap speed (handles override / sprint cap after collisions).
    const sp = Math.hypot(p.vx, p.vy);
    if (sp > maxSpeed && sp > 1e-5) {
      const k = maxSpeed / sp;
      p.vx *= k;
      p.vy *= k;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    // Keep players just inside the field of play (takers may hug the line).
    if (p.x < -FIELD.halfLength - 0.8) {
      p.x = -FIELD.halfLength - 0.8;
      if (p.vx < 0) p.vx = 0;
    } else if (p.x > FIELD.halfLength + 0.8) {
      p.x = FIELD.halfLength + 0.8;
      if (p.vx > 0) p.vx = 0;
    }
    if (p.y < -FIELD.halfWidth - 0.9) {
      p.y = -FIELD.halfWidth - 0.9;
      if (p.vy < 0) p.vy = 0;
    } else if (p.y > FIELD.halfWidth + 0.9) {
      p.y = FIELD.halfWidth + 0.9;
      if (p.vy > 0) p.vy = 0;
    }
    p.speed = Math.hypot(p.vx, p.vy);
    // Facing: follow movement; when still, keeper watches the ball.
    if (p.speed > 0.35) {
      const targetFacing = Math.atan2(p.vy, p.vx);
      let diff = targetFacing - p.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const maxTurn = LOCO.turnRate * dt;
      p.facing += clamp(diff, -maxTurn, maxTurn);
    } else if (p.isGK && mode === 'play') {
      const targetFacing = Math.atan2(state.ball.y - p.y, state.ball.x - p.x);
      let diff = targetFacing - p.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.facing += clamp(diff, -LOCO.turnRate * dt * 0.5, LOCO.turnRate * dt * 0.5);
    }
  }
}

function updateStamina(state: MatchState, dt: number): void {
  for (const p of state.onPitch) {
    const team = teamOf(state, p.team);
    const pressF = STAMINA.pressFactor[PRESSING_VALUE[team.tactics.pressing] ?? 1] ?? 1;
    const attrFactor = clamp(STAMINA.attrBase - p.attrs.stamina / STAMINA.attrDiv, 0.55, 1.15);
    const sp = p.speed;
    let delta: number;
    if (sp > 6.0) delta = -STAMINA.drainSprint * attrFactor * pressF;
    else if (sp > 3.5) delta = -STAMINA.drainRun * attrFactor * (0.7 + 0.3 * pressF);
    else if (sp > 1.1) delta = -STAMINA.drainJog * attrFactor;
    else delta = STAMINA.recoverIdle;
    p.stamina = clamp(p.stamina + delta * dt, 0, 100);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tick
// ─────────────────────────────────────────────────────────────────────────────

function stepOnce(state: MatchState, dt: number): void {
  if (matchEnded(state)) return;
  state.tick++;
  state.time += dt;

  for (const p of state.onPitch) {
    p.secondsPlayed += dt;
    if (p.tackleCooldown > 0) p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);
    if (p.slideCooldown > 0) p.slideCooldown = Math.max(0, p.slideCooldown - dt);
    if (p.controlCooldown > 0) p.controlCooldown = Math.max(0, p.controlCooldown - dt);
  }

  const endTime = state.half === 1 ? state.halfEnd : state.matchEnd;
  if (state.time >= endTime) state.endPending = true;

  // Possession accounting + stale-possession timer.
  if (state.mode === 'play' && state.ball.ownerId) {
    state.debug.ownerTicks++;
    const own = state.byId.get(state.ball.ownerId);
    if (own && own.speed < 3.6) state.debug.carrierSlowTicks++;
  }
  const poss = currentPossession(state);
  state.possessionTeam = poss;
  if (poss === 'home') state.home.possessionSeconds += dt;
  else if (poss === 'away') state.away.possessionSeconds += dt;
  for (const side of ['home', 'away'] as const) {
    const t = side === 'home' ? state.home : state.away;
    if (poss === side) {
      const bp = progressOf(state.ball.x, t.attackDir);
      if (bp < 0.5) {
        if (t.ownHalfSince <= 0) t.ownHalfSince = state.time;
      } else {
        t.ownHalfSince = 0;
      }
    } else {
      t.ownHalfSince = 0;
    }
  }

  if (state.mode === 'goal') {
    state.goalTimer -= dt;
    updateMovement(state, dt);
    updateStamina(state, dt);
    if (state.goalTimer <= 0) {
      if (state.endPending) {
        finishHalf(state);
        return;
      }
      startKickoffAfterGoal(state);
    }
    return;
  }

  if (state.mode === 'restart') {
    updateMovement(state, dt);
    updateRestart(state, dt);
    if (matchEnded(state)) return;
    if (modeOf(state) === 'play') state.aiDirty = true;
    updateStamina(state, dt);
    if (modeOf(state) === 'play' && state.endPending && state.time >= endTime + GRACE_SECONDS) finishHalf(state);
    return;
  }

  // ── Open play ──────────────────────────────────────────────────────────────
  if (state.aiDirty || state.tick % 9 === 0) {
    updateAIDecisions(state);
    state.aiDirty = false;
  }

  updateMovement(state, dt);

  if (state.ball.ownerId) {
    updateOwnedBall(state, dt);
  } else {
    const outcome = integrateBall(state, dt);
    if (outcome.goalAt !== null) {
      handleGoal(state, outcome.goalAt);
      updateStamina(state, dt);
      return;
    }
    if (outcome.out) {
      handleOut(state, outcome.out);
      updateStamina(state, dt);
      return;
    }
    if (outcome.frameHit) {
      if (state.pendingShot && !state.pendingShot.resolved) {
        // Shot off the post / bar: the rebound is live. Credit the shooter if
        // it goes in; otherwise emit shot_missed(woodwork) once it is resolved.
        const s = state.pendingShot;
        state.woodworkShot = {
          shooterId: s.shooterId,
          team: s.team,
          fromX: s.fromX,
          fromY: s.fromY,
          header: s.header,
          freeKick: s.freeKick,
          time: state.time,
        };
        state.deflectedShot = { shooterId: s.shooterId, team: s.team, time: state.time, kind: 'woodwork' };
        state.pendingShot = null;
        state.pendingPass = null;
        const keeperId = s.keeperId;
        if (keeperId) {
          const k = state.byId.get(keeperId);
          if (k) {
            k.overrideUntil = 0;
            k.vx = 0;
            k.vy = 0;
          }
        }
      } else if (state.pendingPass) {
        // A pass / cross came back off the frame: it is a live rebound now.
        state.pendingPass = null;
      }
    }
    resolveBallContacts(state);
  }

  if (state.mode === 'play' && state.ball.ownerId) {
    const foul = attemptTackles(state);
    if (foul) {
      handleFoulRestart(state, foul);
      updateStamina(state, dt);
      return;
    }
    if (state.mode !== 'play') return;
  }

  updateStamina(state, dt);

  if (state.time >= state.nextSubCheckAt) {
    state.nextSubCheckAt = state.time + 1.0;
    maybeAISubstitutions(state);
  }

  if (state.endPending && state.time >= endTime + GRACE_SECONDS) {
    finishHalf(state);
    return;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Public factory
// ─────────────────────────────────────────────────────────────────────────────

export function createMatchEngine(config: MatchConfig): MatchEngine {
  const state = createState(config);
  // First-half kickoff: home kick off. setupKickoff emits the `kickoff` event.
  setupKickoff(state, state.kickoffTeamFirstHalf, true);
  state.possessionTeam = state.kickoffTeamFirstHalf;

  const engine: MatchEngine = {
    config,

    step(dt?: number): void {
      if (matchEnded(state)) return;
      let remaining: number;
      if (dt === undefined) remaining = MATCH_TICK;
      else if (!Number.isFinite(dt) || dt <= 0) return;
      else remaining = dt;
      // Guard against pathological caller dt while still honouring arbitrary
      // chunks in normal use (e.g. step(1) or step(5)).
      if (remaining > 120) remaining = 120;
      while (remaining > 1e-9 && !matchEnded(state)) {
        const d = remaining > MATCH_TICK ? MATCH_TICK : remaining;
        stepOnce(state, d);
        remaining -= d;
      }
    },

    getSnapshot(): MatchSnapshot {
      return buildSnapshot(state);
    },

    getResult(): MatchResult {
      return buildResult(state);
    },

    makeSubstitution(team: TeamSide, playerOutId: string, playerInId: string): boolean {
      if (state.phase === 'fulltime') return false;
      if (state.phase === 'halftime') {
        // Allowed during the half-time break: the incoming player inherits the
        // outgoing player's slot for the second half.
      }
      const ok = performSubstitution(state, team, playerOutId, playerInId);
      if (ok) state.aiDirty = true;
      return ok;
    },

    updateTactics(team: TeamSide, partial: Partial<Tactics>): void {
      if (team !== 'home' && team !== 'away') return;
      if (!partial || typeof partial !== 'object') return;
      const t = teamOf(state, team);
      const next: Tactics = { ...t.tactics };
      if (partial.mentality !== undefined && partial.mentality in MENTALITY_VALUE) next.mentality = partial.mentality;
      if (partial.pressing !== undefined && partial.pressing in PRESSING_VALUE) next.pressing = partial.pressing;
      if (partial.tempo !== undefined && partial.tempo in TEMPO_VALUE) next.tempo = partial.tempo;
      if (partial.width !== undefined && partial.width in WIDTH_VALUE) next.width = partial.width;
      if (partial.line !== undefined && partial.line in LINE_VALUE) next.line = partial.line;
      if (partial.passing !== undefined && partial.passing in PASSING_VALUE) next.passing = partial.passing;
      t.tactics = next;
      state.aiDirty = true;
    },

    startSecondHalf(): void {
      if (state.phase !== 'halftime') return;
      state.phase = 'second_half';
      state.half = 2;
      state.time = SECOND_HALF_START;
      state.endedAt = 0;
      state.endPending = false;
      state.endAfterPenalty = false;
      // Directions: home attacks -x, away attacks +x in the second half.
      state.home.attackDir = -1;
      state.away.attackDir = 1;
      state.pendingPass = null;
      state.pendingShot = null;
      state.deflectedShot = null;
      state.lastPass = null;
      state.restart = null;
      state.mode = 'play';
      state.ball.ownerId = null;
      state.ball.x = 0;
      state.ball.y = 0;
      state.ball.z = R;
      state.ball.vx = 0;
      state.ball.vy = 0;
      state.ball.vz = 0;
      for (const p of state.onPitch) {
        p.vx = 0;
        p.vy = 0;
        p.speed = 0;
        p.overrideUntil = 0;
        p.tackleCooldown = 0.25;
        p.slideCooldown = 0;
        p.controlCooldown = 0;
        p.actionCooldown = 0.2;
        p.holdUntil = 0;
        p.anim = null;
        p.animUntil = 0;
        p.runTimer = 0;
        p.runSide = 0;
        p.runSlack = 0;
        p.restartX = p.x;
        p.restartY = p.y;
      }
      for (const side of ['home', 'away'] as const) {
        const t = teamOf(state, side);
        t.pressUntil = 0;
        t.ownHalfSince = 0;
        t.wonBallAt = -10;
      }
      // Away kicked off the second half (home kicked off the first).
      const secondKick: TeamSide = 'away';
      setupKickoff(state, secondKick, true);
      state.possessionTeam = secondKick;
      state.aiDirty = true;
    },
  };
  // Debug-only hook (not part of the MatchEngine contract; used by tests/scripts
  // to inspect internal state without rebuilding a public snapshot).
  (engine as unknown as { __state: MatchState }).__state = state;
  return engine;
}

export default createMatchEngine;

/**
 * Convenience helper used by tests / scripts: run until full time.
 * Steps in 2-second chunks (the engine stops exactly at half-time / full-time
 * even if a chunk would cross the boundary) and calls startSecondHalf().
 */
export function simulateFullMatch(config: MatchConfig): { engine: MatchEngine; result: MatchResult } {
  const engine = createMatchEngine(config);
  let guard = 0;
  while (guard < 4000) {
    const snap = engine.getSnapshot();
    if (snap.phase === 'fulltime') break;
    if (snap.phase === 'halftime') {
      engine.startSecondHalf();
      continue;
    }
    engine.step(2);
    guard++;
  }
  return { engine, result: engine.getResult() };
}

export type { MatchState };
