import { expect, test } from 'vitest'
import { stepBoss, topple } from '../src/game/boss'
import { CFG, MONSTERS } from '../src/game/config'
import { dist } from '../src/game/geometry'
import { armed, monsterOf } from '../src/game/mecha'
import { hitBoss } from '../src/game/sim'
import type { Attack, Game, Part } from '../src/game/types'
import { fight, mecha } from './helpers'

function run(g: Game, seconds: number, rng = () => 0.5) {
  const attacks: Attack[] = []
  const end = g.time + seconds
  while (g.time < end - 1e-9) {
    g.time += 0.05
    for (const e of stepBoss(g, 0.05, rng)) if (e.e === 'attack') attacks.push(e.attack)
  }
  return attacks
}
/** Breaks a part off with one hit, which also topples the boss. */
function snap(g: Game, part: Part) {
  g.boss.parts[part] = 1
  return hitBoss(g, 'a', 'longsword', part)
}
const kinds = (g: Game) => monsterOf(g.boss).moves.map(([kind]) => kind)

test('a weapon is armed only on its own mecha monster, while its part holds', () => {
  const g = mecha(fight('a'), 'crustjaw')
  expect([armed(g.boss, 'missiles'), armed(g.boss, 'flame'), armed(g.boss, 'sonar')]).toEqual([true, true, false])
  g.boss.parts.shell = 0
  expect(armed(g.boss, 'missiles')).toBe(false)
  g.boss.mecha = false
  expect(armed(g.boss, 'flame')).toBe(false)
})

test('a mecha monster is faster, and its odds still add up', () => {
  const crustjaw = monsterOf(mecha(fight('a'), 'crustjaw').boss)
  expect([crustjaw.walk, crustjaw.gap, crustjaw.rage]).toEqual([MONSTERS.cursed.walk, MONSTERS.cursed.gap, MONSTERS.cursed.rage])
  const mourngale = monsterOf(mecha(fight('a'), 'mourngale').boss)
  expect(mourngale.walk).toBeCloseTo(3.8 * 1.2)
  expect(mourngale.gap).toBeCloseTo(0.8 * 0.8)
  expect(crustjaw.moves.reduce((sum, [, odds]) => sum + odds, 0)).toBeCloseTo(1)
  expect(monsterOf(fight('a').boss)).toBe(MONSTERS.crustjaw)
})

test('breaking a part enrages a mecha Crustjaw, but not a plain one', () => {
  const plain = fight('a')
  expect(snap(plain, 'horn')).not.toContainEqual({ e: 'enrage' })
  const g = mecha(fight('a'), 'crustjaw')
  expect(snap(g, 'horn')).toContainEqual({ e: 'enrage' })
  expect(g.boss.enragedUntil).toBeGreaterThan(g.time)
})

test('the missile barrage sweeps the arena in rows with a gap', () => {
  const g = mecha(fight('a'), 'crustjaw')
  expect(kinds(g)).toEqual(['slam', 'charge', 'hail', 'roar'])
  g.boss.nextAttackAt = 0
  // Odds are slam 0.41, charge 0.28, hail 0.21, and roar 0.10.
  const [first] = run(g, 0.05, () => 0.75)
  expect(first.kind).toBe('hail')
  expect(g.boss.hail?.left).toBe(CFG.attacks.hail.rows - 1)
  const row = first.zone.shape === 'many' ? first.zone.zones : []
  expect(row.length).toBeGreaterThan(3)
  // One of the eight spots in a row is left out.
  expect(row.length).toBeLessThan(8)
})

test('breaking the shell takes the missiles away, in the middle of a barrage too', () => {
  const g = mecha(fight('a'), 'crustjaw')
  g.boss.nextAttackAt = 0
  run(g, 0.05, () => 0.75)
  expect(g.boss.hail).not.toBeNull()
  snap(g, 'shell')
  expect(g.boss.hail).toBeNull()
  expect(kinds(g)).toEqual(['slam', 'charge', 'roar'])
  expect(run(g, 20, () => 0.75).map((a) => a.kind)).not.toContain('hail')
})

function roared(g: Game) {
  g.boss.hp = g.boss.maxHp * 0.6
  g.boss.nextAttackAt = 0
  const [roar] = run(g, 0.05)
  expect(roar.kind).toBe('roar')
  return roar
}

test('flames follow a roar before its stun ends, and leave a ring of fire', () => {
  const g = mecha(fight('a'), 'crustjaw')
  const roar = roared(g)
  const [flame] = run(g, roar.windup + 0.05)
  expect(flame).toMatchObject({ kind: 'flame', zone: roar.zone, windup: 0.7, echo: true })
  expect(flame.windup).toBeLessThan(CFG.stun.roar)
  expect(g.fires).toEqual([])
  run(g, 0.75)
  expect(g.fires.length).toBeGreaterThan(10)
  // The monster walks on, so measure from where it roared.
  const at = roar.zone.shape === 'circle' ? roar.zone.at : g.boss.pos
  for (const f of g.fires) expect(dist(f.pos, at)).toBeCloseTo(5)
  expect(g.fires[0].until - g.fires[0].from).toBeCloseTo(CFG.fire.ember)
})

test('without its horn, a mecha Crustjaw roars without flames', () => {
  const g = mecha(fight('a'), 'crustjaw')
  g.boss.parts.horn = 0
  const roar = roared(g)
  expect(run(g, roar.windup + 2).map((a) => a.kind)).not.toContain('flame')
  expect(g.fires).toEqual([])
})

test('a topple calls off the flames', () => {
  const g = mecha(fight('a'), 'crustjaw')
  const roar = roared(g)
  run(g, roar.windup + 0.05)
  expect(g.boss.attack?.kind).toBe('flame')
  topple(g)
  expect(g.boss.attack).toBeNull()
  run(g, 2)
  expect(g.fires).toEqual([])
})
