import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BatteryCharging,
  Check,
  ClipboardList,
  Dumbbell,
  Feather,
  FileText,
  Flag,
  Flame,
  Gauge,
  HeartPulse,
  Info,
  Scale,
  Shield,
  Target,
  TrendingUp,
  Workflow,
} from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { PlayerAvatar } from '../../components/ui/PlayerAvatar';
import {
  ATTR_LABELS,
  TRAINING_FOCUS_OPTIONS,
  TRAINING_INTENSITY_OPTIONS,
} from '../../game/constants';
import {
  fitnessLabel,
  formatDateShort,
  moraleLabel,
} from '../../game/format';
import {
  getSortedInbox,
  getSquadStatus,
  getUserClub,
  getUserSquad,
  roundLabel,
} from '../../game/selectors';
import { getSquadFitness, getSquadMorale } from '../../game/tactics';
import { useGameStore } from '../../game/store';
import type { TrainingFocus, TrainingIntensity } from '../../game/types';
import { EmptyState, Meter, PanelHead, StatStrip } from './PageBits';
import './hub-pages.css';

const FOCUS_ICONS: Record<TrainingFocus, typeof Target> = {
  balanced: Scale,
  attack: Target,
  defence: Shield,
  possession: Workflow,
  fitness: HeartPulse,
  setpieces: Flag,
  recovery: BatteryCharging,
};

const INTENSITY_ICONS: Record<TrainingIntensity, typeof Feather> = {
  light: Feather,
  normal: Activity,
  intense: Flame,
};

const RISK_WORD: Record<TrainingIntensity, { label: string; tone: 'lime' | 'gold' | 'coral' }> = {
  light: { label: '低', tone: 'lime' },
  normal: { label: '中', tone: 'gold' },
  intense: { label: '高', tone: 'coral' },
};

const INTENSITY_TIPS: Record<TrainingIntensity, string> = {
  light: '轻量训练以恢复为主，成长速度较慢，适合密集赛程或体能透支阶段。',
  normal: '标准强度适合常规赛程，保持稳定成长与可控的伤病风险。',
  intense: '高强度训练会显著提高成长速度，但每轮训练中球员受伤的概率也会上升；请留意体能状况与伤停名单。',
};

