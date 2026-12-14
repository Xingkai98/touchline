/**
 * Procedural texture factory for the TOUCHLINE 3D match.
 *
 * Everything the stadium and players wear is generated on a 2D canvas at
 * runtime — no external images, no network requests. Textures are deliberately
 * warm/cool balanced for a floodlit night match and sized for crisp 1280×720 /
 * 1440×900 stills.
 */
import * as THREE from 'three';
import type { Club } from '../game/types';
import type { KitStyle } from './kits';
import { clamp, clamp01, hexToRgb, lerp, luminance, makeRng, mixHex, shadeHex } from './util';

export const DISPLAY_FONT = '"Barlow Condensed", "Arial Narrow", "Arial", sans-serif';
export const CN_FONT = '"Noto Sans SC", "Microsoft YaHei", "PingFang SC", "Heiti SC", "SimHei", sans-serif';
export const BODY_FONT = '"Manrope", "Microsoft YaHei", "PingFang SC", sans-serif';

const TRACKING_CTX = (ctx: CanvasRenderingContext2D): CanvasRenderingContext2D & { letterSpacing?: string } =>
  ctx as CanvasRenderingContext2D & { letterSpacing?: string };

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  return { canvas, ctx };
}

function toTexture(canvas: HTMLCanvasElement, opts: { anisotropy?: number; repeat?: boolean; clamp?: boolean } = {}): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = opts.anisotropy ?? 8;
  if (opts.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else if (opts.clamp) {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Draw text fitted into a width, returning the size actually used. */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  family: string,
  weight: number,
  startSize: number,
  minSize = 8,
  tracking = 0,
): number {
  let size = startSize;
  const tc = TRACKING_CTX(ctx);
  for (let i = 0; i < 24; i++) {
    tc.letterSpacing = tracking ? `${tracking}px` : '0px';
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth || size <= minSize) break;
    size *= 0.92;
  }
  return size;
}

function drawFitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  maxWidth: number,
  family: string,
  weight: number,
  startSize: number,
  color: string,
  opts: { tracking?: number; minSize?: number; stroke?: string; strokeWidth?: number; shadow?: string; shadowBlur?: number } = {},
): void {
  const size = fitText(ctx, text, maxWidth, family, weight, startSize, opts.minSize ?? 8, opts.tracking ?? 0);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${weight} ${size}px ${family}`;
  TRACKING_CTX(ctx).letterSpacing = opts.tracking ? `${opts.tracking}px` : '0px';
  if (opts.shadow) {
    ctx.shadowColor = opts.shadow;
    ctx.shadowBlur = opts.shadowBlur ?? 10;
  }
  if (opts.stroke) {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = opts.stroke;
    ctx.lineWidth = opts.strokeWidth ?? 4;
    ctx.strokeText(text, cx, cy);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, cx, cy);
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────────────────────
// Pitch (105×68 inside a 118×80 surround, mowing stripes, wear, full markings)
// ─────────────────────────────────────────────────────────────────────────────

export const PITCH_TEX = {
  worldW: 118,
  worldH: 80,
  x0: -59,
  z0: -40,
  texW: 4096,
  texH: 2777,
};

export function createPitchTexture(): THREE.CanvasTexture {
  const W = PITCH_TEX.texW;
  const H = PITCH_TEX.texH;
  const { canvas, ctx } = makeCanvas(W, H);
  const rng = makeRng(20270417);
  const px = (x: number) => ((x - PITCH_TEX.x0) / PITCH_TEX.worldW) * W;
  const py = (z: number) => ((z - PITCH_TEX.z0) / PITCH_TEX.worldH) * H;
  const sx = W / PITCH_TEX.worldW; // px per metre (x)
  const sy = H / PITCH_TEX.worldH;
  const mx = (m: number) => m * sx;
  const mz = (m: number) => m * sy;

  // ── Surround / run-off ────────────────────────────────────────────────────
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0a1d18');
  bg.addColorStop(0.5, '#0c241d');
  bg.addColorStop(1, '#091a15');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // subtle run-off mow bands along the length
  for (let i = 0; i < 12; i++) {
    const x0 = px(-59 + i * (118 / 12));
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(x0, 0, W / 12 + 1, H);
  }

  // ── Pitch base + mowing stripes ───────────────────────────────────────────
  const px0 = px(-52.5);
  const py0 = py(-34);
  const pw = mx(105);
  const ph = mz(68);

  ctx.save();
  ctx.beginPath();
  ctx.rect(px0, py0, pw, ph);
  ctx.clip();

  // base fill
  ctx.fillStyle = '#2b7444';
  ctx.fillRect(px0, py0, pw, ph);

  // 20 mowing stripes (5.25 m) running across the pitch width → vertical bands
  // in the broadcast side view.
  const stripes = 20;
  const stripeW = pw / stripes;
  for (let i = 0; i < stripes; i++) {
    const light = i % 2 === 0;
    const g = ctx.createLinearGradient(0, py0, 0, py0 + ph);
    if (light) {
      g.addColorStop(0, '#34834e');
      g.addColorStop(0.45, '#2f7b48');
      g.addColorStop(1, '#286f41');
    } else {
      g.addColorStop(0, '#286b3f');
      g.addColorStop(0.45, '#23623a');
      g.addColorStop(1, '#1d5734');
    }
    ctx.fillStyle = g;
    ctx.fillRect(px0 + i * stripeW, py0, stripeW + 1, ph);
  }

  // soft floodlight pools / mottling (large, low alpha)
  for (let i = 0; i < 76; i++) {
    const cx = px(-52 + rng() * 104);
    const cy = py(-34 + rng() * 68);
    const r = mx(4 + rng() * 14);
    const light = rng() > 0.44;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    const a = 0.04 + rng() * 0.07;
    g.addColorStop(0, light ? `rgba(176, 255, 158, ${a})` : `rgba(4, 22, 12, ${a * 1.8})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }

  // broad centre brightness (floodlights aim at the pitch centre)
  const cen = ctx.createRadialGradient(px(0), py(0), mx(4), px(0), py(0), mx(68));
  cen.addColorStop(0, 'rgba(215, 255, 195, 0.1)');
  cen.addColorStop(0.55, 'rgba(190, 245, 175, 0.035)');
  cen.addColorStop(1, 'rgba(0, 0, 0, 0.32)');
  ctx.fillStyle = cen;
  ctx.fillRect(px0, py0, pw, ph);

  // wear patches — goal mouths, penalty spots, centre, touchline technical areas
  const wear = (wx: number, wz: number, rM: number, alpha: number, color = '110, 96, 58') => {
    const cx = px(wx);
    const cy = py(wz);
    const r = mx(rM);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(${color}, ${alpha})`);
    g.addColorStop(0.55, `rgba(${color}, ${alpha * 0.45})`);
    g.addColorStop(1, `rgba(${color}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  };
  wear(-49, 0, 7.5, 0.22);
  wear(49, 0, 7.5, 0.22);
  wear(-41.5, 0, 5.4, 0.15);
  wear(41.5, 0, 5.4, 0.15);
  wear(0, 0, 7.5, 0.12);
  wear(-52.5, -18, 4.5, 0.12);
  wear(-52.5, 18, 4.5, 0.12);
  wear(52.5, -18, 4.5, 0.12);
  wear(52.5, 18, 4.5, 0.12);
  wear(0, -33.4, 8, 0.10, '18, 46, 28');
  wear(0, 33.4, 8, 0.10, '18, 46, 28');
  wear(-30, 31.5, 9, 0.10, '90, 78, 46');
  wear(28, 31.5, 9, 0.09, '90, 78, 46');
  wear(-20, -31.5, 9, 0.08, '90, 78, 46');
  wear(22, -31.5, 9, 0.08, '90, 78, 46');

  // fine grass noise tile
  const noise = makeCanvas(256, 256);
  const nctx = noise.ctx;
  const nimg = nctx.createImageData(256, 256);
  const nrng = makeRng(77);
  for (let i = 0; i < 256 * 256; i++) {
    const v = 90 + Math.floor(nrng() * 140);
    nimg.data[i * 4] = v;
    nimg.data[i * 4 + 1] = v;
    nimg.data[i * 4 + 2] = v;
    nimg.data[i * 4 + 3] = 255;
  }
  nctx.putImageData(nimg, 0, 0);
  const pat = ctx.createPattern(noise.canvas, 'repeat');
  if (pat) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = pat;
    ctx.fillRect(px0, py0, pw, ph);
    ctx.restore();
  }

  // blade streaks (short random strokes, subtle)
  for (let i = 0; i < 7200; i++) {
    const x = px0 + rng() * pw;
    const y = py0 + rng() * ph;
    const len = 3 + rng() * 9;
    const ang = -0.5 + rng() * 0.9;
    ctx.strokeStyle = rng() > 0.5 ? `rgba(210, 255, 190, ${0.018 + rng() * 0.03})` : `rgba(4, 24, 12, ${0.02 + rng() * 0.035})`;
    ctx.lineWidth = 0.7 + rng() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.sin(ang) * len, y - Math.cos(ang) * len);
    ctx.stroke();
  }

  // subtle mower edge lines between stripes
  for (let i = 0; i <= stripes; i++) {
    const x = px0 + i * stripeW;
    ctx.fillStyle = 'rgba(8, 32, 18, 0.10)';
    ctx.fillRect(x - 1.2, py0, 2.4, ph);
  }

  // ── Markings ──────────────────────────────────────────────────────────────
  const WHITE = 'rgba(248, 247, 240, 0.97)';
  const LINE_W = mx(0.12);
  ctx.strokeStyle = WHITE;
  ctx.fillStyle = WHITE;
  ctx.lineWidth = LINE_W;
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';

  const strokeRect = (x1: number, z1: number, x2: number, z2: number) => {
    ctx.strokeRect(px(x1), py(z1), px(x2) - px(x1), py(z2) - py(z1));
  };
  const strokeLine = (x1: number, z1: number, x2: number, z2: number) => {
    ctx.beginPath();
    ctx.moveTo(px(x1), py(z1));
    ctx.lineTo(px(x2), py(z2));
    ctx.stroke();
  };
  const strokeCircle = (cx: number, cz: number, r: number, a0 = 0, a1 = Math.PI * 2) => {
    ctx.beginPath();
    ctx.arc(px(cx), py(cz), mx(r), a0, a1);
    ctx.stroke();
  };
  const fillSpot = (cx: number, cz: number, r: number) => {
    ctx.beginPath();
    ctx.arc(px(cx), py(cz), mx(r), 0, Math.PI * 2);
    ctx.fill();
  };

  // soft line glow beneath the white paint so lines read at distance
  ctx.save();
  ctx.shadowColor = 'rgba(240, 255, 220, 0.32)';
  ctx.shadowBlur = 5;

  // touchlines & goal lines
  strokeRect(-52.5, -34, 52.5, 34);
  // halfway line
  strokeLine(0, -34, 0, 34);
  // centre circle + spot
  strokeCircle(0, 0, 9.15);
  fillSpot(0, 0, 0.24);

  // penalty areas + six-yard boxes
  strokeRect(-52.5, -20.16, -36.0, 20.16);
  strokeRect(36.0, -20.16, 52.5, 20.16);
  strokeRect(-52.5, -9.16, -47.0, 9.16);
  strokeRect(47.0, -9.16, 52.5, 9.16);

  // penalty spots + arcs (only the part outside the penalty box)
  fillSpot(-41.5, 0, 0.24);
  fillSpot(41.5, 0, 0.24);
  const arcHalf = Math.acos(5.5 / 9.15);
  strokeCircle(-41.5, 0, 9.15, -arcHalf, arcHalf);
  strokeCircle(41.5, 0, 9.15, Math.PI - arcHalf, Math.PI + arcHalf);

  // corner arcs
  strokeCircle(-52.5, -34, 1, 0, Math.PI / 2);
  strokeCircle(52.5, -34, 1, Math.PI / 2, Math.PI);
  strokeCircle(52.5, 34, 1, Math.PI, Math.PI * 1.5);
  strokeCircle(-52.5, 34, 1, Math.PI * 1.5, Math.PI * 2);

  // technical-area hints along the far touchline (subtle, broadcast detail)
  ctx.strokeStyle = 'rgba(248, 247, 240, 0.34)';
  ctx.lineWidth = mx(0.07);
  ctx.setLineDash([mx(0.45), mx(0.35)]);
  strokeLine(-16, -34.9, 16, -34.9);
  ctx.setLineDash([]);
  ctx.restore();

  // centre-circle wordmark (very subtle, like painted pitch branding)
  ctx.save();
  ctx.globalAlpha = 0.11;
  drawFitText(ctx, 'TOUCHLINE', px(0), py(0) + mz(0.1), mx(13.5), DISPLAY_FONT, 800, Math.round(mz(2.8)), '#ffffff', {
    tracking: mx(0.35),
  });
  ctx.restore();

  ctx.restore(); // end pitch clip

  // thin darker border just outside the touchlines (paint edge)
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.lineWidth = mx(0.5);
  ctx.strokeRect(px0 - mx(0.5), py0 - mx(0.5), pw + mx(1), ph + mx(1));

  // ── Run-off painted league branding ───────────────────────────────────────
  ctx.save();
  ctx.globalAlpha = 0.34;
  drawFitText(ctx, 'TOUCHLINE 边线', px(-25), py(-36.4), mx(34), DISPLAY_FONT, 800, Math.round(mz(1.5)), '#f2efe4', {
    tracking: mx(0.22),
  });
  drawFitText(ctx, 'HUAXIA SUPER LEAGUE', px(24), py(-36.4), mx(32), DISPLAY_FONT, 700, Math.round(mz(1.3)), '#d2ff5c', {
    tracking: mx(0.3),
  });
  drawFitText(ctx, '华夏超级联赛', px(-22), py(36.4), mx(26), CN_FONT, 800, Math.round(mz(1.35)), '#f2efe4', {
    tracking: mx(0.25),
  });
  drawFitText(ctx, 'MATCHDAY · 比赛日', px(23), py(36.4), mx(28), DISPLAY_FONT, 700, Math.round(mz(1.3)), '#f2efe4', {
    tracking: mx(0.26),
  });
  ctx.restore();

  // run-off noise
  ctx.save();
  ctx.globalAlpha = 0.10;
  ctx.globalCompositeOperation = 'overlay';
  if (pat) {
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();

  // outer vignette on the surround (darken corners so the pitch pops)
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.68);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);

  const tex = toTexture(canvas, { anisotropy: 16, clamp: true });
  tex.name = 'pitch';
  return tex;
}

