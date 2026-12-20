# TOUCHLINE 边线 — Independent QA Report

> Owner: `qa` (independent QA; no feature source files were modified).
> Target: `http://127.0.0.1:5188` (dev server), Windows, Node 25, system Chrome + `playwright-core`.
> Browser: headless Chrome, `args: ['--no-sandbox']` only (default ANGLE/D3D11 GPU path; no SwiftShader).
> Verified on the **frozen** final tree (engine final batch landed 00:26; last app edit 00:37; all final runs after that).
> Report generated: 2026-12-15 (Asia/Shanghai). Every number below comes from the scripts in `scripts/qa-*.mjs`; raw
> machine-readable results are in `shots/qa-screens/results-*.json` and `shots/qa-screens/realism-metrics.json`.
>
> **2026-12-20 playback-timing revalidation:** `1×` is now real time (was 12×) and the pause panel has a
> 「本场用时」 selector alongside new fast-forward presets up to `64×`. The updated `qa-live.mjs` passes **58/58**
> at 1440×900 (146.5 s) and **58/58** at 1280×720 (143.1 s), including a measured 1× rate of 1.000 match-second
> per real-second, a seconds-ticking scoreboard clock, and target-duration → speed mapping checks. `npm test` passes
> **39/39 in 6 files** and `npm run build` passes. The 53/53 counts and 8× timing notes in the narrative below
> describe the original 2026-12-15 snapshot.

## 1. Verdict

**All seven QA flows PASS.** No blocker, major, or moderate defects were found. Five low-severity / informational
observations are listed in §8; none affects correctness, data integrity, or the core game loop.

| # | Flow | Result | Evidence |
|---|---|---|---|
| 1 | Management E2E @1440×900 | **PASS 92/92** (69.9 s, 0 page/console errors) | `results-management-1440x900.json`, 18 screenshots `mgmt-1440x900-*` |
| 1 | Management E2E @1280×720 | **PASS 92/92** (71.0 s, 0 errors) | `results-management-1280x720.json`, `mgmt-1280x720-*` |
| 2 | Full season quick-sim 22 rounds → SeasonEnd → next season + data audit @1440×900 | **PASS 44/44** (57.0 s, 0 errors) | `results-season-1440x900.json`, `season-1440x900-*`, `season-1440-run.log` |
| 2 | Same @1280×720 | **PASS 44/44** (55.1 s, 0 errors) | `results-season-1280x720.json`, `season-1280x720-*`, `season-1280-run.log` |
| 3 | Live match E2E @1440×900 (3D/2D/views, pause, goal, tactics, sub, HT, FT → PostMatch, table, no double onComplete) | **PASS 53/53** (107.7 s, 0 errors) | `results-live-1440x900.json`, 18 screenshots `live-1440x900-*` |
| 3 | Same @1280×720 | **PASS 53/53** (104.6 s, 0 errors) | `results-live-1280x720.json`, 18 screenshots `live-1280x720-*`, `live-1280-run.log` |
| 4 | Engine realism + consistency batch on frozen engine (38 full matches, independent runner) | **No structural anomaly**; 14/15 even-match metrics in target; 7 tail flags (passes/corners/strong-v-weak), see §6 | `shots/qa-screens/realism-metrics.json`, `realism-run.log` |
| 5 | Visual sweep: 11 static screens (top + lower) + Matchday + PostMatch + League-after-R1 at both sizes, layout audit | **PASS 27/27 ×2** (0 horizontal overflow, 0 out-of-viewport content, 0 errors) | `results-visual-*.json`, 47 `visual-*` screenshots |
| — | `npx tsc --noEmit` | **clean** (no output) | run on frozen tree |
| — | `npm run build` | **PASS** built in 1.78 s (index 573.78 kB / gzip 167.65 kB; lazy `MatchScreen` 817.30 kB / gzip 224.90 kB) | run on frozen tree |
| — | `npm test` | **PASS 33/33 tests in 5 files** (44.47 s; engine 9/9 included) | run on frozen tree |

Screenshots: 133 PNGs in `shots/qa-screens/` (prefix `live-`, `mgmt-`, `season-`, `visual-`); 8 result JSONs + realism JSON +
6 run logs (148 files total). Sacked-UI evidence (verified independently by lead after forcing `boardConfidence=8`):
`shots/sacked-end.png` (RELEASED), `shots/sacked-modal.png` (重置确认), reset → Start + save cleared.

## 2. Method & test inventory

