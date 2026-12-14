/**
 * Match stats view-model helpers shared by the compact HUD card, the full
 * stats overlay and the half-time panel.
 */
import type { TeamStats } from '../../game/types';

export interface StatRowDef {
  key: string;
  label: string;
  en: string;
  home: number;
  away: number;
  homeText: string;
  awayText: string;
  /** Share of the combined metric (0–100) for the comparison bars. */
  homePct: number;
  awayPct: number;
}

export function passAccuracy(s: TeamStats): number {
  if (!s || !s.passes) return 0;
  return Math.round((s.passesCompleted / s.passes) * 100);
}

function share(home: number, away: number): [number, number] {
  const total = home + away;
  // No attempts yet → empty track rather than a misleading 50/50 bar.
  if (!Number.isFinite(total) || total <= 0) return [0, 0];
  return [(home / total) * 100, (away / total) * 100];
}

function row(
  key: string,
  label: string,
  en: string,
  home: number,
  away: number,
  format: 'int' | 'xg' | 'pct' = 'int',
): StatRowDef {
  const [hp, ap] = share(home, away);
  const fmt = (v: number): string => {
    if (format === 'xg') return (Number.isFinite(v) ? v : 0).toFixed(2);
    if (format === 'pct') return `${Math.round(Number.isFinite(v) ? v : 0)}%`;
    return String(Math.round(Number.isFinite(v) ? v : 0));
  };
  return {
    key,
    label,
    en,
    home: Number.isFinite(home) ? home : 0,
    away: Number.isFinite(away) ? away : 0,
    homeText: fmt(home),
    awayText: fmt(away),
    homePct: Number.isFinite(hp) ? hp : 50,
    awayPct: Number.isFinite(ap) ? ap : 50,
  };
}

/** Build every comparison row in display order. */
export function buildStatRows(stats: { home: TeamStats; away: TeamStats }): StatRowDef[] {
  const h = stats?.home ?? ({} as TeamStats);
  const a = stats?.away ?? ({} as TeamStats);
  return [
    row('shots', '射门', 'SHOTS', h.shots ?? 0, a.shots ?? 0),
    row('shotsOnTarget', '射正', 'ON TARGET', h.shotsOnTarget ?? 0, a.shotsOnTarget ?? 0),
    row('xg', '预期进球', 'xG', h.xg ?? 0, a.xg ?? 0, 'xg'),
    row('passes', '传球', 'PASSES', h.passes ?? 0, a.passes ?? 0),
    row('passAcc', '传球成功率', 'PASS ACC', passAccuracy(h), passAccuracy(a), 'pct'),
    row('tackles', '抢断', 'TACKLES', h.tackles ?? 0, a.tackles ?? 0),
    row('interceptions', '拦截', 'INTERCEPTIONS', h.interceptions ?? 0, a.interceptions ?? 0),
    row('fouls', '犯规', 'FOULS', h.fouls ?? 0, a.fouls ?? 0),
    row('corners', '角球', 'CORNERS', h.corners ?? 0, a.corners ?? 0),
    row('offsides', '越位', 'OFFSIDES', h.offsides ?? 0, a.offsides ?? 0),
    row('yellowCards', '黄牌', 'YELLOW', h.yellowCards ?? 0, a.yellowCards ?? 0),
    row('redCards', '红牌', 'RED', h.redCards ?? 0, a.redCards ?? 0),
    row('saves', '扑救', 'SAVES', h.saves ?? 0, a.saves ?? 0),
  ];
}

function pickRows(rows: StatRowDef[], keys: string[]): StatRowDef[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return keys.map((k) => byKey.get(k)).filter((r): r is StatRowDef => Boolean(r));
}

export const COMPACT_STAT_KEYS = ['shots', 'shotsOnTarget', 'xg', 'passAcc', 'fouls', 'corners'];

export const HALFTIME_STAT_KEYS = ['shots', 'shotsOnTarget', 'xg', 'passAcc', 'fouls', 'corners', 'offsides', 'saves'];

export const FULL_STAT_KEYS = [
  'shots',
  'shotsOnTarget',
  'xg',
  'passes',
  'passAcc',
  'tackles',
  'interceptions',
  'fouls',
  'corners',
  'offsides',
  'yellowCards',
  'redCards',
  'saves',
];

export function compactRows(stats: { home: TeamStats; away: TeamStats }): StatRowDef[] {
  return pickRows(buildStatRows(stats), COMPACT_STAT_KEYS);
}

export function halftimeRows(stats: { home: TeamStats; away: TeamStats }): StatRowDef[] {
  return pickRows(buildStatRows(stats), HALFTIME_STAT_KEYS);
}

export function fullRows(stats: { home: TeamStats; away: TeamStats }): StatRowDef[] {
  return pickRows(buildStatRows(stats), FULL_STAT_KEYS);
}

/** Possession split rounded so the two sides always total 100. */
export function possessionSplit(stats: { home: TeamStats; away: TeamStats }): { home: number; away: number } {
  const raw = stats?.home?.possession ?? 50;
  const clamped = Math.max(0, Math.min(100, raw));
  const home = Math.round(clamped);
  return { home, away: 100 - home };
}