// ─────────────────────────────────────────────────────────────────────────────
// Crowd
// ─────────────────────────────────────────────────────────────────────────────

interface Banner {
  text: string;
  /** Centre x as fraction of width. */
  x: number;
  /** Centre y as fraction of height (0 = back/top, 1 = front/bottom). */
  y: number;
  /** width as fraction of canvas width. */
  w: number;
  /** height as fraction of canvas height. */
  h: number;
  bg: string;
  fg: string;
  cn?: boolean;
  weight?: number;
  tracking?: number;
}

interface CrowdOptions {
  width: number;
  height: number;
  seed: number;
  home: Club;
  away: Club;
  homeShare: number;
  awayShare: number;
  aisles: number[];
  walkways: number[];
  banners?: Banner[];
  tileable?: boolean;
}

const SKIN = ['#ecc39f', '#dfb28a', '#ce9a6d', '#b98254', '#9c6a42', '#7d5030', '#5f3c25', '#f3d2b4'];
const DARK_CLOTHES = ['#151b1c', '#1d2324', '#12171a', '#24221f', '#1a2026', '#2a2c2a', '#3a3d38', '#202b24'];

function colorBrightness(hex: string): string {
  const l = luminance(hex);
  // Crowd sits in the stands, well below the floodlit pitch: mute bright whites,
  // lime and coral toward the night palette so the rows read organic, not neon.
  return shadeHex(hex, l > 0.62 ? -0.4 : l > 0.4 ? -0.28 : l > 0.22 ? -0.12 : 0.05);
}

