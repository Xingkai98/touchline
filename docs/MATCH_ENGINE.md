# TOUCHLINE Match Engine

Pure TypeScript, deterministic, fixed-tick football match simulation behind
`createMatchEngine(config: MatchConfig): MatchEngine`. The engine owns the whole
90 minutes in real time: ball physics, 22 players moving, AI decision making,
set pieces, fouls/cards, substitutions, stamina, ratings, stats and the event
stream that drives the HUD, commentary and the post-match report.

- Source: `src/game/match/**` (except `commentary.ts`, which consumes events)
- Tests: `tests/engine.test.ts` (+ `tests/engine-helpers.ts` fixture builder)
- Batch simulator: `scripts/simulate.ts` via `npm run sim`
- No DOM / React / Three / browser globals: the same code runs in the browser
  live-match view and headless under Node/tsx.

---

## 1. Public API

```ts
import { createMatchEngine } from './src/game/match/engine';

const engine = createMatchEngine(config); // MatchConfig from src/game/matchConfig.ts
engine.step();          // advance one fixed tick (1/90 s); step(dt) sub-steps dt
const snap = engine.getSnapshot();   // fresh plain object, safe to render/store
if (snap.phase === 'halftime') engine.startSecondHalf();
if (snap.phase === 'fulltime') const result = engine.getResult();
engine.makeSubstitution('home', outId, inId); // play or half-time; false if not allowed
engine.updateTactics('home', { mentality: 'attacking', pressing: 'high' });
```

The interface is the shared `MatchEngine` contract in `src/game/types.ts`.
The engine never mutates the config or shared state; every call to
`getSnapshot()` returns a newly built object (players on the pitch, bench ids,
events, stats, tactics, restart countdown, ...).

Convenience helper for tests/scripts: `simulateFullMatch(config)` in
`src/game/match/engine.ts` steps a match with 2 s chunks, calls
`startSecondHalf()` at the break and returns `{ engine, result }`.

### Timing

| Item | Value |
| --- | --- |
| Fixed tick | 1/90 s (`MATCH_TICK`) |
| First half | ends at `45:00 + added1` (1–4 min added, seeded) |
| Second half | ends at `90:00 + added2` (2–5 min added, seeded) |
| Added time | decided at construction from the seeded RNG |
| End-of-half grace | up to 5.5 s for a live attack / pending penalty to finish |
| Match clock | `time` in match seconds; second half starts at 2700; `clockLabel` e.g. `45+2'`, `90+3'` |
| Substitutions | up to 5 per side; during play or at half-time; AI makes 2–4 (55'–83') |

`phase`: `first_half` → `halftime` → `second_half` → `fulltime`. `attackDir`
swaps at half-time (and in the half-time snapshot); `half` is 1 at the break and
2 after `startSecondHalf()`.

### Determinism

All randomness goes through one seeded RNG (`createRng` in `src/game/rng.ts`),
seeded from `config.seed`; there is no `Math.random`, `Date` or wall clock in
the engine. Same config → identical snapshots at every tick, identical events,
identical result. Verified by `tests/engine.test.ts` and QA's batch runner.

---

## 2. Architecture & ownership

Files under `src/game/match/` form an acyclic import graph:

| File | Responsibility |
| --- | --- |
| `math.ts` | clamp/lerp/dist/angle helpers |
| `constants.ts` | ball, field, locomotion, stamina, cadence, tactic scales, role maps, card caps |
| `types.ts` | internal state types (`MatchState`, `PlayerState`, `TeamState`, `BallState`, `PassState`, `ShotState`, `RestartState`, ...) |
| `state.ts` | state creation, clock, event emission, snapshots, result, half/full-time, possession |
| `ratings.ts` | base ratings, live adjustments, final bonuses, minutes |
| `physics.ts` | drag + Magnus + bounce ball integration, launch solver, prediction |
| `actions.ts` | passes, shots, blocks, tackles/fouls, possession handover, substitutions, xG, pass error |
| `ai.ts` | tactics adaptation, shape targets, pressing/marking plan, on-ball decisions, AI subs |
| `restarts.ts` | kickoff, throw-in, corner, goal kick, free kick, penalty, goals, out-of-play, fouls/cards |
| `control.ts` | keeper saves/claims, headers, pass reception, interceptions, loose balls |
| `engine.ts` | `createMatchEngine` tick pipeline + movement integration |

