/**
 * TOUCHLINE — Chinese match commentary.
 *
 * Pure TypeScript (no DOM, no React, no Three) so it can be reused by:
 *  - the live MatchScreen / HUD feed (incremental by event id),
 *  - the PostMatch screen (`buildMatchTimeline`),
 *  - tests / engine tooling.
 *
 * Design notes:
 *  - Every `MatchEventType` has a dedicated, safe branch. Unknown/malformed
 *    events still produce a generic line and never leak "undefined".
 *  - Templates are chosen deterministically from the event id, so a match
 *    replay always reads the same.
 *  - `detail` keys are read defensively (several aliases) because the engine
 *    owns the detail payload; missing detail simply falls back to safe copy.
 *  - Tiers drive the live feed: `major` (goals, cards, penalties, whistle),
 *    `normal` (chances, saves, fouls, corners, offsides, subs, tackles),
 *    `minor` (throw-ins, goal kicks — hidden from the live feed by default).
 */
import type {
  Club,
  GoalRecord,
  MatchEvent,
  MatchEventType,
  MatchResult,
  Mentality,
  PassingStyle,
  Player,
  Pressing,
  TeamSide,
  Tempo,
} from './types';
import { formatEventMinute } from './format';

// ─────────────────────────────────────────────────────────────────────────────
// Public types
// ─────────────────────────────────────────────────────────────────────────────

export type CommentaryTone =
  | 'neutral'
  | 'goal'
  | 'chance'
  | 'save'
  | 'card'
  | 'danger'
  | 'whistle'
  | 'info'
  | 'sub'
  | 'tackle';

export type CommentaryTier = 'major' | 'normal' | 'minor';

export type CommentaryIcon =
  | 'kickoff'
  | 'goal'
  | 'ball'
  | 'save'
  | 'block'
  | 'post'
  | 'card'
  | 'red'
  | 'whistle'
  | 'sub'
  | 'corner'
  | 'throw'
  | 'goalkick'
  | 'offside'
  | 'tackle'
  | 'penalty'
  | 'tactics'
  | 'intro';

export interface CommentaryLine {
  /** Stable id (`ev-12`, `intro`, `system-3`). */
  id: string;
  /** Engine event id, or null for intro/system lines. */
  eventId: number | null;
  /** Ordering key: event lines use event id; system lines use a small offset. */
  order: number;
  minute: number;
  stoppage?: number;
  /** Compact timestamp chip, e.g. "34'", "45+2'", "开场". */
  minuteLabel: string;
  type: MatchEventType | 'system' | 'intro';
  tier: CommentaryTier;
  tone: CommentaryTone;
  icon: CommentaryIcon;
  /** Short Chinese tag, e.g. 进球 / 黄牌 / 换人. */
  tag: string;
  /** Full Chinese commentary text. */
  text: string;
  team?: TeamSide;
  playerName?: string;
  /** Score after this event (for goals / whistles / timeline). */
  score?: { home: number; away: number };
  /** True for lines the live feed should never hide (goals, cards, whistle). */
  featured?: boolean;
}

export type CommentaryClub = Pick<Club, 'name' | 'shortName' | 'code'> & Partial<Pick<Club, 'stadium' | 'colors'>>;

export interface CommentaryContext {
  homeClub: CommentaryClub;
  awayClub: CommentaryClub;
  userSide?: TeamSide;
  /** Round number, used by the pre-match intro line. */
  round?: number;
  /** Optional final/current result (for PostMatch reuse). */
  result?: MatchResult;
  /** Optional player lookup so malformed events can still resolve a name. */
  players?: Record<string, Player>;
}

