/**
 * Match2D — premium broadcast tactical board (canvas 2D).
 *
 * Self-managed requestAnimationFrame + ResizeObserver; reads the engine through
 * the stable `getSnapshot` ref so React never re-renders per frame.
 *
 * Camera modes:
 *  - `full`   : whole pitch with surround, fit to the board (eased zoom = 1)
 *  - `follow` : ~1.66× zoom tracking the ball with velocity look-ahead
 *
 * The board renders: mowing stripes, full markings, goals + nets, subtle
 * tactical grid/zone hints, offside line + shaded beyond-line zone, player
 * discs with kit patterns/numbers/short names, user-team lime ring, carrier
 * pulse, ball with height lift + ground shadow + motion trail, and editorial
 * board chrome (title / camera / attack direction).
 */
import { useEffect, useMemo, useRef } from 'react';
import { PITCH } from '../../game/constants';
import type { Club, MatchPlayerSnapshot, MatchSnapshot, TeamSide } from '../../game/types';
import { buildMatchPalette, withAlpha, type KitPalette, type MatchPalette } from './kit';
import './match.css';

export type Match2DCamera = 'full' | 'follow';

export interface Match2DProps {
  getSnapshot: () => MatchSnapshot;
  homeClub: Club;
  awayClub: Club;
  userSide: TeamSide;
  camera: Match2DCamera;
  className?: string;
}

// World view extents used to fit the camera (metres): pitch is 105 × 68,
// leaving a surround for chrome + run-off.
const VIEW_HALF_X = 58;
const VIEW_HALF_Y = 37;
const FOLLOW_ZOOM = 1.66;

const FONT_DISPLAY = '"Barlow Condensed", "Arial Narrow", "Microsoft YaHei", sans-serif';
const FONT_BODY = '"Manrope", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';

const IVORY = '#f2efe4';
const LIME = '#d2ff5c';

interface Size {
  w: number;
  h: number;
  dpr: number;
}

interface Cam {
  x: number;
  y: number;
  zoom: number;
}

interface TrailPoint {
  x: number;
  y: number;
  z: number;
}

interface OffsideInfo {
  x: number;
  dir: 1 | -1;
}

interface DrawContext {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  cam: Cam;
  s: number;
  /** world → screen (base plane) */
  p: (wx: number, wy: number) => [number, number];
  palette: MatchPalette;
  userSide: TeamSide;
  offside: OffsideInfo | null;
  /** animation time in seconds (for pulses) */
  t: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

/** Draw text with manual letter-spacing; returns the drawn width. */
function spacedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  spacing: number,
  align: 'left' | 'right' = 'left',
): number {
  const chars = Array.from(text);
  let total = 0;
  for (const ch of chars) total += ctx.measureText(ch).width + spacing;
  total -= spacing;
  let cursor = align === 'right' ? x - total : x;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  for (const ch of chars) {
    ctx.fillText(ch, cursor, y);
    cursor += ctx.measureText(ch).width + spacing;
  }
  ctx.textAlign = prevAlign;
  return total;
}

interface PillOpts {
  bg?: string;
  fg?: string;
  font?: string;
  padX?: number;
  padY?: number;
  border?: string;
  align?: 'left' | 'right' | 'center';
  dot?: string;
  radius?: number;
}

/** Draw a small rounded label; returns its rect. */
function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  opts: PillOpts = {},
): { x: number; y: number; w: number; h: number } {
  const font = opts.font ?? `600 10px ${FONT_BODY}`;
  const padX = opts.padX ?? 7;
  const padY = opts.padY ?? 4;
  const dotGap = opts.dot ? 11 : 0;
  ctx.save();
  ctx.font = font;
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width;
  const w = tw + padX * 2 + dotGap;
  const h = 20 + (padY - 4) * 2;
  let rx = x;
  if (opts.align === 'right') rx = x - w;
  else if (opts.align === 'center') rx = x - w / 2;
  const ry = y - h / 2;
  ctx.fillStyle = opts.bg ?? 'rgba(5, 11, 8, 0.72)';
  roundRectPath(ctx, rx, ry, w, h, opts.radius ?? 7);
  ctx.fill();
  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  if (opts.dot) {
    ctx.beginPath();
    ctx.arc(rx + padX + 3, y, 3, 0, Math.PI * 2);
    ctx.fillStyle = opts.dot;
    ctx.fill();
  }
  ctx.fillStyle = opts.fg ?? IVORY;
  ctx.textAlign = 'left';
  ctx.fillText(text, rx + padX + dotGap, y + 0.5);
  ctx.restore();
  return { x: rx, y: ry, w, h };
}

// ─────────────────────────────────────────────────────────────────────────────
// Offside line computation
// ─────────────────────────────────────────────────────────────────────────────

