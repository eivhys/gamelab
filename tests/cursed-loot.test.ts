import { expect, test } from 'vitest'
import { stepBoss } from '../src/game/boss'
import { CFG, MONSTERS } from '../src/game/config'
import { dist, inZone } from '../src/game/geometry'
import { openSplit, pickUpgrade, settleLoot, setReady, toggleClaim } from '../src/game/loot'
import { block, closeCall, hitBoss, hurt, pickUp, step, useCharm } from '../src/game/sim'
import type { Attack, Game, GameEvent, ItemKind, MonsterKind, UpgradeKind, Vec } from '../src/game/types'
import { cooldownOf, dodgeCooldown, maxHp, walkSpeed } from '../src/game/upgrades'
import { become, drop, fight, give } from './helpers'

const half = () => 0.5
function run(g: Game, seconds: number, rng = half): GameEvent[] {
  const all: GameEvent[] = []
  for (let t = 0; t < seconds - 1e-9; t += 0.05) all.push(...step(g, 0.05, rng))
  return all
}
function facing(kind: MonsterKind, ...ids: string[]) {
  const g = become(fight(...(ids.length ? ids : ['a'])), kind)
  g.boss.nextAttackAt = Infinity
  return g
}
function curse(g: Game, id: string, kind: ItemKind) {
  const item = give(g, id, kind)
  g.items[item].cursed = true
  return item
}
function mob(g: Game, pos: Vec, hp = 100) {
  const id = `m${g.nextId++}`
  g.mobs[id] = { id, pos, angle: 0, hp, emergesAt: 0, readyAt: 0, bite: null }
  return id
}
function slam(g: Game, at: Vec, damage = 35): number {
  const attack: Attack = { id: g.nextId++, kind: 'slam', zone: { shape: 'circle', at, r: 2.5 }, windup: 1, damage }
  g.boss.recent.push(attack)
  return attack.id
}
const lost = (g: Game, f: () => void) => {
  const before = g.boss.hp
  f()
  return before - g.boss.hp
}

test('a run starts with four monsters with a split between each, and goes on after the last', () => {
  const g = fight('a')
  const met: string[] = []
  for (let i = 0; i < 7; i++) {
    met.push(g.phase === 'fight' ? g.boss.kind : g.phase)
    if (g.phase === 'loot') setReady(g, 'a', true)
    else g.boss.hp = 0
    run(g, 0.05)
  }
  expect(met).toEqual(['crustjaw', 'loot', 'cursed', 'loot', 'mourngale', 'loot', 'tollkeeper'])
  expect([g.phase, g.run.length]).toEqual(['loot', 5])
})

test('every fight is tougher than the last, and all but the first have a weak point', () => {
  const hp: number[] = []
  const g = fight('a')
  for (const kind of [...g.run]) {
    expect(g.boss.kind).toBe(kind)
    expect(g.boss.weakHp).toBe(kind === 'crustjaw' ? 0 : CFG.weakHp)
    hp.push(g.boss.maxHp)
    g.boss.hp = 0
    run(g, 0.05)
    setReady(g, 'a', true)
    run(g, 0.05)
  }
  expect(hp).toEqual([...hp].sort((a, b) => a - b))
  expect(new Set(hp).size).toBe(4)
})

test('each fight teaches the boss anew', () => {
  const g = fight('a')
  g.dealt.slash = 500
  g.boss.hp = 0
  run(g, 0.05)
  setReady(g, 'a', true)
  run(g, 0.05)
  expect(g.boss.resist).toBe('slash')
  expect(g.dealt).toEqual({ slash: 0, blunt: 0, pierce: 0 })
})

test.each([['crustjaw', undefined], ['cursed', true]] as const)('parts broken off %s drop loot with cursed: %s', (kind, cursed) => {
  const g = facing(kind)
  g.boss.parts.horn = 1
  hitBoss(g, 'a', 'longsword', 'horn')
  const [item] = Object.values(g.items)
  expect(item.kind).toBe('lance')
  expect(item.cursed).toBe(cursed)
})

