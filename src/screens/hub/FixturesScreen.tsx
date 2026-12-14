import { useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Flag,
  Flame,
  Info,
  MapPin,
  Play,
  SearchX,
  Swords,
} from 'lucide-react';
import { Crest } from '../../components/ui/Crest';
import { FormDots } from '../../components/ui/FormDots';
import { PageHeader } from '../../components/ui/PageHeader';
import {
  formatDate,
  formatDateShort,
  formatWeekday,
} from '../../game/format';
import { getFormation } from '../../game/formations';
import {
  getFixturesByRound,
  getRecentForm,
  getTable,
  getTotalRounds,
  getUserClub,
  getUserFixture,
} from '../../game/selectors';
import { useGameStore } from '../../game/store';
import type { Fixture, TeamSetup } from '../../game/types';
import { EmptyState, PanelHead } from './PageBits';
import './hub-pages.css';

/** Home / away goals for the user's club in a fixture. */
function userGoals(fixture: Fixture, userClubId: string): { gf: number; ga: number } | null {
  const r = fixture.result;
  if (!r) return null;
  const isHome = fixture.homeId === userClubId;
  return isHome ? { gf: r.homeGoals, ga: r.awayGoals } : { gf: r.awayGoals, ga: r.homeGoals };
}

function resultChar(gf: number, ga: number): 'W' | 'D' | 'L' {
  return gf > ga ? 'W' : gf < ga ? 'L' : 'D';
}

const RESULT_LABEL: Record<'W' | 'D' | 'L', string> = { W: '胜', D: '平', L: '负' };