function drawCrowdTexture(opts: CrowdOptions): THREE.CanvasTexture {
  const { width: W, height: H, home, away } = opts;
  const rng = makeRng(opts.seed);
  const { canvas, ctx } = makeCanvas(W, H);

  // dark back wall base
  ctx.fillStyle = '#070c0d';
  ctx.fillRect(0, 0, W, H);

  // seat rows: subtle horizontal banding
  ctx.fillStyle = '#0a1113';
  ctx.fillRect(0, 0, W, H);

  // precompute row geometry (top = back/far rows, bottom = front/near rows)
  const rows = 21;
  interface Row {
    baseY: number;
    tall: number;
    scale: number;
  }
  const rowData: Row[] = [];
  for (let r = 0; r < rows; r++) {
    const t0 = r / rows;
    const t1 = (r + 1) / rows;
    const y0 = H * (0.055 + 0.9 * Math.pow(t0, 1.28));
    const y1 = H * (0.055 + 0.9 * Math.pow(t1, 1.28));
    const rh = y1 - y0;
    rowData.push({ baseY: y1 - 1, tall: rh * 1.35, scale: 0.72 + 0.34 * t1 });
  }

  // Mostly club home colour, with muted trims; a few neutrals so it looks like
  // a real crowd rather than a block of identical shirts.
  const homePalette = [home.colors.primary, home.colors.primary, home.colors.primary, home.colors.primary, home.colors.primary, home.colors.secondary, home.colors.accent, home.colors.primary];
  const awayPalette = [away.colors.primary, away.colors.primary, away.colors.primary, away.colors.primary, away.colors.secondary, away.colors.accent];
  const homeCols = homePalette.map(colorBrightness);
  const awayCols = awayPalette.map(colorBrightness);
  const darkCols = DARK_CLOTHES;
  const ivoryCols = ['#9d9a8c', '#838a84', '#8f8c7f', '#6f7a74'];

  // skip zones
  const inAisle = (x: number): boolean => {
    for (const a of opts.aisles) {
      const ax = a * W;
      if (Math.abs(x - ax) < W * 0.0095) return true;
    }
    return false;
  };
  const inWalkway = (y: number): boolean => {
    for (const w of opts.walkways) {
      const wy = w * H;
      if (Math.abs(y - wy) < H * 0.026) return true;
    }
    return false;
  };

  // draw seating back-row glow behind the crowd
  const backGlow = ctx.createLinearGradient(0, 0, 0, H);
  backGlow.addColorStop(0, 'rgba(4, 9, 10, 0.92)');
  backGlow.addColorStop(0.16, 'rgba(8, 15, 16, 0.35)');
  backGlow.addColorStop(1, 'rgba(2, 6, 6, 0.22)');
  ctx.fillStyle = backGlow;
  ctx.fillRect(0, 0, W, H);

  // people
  for (let r = 0; r < rows; r++) {
    const row = rowData[r];
    const t = r / (rows - 1);
    const spacing = lerp(11.4, 20.0, Math.pow(t, 0.9));
    const cols = Math.ceil(W / spacing) + 1;
    if (inWalkway(row.baseY)) continue;
    // tier shadow between this row and the one behind it
    if (r > 0) {
      ctx.fillStyle = 'rgba(2, 5, 6, 0.46)';
      ctx.fillRect(0, row.baseY - row.tall * 0.5, W, row.tall * 0.5 + 2);
    }
    for (let c = 0; c < cols; c++) {
      if (rng() < 0.1) continue; // empty seat
      const x = c * spacing + (rng() - 0.5) * spacing * 0.75 + (r % 2) * spacing * 0.25;
      if (inAisle(x)) continue;
      const s = row.scale * (0.86 + rng() * 0.28);
      const h = row.tall * s;
      const w = spacing * 0.9 * s;
      const baseY = row.baseY + (rng() - 0.5) * 2;
      const torsoH = h * 0.52;
      const headR = h * 0.18;

      // shirt choice
      let shirt: string;
      const u = rng();
      let region = 0; // 0 = anywhere; 1 = home end; 2 = away end
      if (opts.tileable) {
        region = 0;
      } else if (opts.awayShare > 0.2) {
        region = 0;
      }
      if (region === 0) {
        if (u < opts.homeShare) shirt = homeCols[Math.floor(rng() * homeCols.length)];
        else if (u < opts.homeShare + opts.awayShare) shirt = awayCols[Math.floor(rng() * awayCols.length)];
        else if (u < opts.homeShare + opts.awayShare + 0.06) shirt = ivoryCols[Math.floor(rng() * ivoryCols.length)];
        else shirt = darkCols[Math.floor(rng() * darkCols.length)];
      } else {
        shirt = darkCols[Math.floor(rng() * darkCols.length)];
      }

      // arms raised sometimes
      const cheer = rng() < 0.055;
      if (cheer) {
        ctx.strokeStyle = shirt;
        ctx.lineWidth = Math.max(1.5, w * 0.22);
        ctx.lineCap = 'round';
        const ax = w * (0.28 + rng() * 0.12);
        const ay = baseY - torsoH * 0.92;
        ctx.beginPath();
        ctx.moveTo(x - w * 0.32, ay + h * 0.12);
        ctx.lineTo(x - ax, ay - h * 0.26);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x + w * 0.32, ay + h * 0.12);
        ctx.lineTo(x + ax, ay - h * 0.26);
        ctx.stroke();
      }

      // shoulders / torso
      ctx.fillStyle = shirt;
      roundRect(ctx, x - w * 0.5, baseY - torsoH, w, torsoH * 1.06, w * 0.3);
      ctx.fill();
      // subtle shoulder shading + a dark seat shadow under the shoulders
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      roundRect(ctx, x - w * 0.5, baseY - torsoH * 0.4, w, torsoH * 0.48, w * 0.22);
      ctx.fill();
      // per-person brightness jitter (painted as a translucent wash)
      if (rng() < 0.4) {
        ctx.fillStyle = rng() < 0.5 ? 'rgba(0,0,0,0.2)' : 'rgba(255,246,225,0.07)';
        roundRect(ctx, x - w * 0.5, baseY - torsoH, w, torsoH * 1.04, w * 0.3);
        ctx.fill();
      }

      // head
      const skin = SKIN[Math.floor(rng() * SKIN.length)];
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.arc(x, baseY - torsoH - headR * 0.62, headR, 0, Math.PI * 2);
      ctx.fill();
      // hair cap
      if (rng() < 0.86) {
        ctx.fillStyle = rng() < 0.8 ? '#11100f' : '#3a2a1c';
        ctx.beginPath();
        ctx.arc(x, baseY - torsoH - headR * 0.82, headR * 1.02, Math.PI * 1.02, Math.PI * 1.98);
        ctx.fill();
      }
      // scarf / phone lights
      const q = rng();
      if (q < 0.018) {
        ctx.fillStyle = home.colors.accent;
        ctx.fillRect(x - w * 0.42, baseY - torsoH * 0.82, w * 0.84, Math.max(1.6, h * 0.07));
      } else if (q < 0.028) {
        ctx.fillStyle = '#fff3c4';
        ctx.beginPath();
        ctx.arc(x + (rng() - 0.5) * w * 0.6, baseY - h * 0.72, Math.max(0.8, w * 0.09), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // aisles & walkways on top (dark concrete with steps)
  for (const a of opts.aisles) {
    const ax = a * W;
    const aw = Math.max(9, W * 0.016);
    const x0 = opts.tileable && a === 0 ? W - aw : ax - aw / 2;
    const x1 = opts.tileable && a === 0 ? W : ax + aw / 2;
    const g = ctx.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, 'rgba(4, 8, 9, 0.9)');
    g.addColorStop(0.5, 'rgba(22, 30, 31, 0.92)');
    g.addColorStop(1, 'rgba(4, 8, 9, 0.9)');
    ctx.fillStyle = g;
    ctx.fillRect(x0, 0, x1 - x0, H);
    ctx.fillStyle = 'rgba(160, 175, 165, 0.16)';
    for (let i = 0; i < 26; i++) {
      const yy = H * (0.06 + 0.9 * Math.pow(i / 26, 1.28));
      ctx.fillRect(x0 + 2, yy, x1 - x0 - 4, 1.3);
    }
  }
  for (const w of opts.walkways) {
    const wy = w * H;
    const wh = H * 0.052;
    ctx.fillStyle = 'rgba(5, 10, 11, 0.94)';
    ctx.fillRect(0, wy - wh / 2, W, wh);
    ctx.fillStyle = 'rgba(190, 205, 195, 0.2)';
    ctx.fillRect(0, wy - wh / 2 + 1, W, 1.5);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(0, wy + wh / 2 - 2, W, 2);
  }

  // banners
  if (opts.banners) {
    for (const b of opts.banners) {
      const bw = b.w * W;
      const bh = b.h * H;
      const bx = b.x * W - bw / 2;
      const by = b.y * H - bh / 2;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
      ctx.fillStyle = b.bg;
      roundRect(ctx, bx, by, bw, bh, Math.min(6, bh * 0.16));
      ctx.fill();
      ctx.restore();
      // cloth folds
      ctx.save();
      ctx.beginPath();
      roundRect(ctx, bx, by, bw, bh, Math.min(6, bh * 0.16));
      ctx.clip();
      for (let i = 0; i < 6; i++) {
        const fx = bx + (i / 6) * bw + 7;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.16)';
        ctx.fillRect(fx, by, bw / 14, bh);
      }
      const sh = ctx.createLinearGradient(0, by, 0, by + bh);
      sh.addColorStop(0, 'rgba(255,255,255,0.12)');
      sh.addColorStop(0.45, 'rgba(255,255,255,0)');
      sh.addColorStop(1, 'rgba(0,0,0,0.28)');
      ctx.fillStyle = sh;
      ctx.fillRect(bx, by, bw, bh);
      ctx.restore();
      // text
      const family = b.cn ? CN_FONT : DISPLAY_FONT;
      drawFitText(ctx, b.text, b.x * W, b.y * H + 1, bw * 0.86, family, b.weight ?? 800, Math.round(bh * 0.62), b.fg, {
        tracking: b.tracking ?? (b.cn ? 4 : 3),
        minSize: 9,
      });
      // border
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 2;
      roundRect(ctx, bx + 1, by + 1, bw - 2, bh - 2, Math.min(5, bh * 0.14));
      ctx.stroke();
    }
  }

  // roof shadow across the back rows + front barrier shadow
  const topShadow = ctx.createLinearGradient(0, 0, 0, H * 0.42);
  topShadow.addColorStop(0, 'rgba(2, 5, 6, 0.96)');
  topShadow.addColorStop(0.5, 'rgba(2, 5, 6, 0.5)');
  topShadow.addColorStop(1, 'rgba(2, 5, 6, 0)');
  ctx.fillStyle = topShadow;
  ctx.fillRect(0, 0, W, H * 0.42);
  const botShadow = ctx.createLinearGradient(0, H * 0.84, 0, H);
  botShadow.addColorStop(0, 'rgba(2, 5, 6, 0)');
  botShadow.addColorStop(1, 'rgba(2, 5, 6, 0.7)');
  ctx.fillStyle = botShadow;
  ctx.fillRect(0, H * 0.84, W, H * 0.16);

  // gentle floodlight wash from above
  const wash = ctx.createLinearGradient(0, 0, W, H);
  wash.addColorStop(0, 'rgba(150, 190, 255, 0.06)');
  wash.addColorStop(0.5, 'rgba(200, 225, 210, 0.02)');
  wash.addColorStop(1, 'rgba(255, 220, 180, 0.06)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, W, H);

  return toTexture(canvas, { anisotropy: 8, repeat: opts.tileable });
}

export interface CrowdTextures {
  far: THREE.CanvasTexture;
  endHome: THREE.CanvasTexture;
  endAway: THREE.CanvasTexture;
  generic: THREE.CanvasTexture;
}

export function createCrowdTextures(home: Club, away: Club): CrowdTextures {
  const homeText = home.colors.text;
  const awayText = away.colors.text;
  const far = drawCrowdTexture({
    width: 4096,
    height: 512,
    seed: 9101,
    home,
    away,
    homeShare: 0.62,
    awayShare: 0.11,
    aisles: [0.128, 0.372, 0.628, 0.872],
    walkways: [0.36, 0.72],
    banners: [
      { text: '华夏超级联赛', x: 0.16, y: 0.52, w: 0.2, h: 0.105, bg: '#0b1712', fg: '#d2ff5c', cn: true, tracking: 8 },
      { text: 'TOUCHLINE 边线', x: 0.44, y: 0.5, w: 0.27, h: 0.12, bg: home.colors.primary, fg: homeText, tracking: 6 },
      { text: 'MATCHDAY', x: 0.7, y: 0.64, w: 0.12, h: 0.075, bg: '#ff6a48', fg: '#1a0c08', tracking: 5 },
      { text: '上海远洋 · 战斗', x: 0.78, y: 0.5, w: 0.13, h: 0.08, bg: home.colors.secondary, fg: homeText, cn: true, tracking: 4 },
      { text: away.name, x: 0.94, y: 0.51, w: 0.1, h: 0.075, bg: away.colors.primary, fg: awayText, cn: true, tracking: 3 },
    ],
  });
  const endHome = drawCrowdTexture({
    width: 2048,
    height: 512,
    seed: 9202,
    home,
    away,
    homeShare: 0.74,
    awayShare: 0.04,
    aisles: [0.2, 0.5, 0.8],
    walkways: [0.38, 0.74],
    banners: [
      { text: home.name, x: 0.5, y: 0.52, w: 0.34, h: 0.13, bg: home.colors.primary, fg: homeText, cn: true, tracking: 6 },
      { text: 'TOUCHLINE 边线', x: 0.16, y: 0.64, w: 0.2, h: 0.085, bg: '#0b1712', fg: '#d2ff5c', tracking: 4 },
      { text: 'WE ARE THE 12TH', x: 0.82, y: 0.64, w: 0.24, h: 0.08, bg: '#f2efe4', fg: '#0b1711', tracking: 4 },
    ],
  });
  const endAway = drawCrowdTexture({
    width: 2048,
    height: 512,
    seed: 9303,
    home,
    away,
    homeShare: 0.07,
    awayShare: 0.7,
    aisles: [0.2, 0.5, 0.8],
    walkways: [0.38, 0.74],
    banners: [
      { text: away.name, x: 0.5, y: 0.52, w: 0.34, h: 0.13, bg: away.colors.primary, fg: awayText, cn: true, tracking: 6 },
      { text: away.code, x: 0.16, y: 0.64, w: 0.16, h: 0.09, bg: away.colors.secondary, fg: awayText, tracking: 8 },
      { text: 'HUAXIA SUPER LEAGUE', x: 0.82, y: 0.64, w: 0.3, h: 0.08, bg: '#0b1712', fg: '#d2ff5c', tracking: 4 },
    ],
  });
  const generic = drawCrowdTexture({
    width: 1024,
    height: 512,
    seed: 9404,
    home,
    away,
    homeShare: 0.44,
    awayShare: 0.08,
    aisles: [0, 0.5],
    walkways: [0.42],
    tileable: true,
  });
  far.name = 'crowd-far';
  endHome.name = 'crowd-end-home';
  endAway.name = 'crowd-end-away';
  generic.name = 'crowd-generic';
  return { far, endHome, endAway, generic };
}

// ─────────────────────────────────────────────────────────────────────────────
// LED perimeter boards, fascia ribbon & floodlight banks
// ─────────────────────────────────────────────────────────────────────────────

export interface AdBrand {
  text: string;
  bg: string;
  fg: string;
  weight: number;
  cn?: boolean;
  accent?: string;
}

export function buildAdBrands(home: Club, away: Club): AdBrand[] {
  return [
    { text: 'TOUCHLINE', bg: '#d2ff5c', fg: '#0b1607', weight: 2.0 },
    { text: '边线', bg: '#0b1712', fg: '#d2ff5c', weight: 0.85, cn: true },
    { text: 'HUAXIA SUPER LEAGUE', bg: '#f2efe4', fg: '#0b1712', weight: 3.0 },
    { text: '华夏超级联赛', bg: '#ff6a48', fg: '#180b07', weight: 1.65, cn: true },
    { text: 'MATCHDAY', bg: '#0d1a14', fg: '#f2efe4', weight: 1.5 },
    { text: home.code, bg: home.colors.primary, fg: home.colors.text, weight: 0.65 },
    { text: 'TOUCHLINE 边线', bg: '#143528', fg: '#f2efe4', weight: 2.1 },
    { text: away.code, bg: away.colors.primary, fg: away.colors.text, weight: 0.65 },
  ];
}

export function createAdTexture(brands: AdBrand[], width = 4096, height = 72, seed = 5): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(width, height);
  ctx.fillStyle = '#050b0a';
  ctx.fillRect(0, 0, width, height);
  const totalWeight = brands.reduce((s, b) => s + b.weight, 0);
  let x = 0;
  for (let i = 0; i < brands.length; i++) {
    const b = brands[i];
    const pw = (b.weight / totalWeight) * width;
    // panel background
    const g = ctx.createLinearGradient(0, 0, 0, height);
    g.addColorStop(0, shadeHex(b.bg, 0.07));
    g.addColorStop(0.55, b.bg);
    g.addColorStop(1, shadeHex(b.bg, -0.16));
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, pw, height);
    // soft glossy sweep
    const sheen = ctx.createLinearGradient(x, 0, x + pw, 0);
    sheen.addColorStop(0, 'rgba(255,255,255,0.13)');
    sheen.addColorStop(0.3, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.75, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(255,255,255,0.07)');
    ctx.fillStyle = sheen;
    ctx.fillRect(x, 0, pw, height);
    // separator
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x - 1, 0, 2, height);
    // text
    const family = b.cn ? CN_FONT : DISPLAY_FONT;
    const size = Math.round(height * 0.62);
    ctx.save();
    ctx.shadowColor = b.fg;
    ctx.shadowBlur = 8;
    drawFitText(ctx, b.text, x + pw / 2, height * 0.52, pw * 0.86, family, 800, size, b.fg, {
      tracking: b.cn ? 5 : 4,
      minSize: 10,
    });
    ctx.restore();
    x += pw;
  }
  // LED pixel grid + scanlines
  ctx.fillStyle = 'rgba(0,0,0,0.10)';
  for (let gx = 0; gx < width; gx += 4) ctx.fillRect(gx, 0, 1, height);
  for (let gy = 0; gy < height; gy += 4) ctx.fillRect(0, gy, width, 1);
  // top/bottom bezel
  const bez = ctx.createLinearGradient(0, 0, 0, height);
  bez.addColorStop(0, 'rgba(0,0,0,0.5)');
  bez.addColorStop(0.14, 'rgba(0,0,0,0)');
  bez.addColorStop(0.86, 'rgba(0,0,0,0)');
  bez.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = bez;
  ctx.fillRect(0, 0, width, height);
  const tex = toTexture(canvas, { anisotropy: 8, clamp: true });
  tex.name = `ad-${seed}`;
  return tex;
}

