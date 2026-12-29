// @vitest-environment jsdom
import { CFG } from '../src/game/config'
import { dist } from '../src/game/geometry'
import { beforeEach, expect, test } from 'vitest'
import type { Attack, Game } from '../src/game/types'
import type { Session } from '../src/net/session'
import { type Input, bindInput, createLocalPlayer } from '../src/player'
import { drop, fight, give } from './helpers'

const idle: Input = { x: 0, z: 0, aim: { x: 0, z: 0 }, attack: false, dodge: false, q: false, e: false }
const slamAt = (x: number, z: number): Attack => ({ id: 1, kind: 'slam', zone: { shape: 'circle', at: { x, z }, r: 2.5 }, windup: 1.3, damage: 35 })

let g: Game
let sent: { t: string; [k: string]: unknown }[]
let swings: { t: string; [k: string]: unknown }[]
function player() {
  sent = []
  swings = []
  const session = { myId: 'a', game: () => g, send: (m: { t: string }) => void (m.t === 'swing' ? swings : sent).push(m), move: () => {} } as unknown as Session
  const p = createLocalPlayer(session)
  let now = 100
  const run = (seconds: number, input: Partial<Input> = {}) => {
    for (let t = 0; t < seconds - 1e-9; t += 0.01) p.update(0.01, (now += 0.01), { ...idle, ...input })
  }
  run(0.01)
  return { p, run, now: () => now }
}
const types = () => sent.map((m) => m.t)
beforeEach(() => {
  g = fight('a', 'b')
  g.players.a.pos = { x: 0, z: 8 }
  g.players.b.pos = { x: 9, z: 0 }
})

test('starts where the host placed you', () => expect(player().p.pos).toEqual({ x: 0, z: 8 }))

test('standing in the zone when the windup ends sends hurt once', () => {
  const { p, run, now } = player()
  p.onAttack(slamAt(0, 8), now())
  run(1.2)
  expect(types()).not.toContain('hurt')
  run(1)
  expect(sent.filter((m) => m.t === 'hurt')).toEqual([{ t: 'hurt', attack: 1 }])
})

test('leaving the zone before the windup ends sends no hurt, however late the attack arrived', () => {
  const { p, run, now } = player()
  run(0.15)
  p.onAttack(slamAt(0, 8), now())
  run(0.75)
  run(0.52, { x: 1 }) // 2.6 units, just outside 2.5
  run(1)
  expect(types()).not.toContain('hurt')
})

test('dodging as it lands sends no hurt', () => {
  const { p, run, now } = player()
  p.onAttack({ ...slamAt(0, 8), zone: { shape: 'circle', at: { x: 0, z: 8 }, r: 50 } }, now())
  run(1.2)
  run(0.3, { dodge: true, x: 1 })
  expect(types()).not.toContain('hurt')
})

test('holding dodge does not repeat it', () => {
  const { p, run } = player()
  run(3, { dodge: true })
  expect(8 - p.pos.z).toBeCloseTo(4, 0)
})

test('blocking teammate between you and the boss prevents hurt', () => {
  const { p, run, now } = player()
  Object.assign(g.players.b, { pos: { x: 0, z: 6 }, blocking: true })
  p.onAttack(slamAt(0, 8), now())
  run(1.5)
  expect(types()).not.toContain('hurt')
})

test('blocking teammate behind you does not help', () => {
  const { p, run, now } = player()
  Object.assign(g.players.b, { pos: { x: 0, z: 10 }, blocking: true })
  p.onAttack(slamAt(0, 8), now())
  run(1.5)
  expect(types()).toContain('hurt')
})

test('diagonal speed equals straight speed', () => {
  const { p, run } = player()
  run(1, { x: 1, z: -1 })
  expect(Math.hypot(p.pos.x, p.pos.z - 8)).toBeCloseTo(5, 1)
})

test('cannot leave the arena or stand inside the boss', () => {
  const { p, run } = player()
  run(3, { z: 1 })
  expect(p.pos.z).toBeCloseTo(12)
  run(3, { z: -1 })
  expect(Math.hypot(p.pos.x, p.pos.z)).toBeGreaterThanOrEqual(1.59)
})

test('statues cannot move or attack', () => {
  const { p, run } = player()
  g.players.a.statue = true
  run(1, { x: 1, attack: true })
  expect(p.pos).toEqual({ x: 0, z: 8 })
  expect(sent).toEqual([])
})