Nothing outside `src/game/match/**` is imported by the engine except shared
types/constants/formations/RNG/rating from `src/game/*.ts`. The engine does not
import `commentary.ts`, UI or data/world files.

### Tick pipeline (`engine.ts`)

1. Clock, cooldowns, end-of-half pending flag, possession accounting and
   stale-possession timers.
2. Goal celebration countdown (1.65 s) → kickoff.
3. Restart countdown & set-piece execution (`mode === 'restart'`).
4. Open play:
   - AI decisions at 10 Hz (`tick % 9 === 0` or when `aiDirty`),
   - movement integration every tick,
   - owned-ball carry / ball physics (`integrateBall`),
   - goal / out-of-play / frame-hit handling,
   - ball contacts (keeper, headers, reception, interception, loose balls),
   - tackles & fouls, stamina, AI substitutions at 1 s cadence,
   - end-of-half grace window.
5. `finishHalf` at half-time / full-time (switches directions, lays players out,
   +9 stamina recovery at the break, emits `half_time`; applies final ratings
   and emits `full_time`).

---

## 3. Ball physics

`physics.ts` models the ball as a sphere (m = 0.43 kg, r = 0.11 m) at 90 Hz
with sub-stepping as needed:

- gravity 9.81 m/s², quadratic drag `a = -k|v|v` (k = 0.01326),
- Magnus force `a = 0.0045 (ω × v)`, spin decay `exp(-0.34 dt)`,
- ground bounce: restitution 0.58, horizontal retention 0.82, roll transition,
  rolling resistance (0.65 m/s²), `settleVz` 0.55, max speed 42 m/s.

`integrateBall` returns goal-line crossings (with the crossing point), touchline
crossings, frame hits (posts/crossbar as physical rebound zones) and applies
goal-line / touchline sweeps so fast shots do not tunnel.

`executePass` / `executeShot` use an iterative **launch solver** (`solveLaunch`)
that simulates drag+spin to hit a target point in a given flight time, so
ground/lofted/through/cross passes and shots land where intended before the
attribute-driven aim error is applied. `predictBall` is used by players and the
keeper (drag-aware dive prediction uses the actual goal-line crossing point).

---

## 4. AI

### Team shape & phase

Each formation slot has a role (`GK/CB/FB/DM/CM/AM/W/ST`) and base slot
coordinates from `src/game/formations.ts`. `shapeTarget` computes per-role
targets in progress units (0 = own goal, 1 = opponent goal), adapting to:

- possession vs defending, and ball progress (`bp`),
- defensive line height (tactics `line`/`mentality`/`push`),
- ball-side shift and width (`width`),
- attacking runs (ST/W/AM/CM) that are clamped to the offside line while the
  ball is not in flight, then released into the box once their team's pass is
  in flight (`runSlack` mostly onside, occasionally beyond the line → offside
  risk),
- man-marking: up to 6 defenders mark the most dangerous opponents goal-side
  (tighter inside the box and near the goal line so attackers cannot camp in the
  six-yard area).

### Pressing plan (`buildPlan`)

The defending side designates 1–2 pressers nearest the ball (second presser
depends on pressing intensity / transition urgency / ball progress). Pressers
**jockey** a running carrier from the goal side and **step in** to challenge
when the carrier is slow (receiving/turning) or dribbling in a dangerous area
near the goal. The rest mark. Loose balls are chased by the nearest 2 players.

### On-ball decisions (`carrierDecision`, ~10 Hz when off cooldown)

1. **Shoot** — in range (≤25 m, wide-angle ≤18 m, never from impossible
   angles), scored by distance, shooting/composure, pressure, nearest defender
   distance (no shooting into a crowd), tactics and comparison with the best
   pass option; settling-in period after kickoffs suppresses early shots.
