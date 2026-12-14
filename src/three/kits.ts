/**
 * Club kit resolution for the 3D match.
 *
 * Turns two clubs' colour palettes into two clearly distinguishable outfield
 * kits plus two goalkeeper kits, so the 22 players read cleanly at broadcast
 * distance even when the clubs share similar colours.
 */
import type { Club, CrestPattern } from '../game/types';
import { colorDistance, farthestColor, luminance, mixHex, shadeHex } from './util';

export interface KitStyle {
  /** Shirt base + pattern colours. */
  shirt: string;
  shirtAlt: string;
  pattern: CrestPattern;
  accent: string;
  /** Contrasting colour for the shirt number / lettering. */
  text: string;
  /** Outline around the number so it survives busy patterns. */
  textOutline: string;
  shorts: string;
  socks: string;
  boots: string;
  gkShirt: string;
  gkShorts: string;
  gkSocks: string;
  gkText: string;
  gkTextOutline: string;
  clubName: string;
  code: string;
  emblemChar: string;
  primary: string;
  secondary: string;
}

export interface TeamKits {
  home: KitStyle;
  away: KitStyle;
}

const GK_FALLBACKS = ['#d2ff5c', '#ff6a48', '#82d4ff', '#f3c56b', '#f2efe4', '#b8a7ff', '#1b1f1c'];

function textColors(base: string, alt: string): { text: string; outline: string } {
  // Average luminance over the bases (patterns alternate between them).
  const lum = luminance(base) * 0.62 + luminance(alt) * 0.38;
  if (lum > 0.56) return { text: '#0b1711', outline: 'rgba(244,241,232,0.72)' };
  return { text: '#f7f4e9', outline: 'rgba(6,12,10,0.72)' };
}

