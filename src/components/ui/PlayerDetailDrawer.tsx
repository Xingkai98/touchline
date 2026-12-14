import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  BadgeCheck,
  CalendarDays,
  CircleDollarSign,
  Ruler,
  Shield,
  Star,
  TrendingUp,
  X,
} from 'lucide-react';
import { useGameStore } from '../../game/store';
import { getAskingPrice, getUserClub } from '../../game/selectors';
import {
  ATTR_KEYS,
  ATTR_LABELS,
  POSITION_LABELS,
  RADAR_ATTRS,
  SQUAD_MIN,
} from '../../game/constants';
import {
  fitnessLabel,
  formatMoney,
  formatRating,
  formatWage,
  formLabel,
  moraleLabel,
  ratingTone,
} from '../../game/format';
import { AttributeRadar } from './AttributeRadar';
import { Crest } from './Crest';
import { Modal } from './Modal';
import { PlayerAvatar } from './PlayerAvatar';

export function PlayerDetailDrawer() {
  const world = useGameStore((s) => s.world);
  const selectedId = useGameStore((s) => s.selectedPlayerId);
  const selectPlayer = useGameStore((s) => s.selectPlayer);
  const sellPlayer = useGameStore((s) => s.sellPlayer);
  const [confirmSell, setConfirmSell] = useState(false);

  const player = world && selectedId ? world.players[selectedId] : undefined;
  const club = player && world ? world.clubs[player.clubId] : undefined;
  const userClub = world ? getUserClub(world) : undefined;
  const isOwn = !!player && !!world && player.clubId === world.userClubId;
  const squadSize = world ? Object.values(world.players).filter((p) => p.clubId === world.userClubId).length : 0;
  const sellFee = player ? Math.max(5, Math.round((player.value * 0.9) / 10) * 10) : 0;

  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmSell) setConfirmSell(false);
        else selectPlayer(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, confirmSell, selectPlayer]);

  useEffect(() => {
    setConfirmSell(false);
  }, [selectedId]);

  const avgRating = useMemo(() => {
    if (!player) return 0;
    return player.seasonStats.apps ? player.seasonStats.ratingSum / player.seasonStats.apps : 0;
  }, [player]);

  if (!world || !player) return null;

  const st = player.seasonStats;
  const fit = formLabel(player.form);
  const mor = moraleLabel(player.morale);
  const con = fitnessLabel(player.fitness);
  const attrList = ATTR_KEYS.filter((k) => (player.position === 'GK' ? k !== 'goalkeeping' || true : k !== 'goalkeeping')).filter((k) => {
    if (player.position !== 'GK') return k !== 'goalkeeping';
    return ['goalkeeping', 'decisions', 'composure', 'physical', 'passing', 'vision', 'pace', 'teamwork', 'aggression'].includes(k);
  });
  const onBench = world.setups[world.userClubId]?.bench.includes(player.id);

  const handleSell = () => {
    const res = sellPlayer(player.id);
    if (res.ok) {
      setConfirmSell(false);
      selectPlayer(null);
    }
  };

  const content = (
    <div className="ui-drawer-layer" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && selectPlayer(null)}>
      <aside className="ui-drawer" role="dialog" aria-modal="true" aria-label={`${player.name} 球员档案`}>
        <div className="ui-drawer__top">
          <div className="eyebrow">PLAYER PROFILE · 球员档案</div>
          <button type="button" className="ui-icon-btn" onClick={() => selectPlayer(null)} aria-label="关闭球员档案">
            <X size={18} />
          </button>
        </div>

        <div className="ui-drawer__scroll">
          <section className="pd-hero" style={{ background: `linear-gradient(135deg, ${club?.colors.primary ?? '#1a3a2c'}33, transparent 62%)` }}>
            <div className="pd-hero__avatar">
              <PlayerAvatar player={player} club={club} size={92} ring />
              <span className="pd-hero__num num">{player.number}</span>
            </div>
            <div className="pd-hero__info">
              <div className="pd-hero__chips">
                <span className="chip chip--lime">{POSITION_LABELS[player.position]}</span>
                {player.isStar && (
                  <span className="chip chip--gold">
                    <Star size={11} fill="currentColor" /> 明星球员
                  </span>
                )}
                {player.injuryWeeks > 0 && (
                  <span className="chip chip--coral">
                    <AlertTriangle size={11} /> 伤缺 {player.injuryWeeks} 周
                  </span>
                )}
                {player.suspension > 0 && (
                  <span className="chip chip--coral">
                    <AlertTriangle size={11} /> 停赛 {player.suspension} 场
                  </span>
                )}
                {isOwn && onBench && <span className="chip">替补席</span>}
              </div>
              <h2 className="pd-hero__name display-cn">{player.name}</h2>
              <div className="pd-hero__club">
                {club ? <Crest club={club} size={22} /> : <Shield size={18} />}
                <span>{club ? club.name : '自由身球员'}</span>
                {club && <span className="faint">· {club.city}</span>}
              </div>
            </div>
            <div className="pd-hero__ovr">
              <span className="eyebrow eyebrow--plain">OVR</span>
              <strong className="num">{player.ovr}</strong>
              <span className="pd-hero__pot">潜力 {player.potential}</span>
            </div>
          </section>

          <section className="pd-quick">
            <div className="pd-quick__item">
              <span className="eyebrow eyebrow--plain">状态</span>
              <strong data-tone={fit.tone}>{fit.label}</strong>
              <span className="pd-meter"><i style={{ width: `${player.form}%` }} data-tone={fit.tone} /></span>
            </div>
            <div className="pd-quick__item">
              <span className="eyebrow eyebrow--plain">士气</span>
              <strong data-tone={mor.tone}>{mor.label}</strong>
              <span className="pd-meter"><i style={{ width: `${player.morale}%` }} data-tone={mor.tone} /></span>
            </div>
            <div className="pd-quick__item">
              <span className="eyebrow eyebrow--plain">体能</span>
              <strong data-tone={con.tone}>{con.label}</strong>
              <span className="pd-meter"><i style={{ width: `${player.fitness}%` }} data-tone={con.tone} /></span>
            </div>
          </section>

          <section className="pd-grid">
            <div className="pd-radar">
              <div className="pd-section-title">
                <span>能力雷达</span>
                <span className="faint">8 项核心指标</span>
              </div>
              <AttributeRadar attrs={player.attrs} size={264} />
            </div>
            <div className="pd-bio">
              <div className="pd-section-title">
                <span>基本资料</span>
              </div>
              <dl className="pd-bio__list">
                <div>
                  <dt><CalendarDays size={13} /> 年龄</dt>
                  <dd>{player.age} 岁</dd>
                </div>
                <div>
                  <dt><Ruler size={13} /> 身高</dt>
                  <dd>{player.height} cm</dd>
                </div>
                <div>
                  <dt><BadgeCheck size={13} /> 国籍</dt>
                  <dd>{player.nationality}</dd>
                </div>
                <div>
                  <dt><TrendingUp size={13} /> 惯用脚</dt>
                  <dd>{player.foot === 'L' ? '左脚' : player.foot === 'R' ? '右脚' : '双足'}</dd>
                </div>
                <div>
                  <dt><CircleDollarSign size={13} /> 身价</dt>
                  <dd>{formatMoney(player.value)}</dd>
                </div>
                <div>
                  <dt><CircleDollarSign size={13} /> 年薪</dt>
                  <dd>{formatWage(player.wage)}</dd>
                </div>
                <div>
                  <dt>合同</dt>
                  <dd>剩余 {player.contractYears} 年</dd>
                </div>
                <div>
                  <dt>本赛季</dt>
                  <dd>{st.apps} 场 / {st.minutes} 分钟</dd>
                </div>
              </dl>
              {!isOwn && club && (
                <div className="pd-bio__note">
                  <span>挂牌价</span>
                  <strong className="num">{formatMoney(getAskingPrice(player))}</strong>
                  <span className="faint">可在「转会」页面报价</span>
                </div>
              )}
            </div>
          </section>

          <section>
            <div className="pd-section-title">
              <span>技术属性</span>
              <span className="faint">数值范围 1–99</span>
            </div>
            <div className="pd-attrs">
              {attrList.map((key) => {
                const val = player.attrs[key];
                return (
                  <div key={key} className="pd-attr">
                    <span className="pd-attr__label">{ATTR_LABELS[key]}</span>
                    <span className="pd-attr__bar">
                      <i style={{ width: `${Math.max(4, val)}%` }} data-high={val >= 82 ? 'true' : undefined} />
                    </span>
                    <span className="pd-attr__val num">{val}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <section>
            <div className="pd-section-title">
              <span>赛季数据</span>
              <span className="faint">{world.seasonLabel}</span>
            </div>
            <div className="pd-stats">
              <div>
                <strong className="num">{st.apps}</strong>
                <span>出场</span>
              </div>
              <div>
                <strong className="num">{st.goals}</strong>
                <span>进球</span>
              </div>
              <div>
                <strong className="num">{st.assists}</strong>
                <span>助攻</span>
              </div>
              <div>
                <strong className="num" data-tone={avgRating ? ratingTone(avgRating) : undefined}>
                  {avgRating ? formatRating(avgRating) : '—'}
                </strong>
                <span>场均评分</span>
              </div>
              <div>
                <strong className="num">{st.yellow + st.red}</strong>
                <span>红黄牌</span>
              </div>
              {player.position === 'GK' ? (
                <>
                  <div>
                    <strong className="num">{st.cleanSheets}</strong>
                    <span>零封</span>
                  </div>
                  <div>
                    <strong className="num">{st.saves}</strong>
                    <span>扑救</span>
                  </div>
                </>
              ) : (
                <div>
                  <strong className="num">{st.minutes}</strong>
                  <span>分钟</span>
                </div>
              )}
            </div>
          </section>

          {isOwn && (
            <section className="pd-actions">
              <div>
                <div className="pd-section-title">
                  <span>球员操作</span>
                </div>
                <p className="pd-actions__hint">
                  出售球员可回笼资金（按身价 90% 计算），但一线队不得少于 {SQUAD_MIN} 人。当前阵容 {squadSize} 人。
                </p>
              </div>
              <button type="button" className="btn btn--danger btn--sm" onClick={() => setConfirmSell(true)}>
                出售球员 · {formatMoney(sellFee)}
              </button>
            </section>
          )}
          {!isOwn && (
            <p className="pd-actions__hint pd-actions__hint--block">
              该球员目前效力于{club ? club.name : '自由市场'}。你可以在「转会」页面查看挂牌球员并完成签约。
            </p>
          )}
        </div>

        <div className="ui-drawer__foot">
          <button type="button" className="btn btn--ghost" onClick={() => selectPlayer(null)}>
            关闭档案
          </button>
          {isOwn && (
            <button type="button" className="btn btn--danger" onClick={() => setConfirmSell(true)}>
              出售 · {formatMoney(sellFee)}
            </button>
          )}
        </div>
      </aside>
    </div>
  );

  return (
    <>
      {createPortal(content, document.body)}
      <Modal
        open={confirmSell}
        onClose={() => setConfirmSell(false)}
        eyebrow="TRANSFER OUT"
        title={`出售 ${player.name}？`}
        tone="danger"
        width={460}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={() => setConfirmSell(false)}>
              再想想
            </button>
            <button type="button" className="btn btn--danger" onClick={handleSell}>
              确认出售 · {formatMoney(sellFee)}
            </button>
          </>
        }
      >
        <p className="ui-modal__text">
          出售后，{player.name} 将进入自由市场，你将回收 <strong>{formatMoney(sellFee)}</strong> 转会预算，并释放年薪{' '}
          <strong>{formatWage(player.wage)}</strong> 的薪资空间。
        </p>
        <p className="ui-modal__text muted">
          如果他是首发球员，助理教练会自动从替补席中补上最合适的人选。当前阵容 {squadSize} 人，最低要求 {SQUAD_MIN} 人。
        </p>
      </Modal>
    </>
  );
}
