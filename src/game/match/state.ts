/**
 * Match state creation, clock helpers, event emission, snapshot & result
 * builders. Pure helpers around the internal MatchState.
 */
import type {
  CardRecord,
  GoalRecord,
  MatchConfig,
  MatchEvent,
  MatchEventType,
  MatchResult,
  MatchSnapshot,
  Player,
  PlayerAnimState,
  RestartType,
  Tactics,
  TeamSide,
  TeamStats,
} from '../types';
import { DEFAULT_TACTICS, FORMATION_IDS } from '../constants';
import { getFormation } from '../formations';
import { createRng } from '../rng';
import { shortName } from '../format';
import {
  BALL,
  FIELD,
  MAX_SUBS,
  MENTALITY_VALUE,
  PASSING_VALUE,
  PRESSING_VALUE,
  TEMPO_VALUE,
  WIDTH_VALUE,
  LINE_VALUE,
} from './constants';
import { clamp, round } from './math';
import { applyFulltimeRatings, makeBaseRating } from './ratings';
import type {
  BallState,
  PlayerState,
  Role,
  ShotState,
  TeamState,
  MatchState,
} from './types';
import { roleForSlot } from './constants';

export const MAX_BENCH = 7;

export function emptyStats(): TeamStats {
  return {
    possession: 50,
    shots: 0,
    shotsOnTarget: 0,
    xg: 0,
    passes: 0,
    passesCompleted: 0,
    tackles: 0,
    interceptions: 0,
    fouls: 0,
    corners: 0,
    offsides: 0,
    yellowCards: 0,
    redCards: 0,
    saves: 0,
  };
}

export function otherSide(side: TeamSide): TeamSide {
  return side === 'home' ? 'away' : 'home';
}

export function teamOf(state: MatchState, side: TeamSide): TeamState {
  return side === 'home' ? state.home : state.away;
}

export function opponentOf(state: MatchState, side: TeamSide): TeamState {
  return side === 'home' ? state.away : state.home;
}

export function playerOf(state: MatchState, id: string | null | undefined): PlayerState | null {
  if (!id) return null;
  return state.byId.get(id) ?? null;
}

export function cloneTactics(t: Partial<Tactics> | undefined | null): Tactics {
  return { ...DEFAULT_TACTICS, ...(t ?? {}) };
}

// ── Geometry helpers ─────────────────────────────────────────────────────────

export function goalX(dir: 1 | -1): number {
  return dir * FIELD.halfLength;
}

export function ownGoalX(dir: 1 | -1): number {
  return -dir * FIELD.halfLength;
}

/** 0 = own goal line, 1 = opponent goal line (in the team's attacking direction). */
export function progressOf(x: number, dir: 1 | -1): number {
  return dir === 1 ? (x + FIELD.halfLength) / (FIELD.halfLength * 2) : (FIELD.halfLength - x) / (FIELD.halfLength * 2);
}

export function xFromProgress(norm: number, dir: 1 | -1): number {
  return dir === 1 ? -FIELD.halfLength + norm * FIELD.halfLength * 2 : FIELD.halfLength - norm * FIELD.halfLength * 2;
}

export function inOwnPenaltyArea(team: TeamState, x: number, y: number): boolean {
  const ownX = ownGoalX(team.attackDir);
  const dx = (x - ownX) * team.attackDir;
  return dx >= 0 && dx <= FIELD.penaltyDepth && Math.abs(y) <= FIELD.penaltyHalfWidth;
}

export function inOwnSixYard(team: TeamState, x: number, y: number): boolean {
  const ownX = ownGoalX(team.attackDir);
  const dx = (x - ownX) * team.attackDir;
  return dx >= 0 && dx <= FIELD.sixYardDepth && Math.abs(y) <= FIELD.sixYardHalfWidth;
}

// ── Clock helpers ────────────────────────────────────────────────────────────

const FIRST_HALF_END = 45 * 60;
const SECOND_HALF_END = 90 * 60;

/** Display minute (1..90; 45/90 during stoppage). */
export function displayMinute(state: MatchState): number {
  if (state.half === 1) {
    if (state.time < FIRST_HALF_END) return Math.max(1, Math.min(45, Math.floor(state.time / 60) + 1));
    return 45;
  }
  if (state.time < SECOND_HALF_END) return Math.max(46, Math.min(90, Math.floor(state.time / 60) + 1));
  return 90;
}

