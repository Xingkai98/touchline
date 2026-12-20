/**
 * Cinematic match overlays: GOAL presentation, full-time beat, pause panel,
 * full-stats modal and toasts.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  Info,
  Play,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  FULLTIME_BEAT_MS,
  GOAL_HOLD_MS,
  type GoalPresentation,
  type MatchPlaybackApi,
  type ToastMessage,
} from '../../hooks/useMatchPlayback';
import { MAX_SUBS, POSITION_LABELS } from '../../game/constants';
import type { TeamSide } from '../../game/types';
import { Crest } from '../ui/Crest';
import {
  DurationSwitcher,
  Kbd,
  PossessionBar,
  SpeedSwitcher,
  StatRowList,
  ViewSwitcher,
  halfLabel,
} from './MatchCommon';
import { buildMatchPalette, rgbTriplet } from './kit';
import { fullRows } from './stats';

// ─────────────────────────────────────────────────────────────────────────────
// GOAL overlay
// ─────────────────────────────────────────────────────────────────────────────

export interface GoalOverlayProps {
  api: MatchPlaybackApi;
  goal: GoalPresentation;
  onDismiss: () => void;
}

function goalFinishLabel(goal: GoalPresentation): string {
  if (goal.ownGoal) return '自摆乌龙';
  if (goal.penalty) return '点球破门';
  if (goal.header) return '头球破门';
  if (goal.freeKick) return '任意球直接破门';
  return '运动战破门';
}

function goalStateCopy(goal: GoalPresentation): string {
  const { score, scoreBefore, team } = goal;
  const opp: TeamSide = team === 'home' ? 'away' : 'home';
  const g = score[team];
  const o = score[opp];
  const bg = scoreBefore[team];
  const bo = scoreBefore[opp];
  if (g === o) return '扳平比分';
  if (g > o) {
    if (bg < bo) return '完成反超';
    if (bg === bo) return '取得领先';
    return '扩大领先优势';
  }
  return '扳回一城';
}

export function GoalOverlay({ api, goal, onDismiss }: GoalOverlayProps) {
  const { homeClub, awayClub, config, userSide } = api;
  const scoringClub = goal.team === 'home' ? homeClub : awayClub;
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setArmed(true), 420);
    return () => window.clearTimeout(t);
  }, []);

  const accent = goal.isUserGoal ? '#d2ff5c' : '#ff6a48';
  const accentRgb = goal.isUserGoal ? '210, 255, 92' : '255, 106, 72';
  const glowRgb = rgbTriplet(scoringClub.colors?.primary || '#2b6f4f');
  const finish = goalFinishLabel(goal);
  const stateText = goalStateCopy(goal);

  const kickerTag = goal.ownGoal ? '乌龙球' : goal.penalty ? '点球' : '进球';
  const kickerEn = goal.ownGoal ? 'OWN GOAL' : goal.penalty ? 'PENALTY' : 'GOAL';

  const metaParts: string[] = [];
  if (goal.ownGoal) {
    metaParts.push(`${goal.opponentName} 自摆乌龙`);
  } else {
    if (goal.assistName) metaParts.push(`助攻 ${goal.assistName}`);
    metaParts.push(finish);
    if (goal.xg !== null) metaParts.push(`xG ${goal.xg.toFixed(2)}`);
  }

  const style = {
    '--goal-accent': accent,
    '--goal-accent-rgb': accentRgb,
    '--goal-glow-rgb': glowRgb,
  } as CSSProperties;

  return (
    <div
      className={`goal-ov ${goal.isUserGoal ? 'goal-ov--user' : 'goal-ov--opp'} ${armed ? 'is-armed' : ''}`}
      style={style}
      role="dialog"
      aria-modal="true"
      aria-label={`进球：${goal.scorerName}，${goal.minuteText}，${goal.teamName}`}
      aria-live="assertive"
      onClick={() => {
        if (armed) onDismiss();
      }}
    >
      <div className="goal-ov__bg" aria-hidden="true">
        <span className="goal-ov__glow" />
        <span className="goal-ov__beam goal-ov__beam--a" />
        <span className="goal-ov__beam goal-ov__beam--b" />
        <span className="goal-ov__beam goal-ov__beam--c" />
        <span className="goal-ov__grid" />
        <span className="goal-ov__vignette" />
      </div>

      <div className="goal-ov__inner">
        <div className="goal-ov__kicker">
          <span className="goal-ov__chip">
            <i className="goal-ov__chip-dot" />
            {kickerTag}
            <em>·</em>
            {kickerEn}
          </span>
          <span className={`goal-ov__who ${goal.isUserGoal ? 'is-user' : 'is-opp'}`}>
            {goal.isUserGoal ? '你的球队' : '对手进球'}
          </span>
          <span className="goal-ov__comp">
            华夏超级联赛 · 第 {config.round + 1} 轮
          </span>
        </div>

        <div className="goal-ov__hero">
          {goal.scorerNumber !== null && (
            <span className="goal-ov__ghost" aria-hidden="true">
              {goal.scorerNumber}
            </span>
          )}
          <h1 className="goal-ov__word" aria-hidden="true">
            GOAL
          </h1>
          <span className="goal-ov__cn" aria-hidden="true">
            进球
          </span>
        </div>

        <div className="goal-ov__scorer">
          <span className="goal-ov__minute">{goal.minuteLabel}</span>
          <div className="goal-ov__crest">
            <Crest club={scoringClub} size={58} />
          </div>
          <div className="goal-ov__who-block">
            <div className="goal-ov__name">
              {goal.scorerName}
              {goal.scorerNumber !== null && <span className="goal-ov__num">#{goal.scorerNumber}</span>}
              <span className="goal-ov__state">{stateText}</span>
            </div>
            <div className="goal-ov__meta">
              <span className="goal-ov__teamname">{goal.teamName}</span>
              {metaParts.map((part) => (
                <span className="goal-ov__metapart" key={part}>
                  <i>·</i>
                  {part}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="goal-ov__board">
          <div className={`goal-ov__bside ${goal.team === 'home' ? 'is-scoring' : ''}`}>
            <Crest club={homeClub} size={32} variant="round" />
            <span className="goal-ov__bname">{homeClub.shortName || homeClub.name}</span>
          </div>
          <div className="goal-ov__bscore">
            <b className={goal.team === 'home' ? 'is-scoring' : ''}>{goal.score.home}</b>
            <i>:</i>
            <b className={goal.team === 'away' ? 'is-scoring' : ''}>{goal.score.away}</b>
          </div>
          <div className={`goal-ov__bside goal-ov__bside--away ${goal.team === 'away' ? 'is-scoring' : ''}`}>
            <span className="goal-ov__bname">{awayClub.shortName || awayClub.name}</span>
            <Crest club={awayClub} size={32} variant="round" />
          </div>
        </div>

        <div className="goal-ov__foot">
          <span className="goal-ov__hint">{armed ? '点击任意处继续 · 即将自动继续' : '进球回放中…'}</span>
          <span className="goal-ov__progress" aria-hidden="true">
            <i style={{ animationDuration: `${GOAL_HOLD_MS}ms` }} />
          </span>
          <span className="goal-ov__minute-tag">{goal.minuteText}</span>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Full-time beat
// ─────────────────────────────────────────────────────────────────────────────

export interface FullTimeOverlayProps {
  api: MatchPlaybackApi;
}

export function FullTimeOverlay({ api }: FullTimeOverlayProps) {
  const { hud, homeClub, awayClub, userSide, config, lines } = api;
  const home = homeClub.shortName || homeClub.name;
  const away = awayClub.shortName || awayClub.name;
  const h = hud.score.home;
  const a = hud.score.away;
  const userGoals = userSide === 'home' ? h : a;
  const oppGoals = userSide === 'home' ? a : h;
  const outcome: 'win' | 'draw' | 'loss' = userGoals > oppGoals ? 'win' : userGoals < oppGoals ? 'loss' : 'draw';

  const verdictCn = outcome === 'win' ? '拿下三分' : outcome === 'loss' ? '遗憾告负' : '各取一分';
  const verdictEn = outcome === 'win' ? 'VICTORY' : outcome === 'loss' ? 'DEFEAT' : 'DRAW';
  const userClub = userSide === 'home' ? homeClub : awayClub;

  const goalLines = lines.filter((l) => l.type === 'goal');
  const homeScorers = goalLines.filter((l) => l.team === 'home');
  const awayScorers = goalLines.filter((l) => l.team === 'away');
  // Keep the full-time beat compact even in a goal fest: first 4 per side + count.
  const MAX_SCORER_ROWS = 4;
  const homeShown = homeScorers.slice(0, MAX_SCORER_ROWS);
  const awayShown = awayScorers.slice(0, MAX_SCORER_ROWS);

  return (
    <div className={`ov full-ov full-ov--${outcome}`} role="dialog" aria-modal="true" aria-label="全场结束" aria-live="assertive">
      <div className="full-ov__bg" aria-hidden="true">
        <span className="full-ov__ghost">FULL TIME</span>
        <span className="full-ov__glow" />
      </div>
      <div className="full-ov__inner">
        <div className="full-ov__kicker">
          <span className="full-ov__chip">
            <i />
            全场结束 <em>·</em> FULL TIME
          </span>
          <span className="full-ov__comp">
            华夏超级联赛 · 第 {config.round + 1} 轮
          </span>
        </div>

        <div className="full-ov__teams">
          <div className="full-ov__team">
            <Crest club={homeClub} size={72} />
            <span className="full-ov__tname">{home}</span>
            <span className="full-ov__tcode">
              {homeClub.code}
              {userSide === 'home' && <em>你的球队</em>}
            </span>
          </div>
          <div className="full-ov__score">
            <b key={`fh-${h}`}>{h}</b>
            <i>:</i>
            <b key={`fa-${a}`}>{a}</b>
          </div>
          <div className="full-ov__team full-ov__team--away">
            <Crest club={awayClub} size={72} />
            <span className="full-ov__tname">{away}</span>
            <span className="full-ov__tcode">
              {awayClub.code}
              {userSide === 'away' && <em>你的球队</em>}
            </span>
          </div>
        </div>

        <div className="full-ov__verdict">
          <span className="full-ov__verdict-cn">
            <Crest club={userClub} size={22} variant="round" />
            {verdictCn}
          </span>
          <span className="full-ov__verdict-en">{verdictEn}</span>
          <span className="full-ov__verdict-note">
            {outcome === 'win' ? '你的球队笑到最后' : outcome === 'loss' ? '胜负已分，下一场再来' : '双方握手言和'}
          </span>
        </div>

        {(homeScorers.length > 0 || awayScorers.length > 0) && (
          <div className="full-ov__scorers">
            <div className="full-ov__scorers-side">
              {homeShown.map((l) => (
                <span className="full-ov__scorer" key={l.id}>
                  <i />
                  {l.playerName ?? '球员'} {l.minuteLabel}
                </span>
              ))}
              {homeScorers.length > MAX_SCORER_ROWS && (
                <span className="full-ov__scorer full-ov__scorer--more">
                  <i />
                  另有 {homeScorers.length - MAX_SCORER_ROWS} 球
                </span>
              )}
            </div>
            <span className="full-ov__scorers-mid">进球</span>
            <div className="full-ov__scorers-side full-ov__scorers-side--away">
              {awayShown.map((l) => (
                <span className="full-ov__scorer" key={l.id}>
                  {l.playerName ?? '球员'} {l.minuteLabel}
                  <i />
                </span>
              ))}
              {awayScorers.length > MAX_SCORER_ROWS && (
                <span className="full-ov__scorer full-ov__scorer--more">
                  另有 {awayScorers.length - MAX_SCORER_ROWS} 球
                  <i />
                </span>
              )}
            </div>
          </div>
        )}

        <div className="full-ov__progress" aria-hidden="true">
          <i style={{ animationDuration: `${FULLTIME_BEAT_MS}ms` }} />
        </div>
        <div className="full-ov__hint">
          <span className="full-ov__hint-dot" />
          正在生成比赛报告… <i>PREPARING MATCH REPORT</i>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Pause panel
// ─────────────────────────────────────────────────────────────────────────────

export interface PauseOverlayProps {
  api: MatchPlaybackApi;
}

export function PauseOverlay({ api }: PauseOverlayProps) {
  const { hud, homeClub, awayClub, userSide } = api;
  const home = homeClub.shortName || homeClub.name;
  const away = awayClub.shortName || awayClub.name;
  const used = hud.subsUsed[userSide] ?? 0;

  return (
    <div
      className="ov pause-ov"
      role="dialog"
      aria-modal="true"
      aria-label="比赛暂停"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) api.setPaused(false);
      }}
    >
      <div className="pause">
        <div className="pause__top">
          <div className="pause__heading">
            <div className="eyebrow eyebrow--lime">MATCH PAUSED</div>
            <h2 className="pause__title">
              比赛暂停<span>.</span>
            </h2>
            <p className="pause__sub">比赛时钟已停止。调整战术后，回到场上继续战斗。</p>
          </div>
          <div className="pause__mini">
            <div className="pause__mini-row">
              <span className="pause__mini-team">
                <Crest club={homeClub} size={30} /> {home}
              </span>
              <span className="pause__mini-score">
                <b>{hud.score.home}</b>
                <i>:</i>
                <b>{hud.score.away}</b>
              </span>
              <span className="pause__mini-team pause__mini-team--away">
                {away} <Crest club={awayClub} size={30} />
              </span>
            </div>
            <div className="pause__mini-meta">
              <span className="pause__mini-clock">
                {hud.clockLabel}
                {String(hud.clockSeconds).padStart(2, '0')}&quot;
              </span>
              <span>{halfLabel(hud.half, hud.phase)}</span>
              <span className="pause__mini-dot" />
              <span>调整战术后将即时生效</span>
            </div>
          </div>
        </div>

        <div className="pause__actions">
          <button type="button" className="pause__resume" onClick={() => api.setPaused(false)}>
            <span className="pause__resume-icon">
              <Play size={18} fill="currentColor" />
            </span>
            <span className="pause__resume-text">
              <b>继续比赛</b>
              <i>RESUME MATCH</i>
            </span>
            <Kbd>Space</Kbd>
          </button>
          <div className="pause__acts">
            <button type="button" className="pause__act" onClick={() => api.openDrawer('tactics')}>
              <span className="pause__act-icon">
                <SlidersHorizontal size={18} />
              </span>
              <span className="pause__act-text">
                <b>战术调整</b>
                <i>心态 · 逼抢 · 节奏 · 宽度 · 防线 · 传球</i>
              </span>
            </button>
            <button type="button" className="pause__act" onClick={() => api.openDrawer('subs')}>
              <span className="pause__act-icon">
                <ArrowLeftRight size={18} />
              </span>
              <span className="pause__act-text">
                <b>
                  换人调整 <em>{used}/{MAX_SUBS}</em>
                </b>
                <i>最多 5 次换人 · 仅限你的球队</i>
              </span>
            </button>
            <button type="button" className="pause__act" onClick={() => api.openStats()}>
              <span className="pause__act-icon">
                <Info size={18} />
              </span>
              <span className="pause__act-text">
                <b>比赛数据</b>
                <i>控球 · 射门 · xG · 传球 · 对抗</i>
              </span>
            </button>
          </div>
        </div>

        <div className="pause__rows">
          <div className="pause__row">
            <span className="pause__row-label">
              比赛速度 <i>SPEED</i>
            </span>
            <SpeedSwitcher value={api.speed} onChange={api.setSpeed} />
          </div>
          <div className="pause__row">
            <span className="pause__row-label">
              本场用时 <i>REAL DURATION</i>
            </span>
            <DurationSwitcher speed={api.speed} onChange={api.setSpeed} />
          </div>
          <div className="pause__row">
            <span className="pause__row-label">
              比赛视角 <i>VIEW</i>
            </span>
            <ViewSwitcher value={api.view} onChange={api.setView} />
          </div>
        </div>

        <div className="pause__foot">
          <span>
            <Kbd>Space</Kbd> 继续 / 暂停
          </span>
          <span>
            <Kbd>Esc</Kbd> 返回比赛
          </span>
          <span>
            <Kbd>1</Kbd>–<Kbd>7</Kbd> 切换速度
          </span>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Full stats modal
// ─────────────────────────────────────────────────────────────────────────────

export interface StatsOverlayProps {
  api: MatchPlaybackApi;
  onClose: () => void;
}

export function StatsOverlay({ api, onClose }: StatsOverlayProps) {
  const { hud, homeClub, awayClub, userSide } = api;
  const palette = buildMatchPalette(homeClub, awayClub, userSide);
  const rows = fullRows(hud.stats);
  const home = homeClub.shortName || homeClub.name;
  const away = awayClub.shortName || awayClub.name;
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  return (
    <div
      className="ov stats-ov"
      role="dialog"
      aria-modal="true"
      aria-label="完整比赛数据"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="statspanel" ref={panelRef} tabIndex={-1}>
        <header className="statspanel__head">
          <div>
            <div className="eyebrow eyebrow--lime">FULL MATCH STATS</div>
            <h2 className="statspanel__title">比赛数据</h2>
          </div>
          <div className="statspanel__score">
            <span className="statspanel__s-side">
              <Crest club={homeClub} size={30} /> {home}
            </span>
            <span className="statspanel__s-nums">
              <b>{hud.score.home}</b>
              <i>:</i>
              <b>{hud.score.away}</b>
            </span>
            <span className="statspanel__s-side statspanel__s-side--away">
              {away} <Crest club={awayClub} size={30} />
            </span>
            <span className="statspanel__clock">
              {hud.clockLabel} · {halfLabel(hud.half, hud.phase)}
            </span>
          </div>
          <button type="button" className="ovclose" onClick={onClose} aria-label="关闭比赛数据">
            <X size={18} />
          </button>
        </header>

        <div className="statspanel__legend">
          <span className="statspanel__legend-team">
            <i style={{ background: palette.home.bar }} /> {home}
            {userSide === 'home' && <em>你的球队</em>}
          </span>
          <span className="statspanel__legend-vs">VS</span>
          <span className="statspanel__legend-team statspanel__legend-team--away">
            {userSide === 'away' && <em>你的球队</em>} {away}
            <i style={{ background: palette.away.bar }} />
          </span>
        </div>

        <PossessionBar stats={hud.stats} homeKit={palette.home} awayKit={palette.away} size="lg" />
        <StatRowList rows={rows} homeKit={palette.home} awayKit={palette.away} size="lg" className="statspanel__rows" />

        <footer className="statspanel__foot">
          <span className="statspanel__note">数据来自实时比赛引擎 · 传球成功率为已完成传球 / 总传球</span>
          <button type="button" className="btn btn--primary btn--sm" onClick={onClose}>
            返回比赛
          </button>
        </footer>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Toast
// ─────────────────────────────────────────────────────────────────────────────

export interface MatchToastProps {
  toast: ToastMessage | null;
  onClear: () => void;
}

export function MatchToast({ toast, onClear }: MatchToastProps) {
  if (!toast) return null;
  const Icon = toast.tone === 'ok' ? Check : toast.tone === 'error' ? AlertCircle : Info;
  return (
    <button
      type="button"
      key={toast.id}
      className={`mtoast mtoast--${toast.tone}`}
      onClick={onClear}
      role="status"
      aria-live="polite"
    >
      <span className="mtoast__icon">
        <Icon size={14} />
      </span>
      <span className="mtoast__text">{toast.text}</span>
      <X size={12} className="mtoast__close" />
    </button>
  );
}

// Re-export a couple of helpers used by the HUD/overlays.
export { halfLabel, POSITION_LABELS };
