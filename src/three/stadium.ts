/**
 * Procedural night-match stadium:
 *  · 105×68 m pitch with mow stripes + all markings (baked texture)
 *  · LED perimeter boards, roof fascia ribbon, floodlight banks + corner masts
 *  · octagonal tiered crowd bowl with roofs on all sides, dedicated banners
 *  · goals with nets, corner flags, dark sky dome, haze and light pools
 */
import * as THREE from 'three';
import type { Club } from '../game/types';
import {
  buildAdBrands,
  createAdTexture,
  createCrowdTextures,
  createFloodlightTexture,
  createGlowTexture,
  createPitchTexture,
  createRibbonTexture,
} from './textures';
import { makeRng } from './util';

export interface StadiumOptions {
  homeClub: Club;
  awayClub: Club;
  /** Lower = lighter scene (for low-power fallback). */
  quality?: 'high' | 'low';
}

export interface StadiumBuild {
  group: THREE.Group;
  keyLight: THREE.DirectionalLight;
  /** Shadow frustum follows this point (the ball) to keep player shadows crisp. */
  updateShadowFocus(x: number, z: number): void;
  update(time: number, dt: number): void;
  dispose(): void;
}

interface Edge {
  a: [number, number];
  b: [number, number];
  a2: [number, number];
  b2: [number, number];
}

// The near side (z = +47..63) is set further back than the far side so the
// broadcast camera (z ≈ 45.6, y ≈ 17) sits in front of the stand / roof with a
// clear sight-line across the pitch — like a TV gantry on the near touchline.
const INNER: [number, number][] = [
  [-60, -41],
  [60, -41],
  [61.5, -37],
  [61.5, 37],
  [60, 47],
  [-60, 47],
  [-61.5, 37],
  [-61.5, -37],
];
const OUTER: [number, number][] = [
  [-74, -55],
  [74, -55],
  [78, -46],
  [78, 46],
  [74, 63],
  [-74, 63],
  [-78, 46],
  [-78, -46],
];

const EDGES: Edge[] = INNER.map((a, i) => ({
  a,
  b: INNER[(i + 1) % 8],
  a2: OUTER[i],
  b2: OUTER[(i + 1) % 8],
}));

// Stand profile tuned for the low broadcast camera: a 9.6 m crowd rake,
// a 12.2–13.6 m LED fascia and a roof with floodlight banks just above it.
const FASCIA_Y0 = 12.2;
const FASCIA_Y1 = 13.6;
const CROWD_Y0 = 2.0;
const CROWD_Y1 = 11.6;
const ROOF_Y0 = 13.6;
const ROOF_Y1 = 16.4;

