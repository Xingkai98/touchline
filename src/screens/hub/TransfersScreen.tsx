import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  History,
  Info,
  SearchX,
  Star,
  User,
  UserMinus,
  UserPlus,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { Crest } from '../../components/ui/Crest';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PlayerAvatar } from '../../components/ui/PlayerAvatar';
import {
  FREE_AGENT_CLUB_ID,
  POSITION_GROUP,
  POSITION_GROUPS,
  POSITION_LABELS,
  SQUAD_MAX,
  SQUAD_MIN,
} from '../../game/constants';
import { formatFee, formatMoney, formatWage } from '../../game/format';
import {
  getSquadStatus,
  getTransferMarket,
  getUserClub,
  getUserSquad,
  getWageBill,
  getWageSpace,
  roundLabel,
  type TransferTarget,
} from '../../game/selectors';
import { useGameStore } from '../../game/store';
import type { Player, PositionGroup } from '../../game/types';
import {
  EmptyState,
  FilterPills,
  Meter,
  OvrVal,
  PosTag,
  SearchBox,
  SelectBox,
  StatStrip,
} from './PageBits';
import './hub-pages.css';

/* ── Types & helpers ─────────────────────────────────────────────────────── */

type TabKey = 'market' | 'sell' | 'history';
type GroupFilter = 'ALL' | PositionGroup;
type MarketSort = 'ovr' | 'fee' | 'value' | 'age' | 'wage';
type SellSort = 'value' | 'ovr' | 'wage' | 'age';
type RoleKey = 'starter' | 'bench' | 'reserve';

const PAGE_SIZE = 10;

const POSITION_GROUP_LABEL: Record<PositionGroup, string> = {
  GK: '门将',
  DEF: '后卫',
  MID: '中场',
  FWD: '前锋',
};

const MARKET_SORT_OPTIONS: { value: MarketSort; label: string }[] = [
  { value: 'ovr', label: '排序：能力值优先' },
  { value: 'fee', label: '排序：转会费最低' },
  { value: 'value', label: '排序：身价最高' },
  { value: 'age', label: '排序：年龄最小' },
  { value: 'wage', label: '排序：年薪最低' },
];

const SELL_SORT_OPTIONS: { value: SellSort; label: string }[] = [
  { value: 'value', label: '排序：身价最高' },
  { value: 'ovr', label: '排序：能力值优先' },
  { value: 'wage', label: '排序：年薪最高' },
  { value: 'age', label: '排序：年龄最大' },
];

const ROLE_LABEL: Record<RoleKey, string> = { starter: '首发', bench: '替补', reserve: '预备' };

function saleFeeOf(p: Player): number {
  return Math.max(5, Math.round((p.value * 0.9) / 10) * 10);
}

interface BlockInfo {
  short: string;
  detail: string;
}

