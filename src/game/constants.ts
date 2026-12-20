import type {
  AttrKey,
  FormationId,
  Line,
  Mentality,
  PassingStyle,
  Position,
  PositionGroup,
  Pressing,
  Tempo,
  TrainingFocus,
  TrainingIntensity,
  Width,
} from './types';

// ── Match / pitch dimensions (metres) ────────────────────────────────────────
export const PITCH = {
  length: 105,
  width: 68,
  halfLength: 52.5,
  halfWidth: 34,
  goalWidth: 7.32,
  goalHeight: 2.44,
  goalDepth: 1.8,
  postRadius: 0.06,
  penaltyAreaDepth: 16.5,
  penaltyAreaWidth: 40.32,
  sixYardDepth: 5.5,
  sixYardWidth: 18.32,
  penaltySpot: 11,
  centreCircle: 9.15,
  cornerArc: 1,
} as const;

// ── Attributes ───────────────────────────────────────────────────────────────
export const ATTR_KEYS: AttrKey[] = [
  'pace',
  'shooting',
  'passing',
  'dribbling',
  'defending',
  'physical',
  'stamina',
  'vision',
  'decisions',
  'composure',
  'teamwork',
  'goalkeeping',
  'aggression',
];

export const ATTR_LABELS: Record<AttrKey, string> = {
  pace: '速度',
  shooting: '射门',
  passing: '传球',
  dribbling: '盘带',
  defending: '防守',
  physical: '身体',
  stamina: '体能',
  vision: '视野',
  decisions: '决断',
  composure: '冷静',
  teamwork: '团队',
  goalkeeping: '门将',
  aggression: '侵略性',
};

/** The eight attributes shown on the player radar chart. */
export const RADAR_ATTRS: AttrKey[] = [
  'pace',
  'shooting',
  'passing',
  'dribbling',
  'defending',
  'physical',
  'stamina',
  'vision',
];

export const POSITION_LABELS: Record<Position, string> = {
  GK: '门将',
  CB: '中后卫',
  LB: '左后卫',
  RB: '右后卫',
  DM: '后腰',
  CM: '中场',
  AM: '前腰',
  LW: '左边锋',
  RW: '右边锋',
  ST: '中锋',
};

export const POSITION_GROUP: Record<Position, PositionGroup> = {
  GK: 'GK',
  CB: 'DEF',
  LB: 'DEF',
  RB: 'DEF',
  DM: 'MID',
  CM: 'MID',
  AM: 'MID',
  LW: 'FWD',
  RW: 'FWD',
  ST: 'FWD',
};

export const POSITION_GROUPS: { key: 'ALL' | PositionGroup; label: string }[] = [
  { key: 'ALL', label: '全部' },
  { key: 'GK', label: '门将' },
  { key: 'DEF', label: '后卫' },
  { key: 'MID', label: '中场' },
  { key: 'FWD', label: '前锋' },
];

export const POSITION_ORDER: Position[] = ['GK', 'CB', 'LB', 'RB', 'DM', 'CM', 'AM', 'LW', 'RW', 'ST'];

// ── Tactics ──────────────────────────────────────────────────────────────────
export const MENTALITY_OPTIONS: { value: Mentality; label: string; hint: string }[] = [
  { value: 'defensive', label: '死守', hint: '低位收缩，优先保护禁区' },
  { value: 'cautious', label: '谨慎', hint: '稳守反击，控制风险' },
  { value: 'balanced', label: '均衡', hint: '攻守平衡，灵活应变' },
  { value: 'positive', label: '积极', hint: '主动压上，争取主动' },
  { value: 'attacking', label: '强攻', hint: '全线压上，孤注一掷' },
];

export const PRESSING_OPTIONS: { value: Pressing; label: string; hint: string }[] = [
  { value: 'low', label: '低位', hint: '退守半场，压缩身后空间' },
  { value: 'mid', label: '中位', hint: '中圈附近开始施压' },
  { value: 'high', label: '高位', hint: '丢球后立即反抢' },
  { value: 'ultra', label: '疯抢', hint: '全场紧逼，消耗巨大' },
];

export const TEMPO_OPTIONS: { value: Tempo; label: string; hint: string }[] = [
  { value: 'slow', label: '慢', hint: '耐心倒脚，等待空当' },
  { value: 'normal', label: '中', hint: '节奏适中' },
  { value: 'fast', label: '快', hint: '快速推进，直截了当' },
];

export const WIDTH_OPTIONS: { value: Width; label: string; hint: string }[] = [
  { value: 'narrow', label: '窄', hint: '中路密集，短传渗透' },
  { value: 'normal', label: '标准', hint: '边中结合' },
  { value: 'wide', label: '宽', hint: '拉开宽度，善用边路' },
];

export const LINE_OPTIONS: { value: Line; label: string; hint: string }[] = [
  { value: 'deep', label: '深', hint: '防线靠后，保护身后' },
  { value: 'standard', label: '标准', hint: '常规防线高度' },
  { value: 'high', label: '高', hint: '防线前压，造越位' },
];

export const PASSING_OPTIONS: { value: PassingStyle; label: string; hint: string }[] = [
  { value: 'short', label: '短传', hint: '地面短传，层层推进' },
  { value: 'mixed', label: '混合', hint: '长短结合，随机应变' },
  { value: 'direct', label: '直传', hint: '更直接地寻找身后' },
];

