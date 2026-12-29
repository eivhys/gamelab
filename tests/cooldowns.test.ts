import { expect, test } from 'vitest'
import { closeCall, hitBoss, hurt } from '../src/game/sim'
import type { Attack, Game } from '../src/game/types'
import { fight, give } from './helpers'

const slam: Attack = { id: 7, kind: 'slam', zone: { shape: 'circle', at: { x: 0, z: 3 }, r: 2.5 }, windup: 1.3, damage: 35 }
function warn(g: Game) {
  g.boss.attack = slam
  g.boss.recent = [slam]
}

test('two lances have separate cooldowns', () => {
  const g = fight('a')
  give(g, 'a', 'lance')
  give(g, 'a', 'lance')
  expect(hitBoss(g, 'a', 'lance', 'horn')).not.toEqual([])
  g.time += 2
  expect(hitBoss(g, 'a', 'lance', 'horn')).not.toEqual([])
  expect(hitBoss(g, 'a', 'lance', 'horn')).toEqual([])
  g.time += 4
  expect(hitBoss(g, 'a', 'lance', 'horn')).not.toEqual([])
  expect(hitBoss(g, 'a', 'lance', 'horn')).toEqual([])
})

test('a close call takes 2 s off every item, once per attack', () => {
  const g = fight('a')
  const [whip, lance] = [give(g, 'a', 'whip'), give(g, 'a', 'lance')]
  hitBoss(g, 'a', 'whip', 'horn')
  hitBoss(g, 'a', 'lance', 'horn')
  warn(g)
  expect(closeCall(g, 'a', 7)).toEqual([{ e: 'risk', id: 'a', kind: 'dodge', cut: 2 }])
  expect(g.players.a.cooldowns).toMatchObject({ [whip]: 2, [lance]: 4 })
  expect(closeCall(g, 'a', 7)).toEqual([])
  expect(closeCall(g, 'a', 99)).toEqual([])
})

test('getting hit is not a close call', () => {
  const g = fight('a')
  give(g, 'a', 'lance')
  hitBoss(g, 'a', 'lance', 'horn')
  warn(g)
  hurt(g, 'a', 7)
  expect(closeCall(g, 'a', 7)).toEqual([])
})

test('hitting from inside a red zone recharges loot by the weapon swing time', () => {
  const g = fight('a')
  const lance = give(g, 'a', 'lance')
  hitBoss(g, 'a', 'lance', 'horn')
  warn(g)
  expect(hitBoss(g, 'a', 'longsword', 'horn')).toContainEqual({ e: 'risk', id: 'a', kind: 'greed', cut: 0.5 })
  expect(g.players.a.cooldowns[lance]).toBe(5.5)
})

test('hitting from outside the zone, or with loot, recharges nothing', () => {
  const g = fight('a')
  const lance = give(g, 'a', 'lance')
  give(g, 'a', 'whip')
  hitBoss(g, 'a', 'lance', 'horn')
  warn(g)
  hitBoss(g, 'a', 'whip', 'horn')
  g.players.a.pos = { x: 0, z: -3 }
  hitBoss(g, 'a', 'longsword', 'tail')
  expect(g.players.a.cooldowns[lance]).toBe(6)
})

test('risk still counts after a miss, which only the player who missed knows about', () => {
  const g = fight('a')
  give(g, 'a', 'lance')
  warn(g)
  expect(closeCall(g, 'a', 7)).toEqual([{ e: 'risk', id: 'a', kind: 'dodge', cut: 2 }])
})

test('risk without loot is not announced, and swings never get faster', () => {
  const g = fight('a')
  give(g, 'a', 'charm')
  warn(g)
  expect(hitBoss(g, 'a', 'longsword', 'horn').some((e) => e.e === 'risk')).toBe(false)
  expect(closeCall(g, 'a', 7)).toEqual([])
  expect(g.players.a.cooldowns.longsword).toBe(0.5)
})

test('a searchlight is no close call, because it comes eight times in a row', () => {
  const g = fight('a')
  give(g, 'a', 'lance')
  hitBoss(g, 'a', 'lance', 'horn')
  g.boss.recent = [{ id: 7, kind: 'slam', zone: { shape: 'circle', at: { x: 0, z: 0 }, r: 1 }, windup: 1, damage: 1 }]
  expect(closeCall(g, 'a', 7)).not.toEqual([])
  g.boss.recent = [{ id: 8, kind: 'beam', zone: { shape: 'circle', at: { x: 0, z: 0 }, r: 1 }, windup: 1, damage: 1 }]
  expect(closeCall(g, 'a', 8)).toEqual([])
})