2. **Cross** — from wide final-third positions; near post / far post / penalty
   spot / cutback targets, aimed beyond the six-yard area.
3. **Through ball** — to onside runners with space and a clear lane; more likely
   in transition and with tempo/passing tactics.
4. **Pass** — best option from a scored list: progress gain, lane risk,
   receiver openness, danger-zone bonus reduced when tightly marked, offside
   penalty, distance/risk, tactics (`tempo`, `mentality`, `passing`, `urgency`).
   High options can be lofted; short options stay on the ground; passes are
   never aimed inside the six-yard box.
5. **Clearance** — when trapped in own third under real pressure.
6. Otherwise **dribble** (with avoidance steering that curves around the
   nearest opponent rather than stalling), re-evaluating after a short delay.

A **settle cooldown** after each reception (shorter under pressure / with
composure) and after each non-pass decision creates realistic tempo: passes per
team ~500–650 rather than ping-pong. `effectiveTactics` adapts mentality,
pressing urgency, tempo, width, line, passing and push for scoreline/time
(game state), possession staleness and counter-attacks without changing the
coach's stored tactics.

### Keeper

- Positioned on the ball–goal line: narrows the angle, stays close to the line,
  comes out only for loose balls / crosses in the six-yard area (bounded so it
  is not caught out).
- On a shot: predicted goal-line crossing point + attribute error → explosive
  dive (high accel/decel, ~9.5 m/s) toward that point. Saves are resolved from
  the **actual trajectory** crossing the goal line: catch or parry (parry pushes
  the ball wide/behind for a corner or away from the centre), with save
  probability from keeper quality, placement, power, reaction time and
  proximity. Saved shots are either caught (keeper holds for 0.7–1.5 s) or
  parried (rebound live).
- Claims crosses/loose balls in the six-yard area; distributes short to
  CB/FB/DM or long when instructed/pressured.

### Substitutions (AI)

Non-user sides plan 2–4 substitutions at seeded windows between ~55' and ~83',
preferring tired or under-performing outfielders (never the keeper unless
forced), inheriting the outgoing player's slot/role. User substitutions are
driven by `makeSubstitution` (allowed during play and at half-time).

---

## 5. Set pieces & game flow

| Restart | Behaviour |
| --- | --- |
| Kickoff | Teams reset to their own halves, ball at centre; kickoff team's taker + second man; opponents outside the centre circle. After a goal all players are snapped to their kickoff spots (kickoff cut) so nobody is caught out of shape; a ~18 s settling-in window reduces shoot/cross/through aggression. |
| Throw-in | Taker at touchline, two short options, others shift; fast throw-ins near the box when appropriate. |
| Corner | Taker at the corner; box attackers/defenders arranged (near post, penalty spot, far post, edge); cross or short corner; headed clearances may go behind for another corner. |
| Goal kick | Short to CB/FB/DM or long to a midfielder/forward; receiver chases; defenders contest long balls. |
| Free kick | Direct shot when in range (wall-ish defenders, keeper dive), otherwise cross into the box or short pass; quick restarts. |
| Penalty | Keeper on line, taker and keeper plans (goal/save/miss by conversion rate ~78%); full `penalty_awarded → shot(penalty) → outcome` sequence. |
| Goal | Own goals, assists (last pass within 8 s), penalties, headers, free kicks; goal celebration (`mode === 'goal'`, restart = null) then kickoff to the conceding side. |
| Half-time | At `45:00 + added1` (or after a pending penalty / live attack); directions swap; `startSecondHalf()` resumes at 2700 s with the away side kicking off. |
| Full-time | At `90:00 + added2` (+ grace); final ratings applied; `full_time` emitted last. |

Restart timers are computed from the taker/key receivers' distance to their
restart positions so players are set before the ball is played. A kickoff,
goal-kick, throw-in, corner, free kick or penalty in progress exposes
`snapshot.restart = { type, team, timer }`; outside dead-ball restarts it is
`null`.

### Fouls, cards, offside

