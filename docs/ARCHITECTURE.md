# TOUCHLINE 边线 — Architecture & Team Brief

> **Read this first.** It defines the product, contracts, file ownership and quality bar.
> The shared contracts live in `src/game/types.ts`; labels/options/pitch constants in
> `src/game/constants.ts`; formations in `src/game/formations.ts`; formatting helpers in
> `src/game/format.ts`; seeded RNG in `src/game/rng.ts`; overall-rating weights in
> `src/game/rating.ts`.

## 1. Product

**TOUCHLINE 边线** is a Football Manager–style football management game with a
fully simulated 22-player match:

- **World**: fictional 12-club Chinese top flight, “华夏超级联赛”, 2027 season, 22 rounds
  (double round-robin), 23-man squads, foreign imports, transfers, wages, board
  expectations, fan mood, training, inbox, season rollover.
- **Management**: choose a club → dashboard → squad → tactics (formation, XI, bench,
  mentality/pressing/tempo/width/line/passing + presets) → transfers → training → inbox →
  fixtures → league table → matchday → result → next round.
- **Match**: 22 individual players + physically simulated ball, 90 minutes + stoppage time,
  two halves with ends switched, goals, saves, blocks, woodwork, fouls, cards, penalties,
  offsides, throw-ins, corners, goal kicks, free kicks, substitutions (5), live tactics,
  live ratings, xG, possession, commentary.
- **Views**: 3D broadcast camera (default), 3D tactical/high camera, 3D free orbit camera
  (drag + wheel), 2D tactical board (full pitch or follow-cam), switchable live at any time.
- **Mood**: premium sports-broadcast + editorial matchday programme. Deep forest-black
  surfaces, ivory type, electric lime accent, coral for danger/live, condensed display type
  (`Barlow Condensed`), clean data typography (`Manrope`). Everything in **Simplified Chinese**
  with English broadcast labels/accents. No stock photos, no external network assets.
  Fictional clubs/players, custom SVG crests, generated portraits, all textures procedural.

## 2. Visual direction

- Backgrounds: `--bg-0` … `--bg-3` with subtle radial glows and grain. Panels: `--surface`.
- Accent usage is deliberate: lime = primary actions, active state, positive momentum;
  coral = live / warnings / red cards; gold = ratings / trophies; sky = possession / info.
- Big editorial numbers in Barlow Condensed; strong uppercase eyebrows with wide tracking.
- Dense but breathable management tables; generous oversized matchday moments.
- Match theater is immersive: full-bleed WebGL / 2D canvas, HUD floating over the action,
  no heavy opaque chrome covering the pitch.
- Respect `prefers-reduced-motion`; subtle transitions only.
- Design tokens: `src/styles/tokens.css`; shared helpers/classes: `src/styles/base.css`.
  Page/feature CSS should live in a CSS file colocated with the feature and import it from
  the component. Never edit `tokens.css` / `base.css` unless you are the lead.

## 3. File ownership (do not edit outside your scope)

| Owner | Scope |
|---|---|
| **Lead** | configs, `src/main.tsx`, `src/App.tsx`, `src/styles/**`, `src/game/types.ts`, `constants.ts`, `formations.ts`, `format.ts`, `rng.ts`, `rating.ts`, `data.ts`, `world.ts`, `tactics.ts`, `league.ts`, `quickSim.ts`, `selectors.ts`, `store.ts`, `matchConfig.ts`, `src/components/ui/**`, Start / ClubSelect / Hub shell / Dashboard / Matchday / PostMatch / SeasonEnd screens, README, final integration |
| **Engine (`engine`)** | `src/game/match/**` (engine, physics, AI, set pieces, internal helpers) except `src/game/commentary.ts`; `tests/engine*.test.ts`, `scripts/simulate.ts`, `docs/MATCH_ENGINE.md` |
| **3D (`three`)** | `src/three/**`, `src/components/match/Match3D.tsx`, `src/components/match/match3d.css` |
| **Match UI (`match-ui`)** | `src/screens/MatchScreen.tsx`, `src/components/match/Match2D.tsx`, `MatchHud.tsx`, overlays, `match.css` (except 3D files), `src/game/commentary.ts`, `src/hooks/useMatchPlayback.ts` |
| **Management (`management`)** | `src/screens/hub/SquadScreen.tsx`, `TacticsScreen.tsx`, `TransfersScreen.tsx`, `TrainingScreen.tsx`, `FixturesScreen.tsx`, `LeagueScreen.tsx`, `InboxScreen.tsx`, plus `src/screens/hub/hub-pages.css` and any scoped helper components under `src/screens/hub/` |
| **QA (`qa`)** | test scripts under `tests/`, `scripts/e2e-*.mjs`, screenshots under `shots/`, bug reports; must not rewrite feature code without coordinating |

