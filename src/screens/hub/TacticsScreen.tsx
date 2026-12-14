import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Check,
  Crosshair,
  Flame,
  Gauge,
  Info,
  LayoutGrid,
  Lock,
  MousePointerClick,
  Play,
  Rocket,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Users,
  Workflow,
} from 'lucide-react';
import { Crest } from '../../components/ui/Crest';
import { PageHeader } from '../../components/ui/PageHeader';
import { PlayerAvatar } from '../../components/ui/PlayerAvatar';
import {
  DEFAULT_TACTICS,
  FORMATION_IDS,
  LINE_OPTIONS,
  MENTALITY_OPTIONS,
  PASSING_OPTIONS,
  POSITION_LABELS,
  PRESSING_OPTIONS,
  TACTIC_PRESETS,
  TEMPO_OPTIONS,
  WIDTH_OPTIONS,
} from '../../game/constants';
import { formatDateShort, formatWeekday, shortName } from '../../game/format';
import { FORMATIONS, getFormation } from '../../game/formations';
import { positionFit } from '../../game/tactics';
import {
  getRecentForm,
  getTable,
  getUserClub,
  getUserFixture,
  getUserSquad,
  roundLabel,
} from '../../game/selectors';
import { useGameStore } from '../../game/store';
import type {
  Formation,
  FormationId,
  Line,
  Mentality,
  PassingStyle,
  Player,
  Pressing,
  Tactics,
  Tempo,
  Width,
} from '../../game/types';
import { Meter, OvrVal, PanelHead } from './PageBits';
import './hub-pages.css';

/* ── Helpers ─────────────────────────────────────────────────────────────── */

type FitTone = 'natural' | 'good' | 'ok' | 'bad';
type ListTab = 'bench' | 'reserve';

function fitTone(fit: number): FitTone {
  if (fit >= 0.98) return 'natural';
  if (fit >= 0.8) return 'good';
  if (fit >= 0.62) return 'ok';
  return 'bad';
}

const FIT_LABEL: Record<FitTone, string> = {
  natural: '本位',
  good: '熟练',
  ok: '客串',
  bad: '不熟',
};

const PRESET_ICONS: Record<string, typeof Flame> = {
  'high-press': Flame,
  possession: Workflow,
  counter: Swords,
  'park-bus': Lock,
  'all-out': Rocket,
};

const MENTALITY_INDEX: Record<Mentality, number> = {
  defensive: 0,
  cautious: 1,
  balanced: 2,
  positive: 3,
  attacking: 4,
};
const PRESSING_INDEX: Record<Pressing, number> = { low: 0, mid: 1, high: 2, ultra: 3 };
const TEMPO_INDEX: Record<Tempo, number> = { slow: -1, normal: 0, fast: 1 };

interface Impact {
  attack: number;
  defence: number;
  stamina: number;
  risk: number;
}

function computeImpact(t: Tactics): Impact {
  const m = MENTALITY_INDEX[t.mentality];
  const p = PRESSING_INDEX[t.pressing];
  const tm = TEMPO_INDEX[t.tempo];
  const attack =
    42 +
    m * 11 +
    tm * 7 +
    (t.passing === 'direct' ? 5 : t.passing === 'short' ? -2 : 0) +
    (t.width === 'wide' ? 4 : t.width === 'narrow' ? -2 : 0) +
    (t.pressing === 'high' ? 3 : t.pressing === 'ultra' ? 5 : 0);
  const defence =
    84 -
    m * 9 -
    (t.line === 'high' ? 9 : t.line === 'deep' ? -4 : 0) -
    (t.pressing === 'ultra' ? 5 : 0) +
    (t.passing === 'short' ? 3 : 0);
  const stamina =
    30 + p * 13 + (t.tempo === 'fast' ? 10 : t.tempo === 'slow' ? -5 : 0) + (t.width === 'wide' ? 5 : 0) + m * 3;
  const risk =
    24 +
    m * 8 +
    (t.passing === 'direct' ? 9 : t.passing === 'short' ? -4 : 0) +
    (t.line === 'high' ? 9 : 0) +
    (p >= 2 ? 7 : 0) +
    tm * 4;
  const clamp = (v: number) => Math.max(8, Math.min(97, Math.round(v)));
  return { attack: clamp(attack), defence: clamp(defence), stamina: clamp(stamina), risk: clamp(risk) };
}

function tacticsEqual(a: Tactics, b: Tactics): boolean {
  return (
    a.mentality === b.mentality &&
    a.pressing === b.pressing &&
    a.tempo === b.tempo &&
    a.width === b.width &&
    a.line === b.line &&
    a.passing === b.passing
  );
}

