import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Clock,
  FastForward,
  MapPin,
  Play,
  Shield,
  Sparkles,
  Star,
  Swords,
  Users,
  Zap,
} from 'lucide-react';
import { Brand } from '../components/ui/Brand';
import { Crest } from '../components/ui/Crest';
import { FormDots } from '../components/ui/FormDots';
import { PlayerAvatar } from '../components/ui/PlayerAvatar';
import {
  MENTALITY_OPTIONS,
  POSITION_LABELS,
  PRESSING_OPTIONS,
} from '../game/constants';
import { getFormation } from '../game/formations';
import {
  formatDate,
  formatWeekday,
  fitnessLabel,
  moraleLabel,
  shortName,
} from '../game/format';
import { useGameStore } from '../game/store';
import {
  getRecentForm,
  getSquad,
  getUserClub,
  getUserFixture,
  getUserSetup,
  getUserSquad,
} from '../game/selectors';
import type { Player, TeamSetup } from '../game/types';
import './MatchdayScreen.css';

function TeamSheet({
  setup,
  players,
  side,
  isUser,
}: {
  setup: TeamSetup;
  players: Record<string, Player>;
  side: 'home' | 'away';
  isUser: boolean;
}) {
  const formation = getFormation(setup.formation);
  const starters = formation.slots
    .map((slot) => ({ slot, player: players[setup.starters[slot.id]] }))
    .filter((x): x is { slot: (typeof formation.slots)[number]; player: Player } => !!x.player);
  const bench = setup.bench.map((id) => players[id]).filter((p): p is Player => !!p);

  return (
    <div className="md-sheet">
      <div className={`md-sheet__pitch md-sheet__pitch--${side}`}>
        <div className="md-sheet__pitch-bg" aria-hidden="true">
          <div className="md-sheet__stripe" />
          <div className="md-sheet__stripe" />
          <div className="md-sheet__stripe" />
          <div className="md-sheet__stripe" />
          <div className="md-sheet__circle" />
          <div className="md-sheet__box" />
        </div>
        <div className="md-sheet__pitch-label display">STARTING XI · {formation.id}</div>
        {starters.map(({ slot, player }) => {
          const leftPct = side === 'home' ? 8 + slot.x * 84 : 92 - slot.x * 84;
          const topPct = 12 + ((slot.y + 1) / 2) * 76;
          return (
            <div
              key={slot.id}
              className={`md-sheet__slot ${player.injuryWeeks > 0 ? 'is-injured' : ''}`}
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
            >
              <PlayerAvatar player={player} club={undefined} size={34} ring={isUser} />
              <span className="md-sheet__num num">{player.number}</span>
              <span className="md-sheet__name" title={player.name}>{shortName(player.name)}</span>
              <span className="md-sheet__role">{POSITION_LABELS[slot.position]}</span>
              <span className="md-sheet__ovr num">{player.ovr}</span>
            </div>
          );
        })}
      </div>
      <div className="md-sheet__list">
        {starters.map(({ slot, player }) => (
          <div key={slot.id} className="md-sheet__row">
            <span className="md-sheet__row-num num">{player.number}</span>
            <span className="md-sheet__row-pos">{slot.label}</span>
            <span className="md-sheet__row-name">{player.name}</span>
            {player.isStar && <Star size={11} className="md-sheet__row-star" fill="currentColor" />}
            <span className="md-sheet__row-ovr num">{player.ovr}</span>
          </div>
        ))}
      </div>
      {bench.length > 0 && (
        <div className="md-sheet__bench">
          <div className="eyebrow eyebrow--plain">替补席 · BENCH</div>
          <div className="md-sheet__bench-list">
            {bench.map((p) => (
              <span key={p.id} className="md-sheet__bench-item">
                <i className="num">{p.number}</i> {p.name} <em>{POSITION_LABELS[p.position]}</em>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function MatchdayScreen() {
  const world = useGameStore((s) => s.world);
  const goHub = useGameStore((s) => s.goHub);
  const setScreen = useGameStore((s) => s.setScreen);
  const startLiveMatch = useGameStore((s) => s.startLiveMatch);
  const quickSimUserMatch = useGameStore((s) => s.quickSimUserMatch);

  if (!world) return null;
  const userClub = getUserClub(world);
  const fixture = getUserFixture(world);
  if (!fixture) {
    return (
      <div className="md md--empty">
        <header className="md__nav">
          <button type="button" className="md__back" onClick={() => goHub('dashboard')}>
            <ArrowLeft size={15} /> 返回俱乐部
          </button>
          <Brand size="sm" showSub={false} />
        </header>
        <div className="md__empty">
          <h1 className="display-cn">本赛季的比赛已经全部结束。</h1>
          <p>去看看董事会如何评价这个赛季吧。</p>
          <button type="button" className="btn btn--primary" onClick={() => setScreen('season-end')}>
            查看赛季总结 <ArrowRight size={15} />
          </button>
        </div>
      </div>
    );
  }

  const home = world.clubs[fixture.homeId];
  const away = world.clubs[fixture.awayId];
  const isHome = fixture.homeId === userClub.id;
  const opp = isHome ? away : home;
  const oppId = opp.id;
  const userSetup = world.setups[world.userClubId];
  const oppSetup = world.setups[oppId];
  const userPlayers = world.players;
  const userSquad = getUserSquad(world);
  const oppSquad = getSquad(world, oppId);
  const userForm = getRecentForm(world, world.userClubId, 5);
  const oppForm = getRecentForm(world, oppId, 5);
  const oppStars = [...oppSquad].sort((a, b) => b.ovr - a.ovr).slice(0, 3);
  const userStars = [...userSquad].sort((a, b) => b.ovr - a.ovr).slice(0, 3);
  const userXI = getFormation(userSetup.formation)
    .slots.map((s) => userPlayers[userSetup.starters[s.id]])
    .filter((p): p is Player => !!p);
  const oppXI = getFormation(oppSetup.formation)
    .slots.map((s) => userPlayers[oppSetup.starters[s.id]])
    .filter((p): p is Player => !!p);
  const userAvgOvr = userXI.length ? userXI.reduce((s, p) => s + p.ovr, 0) / userXI.length : 0;
  const oppAvgOvr = oppXI.length ? oppXI.reduce((s, p) => s + p.ovr, 0) / oppXI.length : 0;
  const userAvgFitness = userXI.length ? userXI.reduce((s, p) => s + p.fitness, 0) / userXI.length : 0;
  const userAvgMorale = userXI.length ? userXI.reduce((s, p) => s + p.morale, 0) / userXI.length : 0;
  const unavailable = userSquad.filter((p) => p.injuryWeeks > 0 || p.suspension > 0);
  const tired = userXI.filter((p) => p.fitness < 65);
  const mentality = MENTALITY_OPTIONS.find((m) => m.value === userSetup.tactics.mentality);
  const pressing = PRESSING_OPTIONS.find((p) => p.value === userSetup.tactics.pressing);
  const oppMentality = MENTALITY_OPTIONS.find((m) => m.value === oppSetup.tactics.mentality);
  const isHomeFixture = isHome;

  const tips: { tone: 'warn' | 'info' | 'good'; text: string }[] = [];
  if (unavailable.length) {
    tips.push({ tone: 'warn', text: `缺阵：${unavailable.map((p) => `${p.name}（${p.injuryWeeks > 0 ? `伤 ${p.injuryWeeks} 周` : `停赛 ${p.suspension} 场`}）`).join('、')}。替补席需要有人站出来。` });
  }
  if (tired.length) {
    tips.push({ tone: 'warn', text: `${tired.map((p) => p.name).join('、')} 的体能低于 65，比赛后半段可能影响冲刺与回防，留意换人时机。` });
  }
  if (oppStars[0]) {
    tips.push({ tone: 'info', text: `${opp.name} 的核心是 ${oppStars[0].name}（${POSITION_LABELS[oppStars[0].position]}，能力值 ${oppStars[0].ovr}）。尽量切断给他的传球线路，别让他舒服地转身。` });
  }
  if (oppForm.length) {
    const wins = oppForm.filter((f) => f === 'W').length;
    if (wins >= 3) tips.push({ tone: 'warn', text: `对手近 5 场拿下 ${wins} 胜，状态正热。开局要稳住，别被他们的节奏带着走。` });
    else if (wins <= 1) tips.push({ tone: 'good', text: `对手近 5 场仅 ${wins} 胜，防线并不稳定。我们可以主动压上，争取先声夺人。` });
  }
  tips.push({ tone: 'info', text: `对手预计以 ${oppSetup.formation} 出战，心态「${oppMentality?.label ?? '均衡'}」。我们的 ${userSetup.formation} 在${isHome ? '主场' : '客场'}需要${userAvgOvr >= oppAvgOvr ? '把实力优势转化为进球' : '保持阵型紧凑，耐心寻找反击'}。` });
  const displayTips = tips.slice(0, 4);

  const handleStart = () => {
    const ok = startLiveMatch();
    if (!ok) goHub('dashboard');
  };

  const handleQuick = () => {
    quickSimUserMatch();
  };

  return (
    <div className="md">
      <div className="md__bg" aria-hidden="true">
        <div className="md__bg-glow" />
        <div className="md__bg-lines" />
      </div>

      <header className="md__nav">
        <div className="md__nav-left">
          <button type="button" className="md__back" onClick={() => goHub('dashboard')}>
            <ArrowLeft size={15} /> 返回俱乐部
          </button>
          <Brand size="sm" />
        </div>
        <div className="md__nav-center">
          <span className="chip chip--lime"><Play size={10} fill="currentColor" /> MATCHDAY</span>
          <span className="md__nav-round">第 {fixture.round + 1} 轮 · {world.seasonLabel}</span>
        </div>
        <div className="md__nav-right">
          <span className="md__nav-venue"><MapPin size={13} /> {home.stadium}</span>
        </div>
      </header>

      <main className="md__main">
        <section className="md-hero">
          <div className="md-hero__bg" aria-hidden="true">
            <div className="md-hero__beam" />
            <div className="md-hero__halfway" />
          </div>
          <div className="md-hero__top">
            <div className="eyebrow eyebrow--lime">MATCHDAY {String(fixture.round + 1).padStart(2, '0')} · 赛前简报</div>
            <div className="md-hero__when">
              <CalendarDays size={14} />
              <strong>{formatDate(fixture.date)}</strong>
              <span>{formatWeekday(fixture.date)} · 19:35 开球</span>
            </div>
          </div>

          <div className="md-hero__matchup">
            <div className={`md-hero__team ${isHome ? 'is-user' : ''}`}>
              <div className="md-hero__team-label">
                <span>{isHome ? '主队 · 我的球队' : '主队'}</span>
                {isHome && <em>HOME</em>}
              </div>
              <div className="md-hero__team-main">
                <Crest club={home} size={92} />
                <div>
                  <h2 className="md-hero__name display-cn">{home.name}</h2>
                  <div className="md-hero__en display">{home.englishName}</div>
                  <div className="md-hero__form">
                    <span className="faint">近 5 场</span>
                    <FormDots form={isHome ? userForm : oppForm} />
                  </div>
                </div>
              </div>
              <div className="md-hero__team-meta">
                <span><Shield size={12} /> {home.formation}</span>
                <span><Users size={12} /> 平均能力 {isHome ? userAvgOvr.toFixed(1) : oppAvgOvr.toFixed(1)}</span>
                <span><MapPin size={12} /> {home.city}</span>
              </div>
            </div>

            <div className="md-hero__center">
              <div className="md-hero__vs display">VS</div>
              <div className="md-hero__time num">19:35</div>
              <div className="md-hero__round">第 {fixture.round + 1} 轮</div>
              <div className="md-hero__venue">{home.stadium} · {home.capacity.toLocaleString('en-US')} 人</div>
              <div className="md-hero__center-line" />
              <div className="md-hero__compare">
                <div className="md-hero__compare-row">
                  <span>{isHome ? home.code : away.code}</span>
                  <strong className="num">{isHome ? userAvgOvr.toFixed(0) : oppAvgOvr.toFixed(0)}</strong>
                </div>
                <div className="md-hero__compare-bar">
                  <i style={{ width: `${Math.min(88, Math.max(12, (userAvgOvr / (userAvgOvr + oppAvgOvr || 1)) * 100))}%` }} />
                </div>
                <div className="md-hero__compare-row">
                  <span>{isHome ? away.code : home.code}</span>
                  <strong className="num">{isHome ? oppAvgOvr.toFixed(0) : userAvgOvr.toFixed(0)}</strong>
                </div>
              </div>
            </div>

            <div className={`md-hero__team md-hero__team--away ${!isHome ? 'is-user' : ''}`}>
              <div className="md-hero__team-label">
                {!isHome && <em>AWAY</em>}
                <span>{!isHome ? '客队 · 我的球队' : '客队'}</span>
              </div>
              <div className="md-hero__team-main">
                <Crest club={away} size={92} />
                <div>
                  <h2 className="md-hero__name display-cn">{away.name}</h2>
                  <div className="md-hero__en display">{away.englishName}</div>
                  <div className="md-hero__form">
                    <span className="faint">近 5 场</span>
                    <FormDots form={!isHome ? userForm : oppForm} />
                  </div>
                </div>
              </div>
              <div className="md-hero__team-meta">
                <span><Shield size={12} /> {away.formation}</span>
                <span><Users size={12} /> 平均能力 {!isHome ? userAvgOvr.toFixed(1) : oppAvgOvr.toFixed(1)}</span>
                <span><MapPin size={12} /> {away.city}</span>
              </div>
            </div>
          </div>
        </section>

        <div className="md__grid">
          <section className="md-card md-card--lineup">
            <div className="md-card__head">
              <div>
                <span className="eyebrow eyebrow--plain"><Users size={12} /> 更衣室 · TEAM SHEET</span>
                <h3>我们的首发</h3>
              </div>
              <button type="button" className="md-link" onClick={() => goHub('tactics')}>
                调整战术与阵容 <ChevronRight size={14} />
              </button>
            </div>
            <div className="md__lineup-meta">
              <span className="chip chip--lime">{userSetup.formation}</span>
              <span className="chip">心态 · {mentality?.label ?? '均衡'}</span>
              <span className="chip">压迫 · {pressing?.label ?? '中位'}</span>
              <span className="chip">体能 · {fitnessLabel(userAvgFitness).label}</span>
              <span className="chip">士气 · {moraleLabel(userAvgMorale).label}</span>
            </div>
            <TeamSheet setup={userSetup} players={userPlayers} side={isHome ? 'home' : 'away'} isUser />
          </section>

          <div className="md__side">
            <section className="md-card">
              <div className="md-card__head">
                <div>
                  <span className="eyebrow eyebrow--plain"><Swords size={12} /> 对手情报 · SCOUTING</span>
                  <h3>{opp.name}</h3>
                </div>
                <Crest club={opp} size={38} />
              </div>
              <div className="md-scout">
                <div className="md-scout__row">
                  <span>预计阵型</span>
                  <strong>{oppSetup.formation} · {oppMentality?.label ?? '均衡'}</strong>
                </div>
                <div className="md-scout__row">
                  <span>近期状态</span>
                  <FormDots form={oppForm} emptyLabel="暂无" />
                </div>
                <div className="md-scout__row">
                  <span>平均能力</span>
                  <strong className="num">{oppAvgOvr.toFixed(1)}</strong>
                </div>
                <div className="md-scout__row">
                  <span>董事会目标</span>
                  <strong>{opp.expectationLabel}</strong>
                </div>
              </div>
              <div className="md-scout__stars-title">
                <span className="eyebrow eyebrow--plain"><Star size={11} /> 需要重点盯防</span>
              </div>
              <div className="md-scout__stars">
                {oppStars.map((p) => (
                  <div key={p.id} className="md-scout__star">
                    <PlayerAvatar player={p} club={opp} size={34} />
                    <div>
                      <strong>{p.name}</strong>
                      <span>{POSITION_LABELS[p.position]} · {p.age} 岁 · {p.nationality}</span>
                    </div>
                    <em className="num">{p.ovr}</em>
                  </div>
                ))}
              </div>
            </section>

            <section className="md-card md-card--tips">
              <div className="md-card__head">
                <div>
                  <span className="eyebrow eyebrow--plain"><Sparkles size={12} /> 助理教练 · 周启明</span>
                  <h3>赛前提醒</h3>
                </div>
                <span className="md__quote-mark display">“</span>
              </div>
              <div className="md-tips">
                {displayTips.map((tip, i) => (
                  <div key={i} className={`md-tip md-tip--${tip.tone}`}>
                    {tip.tone === 'warn' ? <AlertTriangle size={13} /> : tip.tone === 'good' ? <Zap size={13} /> : <Shield size={13} />}
                    <span>{tip.text}</span>
                  </div>
                ))}
              </div>
              <div className="md-tips__foot">
                <Clock size={12} /> 比赛将实时进行，可在比赛中暂停、换人与调整战术。
              </div>
            </section>
          </div>
        </div>
      </main>

      <div className="md__dock">
        <div className="md__dock-inner">
          <div className="md__dock-info">
            <div className="md__dock-icon"><ClipboardList size={17} /></div>
            <div>
              <strong>{userClub.name} · {userSetup.formation}</strong>
              <span>{isHome ? '主场' : '客场'}对阵 {opp.name} · {formatDate(fixture.date)} 19:35</span>
            </div>
          </div>
          <div className="md__dock-actions">
            <button type="button" className="btn btn--ghost" onClick={() => goHub('tactics')}>
              <ClipboardList size={14} /> 战术调整
            </button>
            <button type="button" className="btn btn--ghost md__dock-sim" onClick={handleQuick}>
              <FastForward size={14} /> 快速模拟
            </button>
            <button type="button" className="btn btn--primary md__dock-start" onClick={handleStart}>
              <Play size={15} fill="currentColor" /> 开始比赛 <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default MatchdayScreen;
