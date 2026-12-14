/**
 * In-match management: right-side drawer with live tactics + substitutions.
 * `TacticsPanel`, `QuickTactics` and `SubsPanel` are exported for the half-time
 * panel so both surfaces share the exact same controls and validation.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  Check,
  Play,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import {
  LINE_OPTIONS,
  MENTALITY_OPTIONS,
  MAX_SUBS,
  PASSING_OPTIONS,
  POSITION_LABELS,
  PRESSING_OPTIONS,
  TACTIC_PRESETS,
  TEMPO_OPTIONS,
  WIDTH_OPTIONS,
} from '../../game/constants';
import { getFormation } from '../../game/formations';
import { clamp, ratingTone } from '../../game/format';
import type { MatchPlayerSnapshot, Player, Tactics, TeamSide } from '../../game/types';
import type { DrawerKind, MatchPlaybackApi } from '../../hooks/useMatchPlayback';
import { Crest } from '../ui/Crest';
import { Segmented, halfLabel } from './MatchCommon';

// ─────────────────────────────────────────────────────────────────────────────
// Tactics definitions
// ─────────────────────────────────────────────────────────────────────────────

type TacticsKey = keyof Tactics;

interface TacticRowDef {
  key: TacticsKey;
  label: string;
  en: string;
  options: { value: string; label: string; hint: string }[];
}

const TACTIC_ROWS: TacticRowDef[] = [
  { key: 'mentality', label: '心态', en: 'MENTALITY', options: MENTALITY_OPTIONS },
  { key: 'pressing', label: '逼抢', en: 'PRESSING', options: PRESSING_OPTIONS },
  { key: 'tempo', label: '节奏', en: 'TEMPO', options: TEMPO_OPTIONS },
  { key: 'width', label: '宽度', en: 'WIDTH', options: WIDTH_OPTIONS },
  { key: 'line', label: '防线', en: 'DEFENSIVE LINE', options: LINE_OPTIONS },
  { key: 'passing', label: '传球', en: 'PASSING', options: PASSING_OPTIONS },
];

const QUICK_KEYS: TacticsKey[] = ['mentality', 'pressing', 'tempo'];

function labelOf(options: { value: string; label: string }[], value: string): string {
  return options.find((o) => o.value === value)?.label ?? value;
}

function hintOf(options: { value: string; label: string; hint: string }[], value: string): string {
  return options.find((o) => o.value === value)?.hint ?? '';
}

const WIDTH_WORD: Record<string, string> = { narrow: '收窄', normal: '标准', wide: '拉开' };
const LINE_WORD: Record<string, string> = { deep: '回收', standard: '标准', high: '前压' };

function tacticsSummary(t: Tactics): string {
  return [
    `心态：${labelOf(MENTALITY_OPTIONS, t.mentality)}`,
    `逼抢：${labelOf(PRESSING_OPTIONS, t.pressing)}`,
    `节奏：${labelOf(TEMPO_OPTIONS, t.tempo)}速`,
    `宽度：${WIDTH_WORD[t.width] ?? labelOf(WIDTH_OPTIONS, t.width)}`,
    `防线：${LINE_WORD[t.line] ?? labelOf(LINE_OPTIONS, t.line)}`,
    `传球：${labelOf(PASSING_OPTIONS, t.passing)}`,
  ].join(' · ');
}

function isPresetActive(t: Tactics, preset: Tactics): boolean {
  return (Object.keys(preset) as TacticsKey[]).every((k) => t[k] === preset[k]);
}

function teamShortName(api: MatchPlaybackApi, side: TeamSide): string {
  const club = side === 'home' ? api.homeClub : api.awayClub;
  return club.shortName || club.name;
}

// ─────────────────────────────────────────────────────────────────────────────
// Tactics rows
// ─────────────────────────────────────────────────────────────────────────────

interface TacticRowsProps {
  api: MatchPlaybackApi;
  keys: TacticsKey[];
}

function TacticRows({ api, keys }: TacticRowsProps) {
  const side = api.userSide;
  const tactics = api.hud.tactics[side];
  const rows = TACTIC_ROWS.filter((r) => keys.includes(r.key));
  return (
    <div className="trows">
      {rows.map((row) => {
        const value = tactics[row.key] as string;
        const hint = hintOf(row.options, value);
        return (
          <div className="trow" key={row.key}>
            <div className="trow__head">
              <div className="trow__title">
                <span className="trow__label">{row.label}</span>
                <span className="trow__en">{row.en}</span>
              </div>
              <span className="trow__hint">{hint}</span>
            </div>
            <Segmented
              ariaLabel={`${row.label}调整`}
              options={row.options.map((o) => ({ value: o.value, label: o.label, hint: o.hint }))}
              value={value}
              onChange={(next) => api.applyTactics({ [row.key]: next } as Partial<Tactics>)}
              className="trow__seg"
            />
          </div>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Quick tactics (half-time panel)
// ─────────────────────────────────────────────────────────────────────────────

export interface QuickTacticsProps {
  api: MatchPlaybackApi;
  onMore?: () => void;
}

export function QuickTactics({ api, onMore }: QuickTacticsProps) {
  return (
    <div className="qtac">
      <TacticRows api={api} keys={QUICK_KEYS} />
      <div className="qtac__foot">
        <span className="qtac__note">调整即时生效，球员会在数秒内做出反应。</span>
        {onMore && (
          <button type="button" className="qtac__more" onClick={onMore}>
            <SlidersHorizontal size={13} /> 更多战术选项
          </button>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Full tactics panel (drawer)
// ─────────────────────────────────────────────────────────────────────────────

export interface TacticsPanelProps {
  api: MatchPlaybackApi;
}

export function TacticsPanel({ api }: TacticsPanelProps) {
  const side = api.userSide;
  const club = side === 'home' ? api.homeClub : api.awayClub;
  const tactics = api.hud.tactics[side];
  const setup = side === 'home' ? api.config.homeSetup : api.config.awaySetup;
  const formation = getFormation(setup.formation);
  const presetMatch = TACTIC_PRESETS.find((p) => isPresetActive(tactics, p.tactics)) ?? null;

  return (
    <div className="tp">
      <div className="tp__summary">
        <div className="tp__summary-head">
          <span className="tp__summary-kicker">当前指令 · GAME PLAN</span>
          <span className="tp__formation">
            阵型 {formation.name} <i>赛中不可更改</i>
          </span>
        </div>
        <div className="tp__summary-text">{tacticsSummary(tactics)}</div>
      </div>

      <div className="tp__section">
        <div className="tp__section-head">
          <span className="tp__section-title">快速预设</span>
          <span className="tp__section-sub">PRESETS · 一键切换整套比赛计划</span>
        </div>
        <div className="tp__presets">
          {TACTIC_PRESETS.map((p) => {
            const active = presetMatch?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                className={`tpreset ${active ? 'is-active' : ''}`}
                title={p.tagline}
                aria-pressed={active}
                onClick={() => api.applyTactics(p.tactics)}
              >
                <span className="tpreset__name">{p.name}</span>
                <span className="tpreset__tag">{p.tagline}</span>
                {active && (
                  <span className="tpreset__check">
                    <Check size={11} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="tp__section">
        <div className="tp__section-head">
          <span className="tp__section-title">临场指令</span>
          <span className="tp__section-sub">INSTRUCTIONS · 点击即生效</span>
        </div>
        <TacticRows api={api} keys={TACTIC_ROWS.map((r) => r.key)} />
      </div>

      <div className="tp__note">
        <Crest club={club} size={22} />
        <p>
          你正在执教 <b>{club.shortName || club.name}</b>。战术变化会即时写入比赛引擎，对手 AI 也会随之调整；换人名额与阵容请在「换人调整」中操作。
        </p>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Substitutions
// ─────────────────────────────────────────────────────────────────────────────

function staminaTone(v: number): string {
  if (v >= 65) return '#d2ff5c';
  if (v >= 42) return '#f3c56b';
  return '#ff6a48';
}

export interface SubsPanelProps {
  api: MatchPlaybackApi;
}

export function SubsPanel({ api }: SubsPanelProps) {
  const side = api.userSide;
  const [outId, setOutId] = useState<string | null>(null);
  const [inId, setInId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [justDone, setJustDone] = useState<string | null>(null);

  const players = api.hud.players;
  const used = api.hud.subsUsed[side] ?? 0;
  const remaining = Math.max(0, MAX_SUBS - used);
  const benchIds = api.hud.bench[side] ?? [];
  const setup = side === 'home' ? api.config.homeSetup : api.config.awaySetup;
  const formation = getFormation(setup.formation);
  const userClub = side === 'home' ? api.homeClub : api.awayClub;

  // On-pitch players ordered by formation slot.
  const onPitch = useMemo(() => {
    const own = players.filter((p) => p.team === side);
    const ordered: MatchPlayerSnapshot[] = [];
    const seen = new Set<string>();
    for (const slot of formation.slots) {
      const p = own.find((pl) => pl.slotId === slot.id && !seen.has(pl.id));
      if (p) {
        ordered.push(p);
        seen.add(p.id);
      }
    }
    for (const p of own) if (!seen.has(p.id)) ordered.push(p);
    return ordered;
  }, [players, side, formation]);

  const bench = useMemo(() => {
    const list: Player[] = [];
    for (const id of benchIds) {
      const p = api.config.players[id];
      if (p) list.push(p);
    }
    return list;
  }, [benchIds, api.config.players]);

  const onPitchKey = onPitch.map((p) => p.id).join('|');
  const benchKey = benchIds.join('|');

  // Selections become invalid when the bench / pitch changes (e.g. after a sub).
  useEffect(() => {
    if (outId && !onPitchKey.split('|').includes(outId)) setOutId(null);
  }, [outId, onPitchKey]);
  useEffect(() => {
    if (inId && !benchKey.split('|').includes(inId)) setInId(null);
  }, [inId, benchKey]);

  // Clear "done" flash shortly after a successful sub.
  useEffect(() => {
    if (!justDone) return;
    const t = window.setTimeout(() => setJustDone(null), 2400);
    return () => window.clearTimeout(t);
  }, [justDone]);

  const canConfirm = Boolean(outId && inId && remaining > 0);
  const outPlayer = outId ? api.config.players[outId] : null;
  const inPlayer = inId ? api.config.players[inId] : null;

  const confirm = (): void => {
    if (!outId || !inId) return;
    const res = api.substitute(outId, inId);
    if (res.ok) {
      setError(null);
      setJustDone(res.message);
      setOutId(null);
      setInId(null);
    } else {
      setError(res.message);
      setJustDone(null);
    }
  };

  const disabledAll = remaining <= 0;

  return (
    <div className="subs">
      <div className="subs__summary">
        <div className="subs__count">
          <span className="subs__count-label">已用换人</span>
          <span className="subs__count-num">
            {used}
            <i>/{MAX_SUBS}</i>
          </span>
        </div>
        <div className="subs__pips" aria-hidden="true">
          {Array.from({ length: MAX_SUBS }).map((_, i) => (
            <span key={i} className={`subs__pip ${i < used ? 'is-used' : i < used + remaining ? 'is-left' : ''}`} />
          ))}
        </div>
        <span className={`subs__remain ${remaining === 0 ? 'is-none' : ''}`}>
          {remaining === 0 ? '名额已用完' : `剩余 ${remaining} 个名额`}
        </span>
      </div>

      <div className="subs__legend">
        <span className="subs__legend-team">
          <Crest club={userClub} size={20} /> {userClub.shortName || userClub.name}
        </span>
        <span className="subs__legend-hint">仅可调整你的球队 · 最多 {MAX_SUBS} 次换人</span>
      </div>

      <div className="subs__cols">
        <section className="subs__col" aria-label="场上球员">
          <div className="subs__col-head">
            <span>
              场上球员 <i>ON PITCH</i>
            </span>
            <span className="subs__col-tag subs__col-tag--out">换下</span>
          </div>
          <div className="subs__list" role="listbox" aria-label="选择被换下的球员">
            {onPitch.map((p) => {
              const selected = outId === p.id;
              const tone = ratingTone(p.rating);
              return (
                <button
                  key={p.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={disabledAll}
                  className={`subs__player ${selected ? 'is-selected is-out' : ''}`}
                  onClick={() => {
                    setOutId(selected ? null : p.id);
                    setError(null);
                    setJustDone(null);
                  }}
                >
                  <span className="subs__num">{p.number}</span>
                  <span className="subs__pinfo">
                    <span className="subs__pname">
                      {p.name}
                      <span className="subs__pos">{POSITION_LABELS[p.position] ?? p.position}</span>
                    </span>
                    <span className="subs__pmeta">
                      <span className={`subs__rating subs__rating--${tone}`}>{p.rating.toFixed(1)}</span>
                      <span className="subs__stam" title={`体能 ${Math.round(p.stamina)}`}>
                        <i style={{ width: `${clamp(p.stamina, 0, 100)}%`, background: staminaTone(p.stamina) }} />
                      </span>
                    </span>
                  </span>
                  {selected && (
                    <span className="subs__mark">
                      <Check size={12} />
                    </span>
                  )}
                </button>
              );
            })}
            {onPitch.length === 0 && <div className="subs__empty">暂无场上球员数据</div>}
          </div>
        </section>

        <div className="subs__arrow" aria-hidden="true">
          <span className="subs__arrow-line" />
          <ArrowRight size={15} />
        </div>

        <section className="subs__col" aria-label="替补席">
          <div className="subs__col-head">
            <span>
              替补席 <i>BENCH</i>
            </span>
            <span className="subs__col-tag subs__col-tag--in">换上</span>
          </div>
          <div className="subs__list" role="listbox" aria-label="选择替补登场的球员">
            {bench.map((p) => {
              const selected = inId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={disabledAll}
                  className={`subs__player ${selected ? 'is-selected is-in' : ''}`}
                  onClick={() => {
                    setInId(selected ? null : p.id);
                    setError(null);
                    setJustDone(null);
                  }}
                >
                  <span className="subs__num subs__num--bench">{p.number}</span>
                  <span className="subs__pinfo">
                    <span className="subs__pname">
                      {p.name}
                      <span className="subs__pos">{POSITION_LABELS[p.position] ?? p.position}</span>
                    </span>
                    <span className="subs__pmeta">
                      <span className="subs__ovr">OVR {p.ovr}</span>
                      <span className="subs__form">状态 {p.form >= 70 ? '火热' : p.form >= 50 ? '平稳' : '一般'}</span>
                    </span>
                  </span>
                  {selected && (
                    <span className="subs__mark">
                      <Check size={12} />
                    </span>
                  )}
                </button>
              );
            })}
            {bench.length === 0 && (
              <div className="subs__empty">
                <Users size={18} />
                <span>替补席已无人可用</span>
              </div>
            )}
          </div>
        </section>
      </div>

      <div className="subs__bar">
        <div className="subs__pick">
          {outPlayer ? (
            <span className="subs__pick-chip subs__pick-chip--out">
              <i>OUT</i>
              {outPlayer.name}
            </span>
          ) : (
            <span className="subs__pick-empty">① 选择被换下的球员</span>
          )}
          <ArrowRight size={12} className="subs__pick-arrow" />
          {inPlayer ? (
            <span className="subs__pick-chip subs__pick-chip--in">
              <i>IN</i>
              {inPlayer.name}
            </span>
          ) : (
            <span className="subs__pick-empty">② 选择替补登场的球员</span>
          )}
        </div>
        <button
          type="button"
          className="btn btn--primary btn--sm subs__confirm"
          onClick={confirm}
          disabled={!canConfirm}
          title={remaining <= 0 ? '换人名额已用完' : !canConfirm ? '请先选择换下与换上的球员' : undefined}
        >
          <ArrowLeftRight size={14} /> 确认换人
        </button>
      </div>

      {error && (
        <div className="subs__error" role="alert">
          <AlertCircle size={13} /> {error}
        </div>
      )}
      {justDone && !error && (
        <div className="subs__done" role="status">
          <Check size={13} /> {justDone}
        </div>
      )}
      {remaining <= 0 && (
        <div className="subs__note">换人名额已用完（每队最多 {MAX_SUBS} 人），你仍可继续调整战术。</div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Drawer shell
// ─────────────────────────────────────────────────────────────────────────────

export interface TacticsDrawerProps {
  api: MatchPlaybackApi;
  initialTab: DrawerKind;
  onClose: () => void;
  onResume: () => void;
}

export function TacticsDrawer({ api, initialTab, onClose, onResume }: TacticsDrawerProps) {
  const [tab, setTab] = useState<DrawerKind>(initialTab);
  const side = api.userSide;
  const club = side === 'home' ? api.homeClub : api.awayClub;
  const used = api.hud.subsUsed[side] ?? 0;
  const atHalftime = api.hud.phase === 'halftime';
  const home = api.homeClub.shortName || api.homeClub.name;
  const away = api.awayClub.shortName || api.awayClub.name;

  // Keep the tab in sync if the parent switches the requested drawer kind.
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  return (
    <div className="ov drawer-ov" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="临场指挥">
        <header className="drawer__head">
          <div>
            <div className="eyebrow">IN-MATCH MANAGEMENT</div>
            <div className="drawer__title-row">
              <h2 className="drawer__title">临场指挥</h2>
              <span className="drawer__team">
                <Crest club={club} size={24} /> {club.shortName || club.name}
              </span>
            </div>
          </div>
          <button type="button" className="ovclose" onClick={onClose} aria-label="关闭临场指挥">
            <X size={18} />
          </button>
        </header>

        <div className="drawer__context">
          <span className="drawer__ctx-chip">
            {api.hud.clockLabel} · {halfLabel(api.hud.half, api.hud.phase)}
          </span>
          <span className="drawer__ctx-score">
            {home} <b>{api.hud.score.home}</b> - <b>{api.hud.score.away}</b> {away}
          </span>
          <span className="drawer__ctx-subs">
            换人 {used}/{MAX_SUBS}
          </span>
        </div>

        <div className="drawer__tabs" role="tablist" aria-label="临场指挥面板">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'tactics'}
            className={`drawer__tab ${tab === 'tactics' ? 'is-active' : ''}`}
            onClick={() => setTab('tactics')}
          >
            <SlidersHorizontal size={14} /> 战术调整
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'subs'}
            className={`drawer__tab ${tab === 'subs' ? 'is-active' : ''}`}
            onClick={() => setTab('subs')}
          >
            <ArrowLeftRight size={14} /> 换人调整
            <span className="drawer__tab-badge">
              {used}/{MAX_SUBS}
            </span>
          </button>
        </div>

        <div className="drawer__body">{tab === 'tactics' ? <TacticsPanel api={api} /> : <SubsPanel api={api} />}</div>

        <footer className="drawer__foot">
          <span className="drawer__hint">
            {tab === 'tactics' ? '调整即时生效，球员会在数秒内做出反应' : `换人名额 ${used}/${MAX_SUBS} · 仅可调整你的球队`}
          </span>
          <div className="drawer__foot-actions">
            <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>
              关闭
            </button>
            <button type="button" className="btn btn--primary btn--sm" onClick={onResume}>
              <Play size={13} fill="currentColor" /> {atHalftime ? '返回半场' : '继续比赛'}
            </button>
          </div>
        </footer>
      </aside>
    </div>
  );
}

// Re-export helpers that the half-time panel needs for its summary text.
export { teamShortName };
