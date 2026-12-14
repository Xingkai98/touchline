import { useId } from 'react';
import type { Club, Player } from '../../game/types';

export interface PlayerAvatarProps {
  player: Pick<Player, 'avatarSeed' | 'name'>;
  club?: Pick<Club, 'colors'> | undefined;
  size?: number;
  className?: string;
  /** Show a team-coloured ring. */
  ring?: boolean;
}

const SKINS = ['#f0c7a2', '#e7b58c', '#d89b6f', '#bd7f54', '#99643f', '#724a2e'];
const HAIRS = ['#17130f', '#2a1e15', '#3c2a1b', '#0c0b0a', '#5a422c', '#7a6348'];
const BG = ['#163027', '#1a2a3d', '#2a2438', '#2c2418', '#1d2e2b', '#332019'];

function pick<T>(arr: T[], n: number): T {
  return arr[Math.abs(n) % arr.length];
}

/**
 * Procedural editorial portrait — deterministic from the player's seed so the
 * same player always looks the same across squad, tactics and matchday views.
 */
export function PlayerAvatar({ player, club, size = 40, className, ring = false }: PlayerAvatarProps) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, '');
  const seed = player.avatarSeed || 1;
  const skin = pick(SKINS, seed * 7 + 3);
  const hairColor = pick(HAIRS, Math.floor(seed / 3) + 1);
  const bg = pick(BG, Math.floor(seed / 5));
  const hairStyle = seed % 6;
  const eyeStyle = (seed >> 3) % 3;
  const hasBeard = seed % 7 === 0 || seed % 11 === 0;
  const smile = seed % 3 === 0;
  const jersey = club?.colors.primary ?? '#1c6b47';
  const accent = club?.colors.accent ?? '#d2ff5c';
  const secondary = club?.colors.secondary ?? '#f2efe4';
  const uid = `av-${raw}`;
  const clip = `${uid}-clip`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={className}
      role="img"
      aria-label={player.name}
      style={{ flex: '0 0 auto', borderRadius: '50%' }}
    >
      <defs>
        <clipPath id={clip}>
          <circle cx="24" cy="24" r="23" />
        </clipPath>
        <radialGradient id={`${uid}-bg`} cx="0.35" cy="0.2" r="0.9">
          <stop offset="0%" stopColor={bg} />
          <stop offset="100%" stopColor="#07100c" />
        </radialGradient>
        <linearGradient id={`${uid}-jersey`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={jersey} />
          <stop offset="100%" stopColor="#07100c" stopOpacity="0.72" />
        </linearGradient>
        <linearGradient id={`${uid}-skin`} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor={skin} />
          <stop offset="100%" stopColor={skin} stopOpacity="0.82" />
        </linearGradient>
      </defs>

      <g clipPath={`url(#${clip})`}>
        <rect width="48" height="48" fill={`url(#${uid}-bg)`} />
        <circle cx="37" cy="9" r="14" fill={accent} opacity="0.12" />
        <circle cx="10" cy="42" r="16" fill={jersey} opacity="0.24" />

        {/* shoulders / jersey */}
        <path d="M5 48 C6 39 12 35.5 19 34.5 L24 38 L29 34.5 C36 35.5 42 39 43 48 Z" fill={`url(#${uid}-jersey)`} />
        <path d="M19 34.5 L24 38 L21 42 L16 37 Z" fill={secondary} opacity="0.9" />
        <path d="M29 34.5 L24 38 L27 42 L32 37 Z" fill={secondary} opacity="0.9" />
        <path d="M24 38 L24 48" stroke={accent} strokeWidth="1.4" opacity="0.8" />
        <path d="M7 46 C10 40 14 37 17 36" fill="none" stroke={secondary} strokeWidth="1.2" opacity="0.55" />
        <path d="M41 46 C38 40 34 37 31 36" fill="none" stroke={secondary} strokeWidth="1.2" opacity="0.55" />

        {/* neck */}
        <path d="M19.5 31 L19.5 36.5 C19.5 39.5 28.5 39.5 28.5 36.5 L28.5 31 Z" fill={skin} />
        <path d="M19.5 34.5 C22 36.4 26 36.4 28.5 34.5 L28.5 37.2 C26 39 22 39 19.5 37.2 Z" fill="#000" opacity="0.18" />

        {/* ears */}
        <ellipse cx="13.2" cy="22.5" rx="2.3" ry="3.4" fill={skin} />
        <ellipse cx="34.8" cy="22.5" rx="2.3" ry="3.4" fill={skin} />
        <ellipse cx="13.5" cy="22.8" rx="1" ry="1.8" fill="#000" opacity="0.18" />
        <ellipse cx="34.5" cy="22.8" rx="1" ry="1.8" fill="#000" opacity="0.18" />

        {/* long hair behind head */}
        {hairStyle === 4 && (
          <path d="M12.5 20 C10.5 26 11 34 13.5 37 L35 37 C37.5 33 37.5 26 35.5 20 Z" fill={hairColor} />
        )}

        {/* head */}
        <path d="M14 21.5 C14 13.5 18.2 9.4 24 9.4 C29.8 9.4 34 13.5 34 21.5 C34 28.8 29.8 34.6 24 35.2 C18.2 34.6 14 28.8 14 21.5 Z" fill={`url(#${uid}-skin)`} />
        <path d="M24 9.4 C29.8 9.4 34 13.5 34 21.5 C34 24 33.2 26.4 31.9 28.4 C32.4 23.7 30.5 17.1 24 15.4 Z" fill="#000" opacity="0.11" />

        {/* hair */}
        {hairStyle === 0 && (
          <path d="M13.4 21 C12.7 13.4 17.5 7.5 24 7.5 C30.5 7.5 35.3 13.4 34.6 21 C33.7 17 30.8 14.6 27.6 13.8 C24 15 18.6 15.3 16.1 18 Z" fill={hairColor} />
        )}
        {hairStyle === 1 && (
          <path d="M13.7 19.6 C13.2 12.8 17.9 8.2 24 8.2 C30.1 8.2 34.8 12.8 34.3 19.6 C33 15 30 12.8 24 12.8 C18 12.8 15 15 13.7 19.6 Z" fill={hairColor} />
        )}
        {hairStyle === 2 && (
          <path d="M13.3 21.6 C12.4 13.6 17.4 7.5 24.7 7.8 C31.6 8.1 35.8 13.6 34.6 21.8 C33.6 18.4 32 15.7 28.9 14.3 C25.6 16.4 19.4 16.6 16.2 18.6 Z" fill={hairColor} />
        )}
        {hairStyle === 3 && (
          <g fill={hairColor}>
            <circle cx="15.6" cy="15" r="4.6" />
            <circle cx="20.4" cy="11.3" r="4.6" />
            <circle cx="26" cy="10.4" r="4.4" />
            <circle cx="31.2" cy="12.8" r="4.6" />
            <circle cx="34" cy="17.4" r="3.8" />
            <circle cx="14.2" cy="20.2" r="3" />
          </g>
        )}
        {hairStyle === 4 && (
          <path d="M13.6 21.4 C12.8 13.6 17.6 7.8 24 7.8 C30.4 7.8 35.2 13.6 34.4 21.4 C33.3 16.8 29.8 14.2 24 14.2 C18.2 14.2 14.7 16.8 13.6 21.4 Z" fill={hairColor} />
        )}
        {hairStyle === 5 && (
          <path d="M14.1 18.8 C15 12 19 8.6 24 8.6 C29 8.6 33 12 33.9 18.8 C32 14.8 29 13.1 24 13.1 C19 13.1 16 14.8 14.1 18.8 Z" fill={hairColor} opacity="0.85" />
        )}

        {/* eyebrows */}
        <path d={eyeStyle === 1 ? 'M17.6 20.1 L21.3 19.4' : 'M17.6 19.7 L21.2 20.1'} stroke={hairColor} strokeWidth="1.3" strokeLinecap="round" />
        <path d={eyeStyle === 1 ? 'M26.7 19.4 L30.4 20.1' : 'M26.8 20.1 L30.4 19.7'} stroke={hairColor} strokeWidth="1.3" strokeLinecap="round" />

        {/* eyes */}
        <ellipse cx="19.4" cy="22.6" rx="1.35" ry={eyeStyle === 2 ? 1.05 : 1.25} fill="#1b1410" />
        <ellipse cx="28.6" cy="22.6" rx="1.35" ry={eyeStyle === 2 ? 1.05 : 1.25} fill="#1b1410" />
        <circle cx="19.9" cy="22.2" r="0.42" fill="#fff" opacity="0.85" />
        <circle cx="29.1" cy="22.2" r="0.42" fill="#fff" opacity="0.85" />

        {/* nose */}
        <path d="M24 23.4 C23.6 25.2 23.2 26.2 22.7 27.2 C23.4 27.8 24.8 27.8 25.4 27.2" fill="none" stroke="#000" strokeOpacity="0.26" strokeWidth="1" strokeLinecap="round" />
        <path d="M23.2 28.2 C23.8 28.7 24.6 28.7 25.2 28.2" fill="none" stroke="#000" strokeOpacity="0.18" strokeWidth="0.9" strokeLinecap="round" />

        {/* mouth / beard */}
        {hasBeard && (
          <path d="M16.8 25.4 C17.3 31 20.3 34.2 24 34.4 C27.7 34.2 30.7 31 31.2 25.4 C29.5 28.2 27.2 29.3 24 29.3 C20.8 29.3 18.5 28.2 16.8 25.4 Z" fill={hairColor} opacity="0.8" />
        )}
        {smile ? (
          <path d="M20.8 30.4 C22.4 32.1 25.6 32.1 27.2 30.4" fill="none" stroke="#3a1c16" strokeWidth="1.25" strokeLinecap="round" />
        ) : (
          <path d="M21.1 31 C22.7 31.7 25.3 31.7 26.9 31" fill="none" stroke="#3a1c16" strokeWidth="1.2" strokeLinecap="round" />
        )}

        {/* rim */}
        <circle cx="24" cy="24" r="23" fill="none" stroke={ring ? accent : '#f2efe4'} strokeOpacity={ring ? 0.9 : 0.18} strokeWidth={ring ? 1.6 : 1} />
      </g>
    </svg>
  );
}
