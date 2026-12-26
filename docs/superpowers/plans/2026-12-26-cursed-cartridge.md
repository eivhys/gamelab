# Cursed Cartridge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A 1-4 player online P2P boss hunt in the browser: lobby, fight, loot split, adapted rematch, result.

**Architecture:** The host's browser runs pure game rules and broadcasts the whole game state 20 times per second. Each browser owns its player's movement and decides whether attacks hit that player. The host plays through the same session interface as guests.

**Tech Stack:** TypeScript 7.1, Three.js 0.188, PeerJS 1.5, Vite 8.4, Vitest 5.1, Playwright (development only).

**Spec:** `docs/superpowers/specs/2026-12-26-cursed-cartridge-design.md`

## Global Constraints

- Runtime dependencies: `three` and `peerjs` only. The build is static files. Bundle fonts locally.
- `src/game/` never imports from `net`, `render`, or `ui`, and never reads the clock or `Math.random`; both are passed in.
- All tuning numbers live in `src/game/config.ts`.
- Player names reach the page only through `textContent`.
- Red ground means "move." Orange glow means "break this part." Color is never the only cue.
- No accounts and no saved progress. Only name, hat, and outfit are stored locally.
- Nothing is deployed or pushed without the user's request.

## Review Focus

1. The last standing player disconnects while the others are statues: the run ends instead of hanging (Task 3).
2. A player reloads mid-run: the old character leaves, and they see "This run has already started" (Task 6).
3. The window loses focus while a key is held: the character stops (Task 8).
4. Typing "wasd" or a space in the name box: text is entered and nothing moves (Task 8).
5. A claim arrives after the split ends, or from a player who already has two items: it's ignored (Task 3).

## Files

| Path | Responsibility |
|---|---|
| `src/game/{config,types,geometry}.ts` | Numbers, shared types, zone and part math |
| `src/game/{sim,boss,loot}.ts` | Host rules: hits and phases, boss choices, split |
| `src/net/{protocol,transport,session}.ts` | Message validation, PeerJS and local transports, host and guest sessions |
| `src/render/{scene,models,retro}.ts` | Scene, code-built models, low-resolution pass |
| `src/{player,audio,main}.ts` | Local controls, sounds, wiring |
| `src/ui/ui.ts`, `src/ui/style.css`, `index.html` | Lobby, HUD, split, result, messages |

---

### Task 1: Project, types, and geometry

**Files:** Create `package.json`, `tsconfig.json` (strict), `.gitignore`, `index.html`, `src/game/config.ts`, `src/game/types.ts`, `src/game/geometry.ts`. Test: `tests/geometry.test.ts`.

**Produces:**

```ts
type Vec = { x: number; z: number }
type Phase = 'lobby' | 'fight' | 'loot' | 'rematch' | 'result'
type DamageType = 'slash' | 'blunt' | 'pierce'
type Part = 'tail' | 'shell' | 'horn'
type HitPart = Part | 'weak' | 'body'
type ItemKind = 'whip' | 'shield' | 'lance' | 'charm'
type Weapon = 'club' | 'whip' | 'shield' | 'lance'
type Look = { name: string; hat: number; outfit: number }
type Player = { id: string; look: Look; color: 0|1|2|3; pos: Vec; aim: number; hp: number;
  statue: boolean; reviveProgress: number; blocking: boolean; items: string[]; ready: boolean;
  autoRevive: boolean; cooldowns: Partial<Record<Weapon, number>>; stats: { damage: number; revives: number; falls: number } }
type Item = { id: string; kind: ItemKind; pos: Vec | null; claims: string[] }
type Zone = { shape: 'circle'; at: Vec; r: number } | { shape: 'lane'; from: Vec; to: Vec; w: number }
  | { shape: 'arc'; at: Vec; angle: number; half: number; r: number }
type Attack = { id: number; kind: 'slam' | 'charge' | 'sweep' | 'glitch'; zone: Zone; windup: number; damage: number }
type Boss = { pos: Vec; angle: number; hp: number; maxHp: number; parts: Record<Part, number>; weakHp: number;
  resist: DamageType | null; resistOffUntil: number; target: string | null; targetUntil: number; attack: Attack | null }
type Game = { phase: Phase; time: number; phaseEnds: number | null; players: Record<string, Player>;
  boss: Boss; items: Record<string, Item>; dealt: Record<DamageType, number>; firstBroken: Part | null; won: boolean }
type GameEvent = { e: 'attack'; attack: Attack } | { e: 'break'; part: HitPart } | { e: 'hit'; part: HitPart; amount: number; resisted: boolean }
  | { e: 'fall' | 'revive'; id: string } | { e: 'phase'; phase: Phase }
type Rng = () => number
```

