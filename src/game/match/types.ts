/**
 * Internal state shapes for the TOUCHLINE match engine.
 * Public contract types live in `src/game/types.ts`; nothing here is exported
 * from the engine's public API.
 */
import type {
  Attributes,
  Club,
  FormationId,
  GoalRecord,
  MatchConfig,
  MatchEvent,
  MatchPhase,
  PlayerAnimState,
  Position,
  RestartType,
  Tactics,
  TeamSide,
  TeamStats,
} from '../types';
import type { Rng } from '../rng';

export type Role = 'GK' | 'CB' | 'FB' | 'DM' | 'CM' | 'AM' | 'W' | 'ST';

export type Mode = 'play' | 'restart' | 'goal' | 'ended';

/** Intent levels for movement. */
export const INTENT_IDLE = 0;
export const INTENT_WALK = 1;
export const INTENT_JOG = 2;
export const INTENT_SPRINT = 3;

export interface PlayerState {
  // identity
  id: string;
  team: TeamSide;
  name: string;
  shortName: string;
  number: number;
  position: Position;
  role: Role;
  slotId: string;
  slotX: number; // 0..1 from own goal
  slotY: number; // -1..1
  slotLine: 'GK' | 'DEF' | 'MID' | 'FWD';
  attrs: Attributes;
  isGK: boolean;
  onPitch: boolean;
  subbedIn: boolean;

  // kinematics
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  speed: number;
  stamina: number;
  rating: number;
  baseRating: number;

  // movement targets
  targetX: number;
  targetY: number;
  intent: number;
  overrideX: number;
  overrideY: number;
  overrideUntil: number;

  // restart positioning
  restartX: number;
  restartY: number;
  restartIntent: number;

  // cooldowns / timers
  tackleCooldown: number;
  slideCooldown: number;
  controlCooldown: number;
  actionCooldown: number;
  holdUntil: number; // GK holding the ball
  anim: PlayerAnimState | null;
  animUntil: number;

  // running / role state
  runSide: number; // -1 / 0 / 1 channel choice for runners
  runSlack: number; // metres beyond the offside line the runner is willing to drift
  runTimer: number;
  chaseBias: number; // small persistent variation in off-ball positioning
  passive: number; // 0..1 how passive (low pressing / deep block)

  // ledger
  secondsPlayed: number;
  yellowCount: number;
  sentOff: boolean;
  lastTackleTime: number;
}

export interface BallState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  ownerId: string | null;
  lastTouchTeam: TeamSide | null;
  lastTouchPlayerId: string | null;
  lastKickId: string | null;
  lastKickTime: number;
  noControlUntil: number;
  looseSince: number;
  /** Rolling-contact flag from the last physics step. */
  rolling: boolean;
}

export type PassKind =
  | 'ground'
  | 'lofted'
  | 'through'
  | 'cross'
  | 'throw'
  | 'header'
  | 'clearance'
  | 'goal_kick'
  | 'free_kick'
  | 'penalty_pass';

export interface PassState {
  id: number;
  fromId: string;
  fromTeam: TeamSide;
  targetId: string | null;
  targetX: number;
  targetY: number;
  kind: PassKind;
  /** Whether this pass counts toward pass attempts/completion. */
  counted: boolean;
  /** Attacking players who were in an offside position at the pass moment. */
  offsideIds: string[];
  /** Opponents who already failed an interception roll for this pass. */
  checkedIds: string[];
  launchedAt: number;
  /** True once a teammate has controlled it. */
  completed: boolean;
}

export interface ShotState {
  shooterId: string;
  team: TeamSide;
  xg: number;
  fromX: number;
  fromY: number;
  header: boolean;
  penalty: boolean;
  freeKick: boolean;
  onTarget: boolean;
  launchedAt: number;
  keeperId: string | null;
  /** Keeper already attempted a save (or was beaten) for this shot. */
  keeperDone: boolean;
  woodwork: boolean;
  /** Outcome already recorded (save / block). */
  resolved: boolean;
  /** Penalty / scripted save: keeper is guaranteed to get a hand to it. */
  forcedSave: boolean;
}

export interface RestartState {
  type: RestartType;
  /** Team taking the restart. */
  team: TeamSide;
  timer: number;
  total: number;
  /** Ball spot. */
  x: number;
  y: number;
  takerId: string | null;
  /** Direct free kick / penalty context. */
  direct: boolean;
  /** For corners/throw-ins: which side of the attacking team (as world y sign at spot). */
  spotSide: number;
  /** Penalty taker / keeper ids. */
  penaltyTakerId: string | null;
  penaltyKeeperId: string | null;
  /** Internal: avoid ending the half before a penalty is taken. */
  allowEnd: boolean;
  /** Internal: whether setup has been finalised (targets assigned). */
  setup: boolean;
  /** Internal: random aim chosen for penalty. */
  penaltyPlan: 'goal' | 'save' | 'miss' | null;
  penaltyAimY: number;
  penaltyAimZ: number;
  penaltyKeeperDiveY: number;
  penaltyKeeperDiveAt: number;
  /** Countdown until execution is allowed (taker reaching ball etc). */
  executeAt: number;
}