| Script | What it does | Run |
|---|---|---|
| `scripts/qa-lib.mjs` | Shared harness: system-Chrome launch (`--no-sandbox` only), page error/console/requestfailed capture, world read from `touchline.career.v1`, independent league-table recomputation, layout audit, PASS/FAIL + JSON output | imported |
| `scripts/qa-management.mjs` | Start/guide → ClubSelect (filters, 4 clubs, empty-name validation) → sign contract → 8 hub tabs → Squad → Tactics → Transfers (free + paid sign, full-squad block, budget block, paginated sell, history) → Training → Fixtures → Inbox → reload/继续生涯 → new-career-overwrite + poor club | `node scripts/qa-management.mjs --w=1440 --h=900` (and `--w=1280 --h=720`) |
| `scripts/qa-season.mjs` | 22 rounds quick-sim via UI, training `进攻演练/高强度` exact `from→to` audit, per-round bookkeeping, mid-season League audit, final-stat recomputation, SeasonEnd audit, reload → continue, rollover, 2028 reset + persistence | `node scripts/qa-season.mjs --w=1440 --h=900` (and 1280×720) |
| `scripts/qa-live.mjs` | Full live match: 3D broadcast, all 5 views (+ free-cam drag/wheel), pause/clock freeze, tactics drawer, substitution, 8×, goal overlay, half-time → second half, full-time beat → PostMatch, HUD↔PostMatch↔result↔league consistency, single-commit check, persistence | `node scripts/qa-live.mjs --w=1440 --h=900` (and 1280×720) |
| `scripts/qa-visual.mjs` | Static visual sweep: Start, guide modal, ClubSelect, 8 hub tabs (top + scrolled), Matchday, PostMatch, League-after-R1, Inbox-after-R1; per-screen horizontal-overflow / outside-viewport / clipped-text audit | `node scripts/qa-visual.mjs --w=1440 --h=900` (and 1280×720) |
| `scripts/qa-realism.mjs` | Independent engine batch via `tests/engine-helpers.ts` + `simulateFullMatch` (not the engine's own scripts): 16 even + 5 strong-home + 5 strong-away + 6 attacking + 6 high-press + determinism; event/result consistency, absurds, clustering, score distribution | `npx tsx scripts/qa-realism.mjs` (≈3.2 min; `--quick` for a 18-match smoke) |

Data-integrity logic in `qa-season.mjs` / `qa-live.mjs` is **independent of app selectors**: league table, player season
stats, top scorer/assist/rating lists and the sacking rule are recomputed in the QA script from raw fixtures/results and
compared against both the persisted world and the rendered DOM. `computeTable` in `qa-lib.mjs` re-implements the documented
sorting/tie-break rules (Pts → GD → GF → W → targetRank → clubId).

Note: one earlier live run at 1280×720 was invalidated by **HMR during owner edits** (`useMatchPlayback.ts` modified at
00:30:26 → React "Rendered more hooks than during the previous render"; `vite.config.ts` + `MatchdayScreen.tsx` modified at
00:37:08–23 → Vite full reload). Those are dev-server artifacts, not product defects; the final runs on the idle frozen tree
pass cleanly. `qa-live.mjs` detects page reload/HMR and fails with an explicit message rather than misreporting.

## 3. Management E2E — PASS 92/92 ×2

Covered and verified (both viewports; all actions also checked against persisted `localStorage` world):

- **Start / guide**: brand + 边线 hero; no-save CTA = 开启新生涯; 玩法说明 modal opens with 4 steps + keys, closes.
- **ClubSelect**: 12 clubs; 5 filters (全部 12 / 争冠 2 / 亚冠资格 2 / 中游 6 / 保级 2); 保级 narrows to 2; selecting
  青岛海风 / 北京御林 / 成都熊猫 / 上海远洋 updates detail panel + CTA; empty manager name blocked with toast
  “请先填写主教练姓名。”; 签下合同 → Hub with 上海远洋 + QA测试员; world: 12 clubs / 132 fixtures / 22 rounds / 23-man squad.
- **Hub nav**: 8 tabs in order 总览,球队,战术,赛程,联赛,转会,训练,收件箱; each renders its root; no horizontal overflow.
- **Squad**: 23 rows; 前锋 filter = 6 (matches position group); search finds exactly 1; no-result empty state;
  sort by OVR → 安德烈斯·穆尼奥斯 (90) first, sort by age → 宋骁 (18) first; row opens player drawer (profile, Escape closes);
  drawer 出售球员 → confirm modal (fee + 16-man minimum), 再想想 cancels with no world change; auto-pick toast +
  valid 11 unique starters / 7 bench.
- **Tactics**: 11 slots / 6 formations / 5 presets; slot select → 已选中 · 左边锋; bench 曹文博 swaps into 左边锋 and is
  persisted as starter; slot-to-slot swap; 4-4-2 switch (world + title + 11 starters) and back; 高位压迫 preset
  (positive/high/fast/normal/high/mixed); custom 心态→强攻 switches label to 自定义战术; 恢复均衡默认 resets all 6 fields;
  auto-pick leaves 11 unique available starters + 7 bench.
- **Transfers**: header budget/wage-room/squad match world; 引援市场 + 出售球员 + 操作记录 tabs; search 自由身;
  free-agent sign: 穆萨·西塞, modal has 签约确认 + 转会预算/薪资空间/一线队人数, world squad 23→24, wage bill 2705→2755,
  budget unchanged (€0 fee), inbox 官宣 + history `in`; two more free agents → squad 26 (SQUAD_MAX); full squad →
  10 blocked rows “阵容已满”, 0 sign buttons; sell tab paginates 26 players 10+10+6 (显示 1–10 / 共 26 名球员, 1/3→3/3);
  sell 布鲁诺·阿尔维斯 → modal 出售确认 + 回收转会费 + 16-man rule → budget +€250万, squad 25, player → free agent,
  inbox 离队 + history `out`; history = 4 rows.
- **Training**: 7 focus cards + 3 intensities; initial balanced/normal; 进攻演练 → world `focus=attack` + toast;
  高强度 → world `intensity=intense`, plan/risk readout 「高」/8.0%; second viewport also verified report after a round in §4.
- **Fixtures**: 22 round pills; current round 6 rows / 1 user match / no future scores; round 22 selector → 6 rows + 1 user.
- **Inbox**: 7 messages / 7 unread / nav badge; 董事会 filter = 1; click unread → world read, unread 7→6, reader pill gone;
  全部已读 → unread 0, no dots, button disabled, nav badge removed, toast.
- **Persistence**: 返回主菜单 confirm modal; Start shows 继续生涯 + 上海远洋 · QA测试员 · 2027 赛季 · 第 1 / 22 轮;
  page reload → 继续生涯 restores budget 9250, squad 25, history 4, training attack/intense, inbox unread 0, formation 4-3-3.
- **New career over save + can't-sign states**: 开启新生涯 warns current save will be overwritten → 继续选择俱乐部 →
  青岛海风; paid signing 杜博文 €900万 (budget 1400→500, squad 24, modal shows fee); next target 钟天佑 (ask €740万)
  renders blocked “预算不足”, no sign button; 仅看可签 + unaffordable search → empty state “没有符合条件的引援目标”.

## 4. Season flow + data integrity — PASS 44/44 ×2

Deterministic 2027 season with 上海远洋, training 进攻演练/高强度, 22 UI quick-sim rounds; same outcome at both viewports:

- **22 rounds**: every round has 6/6 results, user result == fixture result, 5 other results == stored results,
  no future results, PostMatch score == result, `seasonEnded` only on round 22, `currentRound` 0→22.
- **Training effects (exact)**: across 22 reports, **176/176** improvements satisfy `pre.attr == from && post.attr == to`
  and `to > from`, **24/24** knocks satisfy `injuryWeeks >= weeks`; 训练周报 mail created every round (unread, round r);
  exactly one match mail per round; PM training card shows 进攻演练/高强度.
- **Cards / injuries / suspensions**: 11 reds across 406 cards; every red-card offender has `suspension ≥ 1` at round end;
  no injured or suspended player appears in any of the 12 clubs' starting XIs across 22 rounds; every setup = 11 unique
  starters + disjoint bench.
- **Independent recomputation**: **235** players with appearances — apps, goals, assists, yellow, red, minutes, saves,
  cleanSheets and ratingSum all match the world (max ratingSum diff ≤ 0.05); table GF == goals counted from every
  result's scorer records (all 12 clubs; league goals 417).
- **Table arithmetic**: each P=22, W+D+L=22, Pts=3W+D, GD=GF−GA; ΣP=264, ΣGF=ΣGA=417, ΣPts=375 = 3×111 decisive + 2×21 draws.
- **Final table**: 成都熊猫 champions 49 pts (15W 4D 3L, +26); 上海远洋 4th, 46 pts (14W 4D 4L, +36); target 1,
  board confidence 55 → **retained** (verdict 继续信任 / TRUSTED); top scorer 罗德里戈·阿尔维斯 21; assists 安德烈斯·洛佩斯 11;
  best rating 维托尔·奥利维拉 7.7. Mid-season (R11) League table + 射手榜/助攻榜/评分榜 + results stepper all match
  independent recomputation; final SeasonEnd DOM table (P/W/D/L/GF/GA/GD/Pts/form) matches recomputation; awards and
  team-best top-3 match.
- **Persistence at season end**: reload → Start shows 2027 赛季 · 第 22 / 22 轮 · 赛季已结束 → 继续生涯 → Hub shows
  SEASON COMPLETE + 查看赛季总结 → SeasonEnd identical.
- **Rollover → 2028**: season 2027 recorded in `seasonHistory` (champion cdp, user #4 46 pts, top scorer 21);
  season 2028, round 0, 132 fresh fixtures (first 2028-02-19), date 2028-02-14; all player season stats zeroed,
  ages +1, injuries/suspensions cleared; budget 9000→12100 (prize 3100), wageBudget 5200→5450; board 72 / fan 68;
  new target #3 recomputed from 4th place; valid setups for all 12 clubs; training plan preserved; lastReport cleared;
  hub header 2028 赛季 + toast; 赛程 = fresh 第 1 轮, 0 scores, 22 pills; League all P=0/Pts=0; reload → 继续生涯 restores
  2028 round 0 with history.
- **Quick-sim realism note**: 132 matches / 417 goals = **3.16 goals/match** (target 2.2–3.4 typical), 11 reds
  (0.083/match), top scorer 21 in 22 games — plausible. Largest quick-sim scorelines seen: 6-2, 4-0.
- **Sacked path** (not in my UI script; verified by lead on the same tree): forcing `boardConfidence=8` yields
  RELEASED screen + 重新开始生涯 confirm → Start with save cleared (`shots/sacked-end.png`, `shots/sacked-modal.png`).
  A headless sweep of all 12 default clubs under default quick-sim shows all retained; the sacking rule is reachable
  through legal UI play (selling top-7 + 铁桶阵 → 16-man squad, 5th place, board 5 → sacked), see §10.

## 5. Live match E2E — PASS 53/53 ×2

Both viewports ran a full match from the Matchday screen through PostMatch and back to the League; 0 console/page errors.
Screenshots per viewport: `00-matchday`, `01-3d-broadcast`, `02-2d-full`, `03-2d-follow`, `04-3d-tactical`,
`05-3d-free`, `06-3d-free-orbit`, `07-pause`, `08-tactics-drawer`, `09-subs-selected`, `10-subs-done`,
`11-goal-overlay`, `12-halftime`, `13-second-half`, `14-fulltime`, `15-postmatch`, `16-league-after`, `17-matchday-r2`.

**Verified on both runs**

- 3D WebGL canvas is full-viewport (1440×900 / 1280×720), no fallback; HUD fits: brand, scoreboard, meta, stats, feed,
  dock all inside the viewport with zero pairwise overlap; dock bottom ≤ viewport; no doc scroll.
- All 5 views switch and render: 2D 全场 (`2d-full`, 2D canvas fills its container, non-blank ~1.1–1.3 MB PNG data,
  3D unmounted), 2D 跟随 (`2d-follow`), 3D 战术 (`3d-tactical`), 3D 自由 (`3d-free`, accepts mouse drag + wheel),
  back to 3D 转播. 2D canvas fills its rounded board container next to the HUD column; no overlap with stats/feed/dock.
- Pause: overlay appears, clock + score frozen (4'→4'), clock advances on resume (4'→5'); panel shows 继续比赛 /
  战术调整 / 换人调整 / 比赛数据 / speed / view.
- Live tactics: 6 rows open with current plan (积极/高位/快/宽/高/混合); 心态→强攻 and 逼抢→疯抢 show in-match toast
  「战术调整已生效」, update active segments + summary (「心态：强攻 · 逼抢：疯抢」), append two 教练组 commentary lines
  (「心态改为「强攻」」「逼抢改为「疯抢」」); closing with 继续比赛 resumes; reopening from pause shows 强攻/疯抢
  persisted in the engine snapshot.
- Substitution: choosing OUT 任煜城 + IN 曹文博 enables 确认换人 and shows OUT/IN chips; confirm → drawer + dock badge
  1/5, bench 7→6, on-pitch 11 with incoming player, outgoing player removed from pitch/bench, inline 「换人成功：曹文博 换下 任煜城」,
  mtoast + commentary; 继续比赛 resumes and dock keeps 1/5.
- 8× speed: 8× button active; match runs to half-time and full-time; goal overlay auto-dismisses (~2.2 s), HUD score
  then reflects the new score, clock resumes.
- Half-time: overlay at `phase=halftime` with 半场结束, score, 8 halftime stat rows, 3 quick-tactics rows, subs panel,
  开始下半场; clock frozen (45+1'→45+1'); overlay score == HUD score; panel fits viewport (1440×900: 1180×641 at
  x=130,y=129; 1280×720: fits with ~52 px margins, no page overflow, boxOverflowY 0); 开始下半场 → `second_half`,
  overlay gone, clock advances / or a goal overlay takes over.
- Full-time: 全场结束 beat with final score + verdict; PostMatch reached; fixture result `engine: 'live'`;
  **HUD final score == PostMatch hero == result**; all 14 PostMatch stat rows match `result.stats`; live HUD compact
  stats at full time (射门/射正/预期进球/传球成功率/犯规/角球) match result; hero scorers (name, minute, assist, pen/OG,
  side + goal totals) match `result.scorers`; discipline chips match `result.cards` one-to-one incl. second-yellow→red;
  ratings columns match `result.minutes`/`ratings` (players with minutes, order, minutes, 4.0–10.0); 5 other results
  match stored results; top-5 mini table + full League table match independent recomputation (12 rows, all columns/form).
- **No duplicate onComplete**: exactly **1** round-1 save commit after full time, **1** match-report mail for round 0,
  `currentRound` 0→1, 6/6 fixtures with results, `lastReport.round=0`, `seasonHistory` still 0 — then reload → 继续生涯 →
  第 2 轮.
- Goal overlay: full-viewport (`0,0 1440×900`), scorer/minute/team/running score matches `result.scorers` (1440 run:
  8' 安德烈斯·穆尼奥斯, 1-0, 取得领先, 你的球队; auto-dismissed, HUD 1-0); 1280 run also captured 17' 刘淼 (1-0).
- Substitution in result: incoming 曹文博 88' (rated, PM row), outgoing 任煜城 5' (rated, PM row), both sides'
  player counts 12 / 14.

**Run-specific facts**

| | 1440×900 | 1280×720 |
|---|---|---|
| Final score | 2–2 (HT 2–2) | 2–0 (HT 2–0) |
| Goals | 安德烈斯·穆尼奥斯 8', 27'; 董博 11', 侯屹 16' | 刘淼 17' (assist 曹文博), 安德烈斯·穆尼奥斯 18' |
| Cards | 5 (3 yellow home, 2 yellow away) | 3 yellow: 尹博 9', 孙峥 58', 彭烁 71' |
| Key stats (home:away) | poss 50:50, shots 13:5, SOT 6:2, xG 2.70:0.61, pass% 78:80, passes 675:772, tackles 24:28, interceptions 56:35, fouls 14:4, corners 1:2, offsides 2:1, saves 1:4, YC 3:2, RC 0:0 | 53:47, 16:1, 9:0, 2.13:0.07, 78:78, 738:709, 34:24, 56:36, …, 2:0 (full breakdown in `results-live-1280x720.json` / PostMatch screenshot) |
| Sub | 曹文博 (bench) for 任煜城 (ST) at 5' → in 88', out 5' | same → in 88', out 5' |
| Other results (same for both; deterministic) | 广州南狮 6-2 成都熊猫; 济南泉城 1-3 北京御林; 青岛海风 0-1 武汉江城; 深圳鹏城 4-0 天津海河; 西安长安 0-1 杭州西湖 | same |
| User after R1 | #6, 1 pt | #4, 3 pts |

Observed live sample note: the 1280 match had goals at 17' and 18' (2 goals in 2 minutes) — plausible football and not a
cluster anomaly in the batch (1/32 goals within 2 min of a goal across 16 even matches; 1/32 in the first minute).

## 6. Engine realism & consistency — 38 matches on the frozen engine

`npx tsx scripts/qa-realism.mjs` (independent runner, `tests/engine-helpers.ts` + `simulateFullMatch`; 38 matches:
16 even 76v76 seeds 1001–1016; 5 strong-home 86v67; 5 strong-away 67v86; 6 home attacking; 6 home high-press;
+ determinism pair). Mean full-match CPU time **4.98 s** (max 11.64 s; all completed, no deadlock). Engine loaded directly
from `src/game/match` on the frozen tree.

### 6.1 Evenly matched (76 vs 76; per team per match, n=16)

| Metric | Target (ARCHITECTURE §4) | Mean | Median | Range | Verdict |
|---|---|---|---|---|---|
| Goals | 1.0–2.2 | **1.00** | 1.00 | 0–5 | IN-RANGE (low edge; **2.00 goals/match total**, 0–5) |
| Shots | 8–16 | 9.50 | 9.0 | 2–16 | IN-RANGE |
| Shots on target | 3–7 | 4.31 | 4.0 | 1–9 | IN-RANGE |
| xG | 0.8–2.0 | 1.52 | 1.56 | 0.22–2.60 | IN-RANGE |
| Passes | 320–620 | 599.8 | 598.5 | 549–667 | IN-RANGE |
| Pass accuracy | 74–88% | 77.3% | 77.2% | 73.9–80.0% | IN-RANGE |
| Possession | 40–60 | 50.0 | 50.0 | 46–54 | IN-RANGE |
| Tackles | 12–28 | 27.3 | 27.5 | 15–42 | IN-RANGE (upper edge) |
| Fouls | 8–16 | 10.5 | 11.0 | 5–18 | IN-RANGE |
| Corners | 2–7 | 2.41 | 2.0 | 0–6 | IN-RANGE (low edge; see edges) |
| Offsides | 1–4 | 1.06 | 1.0 | 0–4 | IN-RANGE (low edge) |
| Saves | 2–6 | 3.44 | 3.0 | 1–6 | IN-RANGE |
| Yellow cards | 0–3 | 1.28 | 1.0 | 0–4 | IN-RANGE |
| Red cards | rare | 0.03 | 0.0 | 0–1 | OK (1 red in 16 matches) |

**Score distribution (even, 16):** 1-0×4, 1-1×5, 2-0×1, 0-2×1, 0-1×1, 2-1×1, 4-1×1, 5-0×1, 0-0×1. Home wins 8 / draws 6 /
away wins 2. 0-0 = 1/16; >6 goals = 0/16. Goal timing: 1–15: 5, 16–30: 5, 31–45: 6, 46–60: 7, 61–75: 3, 76–90: 6, 90+: 0.
Penalties scored 3, own goals 0.

**Clustering / invariants:** goals in 1' = 1/32; goals within 2 min after a goal = 1/32 → no kickoff or post-goal cluster.
SOT decomposition residual (opp SOT − goals − saves): mean −0.13 (min −1, max 0; consistent with parry-rebound/own-goal
accounting). Determinism: same seed twice → **identical** (2-1). No NaN/negative stats, no score > SOT, no
scorer/event/score mismatch, no duplicate event IDs, no card/stats mismatch, no save > opp SOT, no missing half/full-time
events, no rating outside 4.0–10.0, no minutes outside 0–90.

### 6.2 Strength separation & tactics

- 86 vs 67 (5 matches): strong **home** 4W 1D 0L (1-0, 0-0, 6-0, 6-0, 3-0); strong **away** 3W 1D 1L (0-3, 1-0 loss,
  0-2, 2-2, 1-3). Stronger side wins 80% / 60% depending on venue → direction correct.
- Attacking mentality vs balanced (6v6, same 76v76): shots 10.8→11.2, xG 1.82→1.91, goals 1.38→1.33,
  conceded 0.63→1.17 → attacking raises shots/xG and concedes more (expected direction).
- High pressing vs mid (6v6): tackles **28.2→20.5**, fouls **9.6→8.0**, possession 51%→56%. The spec expects high
  pressing to raise tackles and fouls; the observed direction is opposite (high press wins the ball higher / has less
  possession to defend, 6-match samples). Low-severity tuning observation, not structural.

### 6.3 Flags / known edges on the frozen engine

Structural anomalies: **none** (no NaN, deadlock, determinism failure, duplicate event, event↔result mismatch). Tail flags
(7 across 38 matches, all in the strong-v-weak / pressing experiments; none in the 16 even matches):

- `strongHome-4` 6-0: SOT 14/4 (14 SOT for a much stronger side; 6 goals) — strong-v-weak xG/SOT remains high.
- Passes > 720: 6/6 high-press matches the opponent (home pressing high) had 714–771 passes; `strongHome-5` 725.
  Even matches: 599.8 mean [549–667] → in target.
- Corners: mean 2.41 (in range) but one side had 0 corners in 4/38 matches (`even-5` 5/0, `even-14` 2/0,
  `strongAway-2` 0/1, `attack-6` 0/5); no match had 0 total corners.
- Red-card rate: **3 in 38 matches (0.08/match; 1/16 even)** → not inflated (answers engine's question; the 0.3/match
  in the 8 world-fixture sample was sample-specific).
- Event↔stat conventions: `key_tackle` events ≠ `stats.tackles` (stats count all tackles); `shot` events vs `stats.shots`
  now equal in almost all matches (checked: only `tackles` listed in soft diffs across the 38-match set, i.e. shots,
  corners, offsides, fouls, saves, cards, goals all reconcile exactly).
- `npm run sim` (engine's own 17-match world batch, reported by engine): 2.47 goals/match, 5 draws — consistent with
  this batch (2.21 goals/match across all 38; 2.00 in even).

## 7. Visual QA

**Screenshots (both 1440×900 and 1280×720, in `shots/qa-screens/`):**

- Start: `visual-<TAG>-01-start.png`, guide modal `01b-start-guide-modal.png`, saved state `mgmt-<TAG>-start-with-save.png`.
- ClubSelect: `visual-<TAG>-02-clubselect.png` (+ `02b-clubselect-lower.png` where scrollable), filtered `mgmt-<TAG>-clubselect-filter.png`.
- Hub tabs: `visual-<TAG>-03-dashboard` … `10-inbox` (top + `-lower` for every page that scrolls; 收件箱 fits without scroll).
- Matchday: `visual-<TAG>-11-matchday.png` + `11b-matchday-lower.png`.
- Live: 3D broadcast `01`, 2D 全场 `02`, 2D 跟随 `03`, 3D 战术 `04`, 3D 自由 `05`/`06`, pause `07`, tactics drawer `08`,
  subs selected/done `09`/`10`, goal overlay `11`, half-time `12`, second half `13`, full-time beat `14`, PostMatch `15`,
  league after `16`, matchday R2 `17` (`live-<TAG>-*`).
- PostMatch: `visual-<TAG>-12-postmatch.png` + `-lower`; `season-<TAG>-postmatch-r1.png` / `-final.png` (live+quick-sim).
- SeasonEnd: `season-<TAG>-seasonend.png` + `season-<TAG>-seasonend-lower.png` (full standings + awards + team best).
- Flow evidence: `mgmt-<TAG>-squad-drawer`, `squad-sell-confirm`, `tactics-selected/swapped/442/custom`,
  `transfers-sign-modal/blocked/sell-modal/history/poor-blocked/poor-sign-modal`, `training-custom`, `fixtures-round22`,
  `inbox-allread`; `season-<TAG>-league-mid`; `live-<TAG>-16-league-after`.

**Automated layout audit** (both sizes; per screen top + scrolled): 0 horizontal page/content overflow, 0 content-bearing
elements outside the viewport, 0 page/console errors; no clipped leaf text detected; no failed asset requests (fonts
Barlow Condensed / Manrope loaded from the dev server). Manual inspection of 30+ screenshots confirms clean composition:
no missing assets/fonts, no illegible text, no HUD collisions, no blank regions.

**Visual issues list (all minor / cosmetic; no blockers):**

| # | Severity | Issue | Evidence / repro |
|---|---|---|---|
| V1 | Low (cosmetic) | Global toast (`.ui-toast`) is still visible over the PostMatch stats card at 1280×720 when a **training setting was changed < 3.4 s before quick-sim** (toast 「训练强度已调整为「高强度」。」 covers stat rows 4–5; auto-clears). Not present when PostMatch is reached from a live match. | `season-1280x720-postmatch-r1.png`; repro: 训练 → change intensity → 总览 → 进入比赛日 → 快速模拟 immediately. |
| V2 | Info (design) | PostMatch (1280×720 and 1440×900) and SeasonEnd need vertical scrolling for lower sections (other results, mini table, training report / final standings rows, awards). `.pm` / `.se` are 100dvh scroll containers; no horizontal overflow; the fixed bottom dock visually overlaps the content area at the top scroll position (SeasonEnd row 1 is behind the dock until scrolled). Content is fully readable after scroll. | `visual-1280x720-12-postmatch.png` vs `12b-postmatch-lower.png`; `season-1280x720-seasonend.png` vs `season-1280x720-seasonend-lower.png`. |
| V3 | Info (design) | 2D 全场/跟随 board does not cover the full stage: it sits in a rounded framed board beside the left HUD column (canvas 1094×714 @1440×900, ~950×532 @1280×720). Intentional layout; no clipping/overlap; 2D labels can slightly crowd near the centre circle at kickoff (e.g. 侯屹/刘淼/孙皓 names near each other) — readable, HUD text unaffected. | `live-1440x900-02-2d-full.png`, `live-1280x720-02-2d-full.png`. |
| V4 | Info (accepted) | In-match toast `.mtoast` sits bottom-centre above the dock and can overlap the board behind the drawer while a drawer is open (not the drawer itself); auto-clears in 2.8 s. | `live-1440x900-10-subs-done.png`. |
| V5 | Info (accepted) | Full stats overlay (`.stats-ov`, opened from 比赛数据 / 全部) was not part of the final scripted flow; only its entry points (pause panel, `.mcard__expand`) were checked present. Visual of that overlay is unverified in this report. | — (§10). |

## 8. Bugs / observations

No functional bug was found in the final tree. The items below are observations for owners; all are contract-compliant
or cosmetic unless noted.

| # | Severity | Observation | Evidence |
|---|---|---|---|
| O1 | Low (UX) | **Bench GK can replace an outfield player with no warning**, and the incoming GK then plays as an outfielder. In the 1280 run, bench GK 曹文博 (#12) replaced ST 任煜城 at 5' (bench order puts GK first); he played 88' as an outfield player, recorded an assist for 刘淼's 17' goal, and PostMatch lists 曹文博 门将 88' 1 助 while 钱博 also played GK. Engine contract has no position constraint on `makeSubstitution`, so this is legal; suggestion: order bench GK last or show a position hint/warning in the subs panel (optional: position-swap handling). | `live-1280x720-10-subs-done.png`, `live-1280x720-15-postmatch.png`; 1440 run same sub (曹文博 for 任煜城). |
| O2 | Info | **High press vs mid** in equal 76v76: tackles 28.2→20.5, fouls 9.6→8.0, possession 51%→56%. Spec expects high pressing to raise tackles and fouls. 6 matches/side; likely possession/field-position effect or variance. No action required for release; flag for future engine tuning. | `realism-metrics.json` (`press-*` vs `even-*`). |
| O3 | Info | **Passes > 720** in 6/6 high-press matches for the non-pressing side (714–771) and one strong-v-weak side (725); even matches 599.8 mean (in range). Known accepted limit (world-fixture passes ~720/team). | `realism-metrics.json`. |
| O4 | Info | **Corners at low edge**: mean 2.41 (target 2–7); 4/38 matches one side had 0 corners; no 0-total match. Known accepted limit. | `realism-metrics.json`. |
| O5 | Info | **Strong-v-weak tail**: two 6-0 results and one 14-SOT match in the 86v67 experiment; xG/SOT still high when a much stronger side dominates. Even matches are all in target. Known residual. | `realism-metrics.json` (`strongHome-4`). |

Notes on process (not product defects): two intermediate live runs failed only because owners were editing files while
the test ran — `useMatchPlayback.ts` at 00:30:26 (React Fast Refresh → "Rendered more hooks than during the previous
render") and `vite.config.ts`/`MatchdayScreen.tsx` at 00:37:08–23 (Vite full reload → page returned to Start). Both were
re-run on the idle frozen tree and passed 53/53; `qa-live.mjs` now detects reload/HMR and reports it explicitly.

## 9. Cleanup / repo hygiene

- My scripts: `scripts/qa-lib.mjs`, `qa-management.mjs`, `qa-season.mjs`, `qa-live.mjs`, `qa-visual.mjs`,
  `qa-realism.mjs` + `docs/QA_REPORT.md`; all temporary probes/debug scripts (`qa-tmp-*`, `qa-probe*`) removed.
- `src/dev/qa-*`, `preview-debug.png`, `_tmp`: already removed by owners/lead; no dev-only QA file is imported by the app
  (`npm run build` clean, `npm test` 33/33 on the frozen tree).
- QA evidence lives only in `shots/qa-screens/` (133 PNG + 8 result JSONs + `realism-metrics.json` + 6 logs) and
  `shots/sacked-*.png` (lead). Lead/owner scratch under `shots/_*` was trimmed by lead; QA did not modify others' files.
- No feature source file was modified by QA.

## 10. Remaining risks / not verified in this report

1. **Sacked path end-to-end**: my browser script covers the retained path only. Lead independently verified the RELEASED
   screen, reset modal and save clearing on the same tree (`shots/sacked-end.png`, `shots/sacked-modal.png`).
   A headless sweep shows no default club is sacked under default play; reaching it through the UI requires weakening
   the squad (e.g. sell top-7 + 铁桶阵 → 16 players, 5th place, board 5 → sacked) — not exercised in my browser flow.
2. **Live-match paths not exercised**: full stats overlay (比赛数据/全部), half-time quick-tactics/subs controls (present;
   pause-drawer equivalents verified), keyboard shortcuts (Space / 1–4 / Esc — clicks used instead), sound toggle,
   red-card / penalty / own-goal live overlays and a **0-0 live match** (goal overlay path verified on 4 goals across
   the two runs; opponent-goal overlay not screenshotted), AI substitutions visibly rendered, free-camera touch input,
   3D WebGL-failure fallback. Live runs: 2 full matches (one per viewport) on the frozen tree.
3. **3D/2D visual quality & performance**: judged from screenshots at both sizes; no FPS/frame-time profiling in
   headless Chrome, no real-GPU/hardware benchmark. 8× match reached half-time at ~31 s and full time at ~73 s in a
   clean debug run (expected 90 min at 8× ≈ 56 s + goal/half-time beats), so playback keeps up.
4. **Quick-sim model**: table/player-stat/leaderboard consistency is fully audited, but quick-sim's own shot/xG/foul
   distributions are synthetic and were not audited against the engine targets; observed 3.16 goals/match and 0.083
   reds/match over the 22-round season.
5. **Browsers/devices**: system Chrome only; no Firefox/Safari/mobile/touch; viewports 1440×900 and 1280×720 only
   (no 1920×1080 / 1024×768). Dev server HMR can interrupt long E2E runs while owners edit — final verification requires
   an idle tree.
6. **Engine residual tuning edges** listed in §6.3 (passes under high press/strong-v-weak, corners low edge, SOT 14,
   high-press tackles/fouls direction) — accepted by lead/engine as known limits; not structural.

## 11. Reproduce

```powershell
# dev server must already be running on http://127.0.0.1:5188 (do not start a second one)
node scripts/qa-management.mjs --w=1440 --h=900
node scripts/qa-management.mjs --w=1280 --h=720
node scripts/qa-season.mjs     --w=1440 --h=900
node scripts/qa-season.mjs     --w=1280 --h=720
node scripts/qa-live.mjs       --w=1440 --h=900
node scripts/qa-live.mjs       --w=1280 --h=720
node scripts/qa-visual.mjs     --w=1440 --h=900
node scripts/qa-visual.mjs     --w=1280 --h=720
npx tsx scripts/qa-realism.mjs            # ~3.2 min, 38 matches; --quick for 18-match smoke
npx tsc --noEmit; npm run build; npm test
```

Each browser script prints `PASS/FAIL` per check and writes `shots/qa-screens/results-<name>.json`; screenshots are
written to `shots/qa-screens/` (1440×900 or 1280×720 per run). Realism writes `shots/qa-screens/realism-metrics.json`.

## 12. Lead follow-up after report freeze (00:48)

One low-severity observation from §8 was mitigated after QA's final runs, without touching engine/AI/physics:

- **O1 (bench GK first)** — `buildBench` in `src/game/tactics.ts` now lists outfield cover first and the backup
  goalkeeper last (and reserves one bench slot for the keeper), so the first substitute option is an outfielder.
  A GK can still be selected manually in the subs panel (the player row is labelled 门将); the engine contract is
  unchanged. New unit coverage: `tests/game-tactics.test.ts` → "orders the bench with outfield cover before the backup goalkeeper".
- Impact: bench ordering only. `npm test`: **34/34** (25 domain + 9 engine) on the final tree; `scripts/qa-live.mjs
  --w=1440 --h=900` re-run on the final tree: **53/53**, 0 page/console errors (`shots/qa-screens/live-1440-final.log`,
  `results-live-1440x900.json`); `scripts/capture-gallery.mjs` re-captured all 21 delivery screenshots with 0 errors.
  Management / season / visual / realism results above remain valid for unchanged surfaces. The one-slot GK ordering is
  visible in the refreshed `screenshots/15-halftime.png` and `screenshots/04-squad.png` bench lists; QA's historical
  `live-1280x720-10-subs-done.png` illustrates O1 before this mitigation.
