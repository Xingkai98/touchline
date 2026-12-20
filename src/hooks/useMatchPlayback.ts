/**
 * useMatchPlayback — owns the live match clock and all presentation state.
 *
 * - Drives the engine with a fixed-tick accumulator inside a single rAF loop:
 *   MATCH_CLOCK_SCALE (1) match seconds per real second at 1× (real time);
 *   faster playback multiplies that rate; fixed MATCH_TICK increments;
 *   catch-up capped at MAX_TICKS_PER_FRAME.
 * - Publishes a throttled HUD snapshot (~12 Hz) while 2D/3D read the engine's
 *   stable `getSnapshot()` at 60 fps.
 * - Detects new events by id, rebuilds the commentary stream, and owns the
 *   presentation pauses: GOAL overlay (~2.2 s), half-time, full-time beat.
 * - Calls `onComplete(engine.getResult())` exactly once, after the full-time beat
 *   (which only starts once a pending goal overlay has dismissed).
 * - No stepping while paused, a drawer/stat overlay owns the screen, a goal
 *   presentation is up, or the engine is at half-time/full-time.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MATCH_CLOCK_SCALE, MATCH_TICK, MAX_SUBS } from '../game/constants';
import { MAX_PLAYBACK_SPEED, PLAYBACK_SPEEDS, type PlaybackSpeed } from '../game/playback';
import {
  buildCommentary,
  buildMatchIntro,
  buildTacticsLine,
  type CommentaryContext,
  type CommentaryLine,
} from '../game/commentary';
import { formatEventMinute } from '../game/format';
import type {
  Club,
  GoalRecord,
  MatchConfig,
  MatchEngine,
  MatchEvent,
  MatchPhase,
  MatchPlayerSnapshot,
  MatchResult,
  MatchSnapshot,
  Tactics,
  TeamSide,
  TeamStats,
} from '../game/types';

// ─────────────────────────────────────────────────────────────────────────────
// Public types
// ─────────────────────────────────────────────────────────────────────────────

export type ViewMode = '3d-broadcast' | '3d-tactical' | '3d-free' | '2d-full' | '2d-follow';
export type DrawerKind = 'tactics' | 'subs';

export const VIEW_OPTIONS: {
  value: ViewMode;
  label: string;
  group: '3d' | '2d';
  hint: string;
}[] = [
  { value: '3d-broadcast', label: '3D 转播', group: '3d', hint: '电视转播机位，跟随皮球' },
  { value: '3d-tactical', label: '3D 战术', group: '3d', hint: '高位俯瞰，观察整体阵型' },
  { value: '3d-free', label: '3D 自由', group: '3d', hint: '拖拽旋转、滚轮缩放' },
  { value: '2d-full', label: '2D 全场', group: '2d', hint: '战术板全景，观察站位与越位线' },
  { value: '2d-follow', label: '2D 跟随', group: '2d', hint: '镜头拉近跟随皮球' },
];

export const GOAL_HOLD_MS = 2200;
/**
 * After the GOAL overlay lifts, keep the engine frozen for a short beat so the
 * 3D celebrate/down poses and the camera shake are actually seen before the
 * restart timer (1.65 match-seconds: 1.65 real seconds at 1×, proportionally
 * less when fast-forwarded) snaps everyone back to the centre spot. Draws the
 * frozen goal snapshot; no catch-up ticks.
 */
export const GOAL_AFTERGLOW_MS = 800;
export const FULLTIME_BEAT_MS = 1200;
export const HUD_INTERVAL_MS = 80;
/**
 * At 90× with the 0.12 s frame-dt clamp the accumulator can want 972 ticks in
 * one frame. Keep enough headroom that fast-forward does not silently lose
 * match time on a dropped frame.
 */
export const MAX_TICKS_PER_FRAME = 1080;

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'ok' | 'error' | 'info';
}

export interface GoalPresentation {
  eventId: number;
  team: TeamSide;
  teamName: string;
  opponentName: string;
  isUserGoal: boolean;
  scorerName: string;
  scorerNumber: number | null;
  assistName: string | null;
  minuteLabel: string;
  minuteText: string;
  penalty: boolean;
  ownGoal: boolean;
  header: boolean;
  freeKick: boolean;
  xg: number | null;
  score: { home: number; away: number };
  /** Snapshot score before the goal (for "lead / equaliser / comeback" copy). */
  scoreBefore: { home: number; away: number };
  goal: GoalRecord;
}

