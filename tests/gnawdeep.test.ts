import { expect, test } from 'vitest'
import { stepBoss } from '../src/game/boss'
import { CFG } from '../src/game/config'
import { ahead, dist, struck } from '../src/game/geometry'
import { hitBoss, hurt, movePlayer, startFight, step, stepFires, swing } from '../src/game/sim'
import { SHROOMS, arenaOf, covered, treesUp } from '../src/game/terrain'
import type { Attack, Game, GameEvent } from '../src/game/types'
import { become, fight, give } from './helpers'

/** The Gnawdeep at the center, facing hunters at z = 6. */
function deep(...ids: string[]): Game {
  const g = become(fight(...(ids.length ? ids : ['a'])), 'gnawdeep')
  for (const p of Object.values(g.players)) p.pos = { x: 0, z: 6 }
  g.boss.roars = 9
  g.boss.nextAttackAt = 0
  return g
}
const BURROW = 0
const RAMPAGE = 0.5
const CAVEIN = 0.7
const ROAR = 0.95
function run(g: Game, seconds: number, roll: number): GameEvent[] {
  const all: GameEvent[] = []
  for (let t = 0; t < seconds - 1e-9; t += 0.05) {
    g.time += 0.05
    all.push(...stepBoss(g, 0.05, () => roll))
  }
  return all
}
const attacks = (list: GameEvent[]): Attack[] => list.flatMap((e) => (e.e === 'attack' ? [e.attack] : []))
const rock = (g: Game, x: number, z: number) => g.trees.push({ pos: { x, z }, growsAt: 0, rock: true })
/** Drops everyone into the cave. */
function fall(g: Game): GameEvent[] {
  g.boss.hp = g.boss.maxHp * 0.69
  g.boss.nextAttackAt = 1e9
  const all: GameEvent[] = []
  for (let t = 0; t < CFG.cave.fall + 0.1; t += 0.05) all.push(...step(g, 0.05, () => 0))
  return all
}

test('at 70% health the ground gives way, and everything lands in a smaller cave', () => {
  const g = deep('a', 'b')
  g.players.a.pos = { x: 11, z: 0 }
  Object.assign(g.players.b, { pos: { x: -11, z: 0 }, statue: true })
  g.items.x = { id: 'x', kind: 'charm', pos: { x: 0, z: 11 }, claims: [] }
  g.boss.pos = { x: 0, z: -11 }
  const hp = g.players.a.hp
  expect(arenaOf(g)).toBe(CFG.arena)
  const events = fall(g)
  expect(events.filter((e) => e.e === 'collapse')).toHaveLength(1)
  expect(arenaOf(g)).toBe(CFG.cave.r)
  expect(CFG.cave.r).toBeLessThan(CFG.arena * 0.65)
  for (const at of [g.players.b.pos, g.items.x.pos!, g.boss.pos]) expect(Math.hypot(at.x, at.z)).toBeLessThanOrEqual(CFG.cave.r + 1e-6)
  movePlayer(g, 'a', { x: 11, z: 0 }, 0, false)
  expect(g.players.a.pos.x).toBeCloseTo(CFG.cave.r)
  expect(g.players.a.hp).toBe(hp)
})

test('nothing it started before the fall can land, and it waits for everyone to get up', () => {
  const g = deep()
  const [attack] = attacks(run(g, 0.1, RAMPAGE))
  g.boss.hp = g.boss.maxHp * 0.69
  step(g, 0.05, () => RAMPAGE)
  expect(g.boss.attack).toBe(null)
  expect(hurt(g, 'a', attack.id)).toEqual([])
  const during: GameEvent[] = []
  for (let t = 0; t < CFG.cave.fall - 0.1; t += 0.05) during.push(...step(g, 0.05, () => RAMPAGE))
  expect(attacks(during)).toEqual([])
})

test('a topple finishes before the ground gives way', () => {
  const g = deep()
  g.boss.hp = g.boss.maxHp * 0.69
  g.boss.toppledUntil = g.time + 1
  expect(step(g, 0.05, () => 0).some((e) => e.e === 'collapse')).toBe(false)
  g.time += 1
  expect(step(g, 0.05, () => 0).some((e) => e.e === 'collapse')).toBe(true)
})