function makeNetTexture(): THREE.CanvasTexture {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.clearRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(246, 248, 242, 0.95)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(1, 0);
  ctx.lineTo(1, S);
  ctx.moveTo(0, 1);
  ctx.lineTo(S, 1);
  ctx.stroke();
  // tiny diagonal knot highlight
  ctx.fillStyle = 'rgba(246, 248, 242, 0.9)';
  ctx.fillRect(0, 0, 3, 3);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeSkyTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  const rng = makeRng(4411);
  // vertical gradient: deep night above, dusty teal + faint city glow at horizon
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#02050a');
  g.addColorStop(0.3, '#050c14');
  g.addColorStop(0.52, '#0a1722');
  g.addColorStop(0.66, '#122733');
  g.addColorStop(0.74, '#1b3540');
  g.addColorStop(0.8, '#1d3338');
  g.addColorStop(1, '#060c0c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // warm city haze band near the horizon
  const hz = ctx.createLinearGradient(0, H * 0.58, 0, H * 0.82);
  hz.addColorStop(0, 'rgba(255, 190, 120, 0)');
  hz.addColorStop(0.55, 'rgba(255, 186, 112, 0.11)');
  hz.addColorStop(1, 'rgba(255, 170, 100, 0)');
  ctx.fillStyle = hz;
  ctx.fillRect(0, H * 0.55, W, H * 0.32);

  // subtle high cloud streaks
  for (let i = 0; i < 16; i++) {
    const y = H * (0.18 + rng() * 0.36);
    const w = 160 + rng() * 420;
    const x = rng() * W;
    const cg = ctx.createLinearGradient(x, y, x + w, y);
    cg.addColorStop(0, 'rgba(70, 100, 120, 0)');
    cg.addColorStop(0.5, `rgba(80, 110, 128, ${0.04 + rng() * 0.05})`);
    cg.addColorStop(1, 'rgba(70, 100, 120, 0)');
    ctx.fillStyle = cg;
    ctx.fillRect(x, y, w, 6 + rng() * 20);
  }

  // sparse stars
  for (let i = 0; i < 160; i++) {
    const x = rng() * W;
    const y = rng() * H * 0.46;
    const a = 0.15 + rng() * 0.5;
    ctx.fillStyle = `rgba(220, 235, 255, ${a})`;
    ctx.beginPath();
    ctx.arc(x, y, 0.5 + rng() * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // dark band at the very bottom (behind the bowl)
  const bot = ctx.createLinearGradient(0, H * 0.82, 0, H);
  bot.addColorStop(0, 'rgba(3, 7, 7, 0)');
  bot.addColorStop(1, 'rgba(3, 7, 7, 0.9)');
  ctx.fillStyle = bot;
  ctx.fillRect(0, H * 0.8, W, H * 0.2);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Quad grid from inner edge (y0) to outer edge (y1).
 *
 * Important: the surface is subdivided along its length (uSegs) as well as its
 * rake. Very wide single-span triangles (100 m+) produced visibly warped
 * texture coordinates on the far stand in Chrome/ANGLE; subdividing keeps the
 * crowd/banner mapping perfectly straight and only costs a few hundred verts.
 */
function makeSlope(
  edge: Edge,
  y0: number,
  y1: number,
  steps: number,
  curve: number,
  u0: number,
  u1: number,
  v0 = 0,
  v1 = 1,
  uSegs = 24,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const cols = Math.max(1, uSegs);
  // grid: (steps+1) rows × (cols+1) columns
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const tt = Math.pow(t, curve);
    const y = y0 + (y1 - y0) * tt;
    const ax = edge.a[0] + (edge.a2[0] - edge.a[0]) * t;
    const az = edge.a[1] + (edge.a2[1] - edge.a[1]) * t;
    const bx = edge.b[0] + (edge.b2[0] - edge.b[0]) * t;
    const bz = edge.b[1] + (edge.b2[1] - edge.b[1]) * t;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      pos.push(ax + (bx - ax) * u, y, az + (bz - az) * u);
      uv.push(u0 + (u1 - u0) * u, v0 + (v1 - v0) * t);
    }
  }
  for (let i = 0; i < steps; i++) {
    for (let c = 0; c < cols; c++) {
      const a = i * (cols + 1) + c;
      const b = a + 1;
      const d = a + (cols + 1);
      const e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Vertical strip along an edge (a→b) from y0 to y1, subdivided along its length. */
function makeWall(
  a: [number, number],
  b: [number, number],
  y0: number,
  y1: number,
  inset = 0,
  uSegs = 12,
): THREE.BufferGeometry {
  // inset shifts the wall toward the pitch centre
  const mx = (a[0] + b[0]) / 2;
  const mz = (a[1] + b[1]) / 2;
  let nx = -mx;
  let nz = -mz;
  const nl = Math.hypot(nx, nz) || 1;
  nx /= nl;
  nz /= nl;
  const ax = a[0] + nx * inset;
  const az = a[1] + nz * inset;
  const bx = b[0] + nx * inset;
  const bz = b[1] + nz * inset;
  const cols = Math.max(1, uSegs);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let c = 0; c <= cols; c++) {
    const u = c / cols;
    const x = ax + (bx - ax) * u;
    const z = az + (bz - az) * u;
    pos.push(x, y0, z, x, y1, z);
    uv.push(u, 0, u, 1);
    if (c < cols) {
      const k = c * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function netPlane(width: number, height: number, cellsPerMetre = 2.6): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * width * cellsPerMetre, uv.getY(i) * height * cellsPerMetre);
  }
  uv.needsUpdate = true;
  return geo;
}

export function createStadium(opts: StadiumOptions): StadiumBuild {
  const { homeClub, awayClub } = opts;
  const group = new THREE.Group();
  group.name = 'stadium';
  const textures: THREE.Texture[] = [];
  const disposables: { dispose(): void }[] = [];

  const track = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // ── Sky dome ──────────────────────────────────────────────────────────────
  const skyTex = track(makeSkyTexture());
  const sky = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(330, 40, 24)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: skyTex,
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
        toneMapped: false,
      }),
    ),
  );
  sky.name = 'sky';
  sky.renderOrder = -20;
  group.add(sky);

  // ── Ground planes ─────────────────────────────────────────────────────────
  const pitchTex = track(createPitchTexture());
  const pitchMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: pitchTex,
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.3,
    }),
  );
  const pitch = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(118, 80)), pitchMat);
  pitch.rotation.x = -Math.PI / 2;
  pitch.position.y = 0;
  pitch.receiveShadow = true;
  pitch.name = 'pitch';
  group.add(pitch);

  const outerGround = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(380, 320)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x050b09, roughness: 1 })),
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.06;
  group.add(outerGround);

  // ── Crowd bowl ────────────────────────────────────────────────────────────
  const crowd = createCrowdTextures(homeClub, awayClub);
  textures.push(crowd.far, crowd.endHome, crowd.endAway, crowd.generic);
  const crowdMat = (map: THREE.Texture): THREE.MeshStandardMaterial =>
    trackMat(
      new THREE.MeshStandardMaterial({
        map,
        emissiveMap: map,
        emissive: 0xffffff,
        emissiveIntensity: 0.14,
        roughness: 1,
        metalness: 0,
        side: THREE.DoubleSide,
      }),
    );
  const crowdFarMat = crowdMat(crowd.far);
  const crowdEndHomeMat = crowdMat(crowd.endHome);
  const crowdEndAwayMat = crowdMat(crowd.endAway);
  const crowdGenericMat = crowdMat(crowd.generic);

  const concreteMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0d1517, roughness: 0.92, metalness: 0.05, side: THREE.DoubleSide }));
  const roofMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0c1418, roughness: 0.72, metalness: 0.35, side: THREE.DoubleSide }));
  const roofEdgeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1a252b, roughness: 0.6, metalness: 0.5 }));
  const darkMetal = trackMat(new THREE.MeshStandardMaterial({ color: 0x0a1114, roughness: 0.55, metalness: 0.65 }));

  const ribbonTex = track(createRibbonTexture(homeClub, awayClub));
  const ribbonMat = trackMat(
    new THREE.MeshBasicMaterial({ map: ribbonTex, toneMapped: false, side: THREE.DoubleSide, color: 0xffffff }),
  );

  for (let e = 0; e < EDGES.length; e++) {
    const edge = EDGES[e];
    const isFar = e === 0;
    const isEndRight = e === 2;
    const isEndLeft = e === 6;
    const isNear = e === 4;

    // crowd slope
    let mat: THREE.MeshStandardMaterial;
    let u0 = 0;
    let u1 = 1;
    if (isFar) {
      mat = crowdFarMat;
    } else if (isEndRight) {
      mat = crowdEndAwayMat;
    } else if (isEndLeft) {
      mat = crowdEndHomeMat;
    } else {
      mat = crowdGenericMat;
      const len = Math.hypot(edge.b[0] - edge.a[0], edge.b[1] - edge.a[1]);
      u1 = len / 12;
    }
    const slope = new THREE.Mesh(trackGeo(makeSlope(edge, CROWD_Y0, CROWD_Y1, 6, 0.92, u0, u1, 0, 1, 28)), mat);
    slope.name = `crowd-${e}`;
    group.add(slope);

    // front concrete wall under the crowd
    const wall = new THREE.Mesh(trackGeo(makeWall(edge.a, edge.b, 0, CROWD_Y0 + 0.02, 0, 24)), concreteMat);
    group.add(wall);

    // back wall rising to the roof (hides gaps from inside)
    const backWall = new THREE.Mesh(trackGeo(makeWall(edge.a2, edge.b2, 0, ROOF_Y1 + 0.2, 0, 24)), concreteMat);
    group.add(backWall);

    // roof surface
    const roof = new THREE.Mesh(trackGeo(makeSlope(edge, ROOF_Y0, ROOF_Y1, 2, 1, 0, 1, 0, 1, 28)), roofMat);
    group.add(roof);

    // fascia: LED ribbon on the far side + both ends, dark trim elsewhere
    const fasciaMat = isFar || isEndRight || isEndLeft ? ribbonMat : darkMetal;
    const fascia = new THREE.Mesh(trackGeo(makeWall(edge.a, edge.b, FASCIA_Y0, FASCIA_Y1, 0.36, 28)), fasciaMat);
    group.add(fascia);

    // slim roof edge trim along the top of the fascia
    const trimGeo = makeWall(edge.a, edge.b, FASCIA_Y1, FASCIA_Y1 + 0.16, 0.32, 28);
    const trim = new THREE.Mesh(trackGeo(trimGeo), roofEdgeMat);
    group.add(trim);
  }

  // outer silhouette wall + roof back lip (for free orbit / tactical)
  for (const edge of EDGES) {
    const backLip = new THREE.Mesh(trackGeo(makeWall(edge.a2, edge.b2, ROOF_Y1, ROOF_Y1 + 0.5, -0.1, 20)), roofEdgeMat);
    group.add(backLip);
    const outerWall = new THREE.Mesh(trackGeo(makeWall(edge.a2, edge.b2, 0, ROOF_Y1, -0.25, 20)), concreteMat);
    group.add(outerWall);
  }

  // glow textures (shared by boards + floodlights)
  const glowTexRef = track(createGlowTexture(0.5));
  const glowWideTex = track(createGlowTexture(0.8));

  // ── LED perimeter boards ──────────────────────────────────────────────────
  const adBrands = buildAdBrands(homeClub, awayClub);
  const adFarTex = track(createAdTexture(adBrands, 4096, 72, 11));
  const adEndTex = track(createAdTexture(adBrands, 2048, 72, 13));
  const adFarMat = trackMat(new THREE.MeshBasicMaterial({ map: adFarTex, toneMapped: false, color: 0xffffff }));
  const adEndMat = trackMat(new THREE.MeshBasicMaterial({ map: adEndTex, toneMapped: false, color: 0xffffff }));
  const adFrameMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x080d0e, roughness: 0.6, metalness: 0.4 }));

  const addBoard = (width: number, x: number, z: number, rotY: number, mat: THREE.Material, withGlow: boolean) => {
    const h = 1.5;
    const frame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width + 0.9, h + 0.26, 0.22)), adFrameMat);
    frame.position.set(x, 0.83, z);
    frame.rotation.y = rotY;
    group.add(frame);
    const face = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(width, h, 24, 1)), mat);
    // push the face 0.13m out of the frame along its normal
    const nx = Math.sin(rotY);
    const nz = Math.cos(rotY);
    face.position.set(x + nx * 0.125, 0.83, z + nz * 0.125);
    face.rotation.y = rotY;
    group.add(face);
    if (withGlow) {
      const glow = new THREE.Sprite(
        trackMat(
          new THREE.SpriteMaterial({
            map: glowTexRef,
            color: 0xbfe6ff,
            transparent: true,
            opacity: 0.16,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            fog: false,
          }),
        ),
      );
      glow.position.set(x + nx * 0.3, 0.95, z + nz * 0.3);
      glow.scale.set(width * 1.05, 4.2, 1);
      group.add(glow);
    }
  };

  addBoard(112, 0, -38.55, 0, adFarMat, true);
  addBoard(112, 0, 38.55, Math.PI, adFarMat, false);
  addBoard(74, 56.75, 0, -Math.PI / 2, adEndMat, false);
  addBoard(74, -56.75, 0, Math.PI / 2, adEndMat, false);

  // low dark ball-stop kerb behind the boards (hides the join with the stand)
  for (const edge of EDGES) {
    const kerb = new THREE.Mesh(trackGeo(makeWall(edge.a, edge.b, 0, 0.5, -0.6, 16)), darkMetal);
    group.add(kerb);
  }

  // ── Goals + nets ──────────────────────────────────────────────────────────
  const netTex = track(makeNetTexture());
  const netMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: netTex,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
      color: 0xe9f0ea,
      toneMapped: false,
    }),
  );
  const postMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf2f1e8, roughness: 0.34, metalness: 0.15, emissive: 0x2c2c26, emissiveIntensity: 0.5 }));
  const postGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 2.44, 12));
  const netFrameMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xcfd6d2, roughness: 0.5, metalness: 0.3, emissive: 0x141414, emissiveIntensity: 0.3 }));

  const buildGoal = (side: 1 | -1) => {
    const gx = 52.5 * side;
    const goal = new THREE.Group();
    goal.name = `goal-${side > 0 ? 'right' : 'left'}`;
    const halfW = 3.66;
    const h = 2.44;
    const depth = 1.8;
    const backX = gx + side * depth;

    // posts + crossbar
    for (const z of [-halfW, halfW]) {
      const p = new THREE.Mesh(postGeo, postMat);
      p.position.set(gx, h / 2, z);
      p.castShadow = true;
      goal.add(p);
      const cap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.062, 10, 8)), postMat);
      cap.position.set(gx, h, z);
      goal.add(cap);
    }
    const bar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, halfW * 2, 12)), postMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(gx, h, 0);
    bar.castShadow = true;
    goal.add(bar);

    // back frame
    for (const z of [-halfW, halfW]) {
      const bp = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.028, 0.028, h, 8)), netFrameMat);
      bp.position.set(backX, h / 2, z);
      goal.add(bp);
      const bottom = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.026, 0.026, depth, 8)), netFrameMat);
      bottom.rotation.z = Math.PI / 2;
      bottom.position.set(gx + (side * depth) / 2, 0.05, z);
      goal.add(bottom);
    }
    const backBar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.028, 0.028, halfW * 2, 8)), netFrameMat);
    backBar.rotation.x = Math.PI / 2;
    backBar.position.set(backX, h, 0);
    goal.add(backBar);

    // nets: back, top, two sides
    const back = new THREE.Mesh(trackGeo(netPlane(halfW * 2, h, 2.7)), netMat);
    back.position.set(backX, h / 2, 0);
    back.rotation.y = Math.PI / 2;
    goal.add(back);

    const top = new THREE.Mesh(trackGeo(netPlane(depth, halfW * 2, 2.7)), netMat);
    top.rotation.x = -Math.PI / 2;
    top.position.set(gx + (side * depth) / 2, h, 0);
    goal.add(top);

    for (const z of [-halfW, halfW]) {
      const sideNet = new THREE.Mesh(trackGeo(netPlane(depth, h, 2.7)), netMat);
      sideNet.position.set(gx + (side * depth) / 2, h / 2, z);
      goal.add(sideNet);
    }
    // subtle net shadow catcher under the net? skip
    group.add(goal);
  };
  buildGoal(1);
  buildGoal(-1);

  // ── Corner flags ──────────────────────────────────────────────────────────
  const flagMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd2ff5c, roughness: 0.7, emissive: 0x4b5f1c, emissiveIntensity: 0.35, side: THREE.DoubleSide }));
  const flagPoleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd9ded8, roughness: 0.4, metalness: 0.4 }));
  const flags: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.018, 0.024, 1.55, 6)), flagPoleMat);
      pole.position.set(sx * 53.1, 0.775, sz * 34.7);
      group.add(pole);
      const flag = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.46, 0.3)), flagMat);
      flag.position.set(sx * 53.1 + 0.25, 1.38, sz * 34.7);
      flag.rotation.y = sx * 0.5;
      flags.push(flag);
      group.add(flag);
    }
  }

  // ── Floodlight banks + towers ─────────────────────────────────────────────
  const floodTex = track(createFloodlightTexture());
  const floodMat = trackMat(new THREE.MeshBasicMaterial({ map: floodTex, toneMapped: false, color: 0xffffff }));

  const addGlow = (x: number, y: number, z: number, sx: number, sy: number, color: number, opacity: number, wide = false): THREE.Sprite => {
    const mat = trackMat(
      new THREE.SpriteMaterial({
        map: wide ? glowWideTex : glowTexRef,
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: true,
        fog: false,
        toneMapped: false,
      }),
    );
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    sp.scale.set(sx, sy, 1);
    sp.renderOrder = 6;
    group.add(sp);
    return sp;
  };

  // roof-mounted banks on the far side (visible in broadcast)
  const bankGeo = trackGeo(new THREE.BoxGeometry(5.0, 1.45, 0.5));
  for (const x of [-46, -23, 23, 46]) {
    const y = 16.9;
    const z = -44.6;
    const housing = new THREE.Mesh(bankGeo, darkMetal);
    housing.position.set(x, y, z);
    group.add(housing);
    const face = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(4.6, 1.15)), floodMat);
    face.position.set(x, y, z + 0.27);
    group.add(face);
    // short mast down to the roof
    const mast = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 2.5, 0.32)), darkMetal);
    mast.position.set(x, 15.35, z - 0.1);
    group.add(mast);
    addGlow(x, y + 0.1, z + 0.8, 7.0, 4.8, 0xfff3d8, 0.95);
    addGlow(x, y + 0.5, z + 1.2, 24, 15, 0xffd9a6, 0.4, true);
  }

  // end-roof banks (tactical / free orbit)
  for (const side of [-1, 1] as const) {
    for (const z of [-19, 19]) {
      const x = side * 65.0;
      const y = 16.9;
      const housing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.5, 1.7, 5.6)), darkMetal);
      housing.position.set(x, y, z);
      group.add(housing);
      const face = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(5.2, 1.42)), floodMat);
      face.position.set(x - side * 0.27, y, z);
      face.rotation.y = -side * (Math.PI / 2);
      group.add(face);
      const mast = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 2.6, 0.36)), darkMetal);
      mast.position.set(x + side * 0.1, 15.3, z);
      group.add(mast);
      addGlow(x - side * 0.8, y + 0.1, z, 7.0, 4.8, 0xfff3d8, 0.95);
      addGlow(x - side * 1.2, y + 0.5, z, 22, 14, 0xffd9a6, 0.36, true);
    }
  }

  // corner masts outside the bowl (silhouette + beacon)
  const beaconMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff5b4a, toneMapped: false }));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const tx = sx * 82;
      const tz = sz * 54;
      const tower = new THREE.Group();
      tower.position.set(tx, 0, tz);
      tower.lookAt(0, 18, 0);
      // truss column
      const col = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 32, 0.95)), darkMetal);
      col.position.y = 16;
      tower.add(col);
      // cross braces
      for (let i = 0; i < 4; i++) {
        const brace = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.5, 0.16, 0.16)), darkMetal);
        brace.position.set(0, 7 + i * 7, 0);
        tower.add(brace);
      }
      // head frame + light bank
      const head = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.4, 3.6, 0.55)), darkMetal);
      head.position.set(0, 32.2, 0.15);
      tower.add(head);
      const face = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(6.9, 3.1)), floodMat);
      face.position.set(0, 32.2, 0.45);
      tower.add(face);
      // beacon
      const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.16, 8, 6)), beaconMat);
      beacon.position.set(0, 34.4, 0);
      tower.add(beacon);
      group.add(tower);
      addGlow(tx, 32.2, tz, 8, 5.2, 0xfff3d6, 0.9);
      addGlow(tx, 32.4, tz, 22, 15, 0xffe9c4, 0.3, true);
      addGlow(tx, 34.4, tz, 2.2, 2.2, 0xff5b4a, 0.8);
    }
  }

  // atmospheric haze above the far roof (fake bloom, no post-processing)
  addGlow(-23, 18.2, -48, 62, 24, 0xffe6bf, 0.17, true);
  addGlow(23, 18.2, -48, 62, 24, 0xffe6bf, 0.17, true);
  addGlow(0, 19.6, -50, 76, 28, 0xd8e6ff, 0.09, true);

  // ── Lighting ──────────────────────────────────────────────────────────────
  const hemi = new THREE.HemisphereLight(0x9fbbe8, 0x16261c, 0.62);
  group.add(hemi);
  const ambient = new THREE.AmbientLight(0x2a3a48, 0.42);
  group.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xfff2dd, 2.5);
  keyLight.position.set(26, 62, 36);
  keyLight.castShadow = true;
  const shadowSize = opts.quality === 'low' ? 1024 : 2048;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  keyLight.shadow.camera.left = -38;
  keyLight.shadow.camera.right = 38;
  keyLight.shadow.camera.top = 32;
  keyLight.shadow.camera.bottom = -32;
  keyLight.shadow.camera.near = 12;
  keyLight.shadow.camera.far = 170;
  keyLight.shadow.bias = -0.0006;
  keyLight.shadow.normalBias = 0.035;
  keyLight.shadow.radius = 2.2;
  keyLight.target.position.set(0, 0, 0);
  group.add(keyLight);
  group.add(keyLight.target);

  // cool rim from the opposite corner + warm fill from the near side
  const fillA = new THREE.DirectionalLight(0xbdd6ff, 0.95);
  fillA.position.set(-40, 38, -26);
  fillA.target.position.set(0, 0, 0);
  group.add(fillA);
  group.add(fillA.target);

  const fillB = new THREE.DirectionalLight(0xffe6c4, 0.55);
  fillB.position.set(-18, 28, 48);
  fillB.target.position.set(0, 0, 0);
  group.add(fillB);
  group.add(fillB.target);

  // ── Shadow focus + subtle LED shimmer ────────────────────────────────────
  const lightOffset = new THREE.Vector3(26, 62, 36);
  let focusX = 0;
  let focusZ = 0;
  const updateShadowFocus = (x: number, z: number) => {
    // keep the shadow frustum near the action; clamp to the pitch
    focusX = THREE.MathUtils.clamp(x, -44, 44);
    focusZ = THREE.MathUtils.clamp(z * 0.55, -20, 20);
    keyLight.target.position.set(focusX, 0, focusZ);
    keyLight.position.set(focusX + lightOffset.x, lightOffset.y, focusZ + lightOffset.z);
    keyLight.target.updateMatrixWorld();
  };
  updateShadowFocus(0, 0);

  let elapsed = 0;
  const update = (time: number, dt: number) => {
    elapsed = time;
    // gentle LED shimmer so boards feel alive
    const k = 0.93 + 0.07 * Math.sin(elapsed * 2.1);
    adFarMat.color.setScalar(k);
    adEndMat.color.setScalar(k * 0.98);
    ribbonMat.color.setScalar(0.9 + 0.1 * Math.sin(elapsed * 1.4 + 0.7));
    // corner flags flutter
    for (let i = 0; i < flags.length; i++) {
      flags[i].rotation.z = Math.sin(elapsed * 3.2 + i * 1.7) * 0.16;
      flags[i].rotation.y = (i < 2 ? -1 : 1) * 0.5 + Math.sin(elapsed * 2.4 + i) * 0.22;
    }
    void dt;
  };

  return {
    group,
    keyLight,
    updateShadowFocus,
    update,
    dispose: () => {
      for (const d of disposables) d.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
