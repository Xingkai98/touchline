import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CircleDot,
  Cpu,
  Gauge,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { Brand } from '../components/ui/Brand';
import { Crest } from '../components/ui/Crest';
import { Modal } from '../components/ui/Modal';
import { CLUB_DEFS } from '../game/data';
import {
  getSavedCareerSummary,
  hasSavedCareer,
  useGameStore,
  type SavedCareerSummary,
} from '../game/store';
import './StartScreen.css';

function HeroBackdrop() {
  return (
    <div className="start__backdrop" aria-hidden="true">
      <div className="start__bg-image" />
      <div className="start__bg-fallback" />
      <div className="start__flood start__flood--1" />
      <div className="start__flood start__flood--2" />
      <div className="start__flood start__flood--3" />
      <svg className="start__pitch-art" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice">
        <defs>
          <linearGradient id="pitch-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1a5a36" stopOpacity="0" />
            <stop offset="40%" stopColor="#1a5a36" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#0f3d24" stopOpacity="0.92" />
          </linearGradient>
          <linearGradient id="line-fade" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#e8f2dd" stopOpacity="0" />
            <stop offset="30%" stopColor="#e8f2dd" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#e8f2dd" stopOpacity="0.22" />
          </linearGradient>
        </defs>
        <path d="M200 900 L760 590 L1440 590 L1440 900 Z" fill="url(#pitch-fade)" />
        <g stroke="url(#line-fade)" fill="none" strokeWidth="2">
          <path d="M360 900 L820 590" />
          <path d="M700 900 L970 590" />
          <path d="M1080 900 L1130 590" />
          <path d="M620 780 L1118 780" />
          <path d="M840 900 L1010 590" strokeOpacity="0.35" />
          <ellipse cx="930" cy="760" rx="150" ry="36" />
          <path d="M666 880 L1182 880" strokeWidth="4" strokeOpacity="0.5" />
        </g>
        <g fill="#e8f2dd" opacity="0.35">
          <circle cx="930" cy="760" r="4" />
          <circle cx="1012" cy="640" r="3" />
        </g>
      </svg>
      <div className="start__vignette" />
      <div className="start__grain" />
    </div>
  );
}

const HERO_FIXTURES = [
  { home: 'shv', away: 'bji', time: '19:35', tag: '揭幕战' },
  { home: 'gzl', away: 'cdp', time: '19:35', tag: '焦点' },
  { home: 'whr', away: 'jns', time: '20:00', tag: '夜场' },
];

const FEATURES = [
  {
    icon: CircleDot,
    k: '01',
    title: '真实球体物理',
    text: '0.43kg 的球，重力、空气阻力、马格努斯弧线与草地反弹，全部实时演算。',
  },
  {
    icon: Cpu,
    k: '02',
    title: '22 人战术 AI',
    text: '不是站桩棋子。每条线都会移动、压迫、补位、前插，也会疲惫与犯错。',
  },
  {
    icon: Gauge,
    k: '03',
    title: '2D / 3D 双视角',
    text: '3D 转播、自由环绕与 2D 战术板，随时切换，看懂每一次跑位与空当。',
  },
  {
    icon: ShieldCheck,
    k: '04',
    title: '完整赛季经营',
    text: '从更衣室到董事会：转会、训练、士气、伤病、媒体与 22 轮联赛。',
  },
];

