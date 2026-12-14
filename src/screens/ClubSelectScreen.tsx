import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Banknote,
  CalendarClock,
  ChevronRight,
  CircleDollarSign,
  Flame,
  Shield,
  Sparkles,
  Star,
  Target,
  Trophy,
  Users,
} from 'lucide-react';
import { Brand } from '../components/ui/Brand';
import { Crest } from '../components/ui/Crest';
import { PlayerAvatar } from '../components/ui/PlayerAvatar';
import { CLUB_DEFS, generatePlayers, type ClubDef } from '../game/data';
import { POSITION_LABELS } from '../game/constants';
import { formatMoney } from '../game/format';
import { useGameStore } from '../game/store';
import type { Player } from '../game/types';
import './ClubSelectScreen.css';

type FilterKey = 'all' | 'title' | 'acl' | 'mid' | 'survival';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: '全部俱乐部' },
  { key: 'title', label: '争冠' },
  { key: 'acl', label: '亚冠资格' },
  { key: 'mid', label: '中游' },
  { key: 'survival', label: '保级' },
];

function inFilter(def: ClubDef, key: FilterKey): boolean {
  if (key === 'all') return true;
  if (key === 'title') return def.targetRank <= 2;
  if (key === 'acl') return def.targetRank >= 3 && def.targetRank <= 4;
  if (key === 'mid') return def.targetRank >= 5 && def.targetRank <= 10;
  return def.targetRank >= 11;
}

function difficultyLabel(d: number): string {
  if (d <= 2) return '豪门 · 必须夺冠';
  if (d === 3) return '劲旅 · 冲击亚冠';
  if (d === 4) return '中游 · 经营球队';
  return '保级 · 每一分都珍贵';
}

const STYLE_BY_CLUB: Record<string, string> = {
  shv: '海派传控',
  bji: '御林铁军',
  gzl: '南派快打',
  cdp: '蓉城高压',
  whr: '两翼齐飞',
  jns: '青春风暴',
  tjs: '海河稳守',
  hzm: '三中卫体系',
  njp: '铁血防反',
  sza: '鹏城速度',
  qdb: '五后卫铁桶',
  xac: '古城新军',
};

