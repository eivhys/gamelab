import { expect, test } from 'vitest'
import { stepBoss, topple } from '../src/game/boss'
import { CFG, MONSTERS } from '../src/game/config'
import { dist, inZone } from '../src/game/geometry'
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

/** Ends an attack that's already under way, so only what follows it is left to watch. */
function finish(g: Game, attack: Omit<Attack, 'id' | 'windup' | 'damage'>, rng = () => 0.5) {
  g.boss.attack = { id: g.nextId++, windup: 1, damage: 1, ...attack }
  g.boss.attackEnds = g.time
  return run(g, 0.05, rng)
}
const aimOf = (a: Attack) => {
  const lanes = a.zone.shape === 'many' ? a.zone.zones : [a.zone]
  const mid = lanes[(lanes.length - 1) / 2]
  return mid.shape === 'lane' ? Math.atan2(mid.to.x - mid.from.x, mid.to.z - mid.from.z) : NaN
}

test('the afterburner leaves a burning lane under every dive', () => {
  const g = mecha(fight('a'), 'mourngale')
  finish(g, { kind: 'dive', zone: { shape: 'circle', at: { x: 0, z: 8 }, r: 2.6 } })
  expect(g.fires.length).toBe(Math.floor(8 / CFG.fire.gap))
  for (const f of g.fires) {
    expect(f.pos.x).toBeCloseTo(0)
    expect(f.pos.z).toBeGreaterThan(0)
    expect(f.pos.z).toBeLessThanOrEqual(8)
    expect(f.until - f.from).toBeCloseTo(CFG.fire.trail)
  }
})

test('without its plume, a mecha Mourngale dives without fire', () => {
  const g = mecha(fight('a'), 'mourngale')
  g.boss.parts.tail = 0
  finish(g, { kind: 'dive', zone: { shape: 'circle', at: { x: 0, z: 8 }, r: 2.6 } })
  expect(g.fires).toEqual([])
})

/** Mourngale's odds are dive 0.3, volley 0.2, shriek 0.2, and hail 0.3. */
const volley = () => 0.4

test('the feather gatling fires three fans, turning the same way each time', () => {
  const g = mecha(fight('a'), 'mourngale')
  g.boss.nextAttackAt = 0
  const fans = [...run(g, 0.05, volley), ...run(g, 1.2 + 0.8 + 0.8 + 0.1, volley)]
  expect(fans.map((a) => [a.kind, a.windup, !!a.echo])).toEqual([['volley', 1.2, false], ['volley', 0.8, true], ['volley', 0.8, true]])
  expect(aimOf(fans[1]) - aimOf(fans[0])).toBeCloseTo(0.63)
  expect(aimOf(fans[2]) - aimOf(fans[1])).toBeCloseTo(0.63)
})

test('without its ribs, a mecha Mourngale fires one fan', () => {
  const g = mecha(fight('a'), 'mourngale')
  g.boss.parts.shell = 0
  g.boss.nextAttackAt = 0
  expect([...run(g, 0.05, volley), ...run(g, 1.6, volley)].map((a) => !!a.echo)).toEqual([false])
})

test('a topple ends the gatling between bursts', () => {
  const g = mecha(fight('a'), 'mourngale')
  g.boss.nextAttackAt = 0
  expect([...run(g, 0.05, volley), ...run(g, 1.25, volley)].length).toBe(2)
  topple(g)
  // Dives from here on. A dive can end in one fan as its finisher, so any other fan would be a leftover burst.
  expect(run(g, 8, () => 0.1).filter((a) => a.kind === 'volley' && !a.finisher)).toEqual([])
})

/** The Stag's odds are stampede 0.35, toss 0.2, hail 0.25, and dive 0.2. */
const toss = () => 0.4
const stampedeTo = (z: number): Omit<Attack, 'id' | 'windup' | 'damage'> => ({ kind: 'stampede', zone: { shape: 'lane', from: { x: 0, z: 0 }, to: { x: 0, z }, w: 2.6 } })

