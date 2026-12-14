/**
 * Articulated stylised footballers built entirely from primitives.
 *
 * Each rig is a small procedural humanoid (~1.7–1.9 m):
 *   · IK legs driven by foot targets (idle / run / sprint / dribble / kick /
 *     tackle / throw / celebrate) so feet plant on the grass instead of gliding
 *   · direct FK leg poses for slide / GK dive / down (whole-body roll & pitch)
 *   · run cycle with stance/swing phases, arm counter-swing, torso lean, head
 *     tracking the ball
 *   · kit from club colours (patterned shirt texture with back number, shorts,
 *     socks, boots, distinct GK kit), deterministic skin/hair/build variation.
 */
import * as THREE from 'three';
import type { BallSnapshot, Club, MatchPlayerSnapshot, MatchSnapshot, PlayerAnimState, TeamSide } from '../game/types';
import { bootColorFor, type KitStyle } from './kits';
import { createCrestTexture, createShirtTexture } from './textures';
import { clamp, clamp01, damp, dampAngle, hashString, lerp, smoothstep, wrapAngle } from './util';

// ── Skeleton constants (metres, unscaled; base height 1.80 m) ─────────────────
const BASE_HEIGHT = 1.8;
const HIP_Y = 0.94;
const THIGH = 0.44;
const SHIN = 0.42;
const ANKLE_Y = 0.085;
const LEG_X = 0.105;
const SHOULDER_X = 0.205;
const SHOULDER_Y = 0.525;
const TAU = Math.PI * 2;

// ── Appearance palettes ──────────────────────────────────────────────────────
const SKIN_TONES = ['#f0c8a2', '#e4b487', '#d8a172', '#c68a5b', '#b17646', '#96603a', '#7a4c2d', '#5f3b24', '#3f2818'];
const HAIR_COLORS = ['#0b0b0d', '#111012', '#17130f', '#241a12', '#332316', '#0e0d0e', '#1b1613', '#4a3423'];
const RARE_HAIR = ['#c9a66b', '#8a5a34', '#b98b4e'];
const HAIR_STYLES = ['short', 'short', 'short', 'buzz', 'buzz', 'curly', 'curly', 'long', 'bald', 'bun'] as const;
type HairStyle = (typeof HAIR_STYLES)[number];

type PoseKey = keyof Pose;

interface Pose {
  bodyY: number;
  bodyX: number;
  bodyZ: number;
  bodyPitch: number;
  bodyRoll: number;
  torsoLean: number;
  torsoTwist: number;
  torsoRoll: number;
  headPitch: number;
  headYaw: number;
  footLZ: number;
  footLY: number;
  footRZ: number;
  footRY: number;
  legIK: number;
  thighL: number;
  thighR: number;
  kneeL: number;
  kneeR: number;
  ankleL: number;
  ankleR: number;
  hipZL: number;
  hipZR: number;
  armXL: number;
  armXR: number;
  armZL: number;
  armZR: number;
  armYL: number;
  armYR: number;
  elbowL: number;
  elbowR: number;
}

const POSE_KEYS: PoseKey[] = [
  'bodyY',
  'bodyX',
  'bodyZ',
  'bodyPitch',
  'bodyRoll',
  'torsoLean',
  'torsoTwist',
  'torsoRoll',
  'headPitch',
  'headYaw',
  'footLZ',
  'footLY',
  'footRZ',
  'footRY',
  'legIK',
  'thighL',
  'thighR',
  'kneeL',
  'kneeR',
  'ankleL',
  'ankleR',
  'hipZL',
  'hipZR',
  'armXL',
  'armXR',
  'armZL',
  'armZR',
  'armYL',
  'armYR',
  'elbowL',
  'elbowR',
];

function basePose(): Pose {
  return {
    bodyY: 0.935,
    bodyX: 0,
    bodyZ: 0,
    bodyPitch: 0,
    bodyRoll: 0,
    torsoLean: 0.06,
    torsoTwist: 0,
    torsoRoll: 0,
    headPitch: 0.02,
    headYaw: 0,
    footLZ: 0.03,
    footLY: 0,
    footRZ: -0.03,
    footRY: 0,
    legIK: 1,
    thighL: 0,
    thighR: 0,
    kneeL: 0.2,
    kneeR: 0.2,
    ankleL: 0,
    ankleR: 0,
    hipZL: -0.045,
    hipZR: 0.045,
    armXL: -0.06,
    armXR: -0.06,
    armZL: -0.12,
    armZR: 0.12,
    armYL: 0,
    armYR: 0,
    elbowL: -0.26,
    elbowR: -0.26,
  };
}

/** Piecewise smooth keyframe sampler. */
function keys(t: number, k: [number, number][]): number {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (t <= k[i][0]) {
      const u = smoothstep((t - k[i - 1][0]) / Math.max(1e-5, k[i][0] - k[i - 1][0]));
      return lerp(k[i - 1][1], k[i][1], u);
    }
  }
  return k[k.length - 1][1];
}

/** One foot target for the run cycle: stance slides back on the ground, swing arcs forward. */
function runFoot(phase: number, front: number, back: number, lift: number): { z: number; lift: number } {
  const p = ((phase % TAU) + TAU) % TAU;
  const stance = 0.37 * TAU;
  if (p < stance) {
    const u = p / stance;
    return { z: lerp(front, -back, u), lift: 0 };
  }
  const u = (p - stance) / (TAU - stance);
  const e = smoothstep(u);
  const liftY = lift * Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.82);
  // slight heel kick-back early in the swing
  const z = lerp(-back, front, e);
  return { z, lift: liftY };
}

interface LegIK {
  thigh: number;
  knee: number;
  ankle: number;
}

/** Two-bone analytic IK in the sagittal plane (forward = +z, up = +y). */
function solveLeg(hipY: number, targetZ: number, targetLift: number): LegIK {
  const targetY = ANKLE_Y + targetLift;
  let dz = targetZ;
  let dy = hipY - targetY;
  let d = Math.hypot(dz, dy);
  const maxD = THIGH + SHIN - 0.008;
  const minD = Math.abs(THIGH - SHIN) + 0.06;
  if (d > maxD) {
    const k = maxD / Math.max(1e-5, d);
    dz *= k;
    dy *= k;
    d = maxD;
  } else if (d < minD) {
    const k = minD / Math.max(1e-5, d);
    dz *= k;
    dy *= k;
    d = minD;
  }
  const phi = Math.atan2(dz, Math.max(0.02, dy));
  const cosA = clamp((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d), -1, 1);
  const alpha = Math.acos(cosA);
  const cosB = clamp((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN), -1, 1);
  const beta = Math.PI - Math.acos(cosB);
  const thigh = -(phi + alpha);
  const knee = beta;
  const shinAngle = phi + alpha - beta;
  const ankle = shinAngle + 0.02;
  return { thigh, knee, ankle };
}

// ── Shared geometry + materials ──────────────────────────────────────────────

