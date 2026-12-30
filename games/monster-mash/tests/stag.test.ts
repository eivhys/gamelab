import { expect, test } from 'vitest'
import { stepBoss } from '../src/game/boss'
import { CFG, STAGES } from '../src/game/config'
import { dist, inZone } from '../src/game/geometry'
import { hitBoss, hurt, step, stepFires, swing } from '../src/game/sim'
import { treesUp } from '../src/game/terrain'
import type { Attack, Game, GameEvent } from '../src/game/types'
import { become, fight, give } from './helpers'

/** The stag at the center, facing one hunter at z = 6, with no trees. */
function stag(...ids: string[]): Game {
  const g = become(fight(...(ids.length ? ids : ['a'])), 'stag')
  for (const p of Object.values(g.players)) p.pos = { x: 0, z: 6 }
  g.trees = []
  g.boss.roars = 9
  g.boss.nextAttackAt = 0
  return g
}
const STAMPEDE = 0
const TOSS = 0.4
const HAIL = 0.6
const LEAP = 0.9
/** Runs the boss, choosing the same move every time. */
function run(g: Game, seconds: number, roll: number): GameEvent[] {
  const all: GameEvent[] = []
  for (let t = 0; t < seconds - 1e-9; t += 0.05) {
    g.time += 0.05
    all.push(...stepBoss(g, 0.05, () => roll))
  }
  return all
}
const attacks = (list: GameEvent[]): Attack[] => list.flatMap((e) => (e.e === 'attack' ? [e.attack] : []))
const windup = CFG.attacks.stampede.windup

test('the stag brings five trees, clear of where everyone starts', () => {
  const g = fight('a', 'b', 'c', 'd')
  g.run[1] = 'stag'
  g.boss.hp = 0
  step(g, 0.05, () => 0)
  for (const p of Object.values(g.players)) p.ready = true
  step(g, 0.05, () => 0)
  expect(treesUp(g)).toHaveLength(5)
  for (const t of g.trees) {
    for (const p of Object.values(g.players)) expect(dist(t.pos, p.pos)).toBeGreaterThan(2)
    expect(dist(t.pos, g.boss.pos)).toBeGreaterThan(CFG.bossBody + CFG.tree.r)
    expect(Math.hypot(t.pos.x, t.pos.z)).toBeLessThan(CFG.arena)
  }
})
test('no other monster has trees', () => expect(fight('a').trees).toEqual([]))

test('a stampede crosses the whole arena and leaves a burning trail', () => {
  const g = stag()
  const [first] = attacks(run(g, 0.1, STAMPEDE))
  expect(first.kind).toBe('stampede')
  if (first.zone.shape !== 'lane') throw new Error('expected a lane')
  expect(first.zone.to.z).toBeGreaterThan(CFG.arena - 0.5)
  expect(g.fires).toEqual([])
  run(g, windup, STAMPEDE)
  expect(g.boss.pos.z).toBeGreaterThan(CFG.arena - 0.5)
  expect(g.fires.length).toBeGreaterThan(5)
  for (const f of g.fires) expect(inZone(f.pos, first.zone)).toBe(true)
  expect(g.fires[0].until - g.time).toBeCloseTo(CFG.fire.trail, 0)
})

test('running into a tree breaks it, puts out the trail, and knocks the stag down for 4 seconds', () => {
  const g = stag()
  g.trees = [{ pos: { x: 0.5, z: 9 }, growsAt: 0 }, { pos: { x: -9, z: 0 }, growsAt: 0 }]
  // Even when it only just got up from another fall.
  g.boss.toppleReadyAt = 99
  const list = run(g, windup + 0.15, STAMPEDE)
  const [first] = attacks(list)
  if (first.zone.shape !== 'lane') throw new Error('expected a lane')
  expect(first.zone.to.z).toBeCloseTo(9)
  expect(list).toContainEqual({ e: 'topple', tree: { x: 0.5, z: 9 } })
  expect(g.boss.toppledUntil - g.time).toBeCloseTo(4, 0)
  expect(treesUp(g)).toHaveLength(1)
  expect(g.fires).toEqual([])
  expect(dist(g.boss.pos, { x: 0.5, z: 9 })).toBeGreaterThan(CFG.bossBody)
})

test('a broken tree no longer stops it', () => {
  const g = stag()
  g.trees = [{ pos: { x: 0, z: 9 }, growsAt: null }, { pos: { x: -9, z: 0 }, growsAt: 0 }]
  const list = run(g, windup + 0.15, STAMPEDE)
  expect(list.some((e) => e.e === 'topple')).toBe(false)
})