test('beating the cursed boss adds its heart to the split, once', () => {
  const g = facing('cursed')
  g.boss.hp = 0
  run(g, 0.05)
  expect(Object.values(g.items).map((i) => i.kind).sort()).toEqual(['charm', 'heart'])
  const first = fight('a')
  first.boss.hp = 0
  run(first, 0.05)
  expect(Object.values(first.items).map((i) => i.kind)).toEqual(['charm'])
})

test('cursed loot hits 40% harder', () => {
  const hit = (cursed: boolean) => {
    const g = facing('crustjaw')
    const item = give(g, 'a', 'lance')
    if (cursed) g.items[item].cursed = true
    return lost(g, () => hitBoss(g, 'a', 'lance', 'horn'))
  }
  expect(hit(false)).toBe(80)
  expect(hit(true)).toBeCloseTo(112)
})

test('the item named in a hit is the one that recharges', () => {
  const g = facing('crustjaw')
  const plain = give(g, 'a', 'lance')
  const cursed = curse(g, 'a', 'lance')
  expect(lost(g, () => hitBoss(g, 'a', 'lance', 'horn', [], cursed))).toBeCloseTo(112)
  expect(g.players.a.cooldowns[cursed]).toBeGreaterThan(g.time)
  expect(g.players.a.cooldowns[plain]).toBeUndefined()
  expect(hitBoss(g, 'a', 'lance', 'horn', [], cursed)).toEqual([])
  expect(hitBoss(g, 'a', 'lance', 'horn', [], 'made-up')).toEqual([])
})

test('full hands keep what they hold, however good the loot on the ground is', () => {
  const g = facing('tollkeeper')
  const held = [give(g, 'a', 'whip'), give(g, 'a', 'charm')]
  const bell = drop(g, 'bell', { ...g.players.a.pos })
  expect(pickUp(g, 'a', bell)).toBe(false)
  expect(g.players.a.items).toEqual(held)
})

test.each([0, 1] as const)('a swap trades exactly the item you chose (%s)', (slot) => {
  const g = facing('tollkeeper')
  const held = [give(g, 'a', 'whip'), give(g, 'a', 'lance')]
  const at = { ...g.players.a.pos }
  const bell = drop(g, 'bell', at)
  expect(pickUp(g, 'a', bell, slot)).toBe(true)
  expect(g.players.a.items[slot]).toBe(bell)
  expect(g.players.a.items[1 - slot]).toBe(held[1 - slot])
  expect(g.items[held[slot]].pos).toEqual(at)
  expect(g.items[bell].pos).toBe(null)
})

test('a swap with a free hand gives nothing up', () => {
  const g = facing('tollkeeper')
  const whip = give(g, 'a', 'whip')
  const bell = drop(g, 'bell', { ...g.players.a.pos })
  expect(pickUp(g, 'a', bell, 0)).toBe(true)
  expect(g.players.a.items).toEqual([whip, bell])
})

test('a cursed whip reaches farther and pulls surviving crustlings in, calling off their bites', () => {
  const g = facing('tollkeeper')
  g.boss.pos = { x: 0, z: -9 }
  const from = g.players.a.pos
  const far = mob(g, { x: 0, z: from.z + 6.5 - CFG.bossBody + CFG.swarm.r + CFG.lagReach - 0.1 })
  const biting = mob(g, { x: 3, z: from.z })
  const bite: Attack = { id: g.nextId++, kind: 'bite', mob: biting, zone: { shape: 'circle', at: from, r: 1 }, windup: 1, damage: 8 }
  g.mobs[biting].bite = bite.id
  g.bites.push(bite)
  expect(hitBoss(g, 'a', 'whip', null, [far])).toEqual([])
  const events = hitBoss(g, 'a', 'whip', null, [far, biting], curse(g, 'a', 'whip'))
  expect(events.filter((e) => e.e === 'mobhit').map((e) => e.e === 'mobhit' && e.pulled)).toEqual([true, true])
  for (const id of [far, biting]) expect(dist(g.mobs[id].pos, from)).toBeLessThan(2)
  expect(g.mobs[biting].bite).toBeNull()
  expect(g.bites).toEqual([])
})

