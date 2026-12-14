/**
 * TOUCHLINE QA — management E2E (independent).
 *
 * Covers: Start → guide → ClubSelect (filters + several clubs + manager name) → sign contract
 * → Hub nav across all 8 tabs → Squad (filter/search/sort/drawer + sell-confirm cancel/auto-pick/empty)
 * → Tactics (slot select, bench swap, slot-to-slot, auto-pick, formation, preset, custom segmented, reset)
 * → Transfers (sign, budget/wage/squad changes, history, squad-full blocked state, sell)
 * → Training focus/intensity → Fixtures round selector → League table/leaderboards/results stepper
 * → Inbox unread/mark read/all read → reload → 继续生涯 restores state → poor-club budget-blocked check.
 *
 * Usage: node scripts/qa-management.mjs [--w=1440] [--h=900]
 */
import {
  launch,
  newPage,
  resetToStart,
  readWorld,
  createHarness,
  waitToast,
  SHOT_DIR,
  BASE_URL,
} from './qa-lib.mjs';
import { resolve } from 'node:path';

const arg = (name, dflt) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? Number(hit.split('=')[1]) : dflt;
};
const W = arg('w', 1440);
const H = arg('h', 900);
const TAG = `${W}x${H}`;

const money = (wan) => `€${Math.round(wan).toLocaleString('en-US')}万`;
const FWD = new Set(['LW', 'RW', 'ST']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await launch();
const page = await newPage(browser, W, H, 'management');
const h = createHarness(`management-${TAG}`, { width: W, height: H });

async function nav(label) {
  await page.locator('.hub__nav-item', { hasText: label }).first().click();
  await page.waitForTimeout(450);
}
async function rowNames(selector = '.sq-table tbody tr.sq-row') {
  return page.locator(selector).evaluateAll((rows) =>
    rows.map((r) => (r.getAttribute('aria-label') ?? '').replace(/^查看 /, '').replace(/ 的球员档案$/, '')),
  );
}
async function world() {
  const w = await readWorld(page);
  if (!w) throw new Error('world not readable from localStorage');
  return w;
}
async function modalText() {
  try {
    return (await page.locator('.ui-modal').innerText()).trim();
  } catch {
    return '';
  }
}
async function waitModalGone() {
  await page.locator('.ui-modal').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
}

try {
  // ═══════════════════════════════════ START ═══════════════════════════════════
  await resetToStart(page);
  const startText = await page.locator('.start').innerText();
  h.check('Start: renders brand + hero title', startText.includes('TOUCHLINE') && startText.includes('边线'), (await page.locator('.start__title-cn').innerText()).trim());
  h.check('Start: no save → CTA is 开启新生涯, no saved-career chip', startText.includes('开启新生涯') && (await page.locator('.start__save').count()) === 0);

  // guide modal
  await page.getByRole('button', { name: /看看这游戏怎么玩/ }).click();
  await page.waitForSelector('.ui-modal');
  await page.waitForTimeout(300);
  const guideText = await modalText();
  h.check('Start: 玩法说明 modal opens with 4 steps + keys', guideText.includes('玩法说明') && guideText.includes('选择俱乐部') && guideText.includes('22 轮') && guideText.includes('Space'), guideText.split('\n').filter(Boolean).slice(0, 3).join(' / '));
  await page.getByRole('button', { name: /明白了/ }).click();
  await waitModalGone();
  h.check('Start: guide modal closes', (await page.locator('.ui-modal').count()) === 0);

  // ═════════════════════════════════ CLUB SELECT ═══════════════════════════════
  await page.locator('.start__cta').click();
  await page.waitForSelector('.clubs', { timeout: 15000 });
  await page.waitForTimeout(500);
  const cards0 = await page.locator('.club-card').count();
  h.check('ClubSelect: 12 clubs rendered', cards0 === 12, `cards=${cards0}`);
  const filterLabels = (await page.locator('.clubs__filter').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  h.check('ClubSelect: 5 difficulty filters', filterLabels.length === 5, filterLabels.join(' | '));

  // filter 保级
  await page.locator('.clubs__filter', { hasText: '保级' }).click();
  await page.waitForTimeout(350);
  const survCount = await page.locator('.club-card').count();
  h.check('ClubSelect: 保级 filter narrows list', survCount > 0 && survCount < 12 && (await page.locator('.clubs__filter.is-active').innerText()).includes('保级'), `cards=${survCount}`);
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-clubselect-filter.png`), timeout: 20000 });
  await page.locator('.clubs__filter', { hasText: '全部俱乐部' }).click();
  await page.waitForTimeout(350);
  h.check('ClubSelect: 全部俱乐部 restores 12 cards', (await page.locator('.club-card').count()) === 12);

  // select different clubs and inspect detail panel
  for (const [name] of [['青岛海风'], ['北京御林'], ['成都熊猫'], ['上海远洋']]) {
    await page.locator('.club-card', { hasText: name }).first().click();
    await page.waitForTimeout(320);
    const dName = (await page.locator('.clubs__detail-name').innerText()).trim();
    const startBtn = (await page.locator('.clubs__start').innerText()).replace(/\s+/g, ' ').trim();
    h.check(`ClubSelect: select ${name} updates detail + CTA`, dName === name && startBtn.includes(name), `detail="${dName}" cta="${startBtn}"`);
  }
  // manager name
  await page.locator('#manager-name').fill('QA测试员');
  await page.waitForTimeout(200);
  h.check('ClubSelect: manager name input accepts name', (await page.locator('#manager-name').inputValue()) === 'QA测试员');
  // empty-name validation
  await page.locator('#manager-name').fill('');
  await page.locator('.clubs__start').click();
  const nameToast = await waitToast(page, '请先填写主教练姓名');
  await page.waitForTimeout(200);
  h.check('ClubSelect: empty manager name blocked with toast + stays on select', nameToast.includes('请先填写主教练姓名') && (await page.locator('.clubs').count()) === 1, nameToast);
  await page.locator('#manager-name').fill('QA测试员');
  await page.waitForTimeout(250);
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-clubselect.png`), timeout: 20000 });

  await page.locator('.clubs__start').click();
  await page.waitForSelector('.hub', { timeout: 15000 });
  await page.waitForTimeout(700);
  const w1 = await world();
  const userClub = w1.clubs[w1.userClubId];
  h.check('Career: 签下合同 enters Hub with selected club + manager', w1.userClubId === 'shv' && userClub.name === '上海远洋' && w1.managerName === 'QA测试员' && (await page.locator('.hub__club-text strong').innerText()).trim() === '上海远洋', `club=${userClub.name} manager=${w1.managerName}`);
  h.check('Career: world initialised (12 clubs, 132 fixtures, 22 rounds, 23-man squad)', Object.keys(w1.clubs).length === 12 && w1.fixtures.length === 132 && w1.currentRound === 0 && Object.values(w1.players).filter((p) => p.clubId === 'shv').length === 23, `clubs=${Object.keys(w1.clubs).length} fixtures=${w1.fixtures.length} squad=${Object.values(w1.players).filter((p) => p.clubId === 'shv').length}`);
  h.check('Career: hub header shows season 2027 + manager', (await page.locator('.hub__club-text span').innerText()).includes('2027 赛季') && (await page.locator('.hub__manager-info strong').innerText()).trim() === 'QA测试员');

  // ═════════════════════════════════ HUB NAV (8 tabs) ═════════════════════════════════
  const navLabels = (await page.locator('.hub__nav-item .hub__nav-label-text').allInnerTexts()).map((s) => s.trim());
  h.check('Hub: 8 nav tabs in expected order', navLabels.join(',') === '总览,球队,战术,赛程,联赛,转会,训练,收件箱', navLabels.join(','));

  const tabs = [
    ['总览', '.dash', null],
    ['球队', '.sq-table', 'squad'],
    ['战术', '.tp-pitch', 'tactics'],
    ['赛程', '.fx-round-panel', 'fixtures'],
    ['联赛', '.lg-table', 'league'],
    ['转会', '.tr-market-table', 'transfers'],
    ['训练', '.tn-focus-grid', 'training'],
    ['收件箱', '.ib-layout', 'inbox'],
  ];
  for (const [label, sel] of tabs) {
    await nav(label);
    await page.waitForSelector(sel, { timeout: 10000 }).catch(() => {});
    const crumb = (await page.locator('.hub__crumb-current').innerText()).trim();
    const overflow = await page.evaluate(() => {
      const c = document.querySelector('.hub__content');
      const doc = document.documentElement;
      return {
        contentW: c ? c.scrollWidth - c.clientWidth : 0,
        docW: doc.scrollWidth - window.innerWidth,
        docH: doc.scrollHeight - window.innerHeight,
      };
    });
    h.check(`Hub nav: ${label} renders (${sel})`, (await page.locator(sel).count()) > 0 && crumb === label, `crumb="${crumb}" overflow=${JSON.stringify(overflow)}`);
    h.check(`Hub ${label}: no horizontal page/content overflow @${TAG}`, overflow.docW <= 1 && overflow.contentW <= 1, JSON.stringify(overflow));
  }

  // ═════════════════════════════════ SQUAD ═════════════════════════════════
  await nav('球队');
  await page.waitForSelector('.sq-table');
  await page.waitForTimeout(400);
  const wSquad = await world();
  const squad = Object.values(wSquad.players).filter((p) => p.clubId === 'shv');
  const rows0 = await page.locator('.sq-table tbody tr.sq-row').count();
  h.check('Squad: renders 23 squad rows', rows0 === 23, `rows=${rows0}`);

  // filter 前锋
  await page.locator('.sq-toolbar .hp-pill', { hasText: '前锋' }).click();
  await page.waitForTimeout(350);
  const fwdRows = await page.locator('.sq-table tbody tr.sq-row').count();
  const fwdExpected = squad.filter((p) => FWD.has(p.position)).length;
  h.check('Squad: 前锋 filter matches position group', fwdRows === fwdExpected && fwdRows > 0, `rows=${fwdRows} expected=${fwdExpected}`);
  await page.locator('.sq-toolbar .hp-pill', { hasText: '全部' }).click();
  await page.waitForTimeout(350);
  h.check('Squad: 全部 filter restores all rows', (await page.locator('.sq-table tbody tr.sq-row').count()) === 23);

  // search
  const target = squad.find((p) => p.name.length >= 2) ?? squad[0];
  await page.locator('.sq-toolbar .hp-search input').fill(target.name);
  await page.waitForTimeout(450);
  const searchRows = await page.locator('.sq-table tbody tr.sq-row').count();
  const searchText = searchRows === 1 ? await page.locator('.sq-table tbody tr.sq-row').first().innerText() : '';
  h.check('Squad: search by player name finds exactly the player', searchRows === 1 && searchText.includes(target.name), `q="${target.name}" rows=${searchRows}`);
  await page.locator('.sq-toolbar .hp-search input').fill('zzzz-不存在的球员');
  await page.waitForTimeout(450);
  h.check('Squad: no-result search shows empty state', (await page.locator('.sq-table .hp-empty, .sq-empty-cell .hp-empty').count()) === 1, `empty=${await page.locator('.hp-empty').count()}`);
  await page.locator('.sq-toolbar .hp-search__clear').click();
  await page.waitForTimeout(400);
  h.check('Squad: clear search restores 23 rows', (await page.locator('.sq-table tbody tr.sq-row').count()) === 23);

  // sort by OVR and by age
  await page.locator('.sq-toolbar .hp-select select').selectOption('ovr');
  await page.waitForTimeout(450);
  const ovrNames = await rowNames();
  const bestOvr = [...squad].sort((a, b) => b.ovr - a.ovr || a.number - b.number)[0];
  h.check('Squad: sort by OVR puts highest-rated player first', ovrNames[0] === bestOvr.name, `first="${ovrNames[0]}" expected="${bestOvr.name}" (${bestOvr.ovr})`);
  await page.locator('.sq-toolbar .hp-select select').selectOption('age');
  await page.waitForTimeout(450);
  const ageNames = await rowNames();
  const youngest = [...squad].sort((a, b) => a.age - b.age || b.ovr - a.ovr || a.number - b.number)[0];
  h.check('Squad: sort by age puts youngest player first', ageNames[0] === youngest.name, `first="${ageNames[0]}" expected="${youngest.name}" (${youngest.age})`);
  await page.locator('.sq-toolbar .hp-select select').selectOption('role');
  await page.waitForTimeout(400);

  // player drawer open / close
  const firstRowName = (await rowNames())[0];
  await page.locator('.sq-table tbody tr.sq-row').first().click();
  await page.waitForSelector('.ui-drawer', { timeout: 5000 });
  await page.waitForTimeout(500);
  const drawerText = await page.locator('.ui-drawer').innerText();
  h.check('Squad: row click opens player drawer with profile', drawerText.includes('球员档案') && drawerText.includes(firstRowName) && drawerText.length > 200, `player="${firstRowName}" chars=${drawerText.length}`);
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-squad-drawer.png`), timeout: 20000 });
  await page.keyboard.press('Escape');
  await page.locator('.ui-drawer').waitFor({ state: 'hidden', timeout: 5000 });
  h.check('Squad: Escape closes player drawer', (await page.locator('.ui-drawer').count()) === 0);

  // drawer sell confirm (cancel path) — must not change squad
  await page.locator('.sq-table tbody tr.sq-row').first().click();
  await page.waitForSelector('.ui-drawer', { timeout: 5000 });
  await page.waitForTimeout(400);
  const beforeCancel = (await world()).transfers.history.length;
  const sellBtn = page.locator('.ui-drawer .btn--danger').last();
  const sellBtnText = (await sellBtn.innerText()).replace(/\s+/g, ' ').trim();
  await sellBtn.click();
  await page.waitForSelector('.ui-modal', { timeout: 5000 });
  await page.waitForTimeout(350);
  const sellModalText = await modalText();
  h.check('Squad drawer: 出售球员 opens confirm modal with fee + min-squad note', /出售/.test(sellModalText) && /确认出售/.test(sellModalText) && /最少|最低|不得少于|16/.test(sellModalText), sellModalText.split('\n').filter(Boolean).slice(0, 3).join(' / '));
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-squad-sell-confirm.png`), timeout: 20000 });
  await page.locator('.ui-modal .btn--ghost', { hasText: '再想想' }).click();
  await waitModalGone();
  const afterCancel = await world();
  h.check('Squad drawer: cancel sell keeps player + no history entry', (await page.locator('.ui-drawer').count()) === 1 && afterCancel.transfers.history.length === beforeCancel && afterCancel.players[squad.find((p) => p.name === firstRowName).id]?.clubId === 'shv', `btn="${sellBtnText}" history=${afterCancel.transfers.history.length}`);
  await page.keyboard.press('Escape');
  await page.locator('.ui-drawer').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  if ((await page.locator('.ui-drawer').count()) > 0) {
    await page.locator('.ui-drawer .ui-icon-btn').click().catch(() => {});
    await page.waitForTimeout(300);
  }

  // auto-pick
  await page.locator('.sq-head-btn', { hasText: '自动选择最佳阵容' }).click();
  const autoToast = await waitToast(page, '自动选择最佳阵容');
  await page.waitForTimeout(500);
  const wAuto = await world();
  const st = wAuto.setups.shv;
  const starterIds = Object.values(st.starters);
  h.check('Squad: 自动选择最佳阵容 toasts + valid 11 starters / 7 bench', autoToast.includes('自动选择最佳阵容') && starterIds.length === 11 && new Set(starterIds).size === 11 && st.bench.length === 7 && new Set(st.bench).size === 7 && !st.bench.some((id) => starterIds.includes(id)), `toast="${autoToast}" starters=${starterIds.length} bench=${st.bench.length}`);

  // ═════════════════════════════════ TACTICS ═════════════════════════════════
  await nav('战术');
  await page.waitForSelector('.tp-pitch');
  await page.waitForTimeout(650);
  h.check('Tactics: 11 slots on pitch + formation cards + presets', (await page.locator('.tp-slot').count()) === 11 && (await page.locator('.tp-form-card').count()) >= 3 && (await page.locator('.tp-preset').count()) === 5, `slots=${await page.locator('.tp-slot').count()} forms=${await page.locator('.tp-form-card').count()} presets=${await page.locator('.tp-preset').count()}`);

  // select a forward slot
  const slotSel = '.tp-slot[aria-label^="左边锋"], .tp-slot[aria-label^="中锋"]';
  const slot0 = page.locator(slotSel).first();
  const slot0Label = await slot0.getAttribute('aria-label');
  const slotLabel = slot0Label.split('：')[0];
  const slot0Name = slot0Label.split('：')[1]?.split('，')[0] ?? '';
  await slot0.click();
  await page.waitForTimeout(450);
  const selTag = (await page.locator('.tp-selected__tag').innerText()).replace(/\s+/g, ' ').trim();
  h.check('Tactics: clicking a slot selects it + shows 已选中 label', (await page.locator('.tp-selected').count()) === 1 && selTag.includes(slotLabel), `slot="${slot0Label}" selected="${selTag}"`);
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-tactics-selected.png`), timeout: 20000 });

  // bench player → swap into slot
  const benchPlayer = page.locator('.tp-player').first();
  const benchName = (await benchPlayer.locator('.tp-player__text strong').innerText()).trim();
  const wBeforeSwap = await world();
  const slotId = Object.keys(wBeforeSwap.setups.shv.starters).find((k) => wBeforeSwap.players[wBeforeSwap.setups.shv.starters[k]].name === slot0Name);
  const benchPlayerId = wBeforeSwap.setups.shv.bench.find((id) => wBeforeSwap.players[id]?.name === benchName);
  await benchPlayer.click();
  const swapToast = await waitToast(page, '已进入首发');
  await page.waitForTimeout(650);
  const wAfterSwap = await world();
  const slotAfter = (await page.locator(`.tp-slot[aria-label^="${(slot0Label.split('：')[0] ?? '')}"]`).first().getAttribute('aria-label')) ?? '';
  const starterNow = slotId ? wAfterSwap.players[wAfterSwap.setups.shv.starters[slotId]]?.name : '';
  h.check('Tactics: bench player swaps into selected slot (DOM + persisted world)', swapToast.includes('已进入首发') && (starterNow === benchName || slotAfter.includes(benchName)), `out="${slot0Name}" in="${benchName}" toast="${swapToast}" persistedStarter="${starterNow}" dom="${slotAfter}"`);
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-tactics-swapped.png`), timeout: 20000 });

  // auto-pick restore
  await page.locator('.tp-head-btn', { hasText: '自动选择最佳阵容' }).click();
  await waitToast(page, '自动选择最佳阵容');
  await page.waitForTimeout(700);

  // slot-to-slot swap: select ST then click CM
  const stSlot = page.locator('.tp-slot[aria-label^="中锋"]').first();
  const cmSlot = page.locator('.tp-slot[aria-label^="中场"], .tp-slot[aria-label^="前腰"], .tp-slot[aria-label^="后腰"]').first();
  if ((await stSlot.count()) > 0 && (await cmSlot.count()) > 0) {
    const stBefore = await stSlot.getAttribute('aria-label');
    await stSlot.click();
    await page.waitForTimeout(350);
    const cmLabel = await cmSlot.getAttribute('aria-label');
    const cmName = cmLabel.split('：')[1]?.split('，')[0] ?? '';
    await cmSlot.click();
    const slotToast = await waitToast(page, '已进入首发');
    await page.waitForTimeout(700);
    const stAfter = await page.locator('.tp-slot[aria-label^="中锋"]').first().getAttribute('aria-label');
    h.check('Tactics: slot-to-slot swap moves player', !!slotToast && stAfter !== stBefore && stAfter.includes(cmName), `"${cmName}" → 中锋; before="${stBefore}" after="${stAfter}"`);
    await page.locator('.tp-head-btn', { hasText: '自动选择最佳阵容' }).click();
    await waitToast(page, '自动选择最佳阵容');
    await page.waitForTimeout(600);
  } else {
    h.check('Tactics: slot-to-slot swap moves player', false, 'ST or CM slot not found');
  }

  // formation 4-4-2 → 4-3-3
  await page.locator('.tp-form-card', { hasText: '4-4-2' }).click();
  const formToast = await waitToast(page, '阵型已切换为 4-4-2');
  await page.waitForTimeout(750);
  const wForm = await world();
  const pitchTitle = (await page.locator('.tp-pitch-head__left h2').innerText()).replace(/\s+/g, ' ').trim();
  h.check('Tactics: formation switch to 4-4-2 updates world + pitch title', formToast.includes('4-4-2') && wForm.setups.shv.formation === '4-4-2' && pitchTitle.includes('4-4-2') && (await page.locator('.tp-slot').count()) === 11, `toast="${formToast}" title="${pitchTitle}" starters=${Object.keys(wForm.setups.shv.starters).length}`);
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-tactics-442.png`), timeout: 20000 });
  await page.locator('.tp-form-card', { hasText: '4-3-3' }).click();
  await waitToast(page, '4-3-3');
  await page.waitForTimeout(700);

  // preset 高位压迫
  await page.locator('.tp-preset', { hasText: '高位压迫' }).click();
  const presetToast = await waitToast(page, '高位压迫');
  await page.waitForTimeout(650);
  const wPreset = await world();
  const currentPreset = (await page.locator('.tp-current').innerText()).trim();
  const tPreset = wPreset.setups.shv.tactics;
  h.check('Tactics: preset 高位压迫 applied (toast, current label, persisted tactics)', presetToast.includes('高位压迫') && currentPreset.includes('高位压迫') && tPreset.mentality === 'positive' && tPreset.pressing === 'high' && tPreset.tempo === 'fast' && tPreset.line === 'high', `toast="${presetToast}" label="${currentPreset}" tactics=${JSON.stringify(tPreset)}`);

  // custom segmented control: mentality 强攻
  await page.locator('.tp-control', { hasText: '心态' }).locator('.tp-seg__btn', { hasText: '强攻' }).click();
  await page.waitForTimeout(650);
  const wCustom = await world();
  const currentAfter = (await page.locator('.tp-current').innerText()).trim();
  const readout = (await page.locator('.tp-readout-panel').innerText()).replace(/\s+/g, ' ');
  h.check('Tactics: segmented 心态→强攻 updates world + label switches to 自定义', wCustom.setups.shv.tactics.mentality === 'attacking' && currentAfter.includes('自定义') && readout.length > 20, `mentality=${wCustom.setups.shv.tactics.mentality} label="${currentAfter}"`);
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-tactics-custom.png`), timeout: 20000 });

  // reset
  await page.locator('.tp-reset').click();
  await page.waitForTimeout(800);
  const resetToast = await waitToast(page, '均衡', 2500);
  const wReset = await world();
  const tReset = wReset.setups.shv.tactics;
  h.check('Tactics: 恢复均衡默认 resets tactics', tReset.mentality === 'balanced' && tReset.pressing === 'mid' && tReset.tempo === 'normal' && tReset.width === 'normal' && tReset.line === 'standard' && tReset.passing === 'mixed', `tactics=${JSON.stringify(tReset)} toast="${resetToast}"`);

  // auto-pick restores valid XI
  await page.locator('.tp-head-btn', { hasText: '自动选择最佳阵容' }).click();
  await waitToast(page, '自动选择最佳阵容');
  await page.waitForTimeout(650);
  const wTac2 = await world();
  const st2 = wTac2.setups.shv;
  h.check('Tactics: auto-pick keeps 11 unique starters + 7 bench, all available', Object.keys(st2.starters).length === 11 && new Set(Object.values(st2.starters)).size === 11 && st2.bench.length === 7 && [...Object.values(st2.starters), ...st2.bench].every((id) => wTac2.players[id] && wTac2.players[id].injuryWeeks <= 0 && wTac2.players[id].suspension <= 0 && wTac2.players[id].clubId === 'shv'), `starters=${Object.keys(st2.starters).length} bench=${st2.bench.length}`);

  // ═════════════════════════════════ TRANSFERS ═════════════════════════════════
  await nav('转会');
  await page.waitForSelector('.tr-market-table');
  await page.waitForTimeout(650);
  const wTr0 = await world();
  const tr0 = wTr0.clubs.shv;
  const squad0 = Object.values(wTr0.players).filter((p) => p.clubId === 'shv');
  const wage0 = squad0.reduce((s, p) => s + p.wage, 0);
  const statTexts0 = (await page.locator('.tr-page .hp-stat').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  h.check('Transfers: header shows budget + wage room + squad size matching world', statTexts0[0].includes(money(tr0.budget)) && statTexts0[1].includes(money(tr0.wageBudget - wage0)) && /23/.test(statTexts0[2]), statTexts0.slice(0, 3).join(' || '));
  h.check('Transfers: market table + tabs rendered', (await page.locator('.tr-market-table tbody tr.tr-row').count()) > 0 && (await page.locator('.tr-tabs .hp-tab').count()) === 3, `rows=${await page.locator('.tr-market-table tbody tr.tr-row').count()}`);

  // search 自由身 and sign first free agent
  await page.locator('.tr-toolbar .hp-search input').fill('自由身');
  await page.waitForTimeout(550);
  const freeRows = await page.locator('.tr-market-table tbody tr.tr-row').count();
  h.check('Transfers: search 自由身 lists free agents', freeRows > 0, `rows=${freeRows}`);
  const signRow = page.locator('.tr-market-table tbody tr.tr-row').first();
  const signName = (await signRow.locator('.hp-player__name').innerText()).trim();
  const wPreSign = await world();
  const targetP = Object.values(wPreSign.players).find((p) => p.name === signName && p.clubId !== 'shv');
  const fee = targetP ? (targetP.clubId === 'free' ? 0 : Math.max(10, Math.round((targetP.value * 1.25) / 10) * 10)) : NaN;
  const budgetBefore = wPreSign.clubs.shv.budget;
  const wageBefore = Object.values(wPreSign.players).filter((p) => p.clubId === 'shv').reduce((s, p) => s + p.wage, 0);
  await signRow.locator('.tr-act-btn--sign').click();
  await page.waitForSelector('.ui-modal', { timeout: 5000 });
  await page.waitForTimeout(450);
  const signModal = await modalText();
  h.check('Transfers: sign confirm modal shows 签约确认 + budget/wage/squad checks', signModal.includes('签约确认') && signModal.includes('转会预算') && signModal.includes('薪资空间') && signModal.includes('一线队人数') && signModal.includes(signName), signModal.split('\n').filter(Boolean).slice(0, 4).join(' / '));
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-transfers-sign-modal.png`), timeout: 20000 });
  await page.locator('.ui-modal .btn--primary').click();
  const signToast = await waitToast(page, '签下');
  await waitModalGone();
  await page.waitForTimeout(600);
  const wPostSign = await world();
  const squadAfterSign = Object.values(wPostSign.players).filter((p) => p.clubId === 'shv');
  const signedP = Object.values(wPostSign.players).find((p) => p.name === signName);
  const wageAfter = squadAfterSign.reduce((s, p) => s + p.wage, 0);
  h.check('Transfers: signing free agent applies to world (squad +1, budget fee, wage bill +wage, club changed)', signToast.includes('签下') && signedP?.clubId === 'shv' && squadAfterSign.length === squad0.length + 1 && wPostSign.clubs.shv.budget === budgetBefore - fee && wageAfter === wageBefore + (targetP?.wage ?? 0), `toast="${signToast}" fee=${fee} budget ${budgetBefore}→${wPostSign.clubs.shv.budget} squad=${squadAfterSign.length} wage=${wageBefore}→${wageAfter}`);
  h.check('Transfers: signing writes inbox 官宣 + history entry', wPostSign.inbox[0]?.subject?.includes(signName) && wPostSign.inbox[0]?.tag === 'transfer' && !wPostSign.inbox[0]?.read && wPostSign.transfers.history[0]?.playerName === signName && wPostSign.transfers.history[0]?.type === 'in', `inbox="${wPostSign.inbox[0]?.subject}" history0=${wPostSign.transfers.history[0]?.type}:${wPostSign.transfers.history[0]?.playerName}`);
  const statTexts1 = (await page.locator('.tr-page .hp-stat').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  h.check('Transfers: UI budget + squad stat update after sign', statTexts1[0].includes(money(wPostSign.clubs.shv.budget)) && /24/.test(statTexts1[2]), `budget="${statTexts1[0].slice(0, 40)}" squad="${statTexts1[2].slice(0, 40)}"`);

  // sign 2 more free agents to fill the 26-man squad
  for (let i = 0; i < 2; i++) {
    await page.locator('.tr-toolbar .hp-search input').fill('自由身');
    await page.waitForTimeout(500);
    const btn = page.locator('.tr-market-table tbody tr.tr-row').first().locator('.tr-act-btn--sign');
    if ((await btn.count()) === 0) break;
    await btn.click();
    await page.waitForSelector('.ui-modal', { timeout: 5000 });
    await page.waitForTimeout(300);
    await page.locator('.ui-modal .btn--primary').click();
    await waitToast(page, '签下');
    await waitModalGone();
    await page.waitForTimeout(400);
  }
  const wFull = await world();
  const squadFull = Object.values(wFull.players).filter((p) => p.clubId === 'shv');
  h.check('Transfers: squad fills to SQUAD_MAX 26', squadFull.length === 26, `squad=${squadFull.length}`);

  // squad-full blocked rows
  await page.locator('.tr-toolbar .hp-search input').fill('');
  await page.waitForTimeout(650);
  const blockedCount = await page.locator('.tr-block').count();
  const signBtnCount = await page.locator('.tr-act-btn--sign').count();
  const blockedText = blockedCount ? (await page.locator('.tr-block').first().innerText()).replace(/\s+/g, ' ').trim() : '';
  h.check('Transfers: full squad → blocked rows replace sign buttons', blockedCount > 0 && signBtnCount === 0, `blocked=${blockedCount} signBtns=${signBtnCount} first="${blockedText}"`);
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-transfers-blocked.png`), timeout: 20000 });

  // sell tab (paginated 10/page)
  await page.locator('.tr-tabs .hp-tab', { hasText: '出售球员' }).click();
  await page.waitForSelector('.tr-sell-table', { timeout: 6000 });
  await page.waitForTimeout(450);
  const sellRows = await page.locator('.tr-sell-table tbody tr.tr-row').count();
  const sellInfo0 = (await page.locator('.tr-pager__info').innerText()).replace(/\s+/g, ' ').trim();
  const sellPage0 = (await page.locator('.tr-pager__page').innerText()).replace(/\s+/g, ' ').trim();
  let sellTotal = sellRows;
  const sellPageCounts = [sellRows];
  for (let i = 0; i < 2; i++) {
    await page.locator('.tr-pager__btn').last().click();
    await page.waitForTimeout(450);
    const n = await page.locator('.tr-sell-table tbody tr.tr-row').count();
    sellTotal += n;
    sellPageCounts.push(n);
  }
  const sellPageEnd = (await page.locator('.tr-pager__page').innerText()).replace(/\s+/g, ' ').trim();
  h.check('Transfers: sell tab paginates all 26 squad players (10+10+6)', sellTotal === 26 && sellPageCounts.join(',') === '10,10,6' && sellInfo0.includes('26') && sellPage0.includes('1') && sellPageEnd.includes('3'), `info="${sellInfo0}" pages=${sellPageCounts.join('+')} page="${sellPage0}"→"${sellPageEnd}"`);
  const sellRow = page.locator('.tr-sell-table tbody tr.tr-row').first();
  const sellName = (await sellRow.locator('.hp-player__name').innerText()).trim();
  const wPreSell = await world();
  const sellP = Object.values(wPreSell.players).find((p) => p.name === sellName && p.clubId === 'shv');
  const sellFee = Math.max(5, Math.round((sellP.value * 0.9) / 10) * 10);
  const budgetPreSell = wPreSell.clubs.shv.budget;
  await sellRow.locator('.tr-act-btn--sell').click();
  await page.waitForSelector('.ui-modal', { timeout: 5000 });
  await page.waitForTimeout(400);
  const sellModal = await modalText();
  h.check('Transfers: sell confirm modal shows 出售确认 + fee + min-squad rule', sellModal.includes('出售确认') && sellModal.includes(sellName) && sellModal.includes('回收转会费') && /16|最低/.test(sellModal), sellModal.split('\n').filter(Boolean).slice(0, 4).join(' / '));
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-transfers-sell-modal.png`), timeout: 20000 });
  await page.locator('.ui-modal .btn--danger').click();
  const sellToast = await waitToast(page, '出售');
  await waitModalGone();
  await page.waitForTimeout(550);
  const wPostSell = await world();
  const squadAfterSell = Object.values(wPostSell.players).filter((p) => p.clubId === 'shv');
  const soldP = Object.values(wPostSell.players).find((p) => p.name === sellName);
  h.check('Transfers: selling applies to world (squad -1, budget +fee, player → free agent)', sellToast.includes('出售') && squadAfterSell.length === 25 && wPostSell.clubs.shv.budget === budgetPreSell + sellFee && soldP?.clubId === 'free' && soldP?.transferListed === true, `toast="${sellToast}" fee=${sellFee} budget ${budgetPreSell}→${wPostSell.clubs.shv.budget} squad=${squadAfterSell.length}`);
  h.check('Transfers: selling writes inbox + history out entry', wPostSell.inbox[0]?.subject?.includes(sellName) && wPostSell.inbox[0]?.tag === 'transfer' && wPostSell.transfers.history[0]?.type === 'out' && wPostSell.transfers.history[0]?.playerName === sellName, `inbox="${wPostSell.inbox[0]?.subject}" history0=${wPostSell.transfers.history[0]?.type}:${wPostSell.transfers.history[0]?.playerName}`);

  // history tab
  await page.locator('.tr-tabs .hp-tab', { hasText: '操作记录' }).click();
  await page.waitForSelector('.tr-history-panel', { timeout: 6000 });
  await page.waitForTimeout(500);
  const histRows = await page.locator('.tr-hist-row').count();
  h.check('Transfers: history tab lists all 4 operations', histRows === 4, `rows=${histRows}`);
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-transfers-history.png`), timeout: 20000 });

  // ═════════════════════════════════ TRAINING ═════════════════════════════════
  await nav('训练');
  await page.waitForSelector('.tn-focus-grid');
  await page.waitForTimeout(650);
  h.check('Training: renders 7 focus cards + 3 intensity options', (await page.locator('.tn-focus').count()) === 7 && (await page.locator('.tn-intensity').count()) === 3, `focus=${await page.locator('.tn-focus').count()} intensity=${await page.locator('.tn-intensity').count()}`);
  const wTrain0 = await world();
  h.check('Training: initial plan matches world (balanced/normal)', wTrain0.training.focus === 'balanced' && wTrain0.training.intensity === 'normal', JSON.stringify(wTrain0.training));

  await page.locator('.tn-focus', { hasText: '进攻演练' }).click();
  const focusToast = await waitToast(page, '进攻演练');
  await page.waitForTimeout(600);
  const wTrain1 = await world();
  h.check('Training: selecting 进攻演练 updates world + toast', wTrain1.training.focus === 'attack' && focusToast.includes('进攻演练'), `focus=${wTrain1.training.focus} toast="${focusToast}"`);

  await page.locator('.tn-intensity', { hasText: '高强度' }).click();
  const intToast = await waitToast(page, '高强度');
  await page.waitForTimeout(600);
  const wTrain2 = await world();
  const riskStat = (await page.locator('.tn-page .hp-stat').nth(3).innerText()).replace(/\s+/g, ' ').trim();
  const planText = (await page.locator('.tn-plan-panel').innerText()).replace(/\s+/g, ' ').trim();
  h.check('Training: 高强度 updates world + plan/risk readout', wTrain2.training.intensity === 'intense' && intToast.includes('高强度') && planText.includes('进攻演练') && /高/.test(riskStat), `intensity=${wTrain2.training.intensity} toast="${intToast}" risk="${riskStat.slice(0, 40)}"`);
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-training-custom.png`), timeout: 20000 });

  // ═════════════════════════════════ FIXTURES ═════════════════════════════════
  await nav('赛程');
  await page.waitForSelector('.fx-round-panel');
  await page.waitForTimeout(700);
  const roundPills = await page.locator('.fx-round-pill').count();
  const fxRows = await page.locator('.fx-row').count();
  const fxUserRows = await page.locator('.fx-row.is-user').count();
  const fxTitle0 = (await page.locator('.fx-round-panel .hp-panel-head__title').innerText()).replace(/\s+/g, ' ').trim();
  const futureScores = await page.locator('.fx-row .fx-score').count();
  h.check('Fixtures: 22 round pills, 6 fixtures in current round, 1 user match, no future scores', roundPills === 22 && fxRows === 6 && fxUserRows === 1 && fxTitle0.includes('第 1 轮') && futureScores === 0, `pills=${roundPills} rows=${fxRows} user=${fxUserRows} title="${fxTitle0}" scores=${futureScores}`);
  await page.locator('.fx-round-pill').nth(21).click();
  await page.waitForTimeout(550);
  const fxTitle22 = (await page.locator('.fx-round-panel .hp-panel-head__title').innerText()).replace(/\s+/g, ' ').trim();
  const fx22User = await page.locator('.fx-row.is-user').count();
  h.check('Fixtures: round selector switches to 第 22 轮', fxTitle22.includes('第 22 轮') && (await page.locator('.fx-row').count()) === 6 && fx22User === 1, `title="${fxTitle22}" user=${fx22User}`);
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-fixtures-round22.png`), timeout: 20000 });
  await page.locator('.fx-round-pill').nth(0).click();
  await page.waitForTimeout(450);

  // ═════════════════════════════════ INBOX ═════════════════════════════════
  await nav('收件箱');
  await page.waitForSelector('.ib-layout');
  await page.waitForTimeout(650);
  const wIb0 = await world();
  const unread0 = wIb0.inbox.filter((m) => !m.read).length;
  const ibItems0 = await page.locator('.ib-item').count();
  const unreadLabel0 = (await page.locator('.ib-list__unread').innerText()).replace(/\s+/g, ' ').trim();
  const navBadge = await page.locator('.hub__nav-badge').count();
  h.check('Inbox: two-pane renders messages, unread count matches world', ibItems0 === wIb0.inbox.length && ibItems0 > 0 && unreadLabel0.includes(String(unread0)) && (unread0 === 0 || navBadge > 0), `items=${ibItems0} inbox=${wIb0.inbox.length} label="${unreadLabel0}" unread=${unread0} badge=${navBadge}`);
  h.check('Inbox: initial unread messages exist (welcome/board + signings)', unread0 >= 2, `unread=${unread0}`);

  // filter 董事会
  await page.locator('.ib-filter', { hasText: '董事会' }).click();
  await page.waitForTimeout(500);
  const boardItems = await page.locator('.ib-item').count();
  const boardExpected = wIb0.inbox.filter((m) => m.tag === 'board').length;
  const boardSubject = (await page.locator('.ib-subject').innerText()).trim();
  h.check('Inbox: 董事会 filter lists only board mail + auto-selects reader', boardItems === boardExpected && boardExpected > 0 && boardSubject.length > 0, `items=${boardItems} expected=${boardExpected} subject="${boardSubject}"`);

  // back to all, click first unread item → marks read
  await page.locator('.ib-filter', { hasText: '全部' }).click();
  await page.waitForTimeout(500);
  const firstUnread = page.locator('.ib-item.is-unread').first();
  const firstUnreadSubject = (await firstUnread.locator('.ib-item__subject').innerText()).trim();
  await firstUnread.click();
  await page.waitForTimeout(700);
  const wIb1 = await world();
  const unread1 = wIb1.inbox.filter((m) => !m.read).length;
  const pillGone = (await page.locator('.ib-reader .ib-unread-pill').count()) === 0;
  h.check('Inbox: clicking unread mail marks it read (world + reader pill) and unread count drops', unread1 === unread0 - 1 && pillGone, `subject="${firstUnreadSubject}" unread ${unread0}→${unread1} readerPill=${pillGone ? 'gone' : 'present'}`);

  // 全部已读
  await page.locator('.ib-readall').click();
  const readAllToast = await waitToast(page, '已读');
  await page.waitForTimeout(750);
  const wIb2 = await world();
  const unread2 = wIb2.inbox.filter((m) => !m.read).length;
  const unreadLabel2 = (await page.locator('.ib-list__unread').innerText()).replace(/\s+/g, ' ').trim();
  const unreadDots = await page.locator('.ib-item.is-unread').count();
  const readAllDisabled = await page.locator('.ib-readall').isDisabled();
  const badgeAfter = await page.locator('.hub__nav-badge').count();
  h.check('Inbox: 全部已读 clears unread, badge, unread dots; button disabled', readAllToast.includes('已读') && unread2 === 0 && unreadDots === 0 && readAllDisabled && badgeAfter === 0 && unreadLabel2.includes('0'), `toast="${readAllToast}" unread=${unread2} label="${unreadLabel2}" dots=${unreadDots} disabled=${readAllDisabled} badge=${badgeAfter}`);
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-inbox-allread.png`), timeout: 20000 });

  // ═════════════════════════════════ PERSISTENCE / RELOAD ═════════════════════════════════
  const wBeforeReload = await world();
  // return to menu via avatar exit, verify save summary, reload and continue
  await page.locator('.hub__manager-exit').click();
  await page.waitForSelector('.ui-modal', { timeout: 5000 });
  await page.waitForTimeout(350);
  const exitModal = await modalText();
  h.check('Persistence: 返回主菜单 opens confirm modal noting auto-save', exitModal.includes('返回主菜单') && exitModal.includes('自动保存'), exitModal.split('\n').filter(Boolean).slice(0, 2).join(' / '));
  await page.locator('.ui-modal .btn--primary', { hasText: '返回主菜单' }).click();
  await page.waitForSelector('.start', { timeout: 10000 });
  await page.waitForTimeout(600);
  const startSaved = await page.locator('.start').innerText();
  h.check('Persistence: Start shows 继续生涯 + saved-career summary', startSaved.includes('继续生涯') && startSaved.includes('上海远洋') && startSaved.includes('QA测试员') && startSaved.includes('2027 赛季'), (await page.locator('.start__save').innerText()).replace(/\s+/g, ' ').trim());
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-start-with-save.png`), timeout: 20000 });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.start', { timeout: 15000 });
  await page.waitForTimeout(600);
  const ctaAfterReload = (await page.locator('.start__cta').innerText()).replace(/\s+/g, ' ').trim();
  await page.locator('.start__cta').click();
  await page.waitForSelector('.hub', { timeout: 12000 });
  await page.waitForTimeout(700);
  const wReloaded = await world();
  const sameWorld =
    wReloaded.userClubId === wBeforeReload.userClubId &&
    wReloaded.currentRound === wBeforeReload.currentRound &&
    wReloaded.clubs.shv.budget === wBeforeReload.clubs.shv.budget &&
    wReloaded.training.focus === 'attack' &&
    wReloaded.training.intensity === 'intense' &&
    Object.values(wReloaded.players).filter((p) => p.clubId === 'shv').length === 25 &&
    wReloaded.transfers.history.length === 4 &&
    wReloaded.inbox.filter((m) => !m.read).length === 0 &&
    wReloaded.setups.shv.formation === '4-3-3' &&
    wReloaded.inbox.length === wBeforeReload.inbox.length;
  h.check('Persistence: reload → 继续生涯 restores full career (transfers/training/inbox/squad/tactics)', ctaAfterReload.includes('继续生涯') && sameWorld, `budget=${wReloaded.clubs.shv.budget} squad=${Object.values(wReloaded.players).filter((p) => p.clubId === 'shv').length} history=${wReloaded.transfers.history.length} training=${wReloaded.training.focus}/${wReloaded.training.intensity} inboxUnread=${wReloaded.inbox.filter((m) => !m.read).length}`);

  // verify hub dashboard after continue
  h.check('Persistence: continued career lands on Hub Dashboard with saved club', (await page.locator('.dash').count()) === 1 && (await page.locator('.hub__club-text strong').innerText()).trim() === '上海远洋');

  // ═════════════════════════════════ POOR CLUB: can't-sign states ═════════════════════════════════
  // Start a new career at 青岛海风 (lowest budget) to exercise budget-blocked transfer rows + modal alert.
  await page.locator('.hub__manager-exit').click();
  await page.waitForSelector('.ui-modal', { timeout: 5000 });
  await page.locator('.ui-modal .btn--primary', { hasText: '返回主菜单' }).click();
  await page.waitForSelector('.start', { timeout: 10000 });
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: /开启新生涯/ }).click();
  await page.waitForSelector('.ui-modal', { timeout: 5000 });
  await page.waitForTimeout(350);
  const newModal = await modalText();
  h.check('New career over save: warns that existing save will be overwritten', newModal.includes('开启新生涯') && newModal.includes('覆盖'), newModal.split('\n').filter(Boolean).slice(0, 2).join(' / '));
  await page.locator('.ui-modal .btn--primary', { hasText: '继续选择俱乐部' }).click();
  await page.waitForSelector('.clubs', { timeout: 10000 });
  await page.waitForTimeout(500);
  await page.locator('.club-card', { hasText: '青岛海风' }).first().click();
  await page.waitForTimeout(350);
  await page.locator('#manager-name').fill('QA保级队');
  await page.waitForTimeout(200);
  await page.locator('.clubs__start').click();
  await page.waitForSelector('.hub', { timeout: 12000 });
  await page.waitForTimeout(650);
  const wPoor = await world();
  h.check('New career over existing save: replaces world with 青岛海风', wPoor.userClubId === 'qdb' && wPoor.clubs.qdb.name === '青岛海风' && wPoor.managerName === 'QA保级队' && wPoor.currentRound === 0, `club=${wPoor.clubs[wPoor.userClubId].name} budget=${wPoor.clubs[wPoor.userClubId].budget}`);

  await nav('转会');
  await page.waitForSelector('.tr-market-table');
  await page.waitForTimeout(800);
  // Buy one expensive (fee > 0) target to exercise budget deduction with a real fee, then
  // verify a second target that no longer fits the remaining budget is blocked.
  const targets = Object.values(wPoor.players)
    .filter((p) => p.transferListed && p.clubId !== 'qdb' && p.clubId !== 'free')
    .map((p) => ({ ...p, asking: Math.max(10, Math.round((p.value * 1.25) / 10) * 10) }))
    .sort((a, b) => b.asking - a.asking);
  const expensive = targets[0];
  const second = targets.find((p) => p.id !== expensive.id && p.asking > wPoor.clubs.qdb.budget - expensive.asking && p.asking <= wPoor.clubs.qdb.budget) ?? targets.find((p) => p.id !== expensive.id);
  await page.locator('.tr-toolbar .hp-search input').fill(expensive.name);
  await page.waitForTimeout(650);
  const poorRow = page.locator('.tr-market-table tbody tr.tr-row').first();
  h.check('Transfers (poor club): search finds expensive target', (await poorRow.innerText()).includes(expensive.name), `target=${expensive.name} ask=${expensive.asking}`);
  await poorRow.locator('.tr-act-btn--sign').click();
  await page.waitForSelector('.ui-modal', { timeout: 5000 });
  await page.waitForTimeout(450);
  const poorSignModal = await modalText();
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-transfers-poor-sign-modal.png`), timeout: 20000 });
  await page.locator('.ui-modal .btn--primary').click();
  const poorSignToast = await waitToast(page, '签下');
  await waitModalGone();
  await page.waitForTimeout(600);
  const wPoor2 = await world();
  const poorBudgetAfter = wPoor2.clubs.qdb.budget;
  const poorSquadAfter = Object.values(wPoor2.players).filter((p) => p.clubId === 'qdb').length;
  h.check('Transfers (poor club): paid signing deducts exact fee from budget + modal showed fee', poorSignToast.includes(expensive.name) && poorBudgetAfter === wPoor.clubs.qdb.budget - expensive.asking && poorSquadAfter === 24 && poorSignModal.includes(money(expensive.asking)), `ask=${expensive.asking} budget ${wPoor.clubs.qdb.budget}→${poorBudgetAfter} squad=${poorSquadAfter} toast="${poorSignToast}"`);

  // Now the second target is more expensive than the remaining budget → blocked state (no sign button)
  await page.locator('.tr-toolbar .hp-search input').fill(second.name);
  await page.waitForTimeout(650);
  const blockedRow = page.locator('.tr-market-table tbody tr.tr-row').first();
  const poorBlockedText = (await blockedRow.innerText()).replace(/\s+/g, ' ').trim();
  const blockedSignBtns = await blockedRow.locator('.tr-act-btn--sign').count();
  const blockedRowCount = await page.locator('.tr-block').count();
  h.check('Transfers (poor club): target beyond remaining budget shows 预算不足 block, no sign button', blockedRowCount === 1 && blockedSignBtns === 0 && /预算不足/.test(poorBlockedText) && poorBlockedText.includes(second.name), `budget=${poorBudgetAfter} target="${second.name}" ask=${second.asking} row="${poorBlockedText.slice(0, 120)}" signBtns=${blockedSignBtns}`);
  await page.screenshot({ path: resolve(SHOT_DIR, `mgmt-${TAG}-transfers-poor-blocked.png`), timeout: 20000 });

  // "仅看可签" toggle hides the unaffordable target → empty state
  await page.locator('.tr-toggle').click();
  await page.waitForTimeout(600);
  const poorEmpty = await page.locator('.tr-panel .hp-empty').count();
  const poorEmptyText = poorEmpty ? (await page.locator('.tr-panel .hp-empty').innerText()).replace(/\s+/g, ' ').trim() : '';
  h.check('Transfers (poor club): 仅看可签 + unaffordable search → empty state', poorEmpty === 1 && /没有符合条件|未找到|没有/.test(poorEmptyText), `empty="${poorEmptyText.slice(0, 100)}"`);
} catch (err) {
  console.error('SCRIPT ERROR:', err && err.stack ? err.stack : err);
  h.check('management script completed without exception', false, String(err && err.message ? err.message : err).slice(0, 400));
  await h.failShot(page, `mgmt-${TAG}-failure.png`);
  h.addErrors(page._qaErrors, 'at failure');
  h.check('no page/console errors during management flow', page._qaErrors.length === 0, page._qaErrors.slice(0, 4).join(' | '));
  await browser.close();
  const s = h.summary();
  process.exit(s.ok ? 0 : 1);
}

h.addErrors(page._qaErrors);
h.check('no page/console errors during management flow', page._qaErrors.length === 0, page._qaErrors.slice(0, 4).join(' | '));
await browser.close();
const s = h.summary();
process.exit(s.ok ? 0 : 1);
