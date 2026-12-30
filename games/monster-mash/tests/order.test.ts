import { expect, test } from 'vitest'
import { CFG, MIDDLE, STAGES, newRun } from '../src/game/config'
import { openSplit } from '../src/game/loot'
import { addPlayer, newGame, startFight, startRun, step } from '../src/game/sim'
import type { MonsterKind } from '../src/game/types'
import { become, fight, look } from './helpers'

test('a run starts with Crustjaw, ends with the Tollkeeper, and draws two different monsters in between', () => {
  for (let i = 0; i < 100; i++) {
    const run = newRun(() => (i * 0.137) % 1)
    expect([run.length, run[0], run[3]]).toEqual([4, 'crustjaw', 'tollkeeper'])
    expect(run[1]).not.toBe(run[2])
    for (const kind of [run[1], run[2]]) expect(MIDDLE).toContain(kind)
  }
  expect(MIDDLE).toEqual(['cursed', 'mourngale', 'stag', 'gnawdeep'])
  const rolls = [0, 0.3, 0.6, 0.8].flatMap((a) => [0, 0.4, 0.8].map((b) => [a, b]))
  const mixed = new Set(rolls.map((pair) => newRun(() => pair.shift()!).join()))
  expect(mixed.size).toBe(12)
})

test('the run follows the order that was drawn', () => {
  const g = newGame()
  addPlayer(g, 'a', look)
  startRun(g, () => 0.99)
  expect(g.run.slice(1, 3)).toEqual(['gnawdeep', 'stag'])
  g.boss.hp = 0
  step(g, 0.05, () => 0)
  g.players.a.ready = true
  step(g, 0.05, () => 0)
  expect([g.stage, g.boss.kind]).toEqual([1, 'gnawdeep'])
})

test('strength depends on the fight, not the monster', () => {
  const hp = (kind: MonsterKind, stage: number) => {
    const g = fight('a')
    g.run[stage] = kind
    startFight(g, stage, null)
    return g.boss.maxHp
  }
  for (const kind of MIDDLE) {
    expect(hp(kind, 1)).toBe(CFG.bossHp[0] * STAGES[1].hp)
    expect(hp(kind, 2)).toBe(CFG.bossHp[0] * STAGES[2].hp)
  }
  expect(STAGES[2].hp).toBeGreaterThan(STAGES[1].hp)
  expect(STAGES[2].damage).toBeGreaterThan(STAGES[1].damage)
})

test('the heart comes from whoever is second', () => {
  for (const kind of MIDDLE)
    for (const stage of [1, 2]) {
      const g = become(fight('a'), kind, stage)
      openSplit(g, () => 0)
      expect(Object.values(g.items).some((i) => i.kind === 'heart')).toBe(stage === 1)
    }
})