Import shared pieces; never fork/copy shared types.

## 4. Match engine contract

Exact types: `src/game/types.ts` (`MatchConfig`, `MatchEngine`, `MatchSnapshot`,
`MatchEvent`, `MatchResult`, `TeamStats`, …). Implementation:
`src/game/match/engine.ts` exports `createMatchEngine(config: MatchConfig): MatchEngine`.
The engine is **pure TypeScript, deterministic, no DOM, no imports from React/Three**;
it must run in Node (Vitest) and browser.

### World coordinates

- Pitch: 105 m × 68 m. World `x ∈ [-52.5, 52.5]` (length), `y ∈ [-34, 34]` (width),
  `z ≥ 0` height. Home attacks `+x` in the first half, `-x` in the second; away is opposite.
- Goals: at `x = ±52.5`, opening `y ∈ [-3.66, 3.66]`, crossbar at `z = 2.44`.
- In 3D: Three.js `x = world.x`, `y = world.z`, `z = world.y` (so positive `y` is near the
  broadcast camera at `z ≈ +44`). In 2D: canvas x → world x, canvas y → world y.
- Snapshot `players` only includes players currently on the pitch. `bench` lists player ids
  still available; `subsUsed` counts completed substitutions (max 5).
- Fixed tick: `MATCH_TICK = 1/90` s. `step()` with no argument advances one tick. It must
  handle arbitrary `dt` by sub-stepping fixed ticks (or the lead's playback loop drives it
  with fixed ticks). `step()` must return immediately once `phase` is `halftime` or
  `fulltime`. `startSecondHalf()` moves from `halftime` to `second_half`.
- Engine determines added time for each half (1–4 min for first, 2–5 min for second) at
  construction from the seeded RNG. `clockLabel` and event `minute`/`stoppage` follow that.
  First half ends at `45*60 + added1`; second at `90*60 + added2` (allow the current attack
  to finish; stop at next dead ball or after a short grace of ≤ 6 match seconds).
- `getResult()` returns a `MatchResult` whose `homeId`/`awayId`/`fixtureId`/`round` match the
  fixture, with `ratings`, `minutes`, `scorers`, `cards`, `stats`, `events`, `attendance`,
  `engine: 'live'`.
- `makeSubstitution(team, outId, inId)` rules: not allowed at `fulltime`, `outId` must be
  currently on pitch, `inId` must be in `bench[team]`, total subs ≤ 5; returns false
  otherwise. Substituted-out players are removed from `players`; `bench` loses the incoming
  player; `subsUsed` increments; emit a `substitution` event; update `getResult()` minutes
  and ratings (players who never played must not appear in `minutes`/`ratings`; starters who
  were subbed off keep the minutes they played; unused bench players get 0 and are omitted).
- `updateTactics(team, partial)` updates live tactics; snapshot `tactics` reflects current
  values and AI should respond within a few seconds. Formation does not change in-match.
- Red cards remove a player from the pitch and leave the team a player short (no automatic
  replacement). Track cards; a second yellow = red. `getResult().cards` records each yellow
  and each red (second yellow recorded as a `red` card, optionally with detail).
- Do not mutate `config` or any input object; internal state lives in the engine. All
  randomness must come from `createRng` seeded from `config.seed`.
- Never throw on ordinary play; no infinite loops/restarts/deadlocks. A full match must
  complete in a few seconds when stepped headlessly.