export function createRibbonTexture(home: Club, away: Club): THREE.CanvasTexture {
  const W = 4096;
  const H = 80;
  const { canvas, ctx } = makeCanvas(W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#050c0a');
  g.addColorStop(0.5, '#0a1713');
  g.addColorStop(1, '#040a08');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // repeating loop of league marks
  const items: { text: string; fg: string; family: string; weight: number }[] = [
    { text: 'TOUCHLINE 边线', fg: '#d2ff5c', family: DISPLAY_FONT, weight: 1.5 },
    { text: '华夏超级联赛', fg: '#f2efe4', family: CN_FONT, weight: 1.2 },
    { text: 'HUAXIA SUPER LEAGUE', fg: '#f2efe4', family: DISPLAY_FONT, weight: 1.5 },
    { text: 'MATCHDAY', fg: '#ff6a48', family: DISPLAY_FONT, weight: 0.9 },
    { text: `${home.code} vs ${away.code}`, fg: '#d2ff5c', family: DISPLAY_FONT, weight: 0.9 },
    { text: '边线', fg: '#f2efe4', family: CN_FONT, weight: 0.5 },
  ];
  const total = items.reduce((s, it) => s + it.weight, 0);
  let x = 0;
  for (const it of items) {
    const pw = (it.weight / total) * W;
    drawFitText(ctx, it.text, x + pw / 2, H * 0.52, pw * 0.84, it.family, 800, Math.round(H * 0.6), it.fg, {
      tracking: 5,
      shadow: it.fg,
      shadowBlur: 7,
      minSize: 10,
    });
    // small diamond separators
    ctx.save();
    ctx.translate(x, H / 2);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = 'rgba(210,255,92,0.7)';
    ctx.fillRect(-3, -3, 6, 6);
    ctx.restore();
    x += pw;
  }
  // LED texture + edge fade
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let gx = 0; gx < W; gx += 4) ctx.fillRect(gx, 0, 1, H);
  for (let gy = 0; gy < H; gy += 4) ctx.fillRect(0, gy, W, 1);
  const bez = ctx.createLinearGradient(0, 0, 0, H);
  bez.addColorStop(0, 'rgba(0,0,0,0.6)');
  bez.addColorStop(0.2, 'rgba(0,0,0,0)');
  bez.addColorStop(0.8, 'rgba(0,0,0,0)');
  bez.addColorStop(1, 'rgba(0,0,0,0.6)');
  ctx.fillStyle = bez;
  ctx.fillRect(0, 0, W, H);
  const tex = toTexture(canvas, { anisotropy: 8, clamp: true });
  tex.name = 'ribbon';
  return tex;
}