/** Added-time minute currently displayed (0 before 45'/90'). */
export function displayStoppage(state: MatchState): number {
  if (state.phase === 'halftime' || (state.half === 1 && state.time >= FIRST_HALF_END)) {
    return clamp(Math.ceil((state.time - FIRST_HALF_END) / 60), 1, state.added1);
  }
  if (state.half === 2 && state.time >= SECOND_HALF_END) {
    return clamp(Math.ceil((state.time - SECOND_HALF_END) / 60), 1, state.added2);
  }
  return 0;
}

export function clockLabelFor(state: MatchState): string {
  const minute = displayMinute(state);
  const stoppage = displayStoppage(state);
  return stoppage > 0 ? `${minute}+${stoppage}'` : `${minute}'`;
}

/** Event minute/stoppage: base 1..90, stoppage adds the "+N". */
export function eventClock(state: MatchState): { minute: number; stoppage?: number } {
  if (state.half === 1) {
    if (state.time < FIRST_HALF_END) {
      return { minute: Math.max(1, Math.min(45, Math.floor(state.time / 60) + 1)) };
    }
    return { minute: 45, stoppage: clamp(Math.ceil((state.time - FIRST_HALF_END) / 60), 1, state.added1) };
  }
  if (state.time < SECOND_HALF_END) {
    return { minute: Math.max(46, Math.min(90, Math.floor(state.time / 60) + 1)) };
  }
  return { minute: 90, stoppage: clamp(Math.ceil((state.time - SECOND_HALF_END) / 60), 1, state.added2) };
}

// ── Creation ─────────────────────────────────────────────────────────────────

const FALLBACK_ATTRS = {
  pace: 60, shooting: 55, passing: 60, dribbling: 58, defending: 55, physical: 60, stamina: 65,
  vision: 58, decisions: 58, composure: 58, teamwork: 60, goalkeeping: 20, aggression: 50,
};

function fallbackPlayer(id: string, clubId: string, slotPosition: Player['position'], number: number): Player {
  return {
    id,
    clubId,
    name: `球员${number}`,
    number,
    position: slotPosition,
    age: 25,
    nationality: '中国',
    height: 180,
    foot: 'R',
    attrs: { ...FALLBACK_ATTRS },
    ovr: 60,
    potential: 65,
    value: 100,
    wage: 100,
    contractYears: 2,
    morale: 60,
    form: 60,
    fitness: 80,
    seasonStats: { apps: 0, goals: 0, assists: 0, yellow: 0, red: 0, ratingSum: 0, minutes: 0, cleanSheets: 0, saves: 0 },
    injuryWeeks: 0,
    suspension: 0,
    transferListed: false,
    isStar: false,
    avatarSeed: 1,
  };
}

function makePlayerState(
  state: MatchState,
  player: Player,
  team: TeamSide,
  slotId: string,
  slot: { position: Player['position']; x: number; y: number; line: 'GK' | 'DEF' | 'MID' | 'FWD' },
  dir: 1 | -1,
  onPitch: boolean,
  rngValue: number,
): PlayerState {
  const attrs = { ...player.attrs };
  const role: Role = roleForSlot(slot);
  const x = xFromProgress(clamp(slot.x * 0.46, 0.03, 0.46), dir);
  const y = clamp(slot.y * 31 * dir, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);
  const staminaAttr = attrs.stamina ?? 60;
  const fitness = player.fitness ?? 80;
  let stamina: number;
  if (onPitch) {
    stamina = clamp(88 + (fitness - 75) * 0.3 + (staminaAttr - 65) * 0.16, 58, 100);
  } else {
    stamina = clamp(86 + (fitness - 75) * 0.25 + (staminaAttr - 65) * 0.14, 55, 100);
  }
  const baseRating = makeBaseRating(rngValue, player.ovr ?? 65, player.form ?? 55, player.morale ?? 55);
  return {
    id: player.id,
    team,
    name: player.name,
    shortName: shortName(player.name),
    number: player.number ?? 0,
    position: player.position,
    role,
    slotId,
    slotX: slot.x,
    slotY: slot.y,
    slotLine: slot.line,
    attrs,
    isGK: role === 'GK',
    onPitch,
    subbedIn: false,
    x,
    y,
    vx: 0,
    vy: 0,
    facing: dir === 1 ? 0 : Math.PI,
    speed: 0,
    stamina,
    rating: baseRating,
    baseRating,
    targetX: x,
    targetY: y,
    intent: 1,
    overrideX: x,
    overrideY: y,
    overrideUntil: 0,
    restartX: x,
    restartY: y,
    restartIntent: 1,
    tackleCooldown: 0,
    slideCooldown: 0,
    controlCooldown: 0,
    actionCooldown: 0,
    holdUntil: 0,
    anim: null,
    animUntil: 0,
    runSide: 0,
    runSlack: 0,
    runTimer: 0,
    chaseBias: 0,
    passive: 0,
    secondsPlayed: 0,
    yellowCount: 0,
    sentOff: false,
    lastTackleTime: -10,
  };
}