### Physics requirements (ball)

Implement a real 3D ball at 90 Hz:
- `m = 0.43 kg`, `r = 0.11 m`, `g = 9.81 m/s²`. Gravity, quadratic drag
  (`F = ½ρCdAv²`, Cd ≈ 0.25), Magnus force from spin (`a ≈ k(ω × v)`, k ≈ 0.003–0.006,
  with spin decay), ground bounce (`restitution ≈ 0.55–0.65`, horizontal loss on impact),
  rolling resistance (~0.5–0.9 m/s² when rolling), and rolling visual spin.
- Passes: ground passes 12–24 m/s with lead to receiver's predicted position; lofted
  switches/crosses with realistic air time and backspin/side-spin; through balls into space.
  Accuracy depends on passing/vision/composure/pressure/distance, not perfect homing.
- Shots: 22–32 m/s, launch angle 3–12°, side spin; aim to corners/center based on
  shooting/composure/pressure/distance; xG at strike; keeper reacts and saves/dives;
  posts/crossbar are physical (ball rebounds); defenders can block; rebounds are live.
- Headers: aerial ball near a player (z ~1.2–2.6 m) can be headed (attempt goal / clear /
  pass). Do not let the ball pass through bodies; add deflections where sensible.
- Ball out of play detection uses swept checks (previous → current position) for goal line
  and touchline; no tunnelling. Goal detection within posts and under bar. Track last touch
  team for throw-ins/corners/goal kicks. Ball must remain within sane bounds (clamp / reset
  if numerical explosion; log/assert none during tests).
- Dribbling: carrier keeps ball just ahead of feet with touch timing; ball is still a
  physical object for tackles/interceptions. Turn/accel/speed should feel human: sprint
  ~7.2–8.4 m/s (attribute dependent), jog ~4–5 m/s, accel ~5–7 m/s², deceleration ~8 m/s²,
  limited turning, stamina drain at high intensity (sprint drains, walking recovers), stamina
  reduces speed/accel and affects AI/substitution decisions.

### AI requirements (22 players, realistic phases)

Every player has individual attributes; decisions use them (pace, shooting, passing,
dribbling, defending, physical, stamina, vision, decisions, composure, teamwork, aggression,
goalkeeping) with some controlled randomness. Behaviour should read like football:

- **Team shape**: formation-based; in possession push up with width/mentality; out of
  possession shift/compress toward the ball; defensive line height from `line` + ball
  position; do not have all 10 outfielders swarm the ball. Roles: CB, FB, DM, CM, AM, W,
  ST with role-specific behaviour (wingers hold width then attack the box; FBs overlap;
  DM screens; ST pins CBs/runs channels; CBs cover/mark).
- **Build-up**: GK/CBs/FBs/DM circulate; midfielders drop to offer angles; progressive
  passes when available; switch play to the free winger; direct balls when instructed /
  late chasing / under pressure; clear long when trapped in own third.
- **Chances**: through balls to runners, crosses from wide final third to near/far post,
  cutbacks, combination play, long shots when space opens, headers from crosses/corners.
  Shot selection must produce realistic shot counts and xG; avoid shooting from 35 m
  constantly, avoid endless passing without penetration.
- **Pressing & defending**: nearest defender/midfielder presses carrier; support press from
  second player based on pressing level; others mark/screen nearest dangerous opponents and
  hold shape; defenders track runners; tackles attempted when in range with cooldown and
  realistic success/foul rates; slide tackles occasionally; blocks; interceptions of passes;
  goalkeeper commands box, narrows angles, claims loose balls, saves (catch/parry), and
  distributes (short or long).
- **Transitions**: immediate counter-press after losing the ball; direct counter-attacks
  after winning it; tempo/mentality affects speed and risk. Trailing late → more urgency,
  more players forward; leading late → slightly deeper, keep-ball.
- **Offside**: at the moment of a pass, an attacker beyond the second-last defender and the
  ball in the opponent half is flagged if they become involved (receive/touch); emit
  `offside` and award an indirect free kick. Do not flag throw-ins/corners/goal kicks.
  Attackers should time runs; offsides should occur occasionally (1–4 per match) not
  constantly.