test('new trees grow once the last one breaks', () => {
  const g = stag()
  g.trees = [{ pos: { x: 0, z: 9 }, growsAt: 0 }]
  run(g, windup + 0.15, STAMPEDE)
  expect(treesUp(g)).toEqual([])
  g.time += CFG.tree.regrow
  expect(treesUp(g)).toHaveLength(5)
})

test('in a rage it stampedes twice, even if a tree stops the first one', () => {
  const g = stag()
  g.boss.enragedUntil = 99
  const two = attacks(run(g, 4, STAMPEDE)).filter((a) => !a.finisher).slice(0, 3)
  expect(two.map((a) => [a.kind, !!a.echo])).toEqual([['stampede', false], ['stampede', true], ['stampede', false]])

  const h = stag()
  h.boss.enragedUntil = 99
  h.trees = [{ pos: { x: 0, z: 9 }, growsAt: 0 }, { pos: { x: -9, z: 0 }, growsAt: 0 }]
  const list = attacks(run(h, windup + 4 + 1.5, STAMPEDE)).filter((a) => !a.finisher)
  expect(list.map((a) => [a.kind, !!a.echo])).toEqual([['stampede', false], ['stampede', true]])
})

test('the antler toss covers its front, but not its sides', () => {
  const g = stag()
  g.players.a.pos = { x: 0, z: 3 }
  const [toss] = attacks(run(g, 0.1, TOSS))
  expect(toss.kind).toBe('toss')
  expect(inZone({ x: 0, z: 4 }, toss.zone)).toBe(true)
  expect(inZone({ x: 4, z: -0.5 }, toss.zone)).toBe(false)
  expect(hurt(g, 'a', toss.id)).toMatchObject([{ e: 'stun', kind: 'down' }])
})

test('emberfall leaves small fires where the branches land', () => {
  const g = stag()
  const falls = attacks(run(g, 0.1, HAIL))
  expect(falls[0].kind).toBe('hail')
  expect(g.fires.length).toBeGreaterThan(0)
  for (const f of g.fires) expect(f.from).toBeCloseTo(g.time + CFG.attacks.hail.windup, 0)
})

test('it leaps at whoever is farthest away', () => {
  const g = stag('a', 'b')
  g.players.a.pos = { x: 0, z: 3 }
  g.players.a.threat = 500
  g.players.b.pos = { x: 9, z: 0 }
  const [leap] = attacks(run(g, 0.1, LEAP))
  expect(leap).toMatchObject({ kind: 'dive', zone: { at: { x: 9, z: 0 } } })
})

test('it circles its prey instead of standing still, and walks around trees', () => {
  const g = stag()
  g.boss.nextAttackAt = 99
  g.players.a.pos = { x: 0, z: 2.5 }
  let moved = 0
  for (let i = 0; i < 40; i++) {
    const before = g.boss.pos
    run(g, 0.05, 0)
    moved += dist(before, g.boss.pos)
  }
  expect(moved).toBeGreaterThan(3)

  const h = stag()
  h.boss.nextAttackAt = 99
  h.boss.pos = { x: 0, z: -6 }
  h.trees = [{ pos: { x: 0, z: 0 }, growsAt: 0 }]
  for (let i = 0; i < 100; i++) {
    run(h, 0.05, 0)
    expect(dist(h.boss.pos, { x: 0, z: 0 })).toBeGreaterThan(CFG.bossBody + CFG.tree.r - 0.01)
  }
  expect(dist(h.boss.pos, h.players.a.pos)).toBeLessThan(4)
})

const burn = (g: Game, seconds: number) => {
  const all: GameEvent[] = []
  for (let t = 0; t < seconds - 1e-9; t += 0.05) {
    g.time += 0.05
    all.push(...stepFires(g))
  }
  return all
}

test('fire burns hunters in it twice a second, no matter how many flames overlap', () => {
  const g = stag('a', 'b')
  g.players.b.pos = { x: 9, z: 0 }
  g.fires = [0, 1].map((id) => ({ id, pos: { x: 0, z: 6 }, r: 1, from: 0, until: 99 }))
  expect(burn(g, 1).filter((e) => e.e === 'burn')).toHaveLength(2)
  expect(g.players.a.hp).toBe(CFG.hp - 2 * CFG.fire.damage)
  expect(g.players.b.hp).toBe(CFG.hp)
  g.players.a.hp = 1
  expect(burn(g, 0.6)).toContainEqual({ e: 'fall', id: 'a' })
})