test('starting weapon hits the part in front of you, only in reach and facing the boss', () => {
  const { p, run } = player()
  run(0.1, { attack: true })
  expect(sent).toEqual([])
  p.pos = { x: 0, z: 3 }
  run(0.6, { attack: true, aim: { x: 0, z: 9 } })
  expect(sent).toEqual([])
  run(0.6, { attack: true })
  expect(sent[0]).toEqual({ t: 'hit', weapon: 'longsword', part: 'horn' })
})

test('lance dashes toward the aim and hits on the way', () => {
  give(g, 'a', 'lance')
  const { p, run } = player()
  run(0.5, { q: true })
  expect(p.pos.z).toBeCloseTo(2, 0)
  expect(sent).toMatchObject([{ t: 'hit', weapon: 'lance', part: 'horn' }])
})

test('shield blocks while held at half speed, then bashes on release', () => {
  give(g, 'a', 'charm')
  give(g, 'a', 'shield')
  g.players.a.pos = { x: 0, z: 3 }
  const { p, run } = player()
  run(0.2, { e: true, x: 1 })
  expect(p.blocking).toBe(true)
  expect(p.pos.x).toBeCloseTo(0.5, 1)
  run(0.02)
  expect(p.blocking).toBe(false)
  expect(sent).toMatchObject([{ t: 'hit', weapon: 'shield', part: 'horn' }])
  run(0.2, { e: true })
  expect(p.blocking).toBe(false)
})

test('charm is used once per press', () => {
  give(g, 'a', 'charm')
  const { run } = player()
  run(0.5, { q: true })
  expect(types()).toEqual(['charm'])
})

test('walking over loot asks for it when a slot is free', () => {
  g.items.x = { id: 'x', kind: 'whip', pos: { x: 0, z: 8.5 }, claims: [] }
  const { run } = player()
  run(0.1)
  expect(sent).toEqual([{ t: 'pickup', item: 'x' }])
})

const key = (type: string, code: string, target: EventTarget = window) =>
  target.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }))

test('keys move, and blur clears held keys', () => {
  const input = bindInput(document.body, () => ({ x: 0, z: 0 }))
  key('keydown', 'KeyW')
  key('keydown', 'KeyD')
  expect(input.read()).toMatchObject({ x: 1, z: -1 })
  window.dispatchEvent(new Event('blur'))
  expect(input.read()).toMatchObject({ x: 0, z: 0 })
  input.dispose()
})

test('keys typed in a text box are ignored', () => {
  const input = bindInput(document.body, () => ({ x: 0, z: 0 }))
  const box = document.body.appendChild(document.createElement('input'))
  const e = new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true })
  key('keydown', 'KeyW', box)
  box.dispatchEvent(e)
  expect(input.read()).toMatchObject({ z: 0, dodge: false })
  expect(e.defaultPrevented).toBe(false)
  input.dispose()
})

test('holding one of two shields keeps blocking', () => {
  give(g, 'a', 'shield')
  give(g, 'a', 'shield')
  g.players.a.pos = { x: 0, z: 3 }
  const { p, run } = player()
  for (let i = 0; i < 20; i++) {
    run(0.01, { q: true })
    expect(p.blocking).toBe(true)
  }
  expect(sent).toEqual([])
  run(0.02)
  expect(sent).toMatchObject([{ t: 'hit', weapon: 'shield', part: 'horn' }])
})

test('swings are announced even when they miss, so teammates see them', () => {
  const { run } = player()
  run(0.1, { attack: true })
  expect(swings).toEqual([{ t: 'swing', weapon: 'longsword' }])
  expect(sent).toEqual([])
})

test('two lances dash one after the other, each on its own cooldown', () => {
  const [first, second] = [give(g, 'a', 'lance'), give(g, 'a', 'lance')]
  const { p, run, now } = player()
  run(0.4, { q: true })
  expect(p.cooldown(first, now())).toBeGreaterThan(5)
  expect(p.cooldown(second, now())).toBe(0)
  run(0.4, { e: true })
  expect(swings).toHaveLength(2)
  expect(p.cooldown(second, now())).toBeGreaterThan(5)
  run(0.4, { q: true })
  expect(swings).toHaveLength(2)
})