- Only the closest defender challenges; the team has a challenge lock and each
  defender a long cooldown; jockeying carriers are rarely tackled, slow /
  receiving carriers in dangerous areas are challenged. Slide tackles are
  occasional, more likely against a breaking carrier, avoided in the box.
- Fouls are carefully reduced in the box (`foulP × 0.07`), so penalties are
  rare. Fouls outside the box → free kick; in the box → penalty.
- Cards: team cap `MAX_YELLOWS_PER_TEAM = 4` blocks first bookings beyond the
  cap, but a player already on a yellow can still get a second yellow (red).
  Straight reds are very rare (more likely for reckless slides); at most one red
  per team and two per match, never for a keeper. Red-card players are removed
  (`onPitch = false`, `sentOff`), the team plays with 10 men and the ball is
  released if they had it.
- Offside is judged at the moment a pass is played: teammates in an offside
  position when the pass is struck are recorded as candidates; if one of them
  touches the ball first the whistle goes (indirect free kick to defenders, no
  offside from throw-ins, corners, goal kicks). Through balls avoid offside
  runners; regular passes carry a penalty but can still be played to a runner
  marginally beyond the line (occasional offsides).

---

## 6. Events

`snapshot.events`/`result.events` is an append-only array with strictly
increasing `id` (from 1), `minute` (1–90), optional `stoppage` (+N), `team`,
`playerId`/`playerName`, `secondary*` and `detail`. `result.events` holds the
complete stream; the snapshot holds the same cumulative array.

| Event | When | Key `detail` |
| --- | --- | --- |
| `kickoff` | Start of each half, and after every goal | `{ half }` |
| `goal` | Ball crosses the line | `{ homeGoals, awayGoals, xg?, penalty?, ownGoal?, header?, freeKick? }`; `secondary*` = assist |
| `shot` | At ball strike (penalty included) | `{ xg, distance, header?, penalty?, freeKick? }` |
| `save` | Keeper stops an on-target shot | `{ parry?, penalty? }`; `secondary*` = shooter |
| `shot_missed` | Shot goes wide/over (or hits the frame and stays out) | `{ woodwork?, distance, header?, freeKick?, penalty? }` |
| `shot_blocked` | Defender blocks a shot | `secondary*` = shooter |
| `foul` | Foul | `{ reason: 'tackle'\|'slide', penalty? }`; `secondary*` = victim |
| `yellow_card` | Booking | `{ reason: 'foul', secondYellow? }` |
| `red_card` | Dismissal | `{ secondYellow?, reason: 'second_yellow'\|'serious_foul'\|'dogso' }` |
| `penalty_awarded` | Foul in the box | `{ reason: 'foul' }`; `secondary*` = offender |
| `corner` / `throw_in` | Ball out | `{ side: 'left'\|'right' }` |
| `goal_kick` | Ball out over goal line off attacker | `{}` |
| `offside` | Offside whistle | `{}` (passer / offender ids) |
| `substitution` | Sub made | `{ inId, outId }`; `player*` = in, `secondary*` = out |
| `key_tackle` | Clean tackle in the box / final third / counter | `{ zone: 'box'\|'final_third'\|'counter' }` |
| `half_time` | Break | `{ homeGoals, awayGoals, addedTime }` |
| `full_time` | End | `{ homeGoals, awayGoals, addedTime }` |

Strike sequences are exhaustive: each `shot` is followed by exactly one of
`goal`, `save`, `shot_missed` or `shot_blocked` before the next `shot`. A
penalty is `penalty_awarded → shot(penalty) → outcome`. A shot that hits the
post/bar and stays out is reported as `shot_missed { woodwork: true }` when the
rebound is resolved; if it rebounds in, only `goal` follows. Parry rebounds that
are bundled in are goals without a new shot (the save was already reported).

### Stats consistency

`result.stats` / `snapshot.stats` are the single source for the HUD/report:

- `shots` = number of `shot` events for the team; `shotsOnTarget` is the number
  of its shots that were on target **by outcome** (saved or scored, including
  blocked/woodwork shots that go in). Therefore, for a team:
  `shotsOnTarget ≈ opponent.saves + its goals from shots`.
  Goals from non-shot routes — own goals, a cross/pass that goes straight in, a
  parry rebound tapped in — add to the score but **not** to `shots` or
  `shotsOnTarget` (the preceding save already counted the shot on target).
- `saves` = saves made **by this team's keeper** (not saves of its own shots).
- `corners`, `offsides`, `fouls`, `yellowCards`, `redCards`, `saves` match the
  corresponding event counts exactly; `key_tackle` events are a subset of
  `tackles` (tackles counts all successful tackles).
- `passes` counts all attempted passes (open play, crosses, through balls,
  headers, goal kicks, throw-ins, free kicks, clearances); `passesCompleted`
  counts those controlled by (or headed on by) a team-mate.
- Possession sums to the match duration (± stoppage handling); `xg` is the sum
  of `xg` at strike time.

---

## 7. Ratings & stamina

- Base rating ~6.1–6.85 from attributes/performance; live adjustments for
  goals, assists, key passes, tackles, saves, interceptions, duels, fouls,
  cards, conceded goals, etc. Final bonuses for result and clean sheets are
  applied in `applyFulltimeRatings`. Clamp 4.0–10.0, rounded to 1 decimal.
- Minutes clamp to 1–90; unused bench players are omitted from ratings/minutes.
- Stamina drains with sprinting, pressing, dribbling, duels and accelerates
  late; speed is scaled by `0.74 + 0.26·stamina/100`; half-time gives +9.
  Fatigue increases pass/shot error and lowers decision quality.

---

## 8. Tuning constants (highlights)

All tuning lives in `src/game/match/constants.ts`, `ai.ts`, `actions.ts`,
`control.ts` and `restarts.ts`; the most important levers:

| Area | Lever (file) | Effect |
| --- | --- | --- |
| Shot volume | `desire` table + nearest-opponent multipliers + pass comparison (`ai.ts`) | fewer shots from range / in traffic |
| Shot accuracy | `errY`/`errZ` in `chooseShotAim`, header errors in `control.ts` | on-target ratio & xG |
| xG | `computeXG` (`actions.ts`) | reported shot quality |
| Keeper | `tryKeeperSave` reach/save probability, dive accel (`control.ts`, `engine.ts`) | save % and conversion |
| Pass tempo | settle cooldown (`control.ts`), `pPass` and dribble cooldown (`ai.ts`) | passes per team |
| Pass accuracy | `passSigma`, interception probability, contested-reception factor (`control.ts`, `actions.ts`) | pass % |
| Challenges | reach, commit probability, team tackle lock & cooldown, foul probability (`actions.ts`) | tackles, fouls, penalties |
| Aerial | header radius / target dip, cross frequency & error, header shot desire | crosses, headers, headed goals |
| Cards | `baseYellow`, straight-red chance, `MAX_YELLOWS_PER_TEAM` (`restarts.ts`, `constants.ts`) | yellows/reds |
| Kickoff safety | snap to kickoff formation (`restarts.ts`), `settleIn` window (`ai.ts`) | no post-goal goal clusters |

---

## 9. Measured output

Latest `npm run sim` run (17 matches: 8 real world fixtures + 6 strength +
3 tactic matches, ~5.1 s per match headless):

**World fixtures** (per team per match; 8 matches from two worlds):

| Metric | Home | Away | Target band |
| --- | --- | --- | --- |
| Goals | 0.88 | 1.50 | 1.0–2.2 (2.47 goals/match overall) |
| Shots | 10.0 | 12.4 | 8–16 |
| On target | 5.6 | 5.6 | 4.5–6.5 |
| xG | 1.79 | 1.75 | 0.8–2.0 |
| Saves | 4.8 | 4.9 | 2–6 |
| Passes | 720 | 722 | 320–620 (world squads run high; see notes) |
| Pass % | 78.7 | 78.1 | 74–88 |
| Tackles | 23.8 | 26.8 | 12–28 |
| Fouls | 8.3 | 10.0 | 8–16 |
| Corners | 1.8 | 2.5 | 2–7 (low edge; 0-corner games occur) |
| Offsides | 2.0 | 2.0 | 1–4 |
| Yellows | 1.3 | 1.1 | 0–3 |
| Reds | 0.0 | 0.3 | rare |
| Possession % | 50.0 | 50.0 | 45–55 |

