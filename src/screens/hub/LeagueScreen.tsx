import { useState, type ReactNode } from 'react';
import {
  Activity,
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Flame,
  Info,
  SearchX,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { Crest } from '../../components/ui/Crest';
import { FormDots } from '../../components/ui/FormDots';
import { PageHeader } from '../../components/ui/PageHeader';
import { PlayerAvatar } from '../../components/ui/PlayerAvatar';
import {
  formatDateShort,
  formatRating,
  formatWeekday,
  ratingTone,
} from '../../game/format';
import {
  getFixturesByRound,
  getSeasonProgress,
  getTable,
  getTopAssists,
  getTopRatings,
  getTopScorers,
  getTotalRounds,
  getUserClub,
  roundLabel,
} from '../../game/selectors';
import { useGameStore } from '../../game/store';
import type { Club, Player } from '../../game/types';
import { EmptyState, Meter, PanelHead, StatStrip } from './PageBits';
import './hub-pages.css';

interface LeaderRow {
  rank: number;
  player: Player;
  club?: Club;
  meta: string;
  value: string;
  unit: string;
  tone: 'gold' | 'lime' | 'ink' | 'coral';
  isUser: boolean;
}

function LeaderBoard({
  title,
  en,
  icon,
  rows,
  emptyHint,
  onPick,
}: {
  title: string;
  en: string;
  icon: ReactNode;
  rows: LeaderRow[];
  emptyHint: string;
  onPick: (id: string) => void;
}) {
  return (
    <section className="hp-panel lg-board" aria-label={title}>
      <div className="lg-board__head">
        <div className="lg-board__titles">
          <span className="lg-board__icon">{icon}</span>
          <div>
            <div className="eyebrow eyebrow--plain lg-board__eyebrow">{en}</div>
            <h3 className="display-cn lg-board__title">{title}</h3>
          </div>
        </div>
        <span className="lg-board__top">TOP 8</span>
      </div>
      {rows.length === 0 ? (
        <EmptyState compact icon={<SearchX size={18} />} title="暂无榜单数据" hint={emptyHint} />
      ) : (
        <div className="lg-board__list">
          {rows.map((row) => (
            <button
              key={row.player.id}
              type="button"
              className={`lg-board-row${row.isUser ? ' is-user' : ''}`}
              onClick={() => onPick(row.player.id)}
              aria-label={`查看 ${row.player.name} 的球员档案`}
            >
              <span className={`lg-board-row__rank num${row.rank <= 3 ? ' is-top' : ''}`}>
                {String(row.rank).padStart(2, '0')}
              </span>
              <PlayerAvatar player={row.player} club={row.club} size={28} />
              <span className="lg-board-row__text">
                <strong>
                  {row.player.name}
                  {row.isUser && <i className="lg-board-row__you" title="你的球员" />}
                </strong>
                <span>{row.meta}</span>
              </span>
              <span className={`lg-board-row__val num lg-board-row__val--${row.tone}`}>
                {row.value}
                <small>{row.unit}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function LeagueScreen() {
  const world = useGameStore((s) => s.world);
  const selectPlayer = useGameStore((s) => s.selectPlayer);
  const setHubTab = useGameStore((s) => s.setHubTab);
  const [resultsRound, setResultsRound] = useState<number | null>(null);

  if (!world) return null;
  const club = getUserClub(world);
  const table = getTable(world);
  const userRow = table.find((r) => r.clubId === club.id) ?? table[table.length - 1];
  const total = getTotalRounds(world);
  const progress = getSeasonProgress(world);
  const playedRounds = Array.from(
    new Set(world.fixtures.filter((f) => f.result).map((f) => f.round)),
  ).sort((a, b) => a - b);
  const playedCount = playedRounds.length;
  const early = playedCount === 0;
  const latestPlayed = playedRounds.length ? playedRounds[playedRounds.length - 1] : null;
  const activeRound =
    resultsRound !== null && playedRounds.includes(resultsRound) ? resultsRound : latestPlayed;
  const activeFixtures = activeRound !== null ? getFixturesByRound(world, activeRound) : [];
  const activeIdx = activeRound !== null ? playedRounds.indexOf(activeRound) : -1;
  const resultsDate = activeFixtures[0]?.date;

  const position = userRow?.position ?? table.length;
  const target = club.targetRank;
  const inTarget = position <= target;
  const rankTone = early ? 'plain' : position <= 4 ? 'lime' : position >= 11 ? 'coral' : 'plain';
  const gdTone: 'lime' | 'coral' | 'plain' = userRow.gd > 0 ? 'lime' : userRow.gd < 0 ? 'coral' : 'plain';

  const topScorers = getTopScorers(world, 8);
  const topAssists = getTopAssists(world, 8);
  const topRatings = getTopRatings(world, 8);

  const scorerRows: LeaderRow[] = topScorers.map((e, i) => ({
    rank: i + 1,
    player: e.player,
    club: e.club,
    meta: `${e.club?.shortName ?? '自由身'} · ${e.player.seasonStats.apps} 场`,
    value: String(e.player.seasonStats.goals),
    unit: '球',
    tone: i === 0 ? 'gold' : 'ink',
    isUser: e.player.clubId === club.id,
  }));
  const assistRows: LeaderRow[] = topAssists.map((e, i) => ({
    rank: i + 1,
    player: e.player,
    club: e.club,
    meta: `${e.club?.shortName ?? '自由身'} · ${e.player.seasonStats.goals} 球`,
    value: String(e.player.seasonStats.assists),
    unit: '次',
    tone: i === 0 ? 'gold' : 'ink',
    isUser: e.player.clubId === club.id,
  }));
  const ratingRows: LeaderRow[] = topRatings.map((e, i) => {
    const rt = ratingTone(e.avgRating);
    const tone: LeaderRow['tone'] =
      rt === 'elite' || rt === 'great' ? 'gold' : rt === 'good' ? 'lime' : rt === 'avg' ? 'ink' : 'coral';
    return {
      rank: i + 1,
      player: e.player,
      club: e.club,
      meta: `${e.club?.shortName ?? '自由身'} · ${e.player.seasonStats.apps} 场`,
      value: formatRating(e.avgRating),
      unit: '分',
      tone,
      isUser: e.player.clubId === club.id,
    };
  });
  const ratingHint = early ? '首轮比赛结束后更新榜单' : '球员至少出场 2 次后进入评分榜';

  return (
    <div className="hp-page lg-page">
      <PageHeader
        eyebrow="HUAXIA SUPER LEAGUE · 华夏超级联赛"
        title="积分榜与联赛数据"
        subtitle={`${world.seasonLabel} · 12 队双循环 22 轮；前 4 名晋级亚冠区，后 2 名降入保级区。同分依次比较净胜球、进球数与胜场数。`}
        actions={
          <button type="button" className="btn btn--ghost btn--sm lg-head-btn" onClick={() => setHubTab('fixtures')}>
            <CalendarDays size={14} /> 查看赛程 <ArrowRight size={14} />
          </button>
        }
      />

      <StatStrip
        ariaLabel="你的联赛概况"
        items={[
          {
            key: 'rank',
            label: '当前排名',
            english: 'POSITION',
            value: early ? '—' : position,
            unit: early ? undefined : `/ ${table.length} 名`,
            icon: <Trophy size={15} />,
            tone: rankTone,
            sub: early ? (
              <>
                董事会目标 第 <strong>{target}</strong> 名 · 等待首轮开赛
              </>
            ) : inTarget ? (
              <>
                董事会目标 第 <strong>{target}</strong> 名 · <span className="is-lime">处于目标区间</span>
              </>
            ) : (
              <>
                董事会目标 第 <strong>{target}</strong> 名 · <span className="is-coral">还差 {position - target} 位</span>
              </>
            ),
          },
          {
            key: 'points',
            label: '积分',
            english: 'POINTS',
            value: userRow.points,
            unit: '分',
            icon: <Target size={15} />,
            sub: (
              <>
                胜 <strong>{userRow.won}</strong> · 平 <strong>{userRow.drawn}</strong> · 负 <strong>{userRow.lost}</strong>
              </>
            ),
          },
          {
            key: 'gd',
            label: '净胜球',
            english: 'GOAL DIFF',
            value: `${userRow.gd > 0 ? '+' : ''}${userRow.gd}`,
            unit: '球',
            icon: <TrendingUp size={15} />,
            tone: gdTone,
            sub: (
              <>
                进 <strong>{userRow.gf}</strong> 球 · 失 <strong>{userRow.ga}</strong> 球
              </>
            ),
          },
          {
            key: 'progress',
            label: '赛季进度',
            english: 'PROGRESS',
            value: progress.round,
            unit: `/ ${total} 轮`,
            icon: <Activity size={15} />,
            tone: 'sky',
            children: <Meter value={progress.pct * 100} tone="sky" label={`赛季已完成 ${Math.round(progress.pct * 100)}%`} />,
            sub: (
              <>
                已赛 <strong>{playedCount}</strong> 轮 · 还剩 <strong>{Math.max(0, total - progress.round)}</strong> 轮
              </>
            ),
          },
        ]}
      />

      {early && (
        <div className="hp-alert hp-alert--info lg-early">
          <Info size={14} />
          <span>
            赛季尚未开赛，当前积分榜顺序不代表最终排名；首轮比赛结束后，积分榜、射手榜、助攻榜与赛果将同步更新。
          </span>
        </div>
      )}

      {/* ── Standings ─────────────────────────────────────────────────── */}
      <section className="hp-panel lg-table-panel" aria-label="联赛积分榜">
        <PanelHead
          icon={<Trophy size={16} />}
          eyebrow="STANDINGS"
          title="联赛积分榜"
          meta={<span className="lg-table-meta">12 支球队 · 22 轮双循环</span>}
          action={
            <div className="lg-legend" aria-label="图例">
              <span className="lg-legend__item">
                <i className="lg-legend__dot lg-legend__dot--acl" /> 亚冠区 · 前 4
              </span>
              <span className="lg-legend__item">
                <i className="lg-legend__dot lg-legend__dot--releg" /> 保级区 · 后 2
              </span>
              <span className="lg-legend__item">
                <i className="lg-legend__dot lg-legend__dot--user" /> 你的球队
              </span>
            </div>
          }
        />
        <div className="hp-table-wrap lg-table-wrap">
          <table className="hp-table lg-table">
            <colgroup>
              <col className="lg-col-rank" />
              <col />
              <col className="lg-col-p" />
              <col className="lg-col-p" />
              <col className="lg-col-p" />
              <col className="lg-col-p" />
              <col className="lg-col-g" />
              <col className="lg-col-g" />
              <col className="lg-col-gd" />
              <col className="lg-col-pts" />
              <col className="lg-col-form" />
            </colgroup>
            <thead>
              <tr>
                <th className="is-center" scope="col" title="排名">#</th>
                <th scope="col">俱乐部</th>
                <th className="is-center" scope="col" title="已赛">场</th>
                <th className="is-center" scope="col" title="胜">胜</th>
                <th className="is-center" scope="col" title="平">平</th>
                <th className="is-center" scope="col" title="负">负</th>
                <th className="is-center" scope="col" title="进球">进</th>
                <th className="is-center" scope="col" title="失球">失</th>
                <th className="is-center" scope="col" title="净胜球">净</th>
                <th className="is-center" scope="col" title="积分">分</th>
                <th scope="col">近 5 场</th>
              </tr>
            </thead>
            <tbody>
              {table.map((row) => {
                const c = world.clubs[row.clubId];
                if (!c) return null;
                const isUser = row.clubId === club.id;
                const isAcl = row.position <= 4;
                const isReleg = row.position >= table.length - 1;
                const cutAcl = row.position === 4;
                const cutReleg = row.position === table.length - 2;
                return (
                  <tr
                    key={row.clubId}
                    className={`lg-row${isUser ? ' is-user' : ''}${isAcl ? ' is-acl' : ''}${isReleg ? ' is-releg' : ''}${
                      cutAcl ? ' is-cut-acl' : ''
                    }${cutReleg ? ' is-cut-releg' : ''}`}
                  >
                    <td className="is-center">
                      <span className="lg-rank num">{row.position}</span>
                    </td>
                    <td>
                      <div className="lg-club">
                        <Crest club={c} size={25} />
                        <span className="lg-club__name">{c.name}</span>
                        {isUser && <span className="hp-tag hp-tag--lime lg-you">你的球队</span>}
                      </div>
                    </td>
                    <td className="is-center lg-num-cell">{row.played}</td>
                    <td className="is-center lg-num-cell">{row.won}</td>
                    <td className="is-center lg-num-cell">{row.drawn}</td>
                    <td className="is-center lg-num-cell">{row.lost}</td>
                    <td className="is-center lg-num-cell">{row.gf}</td>
                    <td className="is-center lg-num-cell">{row.ga}</td>
                    <td className={`is-center lg-num-cell lg-gd${row.gd > 0 ? ' is-pos' : row.gd < 0 ? ' is-neg' : ''}`}>
                      {row.gd > 0 ? `+${row.gd}` : row.gd}
                    </td>
                    <td className="is-center">
                      <span className="lg-pts num">{row.points}</span>
                    </td>
                    <td>
                      <div className="lg-form">
                        <FormDots form={row.form} size="sm" emptyLabel="—" />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="lg-table-foot">
          <span>
            <Info size={12} /> 排名规则：积分 → 净胜球 → 进球数 → 胜场数；绿点代表你的球队，蓝线以上为亚冠区，红线以下为保级区。
          </span>
          <span className="lg-table-foot__form">
            近 5 场：<FormDots form={['W', 'D', 'L']} size="sm" /> 胜 / 平 / 负
          </span>
        </div>
      </section>

      {/* ── Leaderboards ──────────────────────────────────────────────── */}
      <div className="lg-boards">
        <LeaderBoard
          title="射手榜"
          en="TOP SCORERS"
          icon={<Flame size={15} />}
          rows={scorerRows}
          emptyHint={early ? '首轮比赛结束后更新榜单' : '本赛季还没有球员取得进球'}
          onPick={selectPlayer}
        />
        <LeaderBoard
          title="助攻榜"
          en="TOP ASSISTS"
          icon={<Sparkles size={15} />}
          rows={assistRows}
          emptyHint={early ? '首轮比赛结束后更新榜单' : '本赛季还没有球员送出助攻'}
          onPick={selectPlayer}
        />
        <LeaderBoard
          title="评分榜"
          en="TOP RATINGS"
          icon={<Star size={15} />}
          rows={ratingRows}
          emptyHint={ratingHint}
          onPick={selectPlayer}
        />
      </div>

      {/* ── Latest results ────────────────────────────────────────────── */}
      <section className="hp-panel lg-results-panel" aria-label="最新赛果">
        <PanelHead
          icon={<CalendarDays size={16} />}
          eyebrow="RESULTS"
          title="最新赛果"
          action={
            activeRound !== null ? (
              <div className="lg-step">
                <button
                  type="button"
                  className="lg-step__btn"
                  onClick={() => setResultsRound(playedRounds[Math.max(0, activeIdx - 1)])}
                  disabled={activeIdx <= 0}
                  aria-label="上一轮赛果"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="lg-step__label">
                  <strong>{roundLabel(activeRound)}</strong>
                  {resultsDate && (
                    <em>
                      {formatDateShort(resultsDate)} {formatWeekday(resultsDate)}
                    </em>
                  )}
                  <small className="num">
                    {activeIdx + 1} / {playedRounds.length}
                  </small>
                </span>
                <button
                  type="button"
                  className="lg-step__btn"
                  onClick={() => setResultsRound(playedRounds[Math.min(playedRounds.length - 1, activeIdx + 1)])}
                  disabled={activeIdx >= playedRounds.length - 1}
                  aria-label="下一轮赛果"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            ) : undefined
          }
        />
        {activeRound === null ? (
          <EmptyState
            compact
            icon={<CalendarDays size={20} />}
            title="尚无比赛结果"
            hint="首轮比赛结束后，这里会展示每一轮的全部赛果，可随时回看历史轮次。"
          />
        ) : (
          <div className="lg-results">
            {activeFixtures.map((f) => {
              const home = world.clubs[f.homeId];
              const away = world.clubs[f.awayId];
              const res = f.result;
              if (!home || !away || !res) return null;
              const isUserMatch = f.homeId === club.id || f.awayId === club.id;
              const homeWin = res.homeGoals > res.awayGoals;
              const awayWin = res.awayGoals > res.homeGoals;
              return (
                <div
                  key={f.id}
                  className={`lg-result${isUserMatch ? ' is-user' : ''}`}
                  aria-label={`${home.name} ${res.homeGoals} 比 ${res.awayGoals} ${away.name}`}
                >
                  <div className="lg-result__side lg-result__side--home">
                    <span className={homeWin ? 'is-win' : ''}>{home.shortName}</span>
                    <Crest club={home} size={21} />
                  </div>
                  <div className="lg-result__score">
                    <b className={`num${homeWin ? ' is-win' : ''}`}>{res.homeGoals}</b>
                    <i>-</i>
                    <b className={`num${awayWin ? ' is-win' : ''}`}>{res.awayGoals}</b>
                  </div>
                  <div className="lg-result__side lg-result__side--away">
                    <Crest club={away} size={21} />
                    <span className={awayWin ? 'is-win' : ''}>{away.shortName}</span>
                  </div>
                  {isUserMatch && <span className="lg-result__you">你的比赛</span>}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default LeagueScreen;
