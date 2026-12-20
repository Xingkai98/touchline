/**
 * MatchScreen — TOUCHLINE live match theater.
 *
 * Owns the engine instance, the fixed-tick playback loop (via useMatchPlayback),
 * the 3D / 2D stage switching and the HUD overlay. The 3D scene and 2D board
 * both read the engine through the same stable `getSnapshot` ref at 60 fps, so
 * React only re-renders the HUD at ~12 Hz (plus overlay transitions).
 */
import { useState } from 'react';
import { createMatchEngine } from '../game/match/engine';
import type { Club, MatchConfig, MatchResult, TeamSide } from '../game/types';
import { Match2D } from '../components/match/Match2D';
import { Match3D } from '../components/match/Match3D';
import { MatchHud } from '../components/match/MatchHud';
import { useMatchPlayback } from '../hooks/useMatchPlayback';
import '../components/match/match.css';

export interface MatchScreenProps {
  config: MatchConfig;
  homeClub: Club;
  awayClub: Club;
  userSide: TeamSide;
  onComplete: (result: MatchResult) => void;
}

export function MatchScreen({ config, homeClub, awayClub, userSide, onComplete }: MatchScreenProps) {
  // One engine per mounted match. MatchScreen remounts for each new fixture.
  const [engine] = useState(() => createMatchEngine(config));

  const api = useMatchPlayback({
    engine,
    config,
    homeClub,
    awayClub,
    userSide,
    onComplete,
  });

  const is2d = api.view === '2d-full' || api.view === '2d-follow';
  const camera3d = api.view === '3d-tactical' ? 'tactical' : api.view === '3d-free' ? 'free' : 'broadcast';
  const camera2d = api.view === '2d-follow' ? 'follow' : 'full';

  return (
    <div
      className="match"
      data-view={api.view}
      data-phase={api.hud.phase}
      data-speed={api.speed}
      data-match-time={api.hud.time.toFixed(2)}
    >
      <div className="match__stage">
        {is2d ? (
          <div className="match__board">
            <Match2D
              getSnapshot={api.getSnapshot}
              homeClub={homeClub}
              awayClub={awayClub}
              userSide={userSide}
              camera={camera2d}
            />
          </div>
        ) : (
          <Match3D
            getSnapshot={api.getSnapshot}
            homeClub={homeClub}
            awayClub={awayClub}
            userSide={userSide}
            cameraMode={camera3d}
            goalPulse={api.goalPulse}
          />
        )}
      </div>

      <MatchHud api={api} />
    </div>
  );
}

export default MatchScreen;