- **Set pieces**: throw-ins, corners, goal kicks, free kicks, penalties, kickoffs. Reorganise
  players to plausible positions during a short restart phase; ball placed at the restart
  spot; taker selected sensibly (GK for goal kicks; corner takers; best shooter for direct
  free kicks/penalties; nearest for throw-ins). Time restarts without stalling. Penalty
  conversion ~75–85%. Corners create real aerial chances. Free kicks in range may be shot.
- **Fouls/cards**: ~9–16 fouls per team, 1–4 yellows total, occasional red (rare, ~0–1 per
  match across the league). Fouls in the box → penalty. Do not call a foul on every tackle.
  Advantage is optional; a clean whistle/restart is acceptable. Hard cap on cards to keep
  simulation sane.
- **Stamina/subs**: AI teams make 2–4 substitutions between 55'–80' (tired/underperforming
  players; bench available). User may sub via engine API. Players' `stamina` in snapshot
  drives body language/3D run animation and ratings.
- **Live ratings**: start ~6.2–6.6; goals/assists/key passes/tackles/saves/clean sheets raise;
  cards/errors/conceding lower; final 4.0–10.0. Used by post-match screen.

### Realism targets (evenly matched sides, full 90')

Use these as tuning benchmarks; report aggregate numbers in `docs/MATCH_ENGINE.md` / test output:

| Metric | Target per team |
|---|---|
| Goals | 1.0–2.2 (total 2.2–3.4 typical) |
| Shots | 8–16 |
| Shots on target | 3–7 |
| xG | 0.8–2.0 |
| Passes | 320–620; accuracy 74–88% |
| Possession | 40–60% when even |
| Tackles | 12–28 |
| Fouls | 8–16 |
| Corners | 2–7 |
| Offsides | 1–4 |
| Saves | 2–6 |
| Yellow cards | 0–3 per team; reds rare |

Also verify: stronger XI (e.g. 上海远洋 vs 青岛海风) wins more often; `attacking` mentality
increases shots/xG and concedes more; `high` pressing raises tackles and fouls; no crashes,
NaNs, negative time, out-of-bounds ball, duplicate goals, or runaway loops in 20-match
batch simulation. Run `npm run sim` for a readable aggregate report.

## 5. 3D scene requirements (`three`)

Deliver `Match3D` (props: `getSnapshot: () => MatchSnapshot`, `homeClub: Club`,
`awayClub: Club`, `userSide: TeamSide`, `cameraMode: 'broadcast' | 'tactical' | 'free'`,
`goalPulse: number`). It renders full-bleed, self-managed `requestAnimationFrame`, handles
resize/DPR (cap 2), cleans up on unmount. No network assets; all textures procedural
(CanvasTexture / geometry).

- **Stadium**: 105×68 pitch with mowing stripes, subtle grass noise, crisp white markings
  (touchlines, halfway, centre circle/spot, penalty areas, six-yard boxes, penalty spots &
  arcs, corner arcs), goal frames + nets at both ends, ad boards (TOUCHLINE / 边线 / HUAXIA
  SUPER LEAGUE / MATCHDAY etc.), tiered stands with speckled crowd texture and roofs on all
  sides, floodlights/glow, dark dusk atmosphere, subtle fog, vignette. It should feel like a
  real night match on TV, not a green rectangle in a void.
- **Players**: 22 stylised articulated footballers from primitives/capsules, height ~1.72–
  1.9 m, using club kit colours (shirt, shorts, socks, boots, GK kit), varied skin tones,
  hair, build; shirt number on back. Animate: run/sprint cycle with leg & arm swing and lean,
  idle, kick, tackle/slide, GK dive, celebrate, down. Face movement direction; smooth
  position interpolation if needed. Ball carrier gets a subtle ring; user team gets a fine
  accent marker. Avoid T-poses, sliding statues, or players merged into the ground.
- **Ball**: sphere with procedural patterned texture, correct size (0.22 m diameter),
  height + rotating roll/flight, soft shadow; optionally a subtle trail on fast shots.