test('saw antlers fly out along two lanes and come back once', () => {
  const g = mecha(fight('a'), 'stag')
  g.boss.nextAttackAt = 0
  const [out] = run(g, 0.05, toss)
  const lanes = out.zone.shape === 'many' ? out.zone.zones : []
  // One from each antler, 1.2 to either side of its head.
  expect(lanes.map((l) => (l.shape === 'lane' ? [l.w, l.from.x, l.from.z].map((n) => +n.toFixed(2)) : []))).toEqual([[1.4, -1.2, 0], [1.4, 1.2, 0]])
  expect(out.back).toBeUndefined()
  const [back, ...more] = run(g, 1.1 + 0.9 + 0.05, toss)
  expect(back).toMatchObject({ kind: 'toss', zone: out.zone, windup: 0.9, back: true })
  expect(more.filter((a) => a.back)).toEqual([])
})

for (const z of [3, 8, CFG.arena - 0.5])
  test(`saw antlers cross where their target stands, ${z} units away`, () => {
    const g = mecha(fight('a'), 'stag')
    g.players.a.pos = { x: 0, z }
    g.boss.nextAttackAt = 0
    const [out] = run(g, 0.05, toss)
    const lanes = out.zone.shape === 'many' ? out.zone.zones : []
    expect(lanes.map((l) => inZone({ x: 0, z }, l))).toEqual([true, true])
    // A step to the side is the way out.
    expect(inZone({ x: 1.6, z }, out.zone)).toBe(false)
  })

test('without its antlers, a mecha Stag tosses the plain way', () => {
  const g = mecha(fight('a'), 'stag')
  g.boss.parts.horn = 0
  g.boss.nextAttackAt = 0
  const [out] = run(g, 0.05, toss)
  expect(out.zone.shape).toBe('arc')
  expect(run(g, 1.15, toss).filter((a) => a.back)).toEqual([])
})

test('a rocket stampede bounces off the wall and comes back once', () => {
  const g = mecha(fight('a'), 'stag')
  const [back] = finish(g, stampedeTo(CFG.arena))
  expect(back).toMatchObject({ kind: 'stampede', windup: 0.9, back: true, echo: true })
  const lane = back.zone.shape === 'lane' ? back.zone : null
  expect(lane?.from).toEqual({ x: 0, z: CFG.arena })
  expect(dist(lane!.to, { x: 0, z: 0 })).toBeLessThanOrEqual(CFG.arena + 0.01)
  expect(dist(lane!.from, lane!.to)).toBeGreaterThan(CFG.arena)
  const fires = g.fires.length
  expect(run(g, 0.95).filter((a) => a.back)).toEqual([])
  // The second leg burns too.
  expect(g.fires.length).toBeGreaterThan(fires)
})

test('a tree knocks a rocket stampede down on its second leg', () => {
  const g = mecha(fight('a'), 'stag')
  const [back] = finish(g, stampedeTo(CFG.arena))
  const lane = back.zone.shape === 'lane' ? back.zone : null
  g.trees = [{ pos: { x: (lane!.from.x + lane!.to.x) / 2, z: (lane!.from.z + lane!.to.z) / 2 }, growsAt: 0 }]
  run(g, 0.95)
  expect(g.boss.toppledUntil).toBeGreaterThan(g.time)
})

test('without its hind legs, a mecha Stag stops at the wall', () => {
  const g = mecha(fight('a'), 'stag')
  g.boss.parts.tail = 0
  expect(finish(g, stampedeTo(CFG.arena)).filter((a) => a.back)).toEqual([])
})

test('a topple calls off the second leg', () => {
  const g = mecha(fight('a'), 'stag')
  finish(g, stampedeTo(CFG.arena))
  const fires = g.fires.length
  topple(g)
  expect(g.boss.attack).toBeNull()
  run(g, 2)
  expect(g.fires.length).toBeLessThanOrEqual(fires)
})

test('sonar is one of a mecha Gnawdeep\'s attacks until its snout breaks', () => {
  const g = mecha(fight('a'), 'gnawdeep')
  expect(kinds(g)).toContain('sonar')
  g.boss.nextAttackAt = 0
  // Odds are burrow 0.28, rampage 0.2, hail 0.2, roar 0.12, and sonar 0.2.
  const [ping] = run(g, 0.05, () => 0.9)
  expect(ping).toMatchObject({ kind: 'sonar', windup: 1.6, zone: { shape: 'circle', at: { x: 0, z: 0 }, r: CFG.arena + 0.5 } })
  g.boss.parts.horn = 0
  expect(kinds(g)).not.toContain('sonar')
})