test('each hit blocked with a cursed shield strengthens the next bash, up to three', () => {
  const g = facing('tollkeeper')
  const shield = curse(g, 'a', 'shield')
  g.boss.tearAt = Infinity
  const plain = lost(g, () => hitBoss(g, 'a', 'shield', 'horn', [], shield))
  for (let i = 0; i < 5; i++) block(g, 'a', slam(g, g.players.a.pos), shield)
  expect(g.items[shield].charge).toBe(3)
  g.time += 10
  expect(lost(g, () => hitBoss(g, 'a', 'shield', 'horn', [], shield))).toBeCloseTo(plain * 2.5)
  g.time += 10
  expect(lost(g, () => hitBoss(g, 'a', 'shield', 'horn', [], shield))).toBeCloseTo(plain)
})

test('one attack counts as one block, and only for a cursed shield', () => {
  const g = facing('tollkeeper')
  const shield = curse(g, 'a', 'shield')
  const id = slam(g, g.players.a.pos)
  expect(block(g, 'a', id, shield)).toEqual([{ e: 'block', id: 'a', charge: 1 }])
  expect(block(g, 'a', id, shield)).toEqual([])
  expect(hurt(g, 'a', id)).toEqual([])
  expect(block(g, 'a', 999, shield)).toEqual([])
  expect(block(g, 'a', slam(g, g.players.a.pos), give(g, 'a', 'shield'))).toEqual([])
  expect(block(g, 'a', slam(g, g.players.a.pos), 'constructor')).toEqual([])
})

test('a cursed lance recharges in half the time after a kill or an open wound', () => {
  const wait = (setUp: (g: Game) => string[], part: 'horn' | null) => {
    const g = facing('tollkeeper')
    const mobs = setUp(g)
    const lance = curse(g, 'a', 'lance')
    const events = hitBoss(g, 'a', 'lance', part, mobs, lance)
    return [g.players.a.cooldowns[lance] - g.time, events.some((e) => e.e === 'recharge' && e.item === lance && e.cut === 3)]
  }
  expect(wait(() => [], 'horn')).toEqual([6, false])
  expect(wait((g) => [mob(g, { x: 0, z: 4 }, 500)], null)).toEqual([6, false])
  expect(wait((g) => [mob(g, { x: 0, z: 4 }, 10)], null)).toEqual([3, true])
  expect(wait((g) => ((g.boss.wounds.horn.openUntil = Infinity), []), 'horn')).toEqual([3, true])
})

test('the heart saves its holder once, on the spot', () => {
  const g = facing('tollkeeper', 'a', 'b')
  const heart = give(g, 'a', 'heart')
  g.players.a.hp = 5
  expect(hurt(g, 'a', slam(g, g.players.a.pos))).toEqual([{ e: 'heart', id: 'a' }])
  expect(g.players.a).toMatchObject({ statue: false, hp: CFG.revive.hp, items: [], stats: { falls: 0 } })
  expect(g.items[heart]).toBeUndefined()
  g.players.a.hp = 5
  expect(hurt(g, 'a', slam(g, g.players.a.pos))).toEqual([{ e: 'fall', id: 'a' }])
})

test('the split offers three different upgrades, and the pick lasts for the run', () => {
  const g = fight('a')
  let i = 0
  openSplit(g, () => [0.1, 0.7, 0.4, 0.9, 0.2][i++ % 5])
  const { offers } = g.players.a
  expect(new Set(offers).size).toBe(3)
  pickUpgrade(g, 'a', offers[0])
  expect(g.players.a.pick).toBe(null)
  g.phase = 'loot'
  pickUpgrade(g, 'a', offers[0])
  pickUpgrade(g, 'a', offers[2])
  const other = (Object.keys(CFG.upgrades) as UpgradeKind[]).find((u) => !offers.includes(u))!
  pickUpgrade(g, 'a', other)
  settleLoot(g, half)
  expect(g.players.a).toMatchObject({ upgrades: [offers[2]], offers: [], pick: null })
})