function tacticLabels(t: Tactics) {
  const find = <T extends string>(opts: { value: T; label: string }[], v: T): string =>
    opts.find((o) => o.value === v)?.label ?? v;
  return {
    mentality: find(MENTALITY_OPTIONS, t.mentality),
    pressing: find(PRESSING_OPTIONS, t.pressing),
    tempo: find(TEMPO_OPTIONS, t.tempo),
    width: find(WIDTH_OPTIONS, t.width),
    line: find(LINE_OPTIONS, t.line),
    passing: find(PASSING_OPTIONS, t.passing),
  };
}

function coachNote(t: Tactics, impact: Impact): string {
  const mLabel = MENTALITY_OPTIONS.find((o) => o.value === t.mentality)?.label ?? '';
  const mHint = MENTALITY_OPTIONS.find((o) => o.value === t.mentality)?.hint ?? '';
  const pLabel = PRESSING_OPTIONS.find((o) => o.value === t.pressing)?.label ?? '';
  const pHint = PRESSING_OPTIONS.find((o) => o.value === t.pressing)?.hint ?? '';
  let tail = '整体攻守均衡，可根据比分与对手临场微调。';
  if (impact.risk >= 68) {
    tail = '风险偏高：防线身后与转换失误容易被对手利用，领先后注意回收阵型。';
  } else if (impact.stamina >= 72) {
    tail = '消耗偏大：高位逼抢与快节奏会加速体能下降，注意轮换与恢复。';
  } else if (impact.risk <= 32) {
    tail = '取向稳健：阵型紧凑、失误风险低，但进攻端需要更多耐心。';
  }
  return `心态「${mLabel}」：${mHint}；压迫「${pLabel}」：${pHint}。${tail}`;
}

function opponentTip(t: Tactics | undefined): string {
  if (!t) return '对手战术未知，按自己的节奏踢。';
  if (t.pressing === 'high' || t.pressing === 'ultra') return '对手高位逼抢，出球要果断，可多用直传打身后。';
  if (t.mentality === 'defensive' || t.mentality === 'cautious') return '对手倾向收缩，耐心传导、拉开宽度并把握定位球。';
  if (t.mentality === 'attacking') return '对手大举压上，身后空间明显，稳守反击会很有效。';
  return '对手攻守均衡，中场控制权与转换效率将决定走向。';
}

/* ── Small pieces ────────────────────────────────────────────────────────── */

function FormationGlyph({ formation, active }: { formation: Formation; active: boolean }) {
  return (
    <svg className={`tp-glyph${active ? ' is-active' : ''}`} viewBox="0 0 40 52" aria-hidden="true">
      <rect x="2.5" y="2.5" width="35" height="47" rx="5" className="tp-glyph__field" />
      <line x1="2.5" y1="26" x2="37.5" y2="26" className="tp-glyph__line" />
      <circle cx="20" cy="26" r="4.8" className="tp-glyph__line" />
      {formation.slots.map((s) => (
        <circle key={s.id} cx={20 + s.y * 14.5} cy={4.5 + (1 - s.x) * 43} r="2.15" className="tp-glyph__dot" />
      ))}
    </svg>
  );
}

interface SegControlProps<T extends string> {
  label: string;
  en: string;
  hint: string;
  value: T;
  options: { value: T; label: string; hint: string }[];
  onChange: (value: T) => void;
}

