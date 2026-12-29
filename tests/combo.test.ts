import { expect, test } from 'vitest'
import { stepBoss } from '../src/game/boss'
import { CFG, MONSTERS } from '../src/game/config'
import { topple } from '../src/game/boss'
import type { Attack, Game, MonsterKind } from '../src/game/types'
import { become, fight } from './helpers'

function start(kind: MonsterKind, hurt = false): Game {
  const g = become(fight('a'), kind)
  g.players.a.pos = { x: 0, z: 6 }
  g.boss.roars = 9
  if (hurt) g.boss.hp = g.boss.maxHp * 0.4
  g.boss.nextAttackAt = 0
  return g
}
/** Runs until the first pause. `move` picks the attack, and `luck` everything after it. */
function flurry(g: Game, move: number, luck: number): Attack[] {
  const all: Attack[] = []
  for (let t = 0; t < 12; t += 0.05) {
    g.time += 0.05
    for (const e of stepBoss(g, 0.05, () => (all.length ? luck : move))) if (e.e === 'attack') all.push(e.attack)
    if (all.length && !g.boss.attack && g.boss.under === null) break
  }
  return all
}
const kinds = (all: Attack[]) => all.map((a) => a.kind)

test('the angry cursed Crustjaw charges three times, then swipes its tail where it stopped', () => {
  const g = start('cursed', true)
  const all = flurry(g, 0.5, 0)
  expect(kinds(all)).toEqual(['charge', 'charge', 'charge', 'sweep'])
  const [last, swipe] = all.slice(-2)
  if (last.zone.shape !== 'lane' || swipe.zone.shape !== 'arc') throw new Error('expected a lane and an arc')
  expect(swipe.zone.at).toEqual(last.zone.to)
  // Shorter than usual, but still long enough to get out.
  expect(swipe.windup).toBeLessThan(CFG.attacks.sweep.windup)
  expect(swipe.windup).toBeGreaterThan(0.6)
})

test('combos only happen sometimes, and more often in a rage', () => {
  expect(kinds(flurry(start('cursed', true), 0.5, 0.99))).toEqual(['charge', 'charge', 'charge'])
  expect(kinds(flurry(start('cursed'), 0.5, 0.5))).toEqual(['charge', 'charge'])
  expect(kinds(flurry(start('cursed', true), 0.5, 0.5)).at(-1)).toBe('sweep')
})

test.each(Object.keys(MONSTERS) as MonsterKind[])('%s has a combo, and it ends after one finisher', (kind) => {
  const { combos, moves } = MONSTERS[kind]
  for (const [from, to] of Object.entries(combos)) {
    let roll = 0.001
    for (const [move, odds] of moves) {
      if (move === from) break
      roll += odds
    }
    const g = start(kind)
    const all = kinds(flurry(g, roll, 0))
    expect(all[0]).toBe(from)
    expect(all.at(-1)).toBe(to)
    expect(all.slice(0, -1).every((k) => k === from)).toBe(true)
  }
  expect(Object.keys(combos).length).toBeGreaterThan(0)
})

test('knocking it down calls off the finisher', () => {
  const g = start('cursed')
  g.time += 0.05
  stepBoss(g, 0.05, () => 0.5)
  topple(g)
  g.time += CFG.wound.topple + 0.05
  expect(stepBoss(g, 0.05, () => 0)).toEqual([])
})