export function FixturesScreen() {
  const world = useGameStore((s) => s.world);
  const setHubTab = useGameStore((s) => s.setHubTab);
  const goMatchday = useGameStore((s) => s.goMatchday);
  const [selectedRound, setSelectedRound] = useState<number | null>(null);
  const roundPanelRef = useRef<HTMLElement | null>(null);

  if (!world) return null;
  const club = getUserClub(world);
  const total = getTotalRounds(world);
  const currentRound = world.currentRound;
  const nextFixture = getUserFixture(world, currentRound);
  const seasonOver = !nextFixture || currentRound >= total;

  const activeRound =
    selectedRound !== null && selectedRound >= 0 && selectedRound < total
      ? selectedRound
      : Math.min(Math.max(0, currentRound), Math.max(0, total - 1));
  const roundFixtures = getFixturesByRound(world, activeRound);
  const roundDate = roundFixtures[0]?.date;
  const roundPlayed = roundFixtures.filter((f) => f.result).length;
  const isCurrentRound = activeRound === currentRound && currentRound < total;
  const roundIsPlayed = roundFixtures.length > 0 && roundPlayed === roundFixtures.length;

  const table = getTable(world);
  const myFixtures = world.fixtures
    .filter((f) => f.homeId === club.id || f.awayId === club.id)
    .sort((a, b) => a.round - b.round);
  const myPlayed = myFixtures.filter((f) => f.result).length;
  const myForm = getRecentForm(world, club.id, 5);

  // Next-match hero data
  const hero = nextFixture && !seasonOver ? nextFixture : undefined;
  const heroHome = hero ? world.clubs[hero.homeId] : undefined;
  const heroAway = hero ? world.clubs[hero.awayId] : undefined;
  const heroIsHome = hero ? hero.homeId === club.id : true;
  const opp = hero ? world.clubs[hero.homeId === club.id ? hero.awayId : hero.homeId] : undefined;
  const oppSetup: TeamSetup | undefined = opp ? world.setups[opp.id] : undefined;
  const oppFormation = getFormation(oppSetup?.formation ?? opp?.formation ?? '4-3-3');
  const oppRow = opp ? table.find((r) => r.clubId === opp.id) : undefined;
  const oppForm = opp ? getRecentForm(world, opp.id, 5) : [];

  const selectRound = (round: number, scroll = false) => {
    const clamped = Math.max(0, Math.min(total - 1, round));
    setSelectedRound(clamped);
    if (scroll) {
      requestAnimationFrame(() => {
        roundPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  };

  return (
    <div className="hp-page fx-page">
      <PageHeader
        eyebrow="FIXTURES · 赛程"
        title="赛程与比赛日"
        subtitle={`${world.seasonLabel} · 22 轮双循环。每一轮 6 场比赛同日进行，你的比赛会高亮显示；未开赛的轮次不会提前生成结果。`}
        actions={
          <>
            <button type="button" className="btn btn--ghost btn--sm fx-head-btn" onClick={() => setHubTab('tactics')}>
              <Swords size={14} /> 调整战术
            </button>
            <button type="button" className="btn btn--ghost btn--sm fx-head-btn" onClick={() => setHubTab('league')}>
              <Flag size={14} /> 查看积分榜
            </button>
          </>
        }
      />

      {/* ── Next fixture hero ──────────────────────────────────────────── */}
      {hero && heroHome && heroAway && opp ? (
        <section className="fx-hero" aria-label="下一场比赛">
          <div className="fx-hero__noise" aria-hidden="true" />
          <div className="fx-hero__pitch" aria-hidden="true" />
          <div className="fx-hero__top">
            <div className="fx-hero__tags">
              <span className="chip chip--lime">
                <Flame size={11} /> NEXT FIXTURE
              </span>
              <span className="chip">
                第 {hero.round + 1} 轮 · 华夏超级联赛
              </span>
              <span className="chip">{heroIsHome ? '主场' : '客场'}</span>
            </div>
            <div className="fx-hero__when">
              <span className="num">{formatDate(hero.date)}</span>
              <span>{formatWeekday(hero.date)} · 19:35 开球</span>
            </div>
          </div>

          <div className="fx-hero__body">
            <div className="fx-hero__teams">
              <div className={`fx-hero__team${heroIsHome ? ' is-mine' : ''}`}>
                <Crest club={heroHome} size={64} />
                <div className="fx-hero__team-info">
                  <span className="fx-hero__team-role">
                    {heroIsHome ? '主队' : '客队'} · {heroIsHome ? '我的球队' : '对手'}
                  </span>
                  <strong className="display-cn">{heroHome.name}</strong>
                  <em className="display">{heroHome.englishName}</em>
                  <i
                    className="fx-hero__swatch"
                    style={{ background: `linear-gradient(90deg, ${heroHome.colors.primary}, ${heroHome.colors.secondary})` }}
                  />
                </div>
              </div>

              <div className="fx-hero__vs">
                <span className="fx-hero__vs-text display">VS</span>
                <span className="fx-hero__vs-round">
                  {hero.round + 1} <i>/</i> {total}
                </span>
                <span className="fx-hero__vs-label display">MATCHDAY</span>
              </div>

              <div className={`fx-hero__team fx-hero__team--right${heroIsHome ? '' : ' is-mine'}`}>
                <div className="fx-hero__team-info">
                  <span className="fx-hero__team-role">
                    {heroIsHome ? '客队' : '主队'} · {heroIsHome ? '对手' : '我的球队'}
                  </span>
                  <strong className="display-cn">{heroAway.name}</strong>
                  <em className="display">{heroAway.englishName}</em>
                  <i
                    className="fx-hero__swatch"
                    style={{ background: `linear-gradient(90deg, ${heroAway.colors.primary}, ${heroAway.colors.secondary})` }}
                  />
                </div>
                <Crest club={heroAway} size={64} />
              </div>
            </div>

            <aside className="fx-hero__side" aria-label="对手情报">
              <div className="fx-hero__side-head">
                <Swords size={13} /> 对手情报
                <span className="fx-hero__side-en display">SCOUTING</span>
              </div>
              <div className="fx-hero__info">
                <div>
                  <span>对手</span>
                  <strong>{opp.name}</strong>
                </div>
                <div>
                  <span>联赛排名</span>
                  <strong>第 {oppRow?.position ?? '—'} 名</strong>
                </div>
                <div>
                  <span>近期状态</span>
                  <FormDots form={oppForm} size="sm" emptyLabel="暂无" />
                </div>
                <div>
                  <span>惯用阵型</span>
                  <strong>{oppFormation.name}</strong>
                </div>
              </div>
              <div className="fx-hero__actions">
                <button type="button" className="btn btn--primary fx-hero__cta" onClick={goMatchday}>
                  <Play size={14} fill="currentColor" /> 进入比赛日
                </button>
                <button type="button" className="btn btn--ghost btn--sm fx-hero__sub" onClick={() => setHubTab('tactics')}>
                  调整战术
                </button>
              </div>
            </aside>
          </div>

          <div className="fx-hero__foot">
            <span>
              <MapPin size={12} /> {heroIsHome ? club.stadium : opp.stadium} · {heroIsHome ? '主场' : '客场'}
            </span>
            <span>
              <CalendarDays size={12} /> {formatDate(hero.date)} {formatWeekday(hero.date)}
            </span>
            <span className="fx-hero__foot-note">
              <Info size={12} /> 赛前请确认首发、战术与训练计划；比赛结果将影响积分榜与球队士气。
            </span>
          </div>
        </section>
      ) : (
        <section className="fx-hero fx-hero--done" aria-label="赛季已结束">
          <div className="fx-hero__noise" aria-hidden="true" />
          <div className="fx-hero__pitch" aria-hidden="true" />
          <div className="fx-done">
            <div>
              <div className="eyebrow eyebrow--lime">SEASON COMPLETE</div>
              <h2 className="display-cn fx-done__title">本赛季常规赛已全部结束</h2>
              <p className="fx-done__text">
                22 轮双循环的征程已经落幕。前往赛季总结查看最终排名、董事会评估与赛季奖项，或回看积分榜与全部赛果。
              </p>
            </div>
            <div className="fx-done__actions">
              <button type="button" className="btn btn--primary" onClick={goMatchday}>
                查看赛季总结 <ArrowRight size={15} />
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setHubTab('league')}>
                查看积分榜
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ── Round selector + fixtures ──────────────────────────────────── */}
      <section className="hp-panel fx-round-panel" ref={roundPanelRef} aria-label="轮次赛程">
        <div className="fx-round-strip">
          <span className="fx-round-strip__label display">ROUND</span>
          <button
            type="button"
            className="fx-round-nav"
            onClick={() => selectRound(activeRound - 1)}
            disabled={activeRound <= 0}
            aria-label="上一轮"
          >
            <ChevronLeft size={15} />
          </button>
          <div className="fx-round-pills" role="tablist" aria-label="选择轮次">
            {Array.from({ length: total }, (_, r) => {
              const fixtures = getFixturesByRound(world, r);
              const date = fixtures[0]?.date;
              const allDone = fixtures.length > 0 && fixtures.every((f) => f.result);
              const isCurrent = r === currentRound && currentRound < total;
              const selected = r === activeRound;
              const stateLabel = allDone ? '已结束' : isCurrent ? '待开赛' : '未开赛';
              return (
                <button
                  key={r}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`fx-round-pill${selected ? ' is-selected' : ''}${allDone ? ' is-done' : ''}${
                    isCurrent ? ' is-current' : ''
                  }`}
                  title={`第 ${r + 1} 轮${date ? ` · ${formatDateShort(date)} ${formatWeekday(date)}` : ''} · ${stateLabel}`}
                  onClick={() => selectRound(r)}
                >
                  {String(r + 1).padStart(2, '0')}
                  {isCurrent && <i className="fx-round-pill__dot" />}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="fx-round-nav"
            onClick={() => selectRound(activeRound + 1)}
            disabled={activeRound >= total - 1}
            aria-label="下一轮"
          >
            <ChevronRight size={15} />
          </button>
          <span className="fx-round-strip__progress">
            第 <strong className="num">{activeRound + 1}</strong> / {total} 轮
          </span>
        </div>

        <PanelHead
          icon={<CalendarDays size={16} />}
          eyebrow="ROUND FIXTURES"
          title={`第 ${activeRound + 1} 轮赛程`}
          meta={
            <span className="fx-round-meta">
              {roundDate && (
                <span className="fx-round-meta__date">
                  {formatDate(roundDate)} · {formatWeekday(roundDate)}
                </span>
              )}
              <span className="fx-round-meta__sep" />
              <span>
                {roundPlayed} / {roundFixtures.length} 场已结束
              </span>
            </span>
          }
          action={
            isCurrentRound ? (
              <span className="fx-round-chip fx-round-chip--next">
                <Flame size={11} /> 本轮进行中
              </span>
            ) : roundIsPlayed ? (
              <span className="fx-round-chip">历史轮次 · 已结束</span>
            ) : (
              <span className="fx-round-chip">未来轮次 · 未开赛</span>
            )
          }
        />

        {roundFixtures.length === 0 ? (
          <EmptyState
            compact
            icon={<SearchX size={20} />}
            title="这一轮暂无赛程"
            hint="请选择其他轮次查看对阵安排。"
          />
        ) : (
          <div className="fx-fixtures">
            {roundFixtures.map((f) => {
              const home = world.clubs[f.homeId];
              const away = world.clubs[f.awayId];
              if (!home || !away) return null;
              const isUserMatch = f.homeId === club.id || f.awayId === club.id;
              const isUserHome = f.homeId === club.id;
              const res = f.result;
              const homeWin = !!res && res.homeGoals > res.awayGoals;
              const awayWin = !!res && res.awayGoals > res.homeGoals;
              const userRes = isUserMatch ? userGoals(f, club.id) : null;
              return (
                <div
                  key={f.id}
                  className={`fx-row${isUserMatch ? ' is-user' : ''}${res ? ' is-played' : ''}`}
                  aria-label={`${home.name} ${res ? `${res.homeGoals} 比 ${res.awayGoals}` : '对阵'} ${away.name}${
                    isUserMatch ? '（你的比赛）' : ''
                  }`}
                >
                  <div className="fx-row__side fx-row__side--home">
                    <span className={`fx-row__name${homeWin ? ' is-win' : ''}`}>{home.name}</span>
                    <Crest club={home} size={27} />
                  </div>

                  <div className="fx-row__mid">
                    {res ? (
                      <div className={`fx-score${isUserMatch ? ' is-user' : ''}`}>
                        <b className={`num${homeWin ? ' is-win' : ''}`}>{res.homeGoals}</b>
                        <i>-</i>
                        <b className={`num${awayWin ? ' is-win' : ''}`}>{res.awayGoals}</b>
                      </div>
                    ) : (
                      <div className={`fx-vs-box${isUserMatch ? ' is-user' : ''}`}>
                        <span className="display">VS</span>
                      </div>
                    )}
                    <span className={`fx-row__status${isUserMatch ? ' is-user' : ''}`}>
                      {res
                        ? isUserMatch && userRes
                          ? `已结束 · ${RESULT_LABEL[resultChar(userRes.gf, userRes.ga)]}`
                          : '已结束'
                        : isCurrentRound
                          ? isUserMatch
                            ? '待开赛 · 你的比赛'
                            : '待开赛'
                          : '未开赛'}
                    </span>
                  </div>

                  <div className="fx-row__side fx-row__side--away">
                    <Crest club={away} size={27} />
                    <span className={`fx-row__name${awayWin ? ' is-win' : ''}`}>{away.name}</span>
                  </div>

                  <div className="fx-row__meta">
                    <span className="fx-row__venue">
                      <MapPin size={11} /> {home.stadium}
                    </span>
                    {isUserMatch && (
                      <span className="fx-row__tag">
                        <i className="hp-dot hp-dot--lime" /> 你的比赛 · {isUserHome ? '主场' : '客场'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="fx-round-foot">
          <span>
            <Info size={12} /> 每个轮次 6 场比赛同日进行；高亮行是你的比赛，未开赛轮次不会提前生成比分。
          </span>
          {isCurrentRound && !seasonOver && (
            <button type="button" className="fx-round-foot__cta" onClick={goMatchday}>
              进入比赛日 <ArrowRight size={12} />
            </button>
          )}
        </div>
      </section>

      {/* ── My season journey ──────────────────────────────────────────── */}
      <section className="hp-panel fx-journey-panel" aria-label="我的赛季征程">
        <PanelHead
          icon={<Flag size={16} />}
          eyebrow="MY SEASON"
          title="我的赛季征程"
          meta={
            <span className="fx-journey-meta">
              已赛 <strong className="num">{myPlayed}</strong> 轮 · 剩余{' '}
              <strong className="num">{Math.max(0, total - currentRound)}</strong> 轮
            </span>
          }
          action={
            <span className="fx-journey-form">
              近 5 场 <FormDots form={myForm} size="sm" emptyLabel="暂无" />
            </span>
          }
        />
        <div className="fx-journey">
          {myFixtures.map((f) => {
            const isHome = f.homeId === club.id;
            const oppId = isHome ? f.awayId : f.homeId;
            const o = world.clubs[oppId];
            if (!o) return null;
            const ur = userGoals(f, club.id);
            const resChar = ur ? resultChar(ur.gf, ur.ga) : null;
            const isNext = f.round === currentRound && currentRound < total;
            const selected = f.round === activeRound;
            return (
              <button
                key={f.id}
                type="button"
                className={`fx-journey-row${isNext ? ' is-next' : ''}${selected ? ' is-selected' : ''}${
                  ur ? ` is-${resChar}` : ''
                }`}
                onClick={() => selectRound(f.round, true)}
                aria-label={`第 ${f.round + 1} 轮，${isHome ? '主场' : '客场'}对阵 ${o.name}，${
                  ur ? `${RESULT_LABEL[resChar!]} ${ur.gf} 比 ${ur.ga}` : isNext ? '下一场' : '未赛'
                }`}
                title="点击查看该轮全部赛程"
              >
                <span className="fx-journey-row__round">
                  <b className="num">R{f.round + 1}</b>
                  <em>{formatDateShort(f.date)}</em>
                </span>
                <span className="fx-journey-row__opp">
                  <Crest club={o} size={22} />
                  <strong>{o.shortName}</strong>
                  <i className={`fx-ha${isHome ? ' is-home' : ''}`}>{isHome ? '主' : '客'}</i>
                </span>
                <span className="fx-journey-row__res">
                  {ur && resChar ? (
                    <>
                      <span className={`fx-res fx-res--${resChar}`}>{RESULT_LABEL[resChar]}</span>
                      <b className="num">
                        {ur.gf}-{ur.ga}
                      </b>
                    </>
                  ) : isNext ? (
                    <span className="fx-res fx-res--next">下一场</span>
                  ) : (
                    <span className="fx-res fx-res--todo">未赛</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <div className="fx-journey-foot">
          <span>
            <Info size={12} /> 点击任意一轮可跳转到该轮全部赛程；高亮显示下一场比赛与当前查看的轮次。
          </span>
          <span className="fx-journey-foot__legend">
            <span className="fx-res fx-res--W">胜</span>
            <span className="fx-res fx-res--D">平</span>
            <span className="fx-res fx-res--L">负</span>
            <span className="fx-res fx-res--todo">未赛</span>
          </span>
        </div>
      </section>
    </div>
  );
}

export default FixturesScreen;