export interface EffectiveTactics {
  /** -2 (defensive) .. +2 (attacking). */
  mentality: number;
  /** 0 low, 1 mid, 2 high, 3 ultra. */
  pressing: number;
  /** -1 slow, 0 normal, 1 fast. */
  tempo: number;
  /** -1 narrow, 0 normal, 1 wide. */
  width: number;
  /** -1 deep, 0 standard, 1 high. */
  line: number;
  /** -1 short, 0 mixed, 1 direct. */
  passing: number;
  /** Late-game scoreline push (+ = more players forward). */
  push: number;
  /** Counter-press urgency 0..1. */
  pressUrgency: number;
  /** Directness boost from game state. */
  urgency: number;
}

export interface TeamState {
  side: TeamSide;
  club: Club;
  formationId: FormationId;
  tactics: Tactics;
  attackDir: 1 | -1;
  bench: string[];
  subsUsed: number;
  score: number;
  stats: TeamStats;
  possessionSeconds: number;
  /** AI substitution windows (seconds); empty for user-managed side. */
  subPlan: { at: number; done: boolean }[];
  /** Counter-press window after losing possession. */
  pressUntil: number;
  /** Time of last turnover (for counter-attack urgency). */
  wonBallAt: number;
  /** Match time since which the side has been camped in its own half (0 = not). */
  ownHalfSince: number;
  /** Match time of the last shot (for late-game urgency). */
  lastShotAt: number;
  /** Earliest time the team may attempt another tackle. */
  tackleLockUntil: number;
}

export interface MatchState {
  config: MatchConfig;
  rng: Rng;
  matchId: string;
  userSide: TeamSide;

  home: TeamState;
  away: TeamState;

  allPlayers: PlayerState[];
  onPitch: PlayerState[];
  byId: Map<string, PlayerState>;

  phase: MatchPhase;
  half: 1 | 2;
  time: number;
  added1: number;
  added2: number;
  halfEnd: number;
  matchEnd: number;
  endPending: boolean;
  endAfterPenalty: boolean;

  mode: Mode;
  ball: BallState;
  restart: RestartState | null;
  goalTimer: number;
  goalFor: TeamSide | null;
  goalCelebrantId: string | null;
  goalKickoffTeam: TeamSide | null;

  pendingShot: ShotState | null;
  pendingPass: PassState | null;
  lastPass: { fromId: string; fromTeam: TeamSide; toId: string | null; time: number; kind?: string } | null;
  deflectedShot: { shooterId: string; team: TeamSide; time: number; kind: 'block' | 'parry' | 'woodwork' } | null;
  /** Match time of the most recent kickoff (for the settling-in period). */
  lastKickoffAt: number;
  /** Shot that struck the frame and is still live as a rebound. */
  woodworkShot: { shooterId: string; team: TeamSide; fromX: number; fromY: number; header: boolean; freeKick: boolean; time: number } | null;

  events: MatchEvent[];
  nextEventId: number;
  scorers: GoalRecord[];
  cards: { team: TeamSide; playerId: string; playerName: string; minute: number; stoppage?: number; color: 'yellow' | 'red' }[];
  lastGoal: GoalRecord | null;
  attendance: number;

  possessionTeam: TeamSide | null;
  kickoffTeamFirstHalf: TeamSide;

  tick: number;
  passSeq: number;
  nextSubCheckAt: number;
  nextAIDecisionTick: number;
  aiDirty: boolean;

  // aggregate counters (debug / tests / stress)
  debug: {
    shotsBlocked: number;
    woodwork: number;
    ownGoals: number;
    penalties: number;
    redCards: number;
    savesParried: number;
    savesCaught: number;
    interceptions: number;
    headers: number;
    clearances: number;
    longBalls: number;
    crosses: number;
    throughBalls: number;
    dribbles: number;
    ctrlFailures: number;
    looseClaims: number;
    offsideFlags: number;
    maxBallSpeed: number;
    lastBallOutAt: number;
    lastBlock: number;
    cornersTaken: number;
    freeKicks: number;
    tackleAttempts: number;
    tackleSuccess: number;
    tackleFouls: number;
    tackleMiss: number;
    passIntercepted: number;
    passDeflected: number;
    passControlFail: number;
    passDead: number;
    passOut: number;
    shotGoals: number;
    shotSaves: number;
    shotMissed: number;
    shotBlocked: number;
    shotWoodwork: number;
    outThrowIn: number;
    outCorner: number;
    outGoalKick: number;
    passCompleted: number;
    passGKClaim: number;
    passHeaderEnd: number;
    gkOnTarget: number;
    gkWindow: number;
    gkNoReach: number;
    gkSaved: number;
    gkBeaten: number;
    gkLog: string[];
    tackleRolls: number;
    tackleCommitFails: number;
    ownerTicks: number;
    carrierSlowTicks: number;
    shotOrigins: Record<string, number>;
    shotLog: string[];
    tackleLog: string[];
  };

  // half-time / full-time bookkeeping
  endedAt: number;
  resultCache: null | { time: number };
}

export type { Tactics, TeamStats, MatchEvent };
