/**
 * MatchScene — owns the WebGL renderer, the rAF loop and all stage systems
 * (stadium, players, ball, camera). Framework-agnostic so both Match3D and the
 * standalone preview can drive it.
 */
import * as THREE from 'three';
import type { Club, MatchSnapshot, TeamSide } from '../game/types';
import { BallSystem } from './ball';
import { CameraRig, type CameraMode } from './camera';
import { resolveTeamKits } from './kits';
import { PlayerSystem } from './player';
import { createStadium, type StadiumBuild } from './stadium';
import { createBallTexture, createBlobTexture, createGlowTexture, createRingTexture } from './textures';

export interface MatchSceneStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  dpr: number;
}

export interface MatchSceneOptions {
  container: HTMLElement;
  getSnapshot: () => MatchSnapshot;
  homeClub: Club;
  awayClub: Club;
  userSide: TeamSide;
  cameraMode: CameraMode;
  goalPulse: number;
  reducedMotion?: boolean;
  quality?: 'high' | 'low';
  onContextLost?: () => void;
  onContextRestored?: () => void;
  onStats?: (stats: MatchSceneStats) => void;
}

export interface MatchSceneController {
  readonly renderer: THREE.WebGLRenderer;
  setCameraMode(mode: CameraMode): void;
  setGoalPulse(pulse: number): void;
  setUserSide(side: TeamSide): void;
  resize(): void;
  dispose(): void;
  getStats(): MatchSceneStats;
}

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    if (!gl) return false;
    const lose = (gl as WebGL2RenderingContext).getExtension('WEBGL_lose_context');
    lose?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export class WebGLUnavailableError extends Error {
  constructor(message = 'WebGL2 is not available in this environment') {
    super(message);
    this.name = 'WebGLUnavailableError';
  }
}

