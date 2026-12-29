import { expect, test } from 'vitest'
import { CFG, MECHAS, STAGES, nameOf, nextFight, stageOf } from '../src/game/config'
import { hitBoss, hurt, step } from '../src/game/sim'
import type { Fight, Game, MonsterKind, Player, UpgradeKind } from '../src/game/types'
import { cooldownOf, dodgeCooldown, maxHp, walkSpeed } from '../src/game/upgrades'
import { fight } from './helpers'

const half = () => 0.5
/** Runs the rules with the boss held still. */
function run(g: Game, seconds: number, rng = half) {
  for (let t = 0; t < seconds - 1e-9; t += 0.05) {
    g.boss.nextAttackAt = Infinity
    g.boss.attack = null
    step(g, 0.05, rng)
  }
}
/** Beats the current monster and gets through the split. */
function beat(g: Game, rng = half) {
  g.boss.hp = 0
  run(g, 0.05, rng)
  for (const p of Object.values(g.players)) p.ready = true
  run(g, 0.05, rng)
}
const key = (f: Fight) => `${f.mecha ? 'mecha ' : ''}${f.kind}`
/** Draws `count` more fights for a run, with a fixed list of built mechas. */
function draw(start: MonsterKind[], mechas: MonsterKind[], count: number, rng = half): string[] {
  const before = [...MECHAS]
  MECHAS.splice(0, MECHAS.length, ...mechas)
  const run: Fight[] = start.map((kind) => ({ kind }))
  for (let i = 0; i < count; i++) run.push(nextFight(run, rng))
  MECHAS.splice(0, MECHAS.length, ...before)
  return run.slice(start.length).map(key)
}

test('past the fourth fight, health and damage grow with every fight', () => {
  expect(stageOf(3)).toEqual(STAGES[3])
  expect(stageOf(5).hp).toBeCloseTo(3.8 * 1.15 ** 2)
  expect(stageOf(5).damage).toBeCloseTo(1.3 * 1.08 ** 2)
})

test('beating the fourth monster leads to a split and a fifth fight', () => {
  const g = fight('a')
  for (let i = 0; i < 3; i++) beat(g)
  g.boss.hp = 0
  run(g, 0.05)
  expect([g.phase, g.run.length]).toEqual(['loot', 5])
  g.players.a.ready = true
  run(g, 0.05)
  expect([g.phase, g.stage]).toEqual(['fight', 4])
  expect(g.boss.maxHp).toBeCloseTo(CFG.bossHp[0] * 3.8 * 1.15)
})

test('the run ends only when everyone is a statue', () => {
  const g = fight('a', 'b')
  for (let i = 0; i < 5; i++) beat(g)
  expect([g.phase, g.stage]).toEqual(['fight', 5])
  for (const id of ['a', 'b']) {
    g.boss.recent = [{ id: 900 + g.nextId++, kind: 'slam', zone: { shape: 'circle', at: { x: 0, z: 0 }, r: 2.5 }, windup: 1, damage: 9999 }]
    hurt(g, id, g.boss.recent[0].id)
  }
  run(g, 0.05)
  expect(g.phase).toBe('result')
})

test('from fight five, each pool of variants is drawn without repeats', () => {
  const plain: MonsterKind[] = ['crustjaw', 'mourngale', 'stag', 'tollkeeper']
  const got = draw(plain, ['crustjaw'], 4)
  expect(got.slice(0, 2).sort()).toEqual(['cursed', 'mecha crustjaw'])
  expect(got.slice(2).sort()).toEqual(['mecha crustjaw', 'mecha cursed'])
})

test('a team that already met the cursed Crustjaw skips it in the first pool', () => {
  const got = draw(['crustjaw', 'cursed', 'stag', 'tollkeeper'], ['crustjaw', 'stag'], 4)
  expect(got.slice(0, 2).sort()).toEqual(['mecha crustjaw', 'mecha stag'])
  expect(new Set(got.slice(2)).size).toBe(2)
  for (const k of got.slice(2)) expect(['mecha crustjaw', 'mecha stag', 'mecha cursed']).toContain(k)
})

test('with no variants built, the run still goes on', () => {
  expect(draw(['crustjaw', 'cursed', 'stag', 'tollkeeper'], [], 3)).toEqual(['cursed', 'cursed', 'cursed'])
})

test('variants have their own names', () => {
  expect(nameOf({ kind: 'stag' })).toBe('Hollow Stag')
  expect(nameOf({ kind: 'stag', mecha: true })).toBe('Mecha Stag')
  expect(nameOf({ kind: 'cursed', mecha: true })).toBe('Cursed Mecha Crustjaw')
})

test('a beating heart comes after fights 2, 6, 10, and so on', () => {
  const g = fight('a')
  const hearts: number[] = []
  for (let n = 1; n <= 10; n++) {
    g.boss.hp = 0
    run(g, 0.05)
    if (Object.values(g.items).some((i) => i.kind === 'heart')) hearts.push(n)
    g.items = {}
    g.players.a.ready = true
    run(g, 0.05)
  }
  expect(hearts).toEqual([2, 6, 10])
})

test('a mecha monster drops cursed loot', () => {
  const g = fight('a')
  g.boss.mecha = true
  g.boss.parts.horn = 1
  hitBoss(g, 'a', 'longsword', 'horn')
  expect(Object.values(g.items).find((i) => i.pos)).toMatchObject({ kind: 'lance', cursed: true })
})

test('twenty picks of any upgrade keep a hunter playable', () => {
  const g = fight('a')
  for (const u of Object.keys(CFG.upgrades) as UpgradeKind[]) {
    const p: Player = { ...g.players.a, upgrades: Array(20).fill(u) }
    for (const n of [maxHp(p), walkSpeed(p), dodgeCooldown(p), cooldownOf(p, 'whip'), cooldownOf(p, 'longsword')]) {
      expect(Number.isFinite(n)).toBe(true)
      expect(n).toBeGreaterThan(0)
    }
  }
})

test('with every variant built, the cursed mecha Crustjaw waits for the second pool', () => {
  const all: MonsterKind[] = ['crustjaw', 'mourngale', 'stag', 'gnawdeep', 'tollkeeper']
  expect(MECHAS).toEqual(all)
  for (const roll of [0, 0.3, 0.6, 0.99]) {
    const got = draw(['crustjaw', 'mourngale', 'stag', 'tollkeeper'], all, 12, () => roll)
    expect(got.slice(0, 6).sort()).toEqual(['cursed', 'mecha crustjaw', 'mecha gnawdeep', 'mecha mourngale', 'mecha stag', 'mecha tollkeeper'])
    expect(got.slice(6).sort()).toEqual(['mecha crustjaw', 'mecha cursed', 'mecha gnawdeep', 'mecha mourngale', 'mecha stag', 'mecha tollkeeper'])
  }
})