function makeTeam(
  state: MatchState,
  side: TeamSide,
  setup: { formation: string; starters: Record<string, string>; bench: string[]; tactics: Partial<Tactics> },
  club: { id: string; formation?: string; tactics?: Tactics },
  dir: 1 | -1,
  rng: { next: () => number },
  userSide: TeamSide,
): { team: TeamState; players: PlayerState[] } {
  const formationId = (FORMATION_IDS as string[]).includes(setup.formation)
    ? (setup.formation as TeamState['formationId'])
    : (FORMATION_IDS as string[]).includes(club.formation ?? '')
      ? (club.formation as TeamState['formationId'])
      : '4-3-3';
  const formation = getFormation(formationId);
  const used = new Set<string>();
  const players: PlayerState[] = [];
  const squadPool = Object.values(state.config.players ?? {}).filter((p) => p && p.clubId === club.id);

  const starters = setup.starters ?? {};
  let slotIndex = 0;
  for (const slot of formation.slots) {
    let pid = starters[slot.id];
    let player: Player | undefined = pid ? state.config.players?.[pid] : undefined;
    if (!player || used.has(player.id)) {
      // Fallback: fill from remaining squad players, preferring a natural fit.
      const pool = squadPool.filter((p) => !used.has(p.id) && p.position === slot.position);
      const anyPool = squadPool.filter((p) => !used.has(p.id));
      player = pool[0] ?? anyPool[0];
      pid = player?.id;
    }
    if (!player || used.has(player.id) || !pid) {
      const fid = `fallback-${side}-${slot.id}-${slotIndex}`;
      player = fallbackPlayer(fid, club.id, slot.position, 90 + slotIndex);
      pid = fid;
    }
    used.add(pid);
    const ps = makePlayerState(state, player, side, slot.id, slot, dir, true, rng.next());
    players.push(ps);
    slotIndex++;
  }

  const bench: string[] = [];
  const benchIds = Array.isArray(setup.bench) ? setup.bench : [];
  for (const bid of benchIds) {
    if (bench.length >= MAX_BENCH) break;
    if (!bid || used.has(bid)) continue;
    const player = state.config.players?.[bid];
    if (!player) continue;
    used.add(bid);
    bench.push(bid);
    const ps = makePlayerState(state, player, side, 'bench', { position: player.position, x: 0.045, y: 0, line: 'GK' }, dir, false, rng.next());
    ps.slotId = 'bench';
    // bench players should not be ordered as a role on the pitch; keep natural role but flagged off-pitch.
    players.push(ps);
  }
  return {
    team: {
      side,
      club: club as TeamState['club'],
      formationId,
      tactics: cloneTactics(setup.tactics ?? club.tactics),
      attackDir: dir,
      bench,
      subsUsed: 0,
      score: 0,
      stats: emptyStats(),
      possessionSeconds: 0,
      subPlan: [],
      pressUntil: 0,
      wonBallAt: -10,
      ownHalfSince: 0,
      lastShotAt: 0,
      tackleLockUntil: -10,
    },
    players,
  };
}

