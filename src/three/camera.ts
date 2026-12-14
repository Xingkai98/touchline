/**
 * Camera rig for the 3D match.
 *
 *  · broadcast — elevated side-on TV camera (z ≈ 45.6, y ≈ 17) that follows
 *                the ball with smoothing + velocity look-ahead, keeping the
 *                action slightly right of centre & below the HUD scoreboard
 *  · tactical  — high, wide tactical view showing the whole pitch + stands
 *  · free      — orbit (drag) + zoom (wheel) inside the bowl; dbl-click resets
 *
 * Mode changes are damped; `goalPulse` changes fire a short handheld shake +
 * FOV kick.
 */
import * as THREE from 'three';
import type { MatchSnapshot } from '../game/types';
import { clamp, damp, dampAngle } from './util';

export type CameraMode = 'broadcast' | 'tactical' | 'free';

export interface CameraRigOptions {
  camera: THREE.PerspectiveCamera;
  domElement: HTMLElement;
  reducedMotion?: boolean;
  initialMode?: CameraMode;
}

// Low, tight TV-style broadcast camera. Positioned just in front of the
// near-side LED boards; camera x and target x are kept equal so the touchline
// and halfway line stay vertical on screen (no diagonal drift), while the
// focus slides ahead of the ball along x. The tilt follows ball z strongly so
// near-touchline play stays in frame.
const BROADCAST = {
  y: 14.8,
  z: 36.8,
  fov: 41,
  targetY: 1.05,
  focusLeadX: -1.8, // ball sits slightly right of centre (HUD lives on the left)
  leadMax: 5.5,
  followZ: 1.22,
  targetZBase: -7.4,
  targetZMin: -33,
  targetZMax: 32.5,
};
const TACTICAL = {
  x: 0,
  y: 82,
  z: 62,
  fov: 44,
  targetY: 0,
  targetZ: -2,
};
/** Default free-orbit pose: a high three-quarter hero view from the near-left. */
const FREE_DEFAULT = {
  azimuth: -0.62,
  elevation: 0.55,
  distance: 84,
  fov: 46,
};

export class CameraRig {
  mode: CameraMode = 'broadcast';
  private readonly camera: THREE.PerspectiveCamera;
  private readonly dom: HTMLElement;
  private readonly reduced: boolean;

  private lastBallX = 0;
  private lastBallY = 0;
  private hasBallPos = false;
  private curPos = new THREE.Vector3(0, BROADCAST.y, BROADCAST.z);
  private curTarget = new THREE.Vector3(0, BROADCAST.targetY, BROADCAST.targetZBase);
  private curFov = BROADCAST.fov;
  private desiredPos = new THREE.Vector3(0, BROADCAST.y, BROADCAST.z);
  private desiredTarget = new THREE.Vector3(0, BROADCAST.targetY, BROADCAST.targetZBase);
  private desiredFov = BROADCAST.fov;
  private initialized = false;

  // broadcast follow state
  private followX = 0;
  private followZ = 0;
  private followLead = 0;
  private ballX = 0;
  private ballZ = 0;

  // free orbit state
  private azimuth = FREE_DEFAULT.azimuth;
  private elevation = FREE_DEFAULT.elevation;
  private distance = FREE_DEFAULT.distance;
  private orbitTarget = new THREE.Vector3(0, 1.1, 0);
  private dragging = false;
  private dragPointer: number | null = null;
  private lastPX = 0;
  private lastPY = 0;
  private orbitInit = false;

  // goal shake
  private elapsed = 0;
  private shakeStart = -10;
  private prevPulse: number | null = null;
  private pulseSeen = false;

  // reusable temp vectors
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();
  private readonly tmpOffset = new THREE.Vector3();
  private cameraDistance = 46;

  constructor(opts: CameraRigOptions) {
    this.camera = opts.camera;
    this.dom = opts.domElement;
    this.reduced = !!opts.reducedMotion;
    if (opts.initialMode) {
      this.mode = opts.initialMode;
      if (this.mode === 'free') {
        this.orbitInit = true;
        this.orbitTarget.set(0, 1.1, 0);
      }
    }
    this.dom.style.touchAction = 'none';
    this.dom.addEventListener('pointerdown', this.onPointerDown);
    this.dom.addEventListener('pointermove', this.onPointerMove);
    this.dom.addEventListener('pointerup', this.onPointerUp);
    this.dom.addEventListener('pointercancel', this.onPointerUp);
    this.dom.addEventListener('wheel', this.onWheel, { passive: false });
    this.dom.addEventListener('dblclick', this.onDoubleClick);
    this.updateCursor();
  }