`geometry.ts` exports `inZone(p: Vec, z: Zone): boolean` and `partAt(boss: Boss, from: Vec, rematch: boolean): HitPart`.

`config.ts` starting values:

| Setting | Value |
|---|---|
| Arena radius / walk speed / dodge | 12 / 5 per s / 4 units in 0.25 s, untouchable during it, 1 s cooldown |
| Player health / revive | 100 / within 1.8 units for 3 s, returns at 50 |
| Boss health for 1, 2, 3, 4 players | 1800, 3400, 5000, 6600; rematch ×1.5 |
| Part health for 1, 2, 3, 4 players | 300, 500, 700, 850; weak point 150 |
| Damage and cooldown | club 10 / 0.5 s; whip 60 / 4 s; shield bash 50 / 5 s; lance 80 / 6 s; charm heals 60, once |
| Weapon reach from boss center | club 3.6, whip 5, shield 3.6, lance 7 |
| Slam | radius 2.5, windup 1.3 s, damage 35 |
| Charge | width 2.4, length 9, windup 1.5 s, damage 45 |
| Sweep | radius 5, half-angle 60° behind, windup 1.1 s, damage 30 |
| Glitch slam | slam, then the same circle again 0.9 s later |
| Gap between attacks | 1.6 s, rematch 1.1 s |
| Resistance / off time / weak point return | ×0.25 / 10 s / 15 s after resistance returns |
| Whip taunt / split time / reward for all ready | 4 s / 45 s / ends immediately |

- [ ] **Step 1:** Run `git init`, commit `docs/`, then install the versions above. `.gitignore` holds `node_modules`, `dist`, `.superpowers`, `.omc`, `test-results`. Scripts: `dev`, `build` (`tsc --noEmit && vite build`), `test` (`vitest run`).
- [ ] **Step 2: Write failing tests.** Angle 0 faces +z; positive angle turns toward +x.

```ts
test('circle edge counts as inside', () => expect(inZone({x:2.5,z:0}, {shape:'circle',at:{x:0,z:0},r:2.5})).toBe(true))
test('lane ignores points past its end', () => expect(inZone({x:0,z:9.1}, {shape:'lane',from:{x:0,z:0},to:{x:0,z:9},w:2.4})).toBe(false))
test('arc wraps across ±180°', () => expect(inZone({x:-0.5,z:-3}, {shape:'arc',at:{x:0,z:0},angle:Math.PI,half:Math.PI/3,r:5})).toBe(true))
test('part follows the side you attack from', () => {
  expect(partAt(boss, {x:0,z:3}, false)).toBe('horn'); expect(partAt(boss, {x:0,z:-3}, false)).toBe('tail')
  expect(partAt(boss, {x:3,z:0}, false)).toBe('shell'); expect(partAt(boss, {x:-3,z:0}, true)).toBe('weak') })
test('broken part becomes body', () => expect(partAt(bossWithoutTail, {x:0,z:-3}, false)).toBe('body'))
```