export function TrainingScreen() {
  const world = useGameStore((s) => s.world);
  const setTrainingFocus = useGameStore((s) => s.setTrainingFocus);
  const setTrainingIntensity = useGameStore((s) => s.setTrainingIntensity);
  const setHubTab = useGameStore((s) => s.setHubTab);
  const showToast = useGameStore((s) => s.showToast);

  if (!world) return null;
  const club = getUserClub(world);
  const squad = getUserSquad(world);
  const plan = world.training;
  const focusOpt = TRAINING_FOCUS_OPTIONS.find((o) => o.value === plan.focus) ?? TRAINING_FOCUS_OPTIONS[0];
  const intensityOpt =
    TRAINING_INTENSITY_OPTIONS.find((o) => o.value === plan.intensity) ?? TRAINING_INTENSITY_OPTIONS[1];
  const risk = RISK_WORD[plan.intensity];
  const growth = intensityOpt.growth;
  const recovery = 10 + (plan.focus === 'recovery' ? 8 : 0) - intensityOpt.fatigue;
  const riskPct = Math.round((intensityOpt.knockRisk / 0.08) * 100);

  const status = getSquadStatus(world);
  const avgFitness = getSquadFitness(squad);
  const avgMorale = getSquadMorale(squad);
  const fitnessDist = { great: 0, good: 0, ok: 0, low: 0 };
  const moraleDist = { great: 0, good: 0, ok: 0, low: 0 };
  for (const p of squad) {
    fitnessDist[fitnessLabel(p.fitness).tone] += 1;
    moraleDist[moraleLabel(p.morale).tone] += 1;
  }
  const tired = [...status.tired].sort((a, b) => a.fitness - b.fitness);
  const lowMorale = squad.filter((p) => p.morale < 52).sort((a, b) => a.morale - b.morale);
  const injured = [...status.injured].sort((a, b) => b.injuryWeeks - a.injuryWeeks);
  const suspended = status.suspended.filter((p) => !injured.some((i) => i.id === p.id));
  const outList = [
    ...injured.map((p) => ({ p, label: `伤缺 ${p.injuryWeeks} 周` })),
    ...suspended.map((p) => ({ p, label: `停赛 ${p.suspension} 场` })),
  ];

  const sortedInbox = getSortedInbox(world);
  const trainingMsg = sortedInbox.find((m) => m.tag === 'training');
  const report = world.lastReport?.training;
  const coachName = trainingMsg?.from ?? '体能教练';
  const reportRound = report ? report.round : trainingMsg?.round;

  const handleFocus = (focus: TrainingFocus, label: string) => {
    if (focus === plan.focus) return;
    setTrainingFocus(focus);
    showToast(`训练重点已设为「${label}」。`, 'success');
  };
  const handleIntensity = (intensity: TrainingIntensity, label: string) => {
    if (intensity === plan.intensity) return;
    setTrainingIntensity(intensity);
    showToast(`训练强度已调整为「${label}」。`, 'success');
  };

  return (
    <div className="hp-page tn-page">
      <PageHeader
        eyebrow="TRAINING GROUND · 训练基地"
        title="训练计划"
        subtitle={`${world.seasonLabel} · 为球队安排本周的训练重点与强度。所有调整即时生效并自动保存，训练效果会在每轮比赛结束后结算。`}
        actions={
          <>
            <span className="hp-head-chip">
              <Check size={13} /> 计划即时生效 · <strong>自动保存</strong>
            </span>
            <button type="button" className="btn btn--ghost btn--sm tn-head-btn" onClick={() => setHubTab('inbox')}>
              <FileText size={14} /> 查看收件箱
            </button>
          </>
        }
      />

      <div className="hp-note tn-settle-note">
        <Info size={14} />
        <span>
          <strong>结算时机：</strong>训练计划即时生效，效果在<strong>每轮比赛结束后</strong>统一结算——属性成长、体能恢复与训练伤病风险都会在下一轮开始前生效，体能教练会生成训练周报并发送到收件箱。
        </span>
      </div>

      <StatStrip
        ariaLabel="本周训练计划概览"
        items={[
          {
            key: 'focus',
            label: '训练重点',
            english: 'FOCUS',
            value: <span className="tn-stat-cn">{focusOpt.label}</span>,
            icon: <Dumbbell size={15} />,
            tone: 'lime',
            sub: focusOpt.desc,
          },
          {
            key: 'intensity',
            label: '训练强度',
            english: 'INTENSITY',
            value: <span className="tn-stat-cn">{intensityOpt.label}</span>,
            icon: <Flame size={15} />,
            sub: intensityOpt.desc,
          },
          {
            key: 'growth',
            label: '成长倍率',
            english: 'GROWTH',
            value: `×${growth.toFixed(2)}`,
            unit: '倍',
            icon: <TrendingUp size={15} />,
            tone: 'lime',
            sub: (
              <>
                属性提升概率倍率 · 每轮结算时生效
              </>
            ),
          },
          {
            key: 'risk',
            label: '训练伤病风险',
            english: 'KNOCK RISK',
            value: <span className="tn-stat-cn">{risk.label}</span>,
            icon: <AlertTriangle size={15} />,
            tone: risk.tone,
            children: <Meter value={riskPct} tone={risk.tone === 'lime' ? 'lime' : risk.tone === 'gold' ? 'gold' : 'coral'} label={`训练伤病风险 ${risk.label}`} />,
            sub: (
              <>
                训练伤病系数 <strong>{(intensityOpt.knockRisk * 100).toFixed(1)}%</strong> · 体能越差风险越高
              </>
            ),
          },
        ]}
      />

      {/* ── Focus cards ───────────────────────────────────────────────── */}
      <section className="hp-panel tn-panel" aria-label="训练重点">
        <PanelHead
          icon={<Dumbbell size={16} />}
          eyebrow="TRAINING FOCUS"
          title="训练重点"
          meta={<span className="tn-meta">7 项专项 · 点击卡片立即切换</span>}
          action={
            <span className="tn-selected-chip">
              <i className="hp-dot hp-dot--lime" /> 当前重点：{focusOpt.label}
            </span>
          }
        />
        <div className="tn-focus-grid" role="group" aria-label="选择训练重点">
          {TRAINING_FOCUS_OPTIONS.map((opt) => {
            const active = opt.value === plan.focus;
            const Icon = FOCUS_ICONS[opt.value];
            return (
              <button
                key={opt.value}
                type="button"
                className={`tn-focus${active ? ' is-active' : ''}${opt.value === 'balanced' ? ' tn-focus--wide' : ''}`}
                aria-pressed={active}
                onClick={() => handleFocus(opt.value, opt.label)}
              >
                <span className="tn-focus__top">
                  <span className="tn-focus__icon">
                    <Icon size={17} />
                  </span>
                  <span className="tn-focus__titles">
                    <span className="tn-focus__en display">{opt.english}</span>
                    <strong>{opt.label}</strong>
                  </span>
                  <span className="tn-focus__mark">{active ? <Check size={12} /> : null}</span>
                </span>
                <span className="tn-focus__desc">{opt.desc}</span>
                <span className="tn-focus__attrs">
                  {opt.attrs.length > 0 ? (
                    opt.attrs.map((a) => (
                      <span className="tn-attr" key={a}>
                        {ATTR_LABELS[a]}
                        <i>+</i>
                      </span>
                    ))
                  ) : (
                    <span className="tn-attr tn-attr--muted">不提升属性 · 专注恢复</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ── Intensity ─────────────────────────────────────────────────── */}
      <section className="hp-panel tn-panel" aria-label="训练强度">
        <PanelHead
          icon={<Gauge size={16} />}
          eyebrow="INTENSITY"
          title="训练强度"
          meta={<span className="tn-meta">强度越高，成长越快，疲劳与伤病风险也越高</span>}
          action={
            <span className="tn-selected-chip">
              <i className="hp-dot hp-dot--gold" /> 当前强度：{intensityOpt.label}
            </span>
          }
        />
        <div className="tn-intensity-grid" role="group" aria-label="选择训练强度">
          {TRAINING_INTENSITY_OPTIONS.map((opt) => {
            const active = opt.value === plan.intensity;
            const Icon = INTENSITY_ICONS[opt.value];
            const rw = RISK_WORD[opt.value];
            const rec = 10 + (plan.focus === 'recovery' ? 8 : 0) - opt.fatigue;
            return (
              <button
                key={opt.value}
                type="button"
                className={`tn-intensity${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => handleIntensity(opt.value, opt.label)}
              >
                <span className="tn-intensity__top">
                  <span className="tn-intensity__icon">
                    <Icon size={16} />
                  </span>
                  <span className="tn-intensity__titles">
                    <strong>{opt.label}</strong>
                    <span>{opt.desc}</span>
                  </span>
                  <span className="tn-intensity__mark">{active ? <Check size={12} /> : null}</span>
                </span>
                <span className="tn-intensity__rows">
                  <span className="tn-intensity__row">
                    <span>属性成长</span>
                    <b className="num">×{opt.growth.toFixed(2)}</b>
                  </span>
                  <span className="tn-intensity__row">
                    <span>每轮体能</span>
                    <b className={`num ${rec >= 10 ? 'is-lime' : 'is-gold'}`}>+{rec}</b>
                  </span>
                  <span className="tn-intensity__row">
                    <span>伤病风险</span>
                    <b className={rw.tone === 'coral' ? 'is-coral' : rw.tone === 'gold' ? 'is-gold' : 'is-lime'}>{rw.label}</b>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ── Plan summary + latest report ──────────────────────────────── */}
      <div className="tn-two-col">
        <section className="hp-panel tn-panel tn-plan-panel" aria-label="本周计划摘要">
          <PanelHead icon={<ClipboardList size={16} />} eyebrow="WEEKLY PLAN" title="本周计划摘要" />
          <div className="tn-plan-hero">
            <span className="tn-plan-hero__icon">
              <Dumbbell size={20} />
            </span>
            <div className="tn-plan-hero__text">
              <strong>{focusOpt.label}</strong>
              <span>
                {focusOpt.english} · {intensityOpt.label}强度 · 每轮结算
              </span>
            </div>
            <span className={`tn-plan-badge tn-plan-badge--${risk.tone}`}>
              <AlertTriangle size={11} /> 伤病风险：{risk.label}
            </span>
          </div>

          <div className="tn-plan-block">
            <div className="tn-plan-block__title">
              <span>属性提升方向</span>
              <small>每轮结算时按成长倍率判定</small>
            </div>
            {focusOpt.attrs.length > 0 ? (
              <div className="tn-plan-attrs">
                {focusOpt.attrs.map((a) => (
                  <span className="tn-plan-attr" key={a}>
                    {ATTR_LABELS[a]} <i>↑</i>
                  </span>
                ))}
              </div>
            ) : (
              <p className="tn-plan-text">
                恢复调整不直接提升属性，重点在于让全队体能回升、缓解疲劳并小幅提振士气。
              </p>
            )}
          </div>

          <div className="tn-plan-block">
            <div className="tn-plan-block__title">
              <span>预计效果</span>
              <small>基于当前重点与强度</small>
            </div>
            <ul className="tn-plan-effects">
              <li>
                <span className="tn-plan-effects__icon tn-plan-effects__icon--lime">
                  <TrendingUp size={13} />
                </span>
                <div>
                  <strong>能力成长</strong>
                  <span>
                    {focusOpt.attrs.length > 0
                      ? `重点提升 ${focusOpt.attrs.map((a) => ATTR_LABELS[a]).join('、')}，成长倍率 ×${growth.toFixed(2)}；年轻球员与出场时间多的球员成长更快。`
                      : '不进行专项属性训练，把训练时间用于恢复与调整。'}
                  </span>
                </div>
              </li>
              <li>
                <span className="tn-plan-effects__icon tn-plan-effects__icon--sky">
                  <HeartPulse size={13} />
                </span>
                <div>
                  <strong>体能恢复</strong>
                  <span>
                    每名健康球员每轮体能约 <b>+{recovery}</b>
                    {plan.focus === 'recovery' ? '（恢复调整额外 +8）' : ''}
                    ；伤停球员恢复较慢，约 +8。
                  </span>
                </div>
              </li>
              <li>
                <span className="tn-plan-effects__icon tn-plan-effects__icon--coral">
                  <AlertTriangle size={13} />
                </span>
                <div>
                  <strong>伤病与疲劳</strong>
                  <span>
                    {INTENSITY_TIPS[plan.intensity]} 体能越差、强度越高，训练中受伤的概率越大，伤缺通常为 1–3 周。
                  </span>
                </div>
              </li>
            </ul>
          </div>

          <div className="hp-note tn-plan-note">
            <Info size={13} />
            <span>
              计划会立即保存；若想调整比赛策略，可前往「战术」页面。训练结果将在每轮结束后生成周报，并出现在右侧报告与收件箱中。
            </span>
          </div>
        </section>

        <section className="hp-panel tn-panel tn-report-panel" aria-label="最新训练报告">
          <PanelHead
            icon={<FileText size={16} />}
            eyebrow="LATEST REPORT"
            title="最新训练报告"
            meta={
              reportRound !== undefined ? (
                <span className="tn-meta">
                  {roundLabel(reportRound)}
                  {trainingMsg?.date ? ` · ${formatDateShort(trainingMsg.date)}` : ''}
                </span>
              ) : undefined
            }
            action={
              trainingMsg ? (
                <button type="button" className="tn-link" onClick={() => setHubTab('inbox')}>
                  在收件箱查看 <ArrowRight size={12} />
                </button>
              ) : undefined
            }
          />

          {report ? (
            <div className="tn-report">
              <div className="tn-report__summary">
                <span className="tn-report__quote">“</span>
                <p>{report.summary}</p>
              </div>

              <div className="tn-report__section">
                <div className="tn-report__section-head">
                  <span>能力提升</span>
                  <small>{report.improvements.length ? `本轮共 ${report.improvements.length} 项` : '本轮暂无突破'}</small>
                </div>
                {report.improvements.length > 0 ? (
                  <div className="tn-report__list">
                    {report.improvements.map((imp, i) => {
                      const p = world.players[imp.playerId];
                      return (
                        <div className="tn-report__row" key={`${imp.playerId}-${imp.attr}-${i}`}>
                          {p && <PlayerAvatar player={p} club={club} size={24} />}
                          <span className="tn-report__name">{imp.playerName}</span>
                          <span className="tn-report__attr">{ATTR_LABELS[imp.attr]}</span>
                          <span className="tn-report__delta num">
                            <em>{imp.from}</em>
                            <ArrowRight size={10} />
                            <b>{imp.to}</b>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="tn-report__empty-line">本轮没有球员取得属性突破，保持训练节奏，成长会逐步积累。</p>
                )}
              </div>

              <div className="tn-report__section">
                <div className="tn-report__section-head">
                  <span>训练伤情</span>
                  <small>{report.knocks.length ? `${report.knocks.length} 人` : '无新增伤情'}</small>
                </div>
                {report.knocks.length > 0 ? (
                  <div className="tn-report__knocks">
                    {report.knocks.map((k) => (
                      <div className="tn-report__knock" key={k.playerId}>
                        <AlertTriangle size={12} />
                        <span>{k.playerName}</span>
                        <strong>预计伤缺 {k.weeks} 周</strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="tn-report__ok">
                    <Check size={12} /> 本轮训练没有新增伤情，全队保持健康。
                  </div>
                )}
              </div>

              <div className="tn-report__foot">
                <span>
                  —— {coachName} · 体能教练{reportRound !== undefined ? ` · ${roundLabel(reportRound)}结算` : ''}
                </span>
              </div>
            </div>
          ) : trainingMsg ? (
            <div className="tn-report tn-report--msg">
              <div className="tn-report__summary">
                <span className="tn-report__quote">“</span>
                <p>{trainingMsg.subject.replace(/^训练周报｜/, '')}</p>
              </div>
              <p className="tn-report__body">{trainingMsg.body}</p>
            </div>
          ) : (
            <EmptyState
              icon={<FileText size={22} />}
              title="尚无训练报告"
              hint="完成首轮比赛后，体能教练会在这里生成训练周报——记录球员的属性成长、训练伤情与体能变化，并同步发送到收件箱。"
              action={
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setHubTab('inbox')}>
                  查看收件箱
                </button>
              }
            />
          )}
        </section>
      </div>

      {/* ── Squad condition ───────────────────────────────────────────── */}
      <section className="hp-panel tn-panel tn-cond-panel" aria-label="球队状态">
        <PanelHead
          icon={<HeartPulse size={16} />}
          eyebrow="SQUAD CONDITION"
          title="球队状态"
          meta={
            <span className="tn-meta">
              一线队 {squad.length} 人 · 可用 {status.available} 人 · 伤停 {outList.length} 人
            </span>
          }
          action={
            <span className="tn-selected-chip">
              <i className="hp-dot hp-dot--lime" /> 训练后体能将逐步回升
            </span>
          }
        />
        <div className="tn-cond-grid">
          {/* Fitness */}
          <div className="tn-cond-col">
            <div className="tn-cond-head">
              <span className="tn-cond-head__label">
                <HeartPulse size={13} /> 体能均值
              </span>
              <strong className={`tn-cond-head__value num${avgFitness >= 85 ? ' is-lime' : avgFitness >= 68 ? '' : ' is-coral'}`}>
                {avgFitness.toFixed(0)}
                <small>/ 100</small>
              </strong>
            </div>
            <Meter value={avgFitness} tone={avgFitness >= 85 ? 'lime' : avgFitness >= 68 ? 'sky' : 'coral'} label={`全队平均体能 ${avgFitness.toFixed(0)}`} />
            <div className="tn-cond-dist">
              <span>
                <i className="hp-dot hp-dot--lime" /> 充沛 {fitnessDist.great}
              </span>
              <span>
                <i className="hp-dot hp-dot--sky" /> 良好 {fitnessDist.good}
              </span>
              <span>
                <i className="hp-dot hp-dot--gold" /> 疲劳 {fitnessDist.ok}
              </span>
              <span>
                <i className="hp-dot hp-dot--coral" /> 透支 {fitnessDist.low}
              </span>
            </div>
            <div className="tn-cond-list">
              <div className="tn-cond-list__title">
                <span>疲劳球员</span>
                <small>体能低于 65</small>
              </div>
              {tired.length === 0 ? (
                <div className="tn-cond-ok">
                  <Check size={12} /> 暂无体能低于 65 的球员，全队体能储备良好。
                </div>
              ) : (
                tired.slice(0, 4).map((p) => (
                  <div className="tn-cond-row" key={p.id}>
                    <PlayerAvatar player={p} club={club} size={24} />
                    <span className="tn-cond-row__name">{p.name}</span>
                    <span className="tn-cond-row__bar">
                      <Meter value={p.fitness} tone={p.fitness < 50 ? 'coral' : 'gold'} thin />
                    </span>
                    <b className={`num${p.fitness < 50 ? ' is-coral' : ' is-gold'}`}>{Math.round(p.fitness)}</b>
                  </div>
                ))
              )}
              {tired.length > 4 && <div className="tn-cond-more">另有 {tired.length - 4} 名球员体能偏低</div>}
            </div>
          </div>

          {/* Morale */}
          <div className="tn-cond-col">
            <div className="tn-cond-head">
              <span className="tn-cond-head__label">
                <BatteryCharging size={13} /> 士气均值
              </span>
              <strong className={`tn-cond-head__value num${avgMorale >= 78 ? ' is-lime' : avgMorale >= 60 ? '' : ' is-coral'}`}>
                {avgMorale.toFixed(0)}
                <small>/ 100</small>
              </strong>
            </div>
            <Meter value={avgMorale} tone={avgMorale >= 78 ? 'lime' : avgMorale >= 60 ? 'sky' : 'coral'} label={`全队平均士气 ${avgMorale.toFixed(0)}`} />
            <div className="tn-cond-dist">
              <span>
                <i className="hp-dot hp-dot--lime" /> 高昂 {moraleDist.great}
              </span>
              <span>
                <i className="hp-dot hp-dot--sky" /> 积极 {moraleDist.good}
              </span>
              <span>
                <i className="hp-dot" /> 平稳 {moraleDist.ok}
              </span>
              <span>
                <i className="hp-dot hp-dot--coral" /> 低落 {moraleDist.low}
              </span>
            </div>
            <div className="tn-cond-list">
              <div className="tn-cond-list__title">
                <span>士气关注</span>
                <small>士气低于 52</small>
              </div>
              {lowMorale.length === 0 ? (
                <div className="tn-cond-ok">
                  <Check size={12} /> 更衣室气氛稳定，暂无士气低于 52 的球员。
                </div>
              ) : (
                lowMorale.slice(0, 4).map((p) => (
                  <div className="tn-cond-row" key={p.id}>
                    <PlayerAvatar player={p} club={club} size={24} />
                    <span className="tn-cond-row__name">{p.name}</span>
                    <span className="tn-cond-row__bar">
                      <Meter value={p.morale} tone="coral" thin />
                    </span>
                    <b className="num is-coral">{Math.round(p.morale)}</b>
                  </div>
                ))
              )}
              {lowMorale.length > 4 && <div className="tn-cond-more">另有 {lowMorale.length - 4} 名球员士气偏低</div>}
            </div>
          </div>

          {/* Out list */}
          <div className="tn-cond-col">
            <div className="tn-cond-head">
              <span className="tn-cond-head__label">
                <AlertTriangle size={13} /> 伤停名单
              </span>
              <strong className={`tn-cond-head__value num${outList.length ? ' is-coral' : ' is-lime'}`}>
                {outList.length}
                <small> 人</small>
              </strong>
            </div>
            <p className="tn-cond-note">
              伤停球员无法在战术板与比赛中出场，训练中也只会进行恢复性练习；恢复后会自动回到可用名单。
            </p>
            <div className="tn-cond-list">
              <div className="tn-cond-list__title">
                <span>当前缺阵</span>
                <small>伤病 / 停赛</small>
              </div>
              {outList.length === 0 ? (
                <div className="tn-cond-ok">
                  <Check size={12} /> 全员健康，没有伤停球员，可以全员出战。
                </div>
              ) : (
                outList.map(({ p, label }) => (
                  <div className="tn-cond-row" key={p.id}>
                    <PlayerAvatar player={p} club={club} size={24} />
                    <span className="tn-cond-row__name">{p.name}</span>
                    <span className="tn-cond-row__pos">{p.position}</span>
                    <span className="hp-tag hp-tag--coral">{label}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export default TrainingScreen;
