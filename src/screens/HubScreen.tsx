import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ClipboardList,
  Dumbbell,
  Inbox,
  LayoutDashboard,
  LogOut,
  Trophy,
  Users,
} from 'lucide-react';
import { Brand } from '../components/ui/Brand';
import { Crest } from '../components/ui/Crest';
import { Modal } from '../components/ui/Modal';
import {
  formatDate,
  formatWeekday,
} from '../game/format';
import { useGameStore } from '../game/store';
import {
  getTotalRounds,
  getUnreadCount,
  getUserClub,
  getUserNextFixture,
} from '../game/selectors';
import type { HubTab } from '../game/types';
import DashboardScreen from './hub/DashboardScreen';
import SquadScreen from './hub/SquadScreen';
import TacticsScreen from './hub/TacticsScreen';
import FixturesScreen from './hub/FixturesScreen';
import LeagueScreen from './hub/LeagueScreen';
import TransfersScreen from './hub/TransfersScreen';
import TrainingScreen from './hub/TrainingScreen';
import InboxScreen from './hub/InboxScreen';
import './HubScreen.css';

const TABS: {
  key: HubTab;
  label: string;
  en: string;
  icon: typeof LayoutDashboard;
}[] = [
  { key: 'dashboard', label: '总览', en: 'OVERVIEW', icon: LayoutDashboard },
  { key: 'squad', label: '球队', en: 'SQUAD', icon: Users },
  { key: 'tactics', label: '战术', en: 'TACTICS', icon: ClipboardList },
  { key: 'fixtures', label: '赛程', en: 'FIXTURES', icon: CalendarDays },
  { key: 'league', label: '联赛', en: 'LEAGUE', icon: Trophy },
  { key: 'transfers', label: '转会', en: 'TRANSFERS', icon: ArrowLeftRight },
  { key: 'training', label: '训练', en: 'TRAINING', icon: Dumbbell },
  { key: 'inbox', label: '收件箱', en: 'INBOX', icon: Inbox },
];