export interface MatchHudState {
  clockLabel: string;
  /** Second-within-minute for the live scoreboard clock (0–59). */
  clockSeconds: number;
  minute: number;
  time: number;
  half: 1 | 2;
  stoppage: number;
  phase: MatchPhase;
  score: { home: number; away: number };
  stats: { home: TeamStats; away: TeamStats };
  bench: { home: string[]; away: string[] };
  subsUsed: { home: number; away: number };
  tactics: { home: Tactics; away: Tactics };
  players: MatchPlayerSnapshot[];
  attendance: number;
  lastGoal: GoalRecord | null;
}

export interface SubstitutionResult {
  ok: boolean;
  message: string;
}

export interface UseMatchPlaybackOptions {
  engine: MatchEngine;
  config: MatchConfig;
  homeClub: Club;
  awayClub: Club;
  userSide: TeamSide;
  onComplete: (result: MatchResult) => void;
  /** Optional initial view (defaults to 3D broadcast). */
  initialView?: ViewMode;
}

export interface MatchPlaybackApi {
  engine: MatchEngine;
  config: MatchConfig;
  homeClub: Club;
  awayClub: Club;
  userSide: TeamSide;
  getSnapshot: () => MatchSnapshot;
  hud: MatchHudState;
  /** Full commentary feed (intro + event lines + system lines), ordered. */
  lines: CommentaryLine[];
  goal: GoalPresentation | null;
  dismissGoal: () => void;
  paused: boolean;
  togglePause: () => void;
  setPaused: (v: boolean) => void;
  speed: PlaybackSpeed;
  setSpeed: (s: PlaybackSpeed) => void;
  view: ViewMode;
  setView: (v: ViewMode) => void;
  drawer: DrawerKind | null;
  openDrawer: (kind: DrawerKind) => void;
  closeDrawer: () => void;
  statsOpen: boolean;
  openStats: () => void;
  closeStats: () => void;
  goalPulse: number;
  /** True while the engine is actually advancing (not paused / overlay-owned). */
  running: boolean;
  applyTactics: (partial: Partial<Tactics>) => void;
  substitute: (outId: string, inId: string) => SubstitutionResult;
  startSecondHalf: () => void;
  toast: ToastMessage | null;
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
  clearToast: () => void;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pure helpers
// ─────────────────────────────────────────────────────────────────────────────

function toHud(snap: MatchSnapshot): MatchHudState {
  return {
    clockLabel: snap.clockLabel,
    clockSeconds: Math.floor(snap.time + 1e-6) % 60,
    minute: snap.minute,
    time: snap.time,
    half: snap.half,
    stoppage: snap.stoppage,
    phase: snap.phase,
    score: { home: snap.score.home, away: snap.score.away },
    stats: {
      home: { ...snap.stats.home },
      away: { ...snap.stats.away },
    },
    bench: {
      home: [...(snap.bench?.home ?? [])],
      away: [...(snap.bench?.away ?? [])],
    },
    subsUsed: {
      home: snap.subsUsed?.home ?? 0,
      away: snap.subsUsed?.away ?? 0,
    },
    tactics: {
      home: { ...snap.tactics.home },
      away: { ...snap.tactics.away },
    },
    players: (snap.players ?? []).map((p) => ({ ...p })),
    attendance: snap.attendance,
    lastGoal: snap.lastGoal,
  };
}

function detailBool(ev: MatchEvent, keys: string[]): boolean {
  const d = ev.detail;
  if (!d) return false;
  for (const k of keys) {
    const v = d[k];
    if (v === true || v === 1 || v === '1' || v === 'true') return true;
  }
  return false;
}

function detailNum(ev: MatchEvent, keys: string[]): number | null {
  const d = ev.detail;
  if (!d) return null;
  for (const k of keys) {
    const v = d[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string') {
      const n = Number.parseFloat(v);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function buildGoalPresentation(
  ev: MatchEvent,
  snap: MatchSnapshot,
  config: MatchConfig,
  homeClub: Club,
  awayClub: Club,
  userSide: TeamSide,
): GoalPresentation {
  const side: TeamSide = ev.team === 'away' ? 'away' : 'home';
  const teamClub = side === 'home' ? homeClub : awayClub;
  const oppClub = side === 'home' ? awayClub : homeClub;
  const penalty = detailBool(ev, ['penalty']);
  const ownGoal = detailBool(ev, ['ownGoal', 'own_goal']);
  const header = detailBool(ev, ['header']);
  const freeKick = detailBool(ev, ['freeKick', 'free_kick']);
  const xg = detailNum(ev, ['xg', 'xG']);
  const scorerName = ev.playerName || (ev.playerId ? config.players[ev.playerId]?.name : undefined) || '球员';
  const assistName =
    ev.secondaryPlayerName || (ev.secondaryPlayerId ? config.players[ev.secondaryPlayerId]?.name : undefined) || null;
  const scorerPlayer = ev.playerId ? config.players[ev.playerId] : undefined;
  const scorerNumber = scorerPlayer?.number ?? null;

  // Engine detail carries authoritative running score; fall back to snapshot.
  const dh = detailNum(ev, ['homeGoals', 'home_goals']);
  const da = detailNum(ev, ['awayGoals', 'away_goals']);
  const score = {
    home: dh ?? snap.score.home,
    away: da ?? snap.score.away,
  };
  const scoreBefore = {
    home: side === 'home' ? Math.max(0, score.home - 1) : score.home,
    away: side === 'away' ? Math.max(0, score.away - 1) : score.away,
  };

  const minute = Math.max(1, Math.round(ev.minute || 0));
  const minuteText =
    ev.stoppage && ev.stoppage > 0 ? `第 ${minute}+${ev.stoppage} 分钟` : `第 ${minute} 分钟`;
  const minuteLabel = formatEventMinute(ev);

  const goal: GoalRecord = {
    team: side,
    playerId: ev.playerId ?? '',
    playerName: scorerName,
    minute: ev.minute,
    stoppage: ev.stoppage,
    assistPlayerId: ev.secondaryPlayerId,
    assistPlayerName: assistName ?? undefined,
    ownGoal: ownGoal || undefined,
    penalty: penalty || undefined,
  };

  return {
    eventId: ev.id,
    team: side,
    teamName: teamClub.shortName || teamClub.name,
    opponentName: oppClub.shortName || oppClub.name,
    isUserGoal: side === userSide,
    scorerName,
    scorerNumber,
    assistName,
    minuteLabel,
    minuteText,
    penalty,
    ownGoal,
    header,
    freeKick,
    xg,
    score,
    scoreBefore,
    goal,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────────────────────

export function useMatchPlayback(options: UseMatchPlaybackOptions): MatchPlaybackApi {
  const { engine, config, homeClub, awayClub, userSide, onComplete, initialView = '3d-broadcast' } = options;

  const engineRef = useRef(engine);
  engineRef.current = engine;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  // Commentator context (stable ref, read by the rAF loop / callbacks).
  const ctxRef = useRef<CommentaryContext>({
    homeClub,
    awayClub,
    userSide,
    round: config.round + 1,
    players: config.players,
  });
  ctxRef.current = { homeClub, awayClub, userSide, round: config.round + 1, players: config.players };

  // ── Initial snapshot ───────────────────────────────────────────────────────
  const initialSnapRef = useRef<MatchSnapshot | null>(null);
  if (initialSnapRef.current === null) {
    initialSnapRef.current = engine.getSnapshot();
  }
  const initialSnap = initialSnapRef.current;

  const introLine = useMemo(() => buildMatchIntro(ctxRef.current), []);
  const [eventLines, setEventLines] = useState<CommentaryLine[]>(() =>
    buildCommentary(initialSnap.events ?? [], ctxRef.current),
  );
  const [systemLines, setSystemLines] = useState<CommentaryLine[]>([]);
  const lines = useMemo(() => {
    const merged = [...eventLines, ...systemLines];
    merged.sort((a, b) => a.order - b.order || (a.eventId ?? 0) - (b.eventId ?? 0));
    return [introLine, ...merged];
  }, [eventLines, systemLines, introLine]);

  // ── React state ────────────────────────────────────────────────────────────
  const [hud, setHud] = useState<MatchHudState>(() => toHud(initialSnap));
  const [goal, setGoal] = useState<GoalPresentation | null>(null);
  const [paused, setPausedState] = useState(false);
  const [speed, setSpeedState] = useState<PlaybackSpeed>(1);
  const [view, setViewState] = useState<ViewMode>(initialView);
  const [drawer, setDrawerState] = useState<DrawerKind | null>(null);
  const [statsOpen, setStatsOpenState] = useState(false);
  const [goalPulse, setGoalPulse] = useState(0);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [running, setRunning] = useState(true);

  // ── Mutable refs (read synchronously by the loop & event handlers) ─────────
  const pausedRef = useRef(false);
  const speedRef = useRef<PlaybackSpeed>(1);
  const viewRef = useRef<ViewMode>(initialView);
  const drawerRef = useRef<DrawerKind | null>(null);
  const statsOpenRef = useRef(false);
  const goalRef = useRef<GoalPresentation | null>(null);
  const runningRef = useRef(true);

  const accRef = useRef(0);
  const lastTsRef = useRef(0);
  const lastHudPublishRef = useRef(0);
  const lastEventIdRef = useRef<number>(-1);
  const lastPhaseRef = useRef<MatchPhase>(initialSnap.phase);
  const systemOffsetRef = useRef(0);
  const goalTimerRef = useRef<number | null>(null);
  /** performance.now() until which stepping stays frozen after the GOAL overlay lifts. */
  const afterglowUntilRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const toastIdRef = useRef(0);
  const completeCalledRef = useRef(false);
  const mountedRef = useRef(true);
  const firstFrameRef = useRef(true);
  const rafRef = useRef(0);

  // Seed last processed event id from the initial snapshot (engine emits kickoff at construction).
  if (lastEventIdRef.current === -1) {
    let maxId = 0;
    for (const ev of initialSnap.events ?? []) maxId = Math.max(maxId, ev.id);
    lastEventIdRef.current = maxId;
  }

  // ── Stable helpers ─────────────────────────────────────────────────────────
  const publishHudNow = useCallback((snap?: MatchSnapshot) => {
    const s = snap ?? engineRef.current.getSnapshot();
    lastHudPublishRef.current = performance.now();
    setHud(toHud(s));
  }, []);

  const clearGoalTimer = useCallback(() => {
    if (goalTimerRef.current !== null) {
      window.clearTimeout(goalTimerRef.current);
      goalTimerRef.current = null;
    }
  }, []);

  const dismissGoal = useCallback(() => {
    clearGoalTimer();
    if (goalRef.current) {
      goalRef.current = null;
      setGoal(null);
      // Reveal pulse for 3D celebration/shake as the overlay lifts.
      setGoalPulse((p) => p + 1);
      afterglowUntilRef.current = performance.now() + GOAL_AFTERGLOW_MS;
    }
  }, [clearGoalTimer]);

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    const id = ++toastIdRef.current;
    setToast({ id, text, tone });
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast((cur) => (cur && cur.id === id ? null : cur));
    }, 2800);
  }, []);

  const clearToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const setPausedSafe = useCallback((v: boolean) => {
    pausedRef.current = v;
    setPausedState(v);
    if (v) accRef.current = 0;
  }, []);

  const setSpeed = useCallback((s: PlaybackSpeed) => {
    if (!Number.isFinite(s) || s <= 0) return;
    const clamped = Math.min(MAX_PLAYBACK_SPEED, Math.max(1, s));
    speedRef.current = clamped;
    setSpeedState(clamped);
  }, []);

  const setView = useCallback((v: ViewMode) => {
    viewRef.current = v;
    setViewState(v);
  }, []);

  const togglePause = useCallback(() => {
    if (goalRef.current || drawerRef.current || statsOpenRef.current) return;
    const phase = engineRef.current.getSnapshot().phase;
    if (phase !== 'first_half' && phase !== 'second_half') return;
    setPausedSafe(!pausedRef.current);
  }, [setPausedSafe]);

  const openDrawer = useCallback((kind: DrawerKind) => {
    if (goalRef.current) return;
    drawerRef.current = kind;
    setDrawerState(kind);
    accRef.current = 0;
  }, []);

  const closeDrawer = useCallback(() => {
    drawerRef.current = null;
    setDrawerState(null);
  }, []);

  const openStats = useCallback(() => {
    if (goalRef.current) return;
    statsOpenRef.current = true;
    setStatsOpenState(true);
    accRef.current = 0;
  }, []);

  const closeStats = useCallback(() => {
    statsOpenRef.current = false;
    setStatsOpenState(false);
  }, []);

  // ── Tactics ────────────────────────────────────────────────────────────────
  const applyTactics = useCallback(
    (partial: Partial<Tactics>) => {
      const eng = engineRef.current;
      const snap = eng.getSnapshot();
      const side = userSide;
      const before = snap.tactics[side];
      const changes: Partial<Tactics> = {};
      if (partial.mentality !== undefined && partial.mentality !== before.mentality) changes.mentality = partial.mentality;
      if (partial.pressing !== undefined && partial.pressing !== before.pressing) changes.pressing = partial.pressing;
      if (partial.tempo !== undefined && partial.tempo !== before.tempo) changes.tempo = partial.tempo;
      if (partial.width !== undefined && partial.width !== before.width) changes.width = partial.width;
      if (partial.line !== undefined && partial.line !== before.line) changes.line = partial.line;
      if (partial.passing !== undefined && partial.passing !== before.passing) changes.passing = partial.passing;
      if (Object.keys(changes).length === 0) return;

      eng.updateTactics(side, changes);
      const after = eng.getSnapshot();

      // Append a system commentary line after the latest event.
      systemOffsetRef.current += 1;
      const order = lastEventIdRef.current + Math.min(0.9, systemOffsetRef.current * 0.01);
      const club = side === 'home' ? homeClub : awayClub;
      const line = buildTacticsLine({
        teamName: club.shortName || club.name,
        minute: Math.max(1, Math.round(after.minute || 0)),
        minuteLabel: after.clockLabel || `${Math.max(1, Math.round(after.minute || 0))}'`,
        order,
        changes,
      });
      setSystemLines((prev) => [...prev.slice(-23), line]);
      publishHudNow(after);
      pushToast('战术调整已生效', 'ok');
    },
    [userSide, homeClub, awayClub, publishHudNow, pushToast],
  );

  // ── Substitutions ──────────────────────────────────────────────────────────
  const substitute = useCallback(
    (outId: string, inId: string): SubstitutionResult => {
      const eng = engineRef.current;
      const snap = eng.getSnapshot();
      const side = userSide;
      const fail = (message: string): SubstitutionResult => {
        pushToast(message, 'error');
        return { ok: false, message };
      };
      if (snap.phase === 'fulltime') return fail('比赛已结束，无法换人');
      if (!outId || !inId) return fail('请选择被换下的球员和替补登场的球员');
      if (outId === inId) return fail('不能替换同一名球员');
      if ((snap.subsUsed[side] ?? 0) >= MAX_SUBS) return fail(`换人名额已用完（最多 ${MAX_SUBS} 人）`);
      const onPitch = snap.players.some((p) => p.team === side && p.id === outId);
      if (!onPitch) return fail('被换下的球员当前不在场上');
      if (!(snap.bench[side] ?? []).includes(inId)) return fail('该球员不在可用替补席上');

      const ok = eng.makeSubstitution(side, outId, inId);
      if (!ok) return fail('换人失败，请稍后重试');

      const after = eng.getSnapshot();
      const outName = config.players[outId]?.name ?? '球员';
      const inName = config.players[inId]?.name ?? '球员';
      const club = side === 'home' ? homeClub : awayClub;

      // Engine emits a substitution event; if for any reason it is missing from
      // the new events, add a manual system line so the feed never misses it.
      const hasSubEvent = (after.events ?? []).some(
        (ev) => ev.id > lastEventIdRef.current && ev.type === 'substitution' && ev.team === side,
      );
      if (!hasSubEvent) {
        systemOffsetRef.current += 1;
        const order = lastEventIdRef.current + Math.min(0.9, systemOffsetRef.current * 0.01);
        const minute = Math.max(1, Math.round(after.minute || 0));
        setSystemLines((prev) => [
          ...prev.slice(-23),
          {
            id: `system-sub-${outId}-${inId}-${minute}-${systemOffsetRef.current}`,
            eventId: null,
            order,
            minute,
            minuteLabel: after.clockLabel || `${minute}'`,
            type: 'system',
            tier: 'normal',
            tone: 'sub',
            icon: 'sub',
            tag: '换人',
            text: `第 ${minute}'，${club.shortName || club.name} 做出换人调整：${inName} 替下 ${outName}。`,
            team: side,
            playerName: inName,
          },
        ]);
      }

      publishHudNow(after);
      const message = `换人成功：${inName} 换下 ${outName}`;
      pushToast(message, 'ok');
      return { ok: true, message };
    },
    [userSide, config, homeClub, awayClub, publishHudNow, pushToast],
  );

  // ── Start second half ──────────────────────────────────────────────────────
  const startSecondHalf = useCallback(() => {
    const eng = engineRef.current;
    if (eng.getSnapshot().phase !== 'halftime') return;
    drawerRef.current = null;
    setDrawerState(null);
    statsOpenRef.current = false;
    setStatsOpenState(false);
    setPausedSafe(false);
    eng.startSecondHalf();
    const after = eng.getSnapshot();
    systemOffsetRef.current = 0;
    publishHudNow(after);
  }, [publishHudNow, setPausedSafe]);

  // ── Main rAF loop ──────────────────────────────────────────────────────────
  useEffect(() => {
    mountedRef.current = true;
    lastTsRef.current = performance.now();
    firstFrameRef.current = true;

    const triggerGoalOverlay = (pres: GoalPresentation): void => {
      clearGoalTimer();
      afterglowUntilRef.current = 0;
      goalRef.current = pres;
      setGoal(pres);
      setGoalPulse((p) => p + 1);
      goalTimerRef.current = window.setTimeout(() => {
        goalTimerRef.current = null;
        if (goalRef.current && goalRef.current.eventId === pres.eventId) {
          goalRef.current = null;
          setGoal(null);
          // Second pulse as the overlay lifts: reveals 3D's celebration + camera
          // shake (the first pulse fires while the overlay still covers the pitch).
          setGoalPulse((p) => p + 1);
          afterglowUntilRef.current = performance.now() + GOAL_AFTERGLOW_MS;
        }
      }, GOAL_HOLD_MS);
    };

    const processEvents = (snap: MatchSnapshot): void => {
      const events = snap.events ?? [];
      let newMax = lastEventIdRef.current;
      let hasNew = false;
      const newEvents: MatchEvent[] = [];
      for (const ev of events) {
        if (ev.id > lastEventIdRef.current) {
          newEvents.push(ev);
          if (ev.id > newMax) newMax = ev.id;
          hasNew = true;
        }
      }
      if (!hasNew) return;

      lastEventIdRef.current = Math.max(lastEventIdRef.current, newMax);
      systemOffsetRef.current = 0;
      setEventLines(buildCommentary(events, ctxRef.current));

      let forcePublish = false;
      let lastGoalEv: MatchEvent | null = null;
      for (const ev of newEvents) {
        switch (ev.type) {
          case 'goal':
            lastGoalEv = ev;
            forcePublish = true;
            break;
          case 'half_time':
          case 'full_time':
          case 'penalty_awarded':
          case 'yellow_card':
          case 'red_card':
          case 'substitution':
            forcePublish = true;
            break;
          default:
            break;
        }
      }
      if (lastGoalEv) {
        // Use the snapshot at detection time: engine pauses at the goal restart,
        // and detail.homeGoals/awayGoals is authoritative for the new score.
        const pres = buildGoalPresentation(lastGoalEv, snap, config, homeClub, awayClub, userSide);
        triggerGoalOverlay(pres);
      }
      if (forcePublish) publishHudNow(snap);
    };

    const frame = (now: number): void => {
      if (!mountedRef.current) return;
      rafRef.current = requestAnimationFrame(frame);

      if (firstFrameRef.current) {
        firstFrameRef.current = false;
        lastTsRef.current = now;
      }
      let dt = (now - lastTsRef.current) / 1000;
      lastTsRef.current = now;
      if (!Number.isFinite(dt) || dt < 0) dt = 0;
      if (dt > 0.12) dt = 0.12;

      const eng = engineRef.current;
      const before = eng.getSnapshot();
      const phase = before.phase;
      const blocked =
        pausedRef.current ||
        drawerRef.current !== null ||
        statsOpenRef.current ||
        goalRef.current !== null ||
        now < afterglowUntilRef.current ||
        phase === 'halftime' ||
        phase === 'fulltime';

      let snap: MatchSnapshot = before;
      if (!blocked) {
        const scale = MATCH_CLOCK_SCALE * speedRef.current;
        accRef.current += dt * scale;
        let ticks = Math.floor(accRef.current / MATCH_TICK);
        if (ticks > MAX_TICKS_PER_FRAME) {
          ticks = MAX_TICKS_PER_FRAME;
          accRef.current = 0;
        } else {
          accRef.current -= ticks * MATCH_TICK;
        }
        for (let i = 0; i < ticks; i++) {
          eng.step();
        }
        if (ticks > 0) snap = eng.getSnapshot();
      } else {
        accRef.current = 0;
      }

      // Event detection (goal overlay, commentary, forced HUD publish).
      processEvents(snap);

      // Phase change → publish immediately (half-time / full-time panels appear promptly).
      if (snap.phase !== lastPhaseRef.current) {
        lastPhaseRef.current = snap.phase;
        publishHudNow(snap);
      }

      // "Running" flag for the LIVE indicator.
      const nextRunning = !blocked && snap.phase !== 'halftime' && snap.phase !== 'fulltime';
      if (nextRunning !== runningRef.current) {
        runningRef.current = nextRunning;
        setRunning(nextRunning);
      }

      // Throttled HUD publish (~12 Hz).
      if (now - lastHudPublishRef.current >= HUD_INTERVAL_MS) {
        publishHudNow(snap);
      }
    };

    rafRef.current = requestAnimationFrame(frame);
    return () => {
      mountedRef.current = false;
      cancelAnimationFrame(rafRef.current);
      if (goalTimerRef.current !== null) {
        window.clearTimeout(goalTimerRef.current);
        goalTimerRef.current = null;
      }
    };
    // Engine + clubs are fixed for the lifetime of a match; MatchScreen remounts per match.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Full-time beat → onComplete exactly once ───────────────────────────────
  useEffect(() => {
    if (hud.phase !== 'fulltime' || goal !== null) return;
    if (completeCalledRef.current) return;
    const timer = window.setTimeout(() => {
      if (completeCalledRef.current) return;
      completeCalledRef.current = true;
      onCompleteRef.current(engineRef.current.getResult());
    }, FULLTIME_BEAT_MS);
    return () => window.clearTimeout(timer);
  }, [hud.phase, goal]);

  // ── Cleanup toast timer on unmount ─────────────────────────────────────────
  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // ── Keyboard shortcuts: Space pause, Esc close top overlay, 1–7 speed ──────
  const actionsRef = useRef({
    togglePause,
    dismissGoal,
    closeStats,
    closeDrawer,
    setPausedSafe,
    setSpeed,
    statsOpenRef,
    drawerRef,
    pausedRef,
    goalRef,
  });
  actionsRef.current = {
    togglePause,
    dismissGoal,
    closeStats,
    closeDrawer,
    setPausedSafe,
    setSpeed,
    statsOpenRef,
    drawerRef,
    pausedRef,
    goalRef,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase() ?? '';
      const typing =
        tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable === true;
      if (typing) return;
      const a = actionsRef.current;

      if (e.code === 'Escape') {
        if (a.goalRef.current) {
          e.preventDefault();
          a.dismissGoal();
        } else if (a.statsOpenRef.current) {
          e.preventDefault();
          a.closeStats();
        } else if (a.drawerRef.current) {
          e.preventDefault();
          a.closeDrawer();
        } else if (a.pausedRef.current) {
          e.preventDefault();
          a.setPausedSafe(false);
        }
        return;
      }

      // Space is the global pause/resume shortcut. Inside dialogs/drawers we let
      // the focused control handle Space natively (keyboard accessibility); when
      // focus is on a dock/control button behind the HUD we still hijack Space so
      // the shortcut never re-triggers the last-clicked button instead.
      const onInteractive = tag === 'button' || tag === 'a' || tag === 'summary' || target?.getAttribute('role') === 'button';
      const insideDialog = Boolean(target?.closest?.('.ov, .drawer, .goal-ov, .full-ov, .drawer-ov'));
      if (e.code === 'Space') {
        if (onInteractive && insideDialog) return;
        e.preventDefault();
        a.togglePause();
        return;
      }
      const speedKey = /^(?:Digit|Numpad)([1-7])$/.exec(e.code);
      if (speedKey) {
        e.preventDefault();
        const chosen = PLAYBACK_SPEEDS[Number(speedKey[1]) - 1];
        if (chosen !== undefined) a.setSpeed(chosen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Stable getSnapshot for 2D/3D renderers.
  const getSnapshot = useCallback(() => engineRef.current.getSnapshot(), []);

  return {
    engine,
    config,
    homeClub,
    awayClub,
    userSide,
    getSnapshot,
    hud,
    lines,
    goal,
    dismissGoal,
    paused,
    togglePause,
    setPaused: setPausedSafe,
    speed,
    setSpeed,
    view,
    setView,
    drawer,
    openDrawer,
    closeDrawer,
    statsOpen,
    openStats,
    closeStats,
    goalPulse,
    running,
    applyTactics,
    substitute,
    startSecondHalf,
    toast,
    pushToast,
    clearToast,
  };
}
