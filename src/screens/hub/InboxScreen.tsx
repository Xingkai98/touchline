import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Check,
  CheckCheck,
  Inbox,
  MailOpen,
} from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import {
  formatDate,
  formatDateShort,
  formatWeekday,
} from '../../game/format';
import {
  getSortedInbox,
  getUnreadCount,
  getUserClub,
  roundLabel,
} from '../../game/selectors';
import { useGameStore } from '../../game/store';
import type { InboxTag } from '../../game/types';
import { EmptyState } from './PageBits';
import './hub-pages.css';

type TagFilter = 'all' | InboxTag;

const TAG_ORDER: InboxTag[] = ['board', 'match', 'transfer', 'training', 'club', 'media'];

const TAG_META: Record<InboxTag, { label: string; english: string; tone: string }> = {
  board: { label: '董事会', english: 'BOARD', tone: 'gold' },
  match: { label: '比赛', english: 'MATCH', tone: 'lime' },
  transfer: { label: '转会', english: 'TRANSFER', tone: 'sky' },
  training: { label: '训练', english: 'TRAINING', tone: 'green' },
  club: { label: '俱乐部', english: 'CLUB', tone: 'violet' },
  media: { label: '媒体', english: 'MEDIA', tone: 'coral' },
};

const FILTERS: { key: TagFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  ...TAG_ORDER.map((tag) => ({ key: tag, label: TAG_META[tag].label })),
];

