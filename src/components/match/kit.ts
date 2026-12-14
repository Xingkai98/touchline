/**
 * Match-only colour / kit helpers shared by Match2D, the HUD and overlays.
 * Keeps both teams readable even when their primary kits are close (the
 * opponent switches to an alternate/secondary kit and ring in that case).
 */
import type { Club, TeamSide } from '../../game/types';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function parseHex(input: string): RGB | null {
  if (!input) return null;
  const m = HEX_RE.exec(input.trim());
  if (!m) return null;
  let hex = m[1]!;
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  const n = Number.parseInt(hex, 16);
  if (!Number.isFinite(n)) return null;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function clamp255(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function toHex({ r, g, b }: RGB): string {
  return `#${[r, g, b].map((v) => clamp255(v).toString(16).padStart(2, '0')).join('')}`;
}

export function withAlpha(hex: string, a: number): string {
  const c = parseHex(hex);
  if (!c) return hex;
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${Math.max(0, Math.min(1, a))})`;
}

export function mixHex(a: string, b: string, t: number): string {
  const ca = parseHex(a) ?? { r: 0, g: 0, b: 0 };
  const cb = parseHex(b) ?? { r: 255, g: 255, b: 255 };
  const k = Math.max(0, Math.min(1, t));
  return toHex({ r: ca.r + (cb.r - ca.r) * k, g: ca.g + (cb.g - ca.g) * k, b: ca.b + (cb.b - ca.b) * k });
}

export function lighten(hex: string, amount: number): string {
  return mixHex(hex, '#ffffff', amount);
}

export function darken(hex: string, amount: number): string {
  return mixHex(hex, '#000000', amount);
}

/** WCAG relative luminance 0..1. */
export function luminance(hex: string): number {
  const c = parseHex(hex);
  if (!c) return 0;
  const f = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

/** Perceptual-ish contrast ratio 1..21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** Pick dark ink or ivory depending on the background colour. */
export function contrastText(background: string, dark = '#0b1607', light = '#ffffff'): string {
  return contrastRatio(background, light) >= contrastRatio(background, dark) ? light : dark;
}

/** Usable text colour for a kit fill: honour the club's declared text when readable. */
export function safeKitText(fill: string, preferred?: string): string {
  const fallback = contrastText(fill, '#0b1607', '#ffffff');
  if (!preferred) return fallback;
  return contrastRatio(fill, preferred) >= 2.6 ? preferred : fallback;
}

/** 0..441 Euclidean RGB distance. */
export function colorDistance(a: string, b: string): number {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return 441;
  return Math.hypot(ca.r - cb.r, ca.g - cb.g, ca.b - cb.b);
}

/** Keep a kit colour legible on the forest-black HUD surfaces. */
export function surfaceColor(hex: string): string {
  const c = parseHex(hex);
  if (!c) return '#d2ff5c';
  const lum = luminance(hex);
  if (lum < 0.045) return lighten(hex, 0.34);
  if (lum < 0.1) return lighten(hex, 0.2);
  return hex;
}

export interface KitPalette {
  side: TeamSide;
  isUser: boolean;
  /** Raw club colours. */
  primary: string;
  secondary: string;
  accent: string;
  gk: string;
  /** Outfield disc fill (may be the alternate kit when primaries clash). */
  fill: string;
  /** Number/text ink on the disc. */
  ink: string;
  /** Alternate kit in use on the 2D board? */
  alternate: boolean;
  /** Ring colour around discs: lime for the user, ivory/sky for the opponent. */
  ring: string;
  ringSoft: string;
  /** Brightened kit colour for HUD bars on dark surfaces. */
  bar: string;
  barSoft: string;
  /** Fill for GK discs. */
  gkFill: string;
  gkInk: string;
  name: string;
  shortName: string;
  code: string;
  stadium: string;
}

export interface MatchPalette {
  home: KitPalette;
  away: KitPalette;
  /** True when the two primary kits are too close and an alternate was applied. */
  similar: boolean;
}

const LIME_RING = '#d2ff5c';
const SKY_RING = '#82d4ff';
const IVORY_RING = '#f2efe4';

function basePalette(club: Club, side: TeamSide, isUser: boolean): KitPalette {
  const primary = club.colors?.primary || '#2b6f4f';
  const secondary = club.colors?.secondary || '#f2efe4';
  const accent = club.colors?.accent || '#d2ff5c';
  const gk = club.colors?.gk || '#ffb347';
  const bar = surfaceColor(primary);
  return {
    side,
    isUser,
    primary,
    secondary,
    accent,
    gk,
    fill: primary,
    ink: safeKitText(primary, club.colors?.text),
    alternate: false,
    ring: isUser ? LIME_RING : IVORY_RING,
    ringSoft: withAlpha(isUser ? LIME_RING : IVORY_RING, isUser ? 0.42 : 0.22),
    bar,
    barSoft: withAlpha(bar, 0.18),
    gkFill: gk,
    gkInk: safeKitText(gk, club.colors?.text),
    name: club.name || club.shortName || club.code || '球队',
    shortName: club.shortName || club.name || club.code || '球队',
    code: club.code || 'TCH',
    stadium: club.stadium || '',
  };
}

/**
 * Build the two-team palette for a match. If the primary kits are too close,
 * the opponent swaps to a contrasting alternate (secondary kit when it is
 * distinct enough, otherwise a shifted tone) and gets a sky ring, while the
 * user side always carries the lime accent ring.
 */
export function buildMatchPalette(homeClub: Club, awayClub: Club, userSide: TeamSide): MatchPalette {
  const home = basePalette(homeClub, 'home', userSide === 'home');
  const away = basePalette(awayClub, 'away', userSide === 'away');
  const dist = colorDistance(home.primary, away.primary);
  const similar = dist < 78;
  if (similar) {
    const userP = userSide === 'home' ? home : away;
    const opp = userSide === 'home' ? away : home;
    const alt = opp.secondary;
    let fill = alt;
    if (colorDistance(alt, userP.primary) < 84) {
      // Secondary is also close (or white-ish): shift the opponent primary tone.
      fill = luminance(opp.primary) > 0.36 ? darken(opp.primary, 0.36) : lighten(opp.primary, 0.34);
      if (colorDistance(fill, userP.primary) < 84) {
        fill = luminance(userP.primary) > 0.4 ? '#1b2b55' : '#f2efe4';
      }
    }
    opp.fill = fill;
    opp.ink = safeKitText(fill);
    opp.alternate = true;
    opp.ring = SKY_RING;
    opp.ringSoft = withAlpha(SKY_RING, 0.38);
  }
  return { home, away, similar };
}

export function paletteForSide(palette: MatchPalette, side: TeamSide): KitPalette {
  return side === 'home' ? palette.home : palette.away;
}

/** Hex to "r, g, b" for use inside rgba() strings. */
export function rgbTriplet(hex: string): string {
  const c = parseHex(hex) ?? { r: 210, g: 255, b: 92 };
  return `${c.r}, ${c.g}, ${c.b}`;
}