test('escaping a zone at the last moment is a close call', () => {
  const { p, run, now } = player()
  p.onAttack(slamAt(0, 8), now())
  run(1.1)
  run(0.3, { dodge: true, x: 1 })
  expect(sent).toEqual([{ t: 'closecall', attack: 1 }])
})

test('leaving early, never being in it, or blocking is not a close call', () => {
  const { p, run, now } = player()
  p.onAttack(slamAt(0, 8), now())
  run(0.6, { x: 1 })
  run(1)
  p.onAttack({ ...slamAt(-9, 0), id: 2 }, now())
  run(1.5)
  give(g, 'a', 'shield')
  p.onAttack({ ...slamAt(p.pos.x, p.pos.z), id: 3 }, now())
  run(1.4, { q: true })
  expect(sent).toEqual([])
})

test('a risk reward shortens item cooldowns but not swings', () => {
  const lance = give(g, 'a', 'lance')
  const { p, run, now } = player()
  run(0.35, { q: true })
  const before = p.cooldown(lance, now())
  expect(p.recharge(2, now())).toBe(true)
  expect(p.cooldown(lance, now())).toBeCloseTo(before - 2)
  run(5)
  expect(p.recharge(2, now())).toBe(false)
})

test('swings and lance dashes hit the tail from beside it', () => {
  give(g, 'a', 'lance')
  const { p, run } = player()
  p.pos = { x: 2, z: -4 }
  run(0.1, { attack: true, aim: { x: 0, z: -4 } })
  expect(sent).toEqual([{ t: 'hit', weapon: 'longsword', part: 'tail' }])
  p.pos = { x: 6, z: -4.2 }
  run(0.35, { q: true, aim: { x: 0, z: -4.2 } })
  expect(sent[1]).toMatchObject({ t: 'hit', weapon: 'lance', part: 'tail' })
})

test('a topple calls off attacks that have not landed yet', () => {
  const { p, run, now } = player()
  p.onAttack(slamAt(0, 8), now())
  run(1)
  p.onTopple()
  run(1)
  expect(sent).toEqual([])
})

test('without an aim, swings go at the closest part of the boss', () => {
  const { p, run } = player()
  p.pos = { x: 2, z: -4 }
  run(0.1, { attack: true, aim: null })
  expect(sent).toEqual([{ t: 'hit', weapon: 'longsword', part: 'tail' }])
})

const crustling = (id: string, x: number, z: number) => (g.mobs[id] = { id, pos: { x, z }, angle: 0, hp: 30, emergesAt: 0, readyAt: 0, bite: null })

test('a swing reports the crustlings it hits, even with the boss out of reach', () => {
  const { run } = player()
  crustling('m1', 0, 7)
  run(0.1, { attack: true })
  expect(sent).toEqual([{ t: 'hit', weapon: 'longsword', part: null, mobs: ['m1'] }])
})

test('a lance skewers every crustling along its dash', () => {
  give(g, 'a', 'lance')
  const { run } = player()
  crustling('m1', 1, 8)
  crustling('m2', 4, 8.3)
  crustling('m3', 3, 11)
  run(0.5, { q: true, aim: { x: 9, z: 8 } })
  expect(sent).toMatchObject([{ t: 'hit', weapon: 'lance', part: null, mobs: ['m1', 'm2'] }])
})

test('bites hurt, never count as close calls, survive a topple, and die with the crustling', () => {
  const bite = (id: number, mob: string): Attack => ({ id, kind: 'bite', mob, zone: { shape: 'circle', at: { x: 0, z: 8 }, r: 0.95 }, windup: 0.7, damage: 8 })
  const { p, run, now } = player()
  p.onAttack(bite(1, 'm1'), now())
  p.onAttack(bite(2, 'm2'), now())
  p.onTopple()
  p.onKill('m2')
  run(0.8)
  expect(sent).toEqual([{ t: 'hurt', attack: 1 }])
  p.onAttack(bite(3, 'm1'), now())
  run(0.55)
  run(0.3, { dodge: true, x: 1 })
  expect(sent).toHaveLength(1)
})

test('blocking with a cursed shield reports the blocked hit', () => {
  const shield = give(g, 'a', 'shield')
  g.items[shield].cursed = true
  const { p, run, now } = player()
  p.onAttack(slamAt(0, 8), now())
  run(1.4, { q: true })
  expect(sent).toEqual([{ t: 'blocked', attack: 1, item: shield }])
})

