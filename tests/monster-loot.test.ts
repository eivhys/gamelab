import { expect, test } from 'vitest'
import { stepBoss } from '../src/game/boss'
import { CFG, DROPS, MONSTERS, STAGES } from '../src/game/config'
import { dist, inZone } from '../src/game/geometry'
import { slotFor } from '../src/game/loot'
import { closeCall, hitBoss, hurt } from '../src/game/sim'
import type { Attack, Game, GameEvent, ItemKind, MonsterKind, Part, Weapon } from '../src/game/types'
import { become, drop, fight, give } from './helpers'

const PARTS: Part[] = ['tail', 'shell', 'horn']
const spots = { tail: { x: 0, z: -3 }, shell: { x: 3, z: 0 }, horn: { x: 0, z: 3 } }

/** Breaks a part with the starting weapon. */
function smash(g: Game, part: Part, id = 'a'): GameEvent[] {
  g.time += 2
  g.players[id].pos = spots[part]
  g.boss.parts[part] = 1
  return hitBoss(g, id, 'longsword', part)
}
function run(g: Game, seconds: number, rng = () => 0.5) {
  const list: { at: number; attack: Attack }[] = []
  for (const end = g.time + seconds; g.time < end; ) {
    g.time += 0.05
    for (const e of stepBoss(g, 0.05, rng)) if (e.e === 'attack') list.push({ at: g.time, attack: e.attack })
  }
  return list
}
/** Starts a hail and returns everything it drops. */
function hail(kind: MonsterKind, prepare: (g: Game) => void = () => {}, ...ids: string[]) {
  const g = become(fight('a', ...ids), kind)
  prepare(g)
  let before = 0
  for (const [move, odds] of MONSTERS[kind].moves) {
    if (move === 'hail') break
    before += odds
  }
  g.players.a.pos = { x: 0, z: 6 }
  let first = true
  const list = run(g, 7, () => (first ? ((first = false), before + 0.01) : 0.5))
  return { g, list: list.filter((a) => a.attack.kind === 'hail') }
}

test.each(['mourngale', 'tollkeeper'] as const)('%s drops its own loot, never a piece of Crustjaw', (kind) => {
  const g = become(fight('a'), kind)
  for (const part of PARTS) smash(g, part)
  const items = Object.values(g.items)
  expect(items.map((i) => i.kind)).toEqual(PARTS.map((p) => DROPS[kind][p]))
  for (const i of items) {
    expect(['whip', 'shield', 'lance']).not.toContain(i.kind)
    expect(i.cursed).toBeUndefined()
  }
})

test('better loot replaces the weakest thing you hold, but never a charm', () => {
  const g = fight('a')
  const a = g.players.a
  const at = { ...a.pos }
  const whip = give(g, 'a', 'whip')
  g.items[whip].cursed = true
  give(g, 'a', 'lance')
  expect(slotFor(g, a, g.items[drop(g, 'fan', at)])).toBe(1)
  a.items = [give(g, 'a', 'fan'), whip]
  expect(slotFor(g, a, g.items[drop(g, 'bell', at)])).toBe(0)
  expect(slotFor(g, a, g.items[drop(g, 'cage', at)])).toBe(-1)
  a.items = []
  give(g, 'a', 'bell')
  give(g, 'a', 'charm')
  expect(slotFor(g, a, g.items[drop(g, 'fan', at)])).toBe(-1)
  expect(slotFor(g, a, g.items[drop(g, 'grave', at)])).toBe(-1)
})

/** The damage one use does to the boss. */
function use(g: Game, weapon: Weapon, part: Part | 'body' = 'horn') {
  give(g, 'a', weapon as ItemKind)
  const before = g.boss.hp
  const events = hitBoss(g, 'a', weapon, part)
  return { events, dealt: before - g.boss.hp }
}

test('the feather fan hits from far away', () => {
  const g = fight('a')
  g.players.a.pos = { x: 0, z: 10 }
  expect(use(g, 'fan').dealt).toBe(CFG.weapons.fan.damage)
})

test('the soul cage heals everyone nearby', () => {
  const g = fight('a', 'b', 'c')
  for (const p of Object.values(g.players)) p.hp = 50
  g.players.c.pos = { x: 11, z: 0 }
  use(g, 'cage')
  expect(['a', 'b', 'c'].map((id) => g.players[id].hp)).toEqual([50 + CFG.cageHeal, 50 + CFG.cageHeal, 50])
})

test('the grave chain tears wounds three times as fast', () => {
  const torn = (weapon: 'chain' | 'fan') => {
    const g = fight('a')
    g.boss.tearAt = Infinity
    const { dealt } = use(g, weapon)
    return g.boss.wounds.horn.tear / dealt
  }
  expect(torn('chain')).toBeCloseTo(torn('fan') * 3)
})

test('the gravestone does double damage to every part', () => {
  for (const part of PARTS) {
    const g = fight('a')
    g.players.a.pos = spots[part]
    expect(use(g, 'grave', part).events[0]).toMatchObject({ e: 'hit', strong: true })
  }
})

test('the funeral bell recharges the rest of the loot nearby, but not itself', () => {
  const g = fight('a', 'b', 'c')
  g.players.c.pos = { x: 11, z: 0 }
  const lances = Object.fromEntries(['a', 'b', 'c'].map((id) => [id, give(g, id, 'lance')]))
  for (const [id, item] of Object.entries(lances)) g.players[id].cooldowns[item] = g.time + 6
  const { events } = use(g, 'bell')
  const left = (id: string) => g.players[id].cooldowns[lances[id]] - g.time
  expect(['a', 'b', 'c'].map(left)).toEqual([6 - CFG.bellCut, 6 - CFG.bellCut, 6])
  expect(events.filter((e) => e.e === 'recharge')).toEqual(['a', 'b'].map((id) => ({ e: 'recharge', id, item: lances[id], cut: CFG.bellCut })))
})

