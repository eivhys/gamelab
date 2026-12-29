import { expect, test } from 'vitest'
import { stepBoss } from '../src/game/boss'
import { CFG } from '../src/game/config'
import { autoAim, dist, mobsInReach } from '../src/game/geometry'
import { spawnSwarm, stepMobs } from '../src/game/mobs'
import { hitBoss, hurt, step } from '../src/game/sim'
import type { Attack, Game, GameEvent, Vec } from '../src/game/types'
import { become, fight, give } from './helpers'

const rng = () => 0.5
function cursed(...ids: string[]) {
  const g = fight(...(ids.length ? ids : ['a']))
  become(g, 'cursed')
  g.boss.nextAttackAt = Infinity
  return g
}
function mob(g: Game, pos: Vec) {
  const id = `m${g.nextId++}`
  g.mobs[id] = { id, pos, angle: 0, hp: CFG.swarm.hp, emergesAt: 0, readyAt: 0, bite: null }
  return id
}
function crowd(g: Game, n = 5) {
  return Array.from({ length: n }, (_, i) => mob(g, { x: (i - (n - 1) / 2) * 0.5, z: 4.5 }))
}

test('crustlings come at 75, 50, and 25% health of the cursed boss, once each', () => {
  const g = cursed()
  const waves: number[] = []
  for (const part of [1, 0.75, 0.74, 0.5, 0.45, 0.25, 0.1]) {
    g.boss.hp = g.boss.maxHp * part
    if (step(g, 0.05, rng).some((e) => e.e === 'swarm')) waves.push(part)
    g.mobs = {}
    g.players.a.hp = 100
  }
  expect(waves).toEqual([0.75, 0.5, 0.25])
})

test('the first fight has no crustlings', () => {
  const g = fight('a')
  g.boss.hp = 10
  expect(step(g, 0.05, rng).some((e) => e.e === 'swarm')).toBe(false)
  expect(g.mobs).toEqual({})
})

test('more hunters face more crustlings, always inside the arena', () => {
  const one = cursed('a')
  const four = cursed('a', 'b', 'c', 'd')
  for (const g of [one, four]) {
    g.boss.pos = { x: 0, z: 11 }
    spawnSwarm(g, rng)
    for (const m of Object.values(g.mobs)) expect(Math.hypot(m.pos.x, m.pos.z)).toBeLessThanOrEqual(CFG.arena)
  }
  expect(Object.keys(four.mobs).length).toBeGreaterThan(Object.keys(one.mobs).length)
})

test('a whip clears a crowd in one swing, a longsword cuts two, and a hammer hits one', () => {
  const struck = (weapon: 'whip' | 'longsword' | 'hammer') => {
    const g = cursed()
    if (weapon === 'whip') give(g, 'a', 'whip')
    if (weapon === 'hammer') g.players.a.look = { ...g.players.a.look, weapon: 1 }
    const events = hitBoss(g, 'a', weapon, null, crowd(g))
    return { hit: events.filter((e) => e.e === 'mobhit').length, left: Object.keys(g.mobs).length }
  }
  expect(struck('whip')).toEqual({ hit: 5, left: 0 })
  expect(struck('longsword')).toEqual({ hit: 2, left: 5 })
  expect(struck('hammer')).toEqual({ hit: 1, left: 5 })
})

test('one swing can hit the boss and crustlings, and costs one cooldown', () => {
  const g = cursed()
  const [id] = crowd(g, 1)
  const kinds = hitBoss(g, 'a', 'longsword', 'horn', [id, id]).map((e) => e.e)
  expect(kinds).toEqual(['hit', 'mobhit'])
  expect(g.mobs[id].hp).toBe(CFG.swarm.hp - 10)
  expect(hitBoss(g, 'a', 'longsword', null, [id])).toEqual([])
})

test('crustlings out of reach, still digging, or made up cannot be hit', () => {
  const g = cursed()
  const digging = mob(g, { x: 0, z: 4 })
  g.mobs[digging].emergesAt = g.time + 1
  expect(hitBoss(g, 'a', 'longsword', null, [mob(g, { x: 9, z: 9 }), digging, 'constructor'])).toEqual([])
  expect(g.players.a.cooldowns).toEqual({})
})

test('each living crustling shields the boss, up to a limit', () => {
  const dealt = (n: number) => {
    const g = cursed()
    crowd(g, n)
    const before = g.boss.hp
    hitBoss(g, 'a', 'longsword', 'horn')
    return before - g.boss.hp
  }
  expect(dealt(0)).toBe(10)
  expect(dealt(3)).toBeCloseTo(7)
  expect(dealt(12)).toBeCloseTo(4)
})

