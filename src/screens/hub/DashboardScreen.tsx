import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  Dumbbell,
  Flame,
  Heart,
  Inbox,
  MapPin,
  Shield,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import { Crest } from '../../components/ui/Crest';
import { FormDots } from '../../components/ui/FormDots';
import { PlayerAvatar } from '../../components/ui/PlayerAvatar';
import {
  TRAINING_FOCUS_LABELS,
  TRAINING_INTENSITY_LABELS,
} from '../../game/constants';
import {
  formatDate,
  formatMoney,
  formatRating,
  formatWeekday,
  formLabel,
  moraleLabel,
} from '../../game/format';
import { useGameStore } from '../../game/store';
import {
  getBoardStatus,
  getFanStatus,
  getRecentForm,
  getSeasonProgress,
  getSortedInbox,
  getSquadStatus,
  getTable,
  getTopScorers,
  getTotalRounds,
  getUserClub,
  getUserNextFixture,
  getUserPosition,
  getUserSquad,
  getWageBill,
  getWageSpace,
} from '../../game/selectors';
import './DashboardScreen.css';

function daysUntil(fromIso: string, toIso: string): number {
  const a = Date.UTC(...(fromIso.split('-').map(Number) as [number, number, number]));
  const b = Date.UTC(...(toIso.split('-').map(Number) as [number, number, number]));
  return Math.max(0, Math.round((b - a) / 86400000));
}