test('without a pick, luck chooses one of the three', () => {
  const g = fight('a')
  openSplit(g, half)
  const { offers } = g.players.a
  settleLoot(g, () => 0.99)
  expect(g.players.a.upgrades).toEqual([offers[2]])
})

test('loot claims still work next to upgrades', () => {
  const g = fight('a')
  openSplit(g, half)
  g.phase = 'loot'
  const [charm] = Object.keys(g.items)
  toggleClaim(g, 'a', charm)
  settleLoot(g, half)
  expect(g.players.a.items).toEqual([charm])
})

function upgraded(...upgrades: UpgradeKind[]) {
  const g = facing('crustjaw')
  g.players.a.upgrades = upgrades
  return g
}

test('tough adds 30 health per pick, from the start of the next fight', () => {
  const g = upgraded('tough', 'tough')
  expect(maxHp(g.players.a)).toBe(160)
  g.boss.hp = 0
  run(g, 0.05)
  g.players.a.offers = ['strong']
  setReady(g, 'a', true)
  run(g, 0.05)
  expect(g.players.a.hp).toBe(160)
})

test('strong raises starting weapon damage and savage raises loot damage', () => {
  const dealt = (up: UpgradeKind[], weapon: 'longsword' | 'whip') => {
    const g = upgraded(...up)
    give(g, 'a', 'whip')
    return lost(g, () => hitBoss(g, 'a', weapon, 'horn'))
  }
  expect(dealt(['strong'], 'longsword')).toBeCloseTo(12)
  expect(dealt(['strong', 'strong'], 'longsword')).toBeCloseTo(14)
  expect(dealt(['strong'], 'whip')).toBeCloseTo(60)
  expect(dealt(['savage'], 'whip')).toBeCloseTo(72)
  expect(dealt(['savage'], 'longsword')).toBeCloseTo(10)
})

test('quick hands speeds up loot only, and light feet speeds up walking and dodging', () => {
  const p = upgraded('quick', 'light').players.a
  expect(cooldownOf(p, 'whip')).toBeCloseTo(4 / 1.15)
  expect(cooldownOf(p, 'longsword')).toBe(0.5)
  expect(walkSpeed(p)).toBeCloseTo(5.5)
  expect(dodgeCooldown(p)).toBeCloseTo(0.8)
})

test('breaker speeds up parts and wounds, not the health bar', () => {
  const g = upgraded('breaker')
  const part = g.boss.parts.horn
  expect(lost(g, () => hitBoss(g, 'a', 'longsword', 'horn'))).toBeCloseTo(10)
  expect(part - g.boss.parts.horn).toBeCloseTo(13)
  expect(g.boss.wounds.horn.tear).toBeCloseTo(13)
})

test('caretaker heals more and revives faster', () => {
  const g = facing('crustjaw', 'a', 'b')
  g.players.a.upgrades = ['caretaker']
  give(g, 'a', 'charm')
  g.players.a.hp = 1
  expect(useCharm(g, 'a')).toMatchObject([{ e: 'heal', amount: 90 }])
  expect(g.players.a.hp).toBe(91)
  g.players.b.statue = true
  g.players.b.pos = { ...g.players.a.pos }
  run(g, 2.1)
  expect(g.players.b.statue).toBe(true)
  run(g, 0.1)
  expect(g.players.b.statue).toBe(false)
})

test('daredevil makes close calls worth a second more', () => {
  const g = upgraded('daredevil')
  give(g, 'a', 'whip')
  expect(closeCall(g, 'a', slam(g, { x: 9, z: 9 }))).toMatchObject([{ e: 'risk', cut: 3 }])
})