function makeSubPlan(rng: { int: (a: number, b: number) => number; next: () => number }, userSide: TeamSide, side: TeamSide): { at: number; done: boolean }[] {
  if (side === userSide) return [];
  const count = rng.int(2, 4);
  const windows = [
    [55 * 60 + 40, 62 * 60],
    [65 * 60, 72 * 60],
    [74 * 60, 79 * 60],
    [79 * 60 + 30, 83 * 60],
  ];
  const plan: { at: number; done: boolean }[] = [];
  for (let i = 0; i < count && i < windows.length; i++) {
    const [a, b] = windows[i];
    plan.push({ at: Math.round(a + rng.next() * (b - a)), done: false });
  }
  plan.sort((x, y) => x.at - y.at);
  return plan;
}

export function createState(config: MatchConfig): MatchState {
  const rng = createRng(config.seed ?? 1);
  const added1 = rng.int(1, 4);
  const added2 = rng.int(2, 5);

  // Skeleton state first: player creation needs config & rng only.
  const state = {
    config,
    rng,
    matchId: config.fixtureId,
    userSide: config.userSide,
    home: null as unknown as TeamState,
    away: null as unknown as TeamState,
    allPlayers: [] as PlayerState[],
    onPitch: [] as PlayerState[],
    byId: new Map<string, PlayerState>(),
    phase: 'first_half' as const,
    half: 1 as const,
    time: 0,
    added1,
    added2,
    halfEnd: FIRST_HALF_END + added1 * 60,
    matchEnd: SECOND_HALF_END + added2 * 60,
    endPending: false,
    endAfterPenalty: false,
    mode: 'restart' as const,
    ball: null as unknown as BallState,
    restart: null,
    goalTimer: 0,
    goalFor: null,
    goalCelebrantId: null,
    goalKickoffTeam: null,
    pendingShot: null as ShotState | null,
    pendingPass: null,
    lastPass: null,
    deflectedShot: null,
    lastKickoffAt: -30,
    woodworkShot: null,
    events: [] as MatchEvent[],
    nextEventId: 1,
    scorers: [] as GoalRecord[],
    cards: [] as CardRecord[],
    lastGoal: null,
    attendance: Math.max(0, Math.round(config.attendance ?? 0)),
    possessionTeam: null,
    kickoffTeamFirstHalf: 'home' as TeamSide,
    tick: 0,
    passSeq: 0,
    nextSubCheckAt: 30,
    nextAIDecisionTick: 0,
    aiDirty: true,
    debug: {
      shotsBlocked: 0,
      woodwork: 0,
      ownGoals: 0,
      penalties: 0,
      redCards: 0,
      savesParried: 0,
      savesCaught: 0,
      interceptions: 0,
      headers: 0,
      clearances: 0,
      longBalls: 0,
      crosses: 0,
      throughBalls: 0,
      dribbles: 0,
      ctrlFailures: 0,
      looseClaims: 0,
      offsideFlags: 0,
      maxBallSpeed: 0,
      lastBallOutAt: 0,
      lastBlock: 0,
      cornersTaken: 0,
      freeKicks: 0,
      tackleAttempts: 0,
      tackleSuccess: 0,
      tackleFouls: 0,
      tackleMiss: 0,
      passIntercepted: 0,
      passDeflected: 0,
      passControlFail: 0,
      passDead: 0,
      passOut: 0,
      shotGoals: 0,
      shotSaves: 0,
      shotMissed: 0,
      shotBlocked: 0,
      shotWoodwork: 0,
      outThrowIn: 0,
      outCorner: 0,
      outGoalKick: 0,
      passCompleted: 0,
      passGKClaim: 0,
      passHeaderEnd: 0,
      gkOnTarget: 0,
      gkWindow: 0,
      gkNoReach: 0,
      gkSaved: 0,
      gkBeaten: 0,
      gkLog: [],
      tackleRolls: 0,
      tackleCommitFails: 0,
      ownerTicks: 0,
      carrierSlowTicks: 0,
      shotOrigins: {},
      shotLog: [],
      tackleLog: [],
    },
    endedAt: 0,
    resultCache: null,
  } as unknown as MatchState;

  const homeData = makeTeam(
    state,
    'home',
    { formation: config.homeSetup.formation, starters: config.homeSetup.starters ?? {}, bench: config.homeSetup.bench ?? [], tactics: config.homeSetup.tactics },
    config.homeClub,
    config.userSide === 'home' ? 1 : 1,
    rng,
    config.userSide,
  );
  const awayData = makeTeam(
    state,
    'away',
    { formation: config.awaySetup.formation, starters: config.awaySetup.starters ?? {}, bench: config.awaySetup.bench ?? [], tactics: config.awaySetup.tactics },
    config.awayClub,
    -1,
    rng,
    config.userSide,
  );
  state.home = homeData.team;
  state.away = awayData.team;

  // Fix directions explicitly (home attacks +x in the first half, away -x).
  state.home.attackDir = 1;
  state.away.attackDir = -1;

  state.allPlayers = [...homeData.players, ...awayData.players];
  // Deduplicate ids defensively (fallback ids are unique; real ids could clash only via bad config).
  for (const p of state.allPlayers) {
    if (!state.byId.has(p.id)) state.byId.set(p.id, p);
  }
  state.onPitch = state.allPlayers.filter((p) => p.onPitch);
  state.home.subPlan = makeSubPlan(rng, config.userSide, 'home');
  state.away.subPlan = makeSubPlan(rng, config.userSide, 'away');

  state.ball = {
    x: 0,
    y: 0,
    z: BALL.radius,
    vx: 0,
    vy: 0,
    vz: 0,
    spinX: 0,
    spinY: 0,
    spinZ: 0,
    ownerId: null,
    lastTouchTeam: null,
    lastTouchPlayerId: null,
    lastKickId: null,
    lastKickTime: -10,
    noControlUntil: 0,
    looseSince: 0,
    rolling: true,
  };
  state.possessionTeam = 'home';
  state.kickoffTeamFirstHalf = 'home';
  return state;
}