function tunnel(g: Game, seconds: number) {
  g.boss.pos = { x: 0, z: -11 }
  g.players.a.pos = { x: 0, z: 11 }
  g.boss.under = g.time + CFG.burrow.time
  return run(g, seconds)
}

test('a tunneling mecha Gnawdeep leaves mines along its path', () => {
  const g = mecha(fight('a'), 'gnawdeep')
  const mines = tunnel(g, 1.2)
  expect(mines.map((a) => [a.kind, a.windup])).toEqual([['mine', 2.5], ['mine', 2.5], ['mine', 2.5]])
  const at = mines.map((a) => (a.zone.shape === 'circle' ? a.zone.at.z : NaN))
  expect(at[0]).toBeLessThan(at[1])
  expect(at[1]).toBeLessThan(at[2])
  // Laying mines doesn't interrupt the tunneling.
  expect(g.boss.attack).toBeNull()
  expect(g.boss.under).not.toBeNull()
  expect(g.boss.recent.filter((a) => a.kind === 'mine').length).toBe(3)
})

test('without its tail claw, a mecha Gnawdeep leaves no mines', () => {
  const g = mecha(fight('a'), 'gnawdeep')
  g.boss.parts.tail = 0
  expect(tunnel(g, 1.2)).toEqual([])
})

test('a topple defuses the mines', () => {
  const g = mecha(fight('a'), 'gnawdeep')
  tunnel(g, 1.2)
  g.boss.under = null
  topple(g)
  expect(g.boss.recent.filter((a) => a.kind === 'mine')).toEqual([])
})

/** A mecha Tollkeeper's odds are grasp 0.24, toll 0.24, slam 0.08, hail 0.24, and beam 0.2. */
const beam = () => 0.9
const toll = () => 0.3
/** Everything that happens, not only the attacks. */
function watch(g: Game, seconds: number, rng: () => number) {
  const events = []
  const end = g.time + seconds
  while (g.time < end - 1e-9) {
    g.time += 0.05
    events.push(...stepBoss(g, 0.05, rng))
  }
  return events
}

test('the searchlight turns around a mecha Tollkeeper, one step at a time', () => {
  const g = mecha(fight('a'), 'tollkeeper')
  g.boss.nextAttackAt = 0
  const beams = [...run(g, 0.05, beam), ...run(g, 1.2 + 7 * 0.45 + 0.1, beam)]
  expect(beams.map((a) => a.kind)).toEqual(Array(8).fill('beam'))
  expect(beams.map((a) => a.windup)).toEqual([1.2, ...Array(7).fill(0.45)])
  expect(aimOf(beams[0])).toBeCloseTo(0)
  beams.slice(1).forEach((a, i) => expect(aimOf(a)).toBeCloseTo(Math.atan2(Math.sin((i + 1) * 0.5), Math.cos((i + 1) * 0.5))))
  const lane = beams[0].zone.shape === 'lane' ? beams[0].zone : null
  expect([lane?.w, dist(lane!.from, lane!.to)]).toEqual([2, CFG.arena * 2])
})

test('without its chain, a mecha Tollkeeper has no searchlight', () => {
  const g = mecha(fight('a'), 'tollkeeper')
  g.boss.parts.tail = 0
  expect(kinds(g)).not.toContain('beam')
})

test('a topple switches the searchlight off mid-turn', () => {
  const g = mecha(fight('a'), 'tollkeeper')
  g.boss.nextAttackAt = 0
  run(g, 0.05, beam)
  run(g, 1.3, beam)
  topple(g)
  // Hands from here on, so any beam would be a leftover.
  expect(run(g, 6, () => 0.1).filter((a) => a.kind === 'beam')).toEqual([])
})

test('the magnet toll drags everyone in once, before the first ring', () => {
  const g = mecha(fight('a'), 'tollkeeper')
  g.boss.nextAttackAt = 0
  const events = [...watch(g, 0.05, toll), ...watch(g, 1.3 + 0.8 + 0.8, toll)]
  expect(events.filter((e) => e.e === 'attack').length).toBe(3)
  expect(events.filter((e) => e.e === 'pull')).toEqual([{ e: 'pull', to: { x: 0, z: 0 } }])
  expect(events[0].e).toBe('attack')
  expect(events[1].e).toBe('pull')
})

test('without its bell, a mecha Tollkeeper tolls without the pull', () => {
  const g = mecha(fight('a'), 'tollkeeper')
  g.boss.parts.horn = 0
  g.boss.nextAttackAt = 0
  expect(watch(g, 0.05, toll).map((e) => e.e)).toEqual(['attack'])
})

