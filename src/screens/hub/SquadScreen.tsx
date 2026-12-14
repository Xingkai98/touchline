import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Info,
  SearchX,
  Sparkles,
  Star,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { PlayerAvatar } from '../../components/ui/PlayerAvatar';
import { PageHeader } from '../../components/ui/PageHeader';
import {
  POSITION_GROUP,
  POSITION_GROUPS,
  POSITION_LABELS,
  POSITION_ORDER,
  SQUAD_MAX,
  SQUAD_MIN,
} from '../../game/constants';
import {
  formatMoney,
  formatRating,
  formLabel,
  moraleLabel,
  ratingTone,
} from '../../game/format';
import { getFormation } from '../../game/formations';
import {
  getBestElevenAverage,
  getSquadAverageAge,
  getSquadAverageOvr,
  getSquadStatus,
  getUserClub,
  getUserSquad,
  getWageBill,
  getWageSpace,
} from '../../game/selectors';
import { useGameStore } from '../../game/store';
import type { Player, PositionGroup } from '../../game/types';
import { EmptyState, FilterPills, Meter, OvrVal, PosTag, SearchBox, SelectBox, StatStrip } from './PageBits';
import './hub-pages.css';

type GroupFilter = 'ALL' | PositionGroup;
type SortKey = 'role' | 'ovr' | 'age' | 'goals' | 'rating' | 'value' | 'number';
type RoleKey = 'starter' | 'bench' | 'reserve';

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'role', label: '排序：阵容顺序' },
  { value: 'ovr', label: '排序：能力值 OVR' },
  { value: 'age', label: '排序：年龄（年轻优先）' },
  { value: 'goals', label: '排序：进球数' },
  { value: 'rating', label: '排序：场均评分' },
  { value: 'value', label: '排序：身价' },
  { value: 'number', label: '排序：球衣号码' },
];

const ROLE_LABEL: Record<RoleKey, string> = {
  starter: '首发',
  bench: '替补',
  reserve: '预备',
};

const GROUP_BAR_CLASS: Record<PositionGroup, string> = {
  GK: 'gold',
  DEF: 'sky',
  MID: 'lime',
  FWD: 'coral',
};

function avgRatingOf(p: Player): number {
  return p.seasonStats.apps > 0 ? p.seasonStats.ratingSum / p.seasonStats.apps : 0;
}

function fitnessTone(fitness: number): 'lime' | 'sky' | 'gold' | 'coral' {
  if (fitness >= 85) return 'lime';
  if (fitness >= 68) return 'sky';
  if (fitness >= 50) return 'gold';
  return 'coral';
}

const FORM_TONE: Record<ReturnType<typeof formLabel>['tone'], string> = {
  hot: 'lime',
  good: 'green',
  ok: 'ink',
  cold: 'coral',
};

const MORALE_TONE: Record<ReturnType<typeof moraleLabel>['tone'], string> = {
  great: 'lime',
  good: 'green',
  ok: 'ink',
  low: 'coral',
};