export function createFloodlightTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const { canvas, ctx } = makeCanvas(W, H);
  ctx.fillStyle = '#0a0f12';
  ctx.fillRect(0, 0, W, H);
  const cols = 10;
  const rows = 5;
  const padX = 14;
  const padY = 14;
  const cw = (W - padX * 2) / cols;
  const ch = (H - padY * 2) / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = padX + c * cw + 4;
      const y = padY + r * ch + 4;
      ctx.save();
      ctx.shadowColor = 'rgba(255, 247, 226, 1)';
      ctx.shadowBlur = 26;
      const g = ctx.createLinearGradient(x, y, x + cw - 8, y + ch - 8);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.5, '#fffaf0');
      g.addColorStop(1, '#fff0cc');
      ctx.fillStyle = g;
      roundRect(ctx, x + 2, y + 2, cw - 10, ch - 10, 7);
      ctx.fill();
      ctx.restore();
    }
  }
  // housing bars
  ctx.fillStyle = 'rgba(6, 9, 10, 0.85)';
  ctx.fillRect(0, 0, W, 10);
  ctx.fillRect(0, H - 10, W, 10);
  const tex = toTexture(canvas, { anisotropy: 4, clamp: true });
  tex.name = 'floodlight';
  return tex;
}

// ─────────────────────────────────────────────────────────────────────────────
// Glow / blob textures
// ─────────────────────────────────────────────────────────────────────────────

export function createGlowTexture(softness = 0.5): THREE.CanvasTexture {
  const S = 256;
  const { canvas, ctx } = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.12 + softness * 0.1, 'rgba(255,255,255,0.82)');
  g.addColorStop(0.32 + softness * 0.12, 'rgba(255,255,255,0.36)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = toTexture(canvas, { anisotropy: 2, clamp: true });
  tex.name = 'glow';
  return tex;
}

export function createBlobTexture(): THREE.CanvasTexture {
  const S = 128;
  const { canvas, ctx } = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.92)');
  g.addColorStop(0.42, 'rgba(0,0,0,0.62)');
  g.addColorStop(0.75, 'rgba(0,0,0,0.2)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = toTexture(canvas, { anisotropy: 2, clamp: true });
  tex.name = 'blob';
  return tex;
}

