import { expect, test } from 'vitest'
import { CFG } from '../src/game/config'
import { setReady, settleLoot, toggleClaim } from '../src/game/loot'
import { backToLobby, hitBoss, hurt, movePlayer, removePlayer, step } from '../src/game/sim'
import type { Attack, Game } from '../src/game/types'
import { become, drop, far, fight, give } from './helpers'

const slam = (id: number, damage = 35): Attack => ({
  id, kind: 'slam', zone: { shape: 'circle', at: { x: 0, z: 0 }, r: 2.5 }, windup: 1.3, damage,
})
const half = () => 0.5
/** Runs the rules with the boss held still, so only the rule under test acts. */
function run(g: Game, seconds: number) {
  const events = []
  for (let t = 0; t < seconds - 1e-9; t += 0.05) {
    g.boss.nextAttackAt = Infinity
    g.boss.attack = null
    events.push(...step(g, 0.05, half))
  }
  return events
}
function fell(g: Game, id: string) {
  g.boss.recent = [slam(900 + g.nextId++, 999)]
  return hurt(g, id, g.boss.recent[0].id)
}
function toSplit(g: Game) {
  g.boss.hp = 0
  return run(g, 0.05)
}
const itemOf = (g: Game, kind: string) => Object.values(g.items).find((i) => i.kind === kind)!.id

test('one attack hurts a player once', () => {
  const g = fight('a')
  g.boss.recent = [slam(7)]
  hurt(g, 'a', 7)
  hurt(g, 'a', 7)
  expect(g.players.a.hp).toBe(65)
})

test('unknown attack does not hurt', () => {
  const g = fight('a')
  expect(hurt(g, 'a', 12345)).toEqual([])
  expect(g.players.a.hp).toBe(100)
})

test('teammate within 1.8 for 3 s revives at 50 hp', () => {
  const g = fight('a', 'b')
  expect(fell(g, 'a')).toEqual([{ e: 'fall', id: 'a' }])
  g.players.b.pos = { x: 1.7, z: 3 }
  run(g, 2.9)
  expect(g.players.a.statue).toBe(true)
  expect(run(g, 0.2)).toContainEqual({ e: 'revive', id: 'a' })
  expect(g.players.a.hp).toBe(50)
  expect(g.players.b.stats.revives).toBe(1)
})

test('leaving the circle resets revive progress', () => {
  const g = fight('a', 'b')
  fell(g, 'a')
  run(g, 2)
  g.players.b.pos = { x: 1.9, z: 3 }
  run(g, 0.1)
  g.players.b.pos = { x: 0, z: 3 }
  run(g, 2)
  expect(g.players.a.statue).toBe(true)
})

test('all statues ends the run as a loss', () => {
  const g = fight('a', 'b')
  fell(g, 'a')
  fell(g, 'b')
  expect(run(g, 0.05)).toContainEqual({ e: 'phase', phase: 'result' })
  expect(g.phase).toBe('result')
})

test('solo player revives automatically once per fight', () => {
  const g = fight('a')
  fell(g, 'a')
  run(g, 1.9)
  expect(g.players.a.statue).toBe(true)
  run(g, 0.2)
  expect(g.players.a.statue).toBe(false)
  fell(g, 'a')
  run(g, 0.05)
  expect(g.phase).toBe('result')
})

test('last standing player leaving ends the run', () => {
  const g = fight('a', 'b')
  fell(g, 'a')
  removePlayer(g, 'b')
  run(g, 0.05)
  expect(g.phase).toBe('result')
})

test('beating fight one opens a 45 s split with a charm', () => {
  const g = fight('a', 'b')
  give(g, 'a', 'whip')
  drop(g, 'lance', { x: 1, z: 1 })
  fell(g, 'b')
  expect(toSplit(g)).toContainEqual({ e: 'phase', phase: 'loot' })
  expect(g.phaseEnds! - g.time).toBeCloseTo(45)
  expect(Object.values(g.items).map((i) => i.kind).sort()).toEqual(['charm', 'lance', 'whip'])
  expect(g.players.a.items).toEqual([])
  expect(g.players.b.statue).toBe(false)
})

test('split ends after 45 s', () => {
  const g = fight('a')
  toSplit(g)
  run(g, 44.9)
  expect(g.phase).toBe('loot')
  run(g, 0.2)
  expect([g.phase, g.stage]).toEqual(['fight', 1])
})

test('all ready ends the split early', () => {
  const g = fight('a', 'b')
  toSplit(g)
  setReady(g, 'a', true)
  run(g, 0.05)
  expect(g.phase).toBe('loot')
  setReady(g, 'b', true)
  run(g, 0.05)
  expect([g.phase, g.stage]).toEqual(['fight', 1])
})

