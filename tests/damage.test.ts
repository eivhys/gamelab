import { expect, test } from 'vitest'
import { addPlayer, hitBoss, newGame, pickResist, pickUp, useCharm } from '../src/game/sim'
import { behindBoss, drop, far, fight, give, look } from './helpers'

test('greatsword takes 24 from the boss and 48 from the tail', () => {
  const g = fight('a')
  hitBoss(g, 'a', 'greatsword', 'tail')
  expect(g.boss.hp).toBe(1776)
  expect(g.boss.parts.tail).toBe(252)
  expect(g.players.a.stats.damage).toBe(24)
})

test('hit during cooldown does nothing', () => {
  const g = fight('a')
  hitBoss(g, 'a', 'greatsword', 'tail')
  expect(hitBoss(g, 'a', 'greatsword', 'tail')).toEqual([])
  expect(g.boss.hp).toBe(1776)
})

test('a hit up to 0.1 s early still counts', () => {
  const g = fight('a')
  hitBoss(g, 'a', 'greatsword', 'tail')
  g.time += 1.05
  expect(hitBoss(g, 'a', 'greatsword', 'tail')).toEqual([])
  g.time += 0.07
  expect(hitBoss(g, 'a', 'greatsword', 'tail')).not.toEqual([])
})

test('weapon you do not hold does nothing', () => {
  const g = fight('a')
  expect(hitBoss(g, 'a', 'lance', 'horn')).toEqual([])
  expect(g.boss.hp).toBe(1800)
})

test('statue cannot hit', () => {
  const g = fight('a', 'b')
  g.players.a.statue = true
  expect(hitBoss(g, 'a', 'greatsword', 'horn')).toEqual([])
})

test('the greatsword reaches farther than other weapons, but not past its own reach', () => {
  const g = fight('a')
  g.players.a.pos = { x: 0, z: 5.8 }
  expect(hitBoss(g, 'a', 'greatsword', 'horn')).not.toEqual([])
  g.time += 2
  g.players.a.pos = { x: 0, z: 6 }
  expect(hitBoss(g, 'a', 'greatsword', 'horn')).toEqual([])
})

test('breaking the tail drops one whip', () => {
  const g = fight('a')
  g.boss.parts.tail = 10
  const events = hitBoss(g, 'a', 'greatsword', 'tail')
  expect(events).toContainEqual({ e: 'break', part: 'tail' })
  const items = Object.values(g.items)
  expect(items.map((i) => i.kind)).toEqual(['whip'])
  expect(items[0].pos!.z).toBeCloseTo(behindBoss(g).z)
  expect(g.firstBroken).toBe('tail')
  g.time += 1
  hitBoss(g, 'a', 'greatsword', 'tail')
  expect(Object.values(g.items)).toHaveLength(1)
})

test('first of two pickups wins', () => {
  const g = fight('a', 'b')
  const item = drop(g, 'whip', { x: 0, z: 3 })
  expect(pickUp(g, 'a', item)).toBe(true)
  expect(pickUp(g, 'b', item)).toBe(false)
})

test('pickup from across the arena is refused', () => {
  const g = fight('a')
  g.players.a.pos = far
  expect(pickUp(g, 'a', drop(g, 'whip', { x: 0, z: 0 }))).toBe(false)
})

test('third item is refused', () => {
  const g = fight('a')
  give(g, 'a', 'whip')
  give(g, 'a', 'lance')
  expect(pickUp(g, 'a', drop(g, 'shield', { x: 0, z: 3 }))).toBe(false)
})

test('most-used loot type is resisted', () => {
  const g = fight('a')
  g.dealt = { slash: 60, blunt: 50, pierce: 0 }
  expect(pickResist(g)).toBe('slash')
})

test('starting weapon damage never counts toward resistance', () => {
  const g = fight('a')
  g.boss.parts.horn = 10
  hitBoss(g, 'a', 'greatsword', 'horn')
  expect(g.dealt).toEqual({ slash: 0, blunt: 0, pierce: 0 })
  expect(pickResist(g)).toBe('pierce')
})

test('no loot damage and no breaks resists blunt', () => expect(pickResist(fight('a'))).toBe('blunt'))

test('resisted whip deals 15, starting weapon still deals 24', () => {
  const g = fight('a')
  give(g, 'a', 'whip')
  g.boss.resist = 'slash'
  expect(hitBoss(g, 'a', 'whip', 'horn')).toContainEqual(expect.objectContaining({ e: 'hit', part: 'horn', amount: 15, resisted: true }))
  expect(hitBoss(g, 'a', 'greatsword', 'horn')).toContainEqual(expect.objectContaining({ e: 'hit', part: 'horn', amount: 24, resisted: false }))
})

test('breaking weak point restores full damage for 10 s', () => {
  const g = fight('a')
  give(g, 'a', 'whip')
  g.phase = 'rematch'
  g.boss.resist = 'slash'
  g.boss.weakHp = 10
  g.players.a.pos = { x: -3, z: 0 }
  expect(hitBoss(g, 'a', 'greatsword', 'weak')).toContainEqual({ e: 'break', part: 'weak' })
  g.time += 9.9
  let hp = g.boss.hp
  hitBoss(g, 'a', 'whip', 'horn')
  expect(hp - g.boss.hp).toBe(60)
  g.time += 4.1
  hp = g.boss.hp
  hitBoss(g, 'a', 'whip', 'horn')
  expect(hp - g.boss.hp).toBe(15)
})

test('whip pulls the boss toward its user', () => {
  const g = fight('a', 'b')
  give(g, 'b', 'whip')
  hitBoss(g, 'b', 'whip', 'horn')
  expect(g.boss.target).toBe('b')
  expect(g.boss.targetUntil).toBe(g.time + 4)
})

test('damage beyond remaining health is not counted', () => {
  const g = fight('a')
  g.boss.hp = 4
  hitBoss(g, 'a', 'greatsword', 'body')
  expect(g.boss.hp).toBe(0)
  expect(g.players.a.stats.damage).toBe(4)
})

test('fifth player is refused; colors are unique', () => {
  const g = newGame()
  for (const id of ['a', 'b', 'c', 'd']) expect(addPlayer(g, id, look)).toBe(true)
  expect(addPlayer(g, 'e', look)).toBe(false)
  expect(new Set(Object.values(g.players).map((p) => p.color)).size).toBe(4)
})

test('a freed color is reused', () => {
  const g = newGame()
  for (const id of ['a', 'b', 'c']) addPlayer(g, id, look)
  delete g.players.b
  addPlayer(g, 'd', look)
  expect(g.players.d.color).toBe(1)
})

test('charm heals up to 100 and is consumed', () => {
  const g = fight('a')
  give(g, 'a', 'charm')
  g.players.a.hp = 70
  expect(useCharm(g, 'a')).toEqual([{ e: 'heal', by: 'a', weapon: 'charm', ids: ['a'] }])
  expect(g.players.a.hp).toBe(100)
  expect(g.players.a.items).toEqual([])
  expect(useCharm(g, 'a')).toEqual([])
})

test('loot broken off at the arena edge lands where players can reach it', () => {
  const g = fight('a')
  g.boss.pos = { x: 0, z: -12 }
  g.players.a.pos = { x: 0, z: -10 }
  g.boss.parts.tail = 10
  hitBoss(g, 'a', 'greatsword', 'tail')
  const { pos } = Object.values(g.items)[0]
  expect(Math.hypot(pos!.x, pos!.z)).toBeLessThanOrEqual(12)
})