function previewOf(body: string): string {
  const line = body.split('\n').find((l) => l.trim().length > 0) ?? '';
  return line.replace(/^[#>*\-\s]+/, '');
}

export function InboxScreen() {
  const world = useGameStore((s) => s.world);
  const selectedId = useGameStore((s) => s.inboxSelectedId);
  const setInboxSelected = useGameStore((s) => s.setInboxSelected);
  const markInboxRead = useGameStore((s) => s.markInboxRead);
  const markAllInboxRead = useGameStore((s) => s.markAllInboxRead);
  const setHubTab = useGameStore((s) => s.setHubTab);
  const [filter, setFilter] = useState<TagFilter>('all');
  const listRef = useRef<HTMLDivElement | null>(null);

  const sorted = useMemo(() => (world ? getSortedInbox(world) : []), [world]);
  const filtered = useMemo(
    () => (filter === 'all' ? sorted : sorted.filter((m) => m.tag === filter)),
    [sorted, filter],
  );

  // Keep a valid selection: when the filter changes or the selected mail disappears,
  // fall back to the first visible message (without marking it read).
  useEffect(() => {
    if (!filtered.length) {
      if (selectedId) setInboxSelected(null);
      return;
    }
    if (selectedId && filtered.some((m) => m.id === selectedId)) return;
    setInboxSelected(filtered[0].id);
  }, [filtered, selectedId, setInboxSelected]);

  if (!world) return null;
  const club = getUserClub(world);
  const unread = getUnreadCount(world);
  const total = world.inbox.length;

  const tagCounts: Record<InboxTag, number> = { board: 0, match: 0, transfer: 0, training: 0, club: 0, media: 0 };
  const tagUnread: Record<InboxTag, number> = { board: 0, match: 0, transfer: 0, training: 0, club: 0, media: 0 };
  for (const m of sorted) {
    tagCounts[m.tag] += 1;
    if (!m.read) tagUnread[m.tag] += 1;
  }

  const active = filtered.find((m) => m.id === selectedId) ?? filtered[0] ?? null;
  const activeId = active?.id ?? null;
  const bodyLines = active ? active.body.split('\n') : [];
  const activeMeta = active ? TAG_META[active.tag] : null;

  // Keep the open message visible in the list (e.g. after switching filters back
  // to 全部 while an older message is still selected).
  useEffect(() => {
    if (!activeId) return;
    const container = listRef.current;
    if (!container) return;
    const el = Array.from(container.querySelectorAll<HTMLElement>('.ib-item')).find(
      (node) => node.dataset.msgId === activeId,
    );
    if (!el) return;
    const er = el.getBoundingClientRect();
    const cr = container.getBoundingClientRect();
    if (er.top < cr.top) container.scrollTop -= cr.top - er.top + 6;
    else if (er.bottom > cr.bottom) container.scrollTop += er.bottom - cr.bottom + 6;
  }, [activeId, filter]);

  const openMessage = (id: string) => {
    setInboxSelected(id);
    const msg = world.inbox.find((m) => m.id === id);
    if (msg && !msg.read) markInboxRead(id);
  };

  const handleFilter = (next: TagFilter) => {
    setFilter(next);
  };

  if (total === 0) {
    return (
      <div className="hp-page ib-page">
        <PageHeader
          eyebrow="INBOX · 收件箱"
          title="收件箱"
          subtitle={`${world.seasonLabel} · 董事会通知、比赛战报、转会动态、训练周报与媒体声音都会汇集到这里。`}
        />
        <div className="hp-panel ib-empty-page">
          <EmptyState
            icon={<Inbox size={24} />}
            title="收件箱空空如也"
            hint="新的董事会通知、比赛战报、转会动态与训练周报会出现在这里。完成一场比赛或完成一笔签约后记得回来看看。"
            action={
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setHubTab('dashboard')}>
                返回总览
              </button>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="hp-page ib-page">
      <PageHeader
        eyebrow="INBOX · 收件箱"
        title="收件箱"
        subtitle={`${world.seasonLabel} · 点击左侧邮件即可阅读并标记为已读；董事会、教练组、体育总监与媒体都会通过这里与你沟通。`}
        actions={
          <>
            <span className="hp-head-chip">
              <i className="hp-dot hp-dot--lime" /> 未读 <strong>{unread}</strong> 封 · 共 {total} 封
            </span>
            <button
              type="button"
              className="btn btn--soft btn--sm ib-readall"
              onClick={markAllInboxRead}
              disabled={unread === 0}
              title={unread === 0 ? '所有邮件都已读' : `将 ${unread} 封未读邮件全部标记为已读`}
            >
              <CheckCheck size={14} /> 全部已读
            </button>
          </>
        }
      />

      <div className="ib-layout">
        {/* ── Mail list ─────────────────────────────────────────────── */}
        <aside className="hp-panel ib-list" aria-label="邮件列表">
          <div className="ib-list__head">
            <div className="ib-list__titles">
              <div className="eyebrow eyebrow--plain ib-list__eyebrow">MAILBOX</div>
              <h2 className="display-cn ib-list__title">
                收件箱
                <span className="num">{filtered.length}</span>
              </h2>
            </div>
            <span className="ib-list__unread">
              <i className="hp-dot hp-dot--lime" /> 未读 {filter === 'all' ? unread : tagUnread[filter]}
            </span>
          </div>

          <div className="ib-filters" role="tablist" aria-label="按分类筛选邮件">
            {FILTERS.map((f) => {
              const count = f.key === 'all' ? total : tagCounts[f.key];
              const u = f.key === 'all' ? unread : tagUnread[f.key];
              const isActive = filter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`ib-filter${isActive ? ' is-active' : ''}`}
                  onClick={() => handleFilter(f.key)}
                >
                  {f.label}
                  <span className="ib-filter__count num">{count}</span>
                  {u > 0 && <i className="ib-filter__dot" title={`${u} 封未读`} />}
                </button>
              );
            })}
          </div>

          <div className="ib-list__scroll" ref={listRef}>
            {filtered.length === 0 ? (
              <EmptyState
                compact
                icon={<Inbox size={20} />}
                title="该分类暂无邮件"
                hint="换一个分类看看，或查看全部邮件。"
                action={
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => handleFilter('all')}>
                    查看全部邮件
                  </button>
                }
              />
            ) : (
              filtered.map((m) => {
                const meta = TAG_META[m.tag];
                const isActive = active?.id === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    data-msg-id={m.id}
                    className={`ib-item${isActive ? ' is-active' : ''}${m.read ? '' : ' is-unread'}`}
                    onClick={() => openMessage(m.id)}
                    aria-current={isActive ? 'true' : undefined}
                    aria-label={`${m.read ? '已读' : '未读'}邮件：${m.from}，${m.subject}`}
                  >
                    <span className="ib-item__top">
                      <span className="ib-item__dot" aria-hidden="true" />
                      <span className="ib-item__from">{m.from}</span>
                      <span className="ib-item__role">{m.fromRole}</span>
                      <span className="ib-item__date num">{formatDateShort(m.date)}</span>
                    </span>
                    <span className="ib-item__subject">{m.subject}</span>
                    <span className="ib-item__bottom">
                      <span className={`ib-tag ib-tag--${meta.tone}`}>{meta.label}</span>
                      <span className="ib-item__preview">{previewOf(m.body)}</span>
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="ib-list__foot">
            <span>
              共 <strong className="num">{filtered.length}</strong> 封 · 未读 <strong className="num">{filter === 'all' ? unread : tagUnread[filter]}</strong> 封
            </span>
            <span className="ib-list__foot-hint">点击邮件即标记已读</span>
          </div>
        </aside>

        {/* ── Reading pane ──────────────────────────────────────────── */}
        <section className="hp-panel ib-reader" aria-label="邮件阅读">
          {active && activeMeta ? (
            <>
              <div className="ib-reader__top">
                <div className="ib-reader__top-left">
                  <span className={`ib-tag ib-tag--${activeMeta.tone} ib-tag--lg`}>
                    {activeMeta.label} · {activeMeta.english}
                  </span>
                  {!active.read && (
                    <span className="ib-unread-pill">
                      <i className="hp-dot hp-dot--lime" /> 未读
                    </span>
                  )}
                  {active.round !== undefined && <span className="ib-round">{roundLabel(active.round)}</span>}
                </div>
                <div className="ib-reader__top-right">
                  {!active.read && (
                    <button
                      type="button"
                      className="ib-markread"
                      onClick={() => markInboxRead(active.id)}
                      title="将本封邮件标记为已读"
                    >
                      <Check size={12} /> 标为已读
                    </button>
                  )}
                  <span className="ib-reader__date">
                    <CalendarDays size={12} /> {formatDate(active.date)} · {formatWeekday(active.date)}
                  </span>
                </div>
              </div>

              <div className="ib-reader__scroll">
                <div className="ib-reader__head">
                  <span className={`ib-sender-avatar ib-sender-avatar--${activeMeta.tone}`} aria-hidden="true">
                    {active.from.slice(0, 1)}
                  </span>
                  <div className="ib-sender">
                    <div className="ib-sender__name">
                      {active.from}
                      <span>{active.fromRole}</span>
                    </div>
                    <div className="ib-sender__to">
                      致：{world.managerName} · {club.shortName} 主教练
                    </div>
                  </div>
                </div>

                <h2 className="ib-subject display-cn">{active.subject}</h2>

                <div className="ib-body">
                  {bodyLines.map((line, i) => {
                    if (line.trim() === '') return <div key={i} className="ib-body__gap" aria-hidden="true" />;
                    if (line.startsWith('——')) {
                      return (
                        <p key={i} className="ib-body__sig">
                          {line}
                        </p>
                      );
                    }
                    return <p key={i}>{line}</p>;
                  })}
                </div>

                <div className="ib-reader__foot">
                  <div className="ib-reader__foot-rule" aria-hidden="true">
                    <span>TOUCHLINE</span>
                  </div>
                  <div className="ib-reader__foot-meta">
                    <span>
                      <Inbox size={12} /> 俱乐部内部通讯 · {club.name}
                    </span>
                    <span className="ib-reader__foot-tag">
                      此邮件由 {active.from}（{active.fromRole}）发送
                    </span>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="ib-reader__empty">
              <EmptyState
                icon={<MailOpen size={24} />}
                title={filtered.length === 0 ? '该分类暂无邮件' : '选择一封邮件开始阅读'}
                hint={
                  filtered.length === 0
                    ? '这个分类下还没有收到邮件。可以切换到其他分类，或查看全部邮件。'
                    : '点击左侧列表中的任意邮件，即可在这里阅读完整内容；未读邮件会在打开时自动标记为已读。'
                }
                action={
                  filtered.length === 0 ? (
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => handleFilter('all')}>
                      查看全部邮件
                    </button>
                  ) : undefined
                }
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default InboxScreen;