export function createRingTexture(): THREE.CanvasTexture {
  const S = 256;
  const { canvas, ctx } = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);
  // soft ring with a brighter core line
  const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.5);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.62, 'rgba(255,255,255,0)');
  g.addColorStop(0.76, 'rgba(255,255,255,0.6)');
  g.addColorStop(0.86, 'rgba(255,255,255,1)');
  g.addColorStop(0.94, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = toTexture(canvas, { anisotropy: 4, clamp: true });
  tex.name = 'ring';
  return tex;
}

// ─────────────────────────────────────────────────────────────────────────────
// Ball
// ─────────────────────────────────────────────────────────────────────────────

export function createBallTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const { canvas, ctx } = makeCanvas(W, H);
  const rng = makeRng(311);

  // base: warm match-ball white
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#f6f3e9');
  bg.addColorStop(0.5, '#eeeade');
  bg.addColorStop(1, '#e4dfd0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const project = (lonDeg: number, latDeg: number) => ({
    x: ((lonDeg + 180) / 360) * W,
    y: ((90 - latDeg) / 180) * H,
  });

  // dark geometric panels: poles + two rings of 5
  const centers: [number, number][] = [
    [0, 86],
    [0, -86],
    [0, 26],
    [72, 26],
    [144, 26],
    [216, 26],
    [288, 26],
    [36, -26],
    [108, -26],
    [180, -26],
    [252, -26],
    [324, -26],
  ];
  const panel = (lon: number, lat: number, radius: number, fill: string, rotate = 0) => {
    const pts: { x: number; y: number }[] = [];
    const n = 5;
    for (let k = 0; k < n; k++) {
      const a = rotate + (k / n) * Math.PI * 2;
      const rl = radius;
      const llon = lon + Math.cos(a) * rl * 1.25;
      const llat = lat + Math.sin(a) * rl;
      for (const off of [-W, 0, W]) {
        const p = project(llon, clamp(llat, -88, 88));
        pts.push({ x: p.x + off, y: p.y });
      }
    }
    ctx.fillStyle = fill;
    for (const off of [-W, 0, W]) {
      ctx.beginPath();
      let first = true;
      for (let k = 0; k < n; k++) {
        const a = rotate + (k / n) * Math.PI * 2;
        const rl = radius;
        const p = project(lon + Math.cos(a) * rl * 1.25, clamp(lat + Math.sin(a) * rl, -88, 88));
        const x = p.x + off;
        if (first) {
          ctx.moveTo(x, p.y);
          first = false;
        } else ctx.lineTo(x, p.y);
      }
      ctx.closePath();
      ctx.fill();
    }
  };

  // subtle lime halo behind panels
  for (const [lon, lat] of centers) {
    const p = project(lon, lat);
    for (const off of [-W, 0, W]) {
      const g = ctx.createRadialGradient(p.x + off, p.y, 2, p.x + off, p.y, 34);
      g.addColorStop(0, 'rgba(210, 255, 92, 0.42)');
      g.addColorStop(1, 'rgba(210, 255, 92, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(p.x + off - 36, p.y - 36, 72, 72);
    }
  }
  for (const [lon, lat] of centers) {
    panel(lon, lat, 17, '#0d1b24', 0.3);
  }
  // inner accent
  for (const [lon, lat] of centers) {
    panel(lon, lat, 8.5, '#173442', 0.9);
  }

  // seams: thin graphite arcs connecting panels
  ctx.strokeStyle = 'rgba(20, 34, 40, 0.55)';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  for (const [lon, lat] of centers) {
    if (lat < 0) continue;
    for (const other of centers) {
      if (other === undefined || other[1] > lat) continue;
      const d = Math.hypot(lon - other[0], lat - other[1]);
      if (d > 62 || d < 24) continue;
      const a = project(lon, lat);
      const b = project(other[0], other[1]);
      for (const off of [-W, 0, W]) {
        ctx.beginPath();
        ctx.moveTo(a.x + off, a.y);
        ctx.quadraticCurveTo((a.x + b.x) / 2 + off, (a.y + b.y) / 2 - 12, b.x + off, b.y);
        ctx.stroke();
      }
    }
  }

  // specks / micro texture
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(20,30,34,0.16)' : 'rgba(255,255,255,0.2)';
    ctx.beginPath();
    ctx.arc(rng() * W, rng() * H, 0.6 + rng() * 1.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // brand mark
  for (const x of [W * 0.5, W * 0.5 + W, W * 0.5 - W]) {
    drawFitText(ctx, 'TOUCHLINE', x, H * 0.52, 66, DISPLAY_FONT, 800, 17, 'rgba(13, 27, 36, 0.85)', {
      tracking: 1.5,
      minSize: 8,
    });
  }

  // subtle pole shading
  const shade = ctx.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, 'rgba(10, 20, 25, 0.24)');
  shade.addColorStop(0.2, 'rgba(10, 20, 25, 0)');
  shade.addColorStop(0.8, 'rgba(10, 20, 25, 0)');
  shade.addColorStop(1, 'rgba(10, 20, 25, 0.24)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  const tex = toTexture(canvas, { anisotropy: 8, clamp: true });
  tex.name = 'ball';
  return tex;
}

// ─────────────────────────────────────────────────────────────────────────────
// Shirts / crests
// ─────────────────────────────────────────────────────────────────────────────

export interface ShirtTextureOptions {
  style: KitStyle;
  number: number;
  isGK: boolean;
}

/**
 * Shirt texture for a tapered torso cylinder:
 * canvas x → around the torso (front seam at x=0/W, back centre at W/2),
 * canvas y → top (shoulders) to bottom (waist).
 */
export function createShirtTexture({ style, number, isGK }: ShirtTextureOptions): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const { canvas, ctx } = makeCanvas(W, H);
  const rng = makeRng(1000 + number * 37 + (isGK ? 7919 : 0));

  const base = isGK ? style.gkShirt : style.shirt;
  const alt = isGK ? shadeHex(style.gkShirt, lighten(isGK ? style.gkShirt : style.shirt, 0.16)) : style.shirtAlt;
  const pattern = isGK ? 'solid' : style.pattern;
  const accent = isGK ? (luminance(style.gkShirt) > 0.55 ? '#0b1712' : '#f2efe4') : style.accent;

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // ── pattern ───────────────────────────────────────────────────────────────
  if (pattern === 'stripes') {
    const n = 9;
    const sw = W / n;
    for (let i = 0; i < n; i++) {
      if (i % 2 === 0) continue;
      ctx.fillStyle = alt;
      ctx.fillRect(i * sw, 0, sw + 0.6, H);
    }
    // thin accent piping on the outer stripes
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.75;
    ctx.fillRect(0, 0, 5, H);
    ctx.fillRect(W - 5, 0, 5, H);
    ctx.globalAlpha = 1;
  } else if (pattern === 'hoops') {
    const n = 7;
    const hh = H / n;
    for (let i = 0; i < n; i++) {
      if (i % 2 === 0) continue;
      ctx.fillStyle = alt;
      ctx.fillRect(0, i * hh, W, hh + 0.6);
    }
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.7;
    ctx.fillRect(0, H * 0.52, W, 5);
    ctx.globalAlpha = 1;
  } else if (pattern === 'sash') {
    // two diagonal sashes wrapping seamlessly around the torso
    const thick = H * 0.2;
    ctx.fillStyle = alt;
    for (let x = 0; x < W; x += 2) {
      const phase = ((x / W) * 2 + 0.08) % 1;
      let yc = phase * H;
      ctx.fillRect(x, yc - thick / 2, 2.4, thick);
      yc -= H;
      ctx.fillRect(x, yc - thick / 2, 2.4, thick);
    }
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.8;
    for (let x = 0; x < W; x += 2) {
      const yc = ((((x / W) * 2 + 0.08) % 1) * H + thick * 0.5 + 5) % H;
      ctx.fillRect(x, yc, 2.2, 5);
    }
    ctx.globalAlpha = 1;
  } else if (pattern === 'halves') {
    // player's right side (u 0..0.5) base, left side (u 0.5..1) alt
    ctx.fillStyle = alt;
    ctx.fillRect(W * 0.5, 0, W * 0.5, H);
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(W * 0.5 - 4, 0, 8, H);
    ctx.globalAlpha = 1;
  } else if (pattern === 'check') {
    const cols = 8;
    const rowsN = 6;
    const cw = W / cols;
    const ch = H / rowsN;
    for (let r = 0; r < rowsN; r++) {
      for (let c = 0; c < cols; c++) {
        if ((r + c) % 2 === 0) continue;
        ctx.fillStyle = alt;
        ctx.fillRect(c * cw, r * ch, cw + 0.5, ch + 0.5);
      }
    }
  } else {
    // solid: side seams in accent + subtle chest band
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.92;
    ctx.fillRect(W * 0.25 - 7, 0, 14, H);
    ctx.fillRect(W * 0.75 - 7, 0, 14, H);
    ctx.globalAlpha = 1;
  }

  // GK: diagonal subtle panel + accent cuff bands
  if (isGK) {
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#ffffff';
    for (let x = -H; x < W + H; x += 110) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 46, 0);
      ctx.lineTo(x + 46 + H, H);
      ctx.lineTo(x + H, H);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.9;
    ctx.fillRect(0, H * 0.06, W, 9);
    ctx.fillRect(0, H * 0.9, W, 9);
    ctx.globalAlpha = 1;
  }

  // ── fabric shading / noise ────────────────────────────────────────────────
  const noise = makeCanvas(128, 128);
  const nctx = noise.ctx;
  const nimg = nctx.createImageData(128, 128);
  for (let i = 0; i < 128 * 128; i++) {
    const v = 60 + Math.floor(rng() * 160);
    nimg.data[i * 4] = v;
    nimg.data[i * 4 + 1] = v;
    nimg.data[i * 4 + 2] = v;
    nimg.data[i * 4 + 3] = 255;
  }
  nctx.putImageData(nimg, 0, 0);
  const pat = ctx.createPattern(noise.canvas, 'repeat');
  if (pat) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
  // vertical drape shading: brighter chest, darker waist & side seams
  const drape = ctx.createLinearGradient(0, 0, 0, H);
  drape.addColorStop(0, 'rgba(255,255,255,0.10)');
  drape.addColorStop(0.32, 'rgba(255,255,255,0.03)');
  drape.addColorStop(0.7, 'rgba(0,0,0,0.05)');
  drape.addColorStop(1, 'rgba(0,0,0,0.24)');
  ctx.fillStyle = drape;
  ctx.fillRect(0, 0, W, H);
  // side seam shadows at u=0.25/0.75
  for (const sx of [W * 0.25, W * 0.75]) {
    const g = ctx.createLinearGradient(sx - 46, 0, sx + 46, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.17)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx - 46, 0, 92, H);
  }

  // ── number on the back ────────────────────────────────────────────────────
  const numColor = isGK ? style.gkText : style.text;
  const outline = isGK ? style.gkTextOutline : style.textOutline;
  const numStr = String(number);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // back centre at x = W/2, number sits on the upper-mid back
  const cx = W * 0.5;
  const cy = H * 0.4;
  const size = numStr.length > 1 ? 196 : 226;
  ctx.font = `900 ${size}px ${DISPLAY_FONT}`;
  TRACKING_CTX(ctx).letterSpacing = '-4px';
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 16;
  ctx.strokeText(numStr, cx, cy);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = numColor;
  ctx.fillText(numStr, cx, cy);
  // small club code above the number
  ctx.font = `800 40px ${DISPLAY_FONT}`;
  TRACKING_CTX(ctx).letterSpacing = '8px';
  ctx.fillStyle = numColor;
  ctx.globalAlpha = 0.92;
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 6;
  ctx.fillText(isGK ? 'GK' : style.code, cx, H * 0.14);
  ctx.restore();

  // subtle crew-neck collar at the top
  ctx.fillStyle = 'rgba(8, 14, 12, 0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, 6, 78, 24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.ellipse(cx, 3, 88, 26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  const tex = toTexture(canvas, { anisotropy: 8, clamp: true });
  tex.name = `shirt-${number}`;
  return tex;
}

