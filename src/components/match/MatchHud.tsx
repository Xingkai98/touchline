/**
 * MatchHud — the broadcast layer over the 3D scene / 2D tactical board.
 *
 * Layout (1280×720 → 1440×900):
 *  - top: brand (left) · cinematic scoreboard (center) · LIVE / matchday meta (right)
 *  - left column: live stats card + Chinese commentary feed
 *  - bottom: compact control dock (pause, speed, view, tactics, subs)
 *  - overlays: GOAL, half-time, full-time beat, pause panel, tactics/sub drawer,
 *    full stats modal, toast.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowLeftRight,
  ArrowUpRight,
  Maximize2,
  Pause,
  Play,
  Radio,
  SlidersHorizontal,
} from 'lucide-react';
import { MAX_SUBS } from '../../game/constants';
import type { CommentaryLine } from '../../game/commentary';
import {
  VIEW_OPTIONS,
  type MatchPlaybackApi,
  type ViewMode,
} from '../../hooks/useMatchPlayback';
import { Crest } from '../ui/Crest';
import { HalfTimeOverlay } from './HalfTimeOverlay';
import {
  Kbd,
  PossessionBar,
  SpeedSwitcher,
  StatRowList,
  ViewSwitcher,
  halfLabel,
} from './MatchCommon';
import {
  FullTimeOverlay,
  GoalOverlay,
  MatchToast,
  PauseOverlay,
  StatsOverlay,
} from './MatchOverlays';
import { TacticsDrawer } from './MatchTacticsDrawer';
import { buildMatchPalette, type KitPalette } from './kit';
import { compactRows } from './stats';

// ─────────────────────────────────────────────────────────────────────────────
// Top-left brand
// ─────────────────────────────────────────────────────────────────────────────

function Brand({ api }: { api: MatchPlaybackApi }) {
  return (
    <div className="mhud__brand">
      <div className="mhud__brand-row">
        <span className="mhud__brand-tick" aria-hidden="true" />
        <span className="mhud__brand-name">TOUCHLINE</span>
        <span className="mhud__brand-cn">边线</span>
      </div>
      <div className="mhud__brand-sub">
        <span>华夏超级联赛</span>
        <i>·</i>
        <span>2027 赛季</span>
        <i>·</i>
        <span>第 {api.config.round + 1} 轮</span>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Top-right status / matchday meta
// ─────────────────────────────────────────────────────────────────────────────

function TopMeta({ api }: { api: MatchPlaybackApi }) {
  const { hud, paused, drawer, statsOpen, goal } = api;
  let key: 'live' | 'paused' | 'goal' | 'halftime' | 'fulltime' = 'live';
  let label = 'LIVE';
  if (goal) {
    key = 'goal';
    label = 'GOAL';
  } else if (hud.phase === 'fulltime') {
    key = 'fulltime';
    label = '终场';
  } else if (hud.phase === 'halftime') {
    key = 'halftime';
    label = '半场';
  } else if (paused || drawer || statsOpen) {
    key = 'paused';
    label = '已暂停';
  }
  return (
    <div className="mhud__meta">
      <div className="mhud__meta-row">
        <span className={`mhud__status mhud__status--${key}`}>
          <i className="mhud__status-dot" aria-hidden="true" />
          {label}
          {key === 'live' && <em>直播中</em>}
        </span>
        <span className="mhud__meta-sep" aria-hidden="true" />
        <span className="mhud__meta-round">第 {api.config.round + 1} 轮 · 比赛日</span>
      </div>
      <div className="mhud__meta-sub">
        <span>{api.homeClub.stadium || '主场'}</span>
        <i>·</i>
        <span>入场 {(hud.attendance || 0).toLocaleString('en-US')}</span>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Scoreboard
// ─────────────────────────────────────────────────────────────────────────────

interface ScorerChip {
  name: string;
  minute: string;
}

function scorersFor(lines: CommentaryLine[], side: 'home' | 'away'): ScorerChip[] {
  return lines
    .filter((l) => l.type === 'goal' && l.team === side)
    .map((l) => ({ name: l.playerName ?? '球员', minute: l.minuteLabel }));
}

function TeamBlock({
  club,
  code,
  formation,
  isUser,
  scorers,
  kit,
  align,
}: {
  club: { shortName: string; name: string };
  code: string;
  formation: string;
  isUser: boolean;
  scorers: ScorerChip[];
  kit: KitPalette;
  align: 'left' | 'right';
}) {
  const name = club.shortName || club.name;
  return (
    <div className={`scorebar__team ${align === 'right' ? 'scorebar__team--right' : ''}`}>
      <div className="scorebar__nameline">
        {isUser && align === 'left' && <span className="scorebar__you">你的球队</span>}
        <span className="scorebar__name" title={club.name}>
          {name}
        </span>
        {isUser && align === 'right' && <span className="scorebar__you">你的球队</span>}
      </div>
      <div className="scorebar__subline">
        <span className="scorebar__kit" style={{ background: kit.bar }} aria-hidden="true" />
        <span>{code}</span>
        <i>·</i>
        <span>{formation}</span>
      </div>
      {scorers.length > 0 && (
        <div
          className="scorebar__scorers"
          title={scorers.map((s) => `${s.name} ${s.minute}`).join(' · ')}
        >
          {(() => {
            const latest = scorers[scorers.length - 1]!;
            const more = scorers.length - 1;
            return (
              <>
                <span className="scorebar__scorer">
                  <i aria-hidden="true" />
                  {latest.name} {latest.minute}
                </span>
                {more > 0 && <span className="scorebar__scorer scorebar__scorer--more">+{more}</span>}
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}

function Scoreboard({ api }: { api: MatchPlaybackApi }) {
  const { hud, homeClub, awayClub, userSide, config, lines, running, paused } = api;
  const palette = buildMatchPalette(homeClub, awayClub, userSide);
  const homeSetup = config.homeSetup;
  const awaySetup = config.awaySetup;
  const homeScorers = useMemo(() => scorersFor(lines, 'home'), [lines]);
  const awayScorers = useMemo(() => scorersFor(lines, 'away'), [lines]);
  const live = hud.phase === 'first_half' || hud.phase === 'second_half';
  const active = live && running && !paused;

  return (
    <section className={`scorebar ${active ? 'is-live' : ''}`} aria-label="实时比分牌">
      <div className="scorebar__shine" aria-hidden="true" />
      <div className={`scorebar__side scorebar__side--home ${userSide === 'home' ? 'is-user' : ''}`}>
        <div className="scorebar__crest">
          <Crest club={homeClub} size={42} />
        </div>
        <TeamBlock
          club={homeClub}
          code={homeClub.code}
          formation={homeSetup.formation}
          isUser={userSide === 'home'}
          scorers={homeScorers}
          kit={palette.home}
          align="left"
        />
      </div>

      <div className="scorebar__score scorebar__score--home">
        <span key={`sh-${hud.score.home}`} className="scorebar__num">
          {hud.score.home}
        </span>
      </div>

      <div className="scorebar__center">
        <span className="scorebar__clock" aria-live="off">
          {hud.clockLabel}
          <span className="scorebar__clock-sec">{String(hud.clockSeconds).padStart(2, '0')}&quot;</span>
        </span>
        <span className="scorebar__half">
          {live && active && <i className="scorebar__pulse" aria-hidden="true" />}
          {halfLabel(hud.half, hud.phase)}
        </span>
      </div>

      <div className="scorebar__score scorebar__score--away">
        <span key={`sa-${hud.score.away}`} className="scorebar__num">
          {hud.score.away}
        </span>
      </div>

      <div className={`scorebar__side scorebar__side--away ${userSide === 'away' ? 'is-user' : ''}`}>
        <TeamBlock
          club={awayClub}
          code={awayClub.code}
          formation={awaySetup.formation}
          isUser={userSide === 'away'}
          scorers={awayScorers}
          kit={palette.away}
          align="right"
        />
        <div className="scorebar__crest">
          <Crest club={awayClub} size={42} />
        </div>
      </div>
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Live stats card
// ─────────────────────────────────────────────────────────────────────────────

function StatsCard({ api }: { api: MatchPlaybackApi }) {
  const { hud, homeClub, awayClub, userSide } = api;
  const palette = buildMatchPalette(homeClub, awayClub, userSide);
  const rows = useMemo(() => compactRows(hud.stats), [hud.stats]);

  return (
    <section className="mcard mstats" aria-label="实时比赛数据">
      <div className="mcard__head">
        <div className="mcard__title">
          <span className="mcard__kicker">MATCH STATS</span>
          <span className="mcard__name">比赛数据</span>
        </div>
        <button
          type="button"
          className="mcard__expand"
          onClick={api.openStats}
          title="查看全部比赛数据"
          aria-label="展开全部比赛数据"
        >
          <Maximize2 size={12} />
          <span>全部</span>
        </button>
      </div>
      <PossessionBar stats={hud.stats} homeKit={palette.home} awayKit={palette.away} size="sm" />
      <StatRowList rows={rows} homeKit={palette.home} awayKit={palette.away} size="sm" className="mstats__rows" />
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Commentary feed
// ─────────────────────────────────────────────────────────────────────────────

function FeedLine({ line }: { line: CommentaryLine }) {
  const showTag = line.featured || line.type === 'substitution' || line.type === 'system';
  return (
    <article className={`fline fline--${line.tone} ${line.featured ? 'is-featured' : ''}`}>
      <span className="fline__min">{line.minuteLabel}</span>
      <div className="fline__body">
        {showTag && <span className="fline__tag">{line.tag}</span>}
        <span className="fline__text">{line.text}</span>
      </div>
    </article>
  );
}

function CommentaryFeed({ api }: { api: MatchPlaybackApi }) {
  const [showAll, setShowAll] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  /** Last scrollTop we set ourselves; lets onScroll tell user scrolls from our own. */
  const autoTopRef = useRef(-1);

  const visible = useMemo(
    () => (showAll ? api.lines : api.lines.filter((l) => l.tier !== 'minor')),
    [api.lines, showAll],
  );
  const visibleCount = visible.length;

  const scrollToLatest = (): void => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    autoTopRef.current = el.scrollTop;
  };

  // Auto-scroll to the latest line when the reader is already at the bottom.
  useEffect(() => {
    if (stickRef.current) scrollToLatest();
  }, [visibleCount, showAll]);

  useEffect(() => {
    scrollToLatest();
  }, []);

  const onScroll = (): void => {
    const el = listRef.current;
    if (!el) return;
    // Ignore scroll events caused by our own auto-scroll (and layout growth with
    // an unchanged scrollTop), so a long goal line can never unstick the feed.
    if (Math.abs(el.scrollTop - autoTopRef.current) < 2) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    stickRef.current = near;
    setAtBottom(near);
    autoTopRef.current = el.scrollTop;
  };

  const jumpToLatest = (): void => {
    stickRef.current = true;
    setAtBottom(true);
    scrollToLatest();
  };

  const toggleAll = (): void => {
    stickRef.current = true;
    setAtBottom(true);
    setShowAll((v) => !v);
  };

  return (
    <section className="mcard mfeed" aria-label="实时中文解说">
      <div className="mcard__head mfeed__head">
        <div className="mcard__title">
          <span className="mcard__kicker">
            <Radio size={11} className="mfeed__radio" /> LIVE COMMENTARY
          </span>
          <span className="mcard__name">实时解说</span>
        </div>
        <div className="mfeed__tools">
          <button
            type="button"
            className={`mfeed__toggle ${showAll ? 'is-on' : ''}`}
            onClick={toggleAll}
            title={showAll ? '隐藏界外球、球门球等次要事件' : '显示所有事件'}
            aria-pressed={showAll}
          >
            {showAll ? '全部事件' : '仅看关键'}
          </button>
        </div>
      </div>

      <div className="mfeed__list" ref={listRef} onScroll={onScroll} tabIndex={0} aria-label="解说滚动区">
        <div className="mfeed__inner">
          {visible.map((line) => (
            <FeedLine key={line.id} line={line} />
          ))}
        </div>
      </div>

      {!atBottom && (
        <button type="button" className="mfeed__jump" onClick={jumpToLatest}>
          最新解说 <ArrowUpRight size={12} style={{ transform: 'rotate(135deg)' }} />
        </button>
      )}
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Bottom dock
// ─────────────────────────────────────────────────────────────────────────────

function Dock({ api }: { api: MatchPlaybackApi }) {
  const { paused, speed, setSpeed, view, setView, openDrawer, hud, userSide } = api;
  const used = hud.subsUsed[userSide] ?? 0;
  const subsFull = used >= MAX_SUBS;
  return (
    <nav className="mdock" aria-label="比赛控制">
      <button
        type="button"
        className={`mdock__play ${paused ? 'is-paused' : ''}`}
        onClick={api.togglePause}
        aria-label={paused ? '继续比赛' : '暂停比赛'}
        title={paused ? '继续比赛（Space）' : '暂停比赛（Space）'}
      >
        {paused ? <Play size={16} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
      </button>

      <SpeedSwitcher value={speed} onChange={setSpeed} className="mdock__speeds" />

      <span className="mdock__div" aria-hidden="true" />

      <ViewSwitcher value={view} onChange={setView} className="mdock__views" />

      <span className="mdock__div" aria-hidden="true" />

      <button
        type="button"
        className="mdock__act"
        onClick={() => openDrawer('tactics')}
        title="临场战术调整"
      >
        <SlidersHorizontal size={14} />
        <span>战术</span>
      </button>
      <button
        type="button"
        className={`mdock__act ${subsFull ? 'is-full' : ''}`}
        onClick={() => openDrawer('subs')}
        title="换人调整"
      >
        <ArrowLeftRight size={14} />
        <span>换人</span>
        <span className="mdock__badge">
          {used}/{MAX_SUBS}
        </span>
      </button>
    </nav>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Root
// ─────────────────────────────────────────────────────────────────────────────

export interface MatchHudProps {
  api: MatchPlaybackApi;
}

export function MatchHud({ api }: MatchHudProps) {
  const { goal, hud, paused, drawer, statsOpen, view } = api;
  const is2d = view.startsWith('2d');
  const showFulltime = hud.phase === 'fulltime' && !goal;
  const showHalftime = hud.phase === 'halftime' && !goal;

  const resumeFromDrawer = (): void => {
    api.closeDrawer();
    if (api.hud.phase !== 'halftime') api.setPaused(false);
  };

  return (
    <div className={`mhud ${is2d ? 'mhud--2d' : 'mhud--3d'}`} data-view={view}>
      {!is2d && (
        <>
          <div className="mhud__scrim mhud__scrim--top" aria-hidden="true" />
          <div className="mhud__scrim mhud__scrim--bottom" aria-hidden="true" />
          <div className="mhud__scrim mhud__scrim--left" aria-hidden="true" />
        </>
      )}

      <header className="mhud__top">
        <Brand api={api} />
        <Scoreboard api={api} />
        <TopMeta api={api} />
      </header>

      <aside className="mhud__left" aria-label="比赛信息">
        <StatsCard api={api} />
        <CommentaryFeed api={api} />
      </aside>

      <Dock api={api} />

      {goal && <GoalOverlay api={api} goal={goal} onDismiss={api.dismissGoal} />}

      {!goal && showFulltime && <FullTimeOverlay api={api} />}

      {!goal && !showFulltime && statsOpen && <StatsOverlay api={api} onClose={api.closeStats} />}

      {!goal && !showFulltime && !statsOpen && drawer && (
        <TacticsDrawer
          key={drawer}
          api={api}
          initialTab={drawer}
          onClose={api.closeDrawer}
          onResume={resumeFromDrawer}
        />
      )}

      {!goal && !showFulltime && !statsOpen && !drawer && showHalftime && (
        <HalfTimeOverlay
          api={api}
          onStartSecondHalf={api.startSecondHalf}
          onOpenTactics={() => api.openDrawer('tactics')}
          onOpenStats={api.openStats}
        />
      )}

      {!goal && !showFulltime && !statsOpen && !drawer && !showHalftime && paused && <PauseOverlay api={api} />}

      <MatchToast toast={api.toast} onClear={api.clearToast} />
    </div>
  );
}

export default MatchHud;