test('a cursed whip swings farther than a plain one', () => {
  const plain = give(g, 'a', 'whip')
  const cursed = give(g, 'a', 'whip')
  g.items[cursed].cursed = true
  g.players.a.pos = { x: 0, z: 6 }
  const { run } = player()
  run(0.1, { q: true })
  expect(sent).toEqual([])
  run(0.1, { e: true })
  expect(sent).toMatchObject([{ t: 'hit', weapon: 'whip', item: cursed }])
  expect(swings).toMatchObject([{ item: plain }, { item: cursed }])
})

test('full hands never pick anything up by themselves, but offer a swap', () => {
  give(g, 'a', 'whip')
  give(g, 'a', 'lance')
  const loot = drop(g, 'bell', { x: 0, z: 8 })
  const { p, run } = player()
  run(1)
  expect(sent).toEqual([])
  expect(p.offer).toBe(loot)
  run(0.5, { swap: 1 })
  expect(sent).toEqual([{ t: 'pickup', item: loot, swap: 1 }])
  g.items[loot].pos = { x: 9, z: 0 }
  run(0.1)
  expect(p.offer).toBe(null)
})

test('the 1 and 2 keys choose what to swap', () => {
  const input = bindInput(document.body, () => ({ x: 0, z: 0 }))
  expect(input.read().swap).toBe(null)
  dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2' }))
  expect(input.read().swap).toBe(1)
  dispatchEvent(new KeyboardEvent('keyup', { code: 'Digit2' }))
  dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1' }))
  expect(input.read().swap).toBe(0)
  input.dispose()
})

test('quicken shortens one item only', () => {
  const [a, b] = [give(g, 'a', 'whip'), give(g, 'a', 'whip')]
  const { p, run, now } = player()
  run(0.05, { q: true, e: true })
  p.quicken(a, 2)
  expect(p.cooldown(b, now()) - p.cooldown(a, now())).toBeCloseTo(2, 1)
})

test('a roar holds you in place, and your keys work again afterward', () => {
  const { p, run, now } = player()
  p.onStun('roar', { x: 0, z: 0 }, now())
  run(0.9, { x: 1, attack: true, dodge: true })
  expect(p.pos).toEqual({ x: 0, z: 8 })
  expect(swings).toEqual([])
  run(0.3, { x: 1 })
  expect(p.pos.x).toBeGreaterThan(0.5)
})

test('a knockdown throws you away from the blow', () => {
  const { p, run, now } = player()
  p.pos = { x: 0, z: 5 }
  p.onStun('down', { x: 0, z: 0 }, now())
  run(0.9, { z: -1 })
  expect(p.pos.x).toBeCloseTo(0)
  expect(p.pos.z).toBeCloseTo(8, 0)
})

test('a stun interrupts a raised shield without a bash', () => {
  give(g, 'a', 'shield')
  const { p, run, now } = player()
  run(0.2, { q: true })
  expect(p.blocking).toBe(true)
  p.onStun('roar', { x: 0, z: 0 }, now())
  run(0.5, { q: true })
  expect(p.blocking).toBe(false)
  expect(swings).toEqual([])
})

test('a rescue ends the stun early', () => {
  const { p, run, now } = player()
  p.onStun('roar', { x: 0, z: 0 }, now())
  run(0.2, { x: 1 })
  p.onRescue()
  run(0.2, { x: 1 })
  expect(p.pos.x).toBeGreaterThan(0.5)
})

test('being thrown out of a zone is not a close call, but bites still land', () => {
  const { p, run, now } = player()
  p.onAttack(slamAt(0, 8), now())
  run(1.1)
  p.onStun('down', { x: 0, z: 5.5 }, now())
  run(0.5)
  expect(types()).not.toContain('closecall')
  p.onAttack({ ...slamAt(0, 11), id: 2, kind: 'bite', windup: 0.1 }, now())
  run(0.2)
  expect(sent).toContainEqual({ t: 'hurt', attack: 2 })
})

test('nothing hurts you during the gale beak\'s dash, unlike the horn lance\'s', () => {
  const hits = (kind: 'beak' | 'lance') => {
    g = fight('a', 'b')
    g.players.a.pos = { x: 0, z: 8 }
    give(g, 'a', kind)
    const { p, run, now } = player()
    p.onAttack({ ...slamAt(0, 0), zone: { shape: 'circle', at: { x: 0, z: 0 }, r: 50 }, windup: 0.15 }, now())
    run(0.25, { q: true })
    expect(sent).toContainEqual(expect.objectContaining({ t: 'hit', weapon: kind }))
    return types().includes('hurt')
  }
  expect([hits('lance'), hits('beak')]).toEqual([true, false])
})

