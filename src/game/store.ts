import { create } from 'zustand';
import type {
  FormationId,
  HubTab,
  MatchConfig,
  MatchResult,
  Screen,
  Tactics,
  TeamSetup,
  TrainingFocus,
  TrainingIntensity,
  World,
} from './types';
import {
  BENCH_SIZE,
  FREE_AGENT_CLUB_ID,
  MAX_SUBS,
  SQUAD_MAX,
  SQUAD_MIN,
  TACTIC_PRESETS,
} from './constants';
import { formatMoney, formatFee } from './format';
import {
  applyMatchday,
  simulateOtherFixtures,
  simulateUserQuick,
  startNextSeason as rolloverSeason,
} from './league';
import { buildMatchConfig, ensureWorldSetups } from './matchConfig';
import {
  getAskingPrice,
  getFixtureForClubInRound,
  getSeasonReview,
  getSquad,
  getTotalRounds,
  getUserClub,
  getUserFixture,
  getUserSquad,
  getWageBill,
  getWageSpace,
} from './selectors';
import {
  assignPlayerToSlot,
  autoPickSetup,
  isPlayerAvailable,
  setFormation,
  repairSetup,
} from './tactics';
import { cloneWorld, createWorld } from './world';

export const SAVE_KEY = 'touchline.career.v1';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

export interface ActionResult {
  ok: boolean;
  message: string;
}

interface GameStore {
  world: World | null;
  screen: Screen;
  hubTab: HubTab;
  liveConfig: MatchConfig | null;
  selectedPlayerId: string | null;
  toast: ToastMessage | null;
  hasSave: boolean;
  inboxSelectedId: string | null;

  // navigation
  setScreen: (screen: Screen) => void;
  goScreen: (screen: Screen) => void;
  goHub: (tab?: HubTab) => void;
  setHubTab: (tab: HubTab) => void;
  goMatchday: () => void;
  selectPlayer: (id: string | null) => void;
  setInboxSelected: (id: string | null) => void;

  // career lifecycle
  refreshSave: () => void;
  newCareer: (clubId: string, managerName?: string) => void;
  continueCareer: () => boolean;
  resetCareer: () => void;

  // user squad & tactics
  updateUserTactics: (partial: Partial<Tactics>) => void;
  applyTacticPreset: (tactics: Tactics) => void;
  setUserFormation: (formation: FormationId) => void;
  autoPickUserLineup: () => void;
  assignUserSlot: (slotId: string, playerId: string) => ActionResult;

  // training
  setTrainingFocus: (focus: TrainingFocus) => void;
  setTrainingIntensity: (intensity: TrainingIntensity) => void;

  // transfers
  signPlayer: (playerId: string) => ActionResult;
  sellPlayer: (playerId: string) => ActionResult;

  // inbox
  markInboxRead: (id: string) => void;
  markAllInboxRead: () => void;

  // match flow
  startLiveMatch: () => boolean;
  quickSimUserMatch: () => boolean;
  completeLiveMatch: (result: MatchResult) => void;
  finishPostMatch: () => void;
  startNextSeason: () => boolean;

  // ui feedback
  showToast: (text: string, tone?: ToastMessage['tone']) => void;
  clearToast: () => void;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
let toastSeq = 0;

function persistWorld(world: World): boolean {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ version: 1, savedAt: Date.now(), world }));
    return true;
  } catch {
    return false;
  }
}

function loadWorld(): World | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { version?: number; world?: World };
    if (!parsed || !parsed.world || !parsed.world.clubs || !parsed.world.userClubId) return null;
    const world = parsed.world;
    if (!world.clubs[world.userClubId]) return null;
    // Light integrity repair for older saves.
    if (!world.setups) world.setups = {};
    if (!Array.isArray(world.inbox)) world.inbox = [];
    if (!world.transfers) world.transfers = { history: [] };
    if (!Array.isArray(world.seasonHistory)) world.seasonHistory = [];
    if (!world.training) world.training = { focus: 'balanced', intensity: 'normal' };
    return world;
  } catch {
    return null;
  }
}