test('Mourngale\'s hail follows a running hunter, one drop after another', () => {
  const { list } = hail('mourngale')
  expect(list.length).toBe(CFG.attacks.hail.drops[0])
  for (const [i, { attack }] of list.entries()) {
    expect(inZone({ x: 0, z: 6 }, attack.zone)).toBe(true)
    if (i) expect(list[i].at - list[i - 1].at).toBeLessThan(0.5)
  }
  const g = become(fight('a'), 'mourngale')
  g.boss.hail = { left: 3, nextAt: 0, angle: 0 }
  g.players.a.pos = { x: 0, z: 6 }
  const one = run(g, 0.05)[0].attack
  g.players.a.pos = { x: 6, z: 0 }
  const two = run(g, 0.4)[0].attack
  expect(inZone({ x: 0, z: 6 }, one.zone)).toBe(true)
  expect(inZone({ x: 6, z: 0 }, two.zone)).toBe(true)
})

test('every row of falling graves leaves a gap to stand in', () => {
  const { list } = hail('tollkeeper')
  expect(list.length).toBe(CFG.attacks.hail.rows)
  for (const { attack } of list) {
    if (attack.zone.shape !== 'many') throw new Error('expected a row')
    const { zones } = attack.zone
    expect(zones.length).toBeGreaterThan(2)
    // Walk the row's line from edge to edge and look for free ground inside the arena.
    const [p, q] = [zones[0], zones.at(-1)!].map((z) => (z.shape === 'circle' ? z.at : { x: 0, z: 0 }))
    const free = Array.from({ length: 201 }, (_, i) => ({ x: p.x + ((q.x - p.x) * i) / 200, z: p.z + ((q.z - p.z) * i) / 200 })).filter((at) => dist(at, { x: 0, z: 0 }) < CFG.arena && !inZone(at, attack.zone))
    expect(free.length).toBeGreaterThan(5)
  }
})

test('hail hurts once per drop, and dodging it is no close call', () => {
  const { g, list } = hail('mourngale')
  const { id } = list.at(-1)!.attack
  give(g, 'a', 'lance')
  expect(closeCall(g, 'a', id)).toEqual([])
  hurt(g, 'a', id)
  hurt(g, 'a', id)
  expect(g.players.a.hp).toBe(100 - Math.round(CFG.attacks.hail.damage * STAGES[2].damage))
})

test('toppling the boss stops the hail, including drops still in the air', () => {
  const g = become(fight('a'), 'mourngale')
  g.boss.hail = { left: 5, nextAt: 0, angle: 0 }
  const falling = run(g, 0.4)
  smash(g, 'horn')
  expect(g.boss.hail).toBeNull()
  expect(run(g, 2)).toEqual([])
  for (const { attack } of falling) hurt(g, 'a', attack.id)
  expect(g.players.a.hp).toBe(100)
})

test.each(['mourngale', 'tollkeeper'] as const)('%s goes wild after a part breaks, then calms down', (kind) => {
  const pace = (angry: boolean) => {
    const g = become(fight('a'), kind)
    // Too healthy for a rage or a roar.
    if (angry) expect(smash(g, 'horn')).toContainEqual({ e: 'enrage' })
    g.boss.recent = []
    g.time = Math.max(g.time, g.boss.toppledUntil)
    g.players.a.pos = { x: 0, z: 6 }
    if (angry) g.boss.enragedUntil = Infinity
    return run(g, 20).length
  }
  expect(pace(true)).toBeGreaterThan(pace(false) * 1.2)
  const g = become(fight('a'), kind)
  smash(g, 'horn')
  expect(g.boss.enragedUntil).toBeCloseTo(g.boss.toppledUntil + CFG.frenzy.time[0])
})

test.each(['crustjaw', 'cursed'] as const)('%s keeps its temper', (kind) => {
  const g = become(fight('a'), kind)
  expect(smash(g, 'horn')).not.toContainEqual({ e: 'enrage' })
  expect(g.boss.enragedUntil).toBe(0)
})

test('bursting a wound calms an enraged boss, unless that same hit made it angry', () => {
  const burst = (g: Game) => {
    const id = give(g, 'a', 'lance')
    g.players.a.pos = spots.horn
    g.boss.wounds.horn.openUntil = g.time + 5
    return hitBoss(g, 'a', 'lance', 'horn', [], id)
  }
  const g = become(fight('a'), 'mourngale')
  smash(g, 'tail')
  g.time = g.boss.toppledUntil + 1
  expect(burst(g)).toContainEqual({ e: 'calm' })
  expect(g.boss.enragedUntil).toBeLessThanOrEqual(g.time)
  const fresh = become(fight('a'), 'mourngale')
  fresh.time += 2
  fresh.boss.parts.horn = 1
  const events = burst(fresh)
  expect(events).toContainEqual({ e: 'enrage' })
  expect(events).not.toContainEqual({ e: 'calm' })
  expect(fresh.boss.enragedUntil).toBeGreaterThan(fresh.time)
})

test('bigger teams face a longer rage and more hail', () => {
  const size = (...others: string[]) => {
    const g = become(fight('a', ...others), 'mourngale')
    smash(g, 'horn')
    return [g.boss.enragedUntil - g.boss.toppledUntil, hail('mourngale', undefined, ...others).list.length]
  }
  const [solo, team] = [size(), size('b', 'c', 'd')]
  expect(team[0]).toBeGreaterThan(solo[0])
  expect(team[1]).toBeGreaterThan(solo[1])
})