function computeOffside(snap: MatchSnapshot): OffsideInfo | null {
  const ball = snap.ball;
  const players = snap.players ?? [];
  if (!ball || players.length < 2) return null;
  const homeDir: 1 | -1 = snap.attackDir?.home === -1 ? -1 : 1;

  let attacking: TeamSide | undefined;
  if (ball.ownerId) {
    attacking = players.find((p) => p.id === ball.ownerId)?.team;
  }
  if (!attacking) attacking = ball.lastTouchTeam;
  if (!attacking) return null;

  // Offside does not apply from a throw-in, corner or goal kick.
  const restartType = snap.restart?.type;
  if (restartType === 'throw_in' || restartType === 'corner' || restartType === 'goal_kick') return null;

  const dir: 1 | -1 = attacking === 'home' ? homeDir : homeDir === 1 ? -1 : 1;
  const ballX = ball.x ?? 0;
  // Only show the line when the attack is in the opponent's half.
  if (dir === 1 ? ballX < -1.5 : ballX > 1.5) return null;

  const defending = attacking === 'home' ? 'away' : 'home';
  const defenders = players.filter((p) => p.team === defending);
  if (defenders.length < 2) return null;
  const sorted = [...defenders].sort((a, b) => (dir === 1 ? b.x - a.x : a.x - b.x));
  const secondLast = sorted[1]?.x ?? (dir === 1 ? PITCH.halfLength : -PITCH.halfLength);
  const offsideX = dir === 1 ? clamp(secondLast, 0, PITCH.halfLength) : clamp(secondLast, -PITCH.halfLength, 0);
  return { x: offsideX, dir };
}

// ─────────────────────────────────────────────────────────────────────────────
// Board background + pitch
// ─────────────────────────────────────────────────────────────────────────────