  dispose(): void {
    this.dom.removeEventListener('pointerdown', this.onPointerDown);
    this.dom.removeEventListener('pointermove', this.onPointerMove);
    this.dom.removeEventListener('pointerup', this.onPointerUp);
    this.dom.removeEventListener('pointercancel', this.onPointerUp);
    this.dom.removeEventListener('wheel', this.onWheel);
    this.dom.removeEventListener('dblclick', this.onDoubleClick);
    this.dom.style.cursor = '';
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    if (mode === 'free' && !this.orbitInit) {
      // Open free-orbit on a wide three-quarter stadium view (the same preset
      // used for the hero still) instead of inheriting a steep broadcast pose;
      // the camera damps there in ~0.5s so the switch reads as a pull-back.
      this.azimuth = FREE_DEFAULT.azimuth;
      this.elevation = FREE_DEFAULT.elevation;
      this.distance = FREE_DEFAULT.distance;
      this.orbitTarget.set(clamp(this.ballX * 0.38, -20, 20), 1.1, clamp(this.ballZ * 0.38, -14, 14));
      this.orbitInit = true;
    }
    this.updateCursor();
  }

  setGoalPulse(pulse: number): void {
    if (!Number.isFinite(pulse)) return;
    if (!this.pulseSeen) {
      this.pulseSeen = true;
      this.prevPulse = pulse;
      return;
    }
    if (pulse !== this.prevPulse) {
      this.prevPulse = pulse;
      this.shakeStart = this.elapsed;
      if (this.mode === 'free') {
        // small orbit push for a dramatic beat
        this.elevation = clamp(this.elevation - 0.02, 0.14, 1.1);
      }
    }
  }

  resetOrbit(): void {
    this.azimuth = FREE_DEFAULT.azimuth;
    this.elevation = FREE_DEFAULT.elevation;
    this.distance = FREE_DEFAULT.distance;
  }

