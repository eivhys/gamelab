import { expect, test } from 'vitest'
import { stepBoss } from '../src/game/boss'
import { CFG, MONSTERS } from '../src/game/config'
import { dist } from '../src/game/geometry'
import type { Attack, Game } from '../src/game/types'
import { become, fight } from './helpers'

/** Repeatable random numbers. */
function seeded(s = 1) {
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
}
function run(g: Game, seconds: number, rng = seeded()) {
  const attacks: { at: number; attack: Attack }[] = []
  const end = g.time + seconds
  while (g.time < end) {
    g.time += 0.05
    for (const e of stepBoss(g, 0.05, rng)) if (e.e === 'attack') attacks.push({ at: g.time, attack: e.attack })
  }
  return attacks
}

test('never targets a statue', () => {
  const g = fight('a', 'b')
  g.players.b.pos = { x: 6, z: 6 }
  g.players.a.statue = true
  run(g, 1)
  expect(g.boss.target).toBe('b')
})

test('does nothing when nobody stands', () => {
  const g = fight('a')
  g.players.a.statue = true
  expect(run(g, 10)).toEqual([])
})

test('whip taunt overrides the target until it expires', () => {
  const g = fight('a', 'b')
  g.players.b.pos = { x: 9, z: 0 }
  g.boss.target = 'b'
  g.boss.targetUntil = g.time + 1
  run(g, 0.5)
  expect(g.boss.target).toBe('b')
  g.boss.pos = { x: 0, z: 0 }
  run(g, 0.8)
  expect(g.boss.target).toBe('a')
})

test('sweeps when a player is behind within 5 units', () => {
  const g = fight('a', 'b')
  g.players.b.pos = { x: 0, z: -4 }
  g.boss.nextAttackAt = 0
  expect(run(g, 0.05)[0].attack.kind).toBe('sweep')
})

test('does not sweep an empty arc', () => {
  const g = fight('a', 'b')
  g.players.b.pos = { x: 0, z: -5.5 }
  g.boss.nextAttackAt = 0
  expect(run(g, 0.05)[0].attack.kind).not.toBe('sweep')
})

test('charge ends with the boss at the lane end, inside the arena', () => {
  const g = fight('a')
  g.boss.pos = { x: 0, z: 6 }
  g.players.a.pos = { x: 0, z: 10 }
  g.boss.nextAttackAt = 0
  const [{ attack }] = run(g, 0.05, () => 0.99)
  expect(attack.kind).toBe('charge')
  run(g, 1.5, () => 0.99)
  if (attack.zone.shape !== 'lane') throw new Error('charge must use a lane')
  expect(dist(g.boss.pos, attack.zone.to)).toBeLessThan(0.2)
  expect(Math.hypot(attack.zone.to.x, attack.zone.to.z)).toBeLessThanOrEqual(CFG.arena + 1e-6)
})

test('stands still during a windup', () => {
  const g = fight('a')
  g.players.a.pos = { x: 0, z: 9 }
  g.boss.nextAttackAt = 0
  run(g, 0.05, () => 0)
  const before = { ...g.boss.pos }
  run(g, 1, () => 0)
  expect(g.boss.pos).toEqual(before)
})

test('no glitch slam in fight one', () => {
  const g = fight('a')
  g.players.a.pos = { x: 3, z: 3 }
  const kinds = new Set(run(g, 650).filter((a) => !a.attack.finisher).map((a) => a.attack.kind))
  expect(kinds).toEqual(new Set(['slam', 'charge']))
})

test('glitch slam repeats once at the same spot', () => {
  const g = fight('a')
  become(g, 'cursed')
  g.boss.nextAttackAt = 0
  const [first, second, third] = run(g, 6, () => 0.99)
  expect(first.attack.kind).toBe('glitch')
  expect(second.attack.zone).toEqual(first.attack.zone)
  expect(second.attack.id).not.toBe(first.attack.id)
  expect(second.attack.windup).toBe(0.9)
  expect(third.attack.kind).toBe('glitch')
})

test('waits the configured gap between attacks', () => {
  const g = fight('a')
  g.boss.nextAttackAt = 0
  const [first, second] = run(g, 6, () => 0)
  expect(second.at - first.at).toBeCloseTo(CFG.attacks.slam.windup + MONSTERS.crustjaw.gap, 0)
})

test('never sweeps twice in a row, so other attacks still happen', () => {
  const g = fight('a', 'b')
  become(g, 'cursed')
  g.boss.nextAttackAt = 0
  const kinds: string[] = []
  const rng = seeded()
  while (kinds.length < 60) {
    // Someone always stands right behind the boss.
    g.players.b.pos = { x: g.boss.pos.x - Math.sin(g.boss.angle) * 3, z: g.boss.pos.z - Math.cos(g.boss.angle) * 3 }
    kinds.push(...run(g, 0.05, rng).map((a) => a.attack.kind))
  }
  expect(kinds).toContain('sweep')
  expect(kinds).toContain('glitch')
  expect(kinds.some((k, i) => k === 'sweep' && kinds[i + 1] === 'sweep')).toBe(false)
})