export function HubScreen() {
  const world = useGameStore((s) => s.world);
  const hubTab = useGameStore((s) => s.hubTab);
  const setHubTab = useGameStore((s) => s.setHubTab);
  const goMatchday = useGameStore((s) => s.goMatchday);
  const setScreen = useGameStore((s) => s.setScreen);
  const refreshSave = useGameStore((s) => s.refreshSave);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!world) setScreen('start');
  }, [world, setScreen]);

  const next = world ? getUserNextFixture(world) : undefined;
  const club = world ? getUserClub(world) : undefined;
  const unread = world ? getUnreadCount(world) : 0;
  const current = TABS.find((t) => t.key === hubTab) ?? TABS[0];
  const nextOpp = useMemo(() => {
    if (!world || !next) return undefined;
    return world.clubs[next.homeId === world.userClubId ? next.awayId : next.homeId];
  }, [world, next]);

  if (!world || !club) return null;
  const totalRounds = getTotalRounds(world);
  const seasonOver = !next;
  const isHome = next ? next.homeId === club.id : true;

  const page = (() => {
    switch (hubTab) {
      case 'squad':
        return <SquadScreen />;
      case 'tactics':
        return <TacticsScreen />;
      case 'fixtures':
        return <FixturesScreen />;
      case 'league':
        return <LeagueScreen />;
      case 'transfers':
        return <TransfersScreen />;
      case 'training':
        return <TrainingScreen />;
      case 'inbox':
        return <InboxScreen />;
      default:
        return <DashboardScreen />;
    }
  })();

  const exitToMenu = () => {
    setMenuOpen(false);
    refreshSave();
    setScreen('start');
  };

  return (
    <div className="hub">
      <div className="hub__ambient" aria-hidden="true" />
      <aside className="hub__side">
        <div className="hub__brand">
          <Brand size="sm" />
        </div>

        <button type="button" className="hub__club" onClick={() => setHubTab('dashboard')}>
          <Crest club={club} size={40} />
          <div className="hub__club-text">
            <strong>{club.name}</strong>
            <span>{world.seasonLabel} · 华夏超级联赛</span>
          </div>
        </button>

        <nav className="hub__nav" aria-label="俱乐部导航">
          <div className="hub__nav-label eyebrow eyebrow--plain">CLUB HQ</div>
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = hubTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                className={`hub__nav-item ${active ? 'is-active' : ''}`}
                onClick={() => setHubTab(tab.key)}
                aria-current={active ? 'page' : undefined}
              >
                <span className="hub__nav-icon"><Icon size={17} strokeWidth={active ? 2.4 : 1.9} /></span>
                <span className="hub__nav-label-text">{tab.label}</span>
                <span className="hub__nav-en display">{tab.en}</span>
                {tab.key === 'inbox' && unread > 0 && <span className="hub__nav-badge">{unread > 9 ? '9+' : unread}</span>}
                {tab.key === 'dashboard' && !seasonOver && next && next.round === world.currentRound && (
                  <span className="hub__nav-dot" title="有即将到来的比赛" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="hub__side-spacer" />

        {next && nextOpp ? (
          <button type="button" className="hub__next" onClick={goMatchday}>
            <div className="hub__next-head">
              <span className="eyebrow eyebrow--plain">NEXT MATCH</span>
              <span className="hub__next-round">第 {next.round + 1} / {totalRounds} 轮</span>
            </div>
            <div className="hub__next-teams">
              <div className="hub__next-team">
                <Crest club={club} size={26} />
                <span>{club.shortName}</span>
              </div>
              <span className="hub__next-vs display">VS</span>
              <div className="hub__next-team hub__next-team--right">
                <span>{nextOpp.shortName}</span>
                <Crest club={nextOpp} size={26} />
              </div>
            </div>
            <div className="hub__next-meta">
              <CalendarDays size={12} />
              <span>{formatDate(next.date)} · {formatWeekday(next.date)}</span>
              <span className="hub__next-venue">{isHome ? '主场' : '客场'}</span>
            </div>
            <div className="hub__next-cta">
              进入比赛日 <ArrowUpRight size={14} />
            </div>
          </button>
        ) : (
          <button type="button" className="hub__next hub__next--done" onClick={() => setScreen('season-end')}>
            <div className="hub__next-head">
              <span className="eyebrow eyebrow--plain">SEASON COMPLETE</span>
            </div>
            <div className="hub__next-done-title">赛季已结束</div>
            <div className="hub__next-cta">
              查看赛季总结 <ArrowUpRight size={14} />
            </div>
          </button>
        )}

        <div className="hub__manager">
          <div className="hub__manager-avatar">{world.managerName.slice(0, 1)}</div>
          <div className="hub__manager-info">
            <strong>{world.managerName}</strong>
            <span>主教练 · 已自动保存</span>
          </div>
          <button type="button" className="hub__manager-exit" onClick={() => setMenuOpen(true)} aria-label="返回主菜单" title="返回主菜单">
            <LogOut size={15} />
          </button>
        </div>
      </aside>

      <div className="hub__main">
        <header className="hub__top">
          <div className="hub__top-left">
            <div className="hub__crumb">
              <span>{club.shortName}</span>
              <span className="hub__crumb-sep">/</span>
              <span className="hub__crumb-current">{current.label}</span>
            </div>
            <div className="hub__top-title">
              <h1 className="display-cn">{current.label}</h1>
              <span className="display">{current.en}</span>
            </div>
          </div>
          <div className="hub__top-right">
            <div className="hub__date">
              <CalendarDays size={14} />
              <div>
                <strong>{formatDate(world.currentDate)}</strong>
                <span>{formatWeekday(world.currentDate)} · {world.seasonLabel}</span>
              </div>
            </div>
            <button type="button" className="hub__icon-btn" onClick={() => setHubTab('inbox')} aria-label="打开收件箱">
              <Inbox size={17} />
              {unread > 0 && <span className="hub__icon-badge">{unread > 9 ? '9+' : unread}</span>}
            </button>
            <button
              type="button"
              className="btn btn--primary hub__top-cta"
              onClick={() => (next ? goMatchday() : setScreen('season-end'))}
            >
              {next ? '进入比赛日' : '赛季总结'}
              <ArrowRight size={15} />
            </button>
          </div>
        </header>

        <main className="hub__content" key={hubTab}>
          {page}
        </main>
      </div>

      <Modal
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        eyebrow="MAIN MENU"
        title="返回主菜单？"
        width={440}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={() => setMenuOpen(false)}>
              继续执教
            </button>
            <button type="button" className="btn btn--primary" onClick={exitToMenu}>
              返回主菜单 <ArrowRight size={15} />
            </button>
          </>
        }
      >
        <p className="ui-modal__text">
          当前生涯已经自动保存在本机浏览器中。返回主菜单后，你可以通过「继续生涯」随时回到{club.name}的教练席。
        </p>
        <p className="ui-modal__text muted">请勿清除浏览器站点数据，否则本地存档会丢失。</p>
      </Modal>
    </div>
  );
}

export default HubScreen;
