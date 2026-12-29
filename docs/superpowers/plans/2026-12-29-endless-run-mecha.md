# Endless run and mecha monsters implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A run that continues until the team falls, with five hand-made mecha monsters and Cursed Mecha Crustjaw from fight 5.

**Architecture:** A fight is a monster kind plus a `mecha` flag, so every existing check of `boss.kind` keeps working. One table, `MECHA`, says which monster and part carries each of the ten abilities, and `armed(boss, ability)` is the only question the rules, the interface, and the renderer ask. Each ability is a small branch in the existing boss step, built from the attacks, fire, and chains that exist.

**Tech stack:** TypeScript, Three.js, PeerJS, Vite, Vitest, Playwright. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-29-endless-run-mecha-design.md`

## Global constraints

- Fights 1 to 4 play exactly as today. Every existing test passes unchanged, except where a test asserts the win screen.
- Every tuning number is in `src/game/config.ts`.
- The host decides everything about the monster. Each browser decides its own movement and whether an attack hit it.
- Code that asks which monster this is gives the same answer for a variant as for its base monster.
- Red on the ground means "move", and orange means "break this part". No new effect reuses them.
- Reduced motion tones down the new effects.
- A mecha weapon whose part is broken off never fires again in that fight.
- `VERSION` in `src/net/protocol.ts` goes from 11 to 12, because the game state changes shape.

## Review focus

- **A browser without local storage.** The record is skipped without an error, and the game plays.
- **Twenty picks of one upgrade.** Health, speed, and every cooldown stay finite and above zero.
- **A topple while a second leg, a burst, a beam, or mines are pending.** Nothing of it lands afterward, and the monster attacks normally when it gets up.
- **A part breaks in the middle of its own ability.** The ability stops with the topple and doesn't come back.
- **A guest on the previous version.** They get the existing "version" refusal, not a broken screen.

Each of these has a test in the task that owns the code: tasks 2, 1, 3, 3, and 1.

## Files

| File | Change |
|---|---|
| `src/game/types.ts` | `Fight`, `Ability`, `Boss.mecha`, `Attack.back`, new attack kinds, `pull` event, no `won` |
| `src/game/config.ts` | `stageOf`, `nextFight`, `MECHA`, `baseOf`, `nameOf`, numbers for the new attacks |
| `src/game/mecha.ts` (new) | `armed` and `monsterOf`: what a boss can do right now |
| `src/game/boss.ts` | The ten abilities |
| `src/game/sim.ts`, `src/game/loot.ts` | Endless run, heart schedule, cursed loot from variants, rage for every mecha |
| `src/player.ts` | Sonar's loudness rule, the magnet's pull |
| `src/record.ts` (new) | The deepest fight, in local storage |
| `src/ui/ui.ts`, `src/main.ts`, `src/preview.ts` | Fight number, result heading, record, names, tips, previews |
| `src/render/*` | Steel plating, bolted-on weapons, missiles, flames, mines, beam, sonar |
| `tests/endless.test.ts`, `tests/mecha.test.ts` (new) | Rules |
| `e2e/run.spec.ts`, `README.md` | The run past the Tollkeeper |

---

### Task 1: The endless run

**Files:** `src/game/types.ts`, `src/game/config.ts`, `src/game/sim.ts`, `src/game/loot.ts`, `src/game/boss.ts`, `src/net/protocol.ts`, `tests/helpers.ts`, `tests/endless.test.ts`, and existing tests that read `g.run` or `g.won`.

**Interfaces produced:**

```ts
// types.ts
export type Fight = { kind: MonsterKind; mecha?: true }
// Game.run: Fight[]   Game.won is removed   Boss.mecha: boolean
// config.ts
export const CFG = { ..., deep: { hp: 1.15, damage: 1.08 }, heartEvery: 4 }
export function stageOf(stage: number): { hp: number; damage: number }
export const baseOf = (kind: MonsterKind): Exclude<MonsterKind, 'cursed'>   // cursed -> crustjaw
/** Base monsters whose mecha variant is built. Later tasks add to it. */
export const MECHAS: MonsterKind[] = []
export function nameOf(f: Fight): string
export function newRun(rng: Rng): Fight[]
export function nextFight(run: Fight[], rng: Rng): Fight
```

- `stageOf(n)` is `STAGES[n]` for n < 4. Beyond that it's `STAGES[3]` times `CFG.deep` to the power of `n - 3`, for health and damage each.
- `nextFight` draws without repeats from the current pool, and reads which pool is current from `run.slice(4)`:
  - First pool: `{ kind, mecha: true }` for every kind in `MECHAS`, plus `{ kind: 'cursed' }` if `run[1]` and `run[2]` aren't cursed.
  - Later pools: the same mechas, plus `{ kind: 'cursed', mecha: true }` if `MECHAS` includes `'crustjaw'`.
  - An empty pool falls back to the first-pool rule with repeats allowed, so the run never stops.
- `nameOf`: plain kinds use `MONSTERS[kind].name`. Mecha names are fixed: Mecha Crustjaw, Cursed Mecha Crustjaw, Mecha Mourngale, Mecha Stag, Mecha Gnawdeep, Mecha Tollkeeper.

- [ ] **Step 1: Write failing tests in `tests/endless.test.ts`**
  - `stageOf(3)` equals `STAGES[3]`; `stageOf(5).hp` is `3.8 * 1.15 ** 2`; `stageOf(5).damage` is `1.3 * 1.08 ** 2`.
  - Killing the fourth boss opens the loot phase, appends a fifth fight to `g.run`, and the fifth fight starts after the split.
  - A run ends only when everyone is a statue, in fight 6 as in fight 1.
  - With `MECHAS = ['crustjaw']` and a run without cursed: fights 5 and 6 are Mecha Crustjaw and Cursed Crustjaw in some order, and fights 7 and 8 are Mecha Crustjaw and Cursed Mecha Crustjaw in some order.
  - A heart is in the split after fights 2 and 6, and not after 1, 3, 4, or 5.
  - A part broken off a mecha boss drops an item with `cursed: true`.
  - After 20 picks of each upgrade, `maxHp`, `walkSpeed`, `dodgeCooldown`, and `cooldownOf` are finite and above zero.
  - `parseGuestMsg({ t: 'hello', v: 11, ... })` still parses, and the host refuses it with `'version'` (extend `tests/session.test.ts`).
- [ ] **Step 2: Run `npx vitest run tests/endless.test.ts`. Expect failures.**
- [ ] **Step 3: Implement.** `startFight` reads `g.run[stage]`, sets `boss.mecha`, and uses `stageOf`. At boss death, `step` always pushes `nextFight(g.run, rng)` when the run has no next fight, then opens the split. `finish(g)` takes no argument. The heart rule is `g.stage % CFG.heartEvery === 1`. Loot is cursed when `b.kind === 'cursed' || b.mecha`. `begin` in `boss.ts` uses `stageOf`.
- [ ] **Step 4: Run `npm test`. Fix tests that read `g.run` as kinds or assert `g.won`. Expect all green.**
- [ ] **Step 5: Commit** `feat: a run that continues until the team falls`

### Task 2: Depth and record on screen

**Files:** `src/record.ts` (new), `src/ui/ui.ts`, `src/main.ts`, `tests/endless.test.ts`, `e2e/run.spec.ts`.

**Interfaces produced:**

```ts
// record.ts
export function bestFight(store?: Pick<Storage, 'getItem'>): number           // 0 when none or unreadable
/** Saves a deeper fight. Returns whether it's a new record. */
export function recordFight(fight: number, store?: Pick<Storage, 'getItem' | 'setItem'>): boolean
```

- [ ] **Step 1: Failing tests.** `recordFight(7, store)` returns true and `bestFight(store)` is 7; `recordFight(5, store)` then returns false; a store whose methods throw gives `bestFight` 0 and `recordFight` false without throwing.
- [ ] **Step 2: Run, expect failure. Implement `record.ts`. Run, expect pass.**
- [ ] **Step 3: Interface.** The fight screen shows `Fight ${g.stage + 1}` next to the boss name. Every monster name on screen comes from `nameOf`. The result heading is `Fell in fight ${n} to ${name}`. `main.ts` calls `recordFight` once when the phase becomes `result`. The result screen shows "New record" or `Best: fight ${best}`, and the lobby shows `Best: fight ${best}` when there is one.
- [ ] **Step 4: Update `e2e/run.spec.ts`.** After the Tollkeeper, expect a split with `Next up:`, play into fight 5, stop the healing and the swinging, and expect a heading that matches `/Fell in fight \d+ to /`.
- [ ] **Step 5: Run `npm test` and `npm run test:e2e`. Commit** `feat: show the fight number and remember the deepest one`

### Task 3: Mecha rules, and Mecha Crustjaw

**Files:** `src/game/mecha.ts` (new), `src/game/types.ts`, `src/game/config.ts`, `src/game/boss.ts`, `src/game/sim.ts`, `tests/helpers.ts`, `tests/mecha.test.ts`.

**Interfaces produced:**

```ts
// types.ts
export type Ability = 'missiles' | 'flame' | 'afterburner' | 'gatling' | 'saws' | 'rocket' | 'sonar' | 'mines' | 'searchlight' | 'magnet'
// AttackKind gains 'flame' | 'sonar' | 'mine' | 'beam'.   Attack.back?: true  (a second leg or a return)
// config.ts
export const MECHA: Record<Ability, { on: Exclude<MonsterKind, 'cursed'>; part: Part }> = {
  missiles: { on: 'crustjaw', part: 'shell' },    flame: { on: 'crustjaw', part: 'horn' },
  afterburner: { on: 'mourngale', part: 'tail' }, gatling: { on: 'mourngale', part: 'shell' },
  saws: { on: 'stag', part: 'horn' },             rocket: { on: 'stag', part: 'tail' },
  sonar: { on: 'gnawdeep', part: 'horn' },        mines: { on: 'gnawdeep', part: 'tail' },
  searchlight: { on: 'tollkeeper', part: 'tail' }, magnet: { on: 'tollkeeper', part: 'horn' },
}
// CFG.mecha = { walk: 1.2, turn: 1.2, gap: 0.8 }
// CFG.attacks.flame = { r: 7, windup: 0.7, damage: 35, ring: 5 }
// mecha.ts
export const armed = (b: Boss, a: Ability): boolean
/** The monster's numbers and moves as they are right now. */
export function monsterOf(b: Boss): Monster
// boss.ts
/** Warns of an attack without making it the boss's current one. */
function warn(g: Game, kind: AttackKind, zone: Zone, windup: number): Attack
// helpers.ts
export function mecha(g: Game, kind: MonsterKind): Game   // become(g, kind) with boss.mecha = true
```

- `armed` is true when the boss is mecha, `baseOf(b.kind)` is the ability's monster, and its part has health left.
- `monsterOf` returns `MONSTERS[b.kind]` for a plain boss. For a mecha boss it sets `temper: true`, speeds it up, and appends the moves of its armed abilities, with the odds scaled to add up to 1.
  - Mecha Crustjaw takes `walk`, `turn`, `gap`, and `rage` from `MONSTERS.cursed`. Kind `cursed` keeps its own numbers. The others multiply by `CFG.mecha`.
  - Appended moves: `['hail', 0.3]` for missiles, `['roar', 0.15]` for flame, `['sonar', 0.25]`, `['beam', 0.25]`.
- `boss.ts` and the rage check in `sim.ts` read `monsterOf(b)` instead of `MONSTERS[b.kind]`.
- **Missile barrage:** hail in rows, as for the Tollkeeper, whenever the boss is a mecha Crustjaw.
- **Flame roar:** when a roar ends and flame is armed, a `flame` attack follows at once on the same circle, with `echo`. When the flame ends, fires light on a ring of radius `CFG.attacks.flame.ring` for `CFG.fire.ember` seconds.
- Add `'crustjaw'` to `MECHAS`.

- [ ] **Step 1: Failing tests in `tests/mecha.test.ts`**
  - A mecha Crustjaw enrages when a part breaks, and a plain one doesn't.
  - `monsterOf` gives a mecha Crustjaw the cursed Crustjaw's `walk` and `gap`, and a mecha Mourngale `walk` of `3.8 * 1.2`.
  - With the rng forcing hail, a mecha Crustjaw's hail zones form a row with one gap. With the shell broken, its moves contain no hail.
  - A roar is followed by a `flame` attack with `windup` 0.7 on the same zone. When it ends, `g.fires` holds fires at distance 5 from the boss.
  - With the horn broken, a roar is followed by no flame.
  - A topple during the flame's warning removes it, and no fires light.
  - A part that breaks during its own barrage ends the barrage: `boss.hail` is null and no later hail attack begins.
- [ ] **Step 2: Run, expect failures. Step 3: Implement. Step 4: `npm test`, all green.**
- [ ] **Step 5: Commit** `feat: Mecha Crustjaw, with a missile barrage and a flame roar`

### Task 4: How a mecha monster looks and reads

**Files:** `src/render/monsters.ts`, `src/render/boss.ts`, `src/render/scene.ts`, `src/render/effects.ts`, `src/ui/ui.ts`, `src/preview.ts`, `README.md`.

- Every monster model gets a group named `mecha-<part>` inside each part group that carries a weapon. It's visible only for a mecha boss, and it disappears with its part.
- A mecha boss's body materials shift toward steel. The shift is undone for a plain boss, because the Crustjaw rig is shared.
- Missiles use a new `'missile'` falling model. Flames get a burst effect in orange-white, which isn't the red of a warning.
- `TIPS` gains one line per mecha monster, keyed by base kind, and the fight screen picks it when the boss is mecha.
- `?preview=mecha-crustjaw` (and the other four later) shows the monster with its weapons.
- The README describes the endless run and Mecha Crustjaw.

- [ ] **Step 1:** Build the Crustjaw's pods and flamethrower, the plating, the missile, and the flame burst.
- [ ] **Step 2:** Run `npm run build`, then check `?preview=mecha-crustjaw` and a `?local&fast` run into fight 5 in a browser.
- [ ] **Step 3: Commit** `feat: steel plating, weapons, and effects for Mecha Crustjaw`

### Task 5: Mecha Mourngale

**Numbers:** `CFG.attacks.volley` gains `repeat: 0.8, bursts: 3, sweep: 0.63`.

- **Afterburner:** when a dive ends and afterburner is armed, fire lights every `CFG.fire.gap` from where it took off to where it lands, for `CFG.fire.trail` seconds. Share the loop with the Stag's stampede.
- **Feather gatling:** a volley that isn't a finisher chains to `bursts` volleys while gatling is armed. Each follow-up turns the boss by `sweep` radians, always the same way, and has the `repeat` warning.

- [ ] **Step 1: Failing tests.** A dive from (0,0) to (0,8) leaves fires along that line, and none with the plume broken. A volley is followed by two more whose angles differ by 0.63 each, then stops. With the ribs broken, one volley. A topple after the first burst ends the chain.
- [ ] **Step 2: Implement, add `'mourngale'` to `MECHAS`, add the jets and gatling to the model, the tip, the preview, and the README line.**
- [ ] **Step 3: `npm test`, check the preview. Commit** `feat: Mecha Mourngale, with an afterburner and a feather gatling`

### Task 6: Mecha Stag

**Numbers:** `CFG.attacks.toss` gains `sawW: 1.4, sawGap: 0.25, repeat: 0.9`.

- **Saw antlers:** with saws armed, a toss's zone is two lanes, `sawGap` radians to each side of the aim, from the boss to the arena's edge. When it ends, the same zone is warned again with `repeat` as its warning and `back: true`. A toss with `back` doesn't return again.
- **Rocket stampede:** when a stampede reaches the wall without hitting a tree, rocket is armed, and the attack has no `back`, a second stampede starts at once along `bounce()`, with `back: true`. Trees and fire work the same on the second leg.

- [ ] **Step 1: Failing tests.** A toss is two lanes, and the same two lanes follow once. With the antlers broken, the toss is the plain arc. A stampede to the wall is followed by exactly one stampede whose lane starts at the wall. A tree on the second leg topples it. With the hind legs broken, no second leg.
- [ ] **Step 2: Implement, add `'stag'` to `MECHAS`, add the saws and rockets to the model, the tip, the preview, and the README line.**
- [ ] **Step 3: `npm test`, check the preview. Commit** `feat: Mecha Stag, with saw antlers and a rocket stampede`

### Task 7: Mecha Gnawdeep

**Numbers:** `CFG.attacks.sonar = { windup: 1.6, damage: 30 }`, `CFG.attacks.mine = { r: 1.6, windup: 2.5, damage: 30, every: 0.4 }`.

- **Sonar:** one circle around the boss that covers the arena. `player.ts` keeps a `loud` flag on each pending sonar. It turns true when the input moves, attacks, dodges, or uses loot, or while a dash runs. When the sonar lands, a loud hunter reports the hit, even in a dodge. A quiet one doesn't. Boulders stop it, like a roar. It's never a close call. Its warning is drawn in pale blue, not red, because the answer is to stand still.
- **Mines:** while the boss tunnels with mines armed, it leaves a `mine` attack at its position every `every` seconds, through `warn`, so the tunneling goes on.
- `boss.recent` keeps 40 attacks instead of 20, so mines and hail don't push each other out.

- [ ] **Step 1: Failing tests.** In `tests/player.test.ts` style: a hunter who never touches the controls takes no sonar damage, and one who walks, swings, or dodges during the warning does. In `tests/mecha.test.ts`: tunneling for 1.2 seconds leaves 3 mine attacks along the path, none with the tail claw broken, and a topple leaves none in `boss.recent`.
- [ ] **Step 2: Implement, add `'gnawdeep'` to `MECHAS`, add the dish and mine layer to the model, a mine model, the pulse effect, the tip, the preview, and the README line.**
- [ ] **Step 3: `npm test`, check the preview. Commit** `feat: Mecha Gnawdeep, with sonar and mines`

### Task 8: Mecha Tollkeeper

**Numbers:** `CFG.attacks.beam = { w: 2, windup: 1.2, damage: 30, repeat: 0.45, step: 0.5, steps: 8, rageSteps: 10 }`, `CFG.magnet = { pull: 4, time: 0.4 }`.

**Interfaces produced:** `GameEvent` gains `{ e: 'pull'; to: Vec }`. The local player gains `onPull(to: Vec, now: number)`.

- **Searchlight:** `beam` is a lane from the boss to twice the arena's radius. It chains `steps` times, or `rageSteps` in a rage. The first aims at the prey, and each follow-up turns the boss by `step` radians.
- **Magnet toll:** when a toll that isn't a follow-up begins with magnet armed, the host sends `pull` with the boss's position. Each browser slides its own hunter `pull` units toward it over `time` seconds, stopping at the boss's body. A dodge ignores the pull. The pull doesn't stun.

- [ ] **Step 1: Failing tests.** A beam is followed by 7 more, each 0.5 radians on, and none with the chain broken. A toll's first ring comes with one `pull` event, its follow-ups with none, and none with the bell broken. In `tests/player.test.ts` style: `onPull` moves a hunter from 8 units away to 4, and one in a dodge doesn't move.
- [ ] **Step 2: Implement, add `'tollkeeper'` to `MECHAS`, add the lamp and magnet to the model, the beam effect, the tip, the preview, and the README line.**
- [ ] **Step 3: `npm test`, check the preview. Commit** `feat: Mecha Tollkeeper, with a searchlight and a magnet toll`

### Task 9: Cursed Mecha Crustjaw, and the whole run

- [ ] **Step 1: Test** that a boss of kind `cursed` with `mecha` has the glitch slam, the chained charges, the crustlings, the missile rows, and the flame roar, and that `nextFight` draws it only after the first pool is empty.
- [ ] **Step 2:** Fix whatever the test finds. Add `?preview=mecha-cursed`. Finish the README: the endless run, the six variants, and how breaking a part switches off a weapon.
- [ ] **Step 3:** Run `npm test`, `npm run build`, and `npm run test:e2e`. Play a `?local&fast&lag=150` run in two tabs past fight 8.
- [ ] **Step 4: Commit** `feat: Cursed Mecha Crustjaw joins the deep run`