- **Camera**: `broadcast` — elevated side-on TV camera around z≈44, y≈16–20, following ball
  x with smoothing and slight look-ahead; `tactical` — high wide tactical view; `free` —
  orbit controls (drag to orbit, wheel to zoom) around the pitch with sensible limits.
  Smooth mode transitions. Slight shake on `goalPulse` change. All cameras must look great
  at 1280×720 and 1440×900 with HUD overlaid (keep action mostly in central/lower area).
- **Performance**: stable ~60fps on a normal laptop; use shadows sparingly (players/ball),
  merged static geometry, capped DPR, no post-processing that tanks software WebGL. Handle
  WebGL failure gracefully (render a styled fallback message; parent can switch to 2D).
- Also expose a small `HeroStadium`/ambient variant only if cheap; otherwise lead captures a
  still from `Match3D` for the landing hero. Do not block on it.

CSS for the canvas wrapper in `match3d.css`; coordinate z-index below HUD (`z-index: 1`).

## 6. 2D + Match UI requirements (`match-ui`)

`src/screens/MatchScreen.tsx` receives:
```ts
{ config: MatchConfig; homeClub: Club; awayClub: Club; userSide: TeamSide;
  onComplete: (result: MatchResult) => void; }
```
It creates the engine via `createMatchEngine(config)` (from `src/game/match/engine.ts`),
drives it with a `requestAnimationFrame` loop (see playback rules below), renders
`Match3D` (from `three`), `Match2D`, and HUD overlays.

**Playback**
- Base clock: `MATCH_CLOCK_SCALE` (1) match second per real second at 1× — real time.
  Fast-forward presets: 1×, 2×, 4×, 8×, 16×, 32×, 64×. Pause/resume. Step engine in fixed
  `MATCH_TICK` increments using an accumulator; cap catch-up per frame (`MAX_TICKS_PER_FRAME`
  1080, enough for 90× at the 0.12 s frame-dt clamp) to avoid spiral. Do not step while a
  goal presentation, pause, halftime or fulltime overlay owns the screen (unless auto-resume).
- The pause panel's 「本场用时」 picker is a convenience mapping from a target wall-clock
  minute count to playback multiplier (`90 / minutes`: 45 min → 2×, 30 min → 3×, 15 min → 6×;
  custom 1–90 min). It changes viewing pace only — never match length, rules or results.
- Detect new events by event count/id each frame. Update HUD React state at ~10–15 Hz for
  clock/score/stats; pass a stable `getSnapshot` ref to 3D/2D so they render at 60fps
  without re-rendering React each frame.
- On a new `goal` event: pause stepping, show a cinematic GOAL overlay (~2.2s, auto-dismiss),
  then resume; if the match reaches halftime/fulltime during/after, handle that next.
  Drive `goalPulse` prop for Match3D.
- At `phase === 'halftime'`: stop stepping, show half-time panel (score, stats, quick tactics
  + substitutions, “开始下半场” → call `engine.startSecondHalf()`).
- At `phase === 'fulltime'`: show a brief “全场结束” beat (~1.2s) then call
  `onComplete(engine.getResult())` exactly once. Parent handles routing to post-match.
- Pause button opens a pause panel: 继续比赛, 战术调整 (mentality/pressing/tempo quick
  controls via `updateTactics`), 换人, 速度, 本场用时, 视角. No need to support quitting mid-match.
- Substitutions: up to 5; use `snapshot.bench` + `config.players`; only players on pitch can
  be replaced; call `engine.makeSubstitution(team, outId, inId)`; on success update UI and
  emit commentary; handle failure gracefully (toast/inline error). User side only (allow
  user to manage their own team). Half-time panel and pause panel share the same controls.
- On half-time, engine has already switched `attackDir`; 2D/3D simply follow snapshot.

**2D tactical board (`Match2D`)**
- Canvas 2D, DPR-aware, fills available stage. Top-down pitch with mowing stripes, full
  markings, goals, subtle grid/zone hints, team colours, player discs with numbers and short
  names, carrier highlight, ball with shadow + motion trail, offside line (dashed), ball
  flight shadow, maybe pass lines for the last completed pass (optional). Smooth motion.