  update(snapshot: MatchSnapshot, dt: number, time: number): void {
    const safeDt = clamp(dt, 0.0001, 0.05);
    this.elapsed += safeDt;
    const ball = snapshot.ball;
    this.ballX = ball.x;
    this.ballZ = ball.y;

    // Dead-ball resets / kickoffs / set pieces can relocate the ball tens of
    // metres in one frame (engine teleports it to the restart spot). Panning
    // across an empty pitch looks broken, so treat a large jump as a broadcast
    // cut and snap the framing to the new play position.
    const jumped = this.hasBallPos && Math.hypot(ball.x - this.lastBallX, ball.y - this.lastBallY) > 9;
    this.lastBallX = ball.x;
    this.lastBallY = ball.y;
    this.hasBallPos = true;

    // ── broadcast smoothing state (always warm) ──────────────────────────────
    this.followX = jumped ? ball.x : damp(this.followX, ball.x, 6.0, safeDt);
    this.followZ = jumped ? ball.y : damp(this.followZ, ball.y, 6.0, safeDt);
    const leadTarget = jumped ? 0 : clamp(ball.vx * 0.6, -BROADCAST.leadMax, BROADCAST.leadMax);
    this.followLead = jumped ? 0 : damp(this.followLead, leadTarget, 4.6, safeDt);

    const speed = Math.hypot(ball.vx, ball.vy, ball.vz);

    // ── desired pose per mode ─────────────────────────────────────────────────
    let lambda = 3.2;
    if (this.mode === 'broadcast') {
      // Aim ahead of the ball along x; camera + target share the same x so the
      // halfway line / touchlines stay vertical on screen.
      let focusX = clamp(this.followX + this.followLead + BROADCAST.focusLeadX, -44, 44);

      // Tilt is derived from the ball's actual position so the ball always sits
      // slightly below centre (≈58–61% down the frame), even when the engine
      // moves play 30m in a second (long balls, clearances, kickoff resets).
      const dy = ball.z - BROADCAST.y; // ball height vs camera height (negative)
      const dz = BROADCAST.z - ball.y; // horizontal distance to ball
      const eBall = Math.atan2(dy, Math.max(1, dz)); // ball elevation vs horizon
      const pitchDown = Math.max(0.1, -eBall - 0.078); // keep ball ~4.5° below centre
      let targetZ = BROADCAST.z - (BROADCAST.y - BROADCAST.targetY) / Math.tan(pitchDown);
      targetZ = clamp(targetZ, BROADCAST.targetZMin, BROADCAST.targetZMax);

      // X guard: never let the ball leave the composed area during fast switches.
      // Allowed offset scales with the view's half-width at the ball's depth.
      const depth = Math.hypot(dz, BROADCAST.y - ball.z);
      const tanHalfH = Math.tan((BROADCAST.fov * Math.PI) / 360) * this.camera.aspect;
      const maxOff = Math.max(3.6, depth * tanHalfH * 0.7);
      focusX = clamp(focusX, ball.x - maxOff, ball.x + maxOff);
      focusX = clamp(focusX, -44, 44);

      this.desiredPos.set(focusX, BROADCAST.y, BROADCAST.z);
      this.desiredTarget.set(focusX, BROADCAST.targetY, targetZ);
      this.desiredFov = BROADCAST.fov + clamp(speed * 0.09, 0, 1.0);
      lambda = 7.2;
    } else if (this.mode === 'tactical') {
      const tx = clamp(ball.x * 0.16, -8, 8);
      const tz = clamp(ball.y * 0.14, -5, 5);
      this.desiredPos.set(TACTICAL.x + tx, TACTICAL.y, TACTICAL.z + tz);
      this.desiredTarget.set(TACTICAL.x + tx * 0.6, TACTICAL.targetY, TACTICAL.targetZ + tz);
      this.desiredFov = TACTICAL.fov;
      lambda = 2.6;
    } else {
      // free orbit: softly track the ball
      const follow = this.tmpTarget.set(clamp(ball.x * 0.38, -20, 20), 1.1, clamp(ball.y * 0.38, -14, 14));
      this.orbitTarget.x = damp(this.orbitTarget.x, follow.x, 1.6, safeDt);
      this.orbitTarget.y = damp(this.orbitTarget.y, follow.y, 1.6, safeDt);
      this.orbitTarget.z = damp(this.orbitTarget.z, follow.z, 1.6, safeDt);
      const ce = Math.cos(this.elevation);
      const px = this.orbitTarget.x + Math.sin(this.azimuth) * ce * this.distance;
      const py = this.orbitTarget.y + Math.sin(this.elevation) * this.distance;
      const pz = this.orbitTarget.z + Math.cos(this.azimuth) * ce * this.distance;
      // stay inside the bowl, in front of the near LED board / far stand, so the
      // camera never clips into stands or sits behind the boards
      this.desiredPos.set(clamp(px, -54, 54), clamp(py, 4.5, 66), clamp(pz, -36.6, 36.6));
      this.desiredTarget.copy(this.orbitTarget);
      this.desiredFov = FREE_DEFAULT.fov;
      lambda = this.dragging ? 14 : 6;
    }

    // ── transition damping ────────────────────────────────────────────────────
    if (!this.initialized || (jumped && this.mode === 'broadcast')) {
      this.curPos.copy(this.desiredPos);
      this.curTarget.copy(this.desiredTarget);
      this.curFov = this.desiredFov;
      this.initialized = true;
    } else {
      this.curPos.x = damp(this.curPos.x, this.desiredPos.x, lambda, safeDt);
      this.curPos.y = damp(this.curPos.y, this.desiredPos.y, lambda, safeDt);
      this.curPos.z = damp(this.curPos.z, this.desiredPos.z, lambda, safeDt);
      this.curTarget.x = damp(this.curTarget.x, this.desiredTarget.x, lambda * 1.15, safeDt);
      this.curTarget.y = damp(this.curTarget.y, this.desiredTarget.y, lambda * 1.15, safeDt);
      this.curTarget.z = damp(this.curTarget.z, this.desiredTarget.z, lambda * 1.15, safeDt);
      this.curFov = damp(this.curFov, this.desiredFov, 3.4, safeDt);
    }

    // ── broadcast safety reframe ───────────────────────────────────────────────
    // The live engine runs at 12× clock speed, so the ball can cross 20–40 m
    // between frames. Rather than let it leave the frame and pan over empty
    // grass, cut to the (ball-guarded) desired pose the moment it would cross
    // the safe area. Normal play stays a smooth pan; fast switches read as a
    // broadcast cut to the new play.
    if (this.mode === 'broadcast' && !jumped) {
      const camX = this.curPos.x;
      const dz = Math.max(1, this.curPos.z - ball.y);
      const p = Math.atan2(this.curPos.y - this.curTarget.y, Math.max(0.5, this.curPos.z - this.curTarget.z));
      const f = (BROADCAST.fov * Math.PI) / 360;
      const tanH = Math.tan(f) * this.camera.aspect;
      const ndcX = (ball.x - camX) / dz / tanH;
      const eB = Math.atan2(ball.z - this.curPos.y, dz);
      const ndcY = Math.tan(clamp(p + eB, -1.35, 1.35)) / Math.tan(f);
      if (Math.abs(ndcX) > 0.78 || Math.abs(ndcY) > 0.66) {
        this.curPos.copy(this.desiredPos);
        this.curTarget.copy(this.desiredTarget);
        this.curFov = this.desiredFov;
      }
    }

    // ── handheld drift + goal shake ───────────────────────────────────────────
    this.tmpPos.copy(this.curPos);
    this.tmpTarget.copy(this.curTarget);
    let fov = this.curFov;
    let roll = 0;

    const handheld = this.reduced ? 0.25 : 1;
    if (this.mode === 'broadcast') {
      this.tmpPos.x += Math.sin(time * 0.61) * 0.07 * handheld + Math.sin(time * 1.71 + 1.2) * 0.025 * handheld;
      this.tmpPos.y += Math.sin(time * 0.87 + 0.4) * 0.05 * handheld;
      this.tmpTarget.x += Math.sin(time * 0.43 + 2.1) * 0.06 * handheld;
      this.tmpTarget.y += Math.sin(time * 0.72 + 0.8) * 0.035 * handheld;
    } else if (this.mode === 'free') {
      this.tmpPos.y += Math.sin(time * 0.8) * 0.04 * handheld;
    }

    const shakeAge = this.elapsed - this.shakeStart;
    if (shakeAge >= 0 && shakeAge < 1.35) {
      const amp = (this.reduced ? 0.22 : 1) * Math.exp(-shakeAge * 4.2);
      const s1 = Math.sin(shakeAge * 46.0);
      const s2 = Math.cos(shakeAge * 37.0 + 0.7);
      const s3 = Math.sin(shakeAge * 29.0 + 2.1);
      this.tmpPos.x += s1 * 0.34 * amp;
      this.tmpPos.y += s2 * 0.3 * amp;
      this.tmpPos.z += s3 * 0.22 * amp;
      this.tmpTarget.x += s2 * 0.26 * amp;
      this.tmpTarget.y += s1 * 0.22 * amp;
      fov += Math.max(0, 2.2 * Math.exp(-shakeAge * 3.4)) * (this.reduced ? 0.3 : 1);
      roll += s3 * 0.012 * amp;
    }

    // ── apply ─────────────────────────────────────────────────────────────────
    this.camera.position.copy(this.tmpPos);
    this.camera.lookAt(this.tmpTarget);
    if (roll !== 0) this.camera.rotateZ(roll);
    if (Math.abs(this.camera.fov - fov) > 0.005) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.cameraDistance = this.tmpPos.distanceTo(this.tmpTarget);
  }