test('fire waits for the branch to land, and burns out', () => {
  const g = stag()
  g.fires = [{ id: 1, pos: { x: 0, z: 6 }, r: 1, from: g.time + 1, until: g.time + 2 }]
  burn(g, 0.9)
  expect(g.players.a.hp).toBe(CFG.hp)
  g.players.a.pos = { x: 9, z: 0 }
  burn(g, 1.2)
  expect(g.fires).toEqual([])
})

test('fire spares hunters who were just knocked down', () => {
  const g = stag()
  g.fires = [{ id: 1, pos: { x: 0, z: 6 }, r: 1, from: 0, until: 99 }]
  g.players.a.stun = { kind: 'down', until: g.time + 1 }
  burn(g, 1.5)
  expect(g.players.a.hp).toBe(CFG.hp)
})

test('knocking the stag over stops branches that are still in the air', () => {
  const g = stag()
  run(g, 0.1, HAIL)
  g.players.a.pos = { x: 0, z: 3 }
  g.boss.parts.horn = 1
  hitBoss(g, 'a', 'longsword', 'horn')
  expect(g.fires).toEqual([])
})

test('the cloak leaves fire behind that burns monsters and spares hunters', () => {
  const g = stag('a', 'b')
  g.boss.toppledUntil = 99
  g.players.a.pos = g.players.b.pos = { x: 0, z: 1.8 }
  const cloak = give(g, 'a', 'cloak')
  expect(swing(g, 'a', 'cloak', cloak)).toContainEqual({ e: 'swing', by: 'a', weapon: 'cloak' })
  const before = g.boss.hp
  const list = burn(g, 1)
  expect(g.boss.hp).toBeCloseTo(before - 2 * CFG.weapons.cloak.damage)
  expect(list.filter((e) => e.e === 'hit' && e.weapon === 'cloak')).toHaveLength(2)
  expect(g.dealt.blunt).toBeGreaterThan(0)
  expect([g.players.a.hp, g.players.b.hp]).toEqual([CFG.hp, CFG.hp])
  burn(g, CFG.cloak.time + CFG.cloak.burn)
  expect(g.fires).toEqual([])
})

test('the cloak has a cooldown, and cannot be used without one or as a sword', () => {
  const g = stag()
  swing(g, 'a', 'cloak', 'nope')
  expect(burn(g, 0.3)).toEqual([])
  expect(g.fires).toEqual([])
  const cloak = give(g, 'a', 'cloak')
  swing(g, 'a', 'cloak', cloak)
  const until = g.players.a.cloakUntil
  g.time += CFG.cloak.time + 0.5
  swing(g, 'a', 'cloak', cloak)
  expect(g.players.a.cloakUntil).toBe(until)
  expect(hitBoss(g, 'a', 'cloak', 'body', [], cloak)).toEqual([])
})

test('a full draw of the bow hits much harder than a snap shot', () => {
  const shoot = (draw?: number) => {
    const g = stag()
    give(g, 'a', 'bow')
    const e = hitBoss(g, 'a', 'bow', 'horn', [], undefined, draw)[0]
    return e.e === 'hit' ? e.amount : 0
  }
  expect(shoot(1)).toBe(CFG.weapons.bow.damage)
  expect(shoot(0)).toBeCloseTo(CFG.weapons.bow.damage * CFG.bow.snap)
  expect(shoot(undefined)).toBe(shoot(0))
  expect(shoot(50)).toBe(shoot(1))
})

test('the hooves stomp everything where you land', () => {
  const g = stag()
  g.players.a.pos = { x: 0, z: 3 }
  give(g, 'a', 'hooves')
  expect(hitBoss(g, 'a', 'hooves', 'tail')[0]).toMatchObject({ e: 'hit', weapon: 'hooves', amount: CFG.weapons.hooves.damage })
})

test('its attacks hit harder in a later fight', () => {
  const at = (stage: number) => {
    const g = stag()
    g.stage = stage
    return attacks(run(g, 0.1, STAMPEDE))[0].damage
  }
  expect(at(1)).toBe(Math.round(CFG.attacks.stampede.damage * STAGES[1].damage))
  expect(at(2)).toBeGreaterThan(at(1))
})

test('a cursed cloak burns 40% harder', () => {
  const g = stag('a')
  g.boss.toppledUntil = 99
  g.players.a.pos = { x: 0, z: 1.8 }
  const cloak = give(g, 'a', 'cloak')
  g.items[cloak].cursed = true
  swing(g, 'a', 'cloak', cloak)
  const before = g.boss.hp
  burn(g, 1)
  expect(g.boss.hp).toBeCloseTo(before - 2 * CFG.weapons.cloak.damage * CFG.cursedLoot.damage)
})