export const useGameStore = create<GameStore>((set, get) => {
  const commit = (world: World, extra?: Partial<GameStore>) => {
    persistWorld(world);
    set({ world, hasSave: true, ...extra });
  };

  const showToast = (text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = ++toastSeq;
    set({ toast: { id, text, tone } });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 3400);
  };

  return {
    world: null,
    screen: 'start',
    hubTab: 'dashboard',
    liveConfig: null,
    selectedPlayerId: null,
    toast: null,
    hasSave: false,
    inboxSelectedId: null,

    setScreen: (screen) => set({ screen }),
    goScreen: (screen) => set({ screen }),
    goHub: (tab = 'dashboard') => set({ screen: 'hub', hubTab: tab, selectedPlayerId: null }),
    setHubTab: (tab) => set({ hubTab: tab, selectedPlayerId: null }),
    goMatchday: () => {
      const world = get().world;
      if (!world) return;
      if (!getUserFixture(world)) {
        set({ screen: 'season-end' });
        return;
      }
      set({ screen: 'matchday', selectedPlayerId: null });
    },
    selectPlayer: (id) => set({ selectedPlayerId: id }),
    setInboxSelected: (id) => set({ inboxSelectedId: id }),

    refreshSave: () => {
      const saved = loadWorld();
      set({ hasSave: !!saved });
    },

    newCareer: (clubId, managerName = '林澈') => {
      const world = createWorld(clubId, managerName || '林澈');
      toastTimer = null;
      commit(world, {
        screen: 'hub',
        hubTab: 'dashboard',
        selectedPlayerId: null,
        liveConfig: null,
        inboxSelectedId: null,
        toast: null,
      });
    },

    continueCareer: () => {
      const world = loadWorld();
      if (!world) {
        set({ hasSave: false });
        showToast('没有找到可用的存档，请开启新生涯。', 'error');
        return false;
      }
      ensureWorldSetups(world);
      commit(world, {
        screen: 'hub',
        hubTab: 'dashboard',
        selectedPlayerId: null,
        liveConfig: null,
        inboxSelectedId: null,
        toast: null,
      });
      return true;
    },

    resetCareer: () => {
      try {
        localStorage.removeItem(SAVE_KEY);
      } catch {
        // ignore
      }
      set({
        world: null,
        screen: 'start',
        hubTab: 'dashboard',
        liveConfig: null,
        selectedPlayerId: null,
        inboxSelectedId: null,
        hasSave: false,
        toast: null,
      });
    },

    updateUserTactics: (partial) => {
      const world = get().world;
      if (!world) return;
      const next = cloneWorld(world);
      const setup = next.setups[next.userClubId];
      if (!setup) return;
      setup.tactics = { ...setup.tactics, ...partial };
      const club = next.clubs[next.userClubId];
      if (club) club.tactics = { ...setup.tactics };
      commit(next);
    },

    applyTacticPreset: (tactics) => {
      const world = get().world;
      if (!world) return;
      const next = cloneWorld(world);
      const setup = next.setups[next.userClubId];
      if (!setup) return;
      setup.tactics = { ...tactics };
      const club = next.clubs[next.userClubId];
      if (club) club.tactics = { ...tactics };
      commit(next);
      const preset = TACTIC_PRESETS.find(
        (p) => JSON.stringify(p.tactics) === JSON.stringify(tactics),
      );
      if (preset) showToast(`已应用战术预设：${preset.name}`, 'success');
    },

    setUserFormation: (formation) => {
      const world = get().world;
      if (!world) return;
      const next = cloneWorld(world);
      setFormation(next, next.userClubId, formation);
      commit(next);
      showToast(`阵型已切换为 ${formation}，首发已自动重排。`, 'success');
    },

    autoPickUserLineup: () => {
      const world = get().world;
      if (!world) return;
      const next = cloneWorld(world);
      const setup = next.setups[next.userClubId];
      next.setups[next.userClubId] = autoPickSetup(
        next,
        next.userClubId,
        setup?.formation ?? next.clubs[next.userClubId].formation,
        setup?.tactics ?? next.clubs[next.userClubId].tactics,
      );
      commit(next);
      showToast('已按能力与位置契合度自动选择最佳阵容。', 'success');
    },

    assignUserSlot: (slotId, playerId) => {
      const world = get().world;
      if (!world) return { ok: false, message: '尚未开始生涯' };
      const setup = world.setups[world.userClubId];
      if (!setup) return { ok: false, message: '未找到阵容' };
      if (setup.starters[slotId] === playerId) return { ok: false, message: '该球员已在此位置' };
      const player = world.players[playerId];
      if (!player || player.clubId !== world.userClubId) return { ok: false, message: '球员不在你的阵中' };
      if (!isPlayerAvailable(player)) {
        const reason = player.injuryWeeks > 0 ? `伤缺 ${player.injuryWeeks} 周` : `停赛 ${player.suspension} 场`;
        return { ok: false, message: `${player.name} 目前${reason}，无法出场` };
      }
      const next = cloneWorld(world);
      next.setups[next.userClubId] = assignPlayerToSlot(next, next.userClubId, slotId, playerId);
      commit(next);
      return { ok: true, message: `${player.name} 已进入首发` };
    },

    setTrainingFocus: (focus) => {
      const world = get().world;
      if (!world) return;
      const next = cloneWorld(world);
      next.training = { ...next.training, focus };
      commit(next);
    },

    setTrainingIntensity: (intensity) => {
      const world = get().world;
      if (!world) return;
      const next = cloneWorld(world);
      next.training = { ...next.training, intensity };
      commit(next);
    },

    signPlayer: (playerId) => {
      const world = get().world;
      if (!world) return { ok: false, message: '尚未开始生涯' };
      const target = world.players[playerId];
      if (!target) return { ok: false, message: '球员不存在' };
      if (target.clubId === world.userClubId) return { ok: false, message: '该球员已在你的阵中' };
      if (!target.transferListed) return { ok: false, message: '该球员目前为非卖品' };
      const squad = getUserSquad(world);
      if (squad.length >= SQUAD_MAX) return { ok: false, message: `一线队人数已达上限（${SQUAD_MAX} 人），请先出售球员` };
      const fee = getAskingPrice(target);
      const userClub = getUserClub(world);
      if (userClub.budget < fee) return { ok: false, message: `转会预算不足：需要 ${formatMoney(fee)}，仅剩 ${formatMoney(userClub.budget)}` };
      const wageSpace = getWageSpace(world, world.userClubId);
      if (target.wage > wageSpace) return { ok: false, message: `薪资空间不足：球员年薪 ${formatMoney(target.wage)}，可用空间 ${formatMoney(wageSpace)}` };

      const next = cloneWorld(world);
      const p = next.players[playerId];
      const fromClubId = p.clubId;
      const fromClub = next.clubs[fromClubId];
      const user = next.clubs[next.userClubId];
      user.budget -= fee;
      p.clubId = next.userClubId;
      p.transferListed = false;
      if (fromClubId !== FREE_AGENT_CLUB_ID) {
        // Free a shirt number if possible.
        const used = new Set(getSquad(next, next.userClubId).filter((x) => x.id !== p.id).map((x) => x.number));
        let num = 1;
        while (used.has(num) && num < 45) num++;
        p.number = num;
      }
      p.morale = Math.max(p.morale, 76);
      p.contractYears = Math.max(p.contractYears, 2);
      if (fromClubId !== FREE_AGENT_CLUB_ID) repairSetup(next, fromClubId);
      repairSetup(next, next.userClubId);
      next.transfers.history.unshift({
        playerId: p.id,
        playerName: p.name,
        type: 'in',
        fee,
        round: next.currentRound,
      });
      const body = `主教练，我们已与${fromClub ? fromClub.name : '球员本人'}达成协议，${p.name}（${p.position}，能力值 ${p.ovr}）正式加盟${user.name}。${fee > 0 ? `转会费 ${formatFee(fee)}，` : '以自由身加盟，'}年薪 ${formatMoney(p.wage)}。他将在训练场与球队会合，请安排体能与战术磨合。`;
      next.inbox.unshift({
        id: `msg-${next.inbox.length + 1}-transfer-in`,
        date: next.currentDate,
        from: '体育总监',
        fromRole: '体育总监',
        subject: `官宣｜${p.name} 加盟${user.shortName}`,
        body,
        tag: 'transfer',
        read: false,
        round: next.currentRound,
      });
      commit(next);
      showToast(`签下 ${p.name}（${formatFee(fee)}，年薪 ${formatMoney(p.wage)}）`, 'success');
      return { ok: true, message: `成功签下 ${p.name}` };
    },

    sellPlayer: (playerId) => {
      const world = get().world;
      if (!world) return { ok: false, message: '尚未开始生涯' };
      const p = world.players[playerId];
      if (!p || p.clubId !== world.userClubId) return { ok: false, message: '只能出售自己阵中的球员' };
      const squad = getUserSquad(world);
      if (squad.length <= SQUAD_MIN) return { ok: false, message: `一线队至少需要保留 ${SQUAD_MIN} 名球员` };
      const fee = Math.max(5, Math.round((p.value * 0.9) / 10) * 10);
      const next = cloneWorld(world);
      const cp = next.players[playerId];
      const user = next.clubs[next.userClubId];
      user.budget += fee;
      cp.clubId = FREE_AGENT_CLUB_ID;
      cp.transferListed = true;
      cp.morale = Math.max(50, cp.morale - 5);
      repairSetup(next, next.userClubId);
      next.transfers.history.unshift({
        playerId: cp.id,
        playerName: cp.name,
        type: 'out',
        fee,
        round: next.currentRound,
      });
      next.inbox.unshift({
        id: `msg-${next.inbox.length + 1}-transfer-out`,
        date: next.currentDate,
        from: '体育总监',
        fromRole: '体育总监',
        subject: `离队｜${cp.name} 转会离队`,
        body: `主教练，${cp.name}（${cp.position}，能力值 ${cp.ovr}）已正式离队，${fee > 0 ? `我们收回转会费 ${formatFee(fee)}。` : '双方协商解约。'}这笔资金已计入转会预算，请留意一线队人数与位置深度。`,
        tag: 'transfer',
        read: false,
        round: next.currentRound,
      });
      commit(next);
      showToast(`出售 ${cp.name}，回收 ${formatFee(fee)}`, 'success');
      return { ok: true, message: `已出售 ${cp.name}` };
    },

    markInboxRead: (id) => {
      const world = get().world;
      if (!world) return;
      const msg = world.inbox.find((m) => m.id === id);
      if (!msg || msg.read) return;
      const next = cloneWorld(world);
      const m = next.inbox.find((x) => x.id === id);
      if (m) m.read = true;
      commit(next);
    },

    markAllInboxRead: () => {
      const world = get().world;
      if (!world) return;
      if (world.inbox.every((m) => m.read)) return;
      const next = cloneWorld(world);
      next.inbox.forEach((m) => {
        m.read = true;
      });
      commit(next);
      showToast('已将全部邮件标记为已读。', 'info');
    },

    startLiveMatch: () => {
      const world = get().world;
      if (!world) return false;
      const fixture = getUserFixture(world);
      if (!fixture) {
        set({ screen: 'season-end' });
        return false;
      }
      if (fixture.result) {
        showToast('该轮比赛已经结束。', 'error');
        return false;
      }
      const next = cloneWorld(world);
      ensureWorldSetups(next);
      const config = buildMatchConfig(next);
      commit(next, { liveConfig: config, screen: 'match', selectedPlayerId: null });
      return true;
    },

    quickSimUserMatch: () => {
      const world = get().world;
      if (!world) return false;
      const fixture = getUserFixture(world);
      if (!fixture) {
        set({ screen: 'season-end' });
        return false;
      }
      if (fixture.result) {
        showToast('该轮比赛已经结束。', 'error');
        return false;
      }
      try {
        const next = cloneWorld(world);
        ensureWorldSetups(next);
        const userResult = simulateUserQuick(next, fixture);
        const otherResults = simulateOtherFixtures(next, fixture.round, fixture.id);
        applyMatchday(next, userResult, otherResults);
        commit(next, { liveConfig: null, screen: 'postmatch', selectedPlayerId: null, inboxSelectedId: null });
        return true;
      } catch (err) {
        console.error(err);
        showToast('快速模拟失败，请稍后重试。', 'error');
        return false;
      }
    },

    completeLiveMatch: (result) => {
      const world = get().world;
      if (!world) return;
      const fixture = world.fixtures.find((f) => f.id === result.fixtureId);
      if (!fixture || fixture.result) return;
      try {
        const next = cloneWorld(world);
        ensureWorldSetups(next);
        const otherResults = simulateOtherFixtures(next, result.round, result.fixtureId);
        applyMatchday(next, result, otherResults);
        commit(next, { liveConfig: null, screen: 'postmatch', selectedPlayerId: null, inboxSelectedId: null });
      } catch (err) {
        console.error(err);
        showToast('比赛结算出现异常，请重试。', 'error');
      }
    },

    finishPostMatch: () => {
      const world = get().world;
      if (!world) return;
      const total = getTotalRounds(world);
      if (world.currentRound >= total) {
        set({ screen: 'season-end', selectedPlayerId: null });
      } else {
        set({ screen: 'hub', hubTab: 'dashboard', selectedPlayerId: null });
      }
    },

    startNextSeason: () => {
      const world = get().world;
      if (!world) return false;
      const review = getSeasonReview(world);
      if (review.sacked) {
        showToast('董事会已决定解雇你，无法继续执教。请重新开始生涯。', 'error');
        return false;
      }
      try {
        const next = cloneWorld(world);
        rolloverSeason(next);
        ensureWorldSetups(next);
        commit(next, { screen: 'hub', hubTab: 'dashboard', selectedPlayerId: null, inboxSelectedId: null, liveConfig: null });
        showToast(`欢迎来到 ${next.seasonLabel}，新赛季开始！`, 'success');
        return true;
      } catch (err) {
        console.error(err);
        showToast('赛季推进失败，请重试。', 'error');
        return false;
      }
    },

    showToast,
    clearToast: () => {
      if (toastTimer) clearTimeout(toastTimer);
      set({ toast: null });
    },
  };
});

export function hasSavedCareer(): boolean {
  try {
    return !!localStorage.getItem(SAVE_KEY);
  } catch {
    return false;
  }
}

export interface SavedCareerSummary {
  managerName: string;
  clubName: string;
  seasonLabel: string;
  currentRound: number;
  totalRounds: number;
  savedAt: number;
}

export function getSavedCareerSummary(): SavedCareerSummary | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; world?: World };
    const w = parsed.world;
    if (!w || !w.clubs?.[w.userClubId]) return null;
    return {
      managerName: w.managerName || '主教练',
      clubName: w.clubs[w.userClubId].name,
      seasonLabel: w.seasonLabel || `${w.season} 赛季`,
      currentRound: w.currentRound,
      totalRounds: getTotalRounds(w),
      savedAt: parsed.savedAt ?? w.createdAt ?? 0,
    };
  } catch {
    return null;
  }
}

// Helpers for tests / debugging.
export const STORE_LIMITS = { SQUAD_MIN, SQUAD_MAX, MAX_SUBS, BENCH_SIZE };