export function ClubSelectScreen() {
  const goScreen = useGameStore((s) => s.goScreen);
  const newCareer = useGameStore((s) => s.newCareer);
  const showToast = useGameStore((s) => s.showToast);
  const [selectedId, setSelectedId] = useState('shv');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [managerName, setManagerName] = useState('林澈');

  const players = useMemo(() => generatePlayers(CLUB_DEFS, 'shv', 2027), []);
  const squadByClub = useMemo(() => {
    const map: Record<string, Player[]> = {};
    for (const p of Object.values(players)) {
      if (p.clubId === 'free') continue;
      (map[p.clubId] ??= []).push(p);
    }
    return map;
  }, [players]);

  const selectedDef = CLUB_DEFS.find((c) => c.id === selectedId) ?? CLUB_DEFS[0];
  const selectedSquad = squadByClub[selectedId] ?? [];
  const stars = [...selectedSquad].sort((a, b) => b.ovr - a.ovr).slice(0, 3);
  const avgOvr = selectedSquad.length ? selectedSquad.reduce((s, p) => s + p.ovr, 0) / selectedSquad.length : 0;
  const filtered = CLUB_DEFS.filter((d) => inFilter(d, filter));

  const start = () => {
    const name = managerName.trim();
    if (!name) {
      showToast('请先填写主教练姓名。', 'error');
      return;
    }
    newCareer(selectedId, name);
  };

  return (
    <div className="clubs">
      <div className="clubs__bg" aria-hidden="true">
        <div className="clubs__glow clubs__glow--1" />
        <div className="clubs__glow clubs__glow--2" />
        <div className="clubs__lines" />
      </div>

      <header className="clubs__nav">
        <div className="clubs__nav-left">
          <button type="button" className="clubs__back" onClick={() => goScreen('start')}>
            <ArrowLeft size={15} /> 返回
          </button>
          <Brand size="sm" showSub={false} />
        </div>
        <div className="clubs__steps">
          <span className="clubs__step clubs__step--active"><i>01</i> 选择俱乐部</span>
          <span className="clubs__step-line" />
          <span className="clubs__step"><i>02</i> 接手更衣室</span>
        </div>
        <div className="clubs__nav-right">
          <span className="clubs__season">2027 赛季 · 华夏超级联赛</span>
        </div>
      </header>

      <main className="clubs__main">
        <div className="clubs__head">
          <div>
            <div className="eyebrow eyebrow--lime">CHOOSE YOUR CLUB</div>
            <h1 className="clubs__title display-cn">
              选一家俱乐部，<br />
              接过它的<span>期待</span>。
            </h1>
          </div>
          <p className="clubs__head-copy">
            12 家俱乐部，12 种命运。有人要冠军，有人只想留在顶级联赛。预算、阵容、董事会耐心与球迷的胃口，都会随着你的选择而改变。
            <br />
            <span className="muted">没有绝对正确的选择，只有你愿意承担的那一份压力。</span>
          </p>
        </div>

        <div className="clubs__filters">
          {FILTERS.map((f) => {
            const count = CLUB_DEFS.filter((d) => inFilter(d, f.key)).length;
            return (
              <button
                key={f.key}
                type="button"
                className={`clubs__filter ${filter === f.key ? 'is-active' : ''}`}
                onClick={() => setFilter(f.key)}
              >
                {f.label} <span className="num">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="clubs__layout">
          <div className="clubs__grid">
            {filtered.map((def, i) => {
              const squad = squadByClub[def.id] ?? [];
              const ovr = squad.length ? squad.reduce((s, p) => s + p.ovr, 0) / squad.length : 0;
              const active = selectedId === def.id;
              return (
                <button
                  key={def.id}
                  type="button"
                  className={`club-card ${active ? 'is-active' : ''}`}
                  style={{ ['--club-primary' as string]: def.colors.primary, ['--club-accent' as string]: def.colors.accent, animationDelay: `${i * 28}ms` }}
                  onClick={() => setSelectedId(def.id)}
                  aria-pressed={active}
                >
                  <div className="club-card__top">
                    <Crest club={{ ...def, name: def.name, code: def.code }} size={46} />
                    <div className="club-card__top-right">
                      <span className="club-card__city">{def.city}</span>
                      <span className="club-card__diff">
                        {Array.from({ length: 5 }).map((_, idx) => (
                          <i key={idx} className={idx < def.difficulty ? 'on' : ''} />
                        ))}
                      </span>
                    </div>
                  </div>
                  <div className="club-card__name">{def.name}</div>
                  <div className="club-card__en display">{def.englishName}</div>
                  <div className="club-card__tag">{def.tagline}</div>
                  <div className="club-card__meta">
                    <span className="club-card__expect">
                      <Target size={11} /> {def.expectationLabel}
                    </span>
                    <span className="club-card__ovr num">
                      <Users size={11} /> {ovr.toFixed(1)}
                    </span>
                  </div>
                  <div className="club-card__foot">
                    <span>{STYLE_BY_CLUB[def.id] ?? '均衡'}</span>
                    <span className="club-card__arrow"><ChevronRight size={15} /></span>
                  </div>
                </button>
              );
            })}
          </div>

          <aside className="clubs__detail" style={{ ['--club-primary' as string]: selectedDef.colors.primary, ['--club-accent' as string]: selectedDef.colors.accent }}>
            <div className="clubs__detail-glow" />
            <div className="clubs__detail-top">
              <Crest club={{ ...selectedDef, name: selectedDef.name, code: selectedDef.code }} size={82} />
              <div>
                <div className="clubs__detail-city">
                  <span>{selectedDef.city}</span>
                  <span className="dot-sep" />
                  <span>{selectedDef.stadium}</span>
                  <span className="dot-sep" />
                  <span>{selectedDef.capacity.toLocaleString('en-US')} 座</span>
                </div>
                <h2 className="clubs__detail-name display-cn">{selectedDef.name}</h2>
                <div className="clubs__detail-en display">{selectedDef.englishName}</div>
              </div>
            </div>

            <p className="clubs__detail-tagline">{selectedDef.tagline}</p>

            <div className="clubs__detail-verdict">
              <div className="clubs__verdict-icon">
                {selectedDef.difficulty <= 2 ? <Trophy size={17} /> : selectedDef.difficulty === 3 ? <Flame size={17} /> : selectedDef.difficulty === 4 ? <Shield size={17} /> : <Sparkles size={17} />}
              </div>
              <div>
                <div className="clubs__verdict-label">执教难度 · {difficultyLabel(selectedDef.difficulty)}</div>
                <div className="clubs__verdict-bar">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <i key={idx} className={idx < selectedDef.difficulty ? 'on' : ''} />
                  ))}
                </div>
              </div>
            </div>

            <div className="clubs__detail-stats">
              <div>
                <span className="eyebrow eyebrow--plain"><Target size={11} /> 董事会目标</span>
                <strong>{selectedDef.expectationLabel}</strong>
                <em>目标排名：第 {selectedDef.targetRank} 名</em>
              </div>
              <div>
                <span className="eyebrow eyebrow--plain"><Banknote size={11} /> 转会预算</span>
                <strong className="num">{formatMoney(selectedDef.budget)}</strong>
                <em>薪资预算 {formatMoney(selectedDef.wageBudget)}/年</em>
              </div>
              <div>
                <span className="eyebrow eyebrow--plain"><Users size={11} /> 阵容实力</span>
                <strong className="num">{avgOvr.toFixed(1)}</strong>
                <em>23 人一线队 · 平均能力值</em>
              </div>
              <div>
                <span className="eyebrow eyebrow--plain"><CalendarClock size={11} /> 默认体系</span>
                <strong>{selectedDef.formation}</strong>
                <em>{selectedDef.formationStyle}</em>
              </div>
            </div>

            <div className="clubs__stars">
              <div className="clubs__stars-head">
                <span className="eyebrow eyebrow--plain"><Star size={11} /> 关键球员</span>
                <span className="faint">点击卡片后可查看完整阵容</span>
              </div>
              <div className="clubs__stars-list">
                {stars.map((p) => (
                  <div key={p.id} className="clubs__star">
                    <PlayerAvatar player={p} club={selectedDef} size={34} />
                    <div className="clubs__star-info">
                      <strong>{p.name}</strong>
                      <span>{POSITION_LABELS[p.position]} · {p.age} 岁 · {p.nationality}</span>
                    </div>
                    <span className="clubs__star-ovr num">{p.ovr}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="clubs__manager">
              <label htmlFor="manager-name" className="eyebrow eyebrow--plain">
                <BadgeCheck size={11} /> 主教练姓名
              </label>
              <input
                id="manager-name"
                type="text"
                className="clubs__manager-input"
                value={managerName}
                maxLength={12}
                placeholder="输入你的名字"
                onChange={(e) => setManagerName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') start();
                }}
              />
              <span className="clubs__manager-hint">这个名字将出现在更衣室、董事会来信与赛季总结里。</span>
            </div>

            <button type="button" className="btn btn--primary btn--lg clubs__start" onClick={start}>
              签下合同 · 执教{selectedDef.name}
              <ArrowRight size={17} />
            </button>
            <div className="clubs__start-note">
              <CircleDollarSign size={12} /> 生涯会自动保存在本机浏览器 · 可随时从主菜单继续
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
