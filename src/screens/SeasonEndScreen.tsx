import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Crown,
  Medal,
  RotateCcw,
  Shield,
  Star,
  Target,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import { Brand } from '../components/ui/Brand';
import { Crest } from '../components/ui/Crest';
import { FormDots } from '../components/ui/FormDots';
import { Modal } from '../components/ui/Modal';
import { PlayerAvatar } from '../components/ui/PlayerAvatar';
import {
  formatDate,
  formatRating,
  formatWeekday,
} from '../game/format';
import { useGameStore } from '../game/store';
import {
  getSeasonReview,
  getTopAssists,
  getTopRatings,
  getTopScorers,
  getUserClub,
} from '../game/selectors';
import './SeasonEndScreen.css';

export function SeasonEndScreen() {
  const world = useGameStore((s) => s.world);
  const setScreen = useGameStore((s) => s.setScreen);
  const startNextSeason = useGameStore((s) => s.startNextSeason);
  const resetCareer = useGameStore((s) => s.resetCareer);
  const refreshSave = useGameStore((s) => s.refreshSave);
  const goHub = useGameStore((s) => s.goHub);
  const [confirmReset, setConfirmReset] = useState(false);

  if (!world) return null;
  const userClub = getUserClub(world);
  const review = getSeasonReview(world);
  const table = review.table;
  const topScorers = getTopScorers(world, 5);
  const topAssists = getTopAssists(world, 5);
  const topRatings = getTopRatings(world, 5);
  const champion = review.champion;
  const sacked = review.sacked;
  const headline = sacked
    ? '董事会做出了艰难的决定。'
    : review.metTarget
      ? review.userPosition === 1
        ? '冠军。整座城市都在为你欢呼。'
        : '目标达成，这个赛季值得被记住。'
      : '有遗憾，但故事还在继续。';
  const subline = sacked
    ? `${review.sackedReason} 感谢你为${userClub.name}付出的一切，祝未来一切顺利。`
    : `董事会为${world.seasonLabel}设定的目标是「${userClub.expectationLabel}」（第 ${userClub.targetRank} 名）。你最终带领球队排名第 ${review.userPosition} 位，${review.metTarget ? '完成了赛季任务。' : '虽未完全达成目标，但董事会认可球队的进步方向。'}`;

  const medalFor = (pos: number) => (pos === 1 ? 'gold' : pos === 2 ? 'silver' : pos === 3 ? 'bronze' : '');

  return (
    <div className="se">
      <div className="se__bg" aria-hidden="true">
        <div className="se__glow se__glow--1" />
        <div className="se__glow se__glow--2" />
        <div className="se__confetti" />
      </div>

      <header className="se__nav">
        <div className="se__nav-left">
          <button type="button" className="se__back" onClick={() => goHub('dashboard')}>
            <ArrowLeft size={15} /> 返回俱乐部
          </button>
          <Brand size="sm" />
        </div>
        <div className="se__nav-center">
          <span className="chip chip--gold"><Trophy size={11} /> {world.seasonLabel} · 赛季总结</span>
        </div>
        <div className="se__nav-right">
          <button
            type="button"
            className="se__nav-link"
            onClick={() => {
              refreshSave();
              setScreen('start');
            }}
          >
            主菜单
          </button>
        </div>
      </header>

      <main className="se__main">
        <section className="se-hero">
          <div className="se-hero__left">
            <div className="eyebrow eyebrow--lime">SEASON REVIEW · 董事会评估</div>
            <div className="se-hero__title-row">
              <div className="se-hero__rank">
                <span className="se-hero__rank-label">最终排名</span>
                <strong className="num">第 {review.userPosition} 名</strong>
                <span className="se-hero__rank-of">/ {table.length} 支球队</span>
              </div>
              <div className="se-hero__club">
                <Crest club={userClub} size={64} />
                <div>
                  <strong className="display-cn">{userClub.name}</strong>
                  <span>{world.seasonLabel} · {review.userRow.won} 胜 {review.userRow.drawn} 平 {review.userRow.lost} 负 · {review.userRow.points} 分</span>
                </div>
              </div>
            </div>
            <h1 className="se-hero__headline display-cn">{headline}</h1>
            <p className="se-hero__sub">{subline}</p>

            <div className={`se-verdict ${sacked ? 'se-verdict--sacked' : 'se-verdict--kept'}`}>
              <div className="se-verdict__icon">
                {sacked ? <AlertTriangle size={20} /> : <CheckCircle2 size={20} />}
              </div>
              <div className="se-verdict__body">
                <div className="se-verdict__title">
                  {sacked ? '董事会决定：不再续约' : '董事会决定：继续信任'}
                </div>
                <div className="se-verdict__text">
                  {sacked
                    ? `赛季目标：${userClub.expectationLabel}（第 ${userClub.targetRank} 名）· 最终第 ${review.userPosition} 名 · 董事会信心 ${Math.round(userClub.boardConfidence)}`
                    : `赛季目标：${userClub.expectationLabel}（第 ${userClub.targetRank} 名）· 最终第 ${review.userPosition} 名 · 董事会信心 ${Math.round(userClub.boardConfidence)}`}
                </div>
              </div>
              <div className="se-verdict__stamp display">{sacked ? 'RELEASED' : 'TRUSTED'}</div>
            </div>

            <div className="se-hero__metrics">
              <div>
                <span className="eyebrow eyebrow--plain"><Target size={11} /> 赛季目标</span>
                <strong>{userClub.expectationLabel}</strong>
                <em>第 {userClub.targetRank} 名</em>
              </div>
              <div>
                <span className="eyebrow eyebrow--plain"><TrendingUp size={11} /> 最终战绩</span>
                <strong>{review.userRow.points} 分</strong>
                <em>{review.userRow.won} 胜 {review.userRow.drawn} 平 {review.userRow.lost} 负 · 净胜 {review.userRow.gd > 0 ? '+' : ''}{review.userRow.gd}</em>
              </div>
              <div>
                <span className="eyebrow eyebrow--plain"><Users size={11} /> 球迷情绪</span>
                <strong>{Math.round(userClub.fanMood)}</strong>
                <em>{userClub.fanMood >= 65 ? '看台满意' : userClub.fanMood >= 45 ? '喜忧参半' : '看台不满'}</em>
              </div>
            </div>
          </div>

          <div className="se-hero__right">
            <div className="se-champion">
              <div className="se-champion__eyebrow eyebrow eyebrow--plain"><Crown size={12} /> 联赛冠军 · CHAMPIONS</div>
              <div className="se-champion__body">
                <Crest club={champion} size={84} />
                <div>
                  <h2 className="display-cn">{champion.name}</h2>
                  <span className="display">{champion.englishName}</span>
                  <div className="se-champion__meta">
                    {table[0].points} 分 · {table[0].won} 胜 {table[0].drawn} 平 {table[0].lost} 负 · 净胜 {table[0].gd > 0 ? '+' : ''}{table[0].gd}
                  </div>
                </div>
              </div>
              <div className="se-champion__line" />
              <div className="se-champion__podium">
                {table.slice(0, 3).map((row) => (
                  <div key={row.clubId} className="se-podium">
                    <span className={`se-podium__medal se-podium__medal--${medalFor(row.position)}`}><Medal size={14} /></span>
                    <Crest club={world.clubs[row.clubId]} size={26} />
                    <div>
                      <strong>{world.clubs[row.clubId].name}</strong>
                      <span>第 {row.position} 名 · {row.points} 分</span>
                    </div>
                    {row.clubId === world.userClubId && <em>我的球队</em>}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <div className="se__grid">
          <section className="se-card se-card--table">
            <div className="se-card__head">
              <div>
                <span className="eyebrow eyebrow--plain"><Trophy size={12} /> 最终积分榜 · FINAL STANDINGS</span>
                <h3>{world.seasonLabel} 华夏超级联赛</h3>
              </div>
              <div className="se-table-legend">
                <span><i className="is-top" /> 亚冠区</span>
                <span><i className="is-bottom" /> 保级区</span>
              </div>
            </div>
            <div className="se-table">
              <div className="se-table__head">
                <span>#</span>
                <span>俱乐部</span>
                <span className="center">场</span>
                <span className="center">胜</span>
                <span className="center">平</span>
                <span className="center">负</span>
                <span className="center">进/失</span>
                <span className="center">净胜</span>
                <span className="center">分</span>
                <span>近况</span>
              </div>
              {table.map((row) => {
                const c = world.clubs[row.clubId];
                const mine = row.clubId === world.userClubId;
                const zone = row.position <= 4 ? 'is-top' : row.position >= 11 ? 'is-bottom' : '';
                return (
                  <div key={row.clubId} className={`se-table__row ${zone} ${mine ? 'is-mine' : ''}`}>
                    <span className="se-table__pos num">{row.position}</span>
                    <span className="se-table__club">
                      <Crest club={c} size={23} />
                      <span>{c.name}</span>
                      {mine && <em>我的球队</em>}
                    </span>
                    <span className="center num">{row.played}</span>
                    <span className="center num">{row.won}</span>
                    <span className="center num">{row.drawn}</span>
                    <span className="center num">{row.lost}</span>
                    <span className="center num">{row.gf}:{row.ga}</span>
                    <span className="center num">{row.gd > 0 ? `+${row.gd}` : row.gd}</span>
                    <span className="center num se-table__pts">{row.points}</span>
                    <span><FormDots form={row.form} /></span>
                  </div>
                );
              })}
            </div>
          </section>

          <div className="se__side">
            <section className="se-card">
              <div className="se-card__head">
                <div>
                  <span className="eyebrow eyebrow--plain"><Award size={12} /> 赛季个人奖项</span>
                  <h3>闪耀的名字</h3>
                </div>
              </div>
              <div className="se-awards">
                <div className="se-award">
                  <div className="se-award__label"><Trophy size={12} /> 金靴奖</div>
                  {topScorers[0] ? (
                    <div className="se-award__player">
                      <PlayerAvatar player={topScorers[0].player} club={topScorers[0].club} size={42} ring />
                      <div>
                        <strong>{topScorers[0].player.name}</strong>
                        <span>{topScorers[0].club?.name} · {topScorers[0].player.seasonStats.goals} 球</span>
                      </div>
                      <em className="num">{topScorers[0].player.seasonStats.goals}</em>
                    </div>
                  ) : (
                    <span className="faint">暂无数据</span>
                  )}
                </div>
                <div className="se-award">
                  <div className="se-award__label"><Star size={12} /> 助攻王</div>
                  {topAssists[0] ? (
                    <div className="se-award__player">
                      <PlayerAvatar player={topAssists[0].player} club={topAssists[0].club} size={42} ring />
                      <div>
                        <strong>{topAssists[0].player.name}</strong>
                        <span>{topAssists[0].club?.name} · {topAssists[0].player.seasonStats.assists} 助攻</span>
                      </div>
                      <em className="num">{topAssists[0].player.seasonStats.assists}</em>
                    </div>
                  ) : (
                    <span className="faint">暂无数据</span>
                  )}
                </div>
                <div className="se-award">
                  <div className="se-award__label"><TrendingUp size={12} /> 赛季最佳球员</div>
                  {topRatings[0] ? (
                    <div className="se-award__player">
                      <PlayerAvatar player={topRatings[0].player} club={topRatings[0].club} size={42} ring />
                      <div>
                        <strong>{topRatings[0].player.name}</strong>
                        <span>{topRatings[0].club?.name} · {topRatings[0].player.seasonStats.apps} 场 · 场均 {formatRating(topRatings[0].avgRating)}</span>
                      </div>
                      <em className="num">{formatRating(topRatings[0].avgRating)}</em>
                    </div>
                  ) : (
                    <span className="faint">暂无数据</span>
                  )}
                </div>
              </div>
            </section>

            <section className="se-card">
              <div className="se-card__head">
                <div>
                  <span className="eyebrow eyebrow--plain"><Star size={12} /> 队内赛季之最</span>
                  <h3>{userClub.shortName} 更衣室</h3>
                </div>
                <Crest club={userClub} size={34} />
              </div>
              <div className="se-team-best">
                {[...Object.values(world.players)]
                  .filter((p) => p.clubId === world.userClubId && p.seasonStats.apps > 0)
                  .sort((a, b) => b.seasonStats.goals - a.seasonStats.goals || b.seasonStats.ratingSum / Math.max(1, b.seasonStats.apps) - a.seasonStats.ratingSum / Math.max(1, a.seasonStats.apps))
                  .slice(0, 3)
                  .map((p, i) => (
                    <div key={p.id} className="se-team-best__row">
                      <span className="se-team-best__rank num">{i + 1}</span>
                      <PlayerAvatar player={p} club={userClub} size={32} />
                      <div>
                        <strong>{p.name}</strong>
                        <span>{p.seasonStats.apps} 场 · {p.seasonStats.goals} 球 {p.seasonStats.assists} 助 · 场均 {formatRating(p.seasonStats.ratingSum / Math.max(1, p.seasonStats.apps))}</span>
                      </div>
                      <em className="num">{p.seasonStats.goals}</em>
                    </div>
                  ))}
                {![...Object.values(world.players)].some((p) => p.clubId === world.userClubId && p.seasonStats.apps > 0) && (
                  <span className="faint">本赛季尚无出场记录。</span>
                )}
              </div>
            </section>

            {world.seasonHistory.length > 0 && (
              <section className="se-card">
                <div className="se-card__head">
                  <div>
                    <span className="eyebrow eyebrow--plain"><Trophy size={12} /> 俱乐部历史</span>
                    <h3>写在荣誉室里</h3>
                  </div>
                </div>
                <div className="se-history">
                  {world.seasonHistory.map((h) => (
                    <div key={h.season} className="se-history__row">
                      <span className="num">{h.season}</span>
                      <div>
                        <strong>{h.championName} 夺冠</strong>
                        <span>{world.clubs[h.userClubId]?.name ?? userClub.name} 第 {h.userPosition} 名 · {h.userPoints} 分 · 金靴 {h.topScorerName}（{h.topScorerGoals} 球）</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </main>

      <div className="se__dock">
        <div className="se__dock-inner">
          <div className="se__dock-info">
            <div className="se__dock-icon"><Shield size={17} /></div>
            <div>
              <strong>{sacked ? '一段旅程的终点。' : '赛季结束，新赛季在等你。'}</strong>
              <span>{sacked ? '你可以重新选择俱乐部，开启一段新的生涯。' : `董事会已批准${world.season + 1}赛季预算，${world.clubs[userClub.id].name}将在 ${formatDate(`${world.season + 1}-02-19`)} 迎来新赛季首轮。`}</span>
            </div>
          </div>
          <div className="se__dock-actions">
            {sacked ? (
              <>
                <button type="button" className="btn btn--ghost" onClick={() => goHub('dashboard')}>
                  再看一眼俱乐部
                </button>
                <button type="button" className="btn btn--primary" onClick={() => setConfirmReset(true)}>
                  <RotateCcw size={15} /> 重新开始生涯
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn--ghost" onClick={() => goHub('dashboard')}>
                  <ArrowLeft size={15} /> 返回俱乐部
                </button>
                <button type="button" className="btn btn--primary" onClick={() => startNextSeason()}>
                  开启 {world.season + 1} 赛季 <ArrowRight size={16} />
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <Modal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        eyebrow="NEW BEGINNING"
        title="重新开始生涯？"
        tone="danger"
        width={460}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={() => setConfirmReset(false)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setConfirmReset(false);
                resetCareer();
              }}
            >
              选择新俱乐部 <ArrowRight size={15} />
            </button>
          </>
        }
      >
        <p className="ui-modal__text">
          当前生涯存档将被清除，你将回到主菜单并重新选择一家俱乐部，从 2027 赛季开始新的故事。
        </p>
        <p className="ui-modal__text muted">如果只是想暂时离开，可以点击「返回主菜单」，存档会被保留。</p>
      </Modal>
    </div>
  );
}

export default SeasonEndScreen;