export interface TimelineOptions {
  /**
   * 'key' (default): goals, cards, penalties, half-time & full-time + kickoff.
   * 'full': every non-minor line (chances, saves, fouls, corners, subs, ...).
   */
  mode?: 'key' | 'full';
  /** Include throw-ins / goal kicks (only meaningful with mode 'full'). */
  includeMinor?: boolean;
  /** Prepend the pre-match intro line. */
  includeIntro?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Detail accessors — tolerant of several engine naming conventions
// ─────────────────────────────────────────────────────────────────────────────

type DetailValue = string | number | boolean | null | undefined;

function rawDetail(ev: MatchEvent, keys: string[]): DetailValue {
  const d = ev.detail;
  if (!d) return undefined;
  for (const k of keys) {
    const v = d[k];
    if (v !== undefined && v !== null) return v;
  }
  return undefined;
}

function dStr(ev: MatchEvent, keys: string[]): string | undefined {
  const v = rawDetail(ev, keys);
  if (typeof v === 'string' && v.trim() !== '') return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return undefined;
}

function dBool(ev: MatchEvent, keys: string[]): boolean {
  const v = rawDetail(ev, keys);
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'yes';
}

function dNum(ev: MatchEvent, keys: string[]): number | undefined {
  const v = rawDetail(ev, keys);
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number.parseFloat(v.replace(/[^\d.+-]/g, ''));
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

const isPenalty = (ev: MatchEvent): boolean =>
  dBool(ev, ['penalty', 'isPenalty', 'is_penalty', 'spotKick', 'spot_kick']) ||
  ['penalty', 'penalty_kick', 'spot'].includes((dStr(ev, ['goalType', 'goal_type', 'type', 'kind']) ?? '').toLowerCase());

const isOwnGoal = (ev: MatchEvent): boolean =>
  dBool(ev, ['ownGoal', 'own_goal', 'own']) ||
  ['own_goal', 'owngoal', 'own'].includes((dStr(ev, ['goalType', 'goal_type', 'type', 'kind']) ?? '').toLowerCase());

const isWoodwork = (ev: MatchEvent): 'post' | 'bar' | 'frame' | null => {
  const raw = rawDetail(ev, ['woodwork', 'hitWoodwork', 'hit_woodwork', 'woodworkType', 'post', 'bar', 'frame']);
  if (raw === undefined || raw === null || raw === false || raw === 0 || raw === '0' || raw === 'false') return null;
  const s = String(raw).toLowerCase();
  if (s === 'post' || s === 'left_post' || s === 'right_post' || s === 'upright') return 'post';
  if (s === 'bar' || s === 'crossbar' || s === 'cross_bar') return 'bar';
  // Engine currently sends `{ woodwork: true }` without specifying post vs bar.
  return 'frame';
};

const isSecondYellow = (ev: MatchEvent): boolean =>
  dBool(ev, ['secondYellow', 'second_yellow', 'second', 'twoYellow', 'two_yellow']);

const bodyPart = (ev: MatchEvent): string => {
  // Engine flags: { header?: true, freeKick?: true } on goal / shot / shot_missed.
  if (dBool(ev, ['header', 'isHeader', 'is_header'])) return 'head';
  if (dBool(ev, ['freeKick', 'free_kick', 'freekick', 'isFreeKick'])) return 'free_kick';
  const raw = (dStr(ev, ['bodyPart', 'body_part', 'body', 'part', 'finish', 'shotType', 'shot_type', 'how']) ?? '').toLowerCase();
  if (!raw) return '';
  if (raw.includes('head')) return 'head';
  if (raw.includes('volley')) return 'volley';
  if (raw.includes('free')) return 'free_kick';
  if (raw.includes('long') || raw.includes('outside') || raw.includes('range')) return 'long';
  if (raw.includes('pen')) return 'penalty';
  if (raw.includes('left_foot') || raw.includes('right_foot') || raw.includes('foot')) return 'foot';
  if (raw.includes('tap')) return 'tap';
  if (raw.includes('header')) return 'head';
  return '';
};

function distanceOf(ev: MatchEvent): number | undefined {
  const d = dNum(ev, ['distance', 'dist', 'metres', 'meters', 'range']);
  if (d === undefined) return undefined;
  return d >= 0 && d <= 120 ? d : undefined;
}

// ─────────────────────────────────────────────────────────────────────────────
// Small utilities
// ─────────────────────────────────────────────────────────────────────────────

const CN_NUM = ['零', '一', '两', '三', '四', '五', '六', '七', '八', '九', '十'];

function cnCount(n: number): string {
  if (n >= 0 && n < CN_NUM.length) return CN_NUM[n]!;
  return String(n);
}

/** Deterministic template pick. */
function pick<T>(arr: readonly T[], seed: number): T {
  const i = Math.abs(Math.trunc(seed)) % arr.length;
  return arr[i] as T;
}

function seedOf(ev: MatchEvent, salt = 0): number {
  let h = (ev.id + 1) * 2654435761 + salt * 40503 + ev.type.length * 97;
  h = (h ^ (h >>> 13)) >>> 0;
  return h;
}

function teamNameOf(ctx: CommentaryContext, side: TeamSide | undefined): string {
  if (side === 'away') return ctx.awayClub.shortName || ctx.awayClub.name || '客队';
  return ctx.homeClub.shortName || ctx.homeClub.name || '主队';
}

function sideName(ctx: CommentaryContext, side: TeamSide): string {
  return teamNameOf(ctx, side);
}

function otherSide(side: TeamSide): TeamSide {
  return side === 'home' ? 'away' : 'home';
}

function resolveName(
  ctx: CommentaryContext,
  name: string | undefined,
  id: string | undefined,
  fallback: string,
): string {
  if (name && name.trim()) return name.trim();
  if (id && ctx.players?.[id]?.name) return ctx.players[id]!.name;
  return fallback;
}

function primaryName(ev: MatchEvent, ctx: CommentaryContext, fallback = '球员'): string {
  return resolveName(ctx, ev.playerName, ev.playerId, fallback);
}

function secondaryName(ev: MatchEvent, ctx: CommentaryContext, fallback = ''): string {
  return resolveName(ctx, ev.secondaryPlayerName, ev.secondaryPlayerId, fallback);
}

/** "第 34 分钟" / "第 45+2 分钟". */
function minutePhrase(ev: MatchEvent): string {
  const base = Math.max(1, Math.round(ev.minute || 0));
  if (ev.stoppage && ev.stoppage > 0) return `第 ${base}+${ev.stoppage} 分钟`;
  return `第 ${base} 分钟`;
}

function chipLabel(ev: MatchEvent): string {
  if (ev.type === 'kickoff') {
    const half = dNum(ev, ['half']);
    if (half === 1 || (half === undefined && (ev.minute ?? 0) <= 1)) return '开场';
    return formatEventMinute(ev);
  }
  if (ev.type === 'half_time') return ev.stoppage ? `${ev.minute}+${ev.stoppage}'` : `${ev.minute}'`;
  if (ev.type === 'full_time') return ev.stoppage ? `${ev.minute}+${ev.stoppage}'` : `${ev.minute}'`;
  if ((ev.minute ?? 0) <= 0) return '开场';
  return formatEventMinute(ev);
}

function scoreSegment(ctx: CommentaryContext, score: { home: number; away: number }): string {
  return `${ctx.homeClub.shortName || ctx.homeClub.name} ${score.home}-${score.away} ${ctx.awayClub.shortName || ctx.awayClub.name}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Shot / finish vocabulary
// ─────────────────────────────────────────────────────────────────────────────

const FINISH_DEFAULT = [
  '禁区弧顶兜射远角破门',
  '禁区内冷静推射得手',
  '小角度爆射近角入网',
  '一脚低射洞穿球门',
  '抢点垫射破门',
  '禁区内扣过防守，推射远角得手',
  '迎球怒射，皮球应声入网',
] as const;

const FINISH_HEAD = [
  '高高跃起头槌破门',
  '力压防守球员头球建功',
  '抢点头球攻门得手',
  '前点甩头攻门，皮球钻入远角',
] as const;

const FINISH_LONG = [
  '禁区外突施冷箭，皮球直挂死角',
  '距离球门三十米开外起脚，皮球如炮弹般飞入网窝',
  '外围一脚世界波，皮球擦着横梁下沿入网',
] as const;

const FINISH_CLOSE = [
  '门前抢点得手',
  '近距离推射破门',
  '小禁区内捅射入网',
] as const;

const FINISH_FOOT = [
  '禁区内一脚抽射破门',
  '冷静推射远角得手',
  '晃开角度后低射入网',
  '迎球推射，皮球贴着草皮钻入死角',
] as const;

function finishPhrase(ev: MatchEvent): string {
  const seed = seedOf(ev, 3);
  if (isPenalty(ev)) return '主罚点球一蹴而就';
  const part = bodyPart(ev);
  const dist = distanceOf(ev);
  if (part === 'head') return pick(FINISH_HEAD, seed);
  if (part === 'volley') return pick(['凌空抽射破门', '侧身凌空扫射入网', '不停球凌空垫射得手'], seed);
  if (part === 'free_kick') return pick(['任意球直接破门，皮球绕过人墙钻入死角', '主罚任意球划出弧线，直挂球门右上角'], seed);
  if (part === 'long') return pick(FINISH_LONG, seed);
  if (part === 'tap') return pick(FINISH_CLOSE, seed);
  if (part === 'foot') return pick(FINISH_FOOT, seed);
  if (dist !== undefined) {
    if (dist >= 25) return pick(FINISH_LONG, seed);
    if (dist <= 7) return pick(FINISH_CLOSE, seed);
  }
  return pick(FINISH_DEFAULT, seed);
}

function shotNoun(ev: MatchEvent): string {
  const part = bodyPart(ev);
  const dist = distanceOf(ev);
  if (isPenalty(ev)) return '点球';
  if (part === 'head') return '头球攻门';
  if (part === 'volley') return '凌空抽射';
  if (part === 'free_kick') return '任意球';
  if (part === 'long' || (dist !== undefined && dist >= 25)) return '远射';
  if (dist !== undefined && dist <= 8) return '近距离射门';
  return pick(['劲射', '抽射', '推射', '低射'], seedOf(ev, 11));
}

const SAVE_VERB_CATCH = ['稳稳没收', '从容抱住', '将球收入怀中'] as const;
const SAVE_VERB_PARRY = ['双掌扑出', '倒地扑出', '奋力挡出'] as const;
const SAVE_VERB_TIP = ['指尖托出横梁', '单掌托出底线', '飞身托出横梁'] as const;
const SAVE_VERB_PUNCH = ['单拳击出', '出击双拳解围'] as const;
const SAVE_VERB_DEFAULT = ['飞身扑出', '神勇化解', '侧身扑出'] as const;

function saveVerb(ev: MatchEvent): string {
  const raw = (dStr(ev, ['saveType', 'save_type', 'save', 'type', 'kind']) ?? '').toLowerCase();
  const seed = seedOf(ev, 7);
  // Engine flag: { parry?: true } — otherwise the keeper gathers / saves cleanly.
  if (dBool(ev, ['parry', 'parried', 'isParry'])) {
    return pick(SAVE_VERB_PARRY, seed);
  }
  if (raw.includes('catch') || raw.includes('hold') || raw.includes('gather')) return pick(SAVE_VERB_CATCH, seed);
  if (raw.includes('tip') || raw.includes('fingertip') || raw.includes('over')) return pick(SAVE_VERB_TIP, seed);
  if (raw.includes('punch')) return pick(SAVE_VERB_PUNCH, seed);
  if (raw.includes('parry') || raw.includes('push') || raw.includes('palms')) return pick(SAVE_VERB_PARRY, seed);
  return pick(SAVE_VERB_DEFAULT, seed);
}

// ─────────────────────────────────────────────────────────────────────────────
// Goal state copy
// ─────────────────────────────────────────────────────────────────────────────

type GoalState = 'lead' | 'equalise' | 'extend' | 'comeback' | 'consolation';

function goalState(before: { home: number; away: number }, after: { home: number; away: number }, side: TeamSide): GoalState {
  const b = before[side];
  const o = before[otherSide(side)];
  const a = after[side];
  const oa = after[otherSide(side)];
  if (a === oa) return 'equalise';
  if (a > oa) {
    if (b < o) return 'comeback';
    if (b === o) return 'lead';
    return 'extend';
  }
  return 'consolation';
}

function goalStateText(state: GoalState): string {
  switch (state) {
    case 'equalise':
      return '扳平比分';
    case 'comeback':
      return '完成反超';
    case 'lead':
      return '取得领先';
    case 'extend':
      return '扩大领先优势';
    case 'consolation':
      return '扳回一城';
  }
}

function goalStateClause(state: GoalState): string {
  // The score segment already names both sides, so the state clause stays short:
  // "上海远洋 1-0 南京金陵，取得领先！"
  return goalStateText(state);
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-event line builders
// ─────────────────────────────────────────────────────────────────────────────

interface BuildState {
  homeGoals: number;
  awayGoals: number;
  kickoffs: number;
  /** Result of the last goal event, so a `half_time`/`full_time` shortly after it can mention the scorer. */
  lastGoal: GoalRecord | null;
}

function baseLine(ev: MatchEvent, ctx: CommentaryContext, score: { home: number; away: number }): Omit<CommentaryLine, 'type' | 'tier' | 'tone' | 'icon' | 'tag' | 'text'> {
  return {
    id: `ev-${ev.id}`,
    eventId: ev.id,
    order: ev.id,
    minute: ev.minute,
    stoppage: ev.stoppage,
    minuteLabel: chipLabel(ev),
    team: ev.team,
    playerName: ev.playerName,
    score: { ...score },
  };
}

function buildKickoff(
  ev: MatchEvent,
  ctx: CommentaryContext,
  state: BuildState,
  score: { home: number; away: number },
): CommentaryLine {
  const isSecond = state.kickoffs > 1 || (ev.minute ?? 0) >= 45 || dNum(ev, ['half']) === 2;
  const side: TeamSide = ev.team ?? (isSecond ? 'away' : 'home');
  const team = sideName(ctx, side);
  const home = ctx.homeClub.shortName || ctx.homeClub.name;
  const away = ctx.awayClub.shortName || ctx.awayClub.name;
  const text = isSecond
    ? pick(
        [
          `易边再战！${team} 中圈开球，下半场比赛开始。`,
          `下半场开始！双方交换场地，${team} 负责开球。`,
          `易边再战，${home} 与 ${away} 的较量进入下半场，${team} 率先开球。`,
        ],
        seedOf(ev, 5),
      )
    : pick(
        [
          `主裁判一声哨响，${home} 对阵 ${away} 的比赛正式打响！${team} 率先开球。`,
          `比赛开始！${home} 与 ${away} 展开较量，${team} 率先将球开出。`,
          `好戏开场！${home} 主场迎战 ${away}，${team} 率先开球。`,
        ],
        seedOf(ev, 5),
      );
  return {
    ...baseLine(ev, ctx, score),
    type: 'kickoff',
    tier: 'major',
    tone: 'whistle',
    icon: 'kickoff',
    tag: isSecond ? '下半场' : '开球',
    text,
    team: side,
    featured: true,
  };
}

function buildGoal(
  ev: MatchEvent,
  ctx: CommentaryContext,
  state: BuildState,
  before: { home: number; away: number },
  after: { home: number; away: number },
): CommentaryLine {
  const side: TeamSide = ev.team === 'away' ? 'away' : 'home';
  const home = ctx.homeClub.shortName || ctx.homeClub.name;
  const away = ctx.awayClub.shortName || ctx.awayClub.name;
  const team = sideName(ctx, side);
  const concededSide = otherSide(side);
  const stateKey = goalState(before, after, side);
  const scoreSeg = `${home} ${after.home}-${after.away} ${away}`;
  const player = primaryName(ev, ctx, '球员');
  const assist =
    secondaryName(ev, ctx) ||
    dStr(ev, ['assistName', 'assist_name', 'assist', 'assistedBy', 'assisted_by']) ||
    (dStr(ev, ['assistPlayerName']) ?? '');
  const minute = minutePhrase(ev);
  const own = isOwnGoal(ev);
  const penalty = isPenalty(ev);

  let text: string;
  if (own) {
    const stateClause = goalStateClause(stateKey);
    text = pick(
      [
        `${minute}，${player} 在防守中不慎自摆乌龙！${scoreSeg}，${stateClause}！`,
        `${minute}，${player} 解围失误将球碰入自家球门！${scoreSeg}，${stateClause}！`,
      ],
      seedOf(ev, 9),
    );
  } else {
    const finish = finishPhrase(ev);
    const stateClause = goalStateClause(stateKey);
    let assistClause = '';
    if (assist) {
      assistClause = pick(
        [`${assist} 送出助攻，`, `${assist} 妙传撕开防线，`, `${assist} 的传球恰到好处，`],
        seedOf(ev, 13),
      );
    }
    if (penalty) {
      text = pick(
        [
          `${minute}，${player} 站上十二码点，一蹴而就！${scoreSeg}，${stateClause}！`,
          `${minute}，${player} 主罚点球命中，骗过门将稳稳罚进！${scoreSeg}，${stateClause}！`,
        ],
        seedOf(ev, 15),
      );
    } else {
      text = `${minute}，${assistClause}${player}${finish}！${scoreSeg}，${stateClause}！`;
    }
  }

  state.lastGoal = {
    team: side,
    playerId: ev.playerId ?? '',
    playerName: player,
    minute: ev.minute,
    stoppage: ev.stoppage,
    assistPlayerId: ev.secondaryPlayerId,
    assistPlayerName: assist || undefined,
    ownGoal: own || undefined,
    penalty: penalty || undefined,
  };

  return {
    ...baseLine(ev, ctx, after),
    type: 'goal',
    tier: 'major',
    tone: 'goal',
    icon: 'goal',
    tag: '进球',
    text,
    team: side,
    playerName: player,
    featured: true,
  };
}

function buildShot(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
  superseded: boolean,
): CommentaryLine | null {
  if (superseded) return null;
  const player = primaryName(ev, ctx, '球员');
  const team = teamNameOf(ctx, ev.team);
  const minute = minutePhrase(ev);
  const noun = shotNoun(ev);
  const dist = distanceOf(ev);
  const distClause = dist !== undefined && dist >= 18 ? `在 ${Math.round(dist)} 米外` : '';
  const xg = dNum(ev, ['xg', 'xG', 'expectedGoals']);
  const text = pick(
    [
      `${minute}，${player}${distClause}起脚${noun === '远射' ? '远射' : '攻门'}，${team} 的进攻来了！`,
      `${minute}，${player}${distClause}尝试一脚${noun}，皮球直奔球门而去。`,
      `${minute}，${team} 打出配合，${player}${distClause}起脚${noun}！`,
      `${minute}，${player} 在禁区前沿得球，果断起脚${noun}！`,
    ],
    seedOf(ev, 21),
  );
  return {
    ...baseLine(ev, ctx, score),
    type: 'shot',
    tier: 'normal',
    tone: 'chance',
    icon: 'ball',
    tag: '射门',
    text,
    team: ev.team,
    playerName: player,
    featured: false,
  };
}

function buildSave(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  const keeper = primaryName(ev, ctx, '门将');
  const shooter = secondaryName(ev, ctx, '');
  const keeperTeam = ev.team ? sideName(ctx, ev.team) : teamNameOf(ctx, undefined);
  const minute = minutePhrase(ev);
  const penalty = isPenalty(ev);
  let text: string;
  if (penalty) {
    text = shooter
      ? `${minute}，${keeper} 判断准确，将 ${shooter} 主罚的点球扑出！${keeperTeam} 逃过一劫！`
      : `${minute}，${keeper} 神勇扑出点球！${keeperTeam} 逃过一劫！`;
  } else {
    const verb = saveVerb(ev);
    const noun = shotNoun(ev);
    if (shooter) {
      text = pick(
        [
          `${minute}，${shooter} 的${noun}被 ${keeper} ${verb}！${keeperTeam} 门将力保球门不失。`,
          `${minute}，${shooter} 起脚${noun}，${keeper} ${verb}，化解险情！`,
          `${minute}，${shooter} 的${noun}势大力沉，${keeper} 反应神速，${verb}！`,
        ],
        seedOf(ev, 23),
      );
    } else {
      text = `${minute}，${keeperTeam} 门将 ${keeper} ${verb}，化解了对方的射门。`;
    }
  }
  return {
    ...baseLine(ev, ctx, score),
    type: 'save',
    tier: 'normal',
    tone: 'save',
    icon: 'save',
    tag: '扑救',
    text,
    team: ev.team,
    playerName: keeper,
    featured: false,
  };
}

function buildShotMissed(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  const player = primaryName(ev, ctx, '球员');
  const team = teamNameOf(ctx, ev.team);
  const minute = minutePhrase(ev);
  const wood = isWoodwork(ev);
  const penalty = isPenalty(ev);
  const dist = distanceOf(ev);
  const distClause = dist !== undefined && dist >= 20 ? `在 ${Math.round(dist)} 米外` : '';
  let text: string;
  let icon: CommentaryIcon = 'ball';
  let tone: CommentaryTone = 'chance';
  if (wood) {
    icon = 'post';
    const frame = wood === 'bar' ? '横梁' : wood === 'post' ? '立柱' : '门框';
    text = pick(
      [
        `${minute}，${player}${distClause}起脚${shotNoun(ev)}，皮球狠狠砸在${frame}上弹出！${team} 距离破门只差几厘米！`,
        `${minute}，${player} 的${shotNoun(ev)}击中${frame}弹出！${team} 与进球擦肩而过，门框拒绝了这次射门！`,
        `${minute}，差之毫厘！${player}${distClause}的${shotNoun(ev)}打在${frame}上，${team} 错失良机。`,
      ],
      seedOf(ev, 31),
    );
    tone = 'danger';
  } else if (penalty) {
    icon = 'penalty';
    text = pick(
      [
        `${minute}，点球罚失！${player} 主罚的点球偏出球门，${team} 错失扩大比分的良机。`,
        `${minute}，${player} 站上十二码点，可惜推射偏出立柱！${team} 与进球失之交臂。`,
      ],
      seedOf(ev, 33),
    );
    tone = 'danger';
  } else {
    const miss = pick(['偏出球门', '高出横梁', '擦着立柱出了底线', '稍稍偏出远角'], seedOf(ev, 35));
    text = pick(
      [
        `${minute}，${player}${distClause}起脚${shotNoun(ev)}，皮球${miss}，${team} 无功而返。`,
        `${minute}，${player} 的${shotNoun(ev)}${miss}！${team} 的进攻差了一点准星。`,
        `${minute}，${player}${distClause}尝试${shotNoun(ev)}，皮球${miss}。`,
      ],
      seedOf(ev, 37),
    );
  }
  return {
    ...baseLine(ev, ctx, score),
    type: 'shot_missed',
    tier: 'normal',
    tone,
    icon,
    tag: wood ? '中框' : penalty ? '点球' : '射偏',
    text,
    team: ev.team,
    playerName: player,
    featured: Boolean(wood) || penalty,
  };
}

function buildShotBlocked(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  // Actor convention: primary = blocker, secondary = shooter.
  const primary = primaryName(ev, ctx, '防守球员');
  const secondary = secondaryName(ev, ctx, '');
  const minute = minutePhrase(ev);
  let text: string;
  if (secondary) {
    text = pick(
      [
        `${minute}，${secondary} 的${shotNoun(ev)}被 ${primary} 用身体挡出！这次封堵价值连城。`,
        `${minute}，${secondary} 起脚${shotNoun(ev)}，${primary} 舍身封堵，将球挡出危险区域！`,
        `${minute}，${primary} 及时出现在射门线路上，封堵了 ${secondary} 的${shotNoun(ev)}！`,
      ],
      seedOf(ev, 41),
    );
  } else {
    text = `${minute}，${primary} 封堵了对方的一脚射门，防守端立下一功。`;
  }
  return {
    ...baseLine(ev, ctx, score),
    type: 'shot_blocked',
    tier: 'normal',
    tone: 'save',
    icon: 'block',
    tag: '封堵',
    text,
    team: ev.team,
    playerName: primary,
    featured: false,
  };
}

// Foul / card reasons. Values are written to slot into "因…" and "…放倒":
// engine reasons are tackle | slide | tactical (fouls), foul | tactical (yellows),
// second_yellow | serious_foul | dogso (reds).
const REASON_MAP: Record<string, string> = {
  trip: '绊人',
  tripping: '绊人',
  push: '推人',
  pushing: '推人',
  shirt: '拉拽球衣',
  holding: '拉拽',
  pull: '拉拽',
  tackle: '铲球',
  slide: '滑铲',
  late: '动作迟缓',
  tactical: '战术犯规',
  professional: '战术犯规',
  dangerous: '危险动作',
  reckless: '危险动作',
  dissent: '对判罚表示不满',
  time: '拖延时间',
  timewasting: '拖延时间',
  handball: '手球',
  elbow: '肘击',
  stamp: '踩踏',
  foul: '犯规',
  serious_foul: '严重犯规',
  dogso: '破坏明显得分机会',
  second_yellow: '两黄变一红',
};

function reasonOf(ev: MatchEvent): string {
  const raw = (dStr(ev, ['reason', 'foulType', 'foul_type', 'type', 'kind']) ?? '').toLowerCase();
  if (!raw) return '';
  if (REASON_MAP[raw]) return REASON_MAP[raw]!;
  for (const k of Object.keys(REASON_MAP)) {
    if (raw.includes(k)) return REASON_MAP[k]!;
  }
  if (/[\u4e00-\u9fa5]/.test(raw)) return raw;
  return '';
}

function buildFoul(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  const offender = primaryName(ev, ctx, '防守球员');
  const victim = secondaryName(ev, ctx, '');
  const team = teamNameOf(ctx, ev.team);
  const minute = minutePhrase(ev);
  const reason = reasonOf(ev);
  const inBox = dBool(ev, ['penalty']);
  let text: string;
  if (inBox && victim) {
    text = `${minute}，禁区内犯规！${offender} 放倒 ${victim}，主裁判果断鸣哨。`;
  } else if (victim && reason === '战术犯规') {
    text = pick(
      [
        `${minute}，${offender} 战术犯规拉倒 ${victim}，主裁判鸣哨判罚任意球。`,
        `${minute}，${offender} 用战术犯规阻止了 ${victim} 的推进，主裁判鸣哨。`,
      ],
      seedOf(ev, 43),
    );
  } else if (victim && reason && reason !== '犯规') {
    text = pick(
      [
        `${minute}，${offender} ${reason}放倒 ${victim}，主裁判鸣哨判罚任意球。`,
        `${minute}，${victim} 被 ${offender} ${reason}放倒，主裁判果断鸣哨，${team} 被判犯规。`,
        `${minute}，${offender} 在防守中${reason}放倒 ${victim}，主裁判鸣哨。`,
      ],
      seedOf(ev, 44),
    );
  } else if (victim) {
    text = pick(
      [
        `${minute}，${offender} 放倒 ${victim}，主裁判鸣哨判罚任意球。`,
        `${minute}，${offender} 对 ${victim} 犯规，${team} 被判任意球。`,
        `${minute}，${victim} 被 ${offender} 侵犯，主裁判果断鸣哨。`,
      ],
      seedOf(ev, 45),
    );
  } else {
    text = `${minute}，${offender}${reason && reason !== '犯规' ? `因${reason}` : ''}犯规，主裁判鸣哨判罚任意球。`;
  }
  return {
    ...baseLine(ev, ctx, score),
    type: 'foul',
    tier: 'normal',
    tone: 'whistle',
    icon: 'whistle',
    tag: '犯规',
    text,
    team: ev.team,
    playerName: offender,
    featured: false,
  };
}

function buildYellow(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  const player = primaryName(ev, ctx, '球员');
  const team = teamNameOf(ctx, ev.team);
  const minute = minutePhrase(ev);
  const rawReason = reasonOf(ev);
  const reason = rawReason && rawReason !== '犯规' ? rawReason : '';
  const second = isSecondYellow(ev);
  let text: string;
  if (second) {
    text = `${minute}，${team} 的 ${player} 吃到第二张黄牌！两黄变一红，他即将被罚下场。`;
  } else if (reason) {
    text = pick(
      [
        `${minute}，${team} 的 ${player} 因${reason}吃到一张黄牌，主裁判对其提出警告。`,
        `${minute}，黄牌！${player} 因${reason}被主裁判出示黄牌，${team} 需注意防守动作。`,
      ],
      seedOf(ev, 47),
    );
  } else {
    text = pick(
      [
        `${minute}，${team} 的 ${player} 吃到一张黄牌，主裁判对其犯规行为提出警告。`,
        `${minute}，黄牌！${player} 防守动作过大，被主裁判记名警告。`,
      ],
      seedOf(ev, 49),
    );
  }
  return {
    ...baseLine(ev, ctx, score),
    type: 'yellow_card',
    tier: 'major',
    tone: 'card',
    icon: 'card',
    tag: '黄牌',
    text,
    team: ev.team,
    playerName: player,
    featured: true,
  };
}

function buildRed(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  const player = primaryName(ev, ctx, '球员');
  const team = teamNameOf(ctx, ev.team);
  const minute = minutePhrase(ev);
  const second = isSecondYellow(ev);
  const reason = reasonOf(ev);
  let text: string;
  if (second) {
    text = pick(
      [
        `${minute}，两黄变一红！${team} 的 ${player} 被罚下场，${team} 只能十人应战。`,
        `${minute}，第二张黄牌！${player} 两黄变一红离场，${team} 少打一人。`,
      ],
      seedOf(ev, 51),
    );
  } else if (reason && (reason.includes('战术') || reason.includes('明显') || reason.includes('破坏'))) {
    text = `${minute}，红牌！${player} 因${reason}被主裁判直接罚下，${team} 陷入人数劣势。`;
  } else {
    text = pick(
      [
        `${minute}，红牌！${team} 的 ${player} 被主裁判直接出示红牌罚下，${team} 只能十人应战。`,
        `${minute}，主裁判毫不犹豫地掏出红牌！${player} 被罚出场，${team} 遭遇重大打击。`,
      ],
      seedOf(ev, 53),
    );
  }
  return {
    ...baseLine(ev, ctx, score),
    type: 'red_card',
    tier: 'major',
    tone: 'danger',
    icon: 'red',
    tag: '红牌',
    text,
    team: ev.team,
    playerName: player,
    featured: true,
  };
}

function buildPenaltyAwarded(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  const team = teamNameOf(ctx, ev.team);
  const minute = minutePhrase(ev);
  // Engine convention: player = fouled player, secondary = offender, team = awarded side.
  const fouled = primaryName(ev, ctx, '');
  const offender = secondaryName(ev, ctx, '');
  const reason = reasonOf(ev);
  let text: string;
  if (fouled && offender) {
    text = pick(
      [
        `${minute}，${offender} 在禁区内放倒 ${fouled}！主裁判果断指向十二码点，${team} 获得点球！`,
        `${minute}，禁区内犯规！${fouled} 被 ${offender} 绊倒，主裁判吹罚点球，${team} 迎来绝佳破门机会。`,
      ],
      seedOf(ev, 55),
    );
  } else if (fouled) {
    text = pick(
      [
        `${minute}，禁区内犯规！${fouled} 被放倒，主裁判果断指向十二码点，${team} 获得点球！`,
        `${minute}，${fouled} 在禁区内倒地，主裁判吹罚点球！${team} 迎来绝佳破门机会。`,
      ],
      seedOf(ev, 56),
    );
  } else {
    text = pick(
      [
        `${minute}，禁区内犯规！主裁判指向十二码点，${team} 获得点球机会！${reason ? `判罚原因：${reason}。` : ''}`,
        `${minute}，点球！${team} 在禁区内获得判罚，主裁判毫不犹豫地指向十二码点。`,
      ],
      seedOf(ev, 57),
    );
  }
  return {
    ...baseLine(ev, ctx, score),
    type: 'penalty_awarded',
    tier: 'major',
    tone: 'danger',
    icon: 'penalty',
    tag: '点球',
    text,
    team: ev.team,
    playerName: ev.playerName,
    featured: true,
  };
}

function buildCorner(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  const team = teamNameOf(ctx, ev.team);
  const player = primaryName(ev, ctx, '');
  const minute = minutePhrase(ev);
  const side = dStr(ev, ['side']);
  const sideLabel = side === 'left' ? '左侧' : side === 'right' ? '右侧' : '';
  const text = player
    ? pick(
        [
          `${minute}，${team} 赢得${sideLabel}角球，${player} 将球摆在角旗区，禁区内的队友纷纷压上。`,
          `${minute}，${sideLabel}角球机会！${player} 准备主罚，${team} 的高点全部进入禁区。`,
        ],
        seedOf(ev, 59),
      )
    : `${minute}，${team} 获得${sideLabel}角球机会。`;
  return {
    ...baseLine(ev, ctx, score),
    type: 'corner',
    tier: 'normal',
    tone: 'chance',
    icon: 'corner',
    tag: '角球',
    text,
    team: ev.team,
    playerName: player || undefined,
    featured: false,
  };
}

function buildThrowIn(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  const team = teamNameOf(ctx, ev.team);
  const player = primaryName(ev, ctx, '');
  const text = player ? `${team} 获得界外球，${player} 准备掷出。` : `${team} 获得界外球。`;
  return {
    ...baseLine(ev, ctx, score),
    type: 'throw_in',
    tier: 'minor',
    tone: 'neutral',
    icon: 'throw',
    tag: '界外球',
    text,
    team: ev.team,
    playerName: player || undefined,
  };
}

function buildGoalKick(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  const team = teamNameOf(ctx, ev.team);
  const player = primaryName(ev, ctx, '');
  const text = player ? `${team} 门将 ${player} 准备开球门球。` : `${team} 获得球门球。`;
  return {
    ...baseLine(ev, ctx, score),
    type: 'goal_kick',
    tier: 'minor',
    tone: 'neutral',
    icon: 'goalkick',
    tag: '球门球',
    text,
    team: ev.team,
    playerName: player || undefined,
  };
}

function buildOffside(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  const team = teamNameOf(ctx, ev.team);
  const player = primaryName(ev, ctx, '');
  const passer = secondaryName(ev, ctx, '');
  const minute = minutePhrase(ev);
  const text = player
    ? passer
      ? pick(
          [
            `${minute}，边裁举旗！${passer} 的传球送到脚下，${player} 启动稍早越位在先，${team} 的进攻被吹停。`,
            `${minute}，${passer} 直塞找 ${player}，但边裁的旗子已经举起——越位！${team} 的这次配合无功而返。`,
          ],
          seedOf(ev, 60),
        )
      : pick(
          [
            `${minute}，边裁举旗！${player} 启动稍早，越位在先，${team} 的进攻被吹停。`,
            `${minute}，${player} 越位了！边裁的旗子高高举起，${team} 的这次前插无功而返。`,
            `${minute}，哨响！${player} 处于越位位置，${team} 的进攻被主裁判叫停。`,
          ],
          seedOf(ev, 61),
        )
    : `${minute}，边裁举旗示意越位，${team} 的进攻被吹停。`;
  return {
    ...baseLine(ev, ctx, score),
    type: 'offside',
    tier: 'normal',
    tone: 'whistle',
    icon: 'offside',
    tag: '越位',
    text,
    team: ev.team,
    playerName: player || undefined,
    featured: false,
  };
}

function buildSubstitution(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  // Actor convention: player = coming ON, secondary = going OFF.
  const inName = primaryName(ev, ctx, '替补球员');
  const outName = secondaryName(ev, ctx, '');
  const team = teamNameOf(ctx, ev.team);
  const minute = minutePhrase(ev);
  const detailReason = dStr(ev, ['reason', 'note', 'why']);
  let text: string;
  if (outName) {
    text = pick(
      [
        `${minute}，${team} 做出换人调整：${inName} 替下 ${outName}。`,
        `${minute}，${team} 换人！${inName} 登场，换下 ${outName}。`,
        `${minute}，${team} 用 ${inName} 换下 ${outName}，场上阵容发生变化。`,
      ],
      seedOf(ev, 63),
    );
  } else {
    text = `${minute}，${team} 换上 ${inName}。`;
  }
  if (detailReason && !/^[\d\s]+$/.test(detailReason)) text += `（${detailReason}）`;
  return {
    ...baseLine(ev, ctx, score),
    type: 'substitution',
    tier: 'normal',
    tone: 'sub',
    icon: 'sub',
    tag: '换人',
    text,
    team: ev.team,
    playerName: inName,
    featured: false,
  };
}

function buildKeyTackle(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  // Actor convention: primary = tackler, secondary = carrier.
  const tackler = primaryName(ev, ctx, '防守球员');
  const carrier = secondaryName(ev, ctx, '');
  const team = teamNameOf(ctx, ev.team);
  const minute = minutePhrase(ev);
  const slide = dBool(ev, ['slide', 'slideTackle', 'slide_tackle']) || (dStr(ev, ['tackleType', 'tackle_type', 'type']) ?? '').toLowerCase().includes('slide');
  const zone = (dStr(ev, ['zone']) ?? '').toLowerCase();
  let text: string;
  if (zone === 'box') {
    text = carrier
      ? `${minute}，禁区内关键封堵！${team} 的 ${tackler} 抢在 ${carrier} 起脚前将球断下，化解险情！`
      : `${minute}，${team} 的 ${tackler} 在禁区内完成关键抢断，化解险情！`;
  } else if (zone === 'counter') {
    text = carrier
      ? `${minute}，${tackler} 及时上抢，掐断了 ${carrier} 的反击！${team} 由守转攻。`
      : `${minute}，${tackler} 在中场完成关键拦截，掐断了对方的反击。`;
  } else if (carrier) {
    text = slide
      ? pick(
          [
            `${minute}，${team} 的 ${tackler} 一记干净利落的滑铲，将 ${carrier} 脚下的球断走！`,
            `${minute}，${tackler} 精准滑铲，从 ${carrier} 脚下将球破坏出边线！`,
          ],
          seedOf(ev, 67),
        )
      : pick(
          [
            `${minute}，${team} 的 ${tackler} 卡位精准，从 ${carrier} 脚下将球断下，化解攻势！`,
            `${minute}，${tackler} 贴身逼抢成功，从 ${carrier} 脚下把球捅走！`,
            `${minute}，关键抢断！${tackler} 看准时机伸脚，将 ${carrier} 的推进断下。`,
          ],
          seedOf(ev, 69),
        );
  } else {
    text = pick(
      [
        `${minute}，${team} 的 ${tackler} 完成一次干净利落的抢断，由守转攻。`,
        `${minute}，${tackler} 及时上抢，将危险化解于无形。`,
      ],
      seedOf(ev, 71),
    );
  }
  return {
    ...baseLine(ev, ctx, score),
    type: 'key_tackle',
    tier: 'normal',
    tone: 'tackle',
    icon: 'tackle',
    tag: '抢断',
    text,
    team: ev.team,
    playerName: tackler,
    featured: false,
  };
}

function buildHalfTime(
  ev: MatchEvent,
  ctx: CommentaryContext,
  state: BuildState,
  score: { home: number; away: number },
): CommentaryLine {
  const home = ctx.homeClub.shortName || ctx.homeClub.name;
  const away = ctx.awayClub.shortName || ctx.awayClub.name;
  const h = dNum(ev, ['homeGoals', 'home_goals']) ?? score.home;
  const a = dNum(ev, ['awayGoals', 'away_goals']) ?? score.away;
  const finalScore = { home: h, away: a };
  let summary: string;
  if (h === 0 && a === 0) {
    summary = pick(
      ['双方互交白卷，防守端都做得相当扎实，悬念留待下半场。', '45 分钟战罢，两队均无建树，下半场见分晓。'],
      seedOf(ev, 73),
    );
  } else if (h === a) {
    summary = pick(
      [`双方各入${cnCount(h)}球，带着平局回到更衣室，下半场势必更加激烈。`, `比分交替上升，${h}-${a} 的平局让下半场充满悬念。`],
      seedOf(ev, 75),
    );
  } else {
    const leaderSide: TeamSide = h > a ? 'home' : 'away';
    const trailerSide = otherSide(leaderSide);
    const leader = sideName(ctx, leaderSide);
    const trailer = sideName(ctx, trailerSide);
    const diff = Math.abs(h - a);
    summary = pick(
      [
        `${leader} 带着${diff === 1 ? '一球' : `${cnCount(diff)}球`}优势进入更衣室，${trailer} 必须在下半场作出回应。`,
        `${leader} 暂时领先，${trailer} 需要在下半场拿出更有威胁的进攻。`,
      ],
      seedOf(ev, 77),
    );
  }
  // If a goal was scored right before the whistle, remind the reader who scored.
  const lastGoal = state.lastGoal;
  const scorerClause =
    lastGoal && Math.abs((lastGoal.minute ?? 0) - ev.minute) <= 2
      ? ` 上半场最后时刻，${lastGoal.playerName} 为 ${teamNameOf(ctx, lastGoal.team)} 建功。`
      : '';
  const text = `半场哨响！${home} ${h}-${a} ${away}。${summary}${scorerClause}`;
  return {
    ...baseLine(ev, ctx, finalScore),
    type: 'half_time',
    tier: 'major',
    tone: 'whistle',
    icon: 'whistle',
    tag: '半场',
    text,
    featured: true,
  };
}

function buildFullTime(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  const home = ctx.homeClub.shortName || ctx.homeClub.name;
  const away = ctx.awayClub.shortName || ctx.awayClub.name;
  const h = dNum(ev, ['homeGoals', 'home_goals']) ?? score.home;
  const a = dNum(ev, ['awayGoals', 'away_goals']) ?? score.away;
  const finalScore = { home: h, away: a };
  let summary: string;
  if (h === a) {
    summary =
      h === 0
        ? pick(['双方互交白卷，各取一分。', '一场闷平，两队各取一分。'], seedOf(ev, 81))
        : pick(
            [`双方握手言和，各取一分。`, `${h}-${a} 的平局，双方各取一分。`],
            seedOf(ev, 83),
          );
  } else {
    const winnerSide: TeamSide = h > a ? 'home' : 'away';
    const loserSide = otherSide(winnerSide);
    const winner = sideName(ctx, winnerSide);
    const loser = sideName(ctx, loserSide);
    const diff = Math.abs(h - a);
    const cleanSheet = (winnerSide === 'home' ? a : h) === 0;
    if (cleanSheet) {
      summary = pick(
        [
          `${winner} 零封对手，稳稳拿下三分！${loser} 只能接受失利。`,
          `${winner} 防守固若金汤，零封 ${loser} 全取三分！`,
        ],
        seedOf(ev, 85),
      );
    } else if (diff >= 3) {
      summary = `${winner} 用一场${cnCount(diff)}球大胜宣告统治力，全取三分！${loser} 则需要好好总结防线问题。`;
    } else if (diff === 1) {
      summary = pick(
        [
          `${winner} 一球小胜 ${loser}，将三分收入囊中！`,
          `${winner} 笑到最后，${loser} 功亏一篑。`,
        ],
        seedOf(ev, 87),
      );
    } else {
      summary = `${winner} 以 ${Math.max(h, a)}-${Math.min(h, a)} 击败 ${loser}，全取三分！`;
    }
  }
  return {
    ...baseLine(ev, ctx, finalScore),
    type: 'full_time',
    tier: 'major',
    tone: 'whistle',
    icon: 'whistle',
    tag: '终场',
    text: `终场哨响！${home} ${h}-${a} ${away}。${summary}`,
    featured: true,
  };
}

function buildGeneric(
  ev: MatchEvent,
  ctx: CommentaryContext,
  score: { home: number; away: number },
): CommentaryLine {
  const player = primaryName(ev, ctx, '');
  const team = teamNameOf(ctx, ev.team);
  const text = player ? `${minutePhrase(ev)}，${team} 的 ${player} 卷入一次场上拼抢。` : `${minutePhrase(ev)}，场上出现一次死球。`;
  return {
    ...baseLine(ev, ctx, score),
    type: ev.type,
    tier: 'minor',
    tone: 'neutral',
    icon: 'whistle',
    tag: '比赛',
    text,
    team: ev.team,
    playerName: player || undefined,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Shot-outcome de-duplication
// ─────────────────────────────────────────────────────────────────────────────

const SHOT_OUTCOMES: ReadonlySet<MatchEventType> = new Set<MatchEventType>([
  'goal',
  'save',
  'shot_missed',
  'shot_blocked',
]);

/**
 * Some engines emit a `shot` event at the moment of contact and then a second
 * outcome event (`save` / `shot_missed` / `shot_blocked` / `goal`). In that
 * case the outcome line already describes the attempt, so the bare `shot`
 * line is suppressed to avoid a duplicate feed entry for one chance.
 */
function isSupersededShot(events: MatchEvent[], index: number): boolean {
  const ev = events[index];
  if (!ev || ev.type !== 'shot') return false;
  const next = events[index + 1];
  if (!next || !SHOT_OUTCOMES.has(next.type)) return false;
  // Same-tick or next-tick resolution: suppress whenever the immediate
  // outcome follows in the same minute (covers deflections where the
  // credited scorer differs from the shooter). Otherwise require actor overlap.
  if (next.minute === ev.minute) return true;
  return actorsOverlap(ev, next);
}

function actorsOverlap(a: MatchEvent, b: MatchEvent): boolean {
  const aIds = [a.playerId, a.secondaryPlayerId].filter(Boolean);
  const bIds = [b.playerId, b.secondaryPlayerId].filter(Boolean);
  if (aIds.some((id) => bIds.includes(id))) return true;
  const aNames = [a.playerName, a.secondaryPlayerName].filter(Boolean);
  const bNames = [b.playerName, b.secondaryPlayerName].filter(Boolean);
  if (aNames.some((n) => bNames.includes(n))) return true;
  return aIds.length === 0 && bIds.length === 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// Public builders
// ─────────────────────────────────────────────────────────────────────────────

/** Pre-match intro line for the live feed. */
export function buildMatchIntro(ctx: CommentaryContext): CommentaryLine {
  const home = ctx.homeClub.shortName || ctx.homeClub.name;
  const away = ctx.awayClub.shortName || ctx.awayClub.name;
  const stadium = ctx.homeClub.stadium ? `${ctx.homeClub.stadium}，` : '';
  const round = ctx.round ? `华夏超级联赛第 ${ctx.round} 轮，` : '华夏超级联赛，';
  const text = `欢迎来到${stadium}${round}${home} 主场迎战 ${away}，比赛即将开始。`;
  return {
    id: 'intro',
    eventId: null,
    order: -1,
    minute: 0,
    minuteLabel: '开场',
    type: 'intro',
    tier: 'major',
    tone: 'info',
    icon: 'intro',
    tag: '赛前',
    text,
    featured: true,
  };
}

/**
 * Build the full commentary stream for a list of events.
 * Pure and deterministic: safe to call every time new events arrive.
 */
export function buildCommentary(events: MatchEvent[], ctx: CommentaryContext): CommentaryLine[] {
  const sorted = Array.isArray(events) ? events : [];
  const state: BuildState = { homeGoals: 0, awayGoals: 0, kickoffs: 0, lastGoal: null };
  const lines: CommentaryLine[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const ev = sorted[i];
    if (!ev || typeof ev.type !== 'string') continue;
    const score = { home: state.homeGoals, away: state.awayGoals };
    let line: CommentaryLine | null = null;

    switch (ev.type) {
      case 'kickoff': {
        state.kickoffs += 1;
        line = buildKickoff(ev, ctx, state, score);
        break;
      }
      case 'goal': {
        const before = { ...score };
        const side: TeamSide = ev.team === 'away' ? 'away' : 'home';
        if (side === 'home') state.homeGoals += 1;
        else state.awayGoals += 1;
        // Engine includes authoritative running score in goal detail; trust it
        // when present so partial/merged event lists still read correctly.
        const dh = dNum(ev, ['homeGoals', 'home_goals']);
        const da = dNum(ev, ['awayGoals', 'away_goals']);
        if (dh !== undefined && da !== undefined) {
          state.homeGoals = dh;
          state.awayGoals = da;
        }
        const after = { home: state.homeGoals, away: state.awayGoals };
        line = buildGoal(ev, ctx, state, before, after);
        break;
      }
      case 'yellow_card': {
        // Second yellow: engine emits yellow_card(secondYellow) then red_card(secondYellow)
        // in the same tick. Collapse to the single red-card line so the feed reads cleanly.
        const next = sorted[i + 1];
        const samePlayer =
          next &&
          next.type === 'red_card' &&
          isSecondYellow(ev) &&
          ((ev.playerId && next.playerId === ev.playerId) || (ev.playerName && next.playerName === ev.playerName));
        if (samePlayer) {
          line = null;
        } else {
          line = buildYellow(ev, ctx, score);
        }
        break;
      }
      case 'shot': {
        line = buildShot(ev, ctx, score, isSupersededShot(sorted, i));
        break;
      }
      case 'save':
        line = buildSave(ev, ctx, score);
        break;
      case 'shot_missed':
        line = buildShotMissed(ev, ctx, score);
        break;
      case 'shot_blocked':
        line = buildShotBlocked(ev, ctx, score);
        break;
      case 'foul':
        line = buildFoul(ev, ctx, score);
        break;
      case 'red_card':
        line = buildRed(ev, ctx, score);
        break;
      case 'penalty_awarded':
        line = buildPenaltyAwarded(ev, ctx, score);
        break;
      case 'corner':
        line = buildCorner(ev, ctx, score);
        break;
      case 'throw_in':
        line = buildThrowIn(ev, ctx, score);
        break;
      case 'goal_kick':
        line = buildGoalKick(ev, ctx, score);
        break;
      case 'offside':
        line = buildOffside(ev, ctx, score);
        break;
      case 'substitution':
        line = buildSubstitution(ev, ctx, score);
        break;
      case 'key_tackle':
        line = buildKeyTackle(ev, ctx, score);
        break;
      case 'half_time':
        line = buildHalfTime(ev, ctx, state, score);
        break;
      case 'full_time':
        line = buildFullTime(ev, ctx, score);
        break;
      default:
        line = buildGeneric(ev, ctx, score);
        break;
    }
    if (line) lines.push(line);
  }

  return lines;
}

// ─────────────────────────────────────────────────────────────────────────────
// System lines (tactics changes, etc.)
// ─────────────────────────────────────────────────────────────────────────────

const MENTALITY_LABEL: Record<Mentality, string> = {
  defensive: '死守',
  cautious: '谨慎',
  balanced: '均衡',
  positive: '积极',
  attacking: '强攻',
};
const PRESSING_LABEL: Record<Pressing, string> = { low: '低位', mid: '中位', high: '高位', ultra: '疯抢' };
const TEMPO_LABEL: Record<Tempo, string> = { slow: '慢', normal: '中', fast: '快' };
const PASSING_LABEL: Record<PassingStyle, string> = { short: '短传', mixed: '混合', direct: '直传' };

export interface TacticsLineInput {
  teamName: string;
  minute: number;
  minuteLabel: string;
  order: number;
  /** Changed fields only. */
  changes: {
    mentality?: Mentality;
    pressing?: Pressing;
    tempo?: Tempo;
    width?: 'narrow' | 'normal' | 'wide';
    line?: 'deep' | 'standard' | 'high';
    passing?: PassingStyle;
  };
}

/** Build a system commentary line when the user adjusts tactics live. */
export function buildTacticsLine(input: TacticsLineInput): CommentaryLine {
  const parts: string[] = [];
  if (input.changes.mentality) parts.push(`心态改为「${MENTALITY_LABEL[input.changes.mentality]}」`);
  if (input.changes.pressing) parts.push(`逼抢改为「${PRESSING_LABEL[input.changes.pressing]}」`);
  if (input.changes.tempo) parts.push(`节奏改为「${TEMPO_LABEL[input.changes.tempo]}」`);
  if (input.changes.width) parts.push(`宽度改为「${input.changes.width === 'narrow' ? '收窄' : input.changes.width === 'wide' ? '拉开' : '标准'}」`);
  if (input.changes.line) parts.push(`防线改为「${input.changes.line === 'deep' ? '回收' : input.changes.line === 'high' ? '前压' : '标准'}」`);
  if (input.changes.passing) parts.push(`传球改为「${PASSING_LABEL[input.changes.passing]}」`);
  const changeText = parts.length > 0 ? parts.join('、') : '战术微调';
  return {
    id: `system-${Math.round(input.order * 1000)}-${input.minute}`,
    eventId: null,
    order: input.order,
    minute: input.minute,
    minuteLabel: input.minuteLabel,
    type: 'system',
    tier: 'normal',
    tone: 'info',
    icon: 'tactics',
    tag: '战术',
    text: `第 ${input.minute} 分钟，${input.teamName} 教练组在场边做出调整：${changeText}。`,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Match timeline (PostMatch reuse)
// ─────────────────────────────────────────────────────────────────────────────

function eventFromGoal(g: GoalRecord, index: number): MatchEvent {
  return {
    id: 100000 + index,
    type: 'goal',
    minute: g.minute,
    stoppage: g.stoppage,
    team: g.team,
    playerId: g.playerId,
    playerName: g.playerName,
    secondaryPlayerId: g.assistPlayerId,
    secondaryPlayerName: g.assistPlayerName,
    detail: { penalty: g.penalty === true, ownGoal: g.ownGoal === true },
  };
}

/** Synthesise a minimal event list when a result has no `events` attached. */
export function eventsFromResult(result: MatchResult): MatchEvent[] {
  const events: MatchEvent[] = [];
  let id = 1;
  events.push({ id: id++, type: 'kickoff', minute: 0, team: 'home', detail: { half: 1 } });
  const sortedGoals = [...(result.scorers ?? [])].sort((a, b) => a.minute - b.minute || (a.stoppage ?? 0) - (b.stoppage ?? 0));
  const sortedCards = [...(result.cards ?? [])].sort((a, b) => a.minute - b.minute || (a.stoppage ?? 0) - (b.stoppage ?? 0));
  const raw: MatchEvent[] = [];
  sortedGoals.forEach((g, i) => raw.push(eventFromGoal(g, i)));
  sortedCards.forEach((c) => {
    raw.push({
      id: 0,
      type: c.color === 'red' ? 'red_card' : 'yellow_card',
      minute: c.minute,
      stoppage: c.stoppage,
      team: c.team,
      playerId: c.playerId,
      playerName: c.playerName,
    });
  });
  raw.sort((a, b) => a.minute - b.minute || (a.stoppage ?? 0) - (b.stoppage ?? 0));
  for (const ev of raw) {
    events.push({ ...ev, id: id++ });
    if (ev.minute >= 45) {
      // no-op: half-time is injected below at the right spot
    }
  }
  // Insert half-time before the first second-half event (or after first-half events).
  let htIndex = events.findIndex((e) => e.minute > 45 || (e.minute === 45 && (e.stoppage ?? 0) > 0));
  if (htIndex === -1) htIndex = events.length;
  events.splice(htIndex, 0, { id: 0, type: 'half_time', minute: 45, detail: { half: 1 } });
  events.push({ id: 0, type: 'full_time', minute: 90, detail: { half: 2 } });
  return events.map((ev, i) => ({ ...ev, id: i + 1 }));
}

export interface MatchTimelineResult {
  lines: CommentaryLine[];
  /** Final score, handy for headers. */
  score: { home: number; away: number };
}

/**
 * Timeline helper for the PostMatch screen.
 *
 *   const { lines } = buildMatchTimeline(result, homeClub, awayClub);
 *   // lines: goals, cards, penalties, half-time, full-time (+ kickoff)
 *   // mode: 'full' adds chances, saves, fouls, corners, offsides, subs, tackles.
 *
 * If `result.events` is missing, a timeline is synthesised from scorers/cards.
 */
export function buildMatchTimeline(
  result: MatchResult,
  homeClub: CommentaryClub,
  awayClub: CommentaryClub,
  options: TimelineOptions = {},
): MatchTimelineResult {
  const mode = options.mode ?? 'key';
  const includeMinor = options.includeMinor === true;
  const events = result.events && result.events.length > 0 ? result.events : eventsFromResult(result);
  const ctx: CommentaryContext = { homeClub, awayClub, userSide: 'home', result };
  const all = buildCommentary(events, ctx);
  const lines = all.filter((line) => {
    if (line.type === 'intro') return false;
    if (mode === 'key') return line.tier === 'major' && line.type !== 'kickoff';
    if (includeMinor) return true;
    return line.tier !== 'minor';
  });
  return { lines, score: { home: result.homeGoals, away: result.awayGoals } };
}

/**
 * Convenience: commentary lines for every event (including minor), with intro
 * prepended. Useful for a full match report / debugging.
 */
export function buildFullCommentary(
  events: MatchEvent[],
  ctx: CommentaryContext,
  options: { includeIntro?: boolean; includeMinor?: boolean } = {},
): CommentaryLine[] {
  const lines = buildCommentary(events, ctx);
  const filtered = options.includeMinor === false ? lines.filter((l) => l.tier !== 'minor') : lines;
  if (options.includeIntro) return [buildMatchIntro(ctx), ...filtered];
  return filtered;
}
