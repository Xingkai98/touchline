import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MatchResult } from '../src/game/types';
import { getFormation } from '../src/game/formations';
import { getTransferMarket, getWageBill, getUserSquad } from '../src/game/selectors';
import { simulateQuickMatch } from '../src/game/quickSim';

// Minimal in-memory localStorage so the Zustand store can persist in Node.
const mem = new Map<string, string>();
const storage: Storage = {
  get length() {
    return mem.size;
  },
  clear: () => mem.clear(),
  getItem: (k) => (mem.has(k) ? mem.get(k)! : null),
  key: (i) => [...mem.keys()][i] ?? null,
  removeItem: (k) => {
    mem.delete(k);
  },
  setItem: (k, v) => {
    mem.set(k, String(v));
  },
};

type StoreModule = typeof import('../src/game/store');
let mod: StoreModule;
let store: StoreModule['useGameStore'];

beforeAll(async () => {
  (globalThis as unknown as { localStorage: Storage }).localStorage = storage;
  mod = await import('../src/game/store');
  store = mod.useGameStore;
});

beforeEach(() => {
  storage.clear();
  store.getState().resetCareer();
});

const getWorld = () => {
  const w = store.getState().world;
  if (!w) throw new Error('world missing');
  return w;
};

describe('career store', () => {
  it('creates a career, persists the save and can continue it', () => {
    store.getState().newCareer('shv', '林澈');
    const s = store.getState();
    expect(s.screen).toBe('hub');
    expect(s.hubTab).toBe('dashboard');
    expect(s.world?.userClubId).toBe('shv');
    expect(s.world?.managerName).toBe('林澈');
    expect(s.hasSave).toBe(true);
    expect(storage.getItem(mod.SAVE_KEY)).toContain('"userClubId":"shv"');
    expect(mod.getSavedCareerSummary()).toMatchObject({
      clubName: '上海远洋',
      managerName: '林澈',
      seasonLabel: '2027 赛季',
      currentRound: 0,
      totalRounds: 22,
    });
    // Simulate a browser reload: forget in-memory state, then continue from the save.
    store.setState({ world: null, screen: 'start' });
    expect(store.getState().continueCareer()).toBe(true);
    expect(store.getState().screen).toBe('hub');
    expect(store.getState().world?.userClubId).toBe('shv');
    expect(store.getState().world?.inbox.length).toBeGreaterThanOrEqual(3);
    // Reset clears both memory and save.
    store.getState().resetCareer();
    expect(store.getState().screen).toBe('start');
    expect(store.getState().world).toBeNull();
    expect(storage.getItem(mod.SAVE_KEY)).toBeNull();
    expect(store.getState().continueCareer()).toBe(false);
  });

  it('signs a transfer-listed player within budget and wage limits', () => {
    store.getState().newCareer('shv', '测试');
    const before = structuredClone(getWorld());
    const target = getTransferMarket(before).find((t) => t.player.clubId !== 'free' && t.player.clubId !== 'shv')!;
    expect(target).toBeTruthy();
    const result = store.getState().signPlayer(target.player.id);
    expect(result.ok).toBe(true);
    const after = getWorld();
    expect(after.players[target.player.id].clubId).toBe('shv');
    expect(after.players[target.player.id].transferListed).toBe(false);
    expect(after.clubs.shv.budget).toBe(before.clubs.shv.budget - target.askingPrice);
    expect(getUserSquad(after)).toHaveLength(24);
    expect(after.transfers.history[0]).toMatchObject({ playerId: target.player.id, type: 'in', fee: target.askingPrice });
    expect(store.getState().toast?.tone).toBe('success');
    expect(store.getState().toast?.text).toContain('签下');
    // Persisted automatically.
    const saved = JSON.parse(storage.getItem(mod.SAVE_KEY)!) as { world: { players: Record<string, { clubId: string }> } };
    expect(saved.world.players[target.player.id].clubId).toBe('shv');

    // Cannot sign a player who is not listed or who is already ours.
    const own = getUserSquad(after)[0];
    expect(store.getState().signPlayer(own.id).ok).toBe(false);
    const notListed = Object.values(after.players).find((p) => p.clubId !== 'shv' && p.clubId !== 'free' && !p.transferListed)!;
    expect(store.getState().signPlayer(notListed.id).ok).toBe(false);
    expect(store.getState().signPlayer('does-not-exist').ok).toBe(false);
  });

  it('rejects a signing the budget cannot cover', () => {
    store.getState().newCareer('qdb', '测试');
    // Simulate a board that has tightened the purse strings after a bad window.
    const squeezed = structuredClone(getWorld());
    squeezed.clubs.qdb.budget = 100;
    store.setState({ world: squeezed });
    const before = getWorld();
    const expensive = getTransferMarket(before)
      .filter((t) => t.askingPrice > before.clubs.qdb.budget)
      .sort((a, b) => b.askingPrice - a.askingPrice)[0];
    expect(expensive).toBeTruthy();
    const result = store.getState().signPlayer(expensive.player.id);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('预算不足');
    expect(getWorld().players[expensive.player.id].clubId).toBe(expensive.player.clubId);
    expect(getUserSquad(getWorld())).toHaveLength(23);
  });

  it('sells a player, repairs the XI, frees wages and enforces the minimum squad size', () => {
    store.getState().newCareer('shv', '测试');
    const first = getWorld();
    const setup = first.setups.shv;
    const starters = new Set(Object.values(setup.starters));
    // Pick a squad player who is not a starter, so the XI stays intact.
    const benchPlayer = Object.values(first.players).find((p) => p.clubId === 'shv' && !starters.has(p.id))!;
    const beforeBudget = first.clubs.shv.budget;
    const beforeBill = getWageBill(first, 'shv');
    const res = store.getState().sellPlayer(benchPlayer.id);
    expect(res.ok).toBe(true);
    const after = getWorld();
    expect(after.players[benchPlayer.id].clubId).toBe('free');
    expect(after.players[benchPlayer.id].transferListed).toBe(true);
    expect(after.clubs.shv.budget).toBeGreaterThan(beforeBudget);
    expect(getWageBill(after, 'shv')).toBeLessThan(beforeBill);
    expect(getUserSquad(after)).toHaveLength(22);
    expect(after.transfers.history[0]).toMatchObject({ playerId: benchPlayer.id, type: 'out' });
    const formation = getFormation(after.setups.shv.formation);
    for (const slot of formation.slots) {
      expect(after.players[after.setups.shv.starters[slot.id]]?.clubId).toBe('shv');
    }
    // Sell down to 16; the 17th sale must be refused.
    while (getUserSquad(getWorld()).length > 16) {
      const startersNow = new Set(Object.values(getWorld().setups.shv.starters));
      const candidate = getUserSquad(getWorld()).find((p) => !startersNow.has(p.id)) ?? getUserSquad(getWorld())[0];
      expect(store.getState().sellPlayer(candidate.id).ok).toBe(true);
    }
    expect(getUserSquad(getWorld())).toHaveLength(16);
    const refused = store.getState().sellPlayer(getUserSquad(getWorld())[0].id);
    expect(refused.ok).toBe(false);
    expect(refused.message).toContain('至少');
    // Selling a player who is not ours is refused.
    expect(store.getState().sellPlayer('does-not-exist').ok).toBe(false);
  });

  it('updates tactics, formation, lineup and training, persisting every change', () => {
    store.getState().newCareer('cdp', '测试');
    store.getState().updateUserTactics({ mentality: 'attacking', pressing: 'high', tempo: 'fast', passing: 'direct', width: 'wide', line: 'high' });
    let w = getWorld();
    expect(w.setups.cdp.tactics).toMatchObject({ mentality: 'attacking', pressing: 'high', tempo: 'fast', passing: 'direct', width: 'wide', line: 'high' });
    expect(w.clubs.cdp.tactics.mentality).toBe('attacking');

    store.getState().setUserFormation('3-5-2');
    w = getWorld();
    expect(w.setups.cdp.formation).toBe('3-5-2');
    const formation = getFormation('3-5-2');
    for (const slot of formation.slots) {
      expect(w.players[w.setups.cdp.starters[slot.id]]?.clubId).toBe('cdp');
    }
    expect(new Set(Object.values(w.setups.cdp.starters)).size).toBe(11);

    store.getState().autoPickUserLineup();
    w = getWorld();
    expect(Object.keys(w.setups.cdp.starters)).toHaveLength(11);
    expect(w.players[w.setups.cdp.starters.gk].position).toBe('GK');

    // Swap a bench player into the first outfield slot through the slot API.
    const slotId = Object.keys(w.setups.cdp.starters).find((id) => id !== 'gk')!;
    const benchId = w.setups.cdp.bench.find((id) => w.players[id].position !== 'GK' && w.players[id].injuryWeeks === 0)!;
    const swap = store.getState().assignUserSlot(slotId, benchId);
    expect(swap.ok).toBe(true);
    w = getWorld();
    expect(w.setups.cdp.starters[slotId]).toBe(benchId);
    const bad = store.getState().assignUserSlot(slotId, 'does-not-exist');
    expect(bad.ok).toBe(false);

    store.getState().setTrainingFocus('defence');
    store.getState().setTrainingIntensity('light');
    w = getWorld();
    expect(w.training).toEqual({ focus: 'defence', intensity: 'light' });
    const saved = JSON.parse(storage.getItem(mod.SAVE_KEY)!) as { world: { training: { focus: string }; setups: { cdp: { formation: string } } } };
    expect(saved.world.training.focus).toBe('defence');
    expect(saved.world.setups.cdp.formation).toBe('3-5-2');

    // Inbox read state.
    const unread = w.inbox.filter((m) => !m.read);
    expect(unread.length).toBeGreaterThan(0);
    store.getState().markInboxRead(unread[0].id);
    expect(getWorld().inbox.find((m) => m.id === unread[0].id)?.read).toBe(true);
    store.getState().markAllInboxRead();
    expect(getWorld().inbox.every((m) => m.read)).toBe(true);
  });

  it('runs quick-sim and live match completion through the full matchday lifecycle', () => {
    store.getState().newCareer('shv', '测试');
    // Round 1: quick sim.
    expect(store.getState().quickSimUserMatch()).toBe(true);
    expect(store.getState().screen).toBe('postmatch');
    let w = getWorld();
    expect(w.currentRound).toBe(1);
    expect(w.fixtures.filter((f) => f.round === 0).every((f) => !!f.result)).toBe(true);
    expect(w.lastReport?.userFixtureId).toBeTruthy();
    store.getState().finishPostMatch();
    expect(store.getState().screen).toBe('hub');

    // Round 2: live match start -> complete with an engine-shaped result.
    expect(store.getState().startLiveMatch()).toBe(true);
    expect(store.getState().screen).toBe('match');
    const config = store.getState().liveConfig!;
    expect(config.fixtureId).toBeTruthy();
    const fixture = getWorld().fixtures.find((f) => f.id === config.fixtureId)!;
    // The real engine emits engine: 'live'; the statistical model is used here only
    // to produce a structurally identical MatchResult for the store test.
    const result: MatchResult = {
      ...simulateQuickMatch({
        fixture,
        homeClub: config.homeClub,
        awayClub: config.awayClub,
        homeSetup: config.homeSetup,
        awaySetup: config.awaySetup,
        players: config.players,
        seed: 4242,
      }),
      engine: 'live',
    };
    store.getState().completeLiveMatch(result);
    expect(store.getState().screen).toBe('postmatch');
    w = getWorld();
    expect(w.currentRound).toBe(2);
    expect(w.fixtures.find((f) => f.id === config.fixtureId)?.result?.homeGoals).toBe(result.homeGoals);
    const roundResults = w.fixtures.filter((f) => f.round === 1).map((f) => f.result);
    expect(roundResults.every((r) => !!r)).toBe(true);
    // Duplicate completion must be ignored (no double application).
    const snapshot = JSON.stringify(w.fixtures.filter((f) => f.round === 1).map((f) => f.result));
    store.getState().completeLiveMatch(result);
    expect(JSON.stringify(getWorld().fixtures.filter((f) => f.round === 1).map((f) => f.result))).toBe(snapshot);
    expect(getWorld().currentRound).toBe(2);
    // Post-match: rounds remain -> hub; final round -> season end.
    store.getState().finishPostMatch();
    expect(store.getState().screen).toBe('hub');
    while (getWorld().currentRound < 22) {
      expect(store.getState().quickSimUserMatch()).toBe(true);
      store.getState().finishPostMatch();
    }
    expect(getWorld().currentRound).toBe(22);
    expect(store.getState().screen).toBe('season-end');
    const season = getWorld().season;
    expect(store.getState().startNextSeason()).toBe(true);
    expect(store.getState().screen).toBe('hub');
    expect(getWorld().season).toBe(season + 1);
    expect(getWorld().currentRound).toBe(0);
    expect(getWorld().fixtures.filter((f) => f.result)).toHaveLength(0);
  });
});