interface SharedGeo {
  torso: THREE.BufferGeometry;
  pelvis: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  hairCap: THREE.BufferGeometry;
  hairCapThin: THREE.BufferGeometry;
  hairBun: THREE.BufferGeometry;
  hairLongBack: THREE.BufferGeometry;
  hairCurl: THREE.BufferGeometry;
  neck: THREE.BufferGeometry;
  shoulder: THREE.BufferGeometry;
  upperArm: THREE.BufferGeometry;
  forearm: THREE.BufferGeometry;
  shortsLeg: THREE.BufferGeometry;
  thigh: THREE.BufferGeometry;
  shin: THREE.BufferGeometry;
  boot: THREE.BufferGeometry;
  badge: THREE.BufferGeometry;
  blob: THREE.BufferGeometry;
  ring: THREE.BufferGeometry;
}

function buildGeometry(): SharedGeo {
  return {
    torso: new THREE.CylinderGeometry(0.178, 0.142, 0.54, 20, 4, true),
    pelvis: new THREE.CylinderGeometry(0.168, 0.19, 0.25, 16, 1, false),
    head: new THREE.SphereGeometry(0.108, 18, 14),
    hairCap: new THREE.SphereGeometry(0.115, 16, 10, 0, TAU, 0, Math.PI * 0.56),
    hairCapThin: new THREE.SphereGeometry(0.111, 16, 10, 0, TAU, 0, Math.PI * 0.5),
    hairBun: new THREE.SphereGeometry(0.048, 10, 8),
    hairLongBack: new THREE.SphereGeometry(0.1, 12, 10),
    hairCurl: new THREE.SphereGeometry(0.05, 9, 7),
    neck: new THREE.CylinderGeometry(0.047, 0.052, 0.11, 10, 1),
    shoulder: new THREE.SphereGeometry(0.078, 12, 9),
    upperArm: new THREE.CapsuleGeometry(0.052, 0.18, 4, 8),
    forearm: new THREE.CapsuleGeometry(0.04, 0.2, 4, 8),
    shortsLeg: new THREE.CylinderGeometry(0.092, 0.084, 0.19, 10, 1),
    thigh: new THREE.CapsuleGeometry(0.066, 0.3, 4, 10),
    shin: new THREE.CapsuleGeometry(0.054, 0.3, 4, 10),
    boot: new THREE.CapsuleGeometry(0.048, 0.13, 4, 8),
    badge: new THREE.PlaneGeometry(0.075, 0.085),
    blob: new THREE.PlaneGeometry(1, 1),
    ring: new THREE.PlaneGeometry(1, 1),
  };
}

export interface PlayerSystemOptions {
  homeClub: Club;
  awayClub: Club;
  homeKit: KitStyle;
  awayKit: KitStyle;
  blobTex: THREE.Texture;
  ringTex: THREE.Texture;
  userSide: TeamSide;
}

interface TeamMats {
  shirt: THREE.MeshStandardMaterial;
  gkShirt: THREE.MeshStandardMaterial;
  shorts: THREE.MeshStandardMaterial;
  socks: THREE.MeshStandardMaterial;
  gkShorts: THREE.MeshStandardMaterial;
  gkSocks: THREE.MeshStandardMaterial;
  crest: THREE.MeshBasicMaterial;
  torso: Map<string, THREE.MeshStandardMaterial>;
}

function stdMat(color: string, roughness = 0.72, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness, metalness: 0.02, ...extra });
}

// ── Rig ──────────────────────────────────────────────────────────────────────

const SPECIAL = new Set<PlayerAnimState>(['kick', 'tackle', 'slide', 'dive', 'celebrate', 'down', 'throw']);

class PlayerRig {
  readonly id: string;
  readonly group: THREE.Group;
  readonly team: TeamSide;
  readonly number: number;
  readonly isGK: boolean;
  readonly isUser: boolean;

  private readonly rigRoot: THREE.Group;
  private readonly bodyRoot: THREE.Group;
  private readonly torsoGroup: THREE.Group;
  private readonly headPivot: THREE.Group;
  private readonly legL: THREE.Group;
  private readonly legR: THREE.Group;
  private readonly kneeL: THREE.Group;
  private readonly kneeR: THREE.Group;
  private readonly ankleL: THREE.Group;
  private readonly ankleR: THREE.Group;
  private readonly armL: THREE.Group;
  private readonly armR: THREE.Group;
  private readonly elbowL: THREE.Group;
  private readonly elbowR: THREE.Group;
  private readonly ring: THREE.Mesh;
  private readonly ringUserMat: THREE.MeshBasicMaterial;
  private readonly ringCarrierMat: THREE.MeshBasicMaterial;
  private readonly ringCarrierUserMat: THREE.MeshBasicMaterial;
  private readonly torsoMat: THREE.MeshStandardMaterial;
  private readonly torsoTexture: THREE.Texture;
  private readonly badges: THREE.Mesh[] = [];

  private readonly seed: number;
  private readonly scale: number;
  private readonly hairStyle: HairStyle;

  // runtime state
  private cur: Pose;
  private target: Pose;
  private state: PlayerAnimState = 'idle';
  private stateT = 0;
  private phase = 0;
  private facing = 0;
  private yawSpeed = 0;
  private px = 0;
  private pz = 0;
  private speed = 0;
  private stamina = 80;
  private initialized = false;
  private diveSide = 1;
  private diveDist = 1;
  private lastX = 0;
  private lastZ = 0;
  private frameTime = 0;
  private headYaw = 0;
  private jumpSeed = 0;