// ── Event emission ───────────────────────────────────────────────────────────

export interface EmitOptions {
  team?: TeamSide;
  playerId?: string | null;
  secondaryPlayerId?: string | null;
  detail?: Record<string, string | number | boolean | null>;
}

export function emitEvent(state: MatchState, type: MatchEventType, opts: EmitOptions = {}): MatchEvent {
  const clock = eventClock(state);
  const ev: MatchEvent = {
    id: state.nextEventId++,
    type,
    minute: clock.minute,
  };
  if (clock.stoppage) ev.stoppage = clock.stoppage;
  if (opts.team) ev.team = opts.team;
  const p = opts.playerId ? state.byId.get(opts.playerId) : undefined;
  if (p) {
    ev.playerId = p.id;
    ev.playerName = p.name;
  }
  const s = opts.secondaryPlayerId ? state.byId.get(opts.secondaryPlayerId) : undefined;
  if (s) {
    ev.secondaryPlayerId = s.id;
    ev.secondaryPlayerName = s.name;
  }
  if (opts.detail && Object.keys(opts.detail).length > 0) ev.detail = opts.detail;
  state.events.push(ev);
  return ev;
}

// ── Anim state derivation ────────────────────────────────────────────────────

export function animStateOf(state: MatchState, p: PlayerState): PlayerAnimState {
  if (p.anim && state.time < p.animUntil) return p.anim;
  if (state.mode === 'goal') {
    if (state.goalCelebrantId === p.id && state.goalFor === p.team) return 'celebrate';
  }
  if (state.mode === 'restart' && state.restart && state.restart.takerId === p.id) {
    if (state.restart.type === 'throw_in' && state.restart.timer < 0.9) return 'throw';
    if (state.restart.timer <= 0.25) return 'kick';
  }
  if (state.ball.ownerId === p.id) {
    return p.speed > 1.1 ? 'dribble' : 'idle';
  }
  if (p.speed > 6.0) return 'sprint';
  if (p.speed > 0.8) return 'run';
  return 'idle';
}

// ── Snapshot ─────────────────────────────────────────────────────────────────

export function statsCopy(state: MatchState): { home: TeamStats; away: TeamStats } {
  const h = state.home.stats;
  const a = state.away.stats;
  const total = state.home.possessionSeconds + state.away.possessionSeconds;
  let hp = 50;
  if (total > 0.01) hp = Math.round((state.home.possessionSeconds / total) * 100);
  hp = clamp(hp, 0, 100);
  const copy = (s: TeamStats, poss: number): TeamStats => ({
    possession: poss,
    shots: s.shots,
    shotsOnTarget: s.shotsOnTarget,
    xg: round(s.xg, 2),
    passes: s.passes,
    passesCompleted: s.passesCompleted,
    tackles: s.tackles,
    interceptions: s.interceptions,
    fouls: s.fouls,
    corners: s.corners,
    offsides: s.offsides,
    yellowCards: s.yellowCards,
    redCards: s.redCards,
    saves: s.saves,
  });
  return { home: copy(h, hp), away: copy(a, 100 - hp) };
}