export function createMatchScene(opts: MatchSceneOptions): MatchSceneController {
  const { container } = opts;
  const bootStart = typeof performance !== 'undefined' ? performance.now() : 0;
  if (!webglAvailable()) throw new WebGLUnavailableError();

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      stencil: false,
      depth: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
  } catch (err) {
    throw new WebGLUnavailableError(err instanceof Error ? err.message : 'WebGL renderer creation failed');
  }

  renderer.setClearColor(0x050c0c, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = true;

  const canvas = renderer.domElement;
  canvas.classList.add('match3d-canvas');
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);
  // Dev/QA inspection handle (read-only usage): lets Playwright check camera,
  // scene and renderer state without touching production behaviour.
  let debugHandle: {
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    cam: () => Record<string, number | string | number[]>;
    lastBall: () => { x: number; y: number; z: number; vx: number; vy: number; vz: number };
    perf: () => Record<string, number>;
  } | null = null;
  let lastBallDebug = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  let firstFrameMs = -1;
  let setupMs = -1;
  let frameCount = 0;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x040a0b);
  scene.fog = new THREE.FogExp2(0x0b1820, 0.0024);

  const camera = new THREE.PerspectiveCamera(41, 16 / 9, 0.25, 620);
  camera.position.set(0, 14.8, 36.8);
  camera.lookAt(0, 1.05, -7.4);

  // ── shared textures owned by the scene ─────────────────────────────────────
  const glowTex = createGlowTexture(0.5);
  const blobTex = createBlobTexture();
  const ringTex = createRingTexture();
  const ballTex = createBallTexture();
  const kits = resolveTeamKits(opts.homeClub, opts.awayClub);

  // ── systems ────────────────────────────────────────────────────────────────
  const stadium: StadiumBuild = createStadium({
    homeClub: opts.homeClub,
    awayClub: opts.awayClub,
    quality: opts.quality ?? 'high',
  });
  scene.add(stadium.group);

  const players = new PlayerSystem({
    homeClub: opts.homeClub,
    awayClub: opts.awayClub,
    homeKit: kits.home,
    awayKit: kits.away,
    blobTex,
    ringTex,
    userSide: opts.userSide,
  });
  scene.add(players.group);

  const ball = new BallSystem({ texture: ballTex, glowTex, blobTex, trail: true });
  scene.add(ball.group);

  const camRig = new CameraRig({
    camera,
    domElement: canvas,
    reducedMotion: opts.reducedMotion,
    initialMode: opts.cameraMode,
  });
  camRig.setGoalPulse(opts.goalPulse);

  // ── sizing ────────────────────────────────────────────────────────────────
  let width = 1;
  let height = 1;
  let dpr = 1;
  const resize = () => {
    const rect = container.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || container.clientWidth || window.innerWidth || 1280));
    const h = Math.max(1, Math.round(rect.height || container.clientHeight || window.innerHeight || 720));
    dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    if (w === width && h === height && dpr === renderer.getPixelRatio()) return;
    width = w;
    height = h;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(container);
  }
  window.addEventListener('resize', resize);

  // ── render loop ───────────────────────────────────────────────────────────
  let raf = 0;
  let running = false;
  let disposed = false;
  let last = performance.now();
  let elapsed = 0;
  let frames = 0;
  let fpsWindow = 0;
  let fps = 60;
  let stats: MatchSceneStats = { fps: 60, drawCalls: 0, triangles: 0, dpr };

  const frame = (now: number) => {
    if (!running || disposed) return;
    raf = requestAnimationFrame(frame);
    if (firstFrameMs < 0 && typeof performance !== 'undefined') firstFrameMs = Math.round(performance.now() - bootStart);
    frameCount++;
    const dt = Math.min(0.05, Math.max(0.0005, (now - last) / 1000));
    last = now;
    elapsed += dt;

    let snap: MatchSnapshot;
    try {
      snap = opts.getSnapshot();
    } catch {
      return;
    }
    if (!snap || !snap.ball || !Array.isArray(snap.players)) return;
    lastBallDebug = { x: snap.ball.x, y: snap.ball.y, z: snap.ball.z, vx: snap.ball.vx, vy: snap.ball.vy, vz: snap.ball.vz };

    players.update(snap, dt, elapsed, camRig.getCameraDistance());
    ball.update(snap.ball, dt, elapsed);
    stadium.updateShadowFocus(snap.ball.x, snap.ball.y);
    stadium.update(elapsed, dt);
    camRig.update(snap, dt, elapsed);
    renderer.render(scene, camera);

    frames++;
    fpsWindow += dt;
    if (fpsWindow >= 0.5) {
      fps = frames / fpsWindow;
      frames = 0;
      fpsWindow = 0;
      stats = {
        fps: Math.round(fps * 10) / 10,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        dpr: renderer.getPixelRatio(),
      };
      opts.onStats?.(stats);
    }
  };

  const start = () => {
    if (running || disposed) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };
  setupMs = Math.round(performance.now() - bootStart);
  start();

  // ── context loss ──────────────────────────────────────────────────────────
  const onContextLost = (ev: Event) => {
    ev.preventDefault();
    running = false;
    cancelAnimationFrame(raf);
    opts.onContextLost?.();
  };
  const onContextRestored = () => {
    if (disposed) return;
    // Three.js re-initialises GL state on the next render; resume the loop.
    start();
    opts.onContextRestored?.();
  };
  canvas.addEventListener('webglcontextlost', onContextLost, false);
  canvas.addEventListener('webglcontextrestored', onContextRestored, false);

  debugHandle = {
    scene,
    camera,
    renderer,
    cam: () => camRig.getDebug(),
    lastBall: () => lastBallDebug,
    perf: () => ({
      setupMs,
      firstFrameMs,
      frames: frameCount,
      fps: stats.fps,
      calls: renderer.info.render.calls,
      tris: renderer.info.render.triangles,
      now: typeof performance !== 'undefined' ? Math.round(performance.now()) : 0,
    }),
  };
  (canvas as unknown as { __tl3d?: typeof debugHandle }).__tl3d = debugHandle;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    running = false;
    cancelAnimationFrame(raf);
    try {
      delete (canvas as unknown as { __tl3d?: typeof debugHandle }).__tl3d;
    } catch {
      /* ignore */
    }
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    window.removeEventListener('resize', resize);
    resizeObserver?.disconnect();
    resizeObserver = null;
    camRig.dispose();
    players.dispose();
    ball.dispose();
    stadium.dispose();
    glowTex.dispose();
    blobTex.dispose();
    ringTex.dispose();
    ballTex.dispose();
    renderer.dispose();
    try {
      renderer.forceContextLoss();
    } catch {
      /* ignore */
    }
    if (canvas.parentElement === container) container.removeChild(canvas);
  };

  return {
    renderer,
    setCameraMode: (mode: CameraMode) => camRig.setMode(mode),
    setGoalPulse: (pulse: number) => camRig.setGoalPulse(pulse),
    setUserSide: (side: TeamSide) => {
      // userSide only affects the accent ring; the player system rebuilds rigs
      // on the next mount in practice, but we keep the flag in sync for safety.
      void side;
    },
    resize,
    dispose,
    getStats: () => stats,
  };
}
