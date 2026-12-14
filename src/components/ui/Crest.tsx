import { useId } from 'react';
import type { Club } from '../../game/types';

export interface CrestProps {
  club: Pick<Club, 'id' | 'colors' | 'pattern' | 'emblemChar' | 'name' | 'code'>;
  size?: number;
  className?: string;
  variant?: 'shield' | 'round';
}

function brightness(hex: string): number {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return (r * 299 + g * 587 + b * 114) / 1000;
}

const SHIELD_PATH = 'M32 2.5 L59.5 10.5 V33.5 C59.5 48.8 47.6 59.4 32 67.5 C16.4 59.4 4.5 48.8 4.5 33.5 V10.5 Z';

/** Custom procedural club crest — shield or roundel, driven by club colours + pattern. */
export function Crest({ club, size = 44, className, variant = 'shield' }: CrestProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9]/g, '');
  const c = club.colors;
  const bright = brightness(c.accent) > brightness(c.secondary) ? c.accent : c.secondary;
  const safeInk = brightness(bright) < 95 ? '#f2efe4' : bright;
  const w = size;
  const h = variant === 'round' ? size : Math.round((size * 72) / 64);

  const clipId = `crest-clip-${uid}`;
  const gradId = `crest-grad-${uid}`;
  const rimId = `crest-rim-${uid}`;
  const glowId = `crest-glow-${uid}`;

  const pattern = (
    <>
      {club.pattern === 'stripes' && (
        <g fill={c.secondary} opacity="0.82">
          <rect x="15" y="0" width="7" height="72" />
          <rect x="29" y="0" width="7" height="72" />
          <rect x="43" y="0" width="7" height="72" />
        </g>
      )}
      {club.pattern === 'sash' && (
        <g>
          <path d="M-4 54 L42 -2 L55 -2 L9 54 Z" fill={c.secondary} opacity="0.9" />
          <path d="M-4 61 L49 -2 L54 -2 L1 61 Z" fill={c.accent} opacity="0.9" />
        </g>
      )}
      {club.pattern === 'hoops' && (
        <g fill={c.secondary} opacity="0.82">
          <rect x="0" y="14" width="64" height="8" />
          <rect x="0" y="31" width="64" height="8" />
          <rect x="0" y="48" width="64" height="8" />
        </g>
      )}
      {club.pattern === 'halves' && (
        <g>
          <rect x="0" y="0" width="32" height="72" fill={c.secondary} opacity="0.92" />
          <rect x="30" y="0" width="3" height="72" fill={c.accent} opacity="0.9" />
        </g>
      )}
      {club.pattern === 'check' && (
        <g fill={c.secondary} opacity="0.75">
          <rect x="8" y="8" width="12" height="12" />
          <rect x="32" y="8" width="12" height="12" />
          <rect x="20" y="20" width="12" height="12" />
          <rect x="44" y="20" width="12" height="12" />
          <rect x="8" y="38" width="12" height="12" />
          <rect x="32" y="38" width="12" height="12" />
          <rect x="44" y="50" width="12" height="12" />
          <rect x="8" y="58" width="12" height="12" />
        </g>
      )}
      {club.pattern === 'solid' && (
        <g fill={c.accent} opacity="0.35">
          <path d="M-4 52 L52 -4 L64 -4 L64 8 L8 64 L-4 64 Z" />
          <path d="M20 72 L64 28 L64 38 L30 72 Z" opacity="0.6" />
        </g>
      )}
    </>
  );

  const frame = variant === 'round'
    ? { clip: 'circle(30px at 32px 32px)', outer: <circle cx="32" cy="32" r="29" fill="none" stroke={c.secondary} strokeWidth="2.5" />, inner: <circle cx="32" cy="32" r="24.5" fill="none" stroke={c.accent} strokeWidth="1" opacity="0.7" /> }
    : { clip: 'none', outer: <path d={SHIELD_PATH} fill="none" stroke={c.secondary} strokeWidth="2.6" strokeLinejoin="round" />, inner: <path d="M32 7 L55 13.6 V33.5 C55 46.3 45 55.9 32 62.8 C19 55.9 9 46.3 9 33.5 V13.6 Z" fill="none" stroke={c.accent} strokeWidth="1" opacity="0.75" /> };

  return (
    <svg
      width={w}
      height={h}
      viewBox={variant === 'round' ? '0 0 64 64' : '0 0 64 72'}
      className={className}
      role="img"
      aria-label={`${club.name} 队徽`}
      style={{ flex: '0 0 auto', filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.35))' }}
    >
      <defs>
        <clipPath id={clipId}>
          {variant === 'round' ? <circle cx="32" cy="32" r="29" /> : <path d={SHIELD_PATH} />}
        </clipPath>
        <linearGradient id={gradId} x1="0" y1="0" x2="0.7" y2="1">
          <stop offset="0%" stopColor={c.primary} />
          <stop offset="55%" stopColor={c.primary} />
          <stop offset="100%" stopColor="#050b08" stopOpacity="0.78" />
        </linearGradient>
        <linearGradient id={rimId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={c.secondary} />
          <stop offset="100%" stopColor={c.accent} />
        </linearGradient>
        <radialGradient id={glowId} cx="0.3" cy="0.15" r="0.8">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
          <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        <rect x="0" y="0" width="64" height={variant === 'round' ? 64 : 72} fill={c.primary} />
        {pattern}
        <rect x="0" y="0" width="64" height={variant === 'round' ? 64 : 72} fill={`url(#${gradId})`} opacity="0.55" />
        <rect x="0" y="0" width="64" height={variant === 'round' ? 64 : 72} fill={`url(#${glowId})`} />
        {variant === 'round' ? (
          <circle cx="32" cy="32" r="29" fill="none" stroke={`url(#${rimId})`} strokeWidth="3.2" />
        ) : (
          <path d={SHIELD_PATH} fill="none" stroke={`url(#${rimId})`} strokeWidth="3.2" strokeLinejoin="round" />
        )}
      </g>

      {frame.outer}
      {frame.inner}

      {/* centre roundel */}
      <g>
        <circle cx="32" cy={variant === 'round' ? 32 : 35} r="16.2" fill="#07100c" opacity="0.94" />
        <circle cx="32" cy={variant === 'round' ? 32 : 35} r="16.2" fill="none" stroke={c.accent} strokeWidth="1.2" opacity="0.9" />
        <circle cx="32" cy={variant === 'round' ? 32 : 35} r="13.4" fill="none" stroke={c.secondary} strokeWidth="0.7" opacity="0.5" />
        <text
          x="32"
          y={variant === 'round' ? 32 : 35}
          textAnchor="middle"
          dominantBaseline="central"
          fill={safeInk}
          style={{
            fontFamily: "'Manrope', 'PingFang SC', 'Microsoft YaHei', sans-serif",
            fontWeight: 800,
            fontSize: '19px',
            letterSpacing: '-0.02em',
          }}
        >
          {club.emblemChar}
        </text>
      </g>

      {variant === 'shield' && (
        <g>
          <path d="M32 6.2 L34.4 9.4 L32 12.6 L29.6 9.4 Z" fill={c.accent} />
          <path d="M27 59.2 L32 62.2 L37 59.2" fill="none" stroke={c.accent} strokeWidth="1.2" opacity="0.75" />
        </g>
      )}
    </svg>
  );
}
