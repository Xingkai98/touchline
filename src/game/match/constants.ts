/**
 * Engine-internal tuning constants. Everything that affects realism is here so
 * `scripts/simulate.ts` tuning passes stay honest and readable.
 */
import type {
  FormationSlot,
  Line,
  Mentality,
  PassingStyle,
  Position,
  Pressing,
  Tempo,
  Width,
} from '../types';
import { PITCH } from '../constants';
import type { Role } from './types';

export const MATCH_TICK = 1 / 90;
export const MAX_SUBS = 5;
export const MAX_YELLOWS_PER_TEAM = 4;

/** Ball physics (SI units; m = 0.43 kg, r = 0.11 m). */
export const BALL = {
  radius: 0.11,
  mass: 0.43,
  gravity: 9.81,
  /** 0.5 * rho * Cd * A / m  → a_drag = drag * |v| * v. */
  drag: 0.01326,
  /** Magnus: a = magnus * (omega x v). */
  magnus: 0.0045,
  /** Exponential spin decay per second in flight. */
  spinDecay: 0.34,
  /** Ground bounce restitution and horizontal retention. */
  bounce: 0.58,
  bounceHoriz: 0.82,
  /** Rolling resistance m/s^2. */
  rollRes: 0.65,
  /** Below this |vz| a bouncing ball settles onto the turf. */
  settleVz: 0.55,
  maxSpeed: 42,
} as const;

export const FIELD = {
  halfLength: PITCH.halfLength, // 52.5
  halfWidth: PITCH.halfWidth, // 34
  goalHalf: PITCH.goalWidth / 2, // 3.66
  goalHeight: PITCH.goalHeight, // 2.44
  postRadius: PITCH.postRadius, // 0.06
  penaltyDepth: PITCH.penaltyAreaDepth, // 16.5
  penaltyHalfWidth: PITCH.penaltyAreaWidth / 2, // 20.16
  sixYardDepth: PITCH.sixYardDepth, // 5.5
  sixYardHalfWidth: PITCH.sixYardWidth / 2, // 9.16
  penaltySpot: PITCH.penaltySpot, // 11
  centreCircle: PITCH.centreCircle, // 9.15
} as const;

/** Player locomotion. */
export const LOCO = {
  walkSpeed: 2.1,
  jogBase: 4.35,
  jogPace: 0.008, // 4.6..5.1 m/s
  sprintBase: 6.35,
  sprintPace: 0.022, // 7.0..8.5 m/s
  accelBase: 5.0,
  accelPace: 0.02, // 5.6..6.8 m/s^2
  decel: 9.0,
  turnRate: 7.5, // rad/s (visual facing)
  keeperSprintBase: 5.6,
  keeperPace: 0.014,
  /** Dribbling max speed: base + dribbling/pace bonuses. */
  dribbleBase: 4.35,
  dribbleDribbling: 0.024,
  dribblePace: 0.008,
  /** A tired player loses up to ~24% pace; see staminaSpeedFactor. */
  minStaminaFactor: 0.74,
  minAccelFactor: 0.76,
  /** Below this stamina players stop sprinting. */
  sprintFloor: 8,
  /** Off-ball sprint trigger distance. */
  sprintDistance: 9.5,
  jogDistance: 3.0,
} as const;

/** Stamina economy. Drains are per match second at 100% intensity. */
export const STAMINA = {
  startBase: 88,
  startFitness: 0.3,
  startAttr: 0.16,
  subBase: 86,
  subFitness: 0.25,
  drainSprint: 0.071,
  drainRun: 0.024,
  drainJog: 0.011,
  drainWalk: 0.0025,
  recoverIdle: 0.034,
  recoverWalk: 0.011,
  /** Attr factor = 1.25 - staminaAttr / 160 (0.63..0.94). */
  attrBase: 1.25,
  attrDiv: 160,
  pressFactor: [0.93, 0.97, 1.06, 1.17],
  tempoFactor: [0.95, 1.0, 1.06],
  halftimeRecover: 9,
} as const;

/** Decision / action cadence (in match seconds). */
export const CADENCE = {
  /** AI target refresh interval — must be a multiple of ticks (9 ticks = 0.1 s). */
  aiTicks: 9,
  tackleCheckTicks: 3,
  controlCheckTicks: 1,
  /** Base settle time after receiving a pass before acting. */
  settleMin: 0.08,
  settleMax: 0.22,
  /** Tackle attempt cooldown after a miss / foul. */
  tackleCooldown: 0.9,
  tackleCooldownMin: 0.55,
  slideCooldown: 7.5,
  /** GK holding the ball before distribution. */
  keeperHoldMin: 0.7,
  keeperHoldMax: 1.5,
} as const;

/** Tactical option → numeric scales. */
export const MENTALITY_VALUE: Record<Mentality, number> = {
  defensive: -2,
  cautious: -1,
  balanced: 0,
  positive: 1,
  attacking: 2,
};
export const PRESSING_VALUE: Record<Pressing, number> = { low: 0, mid: 1, high: 2, ultra: 3 };
export const TEMPO_VALUE: Record<Tempo, number> = { slow: -1, normal: 0, fast: 1 };
export const WIDTH_VALUE: Record<Width, number> = { narrow: -1, normal: 0, wide: 1 };
export const LINE_VALUE: Record<Line, number> = { deep: -1, standard: 0, high: 1 };
export const PASSING_VALUE: Record<PassingStyle, number> = { short: -1, mixed: 0, direct: 1 };

/** Role from a formation slot. */
export function roleForSlot(slot: Pick<FormationSlot, 'position' | 'line'>): Role {
  const pos: Position = slot.position;
  switch (pos) {
    case 'GK':
      return 'GK';
    case 'CB':
      return 'CB';
    case 'LB':
    case 'RB':
      return 'FB';
    case 'DM':
      return 'DM';
    case 'CM':
      return 'CM';
    case 'AM':
      return 'AM';
    case 'LW':
    case 'RW':
      return 'W';
    case 'ST':
      return 'ST';
    default:
      return 'CM';
  }
}

/** Role label for formation slot (wing-backs are FBs with a licence to overlap). */
export function isWingBack(slot: Pick<FormationSlot, 'position' | 'line'>): boolean {
  return (slot.position === 'LB' || slot.position === 'RB') && slot.line === 'MID';
}

export const ROLE_GROUP: Record<Role, 'GK' | 'DEF' | 'MID' | 'FWD'> = {
  GK: 'GK',
  CB: 'DEF',
  FB: 'DEF',
  DM: 'MID',
  CM: 'MID',
  AM: 'MID',
  W: 'FWD',
  ST: 'FWD',
};

/** Short-name display length etc. handled by shared `shortName`. */

/** Fixed point constants for shared geometry. */
export const GOAL_HALF = FIELD.goalHalf;
export const GOAL_HEIGHT = FIELD.goalHeight;
