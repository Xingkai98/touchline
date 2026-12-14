import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Award,
  CalendarDays,
  ChevronRight,
  Dumbbell,
  Inbox,
  MapPin,
  Shield,
  Star,
  Target,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { Brand } from '../components/ui/Brand';
import { Crest } from '../components/ui/Crest';
import { FormDots } from '../components/ui/FormDots';
import { PlayerAvatar } from '../components/ui/PlayerAvatar';
import {
  POSITION_LABELS,
  TRAINING_FOCUS_LABELS,
  TRAINING_INTENSITY_LABELS,
} from '../game/constants';
import {
  formatDate,
  formatEventMinute,
  formatRating,
  ratingTone,
} from '../game/format';
import { useGameStore } from '../game/store';
import {
  getTable,
  getUserClub,
  getUserPosition,
  getUserTransferHistory,
} from '../game/selectors';
import type { MatchResult, Player, TeamSide } from '../game/types';
import './PostMatchScreen.css';

function pct(completed: number, total: number): string {
  if (!total) return '0%';
  return `${Math.round((completed / total) * 100)}%`;
}

function StatRow({
  label,
  home,
  away,
  homePct,
  awayPct,
  highlight,
  userSide,
}: {
  label: string;
  home: string | number;
  away: string | number;
  homePct?: number;
  awayPct?: number;
  highlight?: 'home' | 'away';
  userSide: TeamSide;
}) {
  const h = homePct ?? 50;
  const a = awayPct ?? 50;
  return (
    <div className="pm-stat">
      <div className={`pm-stat__val pm-stat__val--home ${highlight === 'home' ? 'is-strong' : ''}`}>
        <span className="num">{home}</span>
        {userSide === 'home' && <i className="pm-stat__you">我方</i>}
      </div>
      <div className="pm-stat__mid">
        <span className="pm-stat__label">{label}</span>
        <div className="pm-stat__bar">
          <i className="pm-stat__bar-home" style={{ width: `${Math.max(2, h)}%` }} />
          <i className="pm-stat__bar-away" style={{ width: `${Math.max(2, a)}%` }} />
        </div>
      </div>
      <div className={`pm-stat__val pm-stat__val--away ${highlight === 'away' ? 'is-strong' : ''}`}>
        {userSide === 'away' && <i className="pm-stat__you">我方</i>}
        <span className="num">{away}</span>
      </div>
    </div>
  );
}