test('only the Gnawdeep breaks the ground, and the next fight is back in the marsh', () => {
  const g = deep()
  fall(g)
  startFight(g, 3, null)
  expect(arenaOf(g)).toBe(CFG.arena)
  g.boss.hp = g.boss.maxHp * 0.5
  expect(step(g, 0.05, () => 0).some((e) => e.e === 'collapse')).toBe(false)
})

test('it goes for the loudest hunter, not the closest or the one who hurt it most', () => {
  const g = deep('quiet', 'loud')
  g.players.quiet.pos = { x: 0, z: 3 }
  g.players.quiet.threat = 9999
  g.players.loud.pos = { x: 6, z: 0 }
  for (let i = 0; i < 3; i++) swing(g, 'loud', 'longsword')
  run(g, 0.1, RAMPAGE)
  expect(g.boss.target).toBe('loud')
})

test('moving makes noise, standing still lets it fade', () => {
  const g = deep()
  const { a } = g.players
  movePlayer(g, 'a', { x: 0, z: 7 }, 0, false)
  const walked = a.noise
  expect(walked).toBeGreaterThan(0)
  g.boss.nextAttackAt = 1e9
  for (let i = 0; i < 80; i++) step(g, 0.05, () => 0)
  expect(a.noise).toBeLessThan(walked / 3)
})

test('burrowing hides it, follows its prey, and ends in a burst right below', () => {
  const g = deep()
  expect(run(g, 0.05, BURROW).map((e) => e.e)).toEqual(['dig'])
  expect(g.boss.under).not.toBe(null)
  expect(struck(g.boss, { x: 0, z: 2 }, Math.PI, 5, 3)).toBe(null)
  g.players.a.pos = ahead(g.boss.pos, 0, 2)
  expect(hitBoss(g, 'a', 'longsword', 'horn')).toEqual([])
  g.players.a.pos = { x: 5, z: 3 }
  let burst: Attack | undefined
  for (let t = 0; t < CFG.burrow.time + 0.1 && !burst; t += 0.05) [burst] = attacks(run(g, 0.05, BURROW))
  if (!burst) throw new Error('expected a burst')
  expect(burst.kind).toBe('burrow')
  if (burst.zone.shape !== 'circle') throw new Error('expected a circle')
  expect(dist(burst.zone.at, g.players.a.pos)).toBeLessThan(0.5)
  expect(g.boss.under).not.toBe(null)
  rock(g, burst.zone.at.x + 1, burst.zone.at.z)
  g.boss.chain = 0
  run(g, burst.windup, BURROW)
  expect(g.boss.under).toBe(null)
  expect(g.trees).toEqual([])
  expect(hurt(g, 'a', burst.id)[0]).toMatchObject({ e: 'stun', kind: 'down' })
})

test('ghost fire cannot reach it underground', () => {
  const g = deep()
  run(g, 0.05, BURROW)
  g.fires.push({ id: 1, pos: { ...g.boss.pos }, r: 2, from: 0, until: 99, by: 'a' })
  expect(stepFires(g)).toEqual([])
})

test('a rampage bounces off the walls', () => {
  const g = deep()
  g.players.a.pos = { x: 3, z: 6 }
  const lanes = attacks(run(g, CFG.attacks.rampage.windup + 2.5 * CFG.attacks.rampage.repeat, RAMPAGE))
  expect(lanes.map((a) => a.kind)).toEqual(['rampage', 'rampage', 'rampage'])
  lanes.reduce((a, b) => {
    if (a.zone.shape !== 'lane' || b.zone.shape !== 'lane') throw new Error('expected lanes')
    expect(Math.hypot(a.zone.to.x, a.zone.to.z)).toBeGreaterThan(CFG.arena - 0.6)
    expect(b.zone.from).toEqual(a.zone.to)
    expect(dist(b.zone.from, b.zone.to)).toBeGreaterThan(4)
    return b
  })
})

test('a boulder stops a rampage, breaks, and knocks it down', () => {
  const g = deep()
  rock(g, 0, 5)
  const events = run(g, CFG.attacks.rampage.windup + 0.2, RAMPAGE)
  expect(events).toContainEqual({ e: 'topple', tree: { x: 0, z: 5 }, rock: true })
  expect(g.trees).toEqual([])
  expect(g.boss.toppledUntil).toBeGreaterThan(g.time + 3)
  expect(g.boss.chain).toBe(0)
})