export function buildSnapshot(state: MatchState): MatchSnapshot {
  const minute = displayMinute(state);
  const stoppage = displayStoppage(state);
  const clockLabel = stoppage > 0 ? `${minute}+${stoppage}'` : `${minute}'`;
  const stats = statsCopy(state);
  const players = state.onPitch.map((p) => ({
    id: p.id,
    team: p.team,
    name: p.name,
    shortName: p.shortName,
    number: p.number,
    position: p.position,
    slotId: p.slotId,
    x: round(p.x, 3),
    y: round(p.y, 3),
    vx: round(p.vx, 3),
    vy: round(p.vy, 3),
    speed: round(p.speed, 2),
    facing: round(p.facing, 3),
    stamina: round(clamp(p.stamina, 0, 100), 1),
    rating: round(clamp(p.rating, 4, 10), 1),
    isGK: p.isGK,
    state: animStateOf(state, p),
  }));
  const b = state.ball;
  let restart: MatchSnapshot['restart'] = null;
  if (state.mode === 'restart' && state.restart) {
    restart = {
      type: state.restart.type as RestartType,
      team: state.restart.team,
      timer: round(Math.max(0, state.restart.timer), 2),
    };
  }
  return {
    matchId: state.matchId,
    clockLabel,
    minute,
    time: round(state.time, 3),
    half: state.half,
    stoppage,
    phase: state.phase,
    score: { home: state.home.score, away: state.away.score },
    attackDir: { home: state.home.attackDir, away: state.away.attackDir },
    ball: {
      x: round(b.x, 3),
      y: round(b.y, 3),
      z: round(b.z, 3),
      vx: round(b.vx, 3),
      vy: round(b.vy, 3),
      vz: round(b.vz, 3),
      spinX: round(b.spinX, 2),
      spinY: round(b.spinY, 2),
      spinZ: round(b.spinZ, 2),
      ownerId: b.ownerId,
      ...(b.lastTouchTeam ? { lastTouchTeam: b.lastTouchTeam } : {}),
      ...(b.lastTouchPlayerId ? { lastTouchPlayerId: b.lastTouchPlayerId } : {}),
    },
    players,
    events: state.events.slice(),
    stats,
    bench: { home: state.home.bench.slice(), away: state.away.bench.slice() },
    subsUsed: { home: state.home.subsUsed, away: state.away.subsUsed },
    restart,
    lastGoal: state.lastGoal ? { ...state.lastGoal } : null,
    attendance: state.attendance,
    userSide: state.userSide,
    tactics: {
      home: cloneTactics(state.home.tactics),
      away: cloneTactics(state.away.tactics),
    },
  };
}

// ── Result ───────────────────────────────────────────────────────────────────

export function buildResult(state: MatchState): MatchResult {
  const ratings: MatchResult['ratings'] = { home: {}, away: {} };
  const minutes: MatchResult['minutes'] = { home: {}, away: {} };
  for (const p of state.allPlayers) {
    // Include anyone who appeared: played at least a second, came on as a sub,
    // or was sent off. (A subbed-on player subbed off again before the next
    // tick still made an appearance.)
    if (p.secondsPlayed <= 0 && !p.subbedIn && !p.sentOff) continue;
    const side = p.team;
    ratings[side][p.id] = round(clamp(p.rating, 4, 10), 1);
    minutes[side][p.id] = clamp(Math.round(p.secondsPlayed / 60), 1, 90);
  }
  const stats = statsCopy(state);
  return {
    fixtureId: state.config.fixtureId,
    round: state.config.round,
    homeId: state.home.club.id,
    awayId: state.away.club.id,
    homeGoals: state.home.score,
    awayGoals: state.away.score,
    stats,
    scorers: state.scorers.map((s) => ({ ...s })),
    cards: state.cards.map((c) => ({ ...c })),
    ratings,
    minutes,
    events: state.events.slice(),
    attendance: state.attendance,
    engine: 'live',
  };
}

