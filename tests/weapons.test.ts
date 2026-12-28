import { expect, test } from 'vitest'
import { stepBoss } from '../src/game/boss'
import { hitBoss, hurt, step, swing } from '../src/game/sim'
import type { Game, HitPart } from '../src/game/types'
import { fight, give } from './helpers'

const LONGSWORD = 0, HAMMER = 1, FLAIL = 2, LANTERN = 3
function armed(...weapons: number[]): Game {
  const g = fight(...weapons.map((_, i) => 'abcd'[i]))
  weapons.forEach((w, i) => (g.players['abcd'[i]].look = { name: 'Bo', hat: 0, outfit: 0, weapon: w }))
  return g
}
/** Part damage divided by boss damage. */
function bonus(g: Game, weapon: Parameters<typeof hitBoss>[2], part: 'tail' | 'horn' | 'shell') {
  const before = { hp: g.boss.hp, part: g.boss.parts[part] }
  hitBoss(g, 'a', weapon, part as HitPart)
  g.time += 10
  return (before.part - g.boss.parts[part]) / (before.hp - g.boss.hp)
}

test('cut breaks tails twice as fast, blunt breaks horns and shells twice as fast', () => {
  const cut = armed(LONGSWORD)
  expect([bonus(cut, 'longsword', 'tail'), bonus(cut, 'longsword', 'horn'), bonus(cut, 'longsword', 'shell')]).toEqual([2, 1, 1])
  const blunt = armed(HAMMER)
  expect([bonus(blunt, 'hammer', 'tail'), bonus(blunt, 'hammer', 'horn'), bonus(blunt, 'hammer', 'shell')]).toEqual([1, 2, 2])
})

test('loot follows the same rule', () => {
  const g = armed(FLAIL)
  give(g, 'a', 'whip')
  give(g, 'a', 'shield')
  g.boss.parts = { tail: 999, horn: 999, shell: 999 }
  expect([bonus(g, 'whip', 'tail'), bonus(g, 'shield', 'horn'), bonus(g, 'shield', 'tail')]).toEqual([2, 2, 1])
})

test('only your own starting weapon works', () => {
  const g = armed(LONGSWORD)
  expect(hitBoss(g, 'a', 'hammer', 'horn')).toEqual([])
  expect(swing(g, 'a', 'hammer')).toEqual([])
  expect(swing(g, 'a', 'longsword')).toEqual([{ e: 'swing', by: 'a', weapon: 'longsword' }])
})

test('the boss never resists a starting weapon', () => {
  const g = armed(LONGSWORD)
  g.boss.resist = 'slash'
  hitBoss(g, 'a', 'longsword', 'horn')
  expect(g.boss.hp).toBe(g.boss.maxHp - 10)
})

test('the flail holds the boss against a harder hitter standing closer', () => {
  const g = armed(LONGSWORD, FLAIL)
  g.players.a.pos = { x: 0, z: 2 }
  for (let i = 0; i < 6; i++) {
    hitBoss(g, 'a', 'longsword', 'horn')
    hitBoss(g, 'b', 'flail', 'horn')
    g.time += 0.5
  }
  stepBoss(g, 0.05, () => 0)
  expect(g.boss.target).toBe('b')
})

test('the boss chases the nearest player until someone hits it', () => {
  const g = armed(LONGSWORD, LONGSWORD)
  g.players.a.pos = { x: 0, z: 9 }
  g.boss.nextAttackAt = 99
  stepBoss(g, 0.05, () => 0)
  expect(g.boss.target).toBe('b')
  hitBoss(g, 'a', 'longsword', 'horn') // Out of reach, so it draws nothing.
  stepBoss(g, 0.05, () => 0)
  expect(g.boss.target).toBe('b')
})

test('near-equal attention does not make the boss flip between players', () => {
  const g = armed(LONGSWORD, LONGSWORD)
  g.boss.nextAttackAt = 99
  g.players.a.threat = 100
  stepBoss(g, 0.05, () => 0)
  g.players.b.threat = 105
  stepBoss(g, 0.05, () => 0)
  expect(g.boss.target).toBe('a')
  g.players.b.threat = 130
  stepBoss(g, 0.05, () => 0)
  expect(g.boss.target).toBe('b')
})

test('attention fades, and falling clears it', () => {
  const g = armed(FLAIL, FLAIL)
  hitBoss(g, 'a', 'flail', 'horn')
  const before = g.players.a.threat
  g.boss.nextAttackAt = Infinity
  for (let i = 0; i < 200; i++) step(g, 0.05, () => 0)
  expect(g.players.a.threat).toBeLessThan(before / 2)
  g.boss.recent = [{ id: 5, kind: 'slam', windup: 1, damage: 999, zone: { shape: 'circle', at: { x: 0, z: 0 }, r: 1 } }]
  hurt(g, 'a', 5)
  expect(g.players.a.threat).toBe(0)
})

test('lantern hits heal nearby hunters and strengthen teammates for 4 s', () => {
  const g = armed(LANTERN, LONGSWORD, LONGSWORD, LONGSWORD)
  for (const p of Object.values(g.players)) p.hp = 50
  g.players.c.pos = { x: 0, z: 9 }
  g.players.d.statue = true
  expect(hitBoss(g, 'a', 'lantern', 'horn')).toContainEqual({ e: 'heal', by: 'a', weapon: 'lantern', amount: 2, ids: ['a', 'b'] })
  expect(['a', 'b', 'c', 'd'].map((id) => g.players[id].hp)).toEqual([52, 52, 50, 50])
  let hp = g.boss.hp
  hitBoss(g, 'b', 'longsword', 'horn')
  expect(hp - g.boss.hp).toBeCloseTo(11.5)
  g.time += 4.1
  hp = g.boss.hp
  hitBoss(g, 'b', 'longsword', 'horn')
  expect(hp - g.boss.hp).toBe(10)
})

test('lantern never heals past full health or strengthens itself', () => {
  const g = armed(LANTERN)
  hitBoss(g, 'a', 'lantern', 'horn')
  expect(g.players.a.hp).toBe(100)
  expect(g.players.a.buffUntil).toBe(0)
})

test('hits say who struck, with what, and whether it was the right tool', () => {
  const g = armed(HAMMER)
  expect(hitBoss(g, 'a', 'hammer', 'horn')[0]).toEqual({ e: 'hit', by: 'a', weapon: 'hammer', part: 'horn', amount: 20, resisted: false, strong: true, wound: null })
})