- [ ] **Step 3:** Run `npm test`. Expected: FAIL, missing exports.
- [ ] **Step 4:** Implement. Front and rear are 45° either side of the axis. In the rematch, the -x flank is the weak point while `weakHp > 0`, otherwise shell.
- [ ] **Step 5:** Run `npm test && npm run build`. Expected: PASS. Commit `feat: project setup and geometry`.

### Task 2: Damage, breaking, pickup, and adaptation

**Files:** Create `src/game/sim.ts`. Test: `tests/damage.test.ts`.

**Produces:** `newGame(): Game`, `addPlayer(g, id: string, look: Look): boolean`, `startRun(g): GameEvent[]`, `hitBoss(g, id: string, weapon: Weapon, part: HitPart): GameEvent[]`, `pickUp(g, id: string, itemId: string): boolean`, `useCharm(g, id: string): boolean`, `pickResist(g): DamageType`. Functions mutate `g`; `g.time` is the clock.

- [ ] **Step 1: Write failing tests** with these names and assertions:

```ts
test('club takes 10 from boss and part', ...)       // hp 1800→1790, tail 300→290
test('hit during cooldown does nothing', ...)       // second club hit at the same time → []
test('weapon you do not hold does nothing', ...)    // hitBoss(g,'a','lance','horn') → []
test('statue cannot hit', ...)                      // → []
test('hit from beyond weapon reach does nothing', ...) // allow 1.5 units of extra reach for lag
test('breaking the tail drops one whip', ...)       // one item, kind 'whip', pos at the boss's rear, 'break' event
test('first of two pickups wins', ...)              // true, then false
test('third item is refused', ...)                  // false
test('most-used loot type is resisted', ...)        // dealt {slash:60,blunt:50,pierce:0} → 'slash'
test('club damage never counts toward resistance', ...) // only club used, horn broken first → 'pierce'
test('no loot damage and no breaks resists blunt', ...)
test('resisted whip deals 15, club still deals 10', ...)
test('breaking weak point restores full damage for 10 s', ...) // whip deals 60, then 15 at +10.1 s
test('fifth player is refused; colors are unique', ...)
test('charm heals up to 100 and is consumed', ...)
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Whip hits also set the boss's `target` to the attacker for 4 s. Overkill counts only the health removed.
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Commit `feat: damage, loot drops, and adaptation`.

### Task 3: Falling, reviving, phases, and the split

**Files:** Create `src/game/loot.ts`; modify `src/game/sim.ts`. Test: `tests/run.test.ts`.

**Produces:** `hurt(g, id: string, attackId: number): GameEvent[]`, `step(g, dt: number, rng: Rng): GameEvent[]`, `removePlayer(g, id: string): GameEvent[]`, `toggleClaim(g, id: string, itemId: string): void`, `setReady(g, id: string, ready: boolean): void`, `settleLoot(g, rng: Rng): void`, `backToLobby(g): void`.

- [ ] **Step 1: Write failing tests:**

```ts
test('one attack hurts a player once', ...)              // same attackId twice → hp drops once; remember the last 5 attacks
test('teammate within 1.8 for 3 s revives at 50 hp', ...)
test('leaving the circle resets revive progress', ...)
test('all statues ends the run as a loss', ...)
test('solo player revives automatically once per fight', ...) // 2 s after falling; second fall → result
test('last standing player leaving ends the run', ...)   // Review Focus 1
test('beating fight one opens a 45 s split with a charm', ...) // held and dropped loot pooled; statues revived
test('all ready ends the split early', ...)
test('contested item goes to exactly one claimant', ...) // rng 0 → first, rng .99 → last
test('nobody receives more than two items', ...)
test('claim after the split or with two claims is ignored', ...) // Review Focus 5
test('unclaimed items disappear', ...)
test('rematch has ×1.5 health, full parts, and resistance', ...)
test('leaving guest returns loot to the pool', ...)      // dropped at their position during a fight
test('beating the rematch wins', ...)
test('play again clears items, stats, and boss but keeps looks', ...)
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. A player may have two active claims at most. Everyone starts each fight at full health.
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Commit `feat: complete run rules`.