test.each([[0, 'a'], [0.99, 'b']])('contested item goes to exactly one claimant (%s)', (roll, winner) => {
  const g = fight('a', 'b')
  toSplit(g)
  const charm = itemOf(g, 'charm')
  toggleClaim(g, 'a', charm)
  toggleClaim(g, 'b', charm)
  settleLoot(g, () => roll as number)
  expect(Object.values(g.players).filter((p) => p.items.includes(charm)).map((p) => p.id)).toEqual([winner])
})

test('claiming twice takes the claim back', () => {
  const g = fight('a')
  toSplit(g)
  toggleClaim(g, 'a', itemOf(g, 'charm'))
  toggleClaim(g, 'a', itemOf(g, 'charm'))
  expect(g.items[itemOf(g, 'charm')].claims).toEqual([])
})

test('a third claim is ignored, so nobody receives more than two items', () => {
  const g = fight('a')
  for (const k of ['whip', 'shield', 'lance'] as const) drop(g, k, { x: 0, z: 0 })
  toSplit(g)
  for (const id of Object.keys(g.items)) toggleClaim(g, 'a', id)
  settleLoot(g, half)
  expect(g.players.a.items).toHaveLength(2)
})

test('claim after the split is ignored', () => {
  const g = fight('a')
  toSplit(g)
  const charm = itemOf(g, 'charm')
  toggleClaim(g, 'a', charm)
  setReady(g, 'a', true)
  run(g, 0.05)
  toggleClaim(g, 'a', charm)
  expect(g.players.a.items).toEqual([charm])
  toggleClaim(g, 'a', 'constructor')
})

test('unclaimed items disappear', () => {
  const g = fight('a')
  toSplit(g)
  settleLoot(g, half)
  expect(g.items).toEqual({})
})

test('rematch has ×1.5 health, full parts, and resistance', () => {
  const g = fight('a')
  g.dealt.slash = 60
  g.boss.parts.tail = 0
  toSplit(g)
  setReady(g, 'a', true)
  expect(run(g, 0.05)).toContainEqual({ e: 'phase', phase: 'fight' })
  expect(g.boss.hp).toBe(2700)
  expect(g.boss.parts).toEqual({ tail: 450, shell: 450, horn: 450 })
  expect(g.boss.weakHp).toBe(150)
  expect(g.boss.resist).toBe('slash')
})

test('weak point returns 15 s after resistance does', () => {
  const g = fight('a')
  become(g, 'cursed')
  g.boss.weakHp = 5
  g.players.a.pos = { x: -3, z: 0 }
  hitBoss(g, 'a', 'longsword', 'weak')
  run(g, 24.9)
  expect(g.boss.weakHp).toBe(0)
  run(g, 0.2)
  expect(g.boss.weakHp).toBe(CFG.weakHp)
})

test('leaving player drops loot where they stood', () => {
  const g = fight('a', 'b')
  const whip = give(g, 'b', 'whip')
  g.players.b.pos = { x: 4, z: 4 }
  removePlayer(g, 'b')
  expect(g.items[whip].pos).toEqual({ x: 4, z: 4 })
  expect(g.players.b).toBeUndefined()
})

test('leaving during the split withdraws claims', () => {
  const g = fight('a', 'b')
  toSplit(g)
  toggleClaim(g, 'b', itemOf(g, 'charm'))
  removePlayer(g, 'b')
  expect(g.items[itemOf(g, 'charm')].claims).toEqual([])
})

test('beating the Tollkeeper opens a split like any other fight', () => {
  const g = fight('a')
  become(g, 'tollkeeper')
  g.boss.hp = 0
  run(g, 0.05)
  expect(g.phase).toBe('loot')
})

test('play again clears items, stats, and boss but keeps looks', () => {
  const g = fight('a')
  give(g, 'a', 'whip')
  hitBoss(g, 'a', 'whip', 'horn')
  g.phase = 'result'
  backToLobby(g)
  expect(g.phase).toBe('lobby')
  expect(g.items).toEqual({})
  expect(g.dealt.slash).toBe(0)
  expect(g.firstBroken).toBeNull()
  expect(g.players.a).toMatchObject({ look: { name: 'Bo' }, items: [], hp: 100, stats: { damage: 0 } })
})

test('moves stay inside the arena and statues stay put', () => {
  const g = fight('a', 'b')
  movePlayer(g, 'a', { x: 0, z: 40 }, 1, false)
  expect(g.players.a.pos).toEqual(far)
  g.players.b.statue = true
  movePlayer(g, 'b', { x: 5, z: 5 }, 1, false)
  expect(g.players.b.pos).toEqual({ x: 0, z: 3 })
})
