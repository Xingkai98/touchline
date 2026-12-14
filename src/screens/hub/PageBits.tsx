import type { ReactNode } from 'react';
import { Search, SearchX, X } from 'lucide-react';
import { POSITION_GROUP, POSITION_LABELS } from '../../game/constants';
import type { Position, PositionGroup } from '../../game/types';

/* ─────────────────────────────────────────────────────────────────────────────
 * Shared presentational bits for the seven management pages.
 * Visual styling lives in hub-pages.css (the `hp-*` namespace).
 * ───────────────────────────────────────────────────────────────────────────── */

export type StatTone = 'lime' | 'gold' | 'coral' | 'sky' | 'plain';

export interface StatItem {
  key?: string;
  label: string;
  english?: string;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
  tone?: StatTone;
  icon?: ReactNode;
  /** Extra content rendered between the value and the sub-line (e.g. a meter). */
  children?: ReactNode;
}

/** Editorial summary ledger: 4 (or n) hairline-divided key figures. */
export function StatStrip({ items, ariaLabel }: { items: StatItem[]; ariaLabel?: string }) {
  return (
    <section className="hp-stats" aria-label={ariaLabel ?? '关键数据'}>
      {items.map((item, i) => (
        <div key={item.key ?? i} className={`hp-stat hp-stat--${item.tone ?? 'plain'}`}>
          <div className="hp-stat__top">
            <div className="hp-stat__labels">
              <span className="hp-stat__label">{item.label}</span>
              {item.english && <span className="hp-stat__en display">{item.english}</span>}
            </div>
            {item.icon && <span className="hp-stat__icon">{item.icon}</span>}
          </div>
          <div className="hp-stat__value-row">
            <span className="hp-stat__value num">{item.value}</span>
            {item.unit && <span className="hp-stat__unit">{item.unit}</span>}
          </div>
          {item.children && <div className="hp-stat__extra">{item.children}</div>}
          {item.sub && <div className="hp-stat__sub">{item.sub}</div>}
        </div>
      ))}
    </section>
  );
}

export interface PanelHeadProps {
  eyebrow?: string;
  title: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}

/** Consistent panel-level section header. */
export function PanelHead({ eyebrow, title, meta, action, icon, className }: PanelHeadProps) {
  return (
    <div className={`hp-panel-head${className ? ` ${className}` : ''}`}>
      <div className="hp-panel-head__main">
        {icon && <span className="hp-panel-head__icon">{icon}</span>}
        <div className="hp-panel-head__titles">
          {eyebrow && <div className="eyebrow eyebrow--plain hp-panel-head__eyebrow">{eyebrow}</div>}
          <h2 className="hp-panel-head__title display-cn">{title}</h2>
        </div>
      </div>
      {(meta || action) && (
        <div className="hp-panel-head__aside">
          {meta && <div className="hp-panel-head__meta">{meta}</div>}
          {action}
        </div>
      )}
    </div>
  );
}

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}

export function EmptyState({ icon, title, hint, action, compact }: EmptyStateProps) {
  return (
    <div className={`hp-empty${compact ? ' hp-empty--compact' : ''}`} role="status">
      <span className="hp-empty__icon">{icon ?? <SearchX size={22} />}</span>
      <strong className="hp-empty__title display-cn">{title}</strong>
      {hint && <p className="hp-empty__hint">{hint}</p>}
      {action && <div className="hp-empty__action">{action}</div>}
    </div>
  );
}

/* ── Position / overall / meters ───────────────────────────────────────────── */

const GROUP_TONE: Record<PositionGroup, 'gold' | 'sky' | 'lime' | 'coral'> = {
  GK: 'gold',
  DEF: 'sky',
  MID: 'lime',
  FWD: 'coral',
};

export function PosTag({ position, withLabel = false }: { position: Position; withLabel?: boolean }) {
  const tone = GROUP_TONE[POSITION_GROUP[position]];
  return (
    <span className="hp-pos-wrap">
      <span className={`hp-pos hp-pos--${tone}`}>
        <b>{position}</b>
      </span>
      {withLabel && <span className="hp-pos__cn">{POSITION_LABELS[position]}</span>}
    </span>
  );
}

export function ovrTone(v: number): 'elite' | 'high' | 'mid' | 'low' {
  if (v >= 85) return 'elite';
  if (v >= 80) return 'high';
  if (v >= 74) return 'mid';
  return 'low';
}

export function OvrVal({ value, className }: { value: number; className?: string }) {
  return <span className={`hp-ovr hp-ovr--${ovrTone(value)}${className ? ` ${className}` : ''}`}>{value}</span>;
}

export type MeterTone = 'lime' | 'coral' | 'sky' | 'gold' | 'ink';

export function Meter({
  value,
  tone = 'lime',
  thin,
  label,
}: {
  value: number;
  tone?: MeterTone;
  thin?: boolean;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <span
      className={`hp-meter hp-meter--${tone}${thin ? ' hp-meter--thin' : ''}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <i style={{ width: `${clamped}%` }} />
    </span>
  );
}

/* ── Filter pills / search / select ────────────────────────────────────────── */

export interface PillOption<T extends string> {
  value: T;
  label: string;
  count?: number;
  icon?: ReactNode;
}

export function FilterPills<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: PillOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="hp-pills" role="tablist" aria-label={ariaLabel}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={`hp-pill${active ? ' is-active' : ''}`}
            onClick={() => onChange(opt.value)}
          >
            {opt.icon && <span className="hp-pill__icon">{opt.icon}</span>}
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && <span className="hp-pill__count num">{opt.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SearchBox({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
}) {
  return (
    <label className="hp-search">
      <Search size={15} aria-hidden="true" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        spellCheck={false}
      />
      {value && (
        <button type="button" className="hp-search__clear" onClick={() => onChange('')} aria-label="清空搜索">
          <X size={13} />
        </button>
      )}
    </label>
  );
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

export function SelectBox<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  icon,
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  icon?: ReactNode;
}) {
  return (
    <label className="hp-select">
      {icon && <span className="hp-select__icon">{icon}</span>}
      <select value={value} onChange={(e) => onChange(e.target.value as T)} aria-label={ariaLabel}>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <svg className="hp-select__chev" width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
        <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </label>
  );
}