export const DEFAULT_TACTICS = {
  mentality: 'balanced' as Mentality,
  pressing: 'mid' as Pressing,
  tempo: 'normal' as Tempo,
  width: 'normal' as Width,
  line: 'standard' as Line,
  passing: 'mixed' as PassingStyle,
};

export const TACTIC_PRESETS: {
  id: string;
  name: string;
  tagline: string;
  tactics: import('./types').Tactics;
}[] = [
  {
    id: 'high-press',
    name: '高位压迫',
    tagline: '抢回球权，最快速度打身后',
    tactics: { mentality: 'positive', pressing: 'high', tempo: 'fast', width: 'normal', line: 'high', passing: 'mixed' },
  },
  {
    id: 'possession',
    name: '控球渗透',
    tagline: '耐心传导，用宽度撕开防线',
    tactics: { mentality: 'positive', pressing: 'mid', tempo: 'slow', width: 'wide', line: 'standard', passing: 'short' },
  },
  {
    id: 'counter',
    name: '稳守反击',
    tagline: '低位落位，一击致命',
    tactics: { mentality: 'cautious', pressing: 'low', tempo: 'fast', width: 'normal', line: 'deep', passing: 'direct' },
  },
  {
    id: 'park-bus',
    name: '铁桶阵',
    tagline: '把空间全部关死，带走一分',
    tactics: { mentality: 'defensive', pressing: 'low', tempo: 'slow', width: 'narrow', line: 'deep', passing: 'direct' },
  },
  {
    id: 'all-out',
    name: '全线压上',
    tagline: '最后十分钟，所有人向前',
    tactics: { mentality: 'attacking', pressing: 'ultra', tempo: 'fast', width: 'wide', line: 'high', passing: 'direct' },
  },
];

// ── Training ─────────────────────────────────────────────────────────────────
export const TRAINING_FOCUS_OPTIONS: {
  value: TrainingFocus;
  label: string;
  english: string;
  desc: string;
  attrs: AttrKey[];
}[] = [
  { value: 'balanced', label: '均衡训练', english: 'BALANCED', desc: '维持整体状态，小幅提升多项能力。', attrs: ['passing', 'decisions', 'stamina'] },
  { value: 'attack', label: '进攻演练', english: 'ATTACK', desc: '射门、跑位与最后一传。', attrs: ['shooting', 'dribbling', 'composure'] },
  { value: 'defence', label: '防守组织', english: 'DEFENCE', desc: '站位、抢断与整体协防。', attrs: ['defending', 'decisions', 'physical'] },
  { value: 'possession', label: '控球传导', english: 'POSSESSION', desc: '传接球、视野与无球移动。', attrs: ['passing', 'vision', 'dribbling'] },
  { value: 'fitness', label: '体能强化', english: 'FITNESS', desc: '提升体能与冲刺能力，消耗较大。', attrs: ['stamina', 'pace', 'physical'] },
  { value: 'setpieces', label: '定位球专项', english: 'SET PIECES', desc: '角球、任意球与点球。', attrs: ['shooting', 'passing', 'composure'] },
  { value: 'recovery', label: '恢复调整', english: 'RECOVERY', desc: '恢复体能、缓解疲劳，几乎不涨能力。', attrs: [] },
];

export const TRAINING_INTENSITY_OPTIONS: {
  value: TrainingIntensity;
  label: string;
  desc: string;
  growth: number;
  fatigue: number;
  knockRisk: number;
}[] = [
  { value: 'light', label: '轻量', desc: '以恢复为主，受伤风险最低。', growth: 0.6, fatigue: -4, knockRisk: 0.015 },
  { value: 'normal', label: '标准', desc: '常规训练强度。', growth: 1, fatigue: 0, knockRisk: 0.035 },
  { value: 'intense', label: '高强度', desc: '成长更快，但疲劳与伤病风险上升。', growth: 1.55, fatigue: 5, knockRisk: 0.08 },
];

export const TRAINING_FOCUS_LABELS: Record<TrainingFocus, string> = Object.fromEntries(
  TRAINING_FOCUS_OPTIONS.map((o) => [o.value, o.label]),
) as Record<TrainingFocus, string>;

export const TRAINING_INTENSITY_LABELS: Record<TrainingIntensity, string> = Object.fromEntries(
  TRAINING_INTENSITY_OPTIONS.map((o) => [o.value, o.label]),
) as Record<TrainingIntensity, string>;

export const FORMATION_IDS: FormationId[] = ['4-3-3', '4-2-3-1', '4-4-2', '3-5-2', '5-3-2', '4-1-4-1'];

export const TOTAL_ROUNDS = 22;
export const BENCH_SIZE = 7;
export const MAX_SUBS = 5;
export const SQUAD_MIN = 16;
export const SQUAD_MAX = 26;
export const FREE_AGENT_CLUB_ID = 'free';

/**
 * Match seconds simulated per real second at 1× speed. Must stay 1: the
 * engine's units are real seconds (m/s movement, 1/90 s physics ticks), so
 * "1×" is real time. Faster playback lives in the speed multiplier only.
 */
export const MATCH_CLOCK_SCALE = 1;
/** Fixed simulation tick (match seconds). */
export const MATCH_TICK = 1 / 90;