function SegControl<T extends string>({ label, en, hint, value, options, onChange }: SegControlProps<T>) {
  return (
    <div className="tp-control">
      <div className="tp-control__head">
        <span className="tp-control__label">{label}</span>
        <span className="tp-control__en display">{en}</span>
        <span className="tp-control__hint" title={hint}>
          {hint}
        </span>
      </div>
      <div className="tp-seg" role="group" aria-label={label}>
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              className={`tp-seg__btn${active ? ' is-active' : ''}`}
              aria-pressed={active}
              title={opt.hint}
              onClick={() => onChange(opt.value)}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The vertical tactics board: mowing stripes, full markings, goals and subtle broadcast lighting. */
function PitchArt() {
  const stripes = Array.from({ length: 10 }, (_, i) => 24 + i * 63.2);
  return (
    <svg className="tp-pitch__art" viewBox="0 0 680 1000" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="tp-grass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#163a29" />
          <stop offset="46%" stopColor="#0e281c" />
          <stop offset="100%" stopColor="#081a12" />
        </linearGradient>
        <radialGradient id="tp-flood" cx="0.5" cy="0.08" r="0.85">
          <stop offset="0%" stopColor="#d2ff5c" stopOpacity="0.16" />
          <stop offset="42%" stopColor="#d2ff5c" stopOpacity="0.03" />
          <stop offset="100%" stopColor="#d2ff5c" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="tp-vignette" cx="0.5" cy="0.5" r="0.75">
          <stop offset="55%" stopColor="#000000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.48" />
        </radialGradient>
        <clipPath id="tp-field-clip">
          <rect x="24" y="24" width="632" height="952" rx="2" />
        </clipPath>
      </defs>

      <rect x="0" y="0" width="680" height="1000" fill="url(#tp-grass)" />
      <g clipPath="url(#tp-field-clip)">
        {stripes.map((x, i) =>
          i % 2 === 0 ? (
            <rect key={i} x={x} y="24" width="63.2" height="952" fill="rgba(210, 255, 92, 0.038)" />
          ) : null,
        )}
        <rect x="0" y="0" width="680" height="1000" fill="url(#tp-flood)" />
      </g>

      {/* goals + nets */}
      <g className="tp-pitch__net">
        <rect x="306" y="8" width="68" height="16" />
        <rect x="306" y="976" width="68" height="16" />
        {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
          <g key={i}>
            <line x1={306 + i * 8.5} y1="8" x2={306 + i * 8.5} y2="24" />
            <line x1={306 + i * 8.5} y1="976" x2={306 + i * 8.5} y2="992" />
          </g>
        ))}
        <line x1="306" y1="8" x2="374" y2="8" />
        <line x1="306" y1="992" x2="374" y2="992" />
        <line x1="306" y1="16" x2="374" y2="16" />
        <line x1="306" y1="984" x2="374" y2="984" />
      </g>

      {/* markings */}
      <g className="tp-pitch__lines">
        <rect x="24" y="24" width="632" height="952" />
        <line x1="24" y1="500" x2="656" y2="500" />
        <circle cx="340" cy="500" r="86" />
        <circle cx="340" cy="500" r="3.4" className="tp-pitch__fill" />
        {/* top box */}
        <rect x="152.5" y="24" width="375" height="150" />
        <rect x="255" y="24" width="170" height="50" />
        <circle cx="340" cy="124" r="3.2" className="tp-pitch__fill" />
        <path d="M 270 174 A 86 86 0 0 0 410 174" />
        {/* bottom box */}
        <rect x="152.5" y="826" width="375" height="150" />
        <rect x="255" y="926" width="170" height="50" />
        <circle cx="340" cy="876" r="3.2" className="tp-pitch__fill" />
        <path d="M 270 826 A 86 86 0 0 1 410 826" />
        {/* corners */}
        <path d="M 40 24 A 16 16 0 0 1 24 40" />
        <path d="M 640 24 A 16 16 0 0 0 656 40" />
        <path d="M 24 960 A 16 16 0 0 1 40 976" />
        <path d="M 640 976 A 16 16 0 0 1 656 960" />
        {/* goal frames */}
        <path d="M 306 24 L 306 8 L 374 8 L 374 24" className="tp-pitch__frame" />
        <path d="M 306 976 L 306 992 L 374 992 L 374 976" className="tp-pitch__frame" />
      </g>

      <text x="340" y="508" textAnchor="middle" className="tp-pitch__watermark">
        TOUCHLINE
      </text>
      <rect x="0" y="0" width="680" height="1000" fill="url(#tp-vignette)" pointerEvents="none" />
    </svg>
  );
}

/* ── Screen ──────────────────────────────────────────────────────────────── */

