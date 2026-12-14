/**
 * TOUCHLINE — shared domain + match contracts.
 *
 * This file is the single source of truth shared by the match engine,
 * the 2D / 3D renderers, the match HUD and the management UI.
 * Do not change exported shapes without coordinating with the lead.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Players & clubs
// ─────────────────────────────────────────────────────────────────────────────

export type TeamSide = 'home' | 'away';

export type Position = 'GK' | 'CB' | 'LB' | 'RB' | 'DM' | 'CM' | 'AM' | 'LW' | 'RW' | 'ST';
export type PositionGroup = 'GK' | 'DEF' | 'MID' | 'FWD';

export type AttrKey =
  | 'pace'
  | 'shooting'
  | 'passing'
  | 'dribbling'
  | 'defending'
  | 'physical'
  | 'stamina'
  | 'vision'
  | 'decisions'
  | 'composure'
  | 'teamwork'
  | 'goalkeeping'
  | 'aggression';

export type Attributes = Record<AttrKey, number>;

export interface SeasonStats {
  apps: number;
  goals: number;
  assists: number;
  yellow: number;
  red: number;
  /** Sum of match ratings; average = ratingSum / max(1, apps). */
  ratingSum: number;
  minutes: number;
  cleanSheets: number;
  saves: number;
}

export interface Player {
  id: string;
  clubId: string;
  name: string;
  number: number;
  position: Position;
  age: number;
  nationality: string;
  height: number;
  foot: 'L' | 'R' | 'B';
  attrs: Attributes;
  /** Computed overall (weighted by position). */
  ovr: number;
  /** Ceiling, used for development. */
  potential: number;
  /** Transfer value in 万欧. */
  value: number;
  /** Annual wage in 万欧. */
  wage: number;
  contractYears: number;
  /** 0–100, higher is better. */
  morale: number;
  /** 0–100, recent form. */
  form: number;
  /** 0–100, match sharpness / freshness. */
  fitness: number;
  seasonStats: SeasonStats;
  /** Rounds remaining on the sidelines. */
  injuryWeeks: number;
  /** Matches remaining suspended. */
  suspension: number;
  transferListed: boolean;
  isStar: boolean;
  avatarSeed: number;
}

export interface ClubColors {
  primary: string;
  secondary: string;
  accent: string;
  /** Readable text colour on primary. */
  text: string;
  shorts: string;
  socks: string;
  gk: string;
}

export type CrestPattern = 'stripes' | 'sash' | 'hoops' | 'halves' | 'solid' | 'check';