### Task 4: Old Crustjaw's behavior

**Files:** Create `src/game/boss.ts`; modify `src/game/sim.ts` so `step` calls it. Test: `tests/boss.test.ts`.

**Produces:** `stepBoss(g, dt: number, rng: Rng): GameEvent[]`.

- [ ] **Step 1: Write failing tests:**

```ts
test('never targets a statue', ...)
test('whip taunt overrides the target until it expires', ...)
test('sweep only when a player is behind within 5 units', ...)
test('charge ends with the boss at the lane end, inside the arena', ...)
test('no glitch slam in fight one', ...)       // 200 attacks
test('glitch slam repeats once at the same spot', ...) // two attack events, equal zones, different ids
test('waits the configured gap between attacks', ...)
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Target the nearest standing player. Turn and walk at 2 units per second between attacks; hold still during windup. Use a sweep when valid, otherwise slam 60%, charge 40%; in the rematch, slam 35%, charge 30%, glitch 35%.
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Commit `feat: boss behavior`.

### Task 5: Message validation

**Files:** Create `src/net/protocol.ts`. Test: `tests/protocol.test.ts`.

**Produces:**

```ts
type GuestMsg = { t: 'hello'; v: 1; look: Look } | { t: 'look'; look: Look } | { t: 'move'; seq: number; pos: Vec; aim: number; blocking: boolean }
  | { t: 'hit'; weapon: Weapon; part: HitPart } | { t: 'hurt'; attack: number } | { t: 'pickup' | 'claim'; item: string }
  | { t: 'charm' } | { t: 'ready'; ready: boolean }
type HostMsg = { t: 'welcome'; id: string } | { t: 'refuse'; why: 'full' | 'started' | 'version' }
  | { t: 'state'; seq: number; game: Game } | { t: 'events'; list: GameEvent[] }
parseGuestMsg(raw: unknown): GuestMsg | null
cleanLook(raw: unknown): Look
HATS = ['None','Wizard hat','Bucket','Traffic cone','Chef\'s hat','Crown']; OUTFITS = ['Tunic','Robe','Overalls','Barrel']
```

- [ ] **Step 1: Write failing tests:**

```ts
test.each([null, 'x', {}, {t:'nope'}, {t:'move',seq:1,pos:{x:NaN,z:0},aim:0,blocking:false},
  {t:'move',seq:1,pos:{x:1e9,z:0},aim:0,blocking:false}, {t:'hit',weapon:'nuke',part:'tail'}, {t:'claim',item:{}}])
  ('rejects %j', m => expect(parseGuestMsg(m)).toBeNull())
test('unknown hat and outfit become 0', () => expect(cleanLook({name:'Bo',hat:99,outfit:-1})).toEqual({name:'Bo',hat:0,outfit:0}))
test('name is trimmed to 16 characters without splitting emoji', ...)
test('blank or control-character name becomes Nobody', ...)
test('markup in a name stays literal text', ...)
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement by hand, without a schema library. Return new objects with known fields only.
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Commit `feat: validate network messages`.

### Task 6: P2P rooms and sessions

**Files:** Create `src/net/transport.ts`, `src/net/session.ts`. Test: `tests/session.test.ts`.

**Produces:**

```ts
interface Link { id: string; send(m: unknown, fast?: boolean): void; onMessage(f: (m: unknown) => void): void; onClose(f: () => void): void; close(): void }
interface Transport { host(code: string, onLink: (l: Link) => void): Promise<void>; join(code: string): Promise<Link>; close(): void }
type JoinError = 'not-found' | 'failed'                       // join rejects with { why: JoinError }
peerTransport(): Transport
localTransport(lagMs?: number): Transport                     // BroadcastChannel, used with ?local and ?lag=150
interface Session { myId: string; isHost: boolean; game(): Game; send(m: GuestMsg): void; onEvents(f: (l: GameEvent[]) => void): void;
  onEnd(f: (why: 'host-left' | 'full' | 'started' | 'version') => void): void; startRun(): void; playAgain(): void; leave(): void }
hostSession(t: Transport, code: string, look: Look, rng: Rng): Promise<Session & { tick(dt: number): void }>
joinSession(t: Transport, code: string, look: Look): Promise<Session>
newRoomCode(): string                                         // 10 characters from crypto.getRandomValues
startTicker(f: (dt: number) => void): () => void              // 20 Hz timer inside a Worker
```