export function makeEmptyTeamStats(): TeamStats {
  return emptyStats();
}

/** Initial possession assignment for a kickoff. */
export function setPossession(state: MatchState, side: TeamSide | null): void {
  state.possessionTeam = side;
}

/**
 * End the current half. First half → phase 'halftime', directions switched
 * (per contract, attackDir already reflects the second half at half-time) and
 * players laid out for the restart. Second half → phase 'fulltime' and final
 * rating adjustments applied.
 */
export function finishHalf(state: MatchState): void {
  if (state.phase === 'halftime' || state.phase === 'fulltime') return;
  state.pendingPass = null;
  state.pendingShot = null;
  state.deflectedShot = null;
  state.woodworkShot = null;
  state.lastPass = null;
  state.restart = null;
  state.goalFor = null;
  state.goalCelebrantId = null;
  state.goalTimer = 0;
  state.endAfterPenalty = false;
  state.endPending = false;
  state.ball.ownerId = null;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  state.ball.z = BALL.radius;
  state.ball.spinX = 0;
  state.ball.spinY = 0;
  state.ball.spinZ = 0;

  if (state.phase === 'first_half') {
    state.phase = 'halftime';
    state.mode = 'ended';
    state.endedAt = state.time;
    // Second-half directions: home attacks -x, away attacks +x.
    state.home.attackDir = -1;
    state.away.attackDir = 1;
    // Lay players out for the second half.
    for (const p of state.onPitch) {
      const team = teamOf(state, p.team);
      const dir = team.attackDir;
      const nx = xFromProgress(clamp(p.slotX * 0.46, 0.03, 0.46), dir);
      const ny = clamp(p.slotY * 31 * dir, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);
      p.x = nx;
      p.y = ny;
      p.vx = 0;
      p.vy = 0;
      p.targetX = nx;
      p.targetY = ny;
      p.facing = dir === 1 ? 0 : Math.PI;
      p.overrideUntil = 0;
      p.tackleCooldown = 0;
      p.slideCooldown = 0;
      p.actionCooldown = 0;
      p.controlCooldown = 0;
      p.stamina = clamp(p.stamina + 9, 0, 100);
    }
    state.ball.x = 0;
    state.ball.y = 0;
    state.ball.z = BALL.radius;
    for (const side of ['home', 'away'] as const) {
      const t = teamOf(state, side);
      t.pressUntil = 0;
      t.ownHalfSince = 0;
    }
    emitEvent(state, 'half_time', {
      detail: {
        homeGoals: state.home.score,
        awayGoals: state.away.score,
        addedTime: state.added1,
      },
    });
    state.aiDirty = true;
    return;
  }

  // Full time.
  state.phase = 'fulltime';
  state.mode = 'ended';
  state.endedAt = state.time;
  for (const p of state.onPitch) {
    p.vx = 0;
    p.vy = 0;
    p.speed = 0;
    p.overrideUntil = 0;
  }
  applyFulltimeRatings(state);
  emitEvent(state, 'full_time', {
    detail: {
      homeGoals: state.home.score,
      awayGoals: state.away.score,
      addedTime: state.added2,
    },
  });
  state.aiDirty = false;
}

/** Current effective possession side used for stats & AI. */
export function currentPossession(state: MatchState): TeamSide | null {
  if (state.mode === 'restart' && state.restart) return state.restart.team;
  if (state.mode === 'goal' && state.goalFor) return otherSide(state.goalFor);
  const ownerId = state.ball.ownerId;
  if (ownerId) {
    const p = state.byId.get(ownerId);
    if (p) return p.team;
  }
  if (state.pendingPass) return state.pendingPass.fromTeam;
  return state.ball.lastTouchTeam ?? state.possessionTeam;
}

// Keep numeric maps referenced so tree-shaking/type imports stay intentional.
export const TACTIC_SCALES = {
  mentality: MENTALITY_VALUE,
  pressing: PRESSING_VALUE,
  tempo: TEMPO_VALUE,
  width: WIDTH_VALUE,
  line: LINE_VALUE,
  passing: PASSING_VALUE,
};

export const SUBS_LIMIT = MAX_SUBS;
export type { BallState, ShotState };