test('a cave-in leaves a few boulders, but never too many', () => {
  const g = deep()
  g.caveAt = 0
  g.time = 1
  let n = 0
  for (let t = 0; t < 40; t += 0.05) {
    g.time += 0.05
    // Lots of different rolls, but always a cave-in.
    if (g.boss.hail === null && !g.boss.attack) g.boss.nextAttackAt = 0
    const choosing = !g.boss.hail && !g.boss.attack
    stepBoss(g, 0.05, () => (choosing && !g.boss.hail ? CAVEIN : (n = (n + 0.377) % 1)))
  }
  expect(treesUp(g).length).toBeGreaterThan(1)
  expect(treesUp(g).length).toBeLessThanOrEqual(CFG.rock.max)
  for (const t of g.trees) expect(Math.hypot(t.pos.x, t.pos.z)).toBeLessThan(CFG.cave.r)
})

test('its roar fills most of the cave, but not the space behind a boulder', () => {
  const g = deep()
  g.caveAt = 0
  const [roar] = attacks(run(g, 0.1, ROAR))
  expect(roar).toMatchObject({ kind: 'roar', damage: 0, zone: { shape: 'circle' } })
  expect(roar.zone.shape === 'circle' && roar.zone.r).toBeGreaterThan(CFG.cave.r)
  rock(g, 0, 3)
  expect(covered(g, { x: 0, z: 6 })).toBe(true)
  expect(covered(g, { x: 0, z: 1.8 })).toBe(false)
  expect(covered(g, { x: 5, z: 3 })).toBe(false)
})

test('hitting a mushroom lights up the cave for a while', () => {
  const g = deep()
  g.players.a.pos = ahead(SHROOMS[0], Math.atan2(-SHROOMS[0].x, -SHROOMS[0].z), 1)
  expect(swing(g, 'a', 'longsword').some((e) => e.e === 'glow')).toBe(false)
  g.caveAt = 0
  expect(swing(g, 'a', 'longsword')).toContainEqual({ e: 'glow', pos: SHROOMS[0] })
  expect(g.glowUntil).toBeGreaterThan(g.time + 3)
  g.players.a.pos = { x: 0, z: 0 }
  expect(swing(g, 'a', 'longsword').some((e) => e.e === 'glow')).toBe(false)
})

test('an echo skull draws any monster away from the hunters', () => {
  for (const kind of ['crustjaw', 'gnawdeep', 'tollkeeper'] as const) {
    const g = become(fight('a'), kind)
    g.boss.nextAttackAt = 1e9
    const skull = give(g, 'a', 'skull')
    g.players.a.pos = { x: 8, z: 0 }
    expect(swing(g, 'a', 'skull', skull)[0]).toMatchObject({ e: 'swing', weapon: 'skull' })
    expect(swing(g, 'a', 'skull', skull)).toEqual([])
    g.players.a.pos = { x: -8, z: 0 }
    run(g, 1, 0)
    expect(g.boss.pos.x).toBeGreaterThan(0.5)
    g.time += CFG.skull.time
    run(g, 2, 0)
    expect(g.boss.target).toBe('a')
  }
})

test('a boulder plate leaves one boulder as cover, for a while', () => {
  const g = become(fight('a'), 'tollkeeper')
  g.players.a.pos = { x: 0, z: 9 }
  g.players.a.aim = Math.PI
  const plate = give(g, 'a', 'plate')
  swing(g, 'a', 'plate', plate)
  swing(g, 'a', 'plate', plate)
  g.time += 0.5
  expect(treesUp(g)).toHaveLength(1)
  expect(dist(treesUp(g)[0].pos, g.boss.pos)).toBeGreaterThan(CFG.bossBody)
  expect(covered(g, g.players.a.pos)).toBe(true)
  g.time += CFG.rock.stay
  expect(treesUp(g)).toEqual([])
})

test('nothing hurts a hunter who is digging, not even fire', () => {
  const g = deep()
  const [attack] = attacks(run(g, 0.1, RAMPAGE))
  swing(g, 'a', 'claws', give(g, 'a', 'claws'))
  g.fires.push({ id: 1, pos: { ...g.players.a.pos }, r: 2, from: 0, until: 99 })
  expect(hurt(g, 'a', attack.id)).toEqual([])
  expect(stepFires(g)).toEqual([])
  g.time += CFG.claws.time + 0.2
  expect(stepFires(g)[0]).toMatchObject({ e: 'burn' })
})