  constructor(snap: MatchPlayerSnapshot, opts: PlayerSystemOptions, geo: SharedGeo, mats: SystemMats) {
    this.id = snap.id;
    this.team = snap.team;
    this.number = snap.number;
    this.isGK = snap.isGK;
    this.isUser = snap.team === opts.userSide;

    const h1 = hashString(snap.id, 3);
    const h2 = hashString(snap.id, 17);
    const h3 = hashString(snap.id, 29);
    const h4 = hashString(snap.id, 41);
    const h5 = hashString(snap.id, 53);
    const h6 = hashString(snap.id, 67);
    this.seed = h1 * 10;
    this.jumpSeed = h2 * TAU;

    const kit = snap.team === 'home' ? opts.homeKit : opts.awayKit;
    const tm = snap.team === 'home' ? mats.home : mats.away;
    const bootColor = bootColorFor(kit, h5);

    // proportions
    // GK a touch taller; outfield 1.72–1.88 m
    const baseH = this.isGK ? 1.84 + h2 * 0.07 : 1.72 + h2 * 0.16;
    this.scale = baseH / BASE_HEIGHT;
    const build = 0.92 + h3 * 0.16;

    const skinColor = SKIN_TONES[Math.floor(Math.pow(h4, 0.9) * SKIN_TONES.length)];
    const hairStyle = this.isGK && h6 < 0.35 ? 'buzz' : HAIR_STYLES[Math.floor(h5 * HAIR_STYLES.length)];
    this.hairStyle = hairStyle;
    const hairColor = h6 < 0.055 ? RARE_HAIR[Math.floor(h4 * RARE_HAIR.length)] : HAIR_COLORS[Math.floor(h3 * HAIR_COLORS.length)];

    // shared materials
    const skinMat = mats.skin(skinColor);
    const hairMat = mats.hair(hairColor);
    const bootMat = mats.boot(bootColor);
    const shirtSolid = this.isGK ? tm.gkShirt : tm.shirt;
    const shortsMat = this.isGK ? tm.gkShorts : tm.shorts;
    const socksMat = this.isGK ? tm.gkSocks : tm.socks;

    // per-player torso (pattern + number)
    const key = this.isGK ? 'gk' : 'out';
    let torsoMat = tm.torso.get(key);
    // torso materials cannot be shared because the number differs → create per rig
    this.torsoTexture = createShirtTexture({ style: kit, number: snap.number, isGK: this.isGK });
    torsoMat = new THREE.MeshStandardMaterial({ map: this.torsoTexture, roughness: 0.76, metalness: 0.02 });
    this.torsoMat = torsoMat;

    // ── graph ────────────────────────────────────────────────────────────────
    this.group = new THREE.Group();
    this.group.name = `player-${snap.id}`;
    this.rigRoot = new THREE.Group();
    this.rigRoot.scale.setScalar(this.scale);
    this.group.add(this.rigRoot);

    // blob contact shadow
    const blob = new THREE.Mesh(geo.blob, mats.blobMat);
    blob.rotation.x = -Math.PI / 2;
    blob.position.set(-0.09, 0.014, -0.09);
    blob.scale.set(1.5, 1.08, 1);
    blob.renderOrder = 1;
    this.group.add(blob);

    // highlight ring (user accent / ball carrier)
    this.ringUserMat = mats.ringUserMat;
    this.ringCarrierMat = mats.ringCarrierMat;
    this.ringCarrierUserMat = mats.ringCarrierUserMat;
    this.ring = new THREE.Mesh(geo.ring, this.ringUserMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.026;
    this.ring.renderOrder = 2;
    this.ring.visible = false;
    this.group.add(this.ring);

    this.bodyRoot = new THREE.Group();
    this.bodyRoot.position.set(0, HIP_Y, 0);
    this.rigRoot.add(this.bodyRoot);

    // torso + accessories
    this.torsoGroup = new THREE.Group();
    this.bodyRoot.add(this.torsoGroup);

    const torso = new THREE.Mesh(geo.torso, torsoMat);
    torso.position.y = 0.32;
    torso.scale.set(build, 1, 0.66 * build);
    torso.castShadow = true;
    this.torsoGroup.add(torso);

    // shoulder caps (shirt)
    for (const s of [-1, 1]) {
      const sh = new THREE.Mesh(geo.shoulder, shirtSolid);
      sh.position.set(s * (SHOULDER_X - 0.018) * build, SHOULDER_Y, 0);
      sh.scale.set(1.02 * build, 0.9, 0.92 * build);
      this.torsoGroup.add(sh);
    }

    // neck
    const neck = new THREE.Mesh(geo.neck, skinMat);
    neck.position.set(0, 0.6, 0.008);
    this.torsoGroup.add(neck);

    // head group
    this.headPivot = new THREE.Group();
    this.headPivot.position.set(0, 0.635, 0.012);
    this.torsoGroup.add(this.headPivot);

    const head = new THREE.Mesh(geo.head, skinMat);
    head.position.set(0, 0.095, 0.008);
    head.scale.set(0.92, 1.06, 0.96);
    head.castShadow = true;
    this.headPivot.add(head);

    // hair
    const hc = new THREE.Vector3(0, 0.095, 0.008);
    if (hairStyle === 'short') {
      const h = new THREE.Mesh(geo.hairCap, hairMat);
      h.position.set(hc.x, hc.y + 0.014, hc.z - 0.012);
      h.scale.set(0.97, 1.03, 1.0);
      h.rotation.x = -0.2;
      h.castShadow = true;
      this.headPivot.add(h);
    } else if (hairStyle === 'buzz') {
      const h = new THREE.Mesh(geo.hairCapThin, hairMat);
      h.position.set(hc.x, hc.y + 0.015, hc.z - 0.008);
      h.scale.set(0.955, 1.0, 0.97);
      h.rotation.x = -0.16;
      h.castShadow = true;
      this.headPivot.add(h);
    } else if (hairStyle === 'curly') {
      const positions: [number, number, number][] = [
        [0, 0.1, -0.015],
        [0.06, 0.075, -0.03],
        [-0.06, 0.075, -0.03],
        [0, 0.065, -0.075],
        [0.055, 0.055, 0.045],
        [-0.055, 0.055, 0.045],
        [0, 0.115, 0.02],
      ];
      for (const [dx, dy, dz] of positions) {
        const c = new THREE.Mesh(geo.hairCurl, hairMat);
        c.position.set(hc.x + dx, hc.y + dy, hc.z + dz);
        c.scale.set(1, 0.9, 1);
        c.castShadow = true;
        this.headPivot.add(c);
      }
    } else if (hairStyle === 'long') {
      const h = new THREE.Mesh(geo.hairCap, hairMat);
      h.position.set(hc.x, hc.y + 0.014, hc.z - 0.012);
      h.scale.set(0.98, 1.03, 1.0);
      h.rotation.x = -0.24;
      h.castShadow = true;
      this.headPivot.add(h);
      const back = new THREE.Mesh(geo.hairLongBack, hairMat);
      back.position.set(hc.x, hc.y - 0.04, hc.z - 0.062);
      back.scale.set(0.94, 1.3, 0.62);
      back.castShadow = true;
      this.headPivot.add(back);
    } else if (hairStyle === 'bun') {
      const h = new THREE.Mesh(geo.hairCap, hairMat);
      h.position.set(hc.x, hc.y + 0.014, hc.z - 0.012);
      h.scale.set(0.97, 1.03, 1.0);
      h.rotation.x = -0.2;
      h.castShadow = true;
      this.headPivot.add(h);
      const bun = new THREE.Mesh(geo.hairBun, hairMat);
      bun.position.set(hc.x, hc.y + 0.085, hc.z - 0.085);
      bun.castShadow = true;
      this.headPivot.add(bun);
    }

    // chest crest
    if (!this.isGK || h4 > 0.35) {
      const badge = new THREE.Mesh(geo.badge, tm.crest);
      badge.position.set(-0.062, 0.435, 0.103 + 0.02 * build);
      badge.scale.setScalar(0.9);
      badge.renderOrder = 1;
      this.torsoGroup.add(badge);
      this.badges.push(badge);
    }

    // arms
    this.armL = new THREE.Group();
    this.armR = new THREE.Group();
    this.armL.position.set(-SHOULDER_X * build, SHOULDER_Y, 0);
    this.armR.position.set(SHOULDER_X * build, SHOULDER_Y, 0);
    this.torsoGroup.add(this.armL, this.armR);
    const buildArm = (arm: THREE.Group) => {
      const upper = new THREE.Mesh(geo.upperArm, shirtSolid);
      upper.position.y = -0.145;
      upper.scale.set(build, 1, build);
      upper.castShadow = true;
      arm.add(upper);
      const elbow = new THREE.Group();
      elbow.position.y = -0.285;
      arm.add(elbow);
      const fore = new THREE.Mesh(geo.forearm, skinMat);
      fore.position.y = -0.135;
      fore.scale.set(build, 1, build);
      elbow.add(fore);
      return elbow;
    };
    this.elbowL = buildArm(this.armL);
    this.elbowR = buildArm(this.armR);

    // pelvis / shorts
    const pelvis = new THREE.Mesh(geo.pelvis, shortsMat);
    pelvis.position.y = -0.018;
    pelvis.scale.set(build, 1, 0.72 * build);
    pelvis.castShadow = true;
    this.bodyRoot.add(pelvis);

    // legs
    const buildLeg = (side: -1 | 1) => {
      const leg = new THREE.Group();
      leg.position.set(side * LEG_X * build, 0, 0);
      this.bodyRoot.add(leg);

      const shortLeg = new THREE.Mesh(geo.shortsLeg, shortsMat);
      shortLeg.position.y = -0.075;
      shortLeg.scale.set(build, 1, 0.88 * build);
      shortLeg.castShadow = true;
      leg.add(shortLeg);

      const thigh = new THREE.Mesh(geo.thigh, skinMat);
      thigh.position.y = -0.225;
      thigh.scale.set(build, 1, build);
      thigh.castShadow = true;
      leg.add(thigh);

      const knee = new THREE.Group();
      knee.position.y = -THIGH;
      leg.add(knee);

      const shin = new THREE.Mesh(geo.shin, socksMat);
      shin.position.y = -0.21;
      shin.scale.set(build, 1, build);
      shin.castShadow = true;
      knee.add(shin);

      const ankle = new THREE.Group();
      ankle.position.y = -SHIN;
      knee.add(ankle);

      const boot = new THREE.Mesh(geo.boot, bootMat);
      boot.rotation.x = Math.PI / 2;
      boot.position.set(0, -0.042, 0.062);
      boot.scale.set(1.06 * build, 1.1, 1.06 * build);
      ankle.add(boot);
      return { leg, knee, ankle };
    };
    const l = buildLeg(-1);
    const r = buildLeg(1);
    this.legL = l.leg;
    this.kneeL = l.knee;
    this.ankleL = l.ankle;
    this.legR = r.leg;
    this.kneeR = r.knee;
    this.ankleR = r.ankle;

    this.cur = basePose();
    this.target = basePose();
    this.facing = snap.facing;
    this.px = snap.x;
    this.pz = snap.y;
    this.lastX = snap.x;
    this.lastZ = snap.y;
    this.stamina = snap.stamina;
    this.speed = snap.speed;
    this.group.position.set(snap.x, 0, snap.y);
    this.group.rotation.y = Math.PI / 2 - this.facing;
    this.applyPose();
  }

  private dispose(): void {
    this.torsoTexture.dispose();
    this.torsoMat.dispose();
    void this.badges;
    void this.hairStyle;
    void this.seed;
  }

  /** Choose the animation state from the engine state + physical motion. */
  private resolveState(snap: MatchPlayerSnapshot, isCarrier: boolean): PlayerAnimState {
    const st = snap.state;
    const sp = snap.speed;
    if (SPECIAL.has(st)) return st;
    if (isCarrier) {
      if (sp > 6.8) return 'sprint';
      if (sp > 0.6) return 'dribble';
      return st === 'idle' ? 'idle' : 'dribble';
    }
    if (sp > 6.7) return 'sprint';
    if (sp > 1.15) return 'run';
    return 'idle';
  }

  update(
    snap: MatchPlayerSnapshot,
    ball: BallSnapshot,
    dt: number,
    time: number,
    isCarrier: boolean,
    cameraDistance: number,
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.0001, dt));
    this.frameTime = time;