test('a ring zone covers the band, not the hole or the outside', () => {
  const ring = { shape: 'ring', at: { x: 1, z: 0 }, inner: 3, r: 6 } as const
  expect([2, 3.9, 4.1, 6.9, 7.1].map((x) => inZone({ x, z: 0 }, ring))).toEqual([false, false, true, true, false])
})

/** Plays a monster with a fixed roll and returns its first attack and everything chained to it. */
function attacks(kind: MonsterKind, roll: number, setUp: (g: Game) => void = () => {}, ...ids: string[]) {
  const g = facing(kind, ...ids)
  g.boss.nextAttackAt = 0
  setUp(g)
  const all: Attack[] = []
  for (let t = 0; t < 12; t += 0.05) {
    g.time += 0.05
    for (const e of stepBoss(g, 0.05, () => roll)) if (e.e === 'attack') all.push(e.attack)
  }
  const end = all.findIndex((a, i) => i > 0 && !a.echo)
  return all.slice(0, end < 0 ? undefined : end)
}
/** A roll that makes the monster choose this move. */
function rollFor(kind: MonsterKind, move: string) {
  let sum = 0
  for (const [k, odds] of MONSTERS[kind].moves) {
    if (k === move) return sum + odds / 2
    sum += odds
  }
  throw new Error(`${kind} has no ${move}`)
}

test('every monster has its own moves, and their odds add up', () => {
  for (const kind of Object.keys(MONSTERS) as MonsterKind[]) expect(MONSTERS[kind].moves.reduce((sum, [, odds]) => sum + odds, 0)).toBeCloseTo(1)
  const moves = (kind: MonsterKind) => MONSTERS[kind].moves.map(([k]) => k)
  expect(moves('mourngale')).toEqual(['dive', 'volley', 'shriek', 'hail'])
  expect(moves('tollkeeper')).toEqual(['grasp', 'toll', 'slam', 'hail'])
})

test('the toll sends rings outward, each starting where the last one ended', () => {
  const rings = attacks('tollkeeper', rollFor('tollkeeper', 'toll'))
  expect(rings.map((a) => a.kind)).toEqual(['toll', 'toll', 'toll'])
  rings.forEach((a, i) => {
    if (a.zone.shape !== 'ring') throw new Error('expected a ring')
    expect([a.zone.inner, a.zone.r]).toEqual(CFG.attacks.toll.rings[i])
    if (i) expect(a.zone.inner).toBe(CFG.attacks.toll.rings[i - 1][1])
  })
  // Leaving a ring on foot has to be possible in the warning time.
  for (const [inner, r] of CFG.attacks.toll.rings.slice(1)) expect((r - inner) / 2).toBeLessThan(CFG.walk * CFG.attacks.toll.repeat)
})

test('hands reach for every standing hunter, again and again', () => {
  const grasps = attacks('tollkeeper', rollFor('tollkeeper', 'grasp'), (g) => {
    g.players.b.pos = { x: 5, z: 5 }
    g.players.c.statue = true
  }, 'a', 'b', 'c').filter((a) => !a.finisher)
  expect(grasps).toHaveLength(3)
  for (const a of grasps) {
    if (a.zone.shape !== 'many') throw new Error('expected many zones')
    expect(a.zone.zones).toHaveLength(2)
    expect(inZone({ x: 5, z: 5 }, a.zone)).toBe(true)
    expect(inZone({ x: -8, z: 5 }, a.zone)).toBe(false)
  }
})

