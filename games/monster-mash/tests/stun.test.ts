import { expect, test } from 'vitest'
import { stepBoss } from '../src/game/boss'
import { CFG, MONSTERS } from '../src/game/config'
import { hurt, step, swing } from '../src/game/sim'
import type { Attack, AttackKind, Game } from '../src/game/types'
import { become, fight } from './helpers'

/** An attack that covers everyone. */
function land(g: Game, kind: AttackKind, damage = 10): number {
  const attack: Attack = { id: g.nextId++, kind, zone: { shape: 'circle', at: { x: 0, z: 0 }, r: 50 }, windup: 1, damage }
  g.boss.recent = [...g.boss.recent, attack].slice(-5)
  return attack.id
}
const stunned = (g: Game, id = 'a') => (g.time < g.players[id].stun.until ? g.players[id].stun.kind : null)

test('a roar stuns without doing damage', () => {
  const g = fight('a')
  expect(hurt(g, 'a', land(g, 'roar', 0))).toEqual([{ e: 'stun', id: 'a', kind: 'roar', from: { x: 0, z: 0 } }])
  expect(stunned(g)).toBe('roar')
  expect(g.players.a.hp).toBe(100)
  g.time += CFG.stun.roar + 0.01
  expect(stunned(g)).toBeNull()
})

test('a shriek stuns and does damage', () => {
  const g = fight('a')
  hurt(g, 'a', land(g, 'shriek'))
  expect(stunned(g)).toBe('roar')
  expect(g.players.a.hp).toBe(90)
})

test.each(['sweep', 'charge', 'dive'] as const)('a %s knocks you down', (kind) => {
  const g = fight('a')
  hurt(g, 'a', land(g, kind))
  expect(stunned(g)).toBe('down')
})

test.each(['bite', 'volley', 'grasp', 'toll', 'slam'] as const)('a %s only does damage', (kind) => {
  const g = fight('a')
  hurt(g, 'a', land(g, kind))
  expect(stunned(g)).toBeNull()
  expect(g.players.a.hp).toBe(90)
})

test('sweeps stop knocking anyone down once the tail is off', () => {
  const g = fight('a')
  g.boss.parts.tail = 0
  hurt(g, 'a', land(g, 'sweep'))
  expect(stunned(g)).toBeNull()
  expect(g.players.a.hp).toBe(90)
})

test('nothing hurts you while you are down or just after you get up', () => {
  const g = fight('a')
  hurt(g, 'a', land(g, 'sweep'))
  g.time += CFG.stun.down + CFG.stun.safe - 0.1
  hurt(g, 'a', land(g, 'slam'))
  expect(g.players.a.hp).toBe(90)
  g.time += 0.2
  hurt(g, 'a', land(g, 'slam'))
  expect(g.players.a.hp).toBe(80)
})

test('a roar does not protect you from what comes next', () => {
  const g = fight('a')
  hurt(g, 'a', land(g, 'roar', 0))
  hurt(g, 'a', land(g, 'bite'))
  expect(g.players.a.hp).toBe(90)
})

test('you cannot be stunned again for a while', () => {
  const g = fight('a')
  hurt(g, 'a', land(g, 'roar', 0))
  g.time += CFG.stun.roar + CFG.stun.immune - 0.1
  hurt(g, 'a', land(g, 'charge'))
  expect(stunned(g)).toBeNull()
  expect(g.players.a.hp).toBe(90)
  g.time += 0.2
  hurt(g, 'a', land(g, 'charge'))
  expect(stunned(g)).toBe('down')
})

test('a hit that turns you to stone does not stun you too', () => {
  const g = fight('a', 'b')
  expect(hurt(g, 'a', land(g, 'charge', 500))).toEqual([{ e: 'fall', id: 'a' }])
  expect(stunned(g)).toBeNull()
})

test('a teammate who swings next to you snaps you out of a roar', () => {
  const g = fight('a', 'b')
  hurt(g, 'a', land(g, 'roar', 0))
  g.players.b.pos = { x: 9, z: 9 }
  expect(swing(g, 'b', 'longsword')).toHaveLength(1)
  expect(stunned(g)).toBe('roar')
  g.players.b.pos = { x: 1, z: 3 }
  expect(swing(g, 'b', 'longsword')).toContainEqual({ e: 'rescue', id: 'a', by: 'b' })
  expect(stunned(g)).toBeNull()
  expect(g.players.a.hp).toBe(100)
})

test('nobody can rescue themselves or someone who was knocked down', () => {
  const g = fight('a', 'b')
  hurt(g, 'a', land(g, 'roar', 0))
  swing(g, 'a', 'longsword')
  expect(stunned(g)).toBe('roar')
  hurt(g, 'b', land(g, 'charge'))
  swing(g, 'a', 'longsword')
  expect(stunned(g, 'b')).toBe('down')
})

test.each(['crustjaw', 'cursed', 'mourngale', 'tollkeeper'] as const)('%s roars once at each health point, then waits out the stun', (kind) => {
  const g = become(fight('a'), kind)
  const kinds = (seconds: number) => {
    const list: { kind: AttackKind; at: number; lands: number }[] = []
    for (const end = g.time + seconds; g.time < end; ) {
      g.time += 0.05
      for (const e of stepBoss(g, 0.05, () => 0.5)) if (e.e === 'attack') list.push({ kind: e.attack.kind, at: g.time, lands: g.time + e.attack.windup })
    }
    return list
  }
  expect(MONSTERS[kind].roars.length).toBeGreaterThan(0)
  expect(kinds(8).some((a) => a.kind === 'roar')).toBe(false)
  g.boss.attack = null
  g.boss.chain = 0
  g.boss.hp = g.boss.maxHp * MONSTERS[kind].roars[0]
  const list = kinds(12)
  expect(list[0].kind).toBe('roar')
  expect(list.filter((a) => a.kind === 'roar')).toHaveLength(1)
  expect(list[1].at - list[0].lands).toBeGreaterThanOrEqual(CFG.stun.roar)
})

test('a boss that loses a lot of health at once roars only once', () => {
  const g = fight('a')
  g.boss.hp = 1
  let roars = 0
  for (let i = 0; i < 400; i++) {
    g.time += 0.05
    for (const e of stepBoss(g, 0.05, () => 0.5)) if (e.e === 'attack' && e.attack.kind === 'roar') roars++
  }
  expect(roars).toBe(1)
})

test('the next fight starts without a stun', () => {
  const g = fight('a')
  hurt(g, 'a', land(g, 'charge'))
  g.boss.hp = 0
  step(g, 0.05, () => 0.5)
  g.players.a.ready = true
  step(g, 0.05, () => 0.5)
  expect(g.phase).toBe('fight')
  expect(g.players.a.stun.until).toBe(0)
})