function lighten(hex: string, amount: number): number {
  return amount;
}

/** Small crest / chest badge for shirts. */
export function createCrestTexture(club: Club): THREE.CanvasTexture {
  const S = 128;
  const { canvas, ctx } = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);
  // shield
  const shield = () => {
    ctx.beginPath();
    ctx.moveTo(16, 12);
    ctx.lineTo(112, 12);
    ctx.lineTo(112, 66);
    ctx.quadraticCurveTo(108, 104, 64, 120);
    ctx.quadraticCurveTo(20, 104, 16, 66);
    ctx.closePath();
  };
  shield();
  ctx.fillStyle = club.colors.primary;
  ctx.fill();
  ctx.save();
  shield();
  ctx.clip();
  ctx.fillStyle = club.colors.secondary;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.moveTo(16, 12);
  ctx.lineTo(112, 12);
  ctx.lineTo(112, 42);
  ctx.lineTo(16, 42);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.restore();
  shield();
  ctx.lineWidth = 6;
  ctx.strokeStyle = club.colors.accent;
  ctx.stroke();
  drawFitText(ctx, club.emblemChar, 64, 76, 74, CN_FONT, 900, 58, club.colors.text, { minSize: 22 });
  const tex = toTexture(canvas, { anisotropy: 8, clamp: true });
  tex.name = 'crest';
  return tex;
}