test('a feather fan reaches the boss from across the arena', () => {
  const item = give(g, 'a', 'fan')
  g.players.a.pos = { x: 0, z: 10 }
  player().run(0.05, { q: true })
  expect(sent).toMatchObject([{ t: 'hit', weapon: 'fan', part: 'horn', item }])
})

test('swinging at a fallen boss hits its head where it lies', () => {
  g.boss.kind = 'tollkeeper'
  g.boss.toppledUntil = g.time + 3
  g.players.a.pos = { x: -4.1, z: 2.8 }
  player().run(0.05, { attack: true, aim: { x: -4.1, z: 0.9 } })
  expect(sent).toMatchObject([{ t: 'hit', weapon: 'longsword', part: 'horn' }])
})

test('nobody walks through a tree', () => {
  g.trees = [{ pos: { x: 0, z: 8 }, growsAt: 0 }]
  g.players.a.pos = { x: 0.1, z: 11 }
  const { p, run } = player()
  run(2, { z: -1 })
  expect(dist(p.pos, { x: 0, z: 8 })).toBeGreaterThan(CFG.tree.r)
  g.trees[0].growsAt = null
})

test('the bow shoots on release, harder the longer you draw, and slows you down', () => {
  const bow = give(g, 'a', 'bow')
  const { p, run, now } = player()
  run(CFG.bow.draw + 0.1, { q: true, aim: g.boss.pos })
  expect(sent).toEqual([])
  expect(p.draw).toBe(1)
  run(0.05, { aim: g.boss.pos })
  expect(swings).toEqual([{ t: 'swing', weapon: 'bow', item: bow }])
  expect(sent).toMatchObject([{ t: 'hit', weapon: 'bow', draw: 1, item: bow }])
  expect(p.draw).toBe(0)
  expect(p.cooldown(bow, now())).toBeGreaterThan(0)
})

test('a roar makes you drop the draw without shooting', () => {
  give(g, 'a', 'bow')
  const { p, run, now } = player()
  run(0.5, { q: true })
  p.onStun('roar', { x: 0, z: 0 }, now())
  run(0.1, {})
  expect(p.draw).toBe(0)
  expect(sent.filter((m) => m.t === 'hit')).toEqual([])
})

test('the hooves leap, then stomp where you land', () => {
  const hooves = give(g, 'a', 'hooves')
  g.players.a.pos = { x: 0, z: 7 }
  const { p, run } = player()
  run(0.1, { q: true, aim: g.boss.pos })
  expect(sent.filter((m) => m.t === 'hit')).toEqual([])
  run(CFG.hooves.time, { aim: g.boss.pos })
  expect(p.pos.z).toBeLessThan(4)
  expect(sent.filter((m) => m.t === 'hit')).toMatchObject([{ weapon: 'hooves', item: hooves }])
})

test('the cloak only needs a swing', () => {
  const cloak = give(g, 'a', 'cloak')
  player().run(0.1, { q: true })
  expect(sent).toEqual([])
  expect(swings).toEqual([{ t: 'swing', weapon: 'cloak', item: cloak }])
})

test('the feather fan hits all around you, even behind your back', () => {
  const fan = give(g, 'a', 'fan')
  g.players.a.pos = { x: 0, z: 6 }
  g.mobs = { m1: { id: 'm1', pos: { x: 0, z: 9 }, angle: 0, hp: 30, emergesAt: 0, readyAt: 0, bite: null } }
  // Aims sideways, with the boss on one side and a crustling on the other.
  player().run(0.05, { q: true, aim: { x: 9, z: 6 } })
  expect(sent).toMatchObject([{ t: 'hit', weapon: 'fan', mobs: ['m1'], item: fan }])
  expect(sent[0].part).not.toBeNull()
})

test('full hands ask for an upgrade of what they hold without being told', () => {
  give(g, 'a', 'lance')
  give(g, 'a', 'whip')
  const loot = drop(g, 'whip', { x: 0, z: 8 })
  g.items[loot].cursed = true
  const { p, run } = player()
  run(0.1)
  expect(sent).toEqual([{ t: 'pickup', item: loot }])
  expect(p.offer).toBe(null)
})