    // ── state machine ─────────────────────────────────────────────────────────
    const desired = this.resolveState(snap, isCarrier);
    if (desired !== this.state) {
      const prev = this.state;
      this.state = desired;
      this.stateT = 0;
      if (desired === 'dive') {
        // dive toward the ball's lateral offset
        const dx = ball.x - snap.x;
        const dy = ball.y - snap.y;
        const lateral = dx * Math.sin(this.facing) - dy * Math.cos(this.facing);
        this.diveSide = lateral >= 0 ? 1 : -1;
        this.diveDist = clamp(Math.abs(lateral) / 2.2, 0.45, 1);
      }
      if (desired === 'celebrate' && prev !== 'celebrate') {
        this.jumpSeed = (this.jumpSeed + 1.7) % TAU;
      }
    } else {
      this.stateT += safeDt;
    }
    const T = this.stateT;

    // ── position + speed ──────────────────────────────────────────────────────
    const tx = snap.x;
    const tz = snap.y;
    if (!this.initialized) {
      this.px = tx;
      this.pz = tz;
      this.lastX = tx;
      this.lastZ = tz;
      this.speed = snap.speed;
      this.facing = snap.facing;
      this.initialized = true;
    } else {
      const jump = Math.hypot(tx - this.px, tz - this.pz);
      if (jump > 9) {
        this.px = tx;
        this.pz = tz;
      } else {
        this.px = damp(this.px, tx, 28, safeDt);
        this.pz = damp(this.pz, tz, 28, safeDt);
      }
    }
    const instSpeed = Math.hypot(tx - this.lastX, tz - this.lastZ) / safeDt;
    this.lastX = tx;
    this.lastZ = tz;
    const effSpeed = clamp(Math.max(snap.speed, Math.min(instSpeed * 0.86, 9.6)), 0, 10);
    this.speed = damp(this.speed, effSpeed, 12, safeDt);
    this.stamina = damp(this.stamina, snap.stamina, 2, safeDt);

    // ── facing ────────────────────────────────────────────────────────────────
    let targetFacing = snap.facing;
    const locomoting = this.state === 'run' || this.state === 'sprint' || this.state === 'dribble';
    if (locomoting && snap.speed > 0.9) {
      const vf = Math.atan2(snap.vy, snap.vx);
      // only follow velocity if it agrees roughly with the engine facing (or engine facing is stale)
      targetFacing = Math.abs(wrapAngle(vf - snap.facing)) < 1.9 ? vf : snap.facing;
    }
    this.facing = dampAngle(this.facing, targetFacing, 11, safeDt);
    this.group.position.set(this.px, 0, this.pz);
    const yaw = Math.PI / 2 - this.facing;
    this.group.rotation.y = yaw;
    void this.yawSpeed;

    // ── animation phase ───────────────────────────────────────────────────────
    const sp = this.speed;
    let freq = 0;
    if (locomoting || (this.state === 'celebrate' && sp > 1.4)) {
      const base = 0.92 + 0.132 * sp;
      const mul = this.state === 'dribble' ? 1.09 : this.state === 'sprint' ? 1.04 : 1;
      freq = clamp(base * mul, 0.95, 2.35);
      this.phase = (this.phase + freq * TAU * safeDt) % TAU;
    } else if (this.state === 'idle') {
      // drift phase to zero-ish only for foot placement consistency? keep continuous
    }