- [ ] **Step 1: Write failing tests** using an in-memory transport:

```ts
test('guest look appears in host and guest state', ...)
test('fifth player is refused with full', ...)
test('joining after the start is refused with started', ...)      // Review Focus 2
test('closed link removes the player', ...)
test('guest silent for 5 s is removed; host silent for 5 s ends with host-left', ...)
test('older state and move numbers are ignored', ...)
test('garbage from a guest changes nothing and does not throw', ...)
test('only the host can start or play again', ...)                // guest calls are no-ops
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Peer ID is `cursedcart-<code>`. After the PeerJS connection opens, both sides add the fast channel with `conn.peerConnection.createDataChannel('fast', { negotiated: true, id: 100, ordered: false, maxRetransmits: 0 })`; use the reliable connection until it opens. State and moves are fast, everything else is reliable. Connection attempts fail after 12 s. The PeerJS options, including ICE servers, are one exported constant, `PEER_OPTIONS`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Commit `feat: P2P rooms`.

Clients start an attack's countdown when its event arrives, which gives every player the full warning without synchronizing clocks.

### Task 7: The cursed look

**Files:** Create `src/render/retro.ts`, `src/render/models.ts`, `src/render/scene.ts`.

**Produces:** `createScene(canvas: HTMLCanvasElement, reducedMotion: boolean): { draw(game: Game, myId: string, me: { pos: Vec; aim: number } | null, now: number): void; event(e: GameEvent, now: number): void; groundAt(clientX: number, clientY: number): Vec; screenPos(id: string): { x: number; y: number } | null }`, `hunterModel(look: Look, color: number): Group`, `bossModel(): Group` with children named `tail`, `shell`, `horn`, `weak`.

- [ ] **Step 1:** Implement the retro pass: render at 270 lines high with nearest-neighbor scaling, vertices snapped to that grid, flat shading, fog `#39406e`, 4×4 ordered dither, and 15 color steps.
- [ ] **Step 2:** Implement models from primitives, using the third mockup scene as the visual reference. Player colors: `#4a90e0`, `#e8c040`, `#58c070`, `#e05080`. Build all 6 hats and 4 outfits. Loot attaches to hands and back. Statues are gray with offset, glitched slices.
- [ ] **Step 3:** Implement the scene: fixed angled camera following the local player, a light per player, red zones that fill during the windup, orange glow on breakable parts, parts that fly off, and 100 ms smoothing for other players and the boss. The rematch scrambles textures and duplicates one leg. Reduced motion removes vertex wobble, shake, and flashes.
- [ ] **Step 4:** Add `?preview`, which shows every hat and outfit, a statue, and both boss versions without a network. Run it, take screenshots, and check that zones, parts, and all four players are readable. Run `npm run build`. Expected: PASS. Commit `feat: retro rendering and models`.

### Task 8: Controls and local hit checks

**Files:** Create `src/player.ts`. Test: `tests/player.test.ts`.

**Produces:** `createLocalPlayer(session: Session): { update(dt: number, now: number, input: Input): void; pos: Vec; aim: number; onAttack(a: Attack, now: number): void }`, `type Input = { x: number; z: number; aim: Vec; attack: boolean; dodge: boolean; q: boolean; e: boolean }`, `bindInput(el: HTMLElement, groundAt): { read(): Input; dispose(): void }`.

- [ ] **Step 1: Write failing tests** (jsdom for input):