test('digging claws carry you under a boulder and hit where you come up', () => {
  const item = give(g, 'a', 'claws')
  g.boss.pos = { x: 0, z: 0 }
  g.trees = [{ pos: { x: 0, z: 5 }, growsAt: 0, rock: true }]
  const { p, run } = player()
  run(0.05, { q: true, aim: { x: 0, z: 0 } })
  expect(p.dodging).toBe(true)
  run(CFG.claws.time + 0.1, { aim: { x: 0, z: 0 } })
  expect(swings).toEqual([{ t: 'swing', weapon: 'claws', item }])
  expect(sent).toContainEqual(expect.objectContaining({ t: 'hit', weapon: 'claws', item }))
  expect(p.pos.z).toBeLessThan(4)
  expect(p.dodging).toBe(false)
})

test('a boulder shields you from a roar, but not from a slam', () => {
  g.boss.pos = { x: 0, z: 0 }
  g.trees = [{ pos: { x: 0, z: 5 }, growsAt: 0, rock: true }]
  const { p, run } = player()
  for (const [id, kind] of [[71, 'roar'], [72, 'slam']] as const) p.onAttack({ id, kind, zone: { shape: 'circle', at: { x: 0, z: 0 }, r: 20 }, windup: 0.1, damage: 1 }, 0)
  run(0.3)
  expect(sent.filter((m) => m.t === 'hurt')).toEqual([{ t: 'hurt', attack: 72 }])
})

test('you cannot move while you fall into the cave', () => {
  g.caveAt = g.time + 1
  const { p, run } = player()
  const from = { ...p.pos }
  run(0.3, { x: 1 })
  expect(p.pos.x).toBeCloseTo(from.x)
})

const sonar: Attack = { id: 5, kind: 'sonar', zone: { shape: 'circle', at: { x: 0, z: 0 }, r: 12.5 }, windup: 1.6, damage: 30 }

test('sonar spares a hunter who stands still', () => {
  const { p, run, now } = player()
  run(0.5, { x: 1, attack: true })
  p.onAttack(sonar, now())
  run(2)
  expect(types()).not.toContain('hurt')
  expect(types()).not.toContain('closecall')
})

for (const [what, input] of [['walks', { x: 1 }], ['swings', { attack: true }], ['dodges', { dodge: true }], ['uses loot', { q: true }]] as const)
  test(`sonar hurts a hunter who ${what} during its warning`, () => {
    const { p, run, now } = player()
    p.onAttack(sonar, now())
    run(0.8)
    run(0.1, input)
    run(1.2)
    expect(sent.filter((m) => m.t === 'hurt')).toEqual([{ t: 'hurt', attack: 5 }])
  })

test('sonar gives a hunter half a second to stop', () => {
  const { p, run, now } = player()
  p.onAttack(sonar, now())
  run(0.4, { x: 1, attack: true })
  run(1.7)
  expect(types()).not.toContain('hurt')
})

test('a dodge does not carry a loud hunter through sonar', () => {
  const { p, run, now } = player()
  p.onAttack(sonar, now())
  run(1.5)
  run(0.2, { dodge: true, x: 1 })
  expect(sent.filter((m) => m.t === 'hurt')).toEqual([{ t: 'hurt', attack: 5 }])
})

test('a magnet pulls a hunter 4 units toward it, without stunning them', () => {
  const { p, run, now } = player()
  p.onPull({ x: 0, z: 0 }, now())
  run(0.6)
  expect(p.pos.x).toBeCloseTo(0)
  // A frame more or less, depending on when the pull arrives.
  expect(Math.abs(p.pos.z - 4)).toBeLessThan(0.15)
  run(0.2, { x: 1 })
  expect(p.pos.x).toBeCloseTo(1, 1)
})

test('a magnet never pulls a hunter into the monster', () => {
  g.players.a.pos = { x: 0, z: 3 }
  const { p, run, now } = player()
  p.onPull({ x: 0, z: 0 }, now())
  run(0.6)
  expect(p.pos.z).toBeCloseTo(CFG.bossBody, 1)
})

test('a dodge resists the pull while it lasts', () => {
  const { p, run, now } = player()
  p.onPull({ x: 0, z: 0 }, now())
  run(0.24, { dodge: true, x: 1 })
  expect(p.pos.z).toBeCloseTo(8, 1)
})