test('a cursed mecha Crustjaw has both kits at once', () => {
  const g = mecha(fight('a'), 'cursed')
  const monster = monsterOf(g.boss)
  expect(kinds(g)).toEqual(['slam', 'charge', 'glitch', 'hail', 'roar'])
  expect(monster.chain?.charge).toEqual([2, 3])
  expect(monster.swarm?.name).toBe('crustling')
  expect([monster.walk, monster.gap]).toEqual([MONSTERS.cursed.walk, MONSTERS.cursed.gap])
  expect([armed(g.boss, 'missiles'), armed(g.boss, 'flame')]).toEqual([true, true])
  // Its roars come at 60% and 30% of its health.
  g.boss.hp = g.boss.maxHp * 0.55
  g.boss.nextAttackAt = 0
  const [roar] = run(g, 0.05)
  expect(roar.kind).toBe('roar')
  expect(run(g, roar.windup + 0.05)[0].kind).toBe('flame')
})

test('a cursed mecha Crustjaw fires its missiles in rows', () => {
  const g = mecha(fight('a'), 'cursed')
  g.boss.nextAttackAt = 0
  // Odds are slam 0.24, charge 0.21, glitch 0.24, hail 0.21, and roar 0.10.
  const [first] = run(g, 0.05, () => 0.8)
  expect(first.kind).toBe('hail')
  expect(g.boss.hail?.left).toBe(CFG.attacks.hail.rows - 1)
})

/** A monster that has only just got up, which a plain break can't knock over. */
function steady(g: Game) {
  g.boss.toppleReadyAt = Infinity
  return g
}

test('breaking the shell ends a barrage, even when the monster has only just got up', () => {
  const g = steady(mecha(fight('a'), 'crustjaw'))
  g.boss.nextAttackAt = 0
  run(g, 0.05, () => 0.75)
  expect(g.boss.hail).not.toBeNull()
  expect(snap(g, 'shell')).toContainEqual({ e: 'topple' })
  expect(g.boss.hail).toBeNull()
  expect(run(g, 8, () => 0.75).filter((a) => a.kind === 'hail')).toEqual([])
})

test('breaking the ribs ends the gatling between bursts, even when it has only just got up', () => {
  const g = steady(mecha(fight('a'), 'mourngale'))
  g.boss.nextAttackAt = 0
  expect([...run(g, 0.05, volley), ...run(g, 1.25, volley)].length).toBe(2)
  snap(g, 'shell')
  expect(run(g, 8, () => 0.1).filter((a) => a.kind === 'volley' && !a.finisher)).toEqual([])
})

test('breaking the chain ends the searchlight, even when it has only just got up', () => {
  const g = steady(mecha(fight('a'), 'tollkeeper'))
  g.boss.nextAttackAt = 0
  run(g, 0.05, beam)
  run(g, 1.3, beam)
  snap(g, 'tail')
  expect(run(g, 8, beam).filter((a) => a.kind === 'beam')).toEqual([])
})

test('breaking the horn calls off flames that are already on their way', () => {
  const g = steady(mecha(fight('a'), 'crustjaw'))
  const roar = roared(g)
  expect(run(g, roar.windup + 0.05)[0].kind).toBe('flame')
  snap(g, 'horn')
  run(g, 2)
  expect(g.fires).toEqual([])
})

test('a break leaves a plain monster on its feet when it has only just got up, and a mecha one down no longer', () => {
  expect(snap(steady(fight('a')), 'shell')).not.toContainEqual({ e: 'topple' })
  const g = mecha(fight('a'), 'crustjaw')
  topple(g)
  const until = g.boss.toppledUntil
  g.time += 1
  expect(snap(g, 'shell')).not.toContainEqual({ e: 'topple' })
  expect(g.boss.toppledUntil).toBe(until)
})

test('a mecha monster drops cursed loot, except the skull, which does no damage to curse', () => {
  const drops = (['horn', 'shell'] as const).flatMap((part) => {
    const g = mecha(fight('a'), 'gnawdeep')
    snap(g, part)
    return Object.values(g.items).filter((i) => i.pos).map((i) => [i.kind, !!i.cursed])
  })
  expect(drops).toEqual([['skull', false], ['plate', true]])
})