function Pager({
  page,
  pageCount,
  from,
  to,
  total,
  unit,
  onPrev,
  onNext,
}: {
  page: number;
  pageCount: number;
  from: number;
  to: number;
  total: number;
  unit: string;
  onPrev: () => void;
  onNext: () => void;
}) {
  return (
    <div className="tr-pager">
      <span className="tr-pager__info">
        显示 <strong className="num">{from}</strong>–<strong className="num">{to}</strong> / 共{' '}
        <strong className="num">{total}</strong> {unit}
      </span>
      <div className="tr-pager__ctrl">
        <button
          type="button"
          className="tr-pager__btn"
          onClick={onPrev}
          disabled={page <= 0}
          aria-label="上一页"
        >
          <ChevronLeft size={14} />
        </button>
        <span className="tr-pager__page num">
          {page + 1} <i>/</i> {pageCount}
        </span>
        <button
          type="button"
          className="tr-pager__btn"
          onClick={onNext}
          disabled={page >= pageCount - 1}
          aria-label="下一页"
        >
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

/* ── Screen ──────────────────────────────────────────────────────────────── */

export function TransfersScreen() {
  const world = useGameStore((s) => s.world);
  const selectPlayer = useGameStore((s) => s.selectPlayer);
  const signPlayer = useGameStore((s) => s.signPlayer);
  const sellPlayer = useGameStore((s) => s.sellPlayer);
  const showToast = useGameStore((s) => s.showToast);

  const [tab, setTab] = useState<TabKey>('market');

  // market filters
  const [mGroup, setMGroup] = useState<GroupFilter>('ALL');
  const [mSearch, setMSearch] = useState('');
  const [mSort, setMSort] = useState<MarketSort>('ovr');
  const [mOnlyAffordable, setMOnlyAffordable] = useState(false);
  const [mPage, setMPage] = useState(0);

  // sell filters
  const [sGroup, setSGroup] = useState<GroupFilter>('ALL');
  const [sSearch, setSSearch] = useState('');
  const [sSort, setSSort] = useState<SellSort>('value');
  const [sPage, setSPage] = useState(0);

  // confirmation modals
  const [signTargetId, setSignTargetId] = useState<string | null>(null);
  const [sellTargetId, setSellTargetId] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const club = world ? getUserClub(world) : undefined;
  if (!world || !club) return null;

  const squad = getUserSquad(world);
  const setup = world.setups[world.userClubId];
  const market = getTransferMarket(world);
  const history = world.transfers.history;
  const budget = club.budget;
  const wageBill = getWageBill(world, club.id);
  const wageSpace = getWageSpace(world, club.id);
  const wageOver = Math.max(0, wageBill - club.wageBudget);
  const wageUsage = club.wageBudget > 0 ? Math.min(100, (wageBill / club.wageBudget) * 100) : 0;
  const squadStatus = getSquadStatus(world);

  const starterIds = new Set(Object.values(setup?.starters ?? {}));
  const benchIds = new Set(setup?.bench ?? []);
  const roleOf = (p: Player): RoleKey => (starterIds.has(p.id) ? 'starter' : benchIds.has(p.id) ? 'bench' : 'reserve');

  const signBlock = (t: TransferTarget): BlockInfo | null => {
    if (squad.length >= SQUAD_MAX) {
      return { short: '阵容已满', detail: `一线队已达 ${SQUAD_MAX} 人上限，需先出售球员腾出名额。` };
    }
    if (budget < t.askingPrice) {
      return {
        short: '预算不足',
        detail: `需要 ${formatFee(t.askingPrice)}，预算仅剩 ${formatMoney(budget)}，缺口 ${formatMoney(t.askingPrice - budget)}。`,
      };
    }
    if (t.player.wage > wageSpace) {
      return {
        short: '薪资不足',
        detail: `球员年薪 ${formatMoney(t.player.wage)}，可用薪资空间仅 ${formatMoney(wageSpace)}。`,
      };
    }
    return null;
  };

  const affordableCount = market.filter((t) => !signBlock(t)).length;
  const freeCount = market.filter((t) => !t.club || t.player.clubId === FREE_AGENT_CLUB_ID).length;
  const marketCounts: Record<GroupFilter, number> = { ALL: market.length, GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const t of market) marketCounts[POSITION_GROUP[t.player.position]] += 1;

  const soldCount = history.filter((h) => h.type === 'out').length;
  const boughtCount = history.filter((h) => h.type === 'in').length;
  const spent = history.filter((h) => h.type === 'in').reduce((s, h) => s + h.fee, 0);
  const received = history.filter((h) => h.type === 'out').reduce((s, h) => s + h.fee, 0);
  const netSpend = spent - received;

  /* ── Market list ─────────────────────────────────────────────────────── */
  const mq = mSearch.trim().toLowerCase();
  const mFiltered = market.filter((t) => {
    if (mGroup !== 'ALL' && POSITION_GROUP[t.player.position] !== mGroup) return false;
    if (mOnlyAffordable && signBlock(t)) return false;
    if (!mq) return true;
    const clubName = t.club ? `${t.club.name} ${t.club.shortName} ${t.club.englishName}`.toLowerCase() : '自由身';
    return (
      t.player.name.toLowerCase().includes(mq) ||
      t.player.nationality.toLowerCase().includes(mq) ||
      t.player.position.toLowerCase().includes(mq) ||
      POSITION_LABELS[t.player.position].includes(mq) ||
      clubName.includes(mq)
    );
  });
  const mSorted = [...mFiltered].sort((a, b) => {
    switch (mSort) {
      case 'fee':
        return a.askingPrice - b.askingPrice || b.player.ovr - a.player.ovr;
      case 'value':
        return b.player.value - a.player.value || b.player.ovr - a.player.ovr;
      case 'age':
        return a.player.age - b.player.age || b.player.ovr - a.player.ovr;
      case 'wage':
        return a.player.wage - b.player.wage || b.player.ovr - a.player.ovr;
      case 'ovr':
      default:
        return b.player.ovr - a.player.ovr || a.askingPrice - b.askingPrice;
    }
  });
  const mPageCount = Math.max(1, Math.ceil(mSorted.length / PAGE_SIZE));
  const mCur = Math.min(mPage, mPageCount - 1);
  const mRows = mSorted.slice(mCur * PAGE_SIZE, (mCur + 1) * PAGE_SIZE);
  const mFrom = mSorted.length ? mCur * PAGE_SIZE + 1 : 0;
  const mTo = Math.min(mSorted.length, (mCur + 1) * PAGE_SIZE);
  const mFiltersActive = mGroup !== 'ALL' || mq.length > 0 || mOnlyAffordable;

  /* ── Sell list ───────────────────────────────────────────────────────── */
  const sq = sSearch.trim().toLowerCase();
  const squadCounts: Record<GroupFilter, number> = { ALL: squad.length, GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const p of squad) squadCounts[POSITION_GROUP[p.position]] += 1;
  const sFiltered = squad.filter((p) => {
    if (sGroup !== 'ALL' && POSITION_GROUP[p.position] !== sGroup) return false;
    if (!sq) return true;
    return (
      p.name.toLowerCase().includes(sq) ||
      p.nationality.toLowerCase().includes(sq) ||
      p.position.toLowerCase().includes(sq) ||
      POSITION_LABELS[p.position].includes(sq)
    );
  });
  const sSorted = [...sFiltered].sort((a, b) => {
    switch (sSort) {
      case 'ovr':
        return b.ovr - a.ovr || b.value - a.value;
      case 'wage':
        return b.wage - a.wage || b.ovr - a.ovr;
      case 'age':
        return b.age - a.age || b.ovr - a.ovr;
      case 'value':
      default:
        return b.value - a.value || b.ovr - a.ovr;
    }
  });
  const sPageCount = Math.max(1, Math.ceil(sSorted.length / PAGE_SIZE));
  const sCur = Math.min(sPage, sPageCount - 1);
  const sRows = sSorted.slice(sCur * PAGE_SIZE, (sCur + 1) * PAGE_SIZE);
  const sFrom = sSorted.length ? sCur * PAGE_SIZE + 1 : 0;
  const sTo = Math.min(sSorted.length, (sCur + 1) * PAGE_SIZE);
  const sFiltersActive = sGroup !== 'ALL' || sq.length > 0;
  const sellAtMin = squad.length <= SQUAD_MIN;

  /* ── Modal targets ───────────────────────────────────────────────────── */
  const signTarget = signTargetId ? market.find((t) => t.player.id === signTargetId) : undefined;
  const sellTarget = sellTargetId ? squad.find((p) => p.id === sellTargetId) : undefined;

  const signBudgetOk = signTarget ? budget >= signTarget.askingPrice : false;
  const signWageOk = signTarget ? signTarget.player.wage <= wageSpace : false;
  const signSquadOk = squad.length < SQUAD_MAX;
  const signAllOk = signBudgetOk && signWageOk && signSquadOk;
  const signGroupBefore = signTarget
    ? squad.filter((p) => POSITION_GROUP[p.position] === POSITION_GROUP[signTarget.player.position]).length
    : 0;
  const signOvrRank = signTarget ? squad.filter((p) => p.ovr > signTarget.player.ovr).length + 1 : 1;

  const sellFee = sellTarget ? saleFeeOf(sellTarget) : 0;
  const sellSquadOk = squad.length - 1 >= SQUAD_MIN;
  const sellRole = sellTarget ? roleOf(sellTarget) : 'reserve';
  const sellGroupBefore = sellTarget
    ? squad.filter((p) => POSITION_GROUP[p.position] === POSITION_GROUP[sellTarget.position]).length
    : 0;

  /* ── Handlers ────────────────────────────────────────────────────────── */
  const resetMarketFilters = () => {
    setMGroup('ALL');
    setMSearch('');
    setMOnlyAffordable(false);
    setMPage(0);
  };
  const resetSellFilters = () => {
    setSGroup('ALL');
    setSSearch('');
    setSPage(0);
  };

  const openSign = (t: TransferTarget) => {
    setModalError(null);
    setSignTargetId(t.player.id);
  };
  const openSell = (p: Player) => {
    setModalError(null);
    setSellTargetId(p.id);
  };
  const closeModals = () => {
    setSignTargetId(null);
    setSellTargetId(null);
    setModalError(null);
  };

  const confirmSign = () => {
    if (!signTarget) return;
    const res = signPlayer(signTarget.player.id);
    if (res.ok) {
      setSignTargetId(null);
      setModalError(null);
    } else {
      setModalError(res.message);
      showToast(res.message, 'error');
    }
  };

  const confirmSell = () => {
    if (!sellTarget) return;
    const res = sellPlayer(sellTarget.id);
    if (res.ok) {
      setSellTargetId(null);
      setModalError(null);
    } else {
      setModalError(res.message);
      showToast(res.message, 'error');
    }
  };

  const signButtonLabel = signTarget ? (signTarget.askingPrice > 0 ? formatMoney(signTarget.askingPrice) : '免签') : '';

  return (
    <div className="hp-page tr-page">
      <PageHeader
        eyebrow="TRANSFER ROOM · 转会中心"
        title="转会市场"
        subtitle={`${world.seasonLabel} · 转会窗长期开放，引援与出售即时生效。留意转会预算、薪资空间与一线队人数（${SQUAD_MIN}–${SQUAD_MAX} 人）。`}
        actions={
          <>
            <span className="hp-head-chip">
              <ArrowLeftRight size={13} /> 转会窗 <strong>OPEN</strong> · 长期开放
            </span>
            <button
              type="button"
              className="btn btn--ghost btn--sm tr-head-btn"
              onClick={() => {
                setModalError(null);
                setTab(tab === 'history' ? 'market' : 'history');
              }}
            >
              {tab === 'history' ? (
                <>
                  <UserPlus size={14} /> 前往引援市场
                </>
              ) : (
                <>
                  <History size={14} /> 操作记录{history.length ? ` · ${history.length}` : ''}
                </>
              )}
            </button>
          </>
        }
      />

      <StatStrip
        ariaLabel="转会与薪资概览"
        items={[
          {
            key: 'budget',
            label: '可用转会预算',
            english: 'BUDGET',
            value: formatMoney(budget),
            icon: <Wallet size={15} />,
            tone: 'lime',
            sub: (
              <>
                引援支出 <strong>{formatMoney(spent)}</strong> · 出售回收 <strong>{formatMoney(received)}</strong>
              </>
            ),
          },
          {
            key: 'wage',
            label: '薪资空间',
            english: 'WAGE ROOM',
            value: formatMoney(wageSpace),
            icon: <Banknote size={15} />,
            tone: wageOver > 0 ? 'coral' : 'gold',
            children: <Meter value={wageUsage} tone={wageOver > 0 ? 'coral' : 'gold'} label={`薪资预算已使用 ${Math.round(wageUsage)}%`} />,
            sub: (
              <>
                年薪 <strong>{formatMoney(wageBill)}</strong> / 预算 {formatMoney(club.wageBudget)}
                {wageOver > 0 ? (
                  <>
                    {' '}
                    · <span className="is-coral">超支 {formatMoney(wageOver)}</span>
                  </>
                ) : (
                  <>
                    {' '}
                    · 已用 <strong>{Math.round(wageUsage)}%</strong>
                  </>
                )}
              </>
            ),
          },
          {
            key: 'squad',
            label: '一线队人数',
            english: 'SQUAD SIZE',
            value: squad.length,
            unit: `/ ${SQUAD_MAX} 人`,
            icon: <Users size={15} />,
            tone: sellAtMin ? 'coral' : squad.length >= SQUAD_MAX ? 'coral' : 'plain',
            sub: (
              <>
                可用 <strong>{squadStatus.available}</strong> 人 · 最低 {SQUAD_MIN} 人
                {squad.length >= SQUAD_MAX ? (
                  <>
                    {' '}
                    · <span className="is-coral">阵容已满</span>
                  </>
                ) : (
                  <>
                    {' '}
                    · 还可签 <strong>{SQUAD_MAX - squad.length}</strong> 人
                  </>
                )}
              </>
            ),
          },
          {
            key: 'market',
            label: '挂牌目标',
            english: 'TARGETS',
            value: market.length,
            unit: '名',
            icon: <ArrowLeftRight size={15} />,
            tone: 'sky',
            sub: (
              <>
                预算内可签 <strong>{affordableCount}</strong> 名 · 自由身 <strong>{freeCount}</strong> 名
              </>
            ),
          },
        ]}
      />

      <div className="hp-tabs tr-tabs" role="tablist" aria-label="转会功能">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'market'}
          className={`hp-tab${tab === 'market' ? ' is-active' : ''}`}
          onClick={() => {
            setTab('market');
            setModalError(null);
          }}
        >
          <span className="hp-tab__icon">
            <UserPlus size={15} />
          </span>
          引援市场
          <span className="hp-tab__count">{market.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'sell'}
          className={`hp-tab${tab === 'sell' ? ' is-active' : ''}`}
          onClick={() => {
            setTab('sell');
            setModalError(null);
          }}
        >
          <span className="hp-tab__icon">
            <UserMinus size={15} />
          </span>
          出售球员
          <span className="hp-tab__count">{squad.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'history'}
          className={`hp-tab${tab === 'history' ? ' is-active' : ''}`}
          onClick={() => {
            setTab('history');
            setModalError(null);
          }}
        >
          <span className="hp-tab__icon">
            <History size={15} />
          </span>
          操作记录
          <span className="hp-tab__count">{history.length}</span>
        </button>
        <span className="tr-tabs__note">
          <Info size={12} /> 交易即时生效并自动保存
        </span>
      </div>

      {/* ── Market tab ─────────────────────────────────────────────────── */}
      {tab === 'market' && (
        <section className="hp-panel tr-panel" aria-label="引援市场">
          <div className="tr-toolbar">
            <div className="tr-toolbar__row">
              <FilterPills<GroupFilter>
                ariaLabel="按位置筛选引援目标"
                value={mGroup}
                onChange={(v) => {
                  setMGroup(v);
                  setMPage(0);
                }}
                options={POSITION_GROUPS.map((g) => ({ value: g.key, label: g.label, count: marketCounts[g.key] }))}
              />
              <div className="tr-toolbar__tools">
                <SearchBox
                  value={mSearch}
                  onChange={(v) => {
                    setMSearch(v);
                    setMPage(0);
                  }}
                  placeholder="搜索球员 / 位置 / 俱乐部…"
                  ariaLabel="搜索引援目标"
                />
                <SelectBox<MarketSort>
                  ariaLabel="引援目标排序"
                  value={mSort}
                  options={MARKET_SORT_OPTIONS}
                  onChange={(v) => {
                    setMSort(v);
                    setMPage(0);
                  }}
                  icon={<ArrowLeftRight size={13} />}
                />
              </div>
            </div>
            <div className="tr-toolbar__meta">
              <span>
                挂牌 <strong className="num">{market.length}</strong> 名 · 可签{' '}
                <strong className="num">{affordableCount}</strong> 名
              </span>
              <span className="tr-toolbar__sep" />
              <button
                type="button"
                className={`tr-toggle${mOnlyAffordable ? ' is-active' : ''}`}
                aria-pressed={mOnlyAffordable}
                onClick={() => {
                  setMOnlyAffordable((v) => !v);
                  setMPage(0);
                }}
              >
                <span className="tr-toggle__box">{mOnlyAffordable && <Check size={10} />}</span>
                仅看预算与薪资范围内的目标
              </button>
              {mFiltersActive && (
                <button type="button" className="tr-clear" onClick={resetMarketFilters}>
                  清空筛选
                </button>
              )}
              <span className="tr-toolbar__hint">
                <Info size={12} /> 点击任意行查看球员档案；挂牌价 = 身价 × 1.25，自由身免转会费。
              </span>
            </div>
          </div>

          {mSorted.length === 0 ? (
            <EmptyState
              icon={<SearchX size={22} />}
              title={market.length === 0 ? '转会市场暂时没有挂牌球员' : '没有符合条件的引援目标'}
              hint={
                market.length === 0
                  ? '其他俱乐部尚未挂牌球员，稍后再来看看；也可以先去「出售球员」回笼资金。'
                  : mOnlyAffordable
                    ? '当前预算或薪资空间内没有可签目标。可以尝试出售球员腾出空间，或关闭「仅看可签」查看全部挂牌球员。'
                    : '试试更换位置筛选，或清空搜索关键词后重新查看。'
              }
              action={
                market.length === 0 ? (
                  <button type="button" className="btn btn--soft btn--sm" onClick={() => setTab('sell')}>
                    前往出售球员 <ArrowRight size={13} />
                  </button>
                ) : (
                  <>
                    {mOnlyAffordable && (
                      <button
                        type="button"
                        className="btn btn--soft btn--sm"
                        onClick={() => {
                          setMOnlyAffordable(false);
                          setMPage(0);
                        }}
                      >
                        显示全部挂牌球员
                      </button>
                    )}
                    <button type="button" className="btn btn--ghost btn--sm" onClick={resetMarketFilters}>
                      清空筛选条件
                    </button>
                  </>
                )
              }
            />
          ) : (
            <>
              <div className="hp-table-wrap tr-table-wrap">
                <table className="hp-table tr-table tr-market-table">
                  <colgroup>
                    <col />
                    <col className="tr-col-club" />
                    <col className="tr-col-pos" />
                    <col className="tr-col-age" />
                    <col className="tr-col-ovr" />
                    <col className="tr-col-value" />
                    <col className="tr-col-wage" />
                    <col className="tr-col-fee" />
                    <col className="tr-col-act" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col">球员</th>
                      <th scope="col">现俱乐部</th>
                      <th scope="col">位置</th>
                      <th className="is-center" scope="col">年龄</th>
                      <th className="is-center" scope="col">OVR</th>
                      <th className="is-num" scope="col">身价</th>
                      <th className="is-num" scope="col">年薪</th>
                      <th className="is-num" scope="col">挂牌价</th>
                      <th className="is-num" scope="col">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mRows.map((t) => {
                      const p = t.player;
                      const block = signBlock(t);
                      const free = !t.club || p.clubId === FREE_AGENT_CLUB_ID;
                      return (
                        <tr
                          key={p.id}
                          className={`tr-row${block ? ' is-blocked' : ''}`}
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
                          <td>
                            <div className="hp-player">
                              <span className="hp-player__avatar">
                                <PlayerAvatar player={p} club={t.club} size={34} ring={!block} />
                              </span>
                              <span className="hp-player__text">
                                <span className="hp-player__name">
                                  {p.name}
                                  {p.isStar && <Star size={11} className="hp-player__star" fill="currentColor" aria-label="明星球员" />}
                                </span>
                                <span className="hp-player__meta">
                                  {p.nationality}
                                  <i />
                                  潜力 {p.potential}
                                  <i />
                                  合同剩 {p.contractYears} 年
                                </span>
                              </span>
                            </div>
                          </td>
                          <td>
                            {free ? (
                              <span className="tr-free-club">
                                <span className="tr-free-club__icon">
                                  <User size={12} />
                                </span>
                                自由身
                              </span>
                            ) : (
                              <span className="tr-club-cell">
                                <Crest club={t.club!} size={22} />
                                <span>{t.club!.name}</span>
                              </span>
                            )}
                          </td>
                          <td>
                            <PosTag position={p.position} withLabel />
                          </td>
                          <td className="is-center tr-age-cell">
                            <span className="num">{p.age}</span>
                          </td>
                          <td className="is-center">
                            <OvrVal value={p.ovr} />
                          </td>
                          <td className="is-num tr-money">{formatMoney(p.value)}</td>
                          <td className="is-num tr-money">{formatMoney(p.wage)}</td>
                          <td className="is-num">
                            {t.askingPrice > 0 ? (
                              <span className="tr-fee">{formatMoney(t.askingPrice)}</span>
                            ) : (
                              <span className="tr-fee tr-fee--free">免签</span>
                            )}
                          </td>
                          <td className="is-num">
                            {block ? (
                              <span className="tr-block" title={block.detail}>
                                <AlertTriangle size={10} /> {block.short}
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="tr-act-btn tr-act-btn--sign"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openSign(t);
                                }}
                              >
                                <UserPlus size={12} /> 签约
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="tr-panel-foot">
                <span className="tr-panel-foot__hint">
                  <Info size={12} /> 签约需同时满足：预算充足、薪资空间足够、一线队未满 {SQUAD_MAX} 人；任一条件不满足时操作列会标注原因。
                </span>
                <Pager
                  page={mCur}
                  pageCount={mPageCount}
                  from={mFrom}
                  to={mTo}
                  total={mSorted.length}
                  unit="名目标"
                  onPrev={() => setMPage(Math.max(0, mCur - 1))}
                  onNext={() => setMPage(Math.min(mPageCount - 1, mCur + 1))}
                />
              </div>
            </>
          )}
        </section>
      )}

      {/* ── Sell tab ───────────────────────────────────────────────────── */}
      {tab === 'sell' && (
        <section className="hp-panel tr-panel" aria-label="出售球员">
          <div className="tr-toolbar">
            <div className="tr-toolbar__row">
              <FilterPills<GroupFilter>
                ariaLabel="按位置筛选本队球员"
                value={sGroup}
                onChange={(v) => {
                  setSGroup(v);
                  setSPage(0);
                }}
                options={POSITION_GROUPS.map((g) => ({ value: g.key, label: g.label, count: squadCounts[g.key] }))}
              />
              <div className="tr-toolbar__tools">
                <SearchBox
                  value={sSearch}
                  onChange={(v) => {
                    setSSearch(v);
                    setSPage(0);
                  }}
                  placeholder="搜索本队球员…"
                  ariaLabel="搜索本队球员"
                />
                <SelectBox<SellSort>
                  ariaLabel="本队球员排序"
                  value={sSort}
                  options={SELL_SORT_OPTIONS}
                  onChange={(v) => {
                    setSSort(v);
                    setSPage(0);
                  }}
                  icon={<ArrowLeftRight size={13} />}
                />
              </div>
            </div>
            <div className="tr-toolbar__meta">
              <span>
                一线队 <strong className="num">{squad.length}</strong> 人 · 最低 {SQUAD_MIN} 人 · 出售可回收身价 90%（最低 €5万）
              </span>
              {sFiltersActive && (
                <button type="button" className="tr-clear" onClick={resetSellFilters}>
                  清空筛选
                </button>
              )}
              <span className="tr-toolbar__hint">
                <Info size={12} /> 出售后球员成为自由身并进入转会市场；资金立即计入预算，首发空缺由助理教练自动补位。
              </span>
            </div>
          </div>

          {sellAtMin && (
            <div className="hp-alert hp-alert--warn tr-sell-warn">
              <AlertTriangle size={14} />
              <span>
                当前一线队 <strong>{squad.length}</strong> 人，已达到最低人数限制（{SQUAD_MIN} 人），暂时无法出售球员。请先完成引援再考虑出售。
              </span>
            </div>
          )}

          {sSorted.length === 0 ? (
            <EmptyState
              icon={<SearchX size={22} />}
              title="没有找到符合条件的本队球员"
              hint="试试更换位置筛选，或清空搜索关键词后重新查看。"
              action={
                <button type="button" className="btn btn--ghost btn--sm" onClick={resetSellFilters}>
                  清空筛选条件
                </button>
              }
            />
          ) : (
            <>
              <div className="hp-table-wrap tr-table-wrap">
                <table className="hp-table tr-table tr-sell-table">
                  <colgroup>
                    <col />
                    <col className="tr-col-pos" />
                    <col className="tr-col-age" />
                    <col className="tr-col-ovr" />
                    <col className="tr-col-role" />
                    <col className="tr-col-value" />
                    <col className="tr-col-fee" />
                    <col className="tr-col-wage" />
                    <col className="tr-col-act" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col">球员</th>
                      <th scope="col">位置</th>
                      <th className="is-center" scope="col">年龄</th>
                      <th className="is-center" scope="col">OVR</th>
                      <th scope="col">定位</th>
                      <th className="is-num" scope="col">身价</th>
                      <th className="is-num" scope="col">预计回收</th>
                      <th className="is-num" scope="col">年薪</th>
                      <th className="is-num" scope="col">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sRows.map((p) => {
                      const role = roleOf(p);
                      const fee = saleFeeOf(p);
                      return (
                        <tr
                          key={p.id}
                          className={`tr-row${role === 'starter' ? ' is-starter' : ''}`}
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
                                  {p.injuryWeeks > 0 && (
                                    <>
                                      <i />
                                      <span className="is-coral">伤缺 {p.injuryWeeks} 周</span>
                                    </>
                                  )}
                                  {p.suspension > 0 && (
                                    <>
                                      <i />
                                      <span className="is-coral">停赛 {p.suspension} 场</span>
                                    </>
                                  )}
                                </span>
                              </span>
                            </div>
                          </td>
                          <td>
                            <PosTag position={p.position} withLabel />
                          </td>
                          <td className="is-center tr-age-cell">
                            <span className="num">{p.age}</span>
                          </td>
                          <td className="is-center">
                            <OvrVal value={p.ovr} />
                          </td>
                          <td>
                            <span className={`tr-role tr-role--${role}`}>
                              <i className={`hp-dot${role === 'starter' ? ' hp-dot--lime' : ''}`} />
                              {ROLE_LABEL[role]}
                            </span>
                          </td>
                          <td className="is-num tr-money">{formatMoney(p.value)}</td>
                          <td className="is-num">
                            <span className="tr-fee tr-fee--in">{formatMoney(fee)}</span>
                          </td>
                          <td className="is-num tr-money">{formatMoney(p.wage)}</td>
                          <td className="is-num">
                            <button
                              type="button"
                              className="tr-act-btn tr-act-btn--sell"
                              disabled={sellAtMin}
                              title={sellAtMin ? `一线队至少保留 ${SQUAD_MIN} 人` : `出售 ${p.name}，回收 ${formatMoney(fee)}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openSell(p);
                              }}
                            >
                              <UserMinus size={12} /> 出售
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="tr-panel-foot">
                <span className="tr-panel-foot__hint">
                  <Info size={12} /> 出售回收 = 身价 × 90%（四舍五入到万，最低 €5万）；卖出后该球员会出现在转会市场中。
                </span>
                <Pager
                  page={sCur}
                  pageCount={sPageCount}
                  from={sFrom}
                  to={sTo}
                  total={sSorted.length}
                  unit="名球员"
                  onPrev={() => setSPage(Math.max(0, sCur - 1))}
                  onNext={() => setSPage(Math.min(sPageCount - 1, sCur + 1))}
                />
              </div>
            </>
          )}
        </section>
      )}

      {/* ── History tab ────────────────────────────────────────────────── */}
      {tab === 'history' && (
        <section className="hp-panel tr-panel tr-history-panel" aria-label="转会操作记录">
          <div className="tr-hist-head">
            <div>
              <div className="eyebrow eyebrow--plain tr-hist-eyebrow">TRANSFER LOG · 操作记录</div>
              <h2 className="display-cn tr-hist-title">
                本季转会流水
                <small>{world.seasonLabel}</small>
              </h2>
            </div>
            <div className="tr-hist-kpis">
              <div className="tr-hist-kpi">
                <span>引援支出</span>
                <strong className={`num${spent > 0 ? ' tr-hist-kpi__out' : ''}`}>
                  {spent > 0 ? `−${formatMoney(spent)}` : formatMoney(0)}
                </strong>
              </div>
              <div className="tr-hist-kpi">
                <span>出售收入</span>
                <strong className={`num${received > 0 ? ' tr-hist-kpi__in' : ''}`}>
                  {received > 0 ? `+${formatMoney(received)}` : formatMoney(0)}
                </strong>
              </div>
              <div className="tr-hist-kpi">
                <span>净投入</span>
                <strong className={`num${netSpend > 0 ? ' tr-hist-kpi__out' : netSpend < 0 ? ' tr-hist-kpi__in' : ''}`}>
                  {netSpend > 0 ? `−${formatMoney(netSpend)}` : netSpend < 0 ? `+${formatMoney(-netSpend)}` : formatMoney(0)}
                </strong>
              </div>
              <div className="tr-hist-kpi">
                <span>操作笔数</span>
                <strong className="num">
                  {history.length}
                  <small>
                    {' '}
                    （签入 {boughtCount} · 售出 {soldCount}）
                  </small>
                </strong>
              </div>
            </div>
          </div>

          {history.length === 0 ? (
            <EmptyState
              icon={<History size={22} />}
              title="还没有完成任何转会操作"
              hint="去引援市场签下你的第一名新援，或出售冗余球员回笼资金；每一笔交易都会记录在这里。"
              action={
                <button type="button" className="btn btn--soft btn--sm" onClick={() => setTab('market')}>
                  <UserPlus size={13} /> 前往引援市场
                </button>
              }
            />
          ) : (
            <div className="tr-hist-list">
              {history.map((h, i) => {
                const p = world.players[h.playerId];
                const curClub = p ? world.clubs[p.clubId] : undefined;
                const isIn = h.type === 'in';
                return (
                  <button
                    key={`${h.playerId}-${h.round}-${i}`}
                    type="button"
                    className={`tr-hist-row tr-hist-row--${h.type}`}
                    onClick={() => (p ? selectPlayer(p.id) : undefined)}
                    aria-label={`${isIn ? '签入' : '售出'} ${h.playerName}，${formatFee(h.fee)}，${roundLabel(h.round)}`}
                  >
                    <span className={`tr-hist-row__icon tr-hist-row__icon--${h.type}`}>
                      {isIn ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                    </span>
                    <span className="tr-hist-row__main">
                      <span className="tr-hist-row__top">
                        <strong>{h.playerName}</strong>
                        <span className={`hp-tag ${isIn ? 'hp-tag--lime' : 'hp-tag--coral'}`}>{isIn ? '签入 IN' : '售出 OUT'}</span>
                      </span>
                      <span className="tr-hist-row__meta">
                        {roundLabel(h.round)} · {h.fee > 0 ? (isIn ? `支付转会费 ${formatFee(h.fee)}` : `回收转会费 ${formatFee(h.fee)}`) : '自由身加盟'}
                        {p && (
                          <>
                            {' '}
                            · 现效力：{curClub ? curClub.name : '自由身'}
                          </>
                        )}
                      </span>
                    </span>
                    {h.fee > 0 ? (
                      <span className={`tr-hist-row__fee tr-hist-row__fee--${h.type} num`}>
                        {isIn ? '−' : '+'}
                        {formatMoney(h.fee)}
                      </span>
                    ) : (
                      <span className="tr-hist-row__fee tr-hist-row__fee--free">自由身</span>
                    )}
                    <span className={`tr-hist-row__dir tr-hist-row__dir--${h.type}`}>{isIn ? '转入' : '转出'}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ── Sign confirmation modal ────────────────────────────────────── */}
      <Modal
        open={!!signTarget}
        onClose={closeModals}
        eyebrow="TRANSFER IN · 签约确认"
        title={signTarget ? `签下 ${signTarget.player.name}？` : '签约确认'}
        width={552}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={closeModals}>
              再想想
            </button>
            <button type="button" className="btn btn--primary" onClick={confirmSign} disabled={!signAllOk}>
              <Check size={15} /> 确认签约{signButtonLabel ? ` · ${signButtonLabel}` : ''}
            </button>
          </>
        }
      >
        {signTarget && (
          <>
            <div className="hp-deal-hero">
              <PlayerAvatar player={signTarget.player} club={signTarget.club} size={50} ring />
              <div className="hp-deal-hero__text">
                <div className="hp-deal-hero__name">
                  {signTarget.player.name}
                  {signTarget.player.isStar && <Star size={12} className="hp-player__star" fill="currentColor" />}
                </div>
                <div className="hp-deal-hero__meta">
                  <PosTag position={signTarget.player.position} withLabel />
                  {signTarget.club ? (
                    <span className="hp-deal-hero__club">
                      <Crest club={signTarget.club} size={17} /> {signTarget.club.name}
                    </span>
                  ) : (
                    <span className="hp-deal-hero__club">
                      <User size={12} /> 自由身球员
                    </span>
                  )}
                  <span>· {signTarget.player.age} 岁 · {signTarget.player.nationality}</span>
                </div>
              </div>
              <div className="hp-deal-hero__ovr">
                <span className="num">{signTarget.player.ovr}</span>
                <span>OVR</span>
              </div>
            </div>

            <div className="hp-deal-grid">
              <div className="hp-deal-cell">
                <span>转会费</span>
                <strong className={signTarget.askingPrice === 0 ? 'is-lime' : undefined}>
                  {signTarget.askingPrice > 0 ? formatMoney(signTarget.askingPrice) : '免签'}
                </strong>
              </div>
              <div className="hp-deal-cell">
                <span>年薪 · 合同</span>
                <strong>{formatMoney(signTarget.player.wage)}<small className="hp-deal-cell__suffix">/年 · {Math.max(2, signTarget.player.contractYears)} 年</small></strong>
              </div>
              <div className="hp-deal-cell">
                <span>队内能力排名</span>
                <strong className="is-lime">
                  第 {signOvrRank} <small className="hp-deal-cell__suffix">/ {squad.length + 1} 人</small>
                </strong>
              </div>
            </div>

            <div className="hp-deal-checks">
              <div className={`hp-check-row hp-check-row--${signBudgetOk ? 'ok' : 'bad'}`}>
                <span className="hp-check-row__icon">{signBudgetOk ? <CheckCircle2 size={13} /> : <XCircle size={13} />}</span>
                <span className="hp-check-row__label">转会预算</span>
                <span className="hp-check-row__value">
                  {signBudgetOk ? (
                    <>
                      签约后余 {formatMoney(budget - signTarget.askingPrice)} <small>当前 {formatMoney(budget)}</small>
                    </>
                  ) : (
                    <>预算不足，缺口 {formatMoney(signTarget.askingPrice - budget)}</>
                  )}
                </span>
              </div>
              <div className={`hp-check-row hp-check-row--${signWageOk ? 'ok' : 'bad'}`}>
                <span className="hp-check-row__icon">{signWageOk ? <CheckCircle2 size={13} /> : <XCircle size={13} />}</span>
                <span className="hp-check-row__label">薪资空间</span>
                <span className="hp-check-row__value">
                  {signWageOk ? (
                    <>
                      签约后余 {formatMoney(wageSpace - signTarget.player.wage)} <small>当前空间 {formatMoney(wageSpace)}</small>
                    </>
                  ) : (
                    <>薪资空间不足，缺口 {formatMoney(signTarget.player.wage - wageSpace)}</>
                  )}
                </span>
              </div>
              <div className={`hp-check-row hp-check-row--${signSquadOk ? 'ok' : 'bad'}`}>
                <span className="hp-check-row__icon">{signSquadOk ? <CheckCircle2 size={13} /> : <XCircle size={13} />}</span>
                <span className="hp-check-row__label">一线队人数</span>
                <span className="hp-check-row__value">
                  {signSquadOk ? (
                    <>
                      {squad.length} → {squad.length + 1} 人 <small>上限 {SQUAD_MAX} 人</small>
                    </>
                  ) : (
                    <>阵容已满（{squad.length} / {SQUAD_MAX} 人），需先出售球员</>
                  )}
                </span>
              </div>
            </div>

            <p className="hp-deal-note">
              <strong>补强效果：</strong>
              {POSITION_GROUP_LABEL[POSITION_GROUP[signTarget.player.position]]}位置组由 {signGroupBefore} 人增至{' '}
              {signGroupBefore + 1} 人，球员能力值位列队内第 {signOvrRank}。签约后球员将直接加入一线队并进入轮换，可前往「战术」页面安排首发。
            </p>
            <p className="hp-deal-note muted">
              交易即时生效：转会费从预算扣除，年薪计入薪资总额，合同至少 2 年。若球员处于伤停状态，需等恢复后才能出场。
            </p>
            {!signAllOk && (
              <div className="hp-alert hp-alert--error tr-modal-alert">
                <AlertTriangle size={14} />
                <span>
                  当前无法完成签约：
                  {[
                    !signSquadOk ? '一线队已满' : null,
                    !signBudgetOk ? '转会预算不足' : null,
                    !signWageOk ? '薪资空间不足' : null,
                  ]
                    .filter(Boolean)
                    .join('、')}
                  。请调整引援目标或先出售球员。
                </span>
              </div>
            )}
            {modalError && (
              <div className="hp-alert hp-alert--error tr-modal-alert">
                <AlertTriangle size={14} />
                <span>{modalError}</span>
              </div>
            )}
          </>
        )}
      </Modal>

      {/* ── Sell confirmation modal ────────────────────────────────────── */}
      <Modal
        open={!!sellTarget}
        onClose={closeModals}
        eyebrow="TRANSFER OUT · 出售确认"
        title={sellTarget ? `出售 ${sellTarget.name}？` : '出售确认'}
        tone="danger"
        width={520}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={closeModals}>
              再想想
            </button>
            <button type="button" className="btn btn--danger" onClick={confirmSell} disabled={!sellSquadOk}>
              <UserMinus size={14} /> 确认出售 · {formatMoney(sellFee)}
            </button>
          </>
        }
      >
        {sellTarget && (
          <>
            <div className="hp-deal-hero">
              <PlayerAvatar player={sellTarget} club={club} size={50} ring />
              <div className="hp-deal-hero__text">
                <div className="hp-deal-hero__name">
                  {sellTarget.name}
                  {sellTarget.isStar && <Star size={12} className="hp-player__star" fill="currentColor" />}
                </div>
                <div className="hp-deal-hero__meta">
                  <PosTag position={sellTarget.position} withLabel />
                  <span>· {sellTarget.age} 岁 · {sellTarget.nationality}</span>
                  <span>· 当前定位：{ROLE_LABEL[sellRole]}</span>
                </div>
              </div>
              <div className="hp-deal-hero__ovr">
                <span className="num">{sellTarget.ovr}</span>
                <span>OVR</span>
              </div>
            </div>

            <div className="hp-deal-grid">
              <div className="hp-deal-cell">
                <span>回收转会费</span>
                <strong className="is-lime">+{formatMoney(sellFee)}</strong>
              </div>
              <div className="hp-deal-cell">
                <span>释放薪资空间</span>
                <strong>+{formatMoney(sellTarget.wage)}<small className="hp-deal-cell__suffix">/年</small></strong>
              </div>
              <div className="hp-deal-cell">
                <span>一线队人数</span>
                <strong className={sellSquadOk ? undefined : 'is-coral'}>
                  {squad.length} → {squad.length - 1} <small className="hp-deal-cell__suffix">/ {SQUAD_MAX} 人</small>
                </strong>
              </div>
            </div>

            <div className="hp-deal-checks">
              <div className={`hp-check-row hp-check-row--${sellSquadOk ? 'ok' : 'bad'}`}>
                <span className="hp-check-row__icon">{sellSquadOk ? <CheckCircle2 size={13} /> : <XCircle size={13} />}</span>
                <span className="hp-check-row__label">最低人数限制</span>
                <span className="hp-check-row__value">
                  {sellSquadOk ? (
                    <>
                      出售后 {squad.length - 1} 人 <small>最低要求 {SQUAD_MIN} 人</small>
                    </>
                  ) : (
                    <>当前 {squad.length} 人，出售后将低于最低要求 {SQUAD_MIN} 人</>
                  )}
                </span>
              </div>
              <div className="hp-check-row hp-check-row--info">
                <span className="hp-check-row__icon">
                  <Info size={13} />
                </span>
                <span className="hp-check-row__label">阵容影响</span>
                <span className="hp-check-row__value">
                  {sellRole === 'starter'
                    ? '首发位置空出，助理教练将自动从替补/预备队补位'
                    : sellRole === 'bench'
                      ? '替补席将自动重排，不影响首发框架'
                      : '不影响首发与替补框架'}
                </span>
              </div>
              <div className="hp-check-row hp-check-row--info">
                <span className="hp-check-row__icon">
                  <Info size={13} />
                </span>
                <span className="hp-check-row__label">位置深度</span>
                <span className="hp-check-row__value">
                  {POSITION_GROUP_LABEL[POSITION_GROUP[sellTarget.position]]}位置组由 {sellGroupBefore} 人减至{' '}
                  {sellGroupBefore - 1} 人
                </span>
              </div>
            </div>

            <p className="hp-deal-note">
              <strong>出售说明：</strong>出售后 {sellTarget.name} 将成为自由身并进入转会市场，回收资金 €{Math.round(sellFee).toLocaleString('en-US')}万立即计入转会预算，年薪占用同步释放。该操作会记入转会操作记录。
            </p>
            {!sellSquadOk && (
              <div className="hp-alert hp-alert--error tr-modal-alert">
                <AlertTriangle size={14} />
                <span>
                  一线队至少需要保留 {SQUAD_MIN} 名球员，当前 {squad.length} 人，无法继续出售。请先完成引援。
                </span>
              </div>
            )}
            {modalError && (
              <div className="hp-alert hp-alert--error tr-modal-alert">
                <AlertTriangle size={14} />
                <span>{modalError}</span>
              </div>
            )}
          </>
        )}
      </Modal>
    </div>
  );
}

export default TransfersScreen;