function drawBoardBackground(d: DrawContext): void {
  const { ctx, W, H } = d;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0a1a14');
  g.addColorStop(0.45, '#07130f');
  g.addColorStop(1, '#040b08');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Ambient light pools
  const glow = ctx.createRadialGradient(W * 0.5, H * 0.42, 10, W * 0.5, H * 0.42, Math.max(W, H) * 0.68);
  glow.addColorStop(0, 'rgba(74, 148, 108, 0.16)');
  glow.addColorStop(0.55, 'rgba(28, 76, 54, 0.07)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Fine diagonal pinstripes for an editorial analysis-board feel
  ctx.save();
  ctx.globalAlpha = 0.028;
  ctx.strokeStyle = IVORY;
  ctx.lineWidth = 1;
  const step = 26;
  for (let x = -H; x < W + H; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + H, H);
    ctx.stroke();
  }
  ctx.restore();

  // Vignette
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

function drawPitch(d: DrawContext, time: number): void {
  const { ctx } = d;
  const p = d.p;
  const s = d.s;
  const [x0, y0] = p(-PITCH.halfLength, -PITCH.halfWidth);
  const [x1, y1] = p(PITCH.halfLength, PITCH.halfWidth);
  const pw = x1 - x0;
  const ph = y1 - y0;

  // Pitched shadow under the grass slab
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#0b241b';
  ctx.fillRect(x0, y0, pw, ph);
  ctx.restore();

  // Mowing stripes (14 bands along the length), subtle two-tone grass
  const bands = 14;
  const bandW = PITCH.length / bands;
  for (let i = 0; i < bands; i++) {
    const wx = -PITCH.halfLength + i * bandW;
    const [bx0, by0] = p(wx, -PITCH.halfWidth);
    const [bx1, by1] = p(wx + bandW + 0.02, PITCH.halfWidth);
    ctx.fillStyle = i % 2 === 0 ? '#123a2b' : '#0e3124';
    ctx.fillRect(bx0, by0, bx1 - bx0, by1 - by0);
  }

  // Light / shade gradient across the pitch
  const light = ctx.createLinearGradient(x0, y0, x1, y1);
  light.addColorStop(0, 'rgba(255, 255, 255, 0.075)');
  light.addColorStop(0.42, 'rgba(255, 255, 255, 0.0)');
  light.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
  ctx.fillStyle = light;
  ctx.fillRect(x0, y0, pw, ph);

  // Soft centre spotlight + edge vignette inside the grass
  const spot = ctx.createRadialGradient(
    x0 + pw * 0.5,
    y0 + ph * 0.45,
    Math.min(pw, ph) * 0.1,
    x0 + pw * 0.5,
    y0 + ph * 0.5,
    Math.max(pw, ph) * 0.68,
  );
  spot.addColorStop(0, 'rgba(210, 255, 92, 0.055)');
  spot.addColorStop(0.55, 'rgba(210, 255, 92, 0.012)');
  spot.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
  ctx.fillStyle = spot;
  ctx.fillRect(x0, y0, pw, ph);

  // Subtle mowing grain lines
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.022)';
  ctx.lineWidth = 1;
  for (let wy = -PITCH.halfWidth + 2; wy < PITCH.halfWidth; wy += 2.4) {
    const [lx, ly] = p(-PITCH.halfLength, wy);
    const [rx] = p(PITCH.halfLength, wy);
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(rx, ly);
    ctx.stroke();
  }
  ctx.restore();

  // ── Tactical grid / zone hints ─────────────────────────────────────────────
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, pw, ph);
  ctx.clip();

  // 5m analysis grid
  ctx.strokeStyle = 'rgba(242, 239, 228, 0.04)';
  ctx.lineWidth = 1;
  for (let gx = -50; gx <= 50; gx += 5) {
    const [ax, ay] = p(gx, -PITCH.halfWidth);
    const [bx, by] = p(gx, PITCH.halfWidth);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  for (let gy = -30; gy <= 30; gy += 5) {
    const [ax, ay] = p(-PITCH.halfLength, gy);
    const [bx, by] = p(PITCH.halfLength, gy);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  // Thirds lines (dashed)
  ctx.strokeStyle = 'rgba(210, 255, 92, 0.14)';
  ctx.setLineDash([3, 8]);
  for (const gx of [-17.5, 17.5]) {
    const [ax, ay] = p(gx, -PITCH.halfWidth);
    const [bx, by] = p(gx, PITCH.halfWidth);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Offside shade (beyond-the-line zone) — sits under players/markings
  const offside = d.offside;
  if (offside) {
    const [zx0, zy0] = p(offside.dir === 1 ? offside.x : -PITCH.halfLength, -PITCH.halfWidth);
    const [zx1, zy1] = p(offside.dir === 1 ? PITCH.halfLength : offside.x, PITCH.halfWidth);
    const shade = ctx.createLinearGradient(zx0, 0, zx1, 0);
    shade.addColorStop(0, 'rgba(210, 255, 92, 0.075)');
    shade.addColorStop(1, 'rgba(210, 255, 92, 0.018)');
    ctx.fillStyle = shade;
    ctx.fillRect(zx0, zy0, Math.max(0, zx1 - zx0), zy1 - zy0);
  }
  ctx.restore();

  // ── Markings ───────────────────────────────────────────────────────────────
  const line = 'rgba(244, 241, 231, 0.86)';
  const lw = clamp(s * 0.24, 1.4, 2.2);
  const seg = (ax: number, ay: number, bx: number, by: number): void => {
    const [sx1, sy1] = p(ax, ay);
    const [sx2, sy2] = p(bx, by);
    ctx.beginPath();
    ctx.moveTo(sx1, sy1);
    ctx.lineTo(sx2, sy2);
    ctx.stroke();
  };
  const strokeRectW = (ax: number, ay: number, bx: number, by: number): void => {
    const [sx1, sy1] = p(ax, ay);
    const [sx2, sy2] = p(bx, by);
    ctx.strokeRect(sx1, sy1, sx2 - sx1, sy2 - sy1);
  };
  const circleAt = (wx: number, wy: number, radiusM: number): void => {
    const [sx, sy] = p(wx, wy);
    ctx.beginPath();
    ctx.arc(sx, sy, radiusM * s, 0, Math.PI * 2);
    ctx.stroke();
  };
  const arcAt = (wx: number, wy: number, radiusM: number, from: number, to: number): void => {
    const [sx, sy] = p(wx, wy);
    ctx.beginPath();
    ctx.arc(sx, sy, radiusM * s, from, to);
    ctx.stroke();
  };
  const spotAt = (wx: number, wy: number, radiusPx = 2.4): void => {
    const [sx, sy] = p(wx, wy);
    ctx.beginPath();
    ctx.arc(sx, sy, radiusPx, 0, Math.PI * 2);
    ctx.fill();
  };

  ctx.save();
  ctx.strokeStyle = line;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Boundary + halfway
  strokeRectW(-PITCH.halfLength, -PITCH.halfWidth, PITCH.halfLength, PITCH.halfWidth);
  seg(0, -PITCH.halfWidth, 0, PITCH.halfWidth);

  // Centre circle + spot
  circleAt(0, 0, PITCH.centreCircle);
  ctx.fillStyle = line;
  spotAt(0, 0, clamp(s * 0.3, 2.2, 3.2));

  // Penalty areas + six-yard boxes + spots + arcs
  const paY = PITCH.penaltyAreaWidth / 2;
  const syY = PITCH.sixYardWidth / 2;
  const theta = Math.acos((PITCH.penaltyAreaDepth - PITCH.penaltySpot) / PITCH.centreCircle);
  for (const dir of [-1, 1] as const) {
    const goalLine = dir * PITCH.halfLength;
    const paX = goalLine - dir * PITCH.penaltyAreaDepth;
    const sixX = goalLine - dir * PITCH.sixYardDepth;
    strokeRectW(Math.min(goalLine, paX), -paY, Math.max(goalLine, paX), paY);
    strokeRectW(Math.min(goalLine, sixX), -syY, Math.max(goalLine, sixX), syY);
    const spotX = goalLine - dir * PITCH.penaltySpot;
    ctx.fillStyle = line;
    spotAt(spotX, 0, clamp(s * 0.28, 2.2, 3));
    // Penalty arc (only the part outside the box)
    if (dir === 1) {
      arcAt(spotX, 0, PITCH.centreCircle, Math.PI - theta, Math.PI + theta);
    } else {
      arcAt(spotX, 0, PITCH.centreCircle, -theta, theta);
    }
  }

  // Corner arcs
  const cr = PITCH.cornerArc;
  arcAt(-PITCH.halfLength, -PITCH.halfWidth, cr, 0, Math.PI / 2);
  arcAt(PITCH.halfLength, -PITCH.halfWidth, cr, Math.PI / 2, Math.PI);
  arcAt(PITCH.halfLength, PITCH.halfWidth, cr, Math.PI, Math.PI * 1.5);
  arcAt(-PITCH.halfLength, PITCH.halfWidth, cr, Math.PI * 1.5, Math.PI * 2);
  ctx.restore();

  // ── Goals + nets + corner flags ────────────────────────────────────────────
  const goalHalf = PITCH.goalWidth / 2;
  const goalDepth = PITCH.goalDepth;
  for (const dir of [-1, 1] as const) {
    const gx0 = dir * PITCH.halfLength;
    const gx1 = dir * (PITCH.halfLength + goalDepth);
    const [nx0, ny0] = p(Math.min(gx0, gx1), -goalHalf);
    const [nx1, ny1] = p(Math.max(gx0, gx1), goalHalf);
    const nw = nx1 - nx0;
    const nh = ny1 - ny0;

    // Net fill
    ctx.fillStyle = 'rgba(242, 239, 228, 0.07)';
    ctx.fillRect(nx0, ny0, nw, nh);

    // Net mesh
    ctx.save();
    ctx.beginPath();
    ctx.rect(nx0, ny0, nw, nh);
    ctx.clip();
    ctx.strokeStyle = 'rgba(242, 239, 228, 0.2)';
    ctx.lineWidth = 0.8;
    const mesh = 0.42;
    for (let gy = -goalHalf; gy <= goalHalf + 0.01; gy += mesh) {
      const [, ly] = p(gx0, gy);
      ctx.beginPath();
      ctx.moveTo(nx0, ly);
      ctx.lineTo(nx1, ly);
      ctx.stroke();
    }
    for (let gx = 0; gx <= goalDepth + 0.01; gx += mesh) {
      const [lx] = p(gx0 + dir * gx, 0);
      ctx.beginPath();
      ctx.moveTo(lx, ny0);
      ctx.lineTo(lx, ny1);
      ctx.stroke();
    }
    ctx.restore();

    // Goal frame (back + sides)
    ctx.save();
    ctx.strokeStyle = 'rgba(242, 239, 228, 0.62)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    const [bx0, by0] = p(Math.min(gx0, gx1), -goalHalf);
    const [bx1, by1] = p(Math.max(gx0, gx1), goalHalf);
    ctx.moveTo(dir === 1 ? nx0 : nx1, by0);
    ctx.lineTo(dir === 1 ? bx1 : bx0, by0);
    ctx.lineTo(dir === 1 ? bx1 : bx0, by1);
    ctx.lineTo(dir === 1 ? nx0 : nx1, by1);
    ctx.stroke();
    ctx.restore();

    // Goal mouth line (between posts), bright
    const [px0, py0] = p(gx0, -goalHalf);
    const [px1, py1] = p(gx0, goalHalf);
    ctx.save();
    ctx.strokeStyle = 'rgba(246, 243, 232, 0.98)';
    ctx.lineWidth = Math.max(2.2, lw * 1.35);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px0, py0);
    ctx.lineTo(px1, py1);
    ctx.stroke();
    // Posts
    ctx.fillStyle = '#fbf8ee';
    for (const wy of [-goalHalf, goalHalf]) {
      const [sx, sy] = p(gx0, wy);
      ctx.beginPath();
      ctx.arc(sx, sy, clamp(s * 0.3, 2.3, 3.3), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(7, 14, 11, 0.7)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // Subtle goal-mouth glow
    const glow = ctx.createRadialGradient((px0 + px1) / 2, (py0 + py1) / 2, 2, (px0 + px1) / 2, (py0 + py1) / 2, 34);
    glow.addColorStop(0, 'rgba(210, 255, 92, 0.16)');
    glow.addColorStop(1, 'rgba(210, 255, 92, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc((px0 + px1) / 2, (py0 + py1) / 2, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Corner flags (little lime pennants outside the corners)
    for (const cy of [-1, 1] as const) {
      const [fx, fy] = p(dir * (PITCH.halfLength + 0.6), cy * (PITCH.halfWidth + 0.6));
      ctx.save();
      ctx.strokeStyle = 'rgba(242, 239, 228, 0.8)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(fx, fy + 4);
      ctx.lineTo(fx, fy - 6);
      ctx.stroke();
      ctx.fillStyle = LIME;
      ctx.beginPath();
      ctx.moveTo(fx, fy - 6);
      ctx.lineTo(fx + 7, fy - 3.5);
      ctx.lineTo(fx, fy - 1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // Offside dashed line (on top of markings, under players)
  if (offside) {
    const [lx, ly0] = p(offside.x, -PITCH.halfWidth);
    const [, ly1] = p(offside.x, PITCH.halfWidth);
    ctx.save();
    ctx.strokeStyle = 'rgba(210, 255, 92, 0.8)';
    ctx.lineWidth = 1.7;
    ctx.setLineDash([7, 6]);
    ctx.lineDashOffset = -((time * 14) % 13);
    ctx.shadowColor = 'rgba(210, 255, 92, 0.35)';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(lx, ly0);
    ctx.lineTo(lx, ly1);
    ctx.stroke();
    ctx.restore();

    // Label near the top of the line (clamped inside the board)
    const labelX = clamp(lx, 52, d.W - 52);
    const labelY = clamp(ly0 - 10, 16, d.H - 16);
    drawPill(ctx, labelX, labelY, '越位线', {
      align: 'center',
      bg: 'rgba(7, 16, 12, 0.82)',
      fg: LIME,
      font: `700 9px ${FONT_BODY}`,
      padX: 6,
      padY: 3,
      border: 'rgba(210, 255, 92, 0.3)',
      radius: 5,
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Players, ball, names
// ─────────────────────────────────────────────────────────────────────────────

function kitPattern(ctx: CanvasRenderingContext2D, kit: KitPalette, x: number, y: number, r: number, pattern: string): void {
  if (pattern === 'solid') return;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = withAlpha(kit.secondary, 0.72);
  if (pattern === 'stripes') {
    for (const off of [-0.52, 0, 0.52]) {
      ctx.fillRect(x + off * r - r * 0.16, y - r, r * 0.32, r * 2);
    }
  } else if (pattern === 'hoops') {
    for (const off of [-0.55, 0.45]) {
      ctx.fillRect(x - r, y + off * r - r * 0.15, r * 2, r * 0.3);
    }
  } else if (pattern === 'sash') {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-Math.PI / 4);
    ctx.fillRect(-r * 1.5, -r * 0.42, r * 3, r * 0.34);
    ctx.restore();
  } else if (pattern === 'halves') {
    ctx.fillRect(x, y - r, r, r * 2);
  } else if (pattern === 'check') {
    const q = r * 0.55;
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        if ((i + j) % 2 === 0) ctx.fillRect(x - r + i * q, y - r + j * q, q, q);
      }
    }
  }
  ctx.restore();
}

function drawPlayerDisc(
  d: DrawContext,
  p: MatchPlayerSnapshot,
  sx: number,
  sy: number,
  kit: KitPalette,
  pattern: string,
  r: number,
  carrier: boolean,
  t: number,
): void {
  const { ctx } = d;

  // Soft ground shadow
  const shadow = ctx.createRadialGradient(sx + 1.5, sy + r * 0.62, 1, sx + 1.5, sy + r * 0.62, r * 1.25);
  shadow.addColorStop(0, 'rgba(0, 0, 0, 0.45)');
  shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.ellipse(sx + 1.5, sy + r * 0.72, r * 1.25, r * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();

  // Carrier pulse glow + ring + facing arrow
  if (carrier) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 4.2);
    const glowR = r + 13 + pulse * 3;
    const glow = ctx.createRadialGradient(sx, sy, r * 0.6, sx, sy, glowR);
    const glowColor = kit.isUser ? '210, 255, 92' : '246, 243, 232';
    glow.addColorStop(0, `rgba(${glowColor}, ${0.34 + pulse * 0.12})`);
    glow.addColorStop(0.55, `rgba(${glowColor}, 0.14)`);
    glow.addColorStop(1, `rgba(${glowColor}, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.strokeStyle = kit.isUser ? LIME : '#f6f3e8';
    ctx.globalAlpha = 0.62 + pulse * 0.3;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(sx, sy, r + 5.5 + pulse * 1.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Facing arrow (little chevron outside the ring)
    const a = Math.atan2(Math.sin(p.facing), Math.cos(p.facing));
    const ax = sx + Math.cos(a) * (r + 12);
    const ay = sy + Math.sin(a) * (r + 12);
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(a);
    ctx.fillStyle = kit.isUser ? LIME : '#f6f3e8';
    ctx.beginPath();
    ctx.moveTo(4.4, 0);
    ctx.lineTo(-2.6, -3.4);
    ctx.lineTo(-1.2, 0);
    ctx.lineTo(-2.6, 3.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Dark contact rim
  ctx.beginPath();
  ctx.arc(sx, sy, r + 2.8, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(4, 9, 7, 0.55)';
  ctx.fill();

  // Team ring: lime for the user side, ivory (or sky when kits clash) for the opponent
  ctx.beginPath();
  ctx.arc(sx, sy, r + 2.4, 0, Math.PI * 2);
  ctx.strokeStyle = kit.ring;
  ctx.lineWidth = kit.isUser ? 2.3 : 1.8;
  ctx.stroke();

  // Disc fill (radial for a subtle domed look)
  const isGK = p.isGK;
  const fill = isGK ? kit.gkFill : kit.fill;
  const ink = isGK ? kit.gkInk : kit.ink;
  const grad = ctx.createRadialGradient(sx - r * 0.35, sy - r * 0.45, r * 0.15, sx, sy, r * 1.15);
  grad.addColorStop(0, withAlpha('#ffffff', 0.28));
  grad.addColorStop(0.35, withAlpha(fill, 1));
  grad.addColorStop(1, withAlpha(fill, 1));
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  // Pattern overlay (not on GK)
  if (!isGK) {
    ctx.save();
    ctx.globalAlpha = 0.9;
    kitPattern(ctx, kit, sx, sy, r, pattern);
    ctx.restore();
  }
  // Domed highlight
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  // Inner edge + dark outline
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(4, 9, 7, 0.62)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx, sy, r - 1.6, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Number
  ctx.save();
  ctx.font = `700 ${Math.round(r * 1.16)}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ink;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 2;
  ctx.shadowOffsetY = 0.6;
  ctx.fillText(String(p.number), sx, sy + 0.8);
  ctx.restore();
}

interface NameLabel {
  sx: number;
  sy: number;
  text: string;
  w: number;
  h: number;
  r: number;
  isUser: boolean;
  carrier: boolean;
}

function layoutAndDrawNames(ctx: CanvasRenderingContext2D, labels: NameLabel[], W: number, H: number): void {
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const collides = (x: number, y: number, w: number, h: number): boolean => {
    for (const r of placed) {
      if (x < r.x + r.w + 2 && x + w + 2 > r.x && y < r.y + r.h + 1 && y + h + 1 > r.y) return true;
    }
    return false;
  };
  const clampX = (x: number, w: number): number => clamp(x, 6, Math.max(6, W - w - 6));
  const clampY = (y: number, h: number): number => clamp(y, 6, Math.max(6, H - h - 6));

  for (const lb of labels) {
    const gap = lb.r + 6;
    const candidates: { x: number; y: number }[] = [
      { x: lb.sx - lb.w / 2, y: lb.sy + gap },
      { x: lb.sx - lb.w / 2, y: lb.sy - gap - lb.h },
      { x: lb.sx - lb.w / 2, y: lb.sy + gap + lb.h + 1 },
      { x: lb.sx - lb.w / 2, y: lb.sy - gap - lb.h * 2 - 2 },
      { x: lb.sx + lb.r + 4, y: lb.sy - lb.h / 2 },
      { x: lb.sx - lb.r - 4 - lb.w, y: lb.sy - lb.h / 2 },
      { x: lb.sx + lb.r + 4, y: lb.sy - lb.h - 2 },
      { x: lb.sx - lb.r - 4 - lb.w, y: lb.sy - lb.h - 2 },
    ];
    let chosen: { x: number; y: number } | null = null;
    for (const c of candidates) {
      const cx = clampX(c.x, lb.w);
      const cy = clampY(c.y, lb.h);
      if (!collides(cx, cy, lb.w, lb.h)) {
        chosen = { x: cx, y: cy };
        break;
      }
    }
    if (!chosen) {
      const c = candidates[0]!;
      chosen = { x: clampX(c.x, lb.w), y: clampY(c.y, lb.h) };
    }
    placed.push({ x: chosen.x, y: chosen.y, w: lb.w, h: lb.h });

    const tx = chosen.x + lb.w / 2;
    const ty = chosen.y + lb.h / 2;
    ctx.save();
    ctx.font = `${lb.carrier ? 800 : lb.isUser ? 700 : 600} 10px ${FONT_BODY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.4;
    ctx.strokeStyle = 'rgba(4, 10, 7, 0.86)';
    ctx.strokeText(lb.text, tx, ty);
    ctx.fillStyle = lb.carrier ? (lb.isUser ? '#e7ff9e' : '#ffffff') : lb.isUser ? 'rgba(244, 247, 233, 0.97)' : 'rgba(232, 234, 224, 0.88)';
    ctx.fillText(lb.text, tx, ty);
    ctx.restore();
  }
}

function drawBallShadowAndTrail(d: DrawContext, snap: MatchSnapshot, trail: TrailPoint[]): void {
  const { ctx, s } = d;
  const ball = snap.ball;
  if (!ball) return;
  const p = d.p;
  const [bx, by] = p(ball.x, ball.y);

  if (trail.length > 1) {
    for (let i = 0; i < trail.length; i++) {
      const tp = trail[i]!;
      const [tx, ty] = p(tp.x, tp.y);
      const tyS = ty - clamp(tp.z, 0, 8) * 0.72 * s;
      const k = i / (trail.length - 1);
      ctx.beginPath();
      ctx.arc(tx, tyS, 1.2 + k * 3.2, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(235, 255, 180, ${0.03 + k * 0.22})`;
      ctx.fill();
    }
  }

  const z = clamp(ball.z, 0, 10);
  const shX = bx + 2 + z * 0.85;
  const shY = by + 2.6 + z * 1.05;
  const shR = 6.4 + z * 1.35;
  const shA = 0.46 / (1 + z * 0.42);
  const sh = ctx.createRadialGradient(shX, shY, 0.5, shX, shY, shR);
  sh.addColorStop(0, `rgba(0, 0, 0, ${shA})`);
  sh.addColorStop(0.6, `rgba(0, 0, 0, ${shA * 0.55})`);
  sh.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.ellipse(shX, shY, shR, shR * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawBallOnTop(d: DrawContext, snap: MatchSnapshot, t: number): void {
  const { ctx, s } = d;
  const ball = snap.ball;
  if (!ball) return;
  const [bx, by] = d.p(ball.x, ball.y);
  const lift = clamp(ball.z, 0, 8) * 0.72 * s;
  const bxS = bx;
  const byS = by - lift;
  const speed = Math.hypot(ball.vx ?? 0, ball.vy ?? 0, ball.vz ?? 0);

  if (speed > 14) {
    const gr = Math.min(22, 9 + speed * 0.35);
    const g = ctx.createRadialGradient(bxS, byS, 1, bxS, byS, gr);
    g.addColorStop(0, 'rgba(246, 243, 232, 0.34)');
    g.addColorStop(1, 'rgba(246, 243, 232, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bxS, byS, gr, 0, Math.PI * 2);
    ctx.fill();
  }

  const br = 5.5 + (speed > 20 ? 0.8 : 0.35) * (0.5 + 0.5 * Math.sin(t * 9));
  const bg = ctx.createRadialGradient(bxS - br * 0.35, byS - br * 0.4, br * 0.2, bxS, byS, br * 1.1);
  bg.addColorStop(0, '#ffffff');
  bg.addColorStop(0.6, '#f4f1e6');
  bg.addColorStop(1, '#c9c4b2');
  ctx.beginPath();
  ctx.arc(bxS, byS, br, 0, Math.PI * 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = 'rgba(6, 12, 9, 0.82)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.fillStyle = '#1c2b23';
  ctx.beginPath();
  ctx.arc(bxS, byS, br * 0.25, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.arc(bxS + Math.cos(a) * br * 0.62, byS + Math.sin(a) * br * 0.62, br * 0.16, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(bxS - br * 0.34, byS - br * 0.36, br * 0.24, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.fill();
}

function drawChrome(d: DrawContext, snap: MatchSnapshot, camera: Match2DCamera): void {
  const { ctx, W, H } = d;
  const kitOf = (side: TeamSide): KitPalette => (side === 'home' ? d.palette.home : d.palette.away);

  // Top-left: board title
  ctx.save();
  ctx.textBaseline = 'middle';
  const y = 15;
  ctx.fillStyle = LIME;
  ctx.beginPath();
  ctx.arc(18, y, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `600 10.5px ${FONT_DISPLAY}`;
  ctx.fillStyle = 'rgba(242, 239, 228, 0.82)';
  const w1 = spacedText(ctx, 'TACTICAL BOARD', 28, y + 0.5, 1.7);
  ctx.font = `600 9.5px ${FONT_BODY}`;
  ctx.fillStyle = 'rgba(148, 164, 154, 0.95)';
  ctx.fillText('· 2D 战术板', 28 + w1 + 8, y + 0.5);
  ctx.restore();

  // Top-right: camera chip
  const camLabel = camera === 'follow' ? 'CAM · FOLLOW 跟随' : 'CAM · FULL 全场';
  drawPill(ctx, W - 16, 15, camLabel, {
    align: 'right',
    bg: 'rgba(5, 11, 8, 0.66)',
    fg: 'rgba(242, 239, 228, 0.86)',
    font: `600 9.5px ${FONT_BODY}`,
    padX: 8,
    padY: 4,
    border: 'rgba(235, 241, 225, 0.12)',
    dot: LIME,
    radius: 999,
  });

  // Bottom corners: attack direction hints (swaps at half-time)
  const homeDir: 1 | -1 = snap.attackDir?.home === -1 ? -1 : 1;
  const leftSide: TeamSide = homeDir === 1 ? 'away' : 'home';
  const rightSide: TeamSide = homeDir === 1 ? 'home' : 'away';
  const lk = kitOf(leftSide);
  const rk = kitOf(rightSide);

  const arrow = (x: number, y: number, dir: 1 | -1, color: string): void => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(dir, 1);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-8, -4);
    ctx.lineTo(-8, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  ctx.save();
  ctx.font = `700 10px ${FONT_BODY}`;
  ctx.textBaseline = 'middle';
  const bottomY = H - 16;
  // Left-attacking team: arrow sits on the outer left, then the pill.
  arrow(17, bottomY, -1, 'rgba(242, 239, 228, 0.85)');
  drawPill(ctx, 26, bottomY, `${lk.shortName} 进攻`, {
    bg: 'rgba(5, 11, 8, 0.7)',
    fg: 'rgba(242, 239, 228, 0.9)',
    font: `700 10px ${FONT_BODY}`,
    padX: 7,
    padY: 4,
    border: 'rgba(235, 241, 225, 0.1)',
    dot: lk.bar,
    radius: 999,
  });
  // Right-attacking team: pill then arrow on the outer right.
  drawPill(ctx, W - 26, bottomY, `进攻 ${rk.shortName}`, {
    align: 'right',
    bg: 'rgba(5, 11, 8, 0.7)',
    fg: 'rgba(242, 239, 228, 0.9)',
    font: `700 10px ${FONT_BODY}`,
    padX: 7,
    padY: 4,
    border: 'rgba(235, 241, 225, 0.1)',
    dot: rk.bar,
    radius: 999,
  });
  arrow(W - 17, bottomY, 1, 'rgba(242, 239, 228, 0.85)');
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

export function Match2D({ getSnapshot, homeClub, awayClub, userSide, camera, className }: Match2DProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sizeRef = useRef<Size>({ w: 0, h: 0, dpr: 1 });
  const camRef = useRef<Cam>({ x: 0, y: 0, zoom: 1 });
  const camInitRef = useRef(false);
  const trailRef = useRef<TrailPoint[]>([]);
  const lastBallRef = useRef<{ x: number; y: number; z: number } | null>(null);
  const lastTimeRef = useRef(0);
  const lastSampleRef = useRef(0);

  const palette = useMemo(() => buildMatchPalette(homeClub, awayClub, userSide), [homeClub, awayClub, userSide]);

  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const paletteRef = useRef(palette);
  paletteRef.current = palette;
  const userSideRef = useRef(userSide);
  userSideRef.current = userSide;
  const getSnapshotRef = useRef(getSnapshot);
  getSnapshotRef.current = getSnapshot;
  const patternRef = useRef({ home: homeClub.pattern, away: awayClub.pattern });
  patternRef.current = { home: homeClub.pattern, away: awayClub.pattern };

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = (): void => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      if (sizeRef.current.w === w && sizeRef.current.h === h && sizeRef.current.dpr === dpr) return;
      sizeRef.current = { w, h, dpr };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    let raf = 0;

    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame);
      const { w: W, h: H, dpr } = sizeRef.current;
      if (W < 2 || H < 2) return;
      const snap = getSnapshotRef.current();
      if (!snap) return;

      const dt = Math.min(0.1, Math.max(0.001, (now - lastTimeRef.current) / 1000 || 0.016));
      lastTimeRef.current = now;
      const t = now / 1000;

      const pal = paletteRef.current;
      const mode = cameraRef.current;
      const ball = snap.ball ?? { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };

      // ── Camera ────────────────────────────────────────────────────────────
      const s0 = Math.min(W / (VIEW_HALF_X * 2), H / (VIEW_HALF_Y * 2));
      const targetZoom = mode === 'follow' ? FOLLOW_ZOOM : 1;
      let tx = 0;
      let ty = 0;
      if (mode === 'follow') {
        const halfW = VIEW_HALF_X / FOLLOW_ZOOM;
        const halfH = VIEW_HALF_Y / FOLLOW_ZOOM;
        const rangeX = VIEW_HALF_X - halfW;
        const rangeY = VIEW_HALF_Y - halfH;
        const lookX = clamp((ball.vx ?? 0) * 0.34, -7, 7);
        const lookY = clamp((ball.vy ?? 0) * 0.34, -5, 5);
        tx = clamp((ball.x ?? 0) + lookX, -rangeX, rangeX);
        ty = clamp((ball.y ?? 0) + lookY, -rangeY, rangeY);
      }
      const cam = camRef.current;
      if (!camInitRef.current) {
        cam.x = tx;
        cam.y = ty;
        cam.zoom = targetZoom;
        camInitRef.current = true;
      } else {
        const kPos = 1 - Math.exp(-dt * (mode === 'follow' ? 4.6 : 7));
        const kZoom = 1 - Math.exp(-dt * 6.5);
        cam.x += (tx - cam.x) * kPos;
        cam.y += (ty - cam.y) * kPos;
        cam.zoom += (targetZoom - cam.zoom) * kZoom;
      }

      const cx = W / 2;
      const cy = H / 2 + 2;
      const s = s0 * cam.zoom;
      const p = (wx: number, wy: number): [number, number] => [cx + (wx - cam.x) * s, cy + (wy - cam.y) * s];

      const d: DrawContext = {
        ctx,
        W,
        H,
        cam,
        s,
        p,
        palette: pal,
        userSide: userSideRef.current,
        offside: computeOffside(snap),
        t,
      };

      // ── Ball trail bookkeeping ─────────────────────────────────────────────
      const trail = trailRef.current;
      const last = lastBallRef.current;
      const ballSpeed = Math.hypot(ball.vx ?? 0, ball.vy ?? 0, ball.vz ?? 0);
      const moved = !last || Math.hypot(ball.x - last.x, ball.y - last.y, ball.z - last.z) > 0.12;
      if (moved && (ballSpeed > 5 || trail.length > 0)) {
        if (now - lastSampleRef.current > 12 || trail.length === 0) {
          trail.push({ x: ball.x, y: ball.y, z: ball.z });
          lastSampleRef.current = now;
          if (trail.length > 15) trail.shift();
        }
      } else if (trail.length > 0 && ballSpeed < 3) {
        trail.shift();
      }
      lastBallRef.current = { x: ball.x, y: ball.y, z: ball.z };

      // ── Draw ───────────────────────────────────────────────────────────────
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      drawBoardBackground(d);
      drawPitch(d, t);

      const players = snap.players ?? [];
      const userSideNow = userSideRef.current;
      const carrierId = snap.ball?.ownerId ?? null;

      interface DrawItem {
        p: MatchPlayerSnapshot;
        sx: number;
        sy: number;
        kit: KitPalette;
        pattern: string;
      }
      const items: DrawItem[] = [];
      for (const pl of players) {
        const [sx, sy] = p(pl.x, pl.y);
        if (sx < -40 || sx > W + 40 || sy < -40 || sy > H + 40) continue;
        const kit = pl.team === 'home' ? pal.home : pal.away;
        const pattern = pl.team === 'home' ? patternRef.current.home : patternRef.current.away;
        items.push({ p: pl, sx, sy, kit, pattern });
      }
      // Draw non-carriers first so the carrier sits on top.
      items.sort((a, b) => Number(a.p.id === carrierId) - Number(b.p.id === carrierId));

      const discR = clamp(s * 1.42, 9.4, 14.2);
      // Ball trail + ball shadow are painted beneath the players so discs read clearly.
      drawBallShadowAndTrail(d, snap, trail);

      for (const it of items) {
        drawPlayerDisc(d, it.p, it.sx, it.sy, it.kit, it.pattern, discR, it.p.id === carrierId, t);
      }

      // Names: place the carrier first, then user players, then everyone else.
      const nameOrder = [...items].sort((a, b) => {
        const ca = a.p.id === carrierId ? 0 : 1;
        const cb = b.p.id === carrierId ? 0 : 1;
        if (ca !== cb) return ca - cb;
        const ua = a.p.team === userSideNow ? 0 : 1;
        const ub = b.p.team === userSideNow ? 0 : 1;
        return ua - ub;
      });
      const labels: NameLabel[] = [];
      const nameFontPx = clamp(discR * 0.86, 9.2, 11);
      ctx.save();
      for (const it of nameOrder) {
        const raw = (it.p.shortName || it.p.name || '').trim() || `#${it.p.number}`;
        const text = raw.length > 5 ? raw.slice(0, 5) : raw;
        ctx.font = `${it.p.id === carrierId ? 800 : it.p.team === userSideNow ? 700 : 600} ${nameFontPx}px ${FONT_BODY}`;
        const tw = ctx.measureText(text).width;
        labels.push({
          sx: it.sx,
          sy: it.sy,
          text,
          w: tw + 6,
          h: nameFontPx + 6,
          r: discR,
          isUser: it.p.team === userSideNow,
          carrier: it.p.id === carrierId,
        });
      }
      ctx.restore();
      layoutAndDrawNames(ctx, labels, W, H);

      // Ball on top of everything on the pitch
      drawBallOnTop(d, snap, t);

      // Editorial chrome
      drawChrome(d, snap, mode);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <div ref={wrapRef} className={`m2d ${className ?? ''}`.trim()} data-camera={camera}>
      <canvas ref={canvasRef} className="m2d__canvas" role="img" aria-label="2D 战术板：实时球员与皮球位置" />
    </div>
  );
}

export default Match2D;