function RatingColumn({
  side,
  club,
  result,
  players,
  userSide,
  isUser,
}: {
  side: TeamSide;
  club: { id: string; name: string; shortName: string; colors: any; pattern: any; emblemChar: string; code: string };
  result: MatchResult;
  players: Record<string, Player>;
  userSide: TeamSide;
  isUser: boolean;
}) {
  const entries = Object.entries(result.minutes[side] ?? {})
    .map(([id, minutes]) => ({ player: players[id], minutes, rating: result.ratings[side]?.[id] ?? 6.2 }))
    .filter((e) => e.player && e.minutes > 0)
    .sort((a, b) => b.rating - a.rating || b.minutes - a.minutes);
  const scorerCount = new Map<string, number>();
  const assistCount = new Map<string, number>();
  for (const s of result.scorers ?? []) {
    if (s.team === side && !s.ownGoal) {
      scorerCount.set(s.playerId, (scorerCount.get(s.playerId) ?? 0) + 1);
      if (s.assistPlayerId) assistCount.set(s.assistPlayerId, (assistCount.get(s.assistPlayerId) ?? 0) + 1);
    }
  }
  return (
    <div className={`pm-ratings__col ${isUser ? 'is-user' : ''}`}>
      <div className="pm-ratings__head">
        <Crest club={club as any} size={26} />
        <div>
          <strong>{club.name}</strong>
          <span>{isUser ? '我的球队' : '对手'} · {entries.length} 人出场</span>
        </div>
        {isUser && <span className="chip chip--lime">我方</span>}
      </div>
      <div className="pm-ratings__list">
        {entries.map(({ player, minutes, rating }) => (
          <div key={player.id} className="pm-rating-row">
            <PlayerAvatar player={player} club={club as any} size={28} />
            <span className="pm-rating-row__num num">{player.number}</span>
            <div className="pm-rating-row__name">
              <strong>{player.name}</strong>
              <span>
                {POSITION_LABELS[player.position]} · {minutes}'
                {scorerCount.get(player.id) ? ` · ${scorerCount.get(player.id)} 球` : ''}
                {assistCount.get(player.id) ? ` · ${assistCount.get(player.id)} 助` : ''}
              </span>
            </div>
            <span className={`pm-rating-pill num rating-${ratingTone(rating)}`}>{formatRating(rating)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PostMatchScreen() {
  const world = useGameStore((s) => s.world);
  const setScreen = useGameStore((s) => s.setScreen);
  const goHub = useGameStore((s) => s.goHub);
  const setInboxSelected = useGameStore((s) => s.setInboxSelected);

  if (!world || !world.lastReport) {
    return (
      <div className="pm pm--empty">
        <Brand size="md" />
        <h1 className="display-cn">还没有可以查看的赛后报告。</h1>
        <button type="button" className="btn btn--primary" onClick={() => goHub('dashboard')}>
          返回俱乐部 <ArrowRight size={15} />
        </button>
      </div>
    );
  }

  const report = world.lastReport;
  const result = report.userResult;
  const fixture = world.fixtures.find((f) => f.id === result.fixtureId)!;
  const home = world.clubs[result.homeId];
  const away = world.clubs[result.awayId];
  const userClub = getUserClub(world);
  const userSide: TeamSide = fixture.homeId === world.userClubId ? 'home' : 'away';
  const oppSide: TeamSide = userSide === 'home' ? 'away' : 'home';
  const opp = userSide === 'home' ? away : home;
  const gf = userSide === 'home' ? result.homeGoals : result.awayGoals;
  const ga = userSide === 'home' ? result.awayGoals : result.homeGoals;
  const win = gf > ga;
  const draw = gf === ga;
  const verdict = win ? '胜利' : draw ? '平局' : '失利';
  const headline = win
    ? gf - ga >= 3
      ? '一场酣畅淋漓的胜利。'
      : gf - ga === 1
        ? '三分到手，心脏还在跳。'
        : '稳稳拿下三分。'
    : draw
      ? '一分入账，故事还没写完。'
      : ga - gf >= 3
        ? '这是一个需要尽快翻篇的夜晚。'
        : '差一点，但足球从不相信差一点。';
  const userStats = result.stats[userSide];
  const oppStats = result.stats[oppSide];
  const table = getTable(world);
  const userRow = table.find((r) => r.clubId === world.userClubId);
  const position = getUserPosition(world);
  const homeColor = home.colors.primary;
  const awayColor = away.colors.primary;
  const userScorers = (result.scorers ?? []).filter((s) => s.team === userSide);
  const oppScorers = (result.scorers ?? []).filter((s) => s.team === oppSide);
  const attendance = result.attendance;
  const isHome = userSide === 'home';
  const otherResults = report.otherResults;
  const training = report.training;
  const userCards = (result.cards ?? []).filter((c) => c.team === userSide);
  const oppCards = (result.cards ?? []).filter((c) => c.team === oppSide);

  // Man of the match across both sides.
  let mvp: { player: Player; rating: number; side: TeamSide } | null = null;
  for (const side of ['home', 'away'] as TeamSide[]) {
    for (const [id, rating] of Object.entries(result.ratings[side] ?? {})) {
      const p = world.players[id];
      if (p && (!mvp || rating > mvp.rating)) mvp = { player: p, rating, side };
    }
  }

  const homePct = userStats.possession;
  const awayPct = 100 - homePct;
  const sc = (side: TeamSide) => (side === 'home' ? result.stats.home : result.stats.away);
  const stHome = result.stats.home;
  const stAway = result.stats.away;
  const shotsTotal = stHome.shots + stAway.shots || 1;
  const cornersTotal = stHome.corners + stAway.corners || 1;
  const foulsTotal = stHome.fouls + stAway.fouls || 1;
  const xgTotal = stHome.xg + stAway.xg || 1;

  const openReportMail = () => {
    const id = report.newInboxIds.find((x) => world.inbox.find((m) => m.id === x && m.tag === 'match')) ?? report.newInboxIds[0];
    if (id) setInboxSelected(id);
    goHub('inbox');
  };

  return (
    <div className="pm">
      <div className="pm__bg" aria-hidden="true">
        <div className="pm__bg-glow" />
        <div className="pm__bg-lines" />
      </div>

      <header className="pm__nav">
        <div className="pm__nav-left">
          <button type="button" className="pm__back" onClick={() => goHub('dashboard')}>
            <ArrowLeft size={15} /> 返回俱乐部
          </button>
          <Brand size="sm" />
        </div>
        <div className="pm__nav-center">
          <span className="chip"><Trophy size={11} /> 第 {result.round + 1} 轮 · 赛后报告</span>
        </div>
        <div className="pm__nav-right">
          <button type="button" className="pm__nav-link" onClick={openReportMail}>
            <Inbox size={14} /> 查看战报邮件
          </button>
        </div>
      </header>

      <main className="pm__main">
        {/* Score hero */}
        <section className="pm-hero">
          <div className="pm-hero__bg" aria-hidden="true" />
          <div className="pm-hero__top">
            <div className="eyebrow eyebrow--lime">FULL TIME · 全场结束</div>
            <div className="pm-hero__meta">
              <span><CalendarDays size={12} /> {formatDate(fixture.date)}</span>
              <span><MapPin size={12} /> {home.stadium}</span>
              <span>观众 {attendance.toLocaleString('en-US')}</span>
            </div>
          </div>

          <div className="pm-hero__score">
            <div className={`pm-hero__team ${userSide === 'home' ? 'is-user' : ''}`}>
              <Crest club={home} size={82} />
              <div>
                <div className="pm-hero__team-role">{userSide === 'home' ? '主队 · 我的球队' : '主队'}</div>
                <h2 className="display-cn">{home.name}</h2>
                <span className="display">{home.englishName}</span>
              </div>
            </div>
            <div className="pm-hero__numbers">
              <div className="pm-hero__goals">
                <span className="num">{result.homeGoals}</span>
                <i className="display">:</i>
                <span className="num">{result.awayGoals}</span>
              </div>
              <div className={`pm-hero__verdict pm-hero__verdict--${win ? 'win' : draw ? 'draw' : 'loss'}`}>
                {win ? <Star size={12} fill="currentColor" /> : draw ? <Activity size={12} /> : <Shield size={12} />}
                {isHome ? '主场' : '客场'} · {verdict}
              </div>
            </div>
            <div className={`pm-hero__team pm-hero__team--away ${userSide === 'away' ? 'is-user' : ''}`}>
              <Crest club={away} size={82} />
              <div>
                <div className="pm-hero__team-role">{userSide === 'away' ? '客队 · 我的球队' : '客队'}</div>
                <h2 className="display-cn">{away.name}</h2>
                <span className="display">{away.englishName}</span>
              </div>
            </div>
          </div>

          <div className="pm-hero__scorers">
            <div className="pm-hero__scorers-col">
              {result.scorers
                .filter((s) => s.team === 'home')
                .map((s, i) => (
                  <span key={i} className="pm-hero__scorer">
                    <i className="num">{formatEventMinute(s)}</i> {s.playerName}
                    {s.penalty ? ' (点)' : ''}
                    {s.ownGoal ? ' (乌龙)' : ''}
                    {s.assistPlayerName ? <em>助攻 {s.assistPlayerName}</em> : null}
                  </span>
                ))}
              {!result.scorers.some((s) => s.team === 'home') && <span className="pm-hero__scorer faint">—</span>}
            </div>
            <div className="pm-hero__verdict-word display">{win ? 'WIN' : draw ? 'DRAW' : 'LOSS'}</div>
            <div className="pm-hero__scorers-col pm-hero__scorers-col--right">
              {result.scorers
                .filter((s) => s.team === 'away')
                .map((s, i) => (
                  <span key={i} className="pm-hero__scorer">
                    <i className="num">{formatEventMinute(s)}</i> {s.playerName}
                    {s.penalty ? ' (点)' : ''}
                    {s.ownGoal ? ' (乌龙)' : ''}
                    {s.assistPlayerName ? <em>助攻 {s.assistPlayerName}</em> : null}
                  </span>
                ))}
              {!result.scorers.some((s) => s.team === 'away') && <span className="pm-hero__scorer faint">—</span>}
            </div>
          </div>

          <div className="pm-hero__foot">
            <div className="pm-hero__headline">
              <span className="eyebrow eyebrow--plain">更衣室速评</span>
              <h3 className="display-cn">{headline}</h3>
              <p>
                {win
                  ? `我们在${isHome ? '主场' : '客场'}拿下${opp.name}，${userScorers.length ? `由 ${userScorers.map((s) => s.playerName).join('、')} 完成破门。` : '依靠整体防守锁定胜局。'}目前联赛排名第 ${position} 位。`
                  : draw
                    ? `与${opp.name}握手言和。${userScorers.length ? `${userScorers.map((s) => s.playerName).join('、')} 为我们取得进球。` : '双方都没能改写比分。'}目前联赛排名第 ${position} 位。`
                    : `不敌${opp.name}。${userScorers.length ? `${userScorers.map((s) => s.playerName).join('、')} 的进球没能带来分数。` : '进攻端没能找到答案。'}目前联赛排名第 ${position} 位，下一场必须给出回应。`}
              </p>
            </div>
            {mvp && (
              <div className="pm-mvp">
                <span className="eyebrow eyebrow--plain"><Award size={11} /> 本场最佳</span>
                <div className="pm-mvp__body">
                  <PlayerAvatar player={mvp.player} club={mvp.side === 'home' ? home : away} size={42} ring />
                  <div>
                    <strong>{mvp.player.name}</strong>
                    <span>{mvp.side === 'home' ? home.shortName : away.shortName} · {POSITION_LABELS[mvp.player.position]}</span>
                  </div>
                  <em className={`num rating-${ratingTone(mvp.rating)}`}>{formatRating(mvp.rating)}</em>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Stats + ratings */}
        <div className="pm__grid">
          <section className="pm-card">
            <div className="pm-card__head">
              <div>
                <span className="eyebrow eyebrow--plain"><Activity size={12} /> 技术统计 · MATCH STATS</span>
                <h3>比赛数据</h3>
              </div>
              <div className="pm-stats-legend">
                <span><i style={{ background: homeColor }} /> {home.shortName}</span>
                <span><i style={{ background: awayColor }} /> {away.shortName}</span>
              </div>
            </div>
            <div className="pm-stats">
              <StatRow label="控球率" home={`${stHome.possession}%`} away={`${stAway.possession}%`} homePct={stHome.possession} awayPct={stAway.possession} userSide={userSide} />
              <StatRow label="射门" home={stHome.shots} away={stAway.shots} homePct={(stHome.shots / shotsTotal) * 100} awayPct={(stAway.shots / shotsTotal) * 100} userSide={userSide} />
              <StatRow label="射正" home={stHome.shotsOnTarget} away={stAway.shotsOnTarget} homePct={(stHome.shotsOnTarget / (stHome.shotsOnTarget + stAway.shotsOnTarget || 1)) * 100} awayPct={(stAway.shotsOnTarget / (stHome.shotsOnTarget + stAway.shotsOnTarget || 1)) * 100} userSide={userSide} />
              <StatRow label="预期进球 xG" home={stHome.xg.toFixed(2)} away={stAway.xg.toFixed(2)} homePct={(stHome.xg / xgTotal) * 100} awayPct={(stAway.xg / xgTotal) * 100} userSide={userSide} />
              <StatRow label="传球成功率" home={pct(stHome.passesCompleted, stHome.passes)} away={pct(stAway.passesCompleted, stAway.passes)} homePct={(stHome.passesCompleted / (stHome.passesCompleted + stAway.passesCompleted || 1)) * 100} awayPct={(stAway.passesCompleted / (stHome.passesCompleted + stAway.passesCompleted || 1)) * 100} userSide={userSide} />
              <StatRow label="传球数" home={stHome.passes} away={stAway.passes} homePct={(stHome.passes / (stHome.passes + stAway.passes || 1)) * 100} awayPct={(stAway.passes / (stHome.passes + stAway.passes || 1)) * 100} userSide={userSide} />
              <StatRow label="抢断" home={stHome.tackles} away={stAway.tackles} homePct={(stHome.tackles / (stHome.tackles + stAway.tackles || 1)) * 100} awayPct={(stAway.tackles / (stHome.tackles + stAway.tackles || 1)) * 100} userSide={userSide} />
              <StatRow label="拦截" home={stHome.interceptions} away={stAway.interceptions} homePct={(stHome.interceptions / (stHome.interceptions + stAway.interceptions || 1)) * 100} awayPct={(stAway.interceptions / (stHome.interceptions + stAway.interceptions || 1)) * 100} userSide={userSide} />
              <StatRow label="犯规" home={stHome.fouls} away={stAway.fouls} homePct={(stHome.fouls / foulsTotal) * 100} awayPct={(stAway.fouls / foulsTotal) * 100} userSide={userSide} />
              <StatRow label="角球" home={stHome.corners} away={stAway.corners} homePct={(stHome.corners / cornersTotal) * 100} awayPct={(stAway.corners / cornersTotal) * 100} userSide={userSide} />
              <StatRow label="越位" home={stHome.offsides} away={stAway.offsides} homePct={(stHome.offsides / (stHome.offsides + stAway.offsides || 1)) * 100} awayPct={(stAway.offsides / (stHome.offsides + stAway.offsides || 1)) * 100} userSide={userSide} />
              <StatRow label="门将扑救" home={stHome.saves} away={stAway.saves} homePct={(stHome.saves / (stHome.saves + stAway.saves || 1)) * 100} awayPct={(stAway.saves / (stHome.saves + stAway.saves || 1)) * 100} userSide={userSide} />
              <StatRow label="黄牌" home={stHome.yellowCards} away={stAway.yellowCards} homePct={(stHome.yellowCards / (stHome.yellowCards + stAway.yellowCards || 1)) * 100} awayPct={(stAway.yellowCards / (stHome.yellowCards + stAway.yellowCards || 1)) * 100} userSide={userSide} />
              <StatRow label="红牌" home={stHome.redCards} away={stAway.redCards} homePct={(stHome.redCards / (stHome.redCards + stAway.redCards || 1)) * 100} awayPct={(stAway.redCards / (stHome.redCards + stAway.redCards || 1)) * 100} userSide={userSide} />
            </div>
            {(userCards.length > 0 || oppCards.length > 0) && (
              <div className="pm-cards">
                <span className="eyebrow eyebrow--plain">纪律记录</span>
                <div className="pm-cards__list">
                  {[...userCards, ...oppCards]
                    .sort((a, b) => a.minute - b.minute)
                    .map((c, i) => (
                      <span key={i} className={`pm-card-chip pm-card-chip--${c.color}`}>
                        <i /> {formatEventMinute(c)} {c.playerName}（{c.team === 'home' ? home.shortName : away.shortName}）
                      </span>
                    ))}
                </div>
              </div>
            )}
          </section>

          <section className="pm-card pm-card--ratings">
            <div className="pm-card__head">
              <div>
                <span className="eyebrow eyebrow--plain"><Star size={12} /> 球员评分 · PLAYER RATINGS</span>
                <h3>登场球员表现</h3>
              </div>
              <span className="faint pm-ratings__hint">评分范围 4.0 – 10.0</span>
            </div>
            <div className="pm-ratings">
              <RatingColumn side="home" club={home} result={result} players={world.players} userSide={userSide} isUser={userSide === 'home'} />
              <RatingColumn side="away" club={away} result={result} players={world.players} userSide={userSide} isUser={userSide === 'away'} />
            </div>
          </section>
        </div>

        {/* Other results + table + training */}
        <div className="pm__grid pm__grid--bottom">
          <section className="pm-card">
            <div className="pm-card__head">
              <div>
                <span className="eyebrow eyebrow--plain"><Trophy size={12} /> 本轮其他赛果</span>
                <h3>第 {result.round + 1} 轮速览</h3>
              </div>
              <button type="button" className="pm-link" onClick={() => goHub('league')}>
                完整积分榜 <ChevronRight size={14} />
              </button>
            </div>
            <div className="pm-other">
              {otherResults.map(({ fixtureId, result: r }) => {
                const f = world.fixtures.find((x) => x.id === fixtureId);
                if (!f) return null;
                const h = world.clubs[r.homeId];
                const a = world.clubs[r.awayId];
                return (
                  <div key={fixtureId} className="pm-other__row">
                    <span className="pm-other__date">{formatDate(f.date).replace(/^\d+年/, '')}</span>
                    <div className="pm-other__team pm-other__team--home">
                      <span>{h.shortName}</span>
                      <Crest club={h} size={20} />
                    </div>
                    <strong className="pm-other__score num">{r.homeGoals} - {r.awayGoals}</strong>
                    <div className="pm-other__team pm-other__team--away">
                      <Crest club={a} size={20} />
                      <span>{a.shortName}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="pm-mini-table">
              <div className="pm-mini-table__head">
                <span>#</span>
                <span>俱乐部</span>
                <span className="center">场</span>
                <span className="center">净胜</span>
                <span className="center">分</span>
                <span>近况</span>
              </div>
              {table.slice(0, 5).map((row) => {
                const c = world.clubs[row.clubId];
                return (
                  <button key={row.clubId} type="button" className={`pm-mini-table__row ${row.clubId === world.userClubId ? 'is-mine' : ''}`} onClick={() => goHub('league')}>
                    <span className="num">{row.position}</span>
                    <span className="pm-mini-table__club"><Crest club={c} size={18} /> {c.name}</span>
                    <span className="center num">{row.played}</span>
                    <span className="center num">{row.gd > 0 ? `+${row.gd}` : row.gd}</span>
                    <span className="center num pm-mini-table__pts">{row.points}</span>
                    <span><FormDots form={row.form} /></span>
                  </button>
                );
              })}
              {userRow && userRow.position > 5 && (
                <button type="button" className="pm-mini-table__row is-mine" onClick={() => goHub('league')}>
                  <span className="num">{userRow.position}</span>
                  <span className="pm-mini-table__club"><Crest club={userClub} size={18} /> {userClub.name}</span>
                  <span className="center num">{userRow.played}</span>
                  <span className="center num">{userRow.gd > 0 ? `+${userRow.gd}` : userRow.gd}</span>
                  <span className="center num pm-mini-table__pts">{userRow.points}</span>
                  <span><FormDots form={userRow.form} /></span>
                </button>
              )}
            </div>
          </section>

          <div className="pm__side">
            <section className="pm-card">
              <div className="pm-card__head">
                <div>
                  <span className="eyebrow eyebrow--plain"><Dumbbell size={12} /> 训练周报 · TRAINING</span>
                  <h3>{TRAINING_FOCUS_LABELS[training.focus]} · {TRAINING_INTENSITY_LABELS[training.intensity]}</h3>
                </div>
                <button type="button" className="pm-link" onClick={() => goHub('training')}>
                  调整 <ChevronRight size={14} />
                </button>
              </div>
              <p className="pm-training__summary">{training.summary}</p>
              <div className="pm-training__grid">
                <div>
                  <span className="eyebrow eyebrow--plain"><TrendingUp size={11} /> 能力提升</span>
                  {training.improvements.length ? (
                    <div className="pm-training__chips">
                      {training.improvements.slice(0, 5).map((im, i) => (
                        <span key={i} className="pm-training__chip">
                          {im.playerName} <i>{im.from}→{im.to}</i>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="faint pm-training__none">本周暂无能力突破</span>
                  )}
                </div>
                {training.knocks.length > 0 && (
                  <div>
                    <span className="eyebrow eyebrow--plain"><Target size={11} /> 训练伤情</span>
                    <div className="pm-training__chips">
                      {training.knocks.map((k, i) => (
                        <span key={i} className="pm-training__chip pm-training__chip--warn">
                          {k.playerName} <i>伤缺 {k.weeks} 周</i>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>

            <section className="pm-card pm-card--next">
              {report.seasonEnded ? (
                <>
                  <span className="eyebrow eyebrow--lime"><Trophy size={12} /> 赛季结束</span>
                  <h3 className="display-cn">22 轮联赛全部结束。</h3>
                  <p>董事会正在等待你的赛季总结。去看看吧，这个赛季你交出了怎样的答卷。</p>
                  <button type="button" className="btn btn--primary" onClick={() => setScreen('season-end')}>
                    查看赛季总结 <ArrowRight size={15} />
                  </button>
                </>
              ) : (
                <>
                  <span className="eyebrow eyebrow--lime"><CalendarDays size={12} /> 下一轮</span>
                  <h3 className="display-cn">收拾心情，继续上路。</h3>
                  <p>
                    目前联赛第 {position} 名，赛季目标：{userClub.expectationLabel}。回到俱乐部复盘，准备下一场比赛。
                  </p>
                  <div className="pm-card--next__actions">
                    <button type="button" className="btn btn--primary" onClick={() => goHub('dashboard')}>
                      返回俱乐部 <ArrowRight size={15} />
                    </button>
                    <button type="button" className="btn btn--ghost" onClick={() => goHub('tactics')}>
                      调整战术
                    </button>
                  </div>
                </>
              )}
            </section>
          </div>
        </div>

        <div className="pm__footer">
          <button type="button" className="btn btn--ghost" onClick={openReportMail}>
            <Inbox size={14} /> 查看完整战报与邮件
          </button>
          <span className="faint">赛后数据已同步至球员档案、积分榜与训练报告。</span>
        </div>
      </main>
    </div>
  );
}

export default PostMatchScreen;