export function SquadScreen() {
  const world = useGameStore((s) => s.world);
  const selectPlayer = useGameStore((s) => s.selectPlayer);
  const autoPickUserLineup = useGameStore((s) => s.autoPickUserLineup);
  const setHubTab = useGameStore((s) => s.setHubTab);

  const [group, setGroup] = useState<GroupFilter>('ALL');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortKey>('role');

  const squad = useMemo(() => (world ? getUserSquad(world) : []), [world]);
  const club = world ? getUserClub(world) : undefined;
  const setup = world?.setups[world.userClubId];
  const formation = getFormation(setup?.formation ?? '4-3-3');

  const roleMap = useMemo(() => {
    const map = new Map<string, { role: RoleKey; order: number }>();
    if (!setup) return map;
    formation.slots.forEach((slot, i) => {
      const pid = setup.starters[slot.id];
      if (pid) map.set(pid, { role: 'starter', order: i });
    });
    setup.bench.forEach((pid, i) => {
      if (!map.has(pid)) map.set(pid, { role: 'bench', order: i });
    });
    return map;
  }, [setup, formation]);

  const roleOf = (p: Player): RoleKey => roleMap.get(p.id)?.role ?? 'reserve';

  const counts = useMemo(() => {
    const base: Record<GroupFilter, number> = { ALL: squad.length, GK: 0, DEF: 0, MID: 0, FWD: 0 };
    for (const p of squad) base[POSITION_GROUP[p.position]] += 1;
    return base;
  }, [squad]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = squad.filter((p) => {
      if (group !== 'ALL' && POSITION_GROUP[p.position] !== group) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.nationality.toLowerCase().includes(q) ||
        p.position.toLowerCase().includes(q) ||
        POSITION_LABELS[p.position].includes(q)
      );
    });
    const posOrder = (p: Player) => POSITION_ORDER.indexOf(p.position);
    const byOvr = (a: Player, b: Player) => b.ovr - a.ovr || a.number - b.number;
    return [...list].sort((a, b) => {
      switch (sort) {
        case 'ovr':
          return byOvr(a, b);
        case 'age':
          return a.age - b.age || byOvr(a, b);
        case 'goals':
          return b.seasonStats.goals - a.seasonStats.goals || byOvr(a, b);
        case 'rating':
          return avgRatingOf(b) - avgRatingOf(a) || byOvr(a, b);
        case 'value':
          return b.value - a.value || byOvr(a, b);
        case 'number':
          return a.number - b.number;
        case 'role':
        default: {
          const ra = roleMap.get(a.id);
          const rb = roleMap.get(b.id);
          const roleRank: Record<RoleKey, number> = { starter: 0, bench: 1, reserve: 2 };
          const roleA = ra?.role ?? 'reserve';
          const roleB = rb?.role ?? 'reserve';
          if (roleA !== roleB) return roleRank[roleA] - roleRank[roleB];
          if (roleA === 'starter' && roleB === 'starter') return (ra?.order ?? 99) - (rb?.order ?? 99);
          if (roleA === 'bench' && roleB === 'bench') return (ra?.order ?? 99) - (rb?.order ?? 99);
          return posOrder(a) - posOrder(b) || byOvr(a, b);
        }
      }
    });
  }, [squad, group, search, sort, roleMap]);

  if (!world || !club) return null;

  const status = getSquadStatus(world);
  const wageBill = getWageBill(world, club.id);
  const wageSpace = getWageSpace(world, club.id);
  const wageUsage = club.wageBudget > 0 ? Math.min(100, (wageBill / club.wageBudget) * 100) : 0;
  const avgAge = getSquadAverageAge(world, club.id);
  const avgOvr = getSquadAverageOvr(world, club.id);
  const bestXI = getBestElevenAverage(world, club.id);
  const outCount = status.injured.length + status.suspended.length;
  const ages = squad.map((p) => p.age);
  const starterCount = Object.keys(setup?.starters ?? {}).length;
  const benchCount = setup?.bench.length ?? 0;
  const reserveCount = Math.max(0, squad.length - starterCount - benchCount);

  const filtersActive = group !== 'ALL' || search.trim().length > 0;
  const clearFilters = () => {
    setGroup('ALL');
    setSearch('');
  };

  return (
    <div className="hp-page sq-page">
      <PageHeader
        eyebrow="FIRST TEAM · 一线队"
        title="一线队阵容"
        subtitle={`${world.seasonLabel} · 点击任意球员查看能力雷达、赛季数据与出售操作；首发与替补以当前 ${formation.name} 阵型为准。`}
        actions={
          <>
            <button type="button" className="btn btn--ghost btn--sm sq-head-btn" onClick={() => setHubTab('tactics')}>
              前往战术板 <ArrowRight size={14} />
            </button>
            <button type="button" className="btn btn--primary btn--sm sq-head-btn" onClick={autoPickUserLineup}>
              <Sparkles size={14} /> 自动选择最佳阵容
            </button>
          </>
        }
      />

      <StatStrip
        ariaLabel="一线队概览"
        items={[
          {
            key: 'count',
            label: '一线队人数',
            english: 'SQUAD',
            value: squad.length,
            unit: `/ ${SQUAD_MAX} 人`,
            icon: <Users size={15} />,
            tone: 'plain',
            children: (
              <div className="sq-comp" aria-hidden="true">
                {(['GK', 'DEF', 'MID', 'FWD'] as PositionGroup[]).map((g) => (
                  <i
                    key={g}
                    className={`sq-comp__seg sq-comp__seg--${GROUP_BAR_CLASS[g]}`}
                    style={{ width: `${squad.length ? (counts[g] / squad.length) * 100 : 0}%` }}
                  />
                ))}
              </div>
            ),
            sub: (
              <>
                可用 <strong>{status.available}</strong> 人
                {outCount > 0 ? (
                  <>
                    {' '}
                    · <span className="is-coral">伤停 {outCount} 人</span>
                  </>
                ) : (
                  ' · 全员健康'
                )}{' '}
                · 最低 {SQUAD_MIN} 人
              </>
            ),
          },
          {
            key: 'age',
            label: '平均年龄',
            english: 'AGE',
            value: avgAge.toFixed(1),
            unit: '岁',
            icon: <CalendarDays size={15} />,
            sub: ages.length ? (
              <>
                最年轻 <strong>{Math.min(...ages)}</strong> 岁 · 最年长 <strong>{Math.max(...ages)}</strong> 岁
              </>
            ) : (
              '暂无球员'
            ),
          },
          {
            key: 'ovr',
            label: '平均能力',
            english: 'AVG OVR',
            value: avgOvr.toFixed(1),
            tone: 'lime',
            icon: <TrendingUp size={15} />,
            sub: (
              <>
                首发十一人平均 <strong>{bestXI.toFixed(1)}</strong>
                {bestXI >= avgOvr ? ' · 首发强于全队均值' : ' · 首发与全队接近'}
              </>
            ),
          },
          {
            key: 'wage',
            label: '年薪总额',
            english: 'WAGE BILL',
            value: formatMoney(wageBill),
            icon: <Wallet size={15} />,
            tone: wageUsage >= 95 ? 'coral' : 'gold',
            children: (
              <div className="sq-wage">
                <Meter value={wageUsage} tone={wageUsage >= 95 ? 'coral' : 'gold'} label={`薪资预算已使用 ${Math.round(wageUsage)}%`} />
              </div>
            ),
            sub: (
              <>
                预算 {formatMoney(club.wageBudget)} · 已用 <strong>{Math.round(wageUsage)}%</strong> · 余量{' '}
                <strong>{formatMoney(wageSpace)}</strong>
              </>
            ),
          },
        ]}
      />

      <section className="hp-panel sq-panel" aria-label="球员名单">
        <div className="sq-toolbar">
          <div className="sq-toolbar__row">
            <FilterPills<GroupFilter>
              ariaLabel="按位置筛选"
              value={group}
              onChange={setGroup}
              options={POSITION_GROUPS.map((g) => ({
                value: g.key,
                label: g.label,
                count: counts[g.key],
              }))}
            />
            <div className="sq-toolbar__tools">
              <SearchBox value={search} onChange={setSearch} placeholder="搜索球员 / 位置 / 国籍…" ariaLabel="搜索球员" />
              <SelectBox<SortKey>
                ariaLabel="排序方式"
                value={sort}
                options={SORT_OPTIONS}
                onChange={setSort}
                icon={<TrendingUp size={13} />}
              />
            </div>
          </div>
          <div className="sq-toolbar__meta">
            <span>
              显示 <strong className="num">{filtered.length}</strong> / {squad.length} 名球员
            </span>
            <span className="sq-toolbar__sep" />
            <span className="sq-legend">
              <i className="hp-dot hp-dot--lime" /> 首发 {starterCount}
              <i className="hp-dot sq-legend__bench" /> 替补 {benchCount}
              <i className="hp-dot sq-legend__reserve" /> 预备 {reserveCount}
            </span>
            {outCount > 0 && (
              <span className="sq-toolbar__warn">
                <AlertTriangle size={12} /> {outCount} 人伤停
              </span>
            )}
            {filtersActive && (
              <button type="button" className="sq-clear" onClick={clearFilters}>
                清空筛选
              </button>
            )}
          </div>
        </div>

        <div className="hp-table-wrap sq-table-wrap">
          <table className="hp-table sq-table">
            <colgroup>
              <col className="sq-col-num" />
              <col />
              <col className="sq-col-pos" />
              <col className="sq-col-age" />
              <col className="sq-col-ovr" />
              <col className="sq-col-role" />
              <col className="sq-col-form" />
              <col className="sq-col-morale" />
              <col className="sq-col-fit" />
              <col className="sq-col-stat" />
              <col className="sq-col-stat" />
              <col className="sq-col-stat" />
              <col className="sq-col-rating" />
              <col className="sq-col-value" />
            </colgroup>
            <thead>
              <tr>
                <th className="is-center" scope="col">#</th>
                <th scope="col">球员</th>
                <th scope="col">位置</th>
                <th className="is-center" scope="col">年龄</th>
                <th className="is-center" scope="col">OVR</th>
                <th scope="col">定位</th>
                <th scope="col">状态</th>
                <th scope="col">士气</th>
                <th scope="col">体能</th>
                <th className="is-num" scope="col" title="出场">出场</th>
                <th className="is-num" scope="col" title="进球">进球</th>
                <th className="is-num" scope="col" title="助攻">助攻</th>
                <th className="is-num" scope="col" title="场均评分">评分</th>
                <th className="is-num" scope="col">身价</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={14} className="sq-empty-cell">
                    <EmptyState
                      icon={<SearchX size={22} />}
                      title="没有找到匹配的球员"
                      hint={
                        filtersActive
                          ? '试试更换位置筛选，或清空搜索关键词后重新查看。'
                          : '一线队目前还没有球员，去转会市场补强阵容吧。'
                      }
                      action={
                        filtersActive ? (
                          <button type="button" className="btn btn--ghost btn--sm" onClick={clearFilters}>
                            清空筛选条件
                          </button>
                        ) : (
                          <button type="button" className="btn btn--soft btn--sm" onClick={() => setHubTab('transfers')}>
                            前往转会市场 <ArrowRight size={13} />
                          </button>
                        )
                      }
                    />
                  </td>
                </tr>
              )}
              {filtered.map((p) => {
                const role = roleOf(p);
                const st = p.seasonStats;
                const avg = avgRatingOf(p);
                const fit = formLabel(p.form);
                const mor = moraleLabel(p.morale);
                const injured = p.injuryWeeks > 0;
                const suspended = p.suspension > 0;
                return (
                  <tr
                    key={p.id}
                    className={`sq-row${role === 'starter' ? ' is-starter' : ''}${injured || suspended ? ' is-out' : ''}`}
                    tabIndex={0}
                    aria-label={`查看 ${p.name} 的球员档案`}
                    onClick={() => selectPlayer(p.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        selectPlayer(p.id);
                      }
                    }}
                  >
                    <td className="is-center sq-num-cell">
                      <span className="num">{p.number}</span>
                    </td>
                    <td>
                      <div className="hp-player">
                        <span className="hp-player__avatar">
                          <PlayerAvatar player={p} club={club} size={34} ring={role === 'starter'} />
                        </span>
                        <span className="hp-player__text">
                          <span className="hp-player__name">
                            {p.name}
                            {p.isStar && <Star size={11} className="hp-player__star" fill="currentColor" aria-label="明星球员" />}
                          </span>
                          <span className="hp-player__meta">
                            {p.nationality}
                            <i />
                            合同剩 {p.contractYears} 年
                          </span>
                        </span>
                      </div>
                    </td>
                    <td>
                      <PosTag position={p.position} withLabel />
                    </td>
                    <td className="is-center sq-age-cell">
                      <span className="num">{p.age}</span>
                    </td>
                    <td className="is-center">
                      <OvrVal value={p.ovr} />
                    </td>
                    <td>
                      {injured ? (
                        <span className="hp-tag hp-tag--coral sq-role-tag">
                          <AlertTriangle size={10} /> 伤缺 {p.injuryWeeks} 周
                        </span>
                      ) : suspended ? (
                        <span className="hp-tag hp-tag--coral sq-role-tag">
                          <AlertTriangle size={10} /> 停赛 {p.suspension} 场
                        </span>
                      ) : (
                        <span className={`sq-role sq-role--${role}`}>
                          <i className={`hp-dot ${role === 'starter' ? 'hp-dot--lime' : ''}`} />
                          {ROLE_LABEL[role]}
                        </span>
                      )}
                    </td>
                    <td>
                      <span className={`sq-tone sq-tone--${FORM_TONE[fit.tone]}`} title={`状态值 ${p.form}`}>
                        <i />
                        {fit.label}
                      </span>
                    </td>
                    <td>
                      <span className={`sq-tone sq-tone--${MORALE_TONE[mor.tone]}`} title={`士气值 ${p.morale}`}>
                        <i />
                        {mor.label}
                      </span>
                    </td>
                    <td>
                      <div className="sq-fit" title={`体能 ${Math.round(p.fitness)} / 100`}>
                        <Meter value={p.fitness} tone={fitnessTone(p.fitness)} thin />
                        <span className="num sq-fit__val">{Math.round(p.fitness)}</span>
                      </div>
                    </td>
                    <td className="is-num sq-stat-cell">{st.apps > 0 ? st.apps : <span className="sq-zero">0</span>}</td>
                    <td className={`is-num sq-stat-cell${st.goals > 0 ? ' is-hot' : ''}`}>
                      {st.goals > 0 ? st.goals : <span className="sq-zero">0</span>}
                    </td>
                    <td className={`is-num sq-stat-cell${st.assists > 0 ? ' is-hot' : ''}`}>
                      {st.assists > 0 ? st.assists : <span className="sq-zero">0</span>}
                    </td>
                    <td className="is-num">
                      {st.apps > 0 ? (
                        <span className={`sq-rating sq-rating--${ratingTone(avg)}`} title={`${st.apps} 场 · 场均评分`}>
                          {formatRating(avg)}
                        </span>
                      ) : (
                        <span className="sq-zero">—</span>
                      )}
                    </td>
                    <td className="is-num sq-value-cell">{formatMoney(p.value)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="sq-foot">
          <span className="sq-foot__hint">
            <Info size={12} /> 点击任意一行打开球员档案；首发球员带有绿色标记，伤停球员无法在战术板中出场。
          </span>
          <span className="sq-foot__roles">
            <span className="sq-foot__role">
              <i className="hp-dot hp-dot--lime" /> 首发 {starterCount}
            </span>
            <span className="sq-foot__role">
              <i className="hp-dot sq-legend__bench" /> 替补 {benchCount}
            </span>
            <span className="sq-foot__role">
              <i className="hp-dot sq-legend__reserve" /> 预备 {reserveCount}
            </span>
          </span>
        </div>
      </section>
    </div>
  );
}

export default SquadScreen;
