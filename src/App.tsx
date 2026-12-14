import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { PlayerDetailDrawer } from './components/ui/PlayerDetailDrawer';
import { Toast } from './components/ui/Toast';
import { useGameStore } from './game/store';
import type { MatchResult } from './game/types';
import { StartScreen } from './screens/StartScreen';
import { ClubSelectScreen } from './screens/ClubSelectScreen';
import { HubScreen } from './screens/HubScreen';
import { MatchdayScreen } from './screens/MatchdayScreen';
import { PostMatchScreen } from './screens/PostMatchScreen';
import { SeasonEndScreen } from './screens/SeasonEndScreen';

const MatchScreen = lazy(() =>
  import('./screens/MatchScreen').then((m) => ({
    default:
      (m as unknown as { default?: ComponentType<any>; MatchScreen?: ComponentType<any> }).default ??
      (m as unknown as { MatchScreen: ComponentType<any> }).MatchScreen,
  })),
);

function MatchLoading() {
  return (
    <div
      style={{
        height: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        background: '#060d09',
        color: '#f3f0e5',
      }}
    >
      <div
        style={{
          width: 34,
          height: 34,
          borderRadius: '50%',
          border: '2px solid rgba(210,255,92,0.2)',
          borderTopColor: '#d2ff5c',
          animation: 'spin 0.9s linear infinite',
        }}
      />
      <div style={{ fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: '0.22em', fontSize: 13, color: '#d2ff5c' }}>
        WALKING OUT THE TUNNEL...
      </div>
      <div style={{ fontSize: 11, color: '#94a49a' }}>球员正在入场，灯光亮起。</div>
    </div>
  );
}

function MatchRoute() {
  const world = useGameStore((s) => s.world);
  const config = useGameStore((s) => s.liveConfig);
  const completeLiveMatch = useGameStore((s) => s.completeLiveMatch);
  const goHub = useGameStore((s) => s.goHub);

  useEffect(() => {
    if (!world || !config) {
      goHub('dashboard');
    }
  }, [world, config, goHub]);

  if (!world || !config) return <MatchLoading />;

  return (
    <Suspense fallback={<MatchLoading />}>
      <MatchScreen
        config={config}
        homeClub={config.homeClub}
        awayClub={config.awayClub}
        userSide={config.userSide}
        onComplete={(result: MatchResult) => completeLiveMatch(result)}
      />
    </Suspense>
  );
}

function ScreenRouter() {
  const screen = useGameStore((s) => s.screen);
  const world = useGameStore((s) => s.world);
  const refreshSave = useGameStore((s) => s.refreshSave);

  useEffect(() => {
    refreshSave();
  }, [refreshSave]);

  if (screen === 'start') return <StartScreen />;
  if (screen === 'club-select') return <ClubSelectScreen />;
  if (!world) return <StartScreen />;

  switch (screen) {
    case 'hub':
      return <HubScreen />;
    case 'matchday':
      return <MatchdayScreen />;
    case 'match':
      return <MatchRoute />;
    case 'postmatch':
      return <PostMatchScreen />;
    case 'season-end':
      return <SeasonEndScreen />;
    default:
      return <StartScreen />;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ScreenRouter />
      <PlayerDetailDrawer />
      <Toast />
    </AppErrorBoundary>
  );
}
