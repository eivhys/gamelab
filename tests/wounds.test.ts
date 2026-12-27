import { expect, test } from 'vitest'
import { stepBoss } from '../src/game/boss'
import { CFG } from '../src/game/config'
import { angleTo, partAt, turn } from '../src/game/geometry'
import { hitBoss, hurt } from '../src/game/sim'
import type { Game, HitPart, Weapon } from '../src/game/types'
import { fight, give } from './helpers'

/** Hits once, long enough after the last hit, and returns the damage and events. */
function strike(g: Game, weapon: Weapon, part: HitPart) {
  g.time += 0.5
  const hp = g.boss.hp
  const events = hitBoss(g, 'a', weapon, part)
  return { damage: hp - g.boss.hp, events }
}
function tearOpen(g: Game, part: 'horn' | 'shell' | 'tail') {
  g.boss.wounds[part].tear = g.boss.tearAt - 1
  return strike(g, 'longsword', part)
}

test('focusing one spot tears it open, and the right weapon type does it twice as fast', () => {
  const hits = (part: 'horn' | 'tail') => {
    const g = fight('a')
    g.boss.parts = { tail: 999, shell: 999, horn: 999 }
    let n = 1
    while (n < 50 && !strike(g, 'longsword', part).events.some((e) => e.e === 'wound' && e.state === 'open')) n++
    return n
  }
  expect(hits('horn')).toBe(12)
  expect(hits('tail')).toBe(6)
})

test('more hunters need more damage to tear a wound', () => expect(fight('a', 'b').boss.tearAt).toBeGreaterThan(fight('a').boss.tearAt))

test('an open wound takes 60% more damage, but other spots do not', () => {
  const g = fight('a')
  tearOpen(g, 'horn')
  const hit = strike(g, 'longsword', 'horn')
  expect(hit.damage).toBeCloseTo(16)
  expect(hit.events[0]).toMatchObject({ e: 'hit', wound: 'open' })
  expect(strike(g, 'longsword', 'shell').damage).toBe(10)
})

test('a closed wound leaves a tough spot for a while, so you have to move', () => {
  const g = fight('a')
  tearOpen(g, 'horn')
  g.time += CFG.wound.open
  const hit = strike(g, 'longsword', 'horn')
  expect(hit.damage).toBeCloseTo(7)
  expect(hit.events[0]).toMatchObject({ wound: 'tough' })
  expect(g.boss.wounds.horn.tear).toBe(0)
  g.time += CFG.wound.tough
  expect(strike(g, 'longsword', 'horn').damage).toBe(10)
  expect(g.boss.wounds.horn.tear).toBe(10)
})

test('loot bursts a wound: big damage, the wound closes, and the boss falls over', () => {
  const g = fight('a')
  give(g, 'a', 'lance')
  tearOpen(g, 'horn')
  const { damage, events } = strike(g, 'lance', 'horn')
  expect(damage).toBe(200)
  expect(events).toContainEqual({ e: 'wound', by: 'a', part: 'horn', state: 'burst' })
  expect(events).toContainEqual({ e: 'topple' })
  expect(strike(g, 'longsword', 'horn').damage).toBeCloseTo(7)
})

test('breaking a part knocks the boss over, and breaking the weak point does not', () => {
  const g = fight('a')
  g.boss.parts.horn = 1
  expect(strike(g, 'longsword', 'horn').events).toContainEqual({ e: 'topple' })
  const h = fight('a')
  h.boss.weakHp = 1
  expect(strike(h, 'longsword', 'weak').events).not.toContainEqual({ e: 'topple' })
})

test('a toppled boss lies still and its attack is called off', () => {
  const g = fight('a')
  g.boss.nextAttackAt = 0
  stepBoss(g, 0.05, () => 0)
  const { id } = g.boss.attack!
  g.boss.parts.horn = 1
  strike(g, 'longsword', 'horn')
  expect(g.boss.attack).toBeNull()
  hurt(g, 'a', id)
  expect(g.players.a.hp).toBe(100)
  g.players.a.pos = { x: 8, z: 0 }
  const before = { ...g.boss.pos, angle: g.boss.angle }
  const events = []
  for (let t = 0; t < CFG.wound.topple - 0.1; t += 0.05) {
    g.time += 0.05
    events.push(...stepBoss(g, 0.05, () => 0))
  }
  expect(events).toEqual([])
  expect({ ...g.boss.pos, angle: g.boss.angle }).toEqual(before)
  g.time += 1.5
  expect(stepBoss(g, 0.05, () => 0)[0]).toMatchObject({ e: 'attack' })
})

test('the boss cannot be toppled again right away', () => {
  const g = fight('a')
  give(g, 'a', 'lance')
  g.boss.parts.horn = 1
  strike(g, 'longsword', 'horn')
  tearOpen(g, 'shell')
  expect(strike(g, 'lance', 'shell').events.map((e) => e.e)).not.toContain('topple')
})

test('broken horns and shells can still be wounded, but a severed tail is gone', () => {
  const g = fight('a')
  g.boss.parts = { tail: 0, shell: 0, horn: 0 }
  expect(partAt(g.boss, { x: 0, z: 3 }, false)).toBe('horn')
  expect(partAt(g.boss, { x: 0, z: -3 }, false)).toBe('body')
  expect(tearOpen(g, 'horn').events).toContainEqual({ e: 'wound', by: 'a', part: 'horn', state: 'open' })
  expect(strike(g, 'longsword', 'tail').events[0]).toMatchObject({ part: 'body', wound: null, strong: false })
})

test('a hunter running circles around the boss gets to its side', () => {
  const g = fight('a')
  g.boss.nextAttackAt = Infinity
  let widest = 0
  for (let t = 0; t < 4; t += 0.05) {
    const a = (t * CFG.walk) / 2.8
    g.players.a.pos = { x: g.boss.pos.x + Math.sin(a) * 2.8, z: g.boss.pos.z + Math.cos(a) * 2.8 }
    g.time += 0.05
    stepBoss(g, 0.05, () => 0)
    widest = Math.max(widest, Math.abs(turn(angleTo(g.boss.pos, g.players.a.pos), g.boss.angle)))
  }
  expect(widest).toBeGreaterThan(Math.PI / 3)
})