export function TacticsScreen() {
  const world = useGameStore((s) => s.world);
  const setHubTab = useGameStore((s) => s.setHubTab);
  const setUserFormation = useGameStore((s) => s.setUserFormation);
  const assignUserSlot = useGameStore((s) => s.assignUserSlot);
  const autoPickUserLineup = useGameStore((s) => s.autoPickUserLineup);
  const applyTacticPreset = useGameStore((s) => s.applyTacticPreset);
  const updateUserTactics = useGameStore((s) => s.updateUserTactics);
  const goMatchday = useGameStore((s) => s.goMatchday);
  const showToast = useGameStore((s) => s.showToast);

  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [listTab, setListTab] = useState<ListTab>('bench');

  const club = world ? getUserClub(world) : undefined;
  const setup = world?.setups[world.userClubId];
  const formationId: FormationId = setup?.formation ?? club?.formation ?? '4-3-3';
  const formation = getFormation(formationId);
  const tactics: Tactics = setup?.tactics ?? club?.tactics ?? DEFAULT_TACTICS;

  // A formation change rebuilds the XI, so any selected slot is stale.
  useEffect(() => {
    setSelectedSlotId(null);
  }, [formationId]);

  const nextFixture = world && club ? getUserFixture(world, world.currentRound) : undefined;
  const seasonOver = !!world && !nextFixture;

  const selectedSlot = selectedSlotId ? formation.slots.find((s) => s.id === selectedSlotId) : undefined;

  const xi = useMemo(() => {
    if (!world || !setup) return [] as { slotId: string; player: Player; fit: number }[];
    return formation.slots
      .map((slot) => {
        const pid = setup.starters[slot.id];
        const player = pid ? world.players[pid] : undefined;
        if (!player) return null;
        return { slotId: slot.id, player, fit: positionFit(player.position, slot.position) };
      })
      .filter((x): x is { slotId: string; player: Player; fit: number } => x !== null);
  }, [world, setup, formation]);

  if (!world || !club || !setup) return null;

  const squad = getUserSquad(world);
  const starterIds = new Set(Object.values(setup.starters));
  const benchIds = new Set(setup.bench);
  const benchPlayers = setup.bench.map((id) => world.players[id]).filter((p): p is Player => !!p);
  const reservePlayers = squad
    .filter((p) => !starterIds.has(p.id) && !benchIds.has(p.id))
    .sort((a, b) => {
      const aOut = a.injuryWeeks > 0 || a.suspension > 0 ? 1 : 0;
      const bOut = b.injuryWeeks > 0 || b.suspension > 0 ? 1 : 0;
      return aOut - bOut || b.ovr - a.ovr;
    });
  const listPlayers = listTab === 'bench' ? benchPlayers : reservePlayers;

  const xiAvg = xi.length ? xi.reduce((s, x) => s + x.player.ovr, 0) / xi.length : 0;
  const naturalCount = xi.filter((x) => x.fit >= 0.98).length;
  const activePreset = TACTIC_PRESETS.find((p) => tacticsEqual(p.tactics, tactics));
  const labels = tacticLabels(tactics);
  const impact = computeImpact(tactics);
  const pressOptions = PRESSING_OPTIONS.find((o) => o.value === tactics.pressing);
  const lineOptions = LINE_OPTIONS.find((o) => o.value === tactics.line);

  // Shape overlay positions: pressing trigger line and defensive line (top = down the pitch).
  const lineTopByLine: Record<Line, number> = { deep: 82, standard: 75, high: 66 };
  const pressTopByPress: Record<Pressing, number> = { low: 73, mid: 61, high: 51, ultra: 43 };
  const lineTop = lineTopByLine[tactics.line];
  const pressTop = Math.min(pressTopByPress[tactics.pressing], lineTop - 5);

  // Next opponent
  const opp = nextFixture
    ? world.clubs[nextFixture.homeId === club.id ? nextFixture.awayId : nextFixture.homeId]
    : undefined;
  const isHome = nextFixture ? nextFixture.homeId === club.id : true;
  const oppSetup = opp ? world.setups[opp.id] : undefined;
  const oppFormation = getFormation(oppSetup?.formation ?? opp?.formation ?? '4-3-3');
  const oppTactics = oppSetup?.tactics ?? opp?.tactics;
  const oppLabels = oppTactics ? tacticLabels(oppTactics) : undefined;
  const table = getTable(world);
  const oppRow = opp ? table.find((r) => r.clubId === opp.id) : undefined;
  const oppForm = opp ? getRecentForm(world, opp.id, 5) : [];

  /* ── Handlers ──────────────────────────────────────────────────────────── */

  const handleFormation = (next: FormationId) => {
    if (next === formationId) return;
    setSelectedSlotId(null);
    setUserFormation(next);
  };

  const handleAutoPick = () => {
    setSelectedSlotId(null);
    autoPickUserLineup();
  };

  const handleSlotClick = (slotId: string) => {
    if (!selectedSlotId) {
      setSelectedSlotId(slotId);
      return;
    }
    if (selectedSlotId === slotId) {
      setSelectedSlotId(null);
      return;
    }
    const incomingId = setup.starters[slotId];
    if (!incomingId) {
      setSelectedSlotId(slotId);
      return;
    }
    const res = assignUserSlot(selectedSlotId, incomingId);
    if (res.ok) {
      showToast(res.message, 'success');
      setSelectedSlotId(null);
    } else {
      showToast(res.message, 'error');
    }
  };

  const handlePickPlayer = (p: Player) => {
    if (!selectedSlotId || !selectedSlot) {
      showToast('请先点击场上的一个位置，再选择球员进行替换。', 'info');
      return;
    }
    const res = assignUserSlot(selectedSlotId, p.id);
    if (res.ok) {
      showToast(res.message, 'success');
      setSelectedSlotId(null);
    } else {
      showToast(res.message, 'error');
    }
  };

  const handleResetTactics = () => {
    applyTacticPreset({ ...DEFAULT_TACTICS });
    showToast('已恢复均衡默认指令。', 'success');
  };

  const impactRows: { key: string; label: string; en: string; value: number; tone: 'lime' | 'coral' | 'sky' | 'gold'; hint: string }[] = [
    { key: 'attack', label: '进攻威胁', en: 'ATTACK', value: impact.attack, tone: 'lime', hint: '射门、推进与前场投入的综合预期' },
    { key: 'defence', label: '防守稳固', en: 'DEFENCE', value: impact.defence, tone: 'sky', hint: '阵型紧凑度与身后保护的综合预期' },
    { key: 'stamina', label: '体能消耗', en: 'STAMINA', value: impact.stamina, tone: 'gold', hint: '压迫与节奏带来的体能负荷' },
    { key: 'risk', label: '失误风险', en: 'RISK', value: impact.risk, tone: 'coral', hint: '高位防线与直接传球带来的转换风险' },
  ];

  return (
    <div className="hp-page tp-page">
      <PageHeader
        eyebrow="TACTICS BOARD · 战术板"
        title="战术与首发"
        subtitle="点击场上位置选中，再从右侧替补或预备队选人换人；点击另一名首发可直接互换。所有调整即时生效并自动保存。"
        actions={
          <>
            <button type="button" className="btn btn--soft btn--sm tp-head-btn" onClick={handleAutoPick}>
              <Sparkles size={14} /> 自动选择最佳阵容
            </button>
            <button type="button" className="btn btn--primary btn--sm tp-head-btn" onClick={goMatchday}>
              {seasonOver ? '查看赛季总结' : '前往比赛日'} <ArrowRight size={14} />
            </button>
          </>
        }
      />

      <div className="tp-main">
        {/* ── Pitch ─────────────────────────────────────────────────────── */}
        <section className="hp-panel tp-panel tp-pitch-panel" aria-label="首发阵容战术板">
          <div className="tp-pitch-head">
            <div className="tp-pitch-head__left">
              <span className="tp-pitch-head__kicker display">STARTING XI</span>
              <h2 className="display-cn">
                {formation.name}
                <span>阵型</span>
              </h2>
              <span className="tp-pitch-head__meta">
                首发平均 OVR <strong className="num">{xiAvg.toFixed(1)}</strong>
                <i />
                本位 <strong className="num">{naturalCount}</strong> / 11
              </span>
            </div>
            <div className="tp-pitch-head__right">
              {selectedSlot ? (
                <div className="tp-selected">
                  <span className="tp-selected__tag">
                    <Crosshair size={12} /> 已选中 · {selectedSlot.label}
                  </span>
                  <button type="button" className="tp-selected__cancel" onClick={() => setSelectedSlotId(null)}>
                    取消选择
                  </button>
                </div>
              ) : (
                <span className="tp-pitch-head__hint">
                  <MousePointerClick size={13} /> 点击场上位置，再从右侧选人
                </span>
              )}
            </div>
          </div>

          <div className={`tp-pitch${selectedSlot ? ' has-selection' : ''}`}>
            <PitchArt />

            <div className="tp-pitch__corner tp-pitch__corner--top">
              <ArrowUp size={11} /> 进攻方向
            </div>
            <div className="tp-pitch__corner tp-pitch__corner--bottom">本方球门</div>

            {/* Tactical shape hints */}
            <div className="tp-shape" aria-hidden="true">
              <div className="tp-shape__zone" style={{ top: `${pressTop}%` }} />
              <div className="tp-shape__line tp-shape__line--press" style={{ top: `${pressTop}%` }}>
                <span>
                  压迫触发线 · {pressOptions?.label ?? labels.pressing}
                </span>
              </div>
              <div className="tp-shape__line tp-shape__line--def" style={{ top: `${lineTop}%` }}>
                <span>
                  防线 · {lineOptions?.label ?? labels.line}
                </span>
              </div>
            </div>

            {/* 11 slots */}
            {formation.slots.map((slot) => {
              const playerId = setup.starters[slot.id];
              const player = playerId ? world.players[playerId] : undefined;
              const isSelected = selectedSlotId === slot.id;
              const fit = player ? positionFit(player.position, slot.position) : 0;
              const tone = fitTone(fit);
              const top = 4 + (1 - Math.pow(slot.x, 0.9)) * 90;
              const left = 50 + slot.y * 46;
              const unavailable = !!player && (player.injuryWeeks > 0 || player.suspension > 0);
              return (
                <button
                  key={slot.id}
                  type="button"
                  className={`tp-slot tp-slot--${slot.line.toLowerCase()}${isSelected ? ' is-selected' : ''}${player ? '' : ' is-empty'}`}
                  data-fit={tone}
                  style={{ top: `${top}%`, left: `${left}%` }}
                  aria-pressed={isSelected}
                  aria-label={
                    player
                      ? `${slot.label}：${player.name}，能力值 ${player.ovr}，${FIT_LABEL[tone]}${isSelected ? '，已选中' : ''}`
                      : `${slot.label}：空缺`
                  }
                  onClick={() => handleSlotClick(slot.id)}
                >
                  {player ? (
                    <>
                      <span className="tp-slot__avatar">
                        <PlayerAvatar player={player} club={club} size={30} />
                        <span className="tp-slot__num num">{player.number}</span>
                      </span>
                      {tone !== 'natural' && <span className={`tp-slot__fit tp-slot__fit--${tone}`}>{FIT_LABEL[tone]}</span>}
                      {unavailable && (
                        <span className="tp-slot__out" title={player.injuryWeeks > 0 ? `伤缺 ${player.injuryWeeks} 周` : `停赛 ${player.suspension} 场`}>
                          !
                        </span>
                      )}
                      <span className="tp-slot__name">{shortName(player.name)}</span>
                      <span className="tp-slot__meta">
                        <b className="num">{player.ovr}</b>
                        <span>{slot.label}</span>
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="tp-slot__empty-plus">+</span>
                      <span className="tp-slot__name">{slot.label}</span>
                      <span className="tp-slot__meta">
                        <span>点击选人</span>
                      </span>
                    </>
                  )}
                </button>
              );
            })}
          </div>

          <div className="tp-pitch-foot">
            <div className="tp-fit-legend">
              <span className="tp-fit-legend__title">位置契合</span>
              <span className="tp-fit-legend__item">
                <i className="tp-fit-dot tp-fit-dot--natural" /> 本位
              </span>
              <span className="tp-fit-legend__item">
                <i className="tp-fit-dot tp-fit-dot--good" /> 熟练
              </span>
              <span className="tp-fit-legend__item">
                <i className="tp-fit-dot tp-fit-dot--ok" /> 客串
              </span>
              <span className="tp-fit-legend__item">
                <i className="tp-fit-dot tp-fit-dot--bad" /> 不熟
              </span>
            </div>
            <span className="tp-pitch-foot__hint">
              <Info size={12} /> 点击另一名首发可直接互换位置；客串球员会明显影响配合与防守站位。
            </span>
          </div>
        </section>

        {/* ── Side rail ─────────────────────────────────────────────────── */}
        <div className="tp-rail">
          <section className="hp-panel tp-panel tp-form-panel" aria-label="阵型选择">
            <PanelHead
              icon={<LayoutGrid size={16} />}
              eyebrow="FORMATION"
              title="阵型"
              meta={<span className="tp-meta-chip">{FORMATION_IDS.length} 套体系</span>}
            />
            <div className="tp-form-grid" role="group" aria-label="选择阵型">
              {FORMATION_IDS.map((id) => {
                const f = FORMATIONS[id];
                const active = id === formationId;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`tp-form-card${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => handleFormation(id)}
                  >
                    <FormationGlyph formation={f} active={active} />
                    <span className="tp-form-card__name display">{id}</span>
                    {active && <Check size={12} className="tp-form-card__check" />}
                  </button>
                );
              })}
            </div>
            <p className="tp-form-desc">
              <strong>{formation.name}</strong> · {formation.description}
            </p>
          </section>

          <section className="hp-panel tp-panel tp-list-panel" aria-label="替补与预备队">
            <div className="tp-list-head">
              <div className="tp-list-head__titles">
                <span className="eyebrow eyebrow--plain">BENCH &amp; RESERVES</span>
                <h2 className="display-cn">替补与预备</h2>
              </div>
              <div className="tp-list-tabs" role="tablist" aria-label="替补或预备队">
                <button
                  type="button"
                  role="tab"
                  aria-selected={listTab === 'bench'}
                  className={`tp-list-tab${listTab === 'bench' ? ' is-active' : ''}`}
                  onClick={() => setListTab('bench')}
                >
                  替补席 <span className="num">{benchPlayers.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={listTab === 'reserve'}
                  className={`tp-list-tab${listTab === 'reserve' ? ' is-active' : ''}`}
                  onClick={() => setListTab('reserve')}
                >
                  预备队 <span className="num">{reservePlayers.length}</span>
                </button>
              </div>
            </div>

            {selectedSlot ? (
              <div className="tp-pick-bar">
                <span className="tp-pick-bar__icon">
                  <Crosshair size={13} />
                </span>
                <div className="tp-pick-bar__text">
                  <span>正在为这个位置选人</span>
                  <strong>
                    {selectedSlot.label} · {selectedSlot.position}
                  </strong>
                </div>
                <button type="button" className="tp-pick-bar__cancel" onClick={() => setSelectedSlotId(null)}>
                  取消
                </button>
              </div>
            ) : (
              <div className="tp-pick-hint">
                <MousePointerClick size={13} />
                <span>先点击场上位置，再在这里点选球员完成换人；也可以直接点击另一名首发互换。</span>
              </div>
            )}

            <div className={`tp-list${selectedSlot ? ' is-picking' : ''}`} aria-label={listTab === 'bench' ? '替补席球员' : '预备队球员'}>
              {listPlayers.length === 0 && (
                <div className="tp-list-empty">
                  <Users size={18} />
                  <span>{listTab === 'bench' ? '替补席暂时没有球员' : '所有球员都已进入首发或替补席'}</span>
                </div>
              )}
              {listPlayers.map((p) => {
                const unavailable = p.injuryWeeks > 0 || p.suspension > 0;
                const fit = selectedSlot ? positionFit(p.position, selectedSlot.position) : 0;
                const tone = fitTone(fit);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`tp-player${selectedSlot ? ' is-target' : ''}${unavailable ? ' is-out' : ''}`}
                    onClick={() => handlePickPlayer(p)}
                    aria-label={`${p.name}，${POSITION_LABELS[p.position]}，能力值 ${p.ovr}${
                      selectedSlot ? `，对${selectedSlot.label}的契合度：${FIT_LABEL[tone]}` : ''
                    }`}
                    title={selectedSlot ? `点击将 ${p.name} 放入 ${selectedSlot.label}` : '先点击场上位置，再点击球员'}
                  >
                    <PlayerAvatar player={p} club={club} size={30} />
                    <span className="tp-player__text">
                      <strong>{p.name}</strong>
                      <span>
                        <i className="num">#{p.number}</i> · {POSITION_LABELS[p.position]} · {p.nationality}
                      </span>
                    </span>
                    <span className="tp-player__right">
                      {unavailable ? (
                        <span className="hp-tag hp-tag--coral tp-player__out">
                          {p.injuryWeeks > 0 ? `伤缺 ${p.injuryWeeks} 周` : `停赛 ${p.suspension} 场`}
                        </span>
                      ) : selectedSlot ? (
                        <span className={`tp-fit-badge tp-fit-badge--${tone}`}>
                          <i className={`tp-fit-dot tp-fit-dot--${tone}`} />
                          {FIT_LABEL[tone]}
                        </span>
                      ) : null}
                      <OvrVal value={p.ovr} />
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="tp-list-foot">
              <span>
                <Info size={11} /> 伤停球员无法出场；换下首发后，助理教练会自动重排替补席。
              </span>
            </div>
          </section>
        </div>
      </div>

      {/* ── Tactical presets ────────────────────────────────────────────── */}
      <section className="hp-panel tp-panel tp-presets-panel" aria-label="战术风格预设">
        <PanelHead
          icon={<Flame size={16} />}
          eyebrow="TACTICAL STYLE"
          title="战术风格预设"
          meta={
            <span className={`tp-current${activePreset ? ' is-preset' : ''}`}>
              {activePreset ? `当前 · ${activePreset.name}` : '当前 · 自定义战术'}
            </span>
          }
          action={
            <button type="button" className="tp-reset" onClick={handleResetTactics} title="恢复均衡默认指令">
              <RotateCcw size={12} /> 恢复均衡默认
            </button>
          }
        />
        <div className="tp-presets" role="group" aria-label="选择战术风格预设">
          {TACTIC_PRESETS.map((preset) => {
            const active = tacticsEqual(preset.tactics, tactics);
            const Icon = PRESET_ICONS[preset.id] ?? Flame;
            const pl = tacticLabels(preset.tactics);
            return (
              <button
                key={preset.id}
                type="button"
                className={`tp-preset${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => applyTacticPreset(preset.tactics)}
              >
                <span className="tp-preset__top">
                  <span className="tp-preset__icon">
                    <Icon size={15} />
                  </span>
                  <strong>{preset.name}</strong>
                  {active && <Check size={13} className="tp-preset__check" />}
                </span>
                <span className="tp-preset__tagline">{preset.tagline}</span>
                <span className="tp-preset__chips">
                  <i>{pl.mentality}</i>
                  <i>{pl.pressing}压迫</i>
                  <i>{pl.tempo}节奏</i>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ── Controls + readout ──────────────────────────────────────────── */}
      <div className="tp-bottom">
        <section className="hp-panel tp-panel tp-controls-panel" aria-label="比赛指令">
          <PanelHead
            icon={<SlidersHorizontal size={16} />}
            eyebrow="TEAM INSTRUCTIONS"
            title="比赛指令"
            meta={<span className="tp-meta-chip">即时生效 · 自动保存</span>}
          />
          <div className="tp-controls">
            <SegControl<Mentality>
              label="心态"
              en="MENTALITY"
              value={tactics.mentality}
              options={MENTALITY_OPTIONS}
              hint={MENTALITY_OPTIONS.find((o) => o.value === tactics.mentality)?.hint ?? ''}
              onChange={(v) => updateUserTactics({ mentality: v })}
            />
            <SegControl<Pressing>
              label="压迫"
              en="PRESSING"
              value={tactics.pressing}
              options={PRESSING_OPTIONS}
              hint={PRESSING_OPTIONS.find((o) => o.value === tactics.pressing)?.hint ?? ''}
              onChange={(v) => updateUserTactics({ pressing: v })}
            />
            <SegControl<Tempo>
              label="节奏"
              en="TEMPO"
              value={tactics.tempo}
              options={TEMPO_OPTIONS}
              hint={TEMPO_OPTIONS.find((o) => o.value === tactics.tempo)?.hint ?? ''}
              onChange={(v) => updateUserTactics({ tempo: v })}
            />
            <SegControl<Width>
              label="宽度"
              en="WIDTH"
              value={tactics.width}
              options={WIDTH_OPTIONS}
              hint={WIDTH_OPTIONS.find((o) => o.value === tactics.width)?.hint ?? ''}
              onChange={(v) => updateUserTactics({ width: v })}
            />
            <SegControl<Line>
              label="防线"
              en="DEFENSIVE LINE"
              value={tactics.line}
              options={LINE_OPTIONS}
              hint={LINE_OPTIONS.find((o) => o.value === tactics.line)?.hint ?? ''}
              onChange={(v) => updateUserTactics({ line: v })}
            />
            <SegControl<PassingStyle>
              label="传球"
              en="PASSING"
              value={tactics.passing}
              options={PASSING_OPTIONS}
              hint={PASSING_OPTIONS.find((o) => o.value === tactics.passing)?.hint ?? ''}
              onChange={(v) => updateUserTactics({ passing: v })}
            />
          </div>
          <div className="tp-controls-foot">
            <Info size={12} />
            <span>
              当前风格：<strong>{labels.mentality}</strong>心态 · <strong>{labels.pressing}</strong>压迫 ·{' '}
              <strong>{labels.tempo}</strong>节奏 · <strong>{labels.width}</strong>宽度 · <strong>{labels.line}</strong>防线 ·{' '}
              <strong>{labels.passing}</strong>传球。所有指令在比赛与战术板中即时生效。
            </span>
          </div>
        </section>

        <div className="tp-readout-col">
          <section className="hp-panel tp-panel tp-readout-panel" aria-label="战术解读">
            <PanelHead icon={<Gauge size={16} />} eyebrow="TACTICAL READOUT" title="战术解读" />
            <div className="tp-impact">
              {impactRows.map((row) => (
                <div className="tp-impact__row" key={row.key} title={row.hint}>
                  <div className="tp-impact__head">
                    <span className="tp-impact__label">{row.label}</span>
                    <span className="tp-impact__en display">{row.en}</span>
                    <span className="tp-impact__value num">{row.value}</span>
                  </div>
                  <Meter value={row.value} tone={row.tone} label={`${row.label} ${row.value}`} />
                </div>
              ))}
            </div>
            <div className="tp-coach-note">
              <span className="tp-coach-note__icon">
                <Shield size={14} />
              </span>
              <p>{coachNote(tactics, impact)}</p>
            </div>
          </section>

          <section className="hp-panel tp-panel tp-next-panel" aria-label="下一个对手">
            {nextFixture && opp ? (
              <>
                <div className="tp-next-head">
                  <span className="eyebrow eyebrow--lime">NEXT OPPONENT</span>
                  <span className="tp-next-when">
                    {roundLabel(nextFixture.round)} · {formatDateShort(nextFixture.date)} {formatWeekday(nextFixture.date)} ·{' '}
                    {isHome ? '主场' : '客场'}
                  </span>
                </div>
                <div className="tp-next-main">
                  <Crest club={opp} size={40} />
                  <div className="tp-next-info">
                    <strong className="display-cn">{opp.name}</strong>
                    <span>
                      联赛第 {oppRow?.position ?? '—'} 名 · 近 5 场{' '}
                      {oppForm.length
                        ? oppForm.map((f) => (f === 'W' ? '胜' : f === 'D' ? '平' : '负')).join('')
                        : '暂无'}
                    </span>
                  </div>
                  <div className="tp-next-tags">
                    <span className="tp-next-tag">{oppFormation.name}</span>
                    {oppLabels && (
                      <>
                        <span className="tp-next-tag">{oppLabels.mentality}</span>
                        <span className="tp-next-tag">{oppLabels.pressing}压迫</span>
                      </>
                    )}
                  </div>
                </div>
                <p className="tp-next-tip">
                  <Info size={12} /> {opponentTip(oppTactics)}
                </p>
                <div className="tp-next-foot">
                  <span>
                    对手惯用 <strong>{oppFormation.name}</strong> · {opp.expectationLabel}
                  </span>
                  <button type="button" className="tp-next-link" onClick={() => setHubTab('fixtures')}>
                    查看赛程 <ArrowRight size={12} />
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="tp-next-head">
                  <span className="eyebrow eyebrow--lime">SEASON COMPLETE</span>
                </div>
                <div className="tp-next-done">
                  <strong>本赛季赛程已全部结束</strong>
                  <p>前往赛季总结查看最终排名与董事会评估，或继续调整阵容备战新赛季。</p>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={goMatchday}>
                    查看赛季总结 <ArrowRight size={13} />
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

export default TacticsScreen;
