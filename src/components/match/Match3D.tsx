/**
 * Match3D — full-bleed procedural Three.js night-match presentation.
 *
 * The component renders its own absolute-fill wrapper (z-index 1, below the
 * HUD) and drives everything from a self-managed rAF loop that reads the
 * parent's stable `getSnapshot` each frame. React only handles mount/unmount,
 * camera mode and goal pulse.
 */
import { useEffect, useRef, useState } from 'react';
import type { Club, MatchSnapshot, TeamSide } from '../../game/types';
import { createMatchScene, type MatchSceneController } from '../../three/MatchScene';
import './match3d.css';

export type Match3DCameraMode = 'broadcast' | 'tactical' | 'free';

export interface Match3DProps {
  getSnapshot: () => MatchSnapshot;
  homeClub: Club;
  awayClub: Club;
  userSide: TeamSide;
  cameraMode: Match3DCameraMode;
  goalPulse: number;
}

type FallbackState = { kind: 'unavailable' | 'lost' | 'error'; detail?: string } | null;

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function Match3D({ getSnapshot, homeClub, awayClub, userSide, cameraMode, goalPulse }: Match3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<MatchSceneController | null>(null);
  const snapshotRef = useRef(getSnapshot);
  snapshotRef.current = getSnapshot;
  const modeRef = useRef(cameraMode);
  modeRef.current = cameraMode;
  const pulseRef = useRef(goalPulse);
  pulseRef.current = goalPulse;

  const [fallback, setFallback] = useState<FallbackState>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  // Create the scene. Recreated only when the match identity / kits change or
  // the user explicitly retries after a WebGL failure.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let controller: MatchSceneController | null = null;
    let cancelled = false;
    setFallback(null);

    try {
      controller = createMatchScene({
        container: host,
        getSnapshot: () => snapshotRef.current(),
        homeClub,
        awayClub,
        userSide,
        cameraMode: modeRef.current,
        goalPulse: pulseRef.current,
        reducedMotion: prefersReducedMotion(),
        onContextLost: () => {
          if (!cancelled) setFallback({ kind: 'lost' });
        },
        onContextRestored: () => {
          if (!cancelled) setFallback(null);
        },
      });
      sceneRef.current = controller;
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const unavailable = /webgl/i.test(detail) || (err instanceof Error && err.name === 'WebGLUnavailableError');
      if (!cancelled) {
        setFallback({ kind: unavailable ? 'unavailable' : 'error', detail });
      }
      // Console breadcrumb for QA; the user sees a styled fallback instead.
      console.warn('[Match3D] 3D scene unavailable:', detail);
    }

    return () => {
      cancelled = true;
      try {
        controller?.dispose();
      } catch (err) {
        console.warn('[Match3D] dispose failed:', err);
      }
      if (sceneRef.current === controller) sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeClub.id, awayClub.id, userSide, retryNonce]);

  // Camera mode changes are pushed to the live scene without recreating it.
  useEffect(() => {
    sceneRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  // Goal pulse → shake + camera beat.
  useEffect(() => {
    sceneRef.current?.setGoalPulse(goalPulse);
  }, [goalPulse]);

  const retry = () => {
    setFallback(null);
    setRetryNonce((n) => n + 1);
  };

  const lost = fallback?.kind === 'lost';
  return (
    <div className="match3d-root" data-camera-mode={cameraMode} data-fallback={fallback ? fallback.kind : 'none'}>
      <div className="match3d-canvas-host" ref={hostRef} />
      <div className="match3d-vignette" aria-hidden="true" />
      {fallback && (
        <div className="match3d-fallback" role="status" aria-live="polite">
          <div className="match3d-fallback__panel">
            <span className="eyebrow eyebrow--lime eyebrow--plain">3D MATCH ENGINE</span>
            <h2 className="display match3d-fallback__title">{lost ? '3D 画面恢复中' : '3D 画面暂不可用'}</h2>
            <p className="match3d-fallback__text">
              {lost
                ? '图形上下文暂时中断，正在尝试恢复现场画面。恢复后会自动回到比赛转播。'
                : '当前设备或浏览器无法启用 WebGL 渲染。你可以重试 3D，或切换至 2D 战术视角继续比赛。'}
            </p>
            <div className="match3d-fallback__actions">
              <button type="button" className="btn btn--soft btn--sm" onClick={retry}>
                重试 3D
              </button>
              <span className="match3d-fallback__hint">或切换至 2D 战术视角继续比赛</span>
            </div>
            {fallback.kind === 'error' && fallback.detail && (
              <code className="match3d-fallback__detail">{fallback.detail.slice(0, 140)}</code>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default Match3D;