    // ── ball tracking for the head ────────────────────────────────────────────
    let headTarget = 0;
    if (this.state === 'idle' || locomoting || this.state === 'tackle' || this.state === 'throw') {
      const toBall = Math.atan2(ball.y - this.pz, ball.x - this.px) - this.facing;
      const rel = wrapAngle(toBall);
      headTarget = clamp(-rel * 0.6, -0.62, 0.62);
      if (locomoting) headTarget *= 0.55;
    } else if (this.state === 'dive') {
      headTarget = 0.22 * this.diveSide;
    } else if (this.state === 'down') {
      headTarget = 0.18;
    }
    this.headYaw = dampAngle(this.headYaw, headTarget, 7, safeDt);

    // ── target pose ───────────────────────────────────────────────────────────
    this.target = this.computePose(T, time, sp, this.stamina, isCarrier);

    if (!this.poseReady) {
      for (const k of POSE_KEYS) this.cur[k] = this.target[k];
      this.poseReady = true;
    } else {
      for (const k of POSE_KEYS) {
        const lambda = k === 'footLZ' || k === 'footLY' || k === 'footRZ' || k === 'footRY' ? 26 : k === 'legIK' ? 20 : 19;
        this.cur[k] = damp(this.cur[k], this.target[k], lambda, safeDt);
      }
    }
    this.cur.headYaw = this.headYaw;
    this.applyPose();