test('a crustling runs to the closest hunter, warns, then bites', () => {
  const g = cursed()
  g.players.a.pos = { x: 6, z: 0 }
  const id = mob(g, { x: 0, z: 0 })
  const events: GameEvent[] = []
  while (!events.length && g.time < 10) {
    g.time += 0.05
    events.push(...stepMobs(g, 0.05))
  }
  const bite = events[0] as { e: 'bite'; attack: Attack }
  expect(bite).toMatchObject({ e: 'bite', attack: { kind: 'bite', mob: id } })
  expect(dist(g.mobs[id].pos, g.players.a.pos)).toBeLessThan(1.5)
  hurt(g, 'a', bite.attack.id)
  hurt(g, 'a', bite.attack.id)
  expect(g.players.a.hp).toBe(100 - CFG.attacks.bite.damage)
})

test('killing a crustling calls off its bite', () => {
  const g = cursed()
  give(g, 'a', 'whip')
  mob(g, { x: 0, z: 3.8 })
  g.time += 1
  const [bite] = stepMobs(g, 0.05)
  if (bite?.e !== 'bite') throw new Error('expected a bite')
  hitBoss(g, 'a', 'whip', null, Object.keys(g.mobs))
  hurt(g, 'a', bite.attack.id)
  expect(g.players.a.hp).toBe(100)
})

test('crustlings do not pile up on one spot', () => {
  const g = cursed()
  const a = mob(g, { x: 0, z: 0 })
  const b = mob(g, { x: 0.01, z: 0 })
  for (let i = 0; i < 60; i++) stepMobs(g, 0.05)
  expect(dist(g.mobs[a].pos, g.mobs[b].pos)).toBeGreaterThan(0.6)
})

test('crustlings vanish when the fight ends', () => {
  const g = cursed()
  crowd(g)
  g.boss.hp = 0
  step(g, 0.05, rng)
  expect(g.phase).toBe('loot')
  expect(g.mobs).toEqual({})
})

test('swings find the closest crustlings in front, and touch aim turns to them', () => {
  const g = cursed()
  const near = mob(g, { x: 0, z: 4 })
  const far = mob(g, { x: 0.5, z: 5 })
  mob(g, { x: 0, z: 1.2 })
  expect(mobsInReach(g, { x: 0, z: 3 }, 0, 3.6, 1.2)).toEqual([near, far])
  g.players.a.pos = { x: 0, z: 9 }
  expect(autoAim(g.boss, { x: 0, z: 6 }, Object.values(g.mobs))).toEqual({ x: 0.5, z: 5 })
})

test('the cursed boss waits less between attacks, and speeds up below half health', () => {
  const pace = (phase: 'fight' | 'rematch', part: number) => {
    const g = fight('a')
    become(g, phase === 'rematch' ? 'cursed' : 'crustjaw')
    g.boss.hp = g.boss.maxHp * part
    g.boss.nextAttackAt = 0
    let n = 0
    for (let t = 0; t < 30; t += 0.05) {
      g.time += 0.05
      n += stepBoss(g, 0.05, () => 0).length
    }
    return n
  }
  expect(pace('rematch', 1)).toBeGreaterThan(pace('fight', 1))
  expect(pace('rematch', 0.4)).toBeGreaterThan(pace('rematch', 1))
})

/** The charges that follow straight after each other, starting with the first attack. */
function chain(g: Game, during: () => void = () => {}) {
  g.boss.nextAttackAt = 0
  const attacks: Attack[] = []
  for (let t = 0; t < 8; t += 0.05) {
    g.time += 0.05
    for (const e of stepBoss(g, 0.05, () => 0.5)) if (e.e === 'attack') attacks.push(e.attack)
    if (attacks.length === 1) during()
  }
  const end = attacks.findIndex((a, i) => i > 0 && !a.echo)
  return attacks.slice(0, end < 0 ? undefined : end)
}

test('the cursed boss chains 2 charges, or 3 below half health, each aimed again and with less warning', () => {
  const calm = chain(cursed()).filter((a) => !a.finisher)
  expect(calm.map((a) => a.kind)).toEqual(['charge', 'charge'])
  const g = cursed()
  g.boss.hp = g.boss.maxHp * 0.4
  g.boss.roars = 1 // Already roared.
  const angry = chain(g).filter((a) => !a.finisher)
  expect(angry.map((a) => a.kind)).toEqual(['charge', 'charge', 'charge'])
  for (const next of angry.slice(1)) expect(next.windup).toBeLessThan(angry[0].windup)
  const starts = angry.map((a) => a.zone.shape === 'lane' && a.zone.from)
  expect(starts[1]).not.toEqual(starts[0])
  expect(starts[2]).not.toEqual(starts[1])
})

test('the first fight never chains charges', () => {
  const g = fight('a')
  g.boss.nextAttackAt = 0
  let charges = 0
  for (let t = 0; t < 40; t += 0.05) {
    g.time += 0.05
    for (const e of stepBoss(g, 0.05, () => 0.99)) if (e.e === 'attack') {
      expect(e.attack.echo).toBeUndefined()
      charges++
    }
  }
  expect(charges).toBeGreaterThan(3)
})

test('toppling the boss breaks its chain of charges', () => {
  const g = cursed()
  g.boss.parts.horn = 1
  const attacks = chain(g, () => {
    if (g.boss.parts.horn) hitBoss(g, 'a', 'longsword', 'horn')
  })
  expect(attacks).toHaveLength(1)
})