export function DashboardScreen() {
  const world = useGameStore((s) => s.world);
  const setHubTab = useGameStore((s) => s.setHubTab);
  const goMatchday = useGameStore((s) => s.goMatchday);
  const setInboxSelected = useGameStore((s) => s.setInboxSelected);
  const selectPlayer = useGameStore((s) => s.selectPlayer);

  if (!world) return null;
  const club = getUserClub(world);
  const squad = getUserSquad(world);
  const next = getUserNextFixture(world);
  const league = getTable(world);
  const userRow = league.find((r) => r.clubId === club.id) ?? league[league.length - 1];
  const position = getUserPosition(world);
  const totalRounds = getTotalRounds(world);
  const progress = getSeasonProgress(world);
  const seasonOver = world.currentRound >= totalRounds;
  const opp = next ? world.clubs[next.homeId === club.id ? next.awayId : next.homeId] : undefined;
  const isHome = next ? next.homeId === club.id : true;
  const recent = world.fixtures
    .filter((f) => f.result && (f.homeId === club.id || f.awayId === club.id))
    .sort((a, b) => b.round - a.round)
    .slice(0, 3);
  const myForm = getRecentForm(world, club.id, 5);
  const oppForm = opp ? getRecentForm(world, opp.id, 5) : [];
  const oppSquad = opp ? Object.values(world.players).filter((p) => p.clubId === opp.id) : [];
  const oppStars = [...oppSquad].sort((a, b) => b.ovr - a.ovr).slice(0, 2);
  const mySquadSorted = [...squad].sort((a, b) => b.ovr - a.ovr);
  const topScorerEntry = getTopScorers(world, 30).find((e) => e.player.clubId === club.id);
  const topScorer =
    topScorerEntry?.player ??
    [...squad].sort((a, b) => b.seasonStats.goals - a.seasonStats.goals || b.seasonStats.ratingSum / Math.max(1, b.seasonStats.apps) - a.seasonStats.ratingSum / Math.max(1, a.seasonStats.apps) || b.ovr - a.ovr)[0];
  const status = getSquadStatus(world);
  const board = getBoardStatus(club.boardConfidence);
  const fan = getFanStatus(club.fanMood);
  const inbox = getSortedInbox(world).slice(0, 3);
  const unread = world.inbox.filter((m) => !m.read).length;
  const avgForm = squad.length ? squad.reduce((s, p) => s + p.form, 0) / squad.length : 0;
  const avgMorale = squad.length ? squad.reduce((s, p) => s + p.morale, 0) / squad.length : 0;
  const avgFitness = squad.length ? squad.reduce((s, p) => s + p.fitness, 0) / squad.length : 0;
  const wageBill = getWageBill(world, club.id);
  const wageSpace = getWageSpace(world, club.id);
  const days = next ? daysUntil(world.currentDate, next.date) : 0;
  const myStrength = mySquadSorted.slice(0, 11).reduce((s, p) => s + p.ovr, 0) / Math.max(1, Math.min(11, mySquadSorted.length));
  const oppStrength = oppStars.length && oppSquad.length ? [...oppSquad].sort((a, b) => b.ovr - a.ovr).slice(0, 11).reduce((s, p) => s + p.ovr, 0) / Math.min(11, oppSquad.length) : 0;

  const openInbox = (id: string) => {
    setInboxSelected(id);
    setHubTab('inbox');
  };

  return (
    <div className="dash">
      <div className="dash__hello">
        <div>
          <div className="eyebrow eyebrow--lime">THE TOUCHLINE · {world.seasonLabel}</div>
          <h1 className="dash__greeting display-cn">
            下午好，{world.managerName}。
          </h1>
          <p className="dash__hello-sub">
            {seasonOver
              ? '本赛季已经结束，去看看董事会如何评价这个赛季。'
              : next
                ? `下一场是${isHome ? '主场' : '客场'}对阵${opp?.name ?? '对手'}，${days === 0 ? '就在今天' : days === 1 ? '就在明天' : `还有 ${days} 天`}。${position <= 4 ? '保持专注，我们在正确的位置上。' : '更衣室需要你的一点火花。'}`
                : '新赛季的赛程即将公布。'}
          </p>
        </div>
        <div className="dash__hello-right">
          <div className="dash__date">
            <CalendarDays size={14} />
            <div>
              <strong>{formatDate(world.currentDate)}</strong>
              <span>{formatWeekday(world.currentDate)} · {world.seasonLabel}</span>
            </div>
          </div>
          <div className="dash__progress">
            <div className="dash__progress-head">
              <span>赛季进度</span>
              <span className="num">{progress.round} / {progress.total} 轮</span>
            </div>
            <div className="dash__progress-bar">
              <i style={{ width: `${Math.max(2, progress.pct * 100)}%` }} />
            </div>
          </div>
        </div>
      </div>

      {/* Next match hero */}
      {next && opp ? (
        <section className="dash-hero" aria-label="下一场比赛">
          <div className="dash-hero__noise" aria-hidden="true" />
          <div className="dash-hero__pitch" aria-hidden="true" />
          <div className="dash-hero__top">
            <div className="dash-hero__tags">
              <span className="chip chip--lime"><Flame size={11} /> NEXT FIXTURE</span>
              <span className="chip">第 {next.round + 1} 轮 · 华夏超级联赛</span>
              <span className="chip">{isHome ? '主场' : '客场'}</span>
            </div>
            <div className="dash-hero__when">
              <span className="num">{formatDate(next.date)}</span>
              <span>{formatWeekday(next.date)} · 19:35</span>
            </div>
          </div>

          <div className="dash-hero__body">
            <div className="dash-hero__teams">
              <button type="button" className="dash-hero__team dash-hero__team--mine" onClick={() => setHubTab('squad')}>
                <Crest club={club} size={74} />
                <div className="dash-hero__team-info">
                  <span className="dash-hero__team-role">{isHome ? '主队' : '客队'} · 我的球队</span>
                  <strong className="display-cn">{club.name}</strong>
                  <span className="dash-hero__team-en display">{club.englishName}</span>
                </div>
              </button>
              <div className="dash-hero__vs">
                <span className="dash-hero__vs-text display">VS</span>
                <span className="dash-hero__vs-time num">19:35</span>
                <span className="dash-hero__venue"><MapPin size={11} /> {club.stadium}</span>
              </div>
              <button
                type="button"
                className="dash-hero__team dash-hero__team--opp"
                onClick={() => {
                  const p = [...oppSquad].sort((a, b) => b.ovr - a.ovr)[0];
                  if (p) selectPlayer(p.id);
                }}
              >
                <Crest club={opp} size={74} />
                <div className="dash-hero__team-info">
                  <span className="dash-hero__team-role">{isHome ? '客队' : '主队'} · 对手</span>
                  <strong className="display-cn">{opp.name}</strong>
                  <span className="dash-hero__team-en display">{opp.englishName}</span>
                </div>
              </button>
            </div>

            <div className="dash-hero__side">
              <div className="dash-hero__form-row">
                <div>
                  <span className="eyebrow eyebrow--plain">我方近况</span>
                  <FormDots form={myForm} size="md" />
                </div>
                <div>
                  <span className="eyebrow eyebrow--plain">对手近况</span>
                  <FormDots form={oppForm} size="md" emptyLabel="暂无" />
                </div>
              </div>
              <div className="dash-hero__compare">
                <div className="dash-hero__compare-head">
                  <span>阵容实力对比</span>
                  <span className="num">{myStrength.toFixed(0)} <i>vs</i> {oppStrength.toFixed(0)}</span>
                </div>
                <div className="dash-hero__compare-bar">
                  <i style={{ width: `${Math.min(86, Math.max(14, (myStrength / (myStrength + oppStrength || 1)) * 100))}%` }} />
                </div>
                <div className="dash-hero__compare-names">
                  <span>{club.shortName}</span>
                  <span>{opp.shortName}</span>
                </div>
              </div>
              <div className="dash-hero__actions">
                <button type="button" className="btn btn--primary" onClick={goMatchday}>
                  进入比赛日 <ArrowRight size={16} />
                </button>
                <button type="button" className="btn btn--ghost" onClick={() => setHubTab('tactics')}>
                  <ClipboardList size={14} /> 调整战术
                </button>
              </div>
              <div className="dash-hero__hint">
                <Sparkles size={12} /> 对手关键球员：{oppStars.map((p) => `${p.name}（${p.position} ${p.ovr}）`).join('、') || '暂无'}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="dash-hero dash-hero--done">
          <div className="dash-hero__top">
            <div className="dash-hero__tags">
              <span className="chip chip--gold"><Trophy size={11} /> SEASON COMPLETE</span>
              <span className="chip">{world.seasonLabel}</span>
            </div>
          </div>
          <div className="dash-hero__done-body">
            <div>
              <h2 className="display-cn">赛季结束，尘埃落定。</h2>
              <p>22 轮联赛已经全部结束。董事会正在等待你的赛季总结。</p>
            </div>
            <button type="button" className="btn btn--primary" onClick={() => useGameStore.getState().setScreen('season-end')}>
              查看赛季总结 <ArrowRight size={16} />
            </button>
          </div>
        </section>
      )}

      {/* KPI row */}
      <section className="dash-kpis">
        <button type="button" className="dash-kpi" onClick={() => setHubTab('league')}>
          <div className="dash-kpi__head">
            <span className="eyebrow eyebrow--plain"><Trophy size={12} /> 联赛排名</span>
            <ChevronRight size={14} className="dash-kpi__arrow" />
          </div>
          <div className="dash-kpi__value">
            <strong className="num">{position}</strong>
            <span className="dash-kpi__unit">/ {Object.keys(world.clubs).length}</span>
            <span className="dash-kpi__delta">{userRow.points} 分</span>
          </div>
          <div className="dash-kpi__foot">
            <span>{userRow.won} 胜 {userRow.drawn} 平 {userRow.lost} 负</span>
            <span className="dash-kpi__target">目标：{club.expectationLabel}</span>
          </div>
        </button>

        <button type="button" className="dash-kpi" onClick={() => setHubTab('squad')}>
          <div className="dash-kpi__head">
            <span className="eyebrow eyebrow--plain"><Activity size={12} /> 更衣室状态</span>
            <ChevronRight size={14} className="dash-kpi__arrow" />
          </div>
          <div className="dash-kpi__value">
            <strong className="num">{avgForm.toFixed(0)}</strong>
            <span className="dash-kpi__unit">平均状态</span>
            <span className="dash-kpi__delta">{formLabel(avgForm).label}</span>
          </div>
          <div className="dash-kpi__foot">
            <span>士气 {moraleLabel(avgMorale).label} · 体能 {avgFitness.toFixed(0)}</span>
            <span className="dash-kpi__target">{status.injured.length + status.suspended.length} 人缺阵</span>
          </div>
        </button>

        <button type="button" className="dash-kpi" onClick={() => setHubTab('transfers')}>
          <div className="dash-kpi__head">
            <span className="eyebrow eyebrow--plain"><CircleDollarSign size={12} /> 转会预算</span>
            <ChevronRight size={14} className="dash-kpi__arrow" />
          </div>
          <div className="dash-kpi__value">
            <strong className="num">{formatMoney(club.budget)}</strong>
            <span className="dash-kpi__delta">可用</span>
          </div>
          <div className="dash-kpi__foot">
            <span>薪资 {formatMoney(wageBill)} / {formatMoney(club.wageBudget)}</span>
            <span className="dash-kpi__target">空间 {formatMoney(wageSpace)}</span>
          </div>
        </button>

        <button type="button" className="dash-kpi" onClick={() => setHubTab('training')}>
          <div className="dash-kpi__head">
            <span className="eyebrow eyebrow--plain"><Dumbbell size={12} /> 本周训练</span>
            <ChevronRight size={14} className="dash-kpi__arrow" />
          </div>
          <div className="dash-kpi__value">
            <strong className="dash-kpi__value-cn">{TRAINING_FOCUS_LABELS[world.training.focus]}</strong>
            <span className="dash-kpi__delta">{TRAINING_INTENSITY_LABELS[world.training.intensity]}</span>
          </div>
          <div className="dash-kpi__foot">
            <span>{status.tired.length} 名球员体能偏低</span>
            <span className="dash-kpi__target">点击调整</span>
          </div>
        </button>
      </section>

      {/* Main grid */}
      <section className="dash-grid">
        <div className="dash-col">
          <div className="panel dash-panel">
            <div className="dash-panel__head">
              <div>
                <span className="eyebrow eyebrow--plain"><Trophy size={12} /> 联赛形势</span>
                <h3>积分榜</h3>
              </div>
              <button type="button" className="dash-link" onClick={() => setHubTab('league')}>
                完整积分榜 <ArrowUpRight size={13} />
              </button>
            </div>
            <div className="dash-table">
              <div className="dash-table__head">
                <span>#</span>
                <span>俱乐部</span>
                <span className="center">场</span>
                <span className="center">净胜</span>
                <span className="center">分</span>
                <span>近况</span>
              </div>
              {league.slice(0, 6).map((row) => {
                const c = world.clubs[row.clubId];
                const mine = row.clubId === club.id;
                return (
                  <button
                    key={row.clubId}
                    type="button"
                    className={`dash-table__row ${mine ? 'is-mine' : ''}`}
                    onClick={() => setHubTab('league')}
                  >
                    <span className="dash-table__pos num">{row.position}</span>
                    <span className="dash-table__club">
                      <Crest club={c} size={21} />
                      <span>{c.name}</span>
                      {mine && <em>我的球队</em>}
                    </span>
                    <span className="center num">{row.played}</span>
                    <span className="center num">{row.gd > 0 ? `+${row.gd}` : row.gd}</span>
                    <span className="center num dash-table__pts">{row.points}</span>
                    <span><FormDots form={row.form} /></span>
                  </button>
                );
              })}
              {position > 6 && (
                <>
                  <div className="dash-table__ellipsis">···</div>
                  {[userRow].map((row) => {
                    const c = world.clubs[row.clubId];
                    return (
                      <button key={row.clubId} type="button" className="dash-table__row is-mine" onClick={() => setHubTab('league')}>
                        <span className="dash-table__pos num">{row.position}</span>
                        <span className="dash-table__club">
                          <Crest club={c} size={21} />
                          <span>{c.name}</span>
                          <em>我的球队</em>
                        </span>
                        <span className="center num">{row.played}</span>
                        <span className="center num">{row.gd > 0 ? `+${row.gd}` : row.gd}</span>
                        <span className="center num dash-table__pts">{row.points}</span>
                        <span><FormDots form={row.form} /></span>
                      </button>
                    );
                  })}
                </>
              )}
            </div>
            <div className="dash-panel__foot">
              <span className="faint">目标：{club.expectationLabel} · 第 {club.targetRank} 名</span>
              <span className={`dash-zone-tag ${position <= 4 ? 'is-good' : position >= 11 ? 'is-bad' : ''}`}>
                {position <= 4 ? '亚冠区' : position >= 11 ? '保级区' : '中游'}
              </span>
            </div>
          </div>

          <div className="panel dash-panel">
            <div className="dash-panel__head">
              <div>
                <span className="eyebrow eyebrow--plain"><CalendarDays size={12} /> 最近战报</span>
                <h3>我们的轨迹</h3>
              </div>
              <button type="button" className="dash-link" onClick={() => setHubTab('fixtures')}>
                全部赛程 <ArrowUpRight size={13} />
              </button>
            </div>
            {recent.length ? (
              <div className="dash-results">
                {recent.map((f) => {
                  const r = f.result!;
                  const home = world.clubs[f.homeId];
                  const away = world.clubs[f.awayId];
                  const myGoals = f.homeId === club.id ? r.homeGoals : r.awayGoals;
                  const oppGoals = f.homeId === club.id ? r.awayGoals : r.homeGoals;
                  const res = myGoals > oppGoals ? 'W' : myGoals === oppGoals ? 'D' : 'L';
                  return (
                    <div key={f.id} className="dash-result">
                      <span className={`dash-result__badge dash-result__badge--${res}`}>{res === 'W' ? '胜' : res === 'D' ? '平' : '负'}</span>
                      <div className="dash-result__teams">
                        <Crest club={home} size={20} />
                        <span className={f.homeId === club.id ? 'is-mine' : ''}>{home.shortName}</span>
                        <strong className="num">{r.homeGoals} - {r.awayGoals}</strong>
                        <span className={f.awayId === club.id ? 'is-mine' : ''}>{away.shortName}</span>
                        <Crest club={away} size={20} />
                      </div>
                      <div className="dash-result__meta">
                        <span>第 {f.round + 1} 轮</span>
                        <span>{formatDate(f.date)}</span>
                      </div>
                      <button type="button" className="dash-result__link" onClick={() => setHubTab('fixtures')} aria-label="查看赛程">
                        <ArrowUpRight size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="dash-empty">
                <CalendarDays size={22} />
                <div>
                  <strong>赛季尚未开打</strong>
                  <span>第一轮比赛结束后，这里会出现你的近期战报。</span>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="dash-col">
          <div className="panel dash-panel">
            <div className="dash-panel__head">
              <div>
                <span className="eyebrow eyebrow--plain"><Shield size={12} /> 俱乐部脉搏</span>
                <h3>董事会与看台</h3>
              </div>
              <span className="dash-panel__icon"><Heart size={16} /></span>
            </div>
            <div className="dash-pulse">
              <div className="dash-pulse__item">
                <div className="dash-pulse__row">
                  <span>董事会信心</span>
                  <strong data-tone={board.tone}>{board.label} <i className="num">{Math.round(club.boardConfidence)}</i></strong>
                </div>
                <div className="dash-pulse__bar"><i style={{ width: `${club.boardConfidence}%` }} data-tone={board.tone} /></div>
              </div>
              <div className="dash-pulse__item">
                <div className="dash-pulse__row">
                  <span>球迷情绪</span>
                  <strong data-tone={fan.tone}>{fan.label} <i className="num">{Math.round(club.fanMood)}</i></strong>
                </div>
                <div className="dash-pulse__bar"><i style={{ width: `${club.fanMood}%` }} data-tone={fan.tone} /></div>
              </div>
              <div className="dash-pulse__meta">
                <span><Target size={12} /> {club.expectationLabel}</span>
                <span><Users size={12} /> {club.capacity.toLocaleString('en-US')} 座 · {club.stadium}</span>
              </div>
            </div>
          </div>

          <div className="panel dash-panel">
            <div className="dash-panel__head">
              <div>
                <span className="eyebrow eyebrow--plain"><Star size={12} /> 关键先生</span>
                <h3>队内焦点</h3>
              </div>
              <button type="button" className="dash-link" onClick={() => setHubTab('squad')}>
                球队 <ArrowUpRight size={13} />
              </button>
            </div>
            {topScorer ? (
              <button type="button" className="dash-star" onClick={() => selectPlayer(topScorer.id)}>
                <PlayerAvatar player={topScorer} club={club} size={52} ring />
                <div className="dash-star__info">
                  <div className="dash-star__name">{topScorer.name}</div>
                  <div className="dash-star__meta">
                    {topScorer.position} · {topScorer.age} 岁 · 能力值 <strong className="num">{topScorer.ovr}</strong>
                  </div>
                  <div className="dash-star__stat">
                    {topScorer.seasonStats.goals > 0 ? (
                      <>
                        <Flame size={12} /> 本赛季 {topScorer.seasonStats.goals} 球 {topScorer.seasonStats.assists} 助攻 · 场均{' '}
                        {topScorer.seasonStats.apps ? formatRating(topScorer.seasonStats.ratingSum / topScorer.seasonStats.apps) : '—'}
                      </>
                    ) : (
                      <>
                        <TrendingUp size={12} /> 队内能力值第一 · 等待赛季首球
                      </>
                    )}
                  </div>
                </div>
                <ChevronRight size={16} className="dash-star__arrow" />
              </button>
            ) : null}
            <div className="dash-squad-status">
              <div>
                <span className="dash-squad-status__k">可用</span>
                <strong className="num">{status.available}</strong>
                <span>/ {status.total}</span>
              </div>
              <div>
                <span className="dash-squad-status__k">伤缺</span>
                <strong className="num" data-warn={status.injured.length > 0 ? 'true' : undefined}>{status.injured.length}</strong>
              </div>
              <div>
                <span className="dash-squad-status__k">停赛</span>
                <strong className="num" data-warn={status.suspended.length > 0 ? 'true' : undefined}>{status.suspended.length}</strong>
              </div>
              <div>
                <span className="dash-squad-status__k">疲劳</span>
                <strong className="num" data-warn={status.tired.length > 0 ? 'true' : undefined}>{status.tired.length}</strong>
              </div>
            </div>
            {(status.injured.length > 0 || status.suspended.length > 0) && (
              <div className="dash-absences">
                <AlertTriangle size={13} />
                <div>
                  {status.injured.map((p) => `${p.name}（伤 ${p.injuryWeeks} 周）`).join('、')}
                  {status.injured.length > 0 && status.suspended.length > 0 ? '；' : ''}
                  {status.suspended.map((p) => `${p.name}（停赛 ${p.suspension} 场）`).join('、')}
                </div>
              </div>
            )}
          </div>

          <div className="panel dash-panel">
            <div className="dash-panel__head">
              <div>
                <span className="eyebrow eyebrow--plain"><Inbox size={12} /> 收件箱</span>
                <h3>最新来信</h3>
              </div>
              <button type="button" className="dash-link" onClick={() => setHubTab('inbox')}>
                全部 {unread > 0 ? `(${unread})` : ''} <ArrowUpRight size={13} />
              </button>
            </div>
            {inbox.length ? (
              <div className="dash-inbox">
                {inbox.map((m) => (
                  <button key={m.id} type="button" className={`dash-inbox__row ${!m.read ? 'is-unread' : ''}`} onClick={() => openInbox(m.id)}>
                    <span className="dash-inbox__dot" />
                    <div className="dash-inbox__body">
                      <div className="dash-inbox__subject">{m.subject}</div>
                      <div className="dash-inbox__meta">{m.from} · {m.fromRole}</div>
                    </div>
                    {!m.read && <span className="dash-inbox__new">NEW</span>}
                  </button>
                ))}
              </div>
            ) : (
              <div className="dash-empty">
                <Inbox size={22} />
                <div>
                  <strong>收件箱是空的</strong>
                  <span>比赛日之后，这里会收到战报与董事会来信。</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

export default DashboardScreen;