- Two cameras: `full` (whole pitch with margin) and `follow` (zoomed ~1.5–1.8× on ball).
  Toggle from HUD. On dark backdrop with subtle broadcast styling; looks like a premium
  tactical analysis board, not a debug canvas.
- Should be readable: user team identifiable, both teams distinct even if club colours are
  similar (use kit contrast, rings, GK colours); numbers legible; names not overlapping
  too badly. Include an “攻 →” direction hint or scoreboard already handles.
- Must render well at 1280×720 and 1440×900.

**HUD (`MatchHud` or inside MatchScreen)**
- Broadcast scoreboard top-center or top-left: crests, codes/names, big score, clock,
  half indicator, LIVE chip, round label. Elegant glass/dark panels with lime accents.
- Bottom control dock: pause/play, speed 1×–64×, view switch 3D 转播 / 3D 自由 / 2D
  （use sub-controls for 3D 转播/战术/自由 and 2D 全场/跟随), 战术/换人 button, sound toggle
  (optional). Keep it compact, responsive; avoid covering key action.
- Commentary feed: latest 3–5 lines, Chinese, vivid but not cheesy; timestamps; auto-appear
  with subtle animation; scrollable/expandable if space. Goal/card/penalty/half-time lines
  highlighted. `src/game/commentary.ts` generates lines from events + snapshot context
  (e.g., goal: “第 34 分钟，陈昊禁区弧顶兜射远角破门！上海远洋 1-0 领先！”). Must handle
  every event type safely; no “undefined”.
- Live stats: compact card/panel with possession split, shots, on target, xG, pass accuracy,
  fouls, corners; plus expandable full stats. Real-time values from `snapshot.stats`.
- Goal overlay: huge “GOAL / 进球” editorial moment, scorer, assist, minute, new score,
  animated accents; auto-dismiss; skippable? auto is enough. Must look screenshot-worthy.
- Half-time / full-time overlays and pause/tactics/sub drawer must be usable at 1280×720
  without overflow; scroll if needed.
- Sound (optional, only if time): subtle synthesized crowd ambience/whistle/kick/goal with
  mute toggle, gesture-gated. Do not block core work.
- CSS in `src/components/match/match.css` + `match3d.css` (three owns the latter). Import
  tokens/base variables. Do not edit lead-owned files.

**Commentary** belongs in `src/game/commentary.ts`; export helpers the lead's PostMatch can
reuse if helpful (e.g. `buildCommentary(events, snapshotOrResult, clubs)`).

## 7. Management pages (`management`)

Store & selectors will be provided by lead in `src/game/store.ts` and
`src/game/selectors.ts`; read those files when they land. Pages are rendered inside the lead's
Hub shell; each page should render only its content (no sidebar/topbar) and scroll within the
content area. Use `src/components/ui/*` shared components once available. Use Lucide icons
(`lucide-react`). Follow the visual direction; avoid generic cards/table styling.

- **SquadScreen** (`squad`): header with squad count, avg age/OVR, wage bill; position
  filters + search/sort; table/cards with avatar, number, name, position, age, OVR, form,
  morale, fitness, apps/goals/assists/rating, value; injury/suspension badges. Clicking a
  player opens a detailed side panel (use a shared `PlayerDetailDrawer` from lead if
  available, or coordinate; read-only attributes, radar, season stats). Include “自动选择
  最佳阵容” shortcut? Useful: action `autoPickUserLineup()` with toast. Highlight starters.
  Matchday availability shown.
- **TacticsScreen** (`tactics`): interactive pitch with formation slots showing player
  avatars/numbers/names/OVR; click slot → select; click a bench/reserve player in the list
  to swap into that slot (`assignUserSlot`); formation selector (`setUserFormation`),
  auto-pick (`autoPickUserLineup`); tactic presets and segmented controls for mentality,
  pressing, tempo, width, line, passing (`updateUserTactics` / `applyTacticPreset`);
  live summary of tactical tradeoffs; bench list; “保存并前往比赛日” optional CTA (state is
  auto-saved). Explain controls briefly.