export interface Club {
  id: string;
  name: string;
  englishName: string;
  shortName: string;
  /** 3-letter broadcast code, e.g. SHV. */
  code: string;
  city: string;
  stadium: string;
  capacity: number;
  emblemChar: string;
  colors: ClubColors;
  pattern: CrestPattern;
  /** 1–5 stars. */
  reputation: number;
  /** Final league position the board expects. */
  targetRank: number;
  expectationLabel: string;
  /** Transfer budget in 万欧. */
  budget: number;
  /** Annual wage budget in 万欧. */
  wageBudget: number;
  boardConfidence: number;
  fanMood: number;
  formation: FormationId;
  tactics: Tactics;
  difficulty: 1 | 2 | 3 | 4 | 5;
  tagline: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Tactics & formations
// ─────────────────────────────────────────────────────────────────────────────

export type FormationId = '4-3-3' | '4-2-3-1' | '4-4-2' | '3-5-2' | '5-3-2' | '4-1-4-1';

export interface FormationSlot {
  id: string;
  label: string;
  /** Natural position used for fit / auto-selection. */
  position: Position;
  /** 0 = own goal line, 1 = opponent goal line. */
  x: number;
  /** -1 = left touchline, +1 = right touchline (from own goal facing opponent). */
  y: number;
  line: 'GK' | 'DEF' | 'MID' | 'FWD';
}

export interface Formation {
  id: FormationId;
  name: string;
  description: string;
  slots: FormationSlot[];
}

export type Mentality = 'defensive' | 'cautious' | 'balanced' | 'positive' | 'attacking';
export type Pressing = 'low' | 'mid' | 'high' | 'ultra';
export type Tempo = 'slow' | 'normal' | 'fast';
export type Width = 'narrow' | 'normal' | 'wide';
export type Line = 'deep' | 'standard' | 'high';
export type PassingStyle = 'short' | 'mixed' | 'direct';

export interface Tactics {
  mentality: Mentality;
  pressing: Pressing;
  tempo: Tempo;
  width: Width;
  line: Line;
  passing: PassingStyle;
}

export interface TeamSetup {
  formation: FormationId;
  /** formation slot id → player id. */
  starters: Record<string, string>;
  /** Ordered substitute player ids (max 7). */
  bench: string[];
  tactics: Tactics;
}

// ─────────────────────────────────────────────────────────────────────────────
// Fixtures, results, statistics
// ─────────────────────────────────────────────────────────────────────────────

export interface TeamStats {
  possession: number;
  shots: number;
  shotsOnTarget: number;
  xg: number;
  passes: number;
  passesCompleted: number;
  tackles: number;
  interceptions: number;
  fouls: number;
  corners: number;
  offsides: number;
  yellowCards: number;
  redCards: number;
  saves: number;
}

export interface GoalRecord {
  team: TeamSide;
  playerId: string;
  playerName: string;
  minute: number;
  stoppage?: number;
  assistPlayerId?: string;
  assistPlayerName?: string;
  ownGoal?: boolean;
  penalty?: boolean;
}

export interface CardRecord {
  team: TeamSide;
  playerId: string;
  playerName: string;
  minute: number;
  stoppage?: number;
  color: 'yellow' | 'red';
}

export interface MatchResult {
  fixtureId: string;
  round: number;
  homeId: string;
  awayId: string;
  homeGoals: number;
  awayGoals: number;
  stats: { home: TeamStats; away: TeamStats };
  scorers: GoalRecord[];
  cards: CardRecord[];
  /** Player id → match rating (4.0–10.0). Includes starters and used subs. */
  ratings: { home: Record<string, number>; away: Record<string, number> };
  /** Player id → minutes played. */
  minutes: { home: Record<string, number>; away: Record<string, number> };
  events?: MatchEvent[];
  attendance: number;
  engine: 'live' | 'quick';
}

export interface Fixture {
  id: string;
  round: number;
  /** ISO date, e.g. 2027-02-20. */
  date: string;
  homeId: string;
  awayId: string;
  result?: MatchResult;
}

// ─────────────────────────────────────────────────────────────────────────────
// Match events (engine → HUD / commentary / report)
// ─────────────────────────────────────────────────────────────────────────────

export type MatchEventType =
  | 'kickoff'
  | 'goal'
  | 'shot'
  | 'save'
  | 'shot_missed'
  | 'shot_blocked'
  | 'foul'
  | 'yellow_card'
  | 'red_card'
  | 'penalty_awarded'
  | 'corner'
  | 'throw_in'
  | 'goal_kick'
  | 'offside'
  | 'substitution'
  | 'half_time'
  | 'full_time'
  | 'key_tackle';

/**
 * Actor conventions:
 * - `team` is always the side of the primary actor, except for `goal` where it
 *   is the side credited with the goal (even for an own goal).
 * - `player` is the primary actor: scorer, shooter, keeper, offender, tackler,
 *   offside player, player coming ON, corner/throw taker.
 * - `secondary` is the other actor: assist provider, shooter (for saves/blocks),
 *   victim (for fouls), player going OFF, carrier (for tackles).
 * - `minute` is the base match minute (1–90); `stoppage` adds the "+N" part.
 */
export interface MatchEvent {
  id: number;
  type: MatchEventType;
  minute: number;
  stoppage?: number;
  team?: TeamSide;
  playerId?: string;
  playerName?: string;
  secondaryPlayerId?: string;
  secondaryPlayerName?: string;
  detail?: Record<string, string | number | boolean | null>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Match engine contract (implemented in src/game/match/engine.ts)
// ─────────────────────────────────────────────────────────────────────────────

export type MatchPhase = 'first_half' | 'halftime' | 'second_half' | 'fulltime';

export type RestartType = 'kickoff' | 'throw_in' | 'corner' | 'goal_kick' | 'free_kick' | 'penalty';

export type PlayerAnimState =
  | 'idle'
  | 'run'
  | 'sprint'
  | 'dribble'
  | 'tackle'
  | 'slide'
  | 'dive'
  | 'celebrate'
  | 'down'
  | 'kick'
  | 'throw';

export interface BallSnapshot {
  /** World coordinates in metres. x: -52.5..52.5, y: -34..34. z: height above grass. */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Rad/s, for rolling / flight visuals. */
  spinX: number;
  spinY: number;
  spinZ: number;
  ownerId: string | null;
  lastTouchTeam?: TeamSide;
  lastTouchPlayerId?: string;
}

export interface MatchPlayerSnapshot {
  id: string;
  team: TeamSide;
  name: string;
  /** Short display name, e.g. surname or first 2 chars. */
  shortName: string;
  number: number;
  position: Position;
  slotId: string;
  /** World coordinates in metres. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  /** World-space facing angle in radians: 0 = +x, PI/2 = +y. */
  facing: number;
  /** 0–100. */
  stamina: number;
  /** Live match rating, 4.0–10.0. */
  rating: number;
  isGK: boolean;
  state: PlayerAnimState;
}

export interface MatchSnapshot {
  matchId: string;
  /** Display clock, e.g. "34'", "45+2'", "90+3'". */
  clockLabel: string;
  /** Base minute 0–90 (90 during stoppage). */
  minute: number;
  /** Elapsed match seconds. */
  time: number;
  half: 1 | 2;
  /** Added-time minutes awarded to the current half (0 before 45'/90'). */
  stoppage: number;
  phase: MatchPhase;
  score: { home: number; away: number };
  /** +1 means the team attacks towards +x, -1 towards -x. Swaps at half-time. */
  attackDir: { home: 1 | -1; away: 1 | -1 };
  ball: BallSnapshot;
  /** Only players currently on the pitch (22, or fewer after red cards). */
  players: MatchPlayerSnapshot[];
  events: MatchEvent[];
  stats: { home: TeamStats; away: TeamStats };
  /** Player ids still available on the bench. */
  bench: { home: string[]; away: string[] };
  subsUsed: { home: number; away: number };
  restart: { type: RestartType; team: TeamSide; timer: number } | null;
  lastGoal: GoalRecord | null;
  attendance: number;
  userSide: TeamSide;
  /** Current in-match tactical settings for each side (reflecting in-match tweaks). */
  tactics: { home: Tactics; away: Tactics };
}

/**
 * Input to `createMatchEngine(config)`.
 * `homeSetup.starters` / `awaySetup.starters` map formation slot ids to player
 * ids; `bench` holds up to 7 available substitutes. `players` contains every
 * player the engine may reference (squad + bench).
 */
export interface MatchConfig {
  fixtureId: string;
  round: number;
  seed: number;
  userSide: TeamSide;
  homeClub: Club;
  awayClub: Club;
  homeSetup: TeamSetup;
  awaySetup: TeamSetup;
  players: Record<string, Player>;
  attendance: number;
}

export interface MatchEngine {
  readonly config: MatchConfig;
  /** Advance the simulation by `dt` seconds (defaults to one fixed tick, 1/90 s). */
  step(dt?: number): void;
  /** Pure read of the current state. */
  getSnapshot(): MatchSnapshot;
  /** Final/current result; complete once `phase === 'fulltime'`. */
  getResult(): MatchResult;
  /** Substitution from the bench. Returns false when not allowed. */
  makeSubstitution(team: TeamSide, playerOutId: string, playerInId: string): boolean;
  /** Adjust mentality / pressing / tempo etc. live. */
  updateTactics(team: TeamSide, tactics: Partial<Tactics>): void;
  /** Resume from half-time (phase 'halftime'). */
  startSecondHalf(): void;
}

// ─────────────────────────────────────────────────────────────────────────────
// Management world
// ─────────────────────────────────────────────────────────────────────────────

export type TrainingFocus =
  | 'balanced'
  | 'attack'
  | 'defence'
  | 'possession'
  | 'fitness'
  | 'setpieces'
  | 'recovery';

export type TrainingIntensity = 'light' | 'normal' | 'intense';

export interface TrainingPlan {
  focus: TrainingFocus;
  intensity: TrainingIntensity;
}

export interface TrainingReport {
  round: number;
  focus: TrainingFocus;
  intensity: TrainingIntensity;
  summary: string;
  improvements: { playerId: string; playerName: string; attr: AttrKey; from: number; to: number }[];
  knocks: { playerId: string; playerName: string; weeks: number }[];
}

export type InboxTag = 'board' | 'match' | 'transfer' | 'training' | 'club' | 'media';

export interface InboxMessage {
  id: string;
  /** ISO date or round label. */
  date: string;
  from: string;
  fromRole: string;
  subject: string;
  body: string;
  tag: InboxTag;
  read: boolean;
  round?: number;
}

export interface SeasonRecord {
  season: number;
  championId: string;
  championName: string;
  userClubId: string;
  userPosition: number;
  userPoints: number;
  topScorerName: string;
  topScorerGoals: number;
  topScorerClub: string;
}

export interface MatchdayReport {
  round: number;
  userFixtureId: string;
  userResult: MatchResult;
  otherResults: { fixtureId: string; result: MatchResult }[];
  userPosition: number;
  seasonEnded: boolean;
  training: TrainingReport;
  /** New inbox message ids created by this matchday. */
  newInboxIds: string[];
}

export interface World {
  version: number;
  seed: number;
  /** Season year, e.g. 2027. */
  season: number;
  seasonLabel: string;
  managerName: string;
  createdAt: number;
  clubs: Record<string, Club>;
  players: Record<string, Player>;
  fixtures: Fixture[];
  setups: Record<string, TeamSetup>;
  userClubId: string;
  /** 0-based index of the next round to play; equals total rounds after the season. */
  currentRound: number;
  inbox: InboxMessage[];
  training: TrainingPlan;
  transfers: {
    /** Player ids that have been signed or sold by the user. */
    history: { playerId: string; playerName: string; type: 'in' | 'out'; fee: number; round: number }[];
  };
  lastReport?: MatchdayReport;
  seasonHistory: SeasonRecord[];
  /** ISO date of the current point in time. */
  currentDate: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// UI-level shared types
// ─────────────────────────────────────────────────────────────────────────────

export type Screen = 'start' | 'club-select' | 'hub' | 'matchday' | 'match' | 'postmatch' | 'season-end';

export type HubTab =
  | 'dashboard'
  | 'squad'
  | 'tactics'
  | 'fixtures'
  | 'league'
  | 'transfers'
  | 'training'
  | 'inbox';

export interface LeagueRow {
  position: number;
  clubId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
  form: ('W' | 'D' | 'L')[];
}