Overall: **2.47 goals/match** (range 0–6), 5 draws in 17 matches.

**Strength separation** (86 vs 67, 3 matches each way): strong side 5W 1D 0L;
strong 2.50 goals vs weak 0.50; strong xG 3.62 vs 0.64; shots 19.7 vs 5.2;
possession 55% vs 45%.

**Tactic effects** (78 v 78, attacking/high press vs defensive/low block):
aggressive home — 1.00 goals, 15.7 shots, 2.17 xG, 39% possession, 28.7 tackles,
10.0 fouls; low-block away — 0.67 goals, 2.7 shots, 0.54 xG, 61% possession.
The low block concedes possession but limits clear chances; the aggressive
press creates more volume at the cost of exposure.

**12-seed `buildFixture` batch** (76 v 74, default tactics; lead/QA runs):
goals ~2.4–2.5/match (1.2–1.8 per team), on target ~4.5–6.5, xG ~1.2–1.8,
saves ~3–5, passes ~500–650 at ~76–81%, fouls ~8–14, tackles ~22–30,
corners ~2–5, offsides ~0.5–2, yellows ~1–2, reds ~0.0–0.1 per match.
Full-match runtime in tests/scripts is ~4–6 s single-threaded (test suite runs 5
full matches in ~50 s under load).

Notes / honest gaps:
- The **world-fixture batch runs ~720 passes/team** (above the 320–620 target)
  and **corners are at the low edge (1.8–2.5, with occasional 0-corner sides)**.
  `buildFixture` matches sit around 500–650 passes; world squads have stronger
  technical attributes and the default short-passing/balanced setup, which
  pushes pass volume up. Both are tuning levers (`pPass`, settle cooldown,
  cross/corner conversion) rather than structural issues.
- xG in the world batch is ~1.75/team (slightly above the 0.8–2.0 centre) and
  the strongest world sides can post 3–4 xG against weak opposition; equal
  matches sit in the target band.
- Away sides in the world batch scored slightly more on average, but that is
  dominated by the world's strength mismatch (strong user/away teams); equal
  fixtures show a small home edge only.
- Determinism, event↔stats consistency and no-NaN/no-out-of-bounds invariants
  are covered by `tests/engine.test.ts` and QA's independent runner.

---

## 10. Known limitations & design notes

- It is a statistical/behavioural simulation, not a physical twin: player
  collisions, body shapes and individual marking duels are abstracted
  (position + attributes + probabilities). Ball physics is 3-D; player movement
  is 2-D.
- No visual/audio output, commentary text or HUD logic is produced here —
  `commentary.ts` and the UI derive those from the event stream/stats.
- Offside is judged geometrically at pass time from the second-last defender
  and the ball; rare edge cases (deflections, deliberate play) are simplified.
- Own goals only occur when a deflection crosses the line; there is no separate
  deliberate-backpass logic. A keeper sent off is not replaced by an outfield
  keeper (extremely rare; keepers are never red-carded by the card model).
- The AI has no per-opponent tactical scouting; it reacts to score, time,
  possession and its own tactics. User sides only substitute via
  `makeSubstitution`; AI auto-subs apply to the non-user side.
- Physical collision avoidance between players is not modelled (they can
  overlap briefly); contest outcomes come from reach/attribute rolls.
- Ratings are tuned for a plausible 5.8–8.5 spread, not for exact rating
  systems; the final result applies clean-sheet/result bonuses.
- The test suite focuses on invariants, edge cases (second yellow/10 men,
  penalty, substitutions, live tactics) and broad realism bands; the tight
  realism numbers are monitored by `npm run sim` and QA's independent runner.
