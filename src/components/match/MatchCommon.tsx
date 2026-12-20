/**
 * Small presentational primitives shared by the match HUD, overlays and drawers.
 */
import { Fragment, useEffect, useState, type CSSProperties } from 'react';
import type { TeamStats } from '../../game/types';
import {
  PLAYBACK_SPEEDS,
  TARGET_DURATION_PRESETS,
  formatPlaybackSpeed,
  speedForTargetMinutes,
  targetMinutesForSpeed,
  type PlaybackSpeed,
} from '../../game/playback';
import { VIEW_OPTIONS, type ViewMode } from '../../hooks/useMatchPlayback';
import type { KitPalette } from './kit';
import { possessionSplit, type StatRowDef } from './stats';

// ─────────────────────────────────────────────────────────────────────────────
// Possession bar
// ─────────────────────────────────────────────────────────────────────────────

export interface PossessionBarProps {
  stats: { home: TeamStats; away: TeamStats };
  homeKit: KitPalette;
  awayKit: KitPalette;
  /** Compact variant used in the side card; large variant in overlays. */
  size?: 'sm' | 'lg';
}

export function PossessionBar({ stats, homeKit, awayKit, size = 'sm' }: PossessionBarProps) {
  const { home, away } = possessionSplit(stats);
  return (
    <div className={`poss poss--${size}`}>
      <div className="poss__row">
        <span className="poss__pct" style={{ color: homeKit.bar }}>
          {home}%
        </span>
        <span className="poss__label">
          控球率 <i>POSSESSION</i>
        </span>
        <span className="poss__pct" style={{ color: awayKit.bar }}>
          {away}%
        </span>
      </div>
      <div className="poss__track" role="img" aria-label={`控球率：主队 ${home}%，客队 ${away}%`}>
        <span className="poss__fill" style={{ width: `${home}%`, background: homeKit.bar }} />
        <span className="poss__fill" style={{ width: `${away}%`, background: awayKit.bar }} />
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Comparison rows (label + dual bar + values)
// ─────────────────────────────────────────────────────────────────────────────

export interface StatRowListProps {
  rows: StatRowDef[];
  homeKit: KitPalette;
  awayKit: KitPalette;
  size?: 'sm' | 'lg';
  className?: string;
}

export function StatRowList({ rows, homeKit, awayKit, size = 'sm', className }: StatRowListProps) {
  return (
    <div className={`srows srows--${size} ${className ?? ''}`.trim()}>
      {rows.map((r) => (
        <div className="srow" key={r.key}>
          <span className="srow__v srow__v--home">{r.homeText}</span>
          <div className="srow__mid">
            <div className="srow__labels">
              <span className="srow__label">{r.label}</span>
              <span className="srow__en">{r.en}</span>
            </div>
            <div className="srow__bar" aria-hidden="true">
              {r.homePct > 0 && <span className="srow__fill" style={{ width: `${r.homePct}%`, background: homeKit.bar }} />}
              {r.awayPct > 0 && <span className="srow__fill" style={{ width: `${r.awayPct}%`, background: awayKit.bar }} />}
            </div>
          </div>
          <span className="srow__v srow__v--away">{r.awayText}</span>
        </div>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Segmented controls
// ─────────────────────────────────────────────────────────────────────────────

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

export interface SegmentedProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  /** Accent style: lime (default) or team kit. */
  tone?: 'lime' | 'kit';
  style?: CSSProperties;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
  tone = 'lime',
  style,
}: SegmentedProps<T>) {
  return (
    <div className={`segseg segseg--${tone} ${className ?? ''}`.trim()} role="group" aria-label={ariaLabel} style={style}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            className={`segseg__btn ${active ? 'is-active' : ''}`}
            aria-pressed={active}
            title={opt.hint}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Speed & view switchers (dock + pause panel reuse)
// ─────────────────────────────────────────────────────────────────────────────

export interface SpeedSwitcherProps {
  value: PlaybackSpeed;
  onChange: (value: PlaybackSpeed) => void;
  className?: string;
}

export function SpeedSwitcher({ value, onChange, className }: SpeedSwitcherProps) {
  const preset = PLAYBACK_SPEEDS as readonly number[];
  const speeds = preset.includes(value) ? [...preset] : [...preset, value].sort((a, b) => a - b);
  return (
    <div className={`speedsw ${className ?? ''}`.trim()} role="group" aria-label="比赛速度">
      {speeds.map((s) => {
        const shortcut = preset.indexOf(s);
        const minutes = Math.max(1, Math.round(targetMinutesForSpeed(s)));
        return (
          <button
            key={s}
            type="button"
            className={`speedsw__btn ${value === s ? 'is-active' : ''}`}
            aria-pressed={value === s}
            title={`${s === 1 ? '真实速度 · ' : ''}${formatPlaybackSpeed(s)} 速度${
              shortcut >= 0 ? `（快捷键 ${shortcut + 1}）` : ''
            } · 全场约 ${minutes} 分钟`}
            onClick={() => onChange(s)}
          >
            {formatPlaybackSpeed(s)}
          </button>
        );
      })}
    </div>
  );
}

export interface DurationSwitcherProps {
  speed: PlaybackSpeed;
  onChange: (value: PlaybackSpeed) => void;
  className?: string;
}

/**
 * Pick the wall-clock length of a full match. This is only a convenience
 * mapping to the playback multiplier (90 / target minutes) — it never changes
 * the engine's 90-minute rules. The custom field accepts 1–90 minutes.
 */
export function DurationSwitcher({ speed, onChange, className }: DurationSwitcherProps) {
  const target = targetMinutesForSpeed(speed);
  const rounded = Math.round(target * 10) / 10;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(rounded));

  useEffect(() => {
    if (!editing) setDraft(String(rounded));
  }, [rounded, editing]);

  const commit = (raw: string): void => {
    const minutes = Number(raw);
    if (Number.isFinite(minutes) && minutes >= 1 && minutes <= 90) {
      onChange(speedForTargetMinutes(minutes));
    }
  };

  return (
    <div
      className={`dursw ${className ?? ''}`.trim()}
      role="group"
      aria-label="本场用时（约，净比赛时间）"
      title="按 90 分钟比赛折算的净观看时长；不含补时、进球停顿和中场休息"
    >
      {TARGET_DURATION_PRESETS.map((minutes) => {
        const active = Math.abs(target - minutes) < 0.05;
        return (
          <button
            key={minutes}
            type="button"
            className={`dursw__btn ${active ? 'is-active' : ''}`}
            aria-pressed={active}
            title={`本场约 ${minutes} 分钟（${formatPlaybackSpeed(speedForTargetMinutes(minutes))}${
              minutes === 90 ? '，真实速度' : ''
            }）`}
            onClick={() => onChange(speedForTargetMinutes(minutes))}
          >
            {minutes}′
          </button>
        );
      })}
      <label className="dursw__custom">
        <span>自定义</span>
        <input
          className="dursw__input"
          type="number"
          min={1}
          max={90}
          step={0.5}
          inputMode="decimal"
          aria-label="自定义本场用时（分钟）"
          value={draft}
          onFocus={() => setEditing(true)}
          onChange={(e) => {
            setDraft(e.target.value);
            commit(e.target.value);
          }}
          onBlur={() => {
            setEditing(false);
            setDraft(String(rounded));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        <span>分钟</span>
      </label>
    </div>
  );
}

export interface ViewSwitcherProps {
  value: ViewMode;
  onChange: (value: ViewMode) => void;
  className?: string;
  /** Optional availability override (e.g. 3D unavailable fallback). */
  disabledValues?: ViewMode[];
}

export function ViewSwitcher({ value, onChange, className, disabledValues }: ViewSwitcherProps) {
  return (
    <div className={`viewsw ${className ?? ''}`.trim()} role="group" aria-label="比赛视角">
      {VIEW_OPTIONS.map((opt, i) => {
        const active = opt.value === value;
        const disabled = disabledValues?.includes(opt.value) ?? false;
        return (
          <Fragment key={opt.value}>
            {i === 3 && <span className="viewsw__sep" aria-hidden="true" />}
            <button
              type="button"
              className={`viewsw__btn ${active ? 'is-active' : ''}`}
              aria-pressed={active}
              title={opt.hint}
              disabled={disabled}
              onClick={() => onChange(opt.value)}
            >
              {opt.label}
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Misc
// ─────────────────────────────────────────────────────────────────────────────

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="mkbd">{children}</kbd>;
}

export function halfLabel(half: 1 | 2, phase: string): string {
  if (phase === 'halftime') return '中场休息';
  if (phase === 'fulltime') return '全场结束';
  return half === 1 ? '上半场' : '下半场';
}