```ts
test('outside the zone when the windup ends sends no hurt', ...)
test('150 ms late attack still gives the full windup', ...)
test('dodging as it lands sends no hurt', ...)
test('blocking teammate between you and the boss prevents hurt', ...) // teammate within 2.5 units
test('diagonal speed equals straight speed', ...)
test('cannot leave the arena; statues cannot move', ...)
test('blur clears held keys', ...)                       // Review Focus 3
test('keys typed in an input are ignored', ...)          // Review Focus 4
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Holding a shield's key blocks at half speed; releasing it bashes. The lance dashes 6 units toward the aim. Walking over dropped loot sends `pickup` when a slot is free.
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Commit `feat: controls and fair dodging`.

### Task 9: Lobby, customization, and game screens

**Files:** Create `src/ui/ui.ts`, `src/ui/style.css`, `src/main.ts`; modify `index.html`. Test: `tests/look.test.ts`.

**Produces:** `createUi(root: HTMLElement, actions: UiActions): { show(game: Game, session: Session): void; error(why: string): void }`, `loadLook(rng: Rng): Look`, `saveLook(l: Look): void`.

- [ ] **Step 1: Write failing tests:** `saved look is restored`, `corrupt or blocked storage gives a random valid look and does not throw`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL. Implement both functions with `cleanLook`, then run again. Expected: PASS.
- [ ] **Step 3:** Implement the screens:
  - **Lobby:** name box, previous and next buttons for hat and outfit, live 3D lineup, a "Copy link" button beside the visible link, and "Start hunt" for the host. Guests see "Waiting for the host to start."
  - **Fight:** boss name and health, "Resists slash" text, part status, team health and names, Q and E slots with cooldowns, and controls help for the first 10 s.
  - **Split:** item cards with claimants' names, timer, and "Ready."
  - **Result:** "Cartridge beaten" or "The cartridge keeps you," damage, revives, falls, and "Play again" for the host.
  - **Messages:** "The host left. This run is over.", "This room is full.", "This run has already started.", "Room not found. Check the link.", "Couldn't connect. A strict network might be blocking direct connections.", "Your version is out of date. Refresh the page." Each has a "Start a new room" button.
- [ ] **Step 4:** Wire `main.ts`: no hash hosts, a hash joins, the ticker drives networking and host rules, and `requestAnimationFrame` drives drawing. Buttons are real `<button>` elements with visible focus.
- [ ] **Step 5:** Play a solo run with `?local`. Run `npm test && npm run build`. Expected: PASS. Commit `feat: playable game screens`.

### Task 10: Sound and full multiplayer check

**Files:** Create `src/audio.ts`, `playwright.config.ts`, `e2e/run.spec.ts`, `README.md`; modify `src/main.ts`, `package.json`.

**Produces:** `createAudio(): { play(s: 'warn' | 'hit' | 'break' | 'fall' | 'revive'): void; muted: boolean }`, script `test:e2e`.

- [ ] **Step 1:** Implement the five sounds with Web Audio, plus a mute button. Audio starts after the first click.
- [ ] **Step 2: Write the end-to-end test** `four tabs finish a run`: open four pages in one context with `?local&lag=150&fast`, set different hats, check that every page shows all four names, start, have all four attack, claim an item, ready up, and reach the result on every page. `fast`, honored only with `local`, divides boss health by 20. Second test: `closing the host shows the host-left message`.
- [ ] **Step 3:** Run `npm run test:e2e`. Expected: 2 passed.
- [ ] **Step 4:** Check real P2P without `?local`: join from a second browser profile, finish a run, switch the host's tab away for 20 s, and confirm the guest's game continues.
- [ ] **Step 5:** Write `README.md` with run, test, and controls instructions. Run all checks. Commit `feat: sound and multiplayer checks`.
- [ ] **Step 6:** Report what remains for people: a run across two different networks, and a playtest with friends. Ask the user where to host it.