function pickGk(primary: string, outfield: string[], avoidExtra: string[]): string {
  const candidates = [primary, ...GK_FALLBACKS];
  const avoid = [...outfield, ...avoidExtra];
  let best = candidates[0];
  let bestScore = -1;
  for (const c of candidates) {
    let min = Infinity;
    for (const a of avoid) min = Math.min(min, colorDistance(c, a));
    // slight preference for the club's own GK colour when it is clearly distinct
    const score = min + (c === primary ? 18 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

function buildStyle(
  club: Club,
  opts: {
    shirt: string;
    shirtAlt: string;
    pattern: CrestPattern;
    shorts: string;
    socks: string;
    accent: string;
    gkShirt: string;
  },
): KitStyle {
  const { text, outline } = textColors(opts.shirt, opts.shirtAlt);
  const gkLum = luminance(opts.gkShirt);
  const gkShorts = gkLum > 0.46 ? shadeHex(opts.gkShirt, -0.5) : shadeHex(opts.gkShirt, 0.12);
  const gkSocks = gkLum > 0.62 ? shadeHex(opts.gkShirt, -0.32) : opts.gkShirt;
  const gkText = gkLum > 0.56 ? '#0b1711' : '#f7f4e9';
  const gkOutline = gkLum > 0.56 ? 'rgba(244,241,232,0.7)' : 'rgba(6,12,10,0.72)';
  return {
    shirt: opts.shirt,
    shirtAlt: opts.shirtAlt,
    pattern: opts.pattern,
    accent: opts.accent,
    text,
    textOutline: outline,
    shorts: opts.shorts,
    socks: opts.socks,
    boots: '#101317',
    gkShirt: opts.gkShirt,
    gkShorts,
    gkSocks,
    gkText,
    gkTextOutline: gkOutline,
    clubName: club.name,
    code: club.code,
    emblemChar: club.emblemChar,
    primary: club.colors.primary,
    secondary: club.colors.secondary,
  };
}

/**
 * Resolve both teams' kits, guaranteeing shirt contrast between home, away
 * and both goalkeepers.
 */
export function resolveTeamKits(homeClub: Club, awayClub: Club): TeamKits {
  const hc = homeClub.colors;
  const ac = awayClub.colors;

  // Home shirt: primary of the club; for very light/white primaries keep as is.
  let homeShirt = hc.primary;
  let homeAlt = homeClub.pattern === 'solid' ? shadeHex(hc.primary, -0.14) : hc.secondary;
  if (homeClub.pattern === 'stripes' || homeClub.pattern === 'hoops') {
    homeAlt = hc.secondary;
  }

  // Away shirt: own primary; step to secondary / accent / neutral when it
  // clashes with the home shirt.
  let awayShirt = ac.primary;
  let awayAlt = awayClub.pattern === 'solid' ? shadeHex(ac.primary, -0.14) : ac.secondary;
  let awayPattern: CrestPattern = awayClub.pattern;

  const homeEffective = homeShirt;
  if (colorDistance(homeEffective, awayShirt) < 105) {
    awayShirt = ac.secondary;
    awayAlt = ac.primary;
    awayPattern = awayClub.pattern === 'solid' ? 'solid' : awayClub.pattern;
    if (colorDistance(homeEffective, awayShirt) < 105) {
      awayShirt = '#f2efe4';
      awayAlt = ac.accent;
      awayPattern = 'solid';
      if (colorDistance(homeEffective, awayShirt) < 95) {
        awayShirt = '#0d1a16';
        awayAlt = '#f2efe4';
      }
    }
  }
  // If the away shirt is extremely dark and home is dark too, lift it.
  if (luminance(homeShirt) < 0.24 && luminance(awayShirt) < 0.24) {
    awayShirt = '#f2efe4';
    awayAlt = ac.accent;
    awayPattern = 'solid';
  }

  const homeStyle = buildStyle(homeClub, {
    shirt: homeShirt,
    shirtAlt: homeAlt,
    pattern: homeClub.pattern,
    shorts: hc.shorts,
    socks: hc.socks,
    accent: hc.accent,
    gkShirt: pickGk(hc.gk, [homeShirt, awayShirt], []),
  });

  const awayStyle = buildStyle(awayClub, {
    shirt: awayShirt,
    shirtAlt: awayAlt,
    pattern: awayPattern,
    shorts: ac.shorts,
    socks: ac.socks,
    accent: ac.accent,
    gkShirt: pickGk(ac.gk, [homeShirt, awayShirt, homeStyle.gkShirt], [homeStyle.gkShirt]),
  });

  // Ensure the two keepers don't wear near-identical colours.
  if (colorDistance(homeStyle.gkShirt, awayStyle.gkShirt) < 80) {
    const avoid = [homeShirt, awayShirt, homeStyle.gkShirt];
    const replacement = farthestColor(['#d2ff5c', '#ff6a48', '#82d4ff', '#f3c56b', '#b8a7ff', '#f2efe4'], avoid);
    awayStyle.gkShirt = replacement;
    const gkLum = luminance(replacement);
    awayStyle.gkShorts = gkLum > 0.46 ? shadeHex(replacement, -0.5) : shadeHex(replacement, 0.12);
    awayStyle.gkSocks = gkLum > 0.62 ? shadeHex(replacement, -0.32) : replacement;
    awayStyle.gkText = gkLum > 0.56 ? '#0b1711' : '#f7f4e9';
    awayStyle.gkTextOutline = gkLum > 0.56 ? 'rgba(244,241,232,0.7)' : 'rgba(6,12,10,0.72)';
  }

  return { home: homeStyle, away: awayStyle };
}

/** Deterministic per-player boot colour (most neutral, some kit-accent). */
export function bootColorFor(style: KitStyle, seed: number): string {
  const r = seed % 1;
  if (r < 0.44) return '#f0ede2';
  if (r < 0.72) return '#111417';
  if (r < 0.86) return style.accent;
  return mixHex(style.accent, '#ffffff', 0.35);
}