test('mourngale dives at whoever stands alone, lands there, and dives again', () => {
  const dives = attacks('mourngale', rollFor('mourngale', 'dive'), (g) => {
    g.players.a.threat = 100
    g.players.b.pos = { x: 1, z: 3 }
    g.players.c.pos = { x: 8, z: 4 }
  }, 'a', 'b', 'c').filter((a) => !a.finisher)
  expect(dives.map((a) => a.kind)).toEqual(['dive', 'dive'])
  expect(dives[0].zone).toMatchObject({ shape: 'circle', at: { x: 8, z: 4 } })
  const g = facing('mourngale')
  g.boss.nextAttackAt = 0
  g.players.a.pos = { x: 7, z: 2 }
  stepBoss(g, 0.05, () => 0)
  g.time += 2
  stepBoss(g, 0.05, () => 0)
  expect(g.boss.pos).toEqual({ x: 7, z: 2 })
})

test('a taunt beats the urge to dive at loners', () => {
  const [dive] = attacks('mourngale', 0, (g) => {
    g.players.b.pos = { x: 9, z: 0 }
    g.boss.target = 'a'
    g.boss.targetUntil = Infinity
  }, 'a', 'b')
  expect(dive.zone).toMatchObject({ at: { x: 0, z: 3 } })
})

test('feathers fan out toward the target, with more of them below half health', () => {
  const lanes = (part: number) => {
    const [a] = attacks('mourngale', rollFor('mourngale', 'volley'), (g) => void Object.assign(g.boss, { hp: g.boss.maxHp * part, roars: 1 }))
    if (a.zone.shape !== 'many') throw new Error('expected many zones')
    expect(inZone({ x: 0, z: 6 }, a.zone)).toBe(true)
    return a.zone.zones.length
  }
  expect([lanes(1), lanes(0.4)]).toEqual([3, 5])
})

test('the shriek is safe only up close or far away', () => {
  const [a] = attacks('mourngale', rollFor('mourngale', 'shriek'))
  expect([2, 5, 11.5].map((z) => inZone({ x: 0, z }, a.zone))).toEqual([false, true, false])
})

test('later monsters hit harder', () => {
  const [plain] = attacks('crustjaw', 0)
  const [toll] = attacks('tollkeeper', rollFor('tollkeeper', 'slam'))
  expect(plain.kind).toBe(toll.kind)
  expect(toll.damage).toBeGreaterThan(plain.damage)
})

test('the tollkeeper calls tougher mourners, and mourngale hunts alone', () => {
  const g = facing('tollkeeper')
  g.boss.hp = 1
  expect(run(g, 0.05)).toContainEqual({ e: 'swarm' })
  for (const m of Object.values(g.mobs)) expect(m.hp).toBe(100)
  const lone = facing('mourngale')
  lone.boss.hp = 1
  expect(run(lone, 0.05)).not.toContainEqual({ e: 'swarm' })
})

test('the cursed version of something you hold replaces it by itself, but only that', () => {
  const g = facing('cursed')
  const at = { ...g.players.a.pos }
  const lance = give(g, 'a', 'lance')
  const whip = give(g, 'a', 'whip')
  const better = drop(g, 'whip', at)
  g.items[better].cursed = true
  const other = drop(g, 'shield', at)
  g.items[other].cursed = true
  expect(pickUp(g, 'a', other)).toBe(false)
  expect(pickUp(g, 'a', better)).toBe(true)
  expect(g.players.a.items).toEqual([lance, better])
  expect(g.items[whip].pos).toEqual(at)
  // Not back again, and not for a second cursed one.
  expect(pickUp(g, 'a', whip)).toBe(false)
  const twin = drop(g, 'whip', at)
  g.items[twin].cursed = true
  expect(pickUp(g, 'a', twin)).toBe(false)
})

test('Light feet never makes the dodge recharge faster than half a second', () => {
  const g = fight('a')
  g.players.a.upgrades = Array(3).fill('light')
  expect(dodgeCooldown(g.players.a)).toBeCloseTo(1 / 1.75)
  g.players.a.upgrades = Array(20).fill('light')
  expect(dodgeCooldown(g.players.a)).toBe(0.5)
  expect(dodgeCooldown(g.players.a)).toBeGreaterThan(CFG.dodge.time)
})