export function StartScreen() {
  const goScreen = useGameStore((s) => s.goScreen);
  const continueCareer = useGameStore((s) => s.continueCareer);
  const refreshSave = useGameStore((s) => s.refreshSave);
  const hasSave = useGameStore((s) => s.hasSave);
  const [summary, setSummary] = useState<SavedCareerSummary | null>(null);
  const [confirmNew, setConfirmNew] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    refreshSave();
    setSummary(getSavedCareerSummary());
  }, [refreshSave, hasSave]);

  const handleNew = () => {
    if (hasSavedCareer() || hasSave) setConfirmNew(true);
    else goScreen('club-select');
  };

  const handleContinue = () => {
    const ok = continueCareer();
    if (!ok) goScreen('start');
  };

  const club = (id: string) => {
    const def = CLUB_DEFS.find((c) => c.id === id);
    return def
      ? {
          id: def.id,
          colors: def.colors,
          pattern: def.pattern,
          emblemChar: def.emblemChar,
          name: def.name,
          code: def.code,
        }
      : null;
  };

  return (
    <div className="start">
      <HeroBackdrop />

      <header className="start__nav">
        <Brand size="md" />
        <div className="start__nav-right">
          <div className="start__season-chip">
            <span className="start__live-dot" />
            2027 赛季 · 华夏超级联赛
          </div>
          <button type="button" className="start__nav-link" onClick={() => setGuideOpen(true)}>
            玩法说明 <ArrowUpRight size={14} />
          </button>
        </div>
      </header>

      <main className="start__main">
        <section className="start__hero">
          <div className="eyebrow eyebrow--lime start__eyebrow">
            THE BEAUTIFUL GAME, SIMULATED
            <span className="start__eyebrow-sep" />
            EST. 2027
          </div>

          <div className="start__title-block">
            <h1 className="start__title-cn display-cn">
              边线<span className="start__title-dot">.</span>
            </h1>
            <div className="start__title-side">
              <div className="start__title-en display">TOUCHLINE</div>
              <div className="start__title-tag">真实足球经理 · 比赛日模拟</div>
            </div>
          </div>

          <p className="start__lede">
            足球，不该只是数字滚动。
            <br />
            <span>22 名球员，一颗有重量的球，90 分钟会呼吸的比赛。</span>
          </p>

          <p className="start__copy">
            从更衣室到看台，从 2D 战术板到 3D 转播镜头——你站在边线外，决定谁上场、怎么踢，然后看着一切在草皮上真实发生。
            跑位、压迫、一脚出球、门线前的扑救，以及那些无法预设的瞬间。
          </p>

          <div className="start__actions">
            {hasSave && summary ? (
              <>
                <button type="button" className="btn btn--primary btn--lg start__cta" onClick={handleContinue}>
                  <Play size={17} fill="currentColor" /> 继续生涯
                  <ArrowRight size={17} />
                </button>
                <button type="button" className="btn btn--ghost btn--lg" onClick={handleNew}>
                  <RotateCcw size={15} /> 开启新生涯
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn--primary btn--lg start__cta" onClick={handleNew}>
                  开启新生涯 <ArrowRight size={17} />
                </button>
                <button type="button" className="btn btn--ghost btn--lg" onClick={() => setGuideOpen(true)}>
                  <Sparkles size={15} /> 看看这游戏怎么玩
                </button>
              </>
            )}
          </div>

          {hasSave && summary && (
            <div className="start__save">
              <Crest
                club={club(summary.clubName === '上海远洋' ? 'shv' : CLUB_DEFS.find((c) => c.name === summary.clubName)?.id ?? 'shv')!}
                size={26}
              />
              <div>
                <div className="start__save-title">
                  {summary.clubName} <span className="faint">·</span> {summary.managerName}
                </div>
                <div className="start__save-sub">
                  {summary.seasonLabel} · 第 {Math.min(summary.currentRound + 1, summary.totalRounds)} / {summary.totalRounds} 轮
                  {summary.currentRound >= summary.totalRounds ? ' · 赛季已结束' : ''}
                </div>
              </div>
              <span className="start__save-badge">本机存档</span>
            </div>
          )}

          <div className="start__pillars">
            {FEATURES.map((f) => (
              <div key={f.k} className="start__pillar">
                <div className="start__pillar-top">
                  <span className="start__pillar-k num">{f.k}</span>
                  <f.icon size={16} />
                </div>
                <div className="start__pillar-title">{f.title}</div>
                <div className="start__pillar-text">{f.text}</div>
              </div>
            ))}
          </div>
        </section>

        <aside className="start__matchboard-wrap">
          <div className="start__matchboard">
            <div className="start__mb-top">
              <div className="eyebrow eyebrow--plain start__mb-eyebrow">MATCHDAY 01 · 2027.02.20</div>
              <span className="chip chip--coral start__mb-live">
                <span className="start__live-dot" /> LIVE ENGINE
              </span>
            </div>
            <div className="start__mb-fixture">
              <div className="start__mb-team">
                <Crest club={club('shv')!} size={62} />
                <div className="start__mb-name">上海远洋</div>
                <div className="start__mb-en display">SHANGHAI VOYAGERS</div>
              </div>
              <div className="start__mb-center">
                <div className="start__mb-vs display">VS</div>
                <div className="start__mb-time num">19:35</div>
                <div className="start__mb-venue">远洋体育场 · 45,000</div>
              </div>
              <div className="start__mb-team">
                <Crest club={club('bji')!} size={62} />
                <div className="start__mb-name">北京御林</div>
                <div className="start__mb-en display">BEIJING IMPERIALS</div>
              </div>
            </div>
            <div className="start__mb-ticker">
              <span className="start__mb-ticker-tag">赛前</span>
              <span>争冠双雄揭幕战相遇，御林新援中锋有望首发。</span>
            </div>
            <div className="start__mb-list">
              {HERO_FIXTURES.slice(1).map((f) => {
                const h = club(f.home)!;
                const a = club(f.away)!;
                return (
                  <div key={f.home} className="start__mb-row">
                    <span className="start__mb-row-tag">{f.tag}</span>
                    <span className="start__mb-row-teams">
                      <Crest club={h} size={18} /> {h.name}
                      <span className="faint">vs</span>
                      <Crest club={a} size={18} /> {a.name}
                    </span>
                    <span className="start__mb-row-time num">{f.time}</span>
                  </div>
                );
              })}
            </div>
            <div className="start__mb-foot">
              <div>
                <span className="start__mb-hint-k">2D</span> 战术板
              </div>
              <div>
                <span className="start__mb-hint-k">3D</span> 转播镜头
              </div>
              <div>
                <span className="start__mb-hint-k">90'</span> 实时物理
              </div>
            </div>
          </div>

          <div className="start__floating-note start__floating-note--b">
            <span className="start__ball-dot" />
            <div>
              <strong>0.43 kg</strong>
              <span>空气动力学 · 马格努斯效应</span>
            </div>
          </div>
        </aside>
      </main>

      <footer className="start__foot">
        <span>TOUCHLINE 边线 · 2027</span>
        <span className="start__foot-mid">12 支俱乐部 · 286 名球员 · 22 轮联赛 · 90 分钟真实模拟</span>
        <span>俱乐部与球员均为虚构 · 存档保存在本机浏览器</span>
      </footer>

      <Modal
        open={confirmNew}
        onClose={() => setConfirmNew(false)}
        eyebrow="NEW CAREER"
        title="开启新生涯？"
        width={470}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={() => setConfirmNew(false)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setConfirmNew(false);
                goScreen('club-select');
              }}
            >
              继续选择俱乐部 <ArrowRight size={15} />
            </button>
          </>
        }
      >
        <p className="ui-modal__text">
          开启新生涯后，当你正式签下新俱乐部时，现有存档（{summary ? `${summary.clubName} · ${summary.seasonLabel}` : '当前生涯'}）将被覆盖。
        </p>
        <p className="ui-modal__text muted">选择俱乐部并确认执教之前，现有存档不会被改动。</p>
      </Modal>

      <Modal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        eyebrow="HOW IT WORKS"
        title="边线 · 玩法说明"
        width={620}
        footer={
          <button type="button" className="btn btn--primary" onClick={() => setGuideOpen(false)}>
            明白了 <ArrowRight size={15} />
          </button>
        }
      >
        <div className="start__guide">
          <div className="start__guide-step">
            <span className="num">01</span>
            <div>
              <strong>选择俱乐部，接管更衣室</strong>
              <p>12 家俱乐部拥有不同的阵容实力、预算与董事会目标。争冠、冲击亚冠、稳居中游，或者带队保级——难度由你决定。</p>
            </div>
          </div>
          <div className="start__guide-step">
            <span className="num">02</span>
            <div>
              <strong>排兵布阵，安排训练与转会</strong>
              <p>在「战术」页面选择阵型、首发与比赛心态、压迫强度；在「训练」安排本周重点；在「转会」补强短板。球员有状态、士气、体能与伤停。</p>
            </div>
          </div>
          <div className="start__guide-step">
            <span className="num">03</span>
            <div>
              <strong>进入比赛日，切换视角看球</strong>
              <p>3D 转播、3D 自由环绕、2D 战术板随你切换。比赛实时进行，可暂停、调整战术、换人；你也可以选择快速模拟。</p>
            </div>
          </div>
          <div className="start__guide-step">
            <span className="num">04</span>
            <div>
              <strong>22 轮联赛，带队走到最后</strong>
              <p>联赛双循环 22 轮，每轮同时进行 6 场比赛。赛季结束后董事会将依据目标评估你的工作，表现出色则开启下一个赛季。</p>
            </div>
          </div>
          <div className="start__guide-keys">
            <span><kbd>Space</kbd> 暂停 / 继续</span>
            <span><kbd>1</kbd>–<kbd>4</kbd> 切换比赛速度</span>
            <span><kbd>Esc</kbd> 关闭面板</span>
            <span>建议全屏 · 1440×900 以上体验最佳</span>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export { X };
