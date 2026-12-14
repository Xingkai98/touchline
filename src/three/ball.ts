/**
 * Match ball: physically sized (0.22 m), procedural pattern, rolling/flight
 * rotation, soft contact shadow, faint halo and an optional additive shot trail.
 */
import * as THREE from 'three';
import type { BallSnapshot } from '../game/types';
import { clamp } from './util';

export interface BallSystemOptions {
  texture: THREE.Texture;
  glowTex: THREE.Texture;
  blobTex: THREE.Texture;
  trail?: boolean;
}

export const BALL_RADIUS = 0.11;

export class BallSystem {
  readonly group: THREE.Group;
  private readonly mesh: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly halo: THREE.Sprite;
  private readonly trailSprites: THREE.Sprite[] = [];
  private readonly trail: { x: number; y: number; z: number }[] = [];
  private readonly trailEnabled: boolean;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly omega = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly disposables: { dispose(): void }[] = [];
  private readonly materials: THREE.Material[] = [];
  private spinBoost = 0;
  private lastX = 0;
  private lastZ = 0;
  private lastY = 0;

  constructor(opts: BallSystemOptions) {
    this.group = new THREE.Group();
    this.group.name = 'ball';
    this.trailEnabled = opts.trail !== false;

    const geo = new THREE.SphereGeometry(BALL_RADIUS, 28, 20);
    this.disposables.push(geo);
    const mat = new THREE.MeshStandardMaterial({
      map: opts.texture,
      roughness: 0.34,
      metalness: 0.02,
      emissive: 0x15140f,
      emissiveIntensity: 0.7,
    });
    this.materials.push(mat);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.castShadow = true;
    this.mesh.name = 'ball';
    this.group.add(this.mesh);

    // blob shadow
    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    this.disposables.push(shadowGeo);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: opts.blobTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      color: 0x000000,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    this.materials.push(this.shadowMat);
    this.shadow = new THREE.Mesh(shadowGeo, this.shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.022;
    this.shadow.renderOrder = 2;
    this.group.add(this.shadow);

    // faint halo so the ball stays readable against crowd / net / turf
    const haloMat = new THREE.SpriteMaterial({
      map: opts.glowTex,
      color: 0xfff4d8,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    this.materials.push(haloMat);
    this.halo = new THREE.Sprite(haloMat);
    this.halo.scale.set(0.9, 0.9, 1);
    this.halo.renderOrder = 6;
    this.group.add(this.halo);

    // shot trail (sprites, additive)
    if (this.trailEnabled) {
      for (let i = 0; i < 14; i++) {
        const tm = new THREE.SpriteMaterial({
          map: opts.glowTex,
          color: i < 4 ? 0xfff6dc : 0xd2ff5c,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          depthTest: true,
          toneMapped: false,
          fog: false,
        });
        this.materials.push(tm);
        const sp = new THREE.Sprite(tm);
        sp.visible = false;
        sp.renderOrder = 5;
        sp.scale.setScalar(0.22);
        this.trailSprites.push(sp);
        this.group.add(sp);
      }
    }
  }

  update(ball: BallSnapshot, dt: number, time: number): void {
    const safeDt = clamp(dt, 0.0001, 0.05);
    const h = Math.max(0, ball.z);
    const bx = ball.x;
    const bz = ball.y;
    const by = BALL_RADIUS + h;

    // Direct position with a tiny bit of smoothing on the height only (bounces)
    this.mesh.position.set(bx, by, bz);
    this.mesh.position.y = by;

    // ── rotation ─────────────────────────────────────────────────────────────
    // three coords: x=world.x, y=world.z(up), z=world.y
    const vxT = ball.vx;
    const vzT = ball.vy;
    const r = BALL_RADIUS;
    const grounded = h < 0.26;
    const rollFactor = grounded ? 1 : 0.55;
    this.omega.set(
      -vzT / r * rollFactor + ball.spinX * (grounded ? 0.2 : 0.55),
      ball.spinZ * (grounded ? 0.2 : 0.6),
      vxT / r * rollFactor + ball.spinY * (grounded ? 0.2 : 0.55),
    );
    const mag = this.omega.length();
    if (mag > 0.001) {
      if (mag > 42) this.omega.multiplyScalar(42 / mag);
      this.axis.copy(this.omega).normalize();
      this.mesh.rotateOnWorldAxis(this.axis, this.omega.length() * safeDt * 0.85);
    }
    // keep mesh at the computed position (rotateOnWorldAxis only alters quaternion)
    this.mesh.position.set(bx, by, bz);

    // ── shadow ────────────────────────────────────────────────────────────────
    this.shadow.position.set(bx, 0.022, bz);
    const sc = 0.5 + h * 0.15;
    this.shadow.scale.set(sc, sc, 1);
    this.shadowMat.opacity = clamp(0.56 - h * 0.05, 0.12, 0.56);

    // ── halo ──────────────────────────────────────────────────────────────────
    this.halo.position.set(bx, by, bz);
    const speed = Math.hypot(ball.vx, ball.vy, ball.vz);
    const haloPulse = 0.17 + 0.06 * Math.sin(time * 6.2) + clamp(speed / 40, 0, 0.14);
    (this.halo.material as THREE.SpriteMaterial).opacity = haloPulse;

    // ── trail ─────────────────────────────────────────────────────────────────
    if (this.trailEnabled) {
      const fast = speed > 11;
      if (fast && safeDt < 0.045) {
        const moved = Math.hypot(bx - this.lastX, bz - this.lastZ, by - this.lastY);
        if (moved > 0.02) {
          this.trail.unshift({ x: bx, y: by, z: bz });
          if (this.trail.length > this.trailSprites.length) this.trail.pop();
        }
      } else {
        // decay
        if (this.trail.length) {
          this.trail.pop();
          if (this.trail.length) this.trail.pop();
        }
      }
      this.lastX = bx;
      this.lastZ = bz;
      this.lastY = by;
      const strength = fast ? clamp((speed - 10) / 14, 0, 1) : 0;
      for (let i = 0; i < this.trailSprites.length; i++) {
        const sp = this.trailSprites[i];
        const pt = this.trail[i];
        if (!pt || strength <= 0.01 || i >= this.trail.length) {
          sp.visible = false;
          continue;
        }
        sp.visible = true;
        sp.position.set(pt.x, pt.y, pt.z);
        const u = i / this.trailSprites.length;
        const mat = sp.material as THREE.SpriteMaterial;
        mat.opacity = strength * (1 - u) * 0.42;
        const s = 0.34 * (1 - u * 0.72) + 0.04;
        sp.scale.set(s, s, 1);
      }
      // subtle spin momentum visual: nothing else
      this.spinBoost *= Math.exp(-safeDt * 2);
    } else {
      this.lastX = bx;
      this.lastZ = bz;
      this.lastY = by;
    }
    void this.spinBoost;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    for (const m of this.materials) m.dispose();
  }
}