    // ── highlight ring ────────────────────────────────────────────────────────
    const showRing = this.isUser || isCarrier;
    this.ring.visible = showRing;
    if (showRing) {
      this.ring.material = isCarrier
        ? this.isUser
          ? this.ringCarrierUserMat
          : this.ringCarrierMat
        : this.ringUserMat;
      const pulse = isCarrier ? 1.72 + 0.09 * Math.sin(time * 5.5 + this.seed) : 1.38;
      this.ring.scale.setScalar(pulse);
      this.ring.position.y = 0.026;
    }
    void cameraDistance;
  }
  private poseReady = false;

  // ── Pose authoring ──────────────────────────────────────────────────────────
  private computePose(T: number, time: number, speed: number, stamina: number, isCarrier: boolean): Pose {
    const P = basePose();
    const seed = this.seed;
    const st = this.state;
    const sp = clamp(speed, 0, 9.4);
    const tired = clamp01((62 - stamina) / 62);
    const phase = this.phase;

    if (st === 'idle') {
      const sway = Math.sin(time * 1.3 + seed * 1.7);
      const breath = Math.sin(time * 1.75 + seed * 2.3);
      P.bodyY = 0.925 + 0.008 * breath - 0.012 * tired;
      P.torsoLean = 0.055 + 0.02 * breath + 0.05 * tired;
      P.torsoRoll = 0.026 * sway;
      P.torsoTwist = 0.035 * Math.sin(time * 0.55 + seed * 3);
      P.footLZ = 0.05 + 0.01 * sway;
      P.footRZ = -0.045;
      P.hipZL = -0.055;
      P.hipZR = 0.055;
      P.armXL = -0.06 + 0.045 * Math.sin(time * 1.05 + seed * 5);
      P.armXR = -0.06 - 0.045 * Math.sin(time * 1.05 + seed * 5);
      P.armZL = -0.14;
      P.armZR = 0.14;
      P.elbowL = -0.32 - 0.08 * tired;
      P.elbowR = -0.32 - 0.08 * tired;
      P.headPitch = 0.03 + 0.02 * breath;
      return P;
    }

    if (st === 'run' || st === 'sprint' || st === 'dribble') {
      const dribble = st === 'dribble';
      const sprint = st === 'sprint';
      const scale = dribble ? 0.86 : sprint ? 1.06 : 1;
      const front = (0.155 + sp * 0.02) * (dribble ? 0.86 : 1);
      const back = (0.185 + sp * 0.018) * (dribble ? 0.88 : 1);
      const lift = clamp(0.11 + sp * 0.03, 0.1, 0.4) * (1 - 0.16 * tired) * (dribble ? 0.82 : sprint ? 1.08 : 1);
      const fL = runFoot(phase, front, back, lift);
      const fR = runFoot(phase + Math.PI, front, back, lift);
      P.footLZ = fL.z;
      P.footLY = fL.lift;
      P.footRZ = fR.z;
      P.footRY = fR.lift;
      P.hipZL = -0.03;
      P.hipZR = 0.03;
      P.bodyY = 0.876 - 0.014 * (sp / 9) - 0.012 * tired + 0.018 * Math.cos(2 * phase + 0.35);
      P.torsoLean = 0.09 + sp * 0.023 + (dribble ? 0.05 : sprint ? 0.03 : 0) + 0.07 * tired;
      P.torsoTwist = 0.12 * Math.sin(phase) * (0.8 + sp * 0.03) + (dribble ? 0.05 : 0);
      P.torsoRoll = 0.042 * Math.sin(phase + 0.5);
      P.headPitch = -P.torsoLean * 0.52 + (dribble ? 0.12 : 0.03);
      const armAmp = (dribble ? 0.68 : sprint ? 1.12 : 1.0) * (0.3 + 0.058 * sp) * (1 - 0.16 * tired) * scale;
      P.armXL = armAmp * Math.cos(phase) - 0.06;
      P.armXR = -armAmp * Math.cos(phase) - 0.06;
      P.armZL = -(dribble ? 0.27 : 0.16);
      P.armZR = dribble ? 0.27 : 0.16;
      P.elbowL = -1.02 - sp * 0.045 - (dribble ? 0.08 : 0);
      P.elbowR = P.elbowL;
      return P;
    }

    if (st === 'kick') {
      // Right-footed strike: plant left, wind up right, snap through, follow high.
      P.footLZ = keys(T, [
        [0, 0.04],
        [0.17, 0.21],
        [0.32, 0.19],
        [0.55, 0.17],
      ]);
      P.footLY = 0;
      P.footRZ = keys(T, [
        [0, 0.02],
        [0.17, -0.33],
        [0.3, 0.36],
        [0.5, 0.43],
      ]);
      P.footRY = keys(T, [
        [0, 0],
        [0.17, 0.23],
        [0.3, 0.035],
        [0.5, 0.46],
        [0.8, 0.44],
      ]);
      P.bodyY = keys(T, [
        [0, 0.92],
        [0.16, 0.865],
        [0.3, 0.85],
        [0.5, 0.9],
      ]);
      P.torsoLean = keys(T, [
        [0, 0.07],
        [0.17, 0.15],
        [0.3, 0.34],
        [0.5, 0.2],
        [0.8, 0.16],
      ]);
      P.torsoTwist = keys(T, [
        [0, 0.02],
        [0.17, 0.3],
        [0.3, -0.32],
        [0.5, -0.15],
        [0.8, -0.1],
      ]);
      P.torsoRoll = keys(T, [
        [0, 0],
        [0.17, -0.09],
        [0.3, 0.11],
        [0.5, 0.06],
      ]);
      P.headPitch = 0.08;
      P.armXL = keys(T, [
        [0, -0.06],
        [0.17, -0.68],
        [0.3, 0.38],
        [0.5, 0.12],
        [0.8, 0.06],
      ]);
      P.armZL = keys(T, [
        [0, -0.12],
        [0.17, -0.58],
        [0.3, -0.74],
        [0.5, -0.56],
      ]);
      P.armXR = keys(T, [
        [0, -0.06],
        [0.17, 0.52],
        [0.3, -0.62],
        [0.5, -0.68],
      ]);
      P.armZR = keys(T, [
        [0, 0.12],
        [0.17, 0.42],
        [0.3, 0.3],
        [0.5, 0.36],
      ]);
      P.elbowL = -0.82;
      P.elbowR = -0.86;
      P.hipZL = -0.07;
      P.hipZR = 0.02;
      return P;
    }

    if (st === 'tackle') {
      P.bodyY = keys(T, [
        [0, 0.9],
        [0.12, 0.75],
        [0.3, 0.7],
        [0.55, 0.74],
      ]);
      P.torsoLean = keys(T, [
        [0, 0.1],
        [0.12, 0.52],
        [0.3, 0.44],
        [0.55, 0.46],
      ]);
      P.torsoTwist = keys(T, [
        [0, 0],
        [0.12, 0.26],
        [0.3, 0.1],
      ]);
      P.torsoRoll = keys(T, [
        [0, 0],
        [0.12, -0.07],
        [0.3, 0.05],
      ]);
      P.footLZ = keys(T, [
        [0, 0.02],
        [0.12, -0.31],
        [0.3, -0.29],
      ]);
      P.footRZ = keys(T, [
        [0, 0.02],
        [0.12, 0.37],
        [0.3, 0.42],
        [0.55, 0.4],
      ]);
      P.footLY = 0;
      P.footRY = 0;
      P.armXL = keys(T, [
        [0, -0.06],
        [0.12, -0.55],
        [0.3, -0.22],
      ]);
      P.armZL = keys(T, [
        [0, -0.12],
        [0.12, -0.92],
        [0.3, -0.78],
      ]);
      P.armXR = keys(T, [
        [0, -0.06],
        [0.12, 0.46],
        [0.3, 0.16],
      ]);
      P.armZR = keys(T, [
        [0, 0.12],
        [0.12, 0.78],
        [0.3, 0.62],
      ]);
      P.elbowL = -0.62;
      P.elbowR = -0.62;
      P.headPitch = -0.12;
      P.hipZL = -0.06;
      P.hipZR = 0.06;
      return P;
    }

    if (st === 'slide') {
      // Direct FK: body drops and leans back, legs extend along the turf.
      P.legIK = 0;
      P.bodyY = keys(T, [
        [0, 0.8],
        [0.1, 0.54],
        [0.26, 0.34],
        [0.7, 0.32],
      ]);
      P.bodyPitch = keys(T, [
        [0, -0.3],
        [0.1, -0.86],
        [0.26, -1.27],
        [0.7, -1.31],
      ]);
      P.bodyRoll = keys(T, [
        [0, 0],
        [0.16, 0.18],
        [0.5, 0.24],
      ]);
      P.bodyZ = keys(T, [
        [0, 0],
        [0.2, -0.06],
        [0.7, -0.08],
      ]);
      P.torsoLean = 0.16;
      P.torsoTwist = 0.22;
      P.torsoRoll = 0.12;
      P.thighL = keys(T, [
        [0, -0.25],
        [0.2, -0.42],
      ]);
      P.kneeL = keys(T, [
        [0, 0.45],
        [0.2, 0.78],
      ]);
      P.thighR = keys(T, [
        [0, -0.1],
        [0.2, -0.04],
      ]);
      P.kneeR = keys(T, [
        [0, 0.25],
        [0.2, 0.16],
      ]);
      P.ankleL = 1.22;
      P.ankleR = 1.32;
      P.hipZL = -0.16;
      P.hipZR = 0.18;
      P.armXL = keys(T, [
        [0, -0.1],
        [0.2, 0.4],
      ]);
      P.armZL = keys(T, [
        [0, -0.12],
        [0.2, -0.58],
      ]);
      P.armXR = keys(T, [
        [0, -0.1],
        [0.2, -0.42],
      ]);
      P.armZR = keys(T, [
        [0, 0.12],
        [0.2, 0.9],
      ]);
      P.elbowL = -0.5;
      P.elbowR = -0.75;
      P.headPitch = 0.46;
      return P;
    }

    if (st === 'dive') {
      // Goalkeeper full-stretch dive toward the ball's lateral side.
      P.legIK = 0;
      const s = this.diveSide;
      const d = clamp(this.diveDist, 0.5, 1);
      P.bodyY = keys(T, [
        [0, 0.88],
        [0.14, 0.79],
        [0.32, 0.87],
        [0.55, 0.68],
        [0.82, 0.43],
        [1.0, 0.4],
      ]);
      P.bodyRoll = keys(T, [
        [0, 0.05 * s],
        [0.14, 0.28 * s],
        [0.34, 1.0 * s * (0.7 + 0.3 * d)],
        [0.72, 1.44 * s],
        [1.0, 1.47 * s],
      ]);
      P.bodyPitch = keys(T, [
        [0, 0.06],
        [0.3, -0.12],
        [0.7, -0.06],
      ]);
      P.bodyX = keys(T, [
        [0, 0],
        [0.35, 0.12 * s],
        [1.0, 0.26 * s],
      ]);
      P.bodyZ = 0.02;
      P.torsoLean = 0.08;
      P.torsoRoll = 0.16 * s;
      P.torsoTwist = 0.06 * s;
      P.thighL = keys(T, [
        [0, -0.1],
        [0.3, -0.34],
        [0.8, -0.2],
      ]);
      P.kneeL = keys(T, [
        [0, 0.5],
        [0.3, 0.74],
        [0.8, 0.62],
      ]);
      P.thighR = keys(T, [
        [0, -0.1],
        [0.3, 0.12],
        [0.8, 0.2],
      ]);
      P.kneeR = keys(T, [
        [0, 0.5],
        [0.3, 0.36],
        [0.8, 0.42],
      ]);
      P.ankleL = 0.35;
      P.ankleR = 0.35;
      P.hipZL = -0.14;
      P.hipZR = 0.14;
      P.armXL = keys(T, [
        [0, -0.12],
        [0.26, -0.48],
        [0.7, -0.3],
      ]);
      P.armXR = keys(T, [
        [0, -0.12],
        [0.26, -0.42],
        [0.7, -0.26],
      ]);
      P.armZL = keys(T, [
        [0, -0.12],
        [0.26, 1.72 * s],
        [0.7, 1.92 * s],
      ]);
      P.armZR = keys(T, [
        [0, 0.12],
        [0.26, 1.6 * s],
        [0.7, 1.8 * s],
      ]);
      P.armYL = 0;
      P.armYR = 0;
      P.elbowL = keys(T, [
        [0, -0.42],
        [0.3, -0.18],
      ]);
      P.elbowR = keys(T, [
        [0, -0.42],
        [0.3, -0.22],
      ]);
      P.headPitch = -0.18;
      return P;
    }

    if (st === 'celebrate') {
      const move = speed > 1.6;
      if (move) {
        const front = 0.17 + sp * 0.012;
        const back = 0.2 + sp * 0.012;
        const fL = runFoot(phase, front, back, 0.24);
        const fR = runFoot(phase + Math.PI, front, back, 0.24);
        P.footLZ = fL.z;
        P.footLY = fL.lift;
        P.footRZ = fR.z;
        P.footRY = fR.lift;
        P.bodyY = 0.89 + 0.02 * Math.cos(2 * phase);
        P.torsoLean = 0.04;
        P.torsoTwist = 0.08 * Math.sin(phase);
        P.armXL = -2.55 + 0.16 * Math.sin(T * 8 + this.jumpSeed);
        P.armXR = -2.55 - 0.16 * Math.sin(T * 8 + this.jumpSeed);
        P.armZL = -0.42;
        P.armZR = 0.42;
        P.elbowL = -0.36;
        P.elbowR = -0.36;
        P.headPitch = -0.2;
        P.torsoRoll = 0.05 * Math.sin(phase);
      } else {
        const bounce = Math.max(0, Math.sin(T * 5.4 + this.jumpSeed * 0.2));
        P.bodyY = 0.9 + 0.09 * bounce;
        P.torsoLean = -0.05 + 0.06 * bounce;
        P.torsoTwist = 0.14 * Math.sin(T * 4.2 + this.jumpSeed);
        P.torsoRoll = 0.06 * Math.sin(T * 3.1 + this.jumpSeed);
        P.footLZ = 0.07;
        P.footRZ = -0.07;
        P.footLY = 0.03 * bounce;
        P.footRY = 0.03 * bounce;
        P.hipZL = -0.12;
        P.hipZR = 0.12;
        P.armXL = -2.62 + 0.18 * Math.sin(T * 8.5 + this.jumpSeed);
        P.armXR = -2.62 - 0.18 * Math.sin(T * 8.5 + this.jumpSeed);
        P.armZL = -(0.34 + 0.14 * Math.sin(T * 7 + this.jumpSeed));
        P.armZR = 0.34 + 0.14 * Math.sin(T * 7 + this.jumpSeed);
        P.armYL = 0.1 * Math.sin(T * 6);
        P.armYR = -0.1 * Math.sin(T * 6);
        P.elbowL = -0.32;
        P.elbowR = -0.32;
        P.headPitch = -0.24;
      }
      return P;
    }

    if (st === 'down') {
      P.legIK = 0;
      const breathe = Math.sin(time * 1.9 + seed * 2.1);
      P.bodyY = 0.175 + 0.008 * breathe;
      P.bodyPitch = -1.46;
      P.bodyRoll = 0.13 + 0.02 * breathe;
      P.bodyZ = 0;
      P.bodyX = 0.02;
      P.torsoLean = 0.08;
      P.torsoTwist = 0.2;
      P.torsoRoll = 0.1;
      P.thighL = -0.36;
      P.kneeL = 0.56;
      P.thighR = 0.08;
      P.kneeR = 0.3;
      P.ankleL = 1.06;
      P.ankleR = 0.94;
      P.hipZL = -0.26;
      P.hipZR = 0.3;
      P.armXL = -0.12 + 0.04 * breathe;
      P.armZL = -0.98;
      P.armXR = -0.08 - 0.04 * breathe;
      P.armZR = 0.88;
      P.elbowL = -0.34;
      P.elbowR = -0.42;
      P.headPitch = 0.24;
      return P;
    }

    if (st === 'throw') {
      P.footLZ = 0.15;
      P.footRZ = -0.19;
      P.footLY = 0;
      P.footRY = 0;
      P.bodyY = keys(T, [
        [0, 0.93],
        [0.18, 0.9],
        [0.38, 0.88],
        [0.7, 0.91],
      ]);
      P.torsoLean = keys(T, [
        [0, 0.04],
        [0.16, -0.14],
        [0.34, 0.3],
        [0.6, 0.16],
      ]);
      P.torsoTwist = keys(T, [
        [0, 0.02],
        [0.16, 0.12],
        [0.34, -0.18],
        [0.6, -0.06],
      ]);
      P.armXL = keys(T, [
        [0, -0.1],
        [0.16, -2.7],
        [0.32, -1.05],
        [0.58, -0.75],
      ]);
      P.armXR = keys(T, [
        [0, -0.1],
        [0.16, -2.7],
        [0.32, -1.05],
        [0.58, -0.75],
      ]);
      P.armZL = keys(T, [
        [0, -0.12],
        [0.16, -0.28],
        [0.32, -0.16],
      ]);
      P.armZR = keys(T, [
        [0, 0.12],
        [0.16, 0.28],
        [0.32, 0.16],
      ]);
      P.elbowL = keys(T, [
        [0, -0.3],
        [0.16, -1.15],
        [0.32, -0.22],
        [0.6, -0.3],
      ]);
      P.elbowR = P.elbowL;
      P.headPitch = keys(T, [
        [0, 0.02],
        [0.16, -0.2],
        [0.34, 0.08],
      ]);
      P.hipZL = -0.06;
      P.hipZR = 0.06;
      return P;
    }

    // fallback idle
    return P;
  }

  private applyPose(): void {
    const P = this.cur;
    this.bodyRoot.position.set(P.bodyX, P.bodyY, P.bodyZ);
    this.bodyRoot.rotation.set(P.bodyPitch, 0, P.bodyRoll);
    this.torsoGroup.rotation.set(P.torsoLean, P.torsoTwist, P.torsoRoll);
    this.headPivot.rotation.set(P.headPitch, P.headYaw, 0);

    // legs: blend between IK targets and direct FK angles
    const ik = clamp01(P.legIK);
    const ikL = solveLeg(P.bodyY, P.footLZ, P.footLY);
    const ikR = solveLeg(P.bodyY, P.footRZ, P.footRY);
    const thighL = lerp(P.thighL, ikL.thigh, ik);
    const thighR = lerp(P.thighR, ikR.thigh, ik);
    const kneeLA = lerp(P.kneeL, ikL.knee, ik);
    const kneeRA = lerp(P.kneeR, ikR.knee, ik);
    const ankleLA = lerp(P.ankleL, ikL.ankle, ik);
    const ankleRA = lerp(P.ankleR, ikR.ankle, ik);

    this.legL.rotation.set(thighL, 0, P.hipZL);
    this.legR.rotation.set(thighR, 0, P.hipZR);
    this.kneeL.rotation.x = kneeLA;
    this.kneeR.rotation.x = kneeRA;
    this.ankleL.rotation.x = ankleLA;
    this.ankleR.rotation.x = ankleRA;

    this.armL.rotation.set(P.armXL, P.armYL, P.armZL);
    this.armR.rotation.set(P.armXR, P.armYR, P.armZR);
    this.elbowL.rotation.x = P.elbowL;
    this.elbowR.rotation.x = P.elbowR;
  }
}