- **TransfersScreen** (`transfers`): budget, wage bill/space, squad count; tabs “转入目标”
  (market: other clubs' listed players + free agents) and “出售球员” (own squad); search/
  filter by position; player rows with club, OVR, age, value, wage, asking price; details
  and “签约 / 出售” actions using store actions with confirm dialog; show clear success/
  failure messages (budget, wage, squad limits); transfer history list; window info copy
  (always-open simplified market).
- **TrainingScreen** (`training`): focus cards (7) with icons/descriptions/attribute chips,
  intensity selector, expected effects, current week plan; squad condition overview (fitness,
  morale, knocks); last training report (from inbox or `world.lastReport?.training`);
  save/auto-applied on next matchday; explain that training applies after each round.
- **FixturesScreen** (`fixtures`): round-by-round fixture list (default current round, round
  selector or tabs), user's match highlighted, results/scores for played rounds, dates,
  venues; maybe “下一场” hero. No simulated future results.
- **LeagueScreen** (`league`): full table with position, crest, club, P/W/D/L/GF/GA/GD/Pts,
  form last 5; highlight user row and top 4 / relegation zone; top scorers & assists leaderboards
  (top 8) with club crest; round selector for results; season progress.
- **InboxScreen** (`inbox`): two-pane mail: list with tag/unread/date/from/subject; reading
  pane with body; mark read on select; mark all read; filter by tag; empty state. Unread count
  is handled in shell.
- Shared `hub-pages.css` for consistent inner-page layout, headers, tables, modals; use design
  tokens and existing base classes. Do not edit global tokens/base or Hub shell.
- All actions must safely handle empty states and disabled states. Use selectors, don't
  recompute league table ad hoc in inconsistent ways. Avoid raw `any`; strict TS passes.
- Responsive: content should work at 1280×720 (sidebar takes 232px) and 1440×900; tables can
  scroll horizontally if needed.

## 8. Hub / navigation / store API (lead)

Store: zustand (`useGameStore`). Screens: `start`, `club-select`, `hub`, `matchday`,
`match`, `postmatch`, `season-end`. `App.tsx` switches on `screen`; Hub uses `hubTab`.
User-facing flow: Start → ClubSelect → Hub → Matchday (pre-match) → Match (live) →
PostMatch → Hub … → SeasonEnd → next season.

Persistence: `localStorage` under `touchline.career.v1`; auto-save after every mutating
action. Start screen offers “继续生涯” when a saved world exists. `newCareer` resets.

See `src/game/store.ts` for exact actions and `src/game/selectors.ts` for helpers (the lead
will keep this section in sync).

## 9. Commands & verification

- Dev server: `npm run dev` → http://127.0.0.1:5188 (strict port, do not start a replacement
  server for the DSH GUI; this is the game's own server).
- Typecheck: `npx tsc --noEmit`; build: `npm run build`; unit tests: `npm test`.
- Engine aggregate: `npm run sim`.
- Playwright/Chrome is available (`playwright-core` + system Chrome at
  `C:\Program Files\Google\Chrome\Application\chrome.exe`). QA will create `scripts/e2e-*.mjs`
  and screenshots under `shots/`.
- All owners: run `npx tsc --noEmit` on your files before reporting; don't leave TS errors.
- Do not touch other folders under `D:\code`; only `D:\code\touchline`.
- Do not run destructive git commands, do not reformat others' files, and do not install
  heavy dependencies without lead approval.

## 10. Team protocol

- Shared tasks live on the board (`team_task_*`); claim your task, keep status updated,
  report concrete results, blockers, and files changed.
- Message the lead when: your first working slice is ready, you discover a contract gap,
  or you finish. Message other owners directly for interface coordination; keep it concise.
- Work in parallel, stay in your file scope. If you must change shared contracts, message
  the lead first. Never edit another owner's files; report a bug or request a fix.
- Prioritize a working, beautiful vertical slice early, then deepen. Commit nothing; no git
  requirement. The lead integrates and performs final verification.
