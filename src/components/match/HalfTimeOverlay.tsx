/**
 * Half-time panel: score, half-time stats, quick tactics + substitutions, and
 * the “开始下半场” CTA. Shown whenever the engine is at `halftime` (after any
 * goal presentation has finished).
 */
import { ArrowRight, Info, Play } from 'lucide-react';
import type { MatchPlaybackApi } from '../../hooks/useMatchPlayback';
import { Crest } from '../ui/Crest';
import { PossessionBar, StatRowList } from './MatchCommon';
import { QuickTactics, SubsPanel } from './MatchTacticsDrawer';
import { buildMatchPalette } from './kit';
import { halftimeRows } from './stats';

export interface HalfTimeOverlayProps {
  api: MatchPlaybackApi;
  onStartSecondHalf: () => void;
  onOpenTactics: () => void;
  onOpenStats: () => void;
}

export function HalfTimeOverlay({ api, onStartSecondHalf, onOpenTactics, onOpenStats }: HalfTimeOverlayProps) {
  const { hud, homeClub, awayClub, userSide, config } = api;
  const palette = buildMatchPalette(homeClub, awayClub, userSide);
  const rows = halftimeRows(hud.stats);
  const home = homeClub.shortName || homeClub.name;
  const away = awayClub.shortName || awayClub.name;
  const userGoals = userSide === 'home' ? hud.score.home : hud.score.away;
  const oppGoals = userSide === 'home' ? hud.score.away : hud.score.home;
  const userClub = userSide === 'home' ? homeClub : awayClub;
  const used = hud.subsUsed[userSide] ?? 0;

  let tip: string;
  if (userGoals > oppGoals) {
    tip = '比分领先：可以适当回收防线、放慢节奏，把空间关死，再寻找反击机会。';
  } else if (userGoals < oppGoals) {
    tip = '比分落后：提高心态与节奏，增加前场人数，同时留意对手的反击。';
  } else {
    tip = '平分秋色：保持结构，耐心寻找对手防线的空当，下半场率先破门的一方将占据主动。';
  }

  return (
    <div className="ov ht-ov" role="dialog" aria-modal="true" aria-label="半场结束与中场调整">
      <div className="ht">
        <header className="ht__head">
          <div className="ht__head-left">
            <div className="eyebrow eyebrow--lime">HALF TIME · 半场结束</div>
            <h2 className="ht__headline">
              上半场战罢<span className="ht__headline-dot">.</span>
            </h2>
            <div className="ht__sub">
              华夏超级联赛 · 第 {config.round + 1} 轮 <i>·</i> {homeClub.stadium || '主场'}
            </div>
          </div>

          <div className="ht__score" aria-label={`半场比分 ${home} ${hud.score.home} 比 ${hud.score.away} ${away}`}>
            <div className="ht__team">
              <Crest club={homeClub} size={50} />
              <div className="ht__team-text">
                <span className="ht__team-name">{home}</span>
                <span className="ht__team-code">
                  {homeClub.code}
                  {userSide === 'home' && <em>你的球队</em>}
                </span>
              </div>
            </div>
            <div className="ht__nums">
              <b key={`h-${hud.score.home}`} className="ht__num">
                {hud.score.home}
              </b>
              <i>:</i>
              <b key={`a-${hud.score.away}`} className="ht__num">
                {hud.score.away}
              </b>
            </div>
            <div className="ht__team ht__team--away">
              <div className="ht__team-text">
                <span className="ht__team-name">{away}</span>
                <span className="ht__team-code">
                  {awayClub.code}
                  {userSide === 'away' && <em>你的球队</em>}
                </span>
              </div>
              <Crest club={awayClub} size={50} />
            </div>
          </div>

          <div className="ht__head-right">
            <span className="ht__clock">{hud.clockLabel}</span>
            <span className="ht__clock-sub">中场休息</span>
            <span className="ht__user-chip">
              <Crest club={userClub} size={18} variant="round" />
              执教 {userClub.shortName || userClub.name}
            </span>
          </div>
        </header>

        <div className="ht__grid">
          <section className="ht__col ht__col--stats" aria-label="半场数据">
            <div className="ht__col-head">
              <span className="ht__col-title">半场数据</span>
              <span className="ht__col-en">HALF-TIME STATS</span>
            </div>
            <PossessionBar stats={hud.stats} homeKit={palette.home} awayKit={palette.away} size="lg" />
            <StatRowList rows={rows} homeKit={palette.home} awayKit={palette.away} size="lg" className="ht__stats-rows" />
          </section>

          <section className="ht__col ht__col--tactics" aria-label="半场战术调整">
            <div className="ht__col-head">
              <span className="ht__col-title">战术调整</span>
              <span className="ht__col-en">QUICK TACTICS</span>
            </div>
            <QuickTactics api={api} onMore={onOpenTactics} />
            <div className="ht__tip">
              <Info size={14} />
              <span>{tip}</span>
            </div>
          </section>

          <section className="ht__col ht__col--subs" aria-label="半场换人调整">
            <div className="ht__col-head">
              <span className="ht__col-title">换人调整</span>
              <span className="ht__col-en">SUBSTITUTIONS</span>
              <span className="ht__col-meta">
                {used}/{5}
              </span>
            </div>
            <SubsPanel api={api} />
          </section>
        </div>

        <footer className="ht__foot">
          <div className="ht__foot-note">
            <Info size={14} />
            <span>下半场双方交换场地。调整好战术后，点击右侧按钮开始下半场；所有调整即时生效。</span>
          </div>
          <div className="ht__foot-actions">
            <button type="button" className="btn btn--ghost ht__stats-btn" onClick={onOpenStats}>
              完整比赛数据
            </button>
            <button type="button" className="btn btn--primary btn--lg ht__start" onClick={onStartSecondHalf}>
              <Play size={16} fill="currentColor" /> 开始下半场 <ArrowRight size={16} />
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

export default HalfTimeOverlay;