// ── System-wide shared materials ─────────────────────────────────────────────

interface SystemMats {
  skin(color: string): THREE.MeshStandardMaterial;
  hair(color: string): THREE.MeshStandardMaterial;
  boot(color: string): THREE.MeshStandardMaterial;
  blobMat: THREE.MeshBasicMaterial;
  ringUserMat: THREE.MeshBasicMaterial;
  ringCarrierMat: THREE.MeshBasicMaterial;
  ringCarrierUserMat: THREE.MeshBasicMaterial;
  home: TeamMats;
  away: TeamMats;
  dispose(): void;
}

function buildTeamMats(kit: KitStyle, geo: SharedGeo, crestTex: THREE.Texture): TeamMats {
  const crest = new THREE.MeshBasicMaterial({
    map: crestTex,
    transparent: true,
    alphaTest: 0.25,
    toneMapped: true,
    color: 0xffffff,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  return {
    shirt: stdMat(kit.shirt, 0.76),
    gkShirt: stdMat(kit.gkShirt, 0.74),
    shorts: stdMat(kit.shorts, 0.78),
    socks: stdMat(kit.socks, 0.82),
    gkShorts: stdMat(kit.gkShorts, 0.78),
    gkSocks: stdMat(kit.gkSocks, 0.82),
    crest,
    torso: new Map(),
  };
}

export class PlayerSystem {
  readonly group: THREE.Group;
  private readonly geo: SharedGeo;
  private readonly mats: SystemMats;
  private readonly opts: PlayerSystemOptions;
  private readonly rigs = new Map<string, PlayerRig>();
  private readonly disposed = false;
  /** Current snapshot ids on the pitch, for subtle role bookkeeping if needed. */
  private userSide: TeamSide;

  constructor(opts: PlayerSystemOptions) {
    this.opts = opts;
    this.userSide = opts.userSide;
    this.group = new THREE.Group();
    this.group.name = 'players';
    this.geo = buildGeometry();

    const skinCache = new Map<string, THREE.MeshStandardMaterial>();
    const hairCache = new Map<string, THREE.MeshStandardMaterial>();
    const bootCache = new Map<string, THREE.MeshStandardMaterial>();
    const skin = (c: string) => {
      let m = skinCache.get(c);
      if (!m) {
        m = stdMat(c, 0.62, { metalness: 0.0 });
        skinCache.set(c, m);
      }
      return m;
    };
    const hair = (c: string) => {
      let m = hairCache.get(c);
      if (!m) {
        m = stdMat(c, 0.86, { metalness: 0.0 });
        hairCache.set(c, m);
      }
      return m;
    };
    const boot = (c: string) => {
      let m = bootCache.get(c);
      if (!m) {
        m = stdMat(c, 0.42, { metalness: 0.08 });
        bootCache.set(c, m);
      }
      return m;
    };

    const blobMat = new THREE.MeshBasicMaterial({
      map: opts.blobTex,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      color: 0x000000,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const ringMat = (color: number, opacity: number): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({
        map: opts.ringTex,
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      });

    const homeCrestTex = createCrestTexture(opts.homeClub);
    const awayCrestTex = createCrestTexture(opts.awayClub);
    const homeMats = buildTeamMats(opts.homeKit, this.geo, homeCrestTex);
    const awayMats = buildTeamMats(opts.awayKit, this.geo, awayCrestTex);
    const ringUser = ringMat(0xd2ff5c, 0.6);
    const ringCarrier = ringMat(0xfff6dd, 0.95);
    const ringCarrierUser = ringMat(0xd2ff5c, 1);

    this.mats = {
      skin,
      hair,
      boot,
      blobMat,
      ringUserMat: ringUser,
      ringCarrierMat: ringCarrier,
      ringCarrierUserMat: ringCarrierUser,
      home: homeMats,
      away: awayMats,
      dispose: () => {
        for (const m of skinCache.values()) m.dispose();
        for (const m of hairCache.values()) m.dispose();
        for (const m of bootCache.values()) m.dispose();
        blobMat.dispose();
        ringUser.dispose();
        ringCarrier.dispose();
        ringCarrierUser.dispose();
        for (const tm of [homeMats, awayMats]) {
          tm.shirt.dispose();
          tm.gkShirt.dispose();
          tm.shorts.dispose();
          tm.socks.dispose();
          tm.gkShorts.dispose();
          tm.gkSocks.dispose();
          tm.crest.dispose();
          for (const m of tm.torso.values()) m.dispose();
        }
        homeCrestTex.dispose();
        awayCrestTex.dispose();
      },
    };
  }

  /** Rebuild rigs when the club kits / user side change. */
  setTeams(homeClub: Club, awayClub: Club, homeKit: KitStyle, awayKit: KitStyle, userSide: TeamSide): void {
    // Clubs rarely change mid-match (MatchScreen mounts per match); keep simple:
    // rebuild all rigs if the caller swaps them.
    void homeClub;
    void awayClub;
    void homeKit;
    void awayKit;
    this.userSide = userSide;
  }

  update(snapshot: MatchSnapshot, dt: number, time: number, cameraDistance: number): void {
    if (this.disposed) return;
    const seen = new Set<string>();
    const owner = snapshot.ball.ownerId;
    for (const p of snapshot.players) {
      seen.add(p.id);
      let rig = this.rigs.get(p.id);
      if (!rig) {
        rig = new PlayerRig(p, this.opts, this.geo, this.mats);
        this.rigs.set(p.id, rig);
        this.group.add(rig.group);
      }
      rig.update(p, snapshot.ball, dt, time, owner === p.id, cameraDistance);
    }
    // remove rigs for players no longer on the pitch (subs / red cards)
    if (this.rigs.size !== seen.size) {
      for (const [id, rig] of [...this.rigs]) {
        if (!seen.has(id)) {
          this.group.remove(rig.group);
          (rig as unknown as { dispose(): void }).dispose();
          this.rigs.delete(id);
        }
      }
    }
  }

  dispose(): void {
    for (const rig of this.rigs.values()) {
      this.group.remove(rig.group);
      (rig as unknown as { dispose(): void }).dispose();
    }
    this.rigs.clear();
    for (const g of Object.values(this.geo)) g.dispose();
    this.mats.dispose();
  }
}

// ── Appearance helpers exported for preview / tests ──────────────────────────

export function playerAppearance(id: string): { skin: string; hair: string; hairStyle: HairStyle; height: number; build: number } {
  const h1 = hashString(id, 3);
  const h2 = hashString(id, 17);
  const h3 = hashString(id, 29);
  const h4 = hashString(id, 41);
  const h5 = hashString(id, 53);
  const h6 = hashString(id, 67);
  return {
    skin: SKIN_TONES[Math.floor(Math.pow(h4, 0.9) * SKIN_TONES.length)],
    hair: h6 < 0.055 ? RARE_HAIR[Math.floor(h4 * RARE_HAIR.length)] : HAIR_COLORS[Math.floor(h3 * HAIR_COLORS.length)],
    hairStyle: HAIR_STYLES[Math.floor(h5 * HAIR_STYLES.length)],
    height: 1.72 + h2 * 0.16,
    build: 0.92 + h3 * 0.16,
  };
}