  getCameraDistance(): number {
    return this.cameraDistance;
  }

  getDebug(): Record<string, number | string | number[]> {
    return {
      mode: this.mode,
      followX: +this.followX.toFixed(2),
      followZ: +this.followZ.toFixed(2),
      followLead: +this.followLead.toFixed(2),
      ballX: +this.ballX.toFixed(2),
      ballZ: +this.ballZ.toFixed(2),
      curPos: this.curPos.toArray().map((v) => +v.toFixed(2)),
      curTarget: this.curTarget.toArray().map((v) => +v.toFixed(2)),
      desiredPos: this.desiredPos.toArray().map((v) => +v.toFixed(2)),
      desiredTarget: this.desiredTarget.toArray().map((v) => +v.toFixed(2)),
      elapsed: +this.elapsed.toFixed(2),
    };
  }

  // ── pointer / wheel handlers ────────────────────────────────────────────────

  private updateCursor(): void {
    if (this.mode === 'free') {
      this.dom.style.cursor = this.dragging ? 'grabbing' : 'grab';
    } else {
      this.dom.style.cursor = 'default';
    }
  }

  private readonly onPointerDown = (ev: PointerEvent): void => {
    if (this.mode !== 'free') return;
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    this.dragging = true;
    this.dragPointer = ev.pointerId;
    this.lastPX = ev.clientX;
    this.lastPY = ev.clientY;
    try {
      this.dom.setPointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
    this.updateCursor();
    ev.preventDefault();
  };

  private readonly onPointerMove = (ev: PointerEvent): void => {
    if (!this.dragging || this.mode !== 'free') return;
    if (this.dragPointer !== null && ev.pointerId !== this.dragPointer) return;
    const dx = ev.clientX - this.lastPX;
    const dy = ev.clientY - this.lastPY;
    this.lastPX = ev.clientX;
    this.lastPY = ev.clientY;
    this.azimuth -= dx * 0.0052;
    this.elevation = clamp(this.elevation + dy * 0.0038, 0.14, 1.12);
    ev.preventDefault();
  };

  private readonly onPointerUp = (ev: PointerEvent): void => {
    if (this.dragPointer !== null && ev.pointerId !== this.dragPointer) return;
    this.dragging = false;
    this.dragPointer = null;
    try {
      this.dom.releasePointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
    this.updateCursor();
  };

  private readonly onWheel = (ev: WheelEvent): void => {
    if (this.mode !== 'free') return;
    ev.preventDefault();
    const delta = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
    this.distance = clamp(this.distance * Math.exp(delta * 0.00105), 20, 82);
  };

  private readonly onDoubleClick = (ev: MouseEvent): void => {
    if (this.mode !== 'free') return;
    ev.preventDefault();
    this.resetOrbit();
  };
}

export { dampAngle };
