import { CFG, MONSTERS, STAGES, STUNS } from './config'
import { ahead, angleTo, clampToArena, dist, inZone, turn } from './geometry'
import { clearOfTrees, plant, treeAhead, treesUp } from './terrain'
import type { Attack, AttackKind, Game, GameEvent, Player, Rng, Vec, Zone } from './types'

function chooseTarget(g: Game): Player | undefined {
  const b = g.boss
  const up = Object.values(g.players).filter((p) => !p.statue)
  const taunter = g.time < b.targetUntil ? up.find((p) => p.id === b.target) : undefined
  if (taunter) return taunter
  const top = up.sort((x, y) => y.threat - x.threat || dist(x.pos, b.pos) - dist(y.pos, b.pos))[0]
  const current = up.find((p) => p.id === b.target)
  // Two similar hitters would otherwise make the boss spin back and forth.
  return current && current.threat > 0 && top.threat < current.threat * CFG.threatLead ? current : top
}

/** Knocks the boss over, unless it only just got up. Running into a tree always does. */
export function topple(g: Game, tree?: Vec): GameEvent[] {
  const b = g.boss
  if (!tree && g.time < b.toppleReadyAt) return []
  b.recent = b.recent.filter((a) => a.id !== b.attack?.id && a.kind !== 'hail')
  b.hail = null
  b.attack = null
  // A tree only interrupts a stampede.
  if (!tree) b.chain = 0
  g.fires = g.fires.filter((f) => f.by || f.from <= g.time)
  b.toppledUntil = g.time + (tree ? CFG.tree.fall : CFG.wound.topple)
  b.toppleReadyAt = b.toppledUntil + CFG.wound.steady
  b.nextAttackAt = b.toppledUntil + 1
  return [{ e: 'topple', ...(tree && { tree }) }]
}

function light(g: Game, pos: Vec, from: number, time: number): void {
  g.fires.push({ id: g.nextId++, pos, r: CFG.fire.r, from, until: from + time })
}

/** The end of a stampede: a burning trail, or a broken tree and a long fall. */
function crash(g: Game, from: Vec, to: Vec): GameEvent[] {
  const angle = angleTo(from, to)
  const hit = treeAhead(g, from, angle, CFG.attacks.stampede.w)
  if (!hit) {
    g.boss.pos = { ...to }
    for (let d = CFG.fire.gap; d <= dist(from, to); d += CFG.fire.gap) light(g, ahead(from, angle, d), g.time, CFG.fire.trail)
    return []
  }
  g.boss.pos = ahead(to, angle, -(CFG.bossBody + CFG.tree.r))
  hit.tree.growsAt = null
  const at = { ...hit.tree.pos }
  if (g.trees.every((t) => t.growsAt === null)) g.trees = plant(g.time + CFG.tree.regrow, angle)
  return topple(g, at)
}

/** The hunter farthest from any teammate, unless someone is taunting. */
function chooseLoner(g: Game, target: Player): Player {
  if (g.time < g.boss.targetUntil) return target
  const up = Object.values(g.players).filter((p) => !p.statue)
  const apart = (p: Player) => Math.min(...up.filter((o) => o !== p).map((o) => dist(o.pos, p.pos)))
  return up.length < 2 ? target : up.reduce((a, b) => (apart(b) > apart(a) ? b : a))
}

type Move = Exclude<AttackKind, 'bite' | 'hail'>

/** Where an attack lands. `left` is how many follow-ups are still to come. */
function aimAt(g: Game, kind: Move, target: Player, raging: boolean, left: number): Zone {
  const b = g.boss
  const a = CFG.attacks
  const at = { ...b.pos }
  switch (kind) {
    case 'stampede': {
      b.angle = angleTo(b.pos, target.pos)
      let length = treeAhead(g, at, b.angle, a.stampede.w)?.along ?? CFG.arena * 2
      while (length > 0.5 && Math.hypot(...Object.values(ahead(at, b.angle, length))) > CFG.arena) length -= 0.25
      return { shape: 'lane', from: at, to: ahead(at, b.angle, length), w: a.stampede.w }
    }
    case 'toss':
      b.angle = angleTo(b.pos, target.pos)
      return { shape: 'arc', at, angle: b.angle, half: a.toss.half, r: a.toss.r }
    case 'charge': {
      b.angle = angleTo(b.pos, target.pos)
      let length = a.charge.length
      while (length > 0.5 && Math.hypot(...Object.values(ahead(at, b.angle, length))) > CFG.arena) length -= 0.25
      return { shape: 'lane', from: at, to: ahead(at, b.angle, length), w: a.charge.w }
    }
    case 'sweep':
      return { shape: 'arc', at, angle: b.angle + Math.PI, half: a.sweep.half, r: a.sweep.r }
    case 'dive': {
      const far = Object.values(g.players).filter((p) => !p.statue).sort((x, y) => dist(y.pos, b.pos) - dist(x.pos, b.pos))[0]
      const prey = b.kind !== 'stag' ? chooseLoner(g, target) : g.time < b.targetUntil ? target : far
      b.angle = angleTo(b.pos, prey.pos)
      return { shape: 'circle', at: { ...prey.pos }, r: a.dive.r }
    }
    case 'volley': {
      b.angle = angleTo(b.pos, target.pos)
      const lanes = raging ? a.volley.rageLanes : a.volley.lanes
      return { shape: 'many', zones: Array.from({ length: lanes }, (_, i) => ({ shape: 'lane', from: at, to: ahead(at, b.angle + (i - (lanes - 1) / 2) * a.volley.gap, a.volley.length), w: a.volley.w })) }
    }
    case 'roar':
      return { shape: 'circle', at, r: a.roar.r }
    case 'shriek':
      return { shape: 'ring', at, inner: a.shriek.inner, r: a.shriek.r }
    case 'grasp':
      return { shape: 'many', zones: Object.values(g.players).filter((p) => !p.statue).map((p) => ({ shape: 'circle', at: { ...p.pos }, r: a.grasp.r })) }
    case 'toll': {
      const [inner, r] = a.toll.rings[Math.max(0, a.toll.rings.length - 1 - left)]
      return { shape: 'ring', at, inner, r }
    }
    default:
      return { shape: 'circle', at: { ...target.pos }, r: a[kind].r }
  }
}

function chooseMove(g: Game, rng: Rng): Move | 'hail' {
  const b = g.boss
  // Never twice in a row. Otherwise anyone standing behind would block every other attack.
  const swept = b.recent.at(-1)?.kind === 'sweep'
  const sweep: Zone = { shape: 'arc', at: b.pos, angle: b.angle + Math.PI, half: CFG.attacks.sweep.half, r: CFG.attacks.sweep.r }
  if (!swept && Object.values(g.players).some((p) => !p.statue && inZone(p.pos, sweep))) return 'sweep'
  const { moves } = MONSTERS[b.kind]
  let roll = rng()
  return (moves.find(([, odds]) => (roll -= odds) < 0) ?? moves.at(-1)!)[0]
}

function begin(g: Game, kind: AttackKind, zone: Zone, windup: number, echo = false): GameEvent {
  const damage = Math.round(CFG.attacks[kind].damage * STAGES[g.stage].damage)
  const attack: Attack = { id: g.nextId++, kind, zone, windup, damage, ...(echo && { echo }) }
  g.boss.attack = attack
  g.boss.attackEnds = g.time + windup
  g.boss.recent = [...g.boss.recent, attack].slice(-20)
  return { e: 'attack', attack }
}

/** What falls next: a drop on a hunter with strays around it, or a row of graves with a gap. */
function hailZone(g: Game, rng: Rng): Zone {
  const b = g.boss
  const { r, rows, rowGap, spacing, strays } = CFG.attacks.hail
  const { left, angle } = b.hail!
  let spots: Vec[]
  if (b.kind === 'tollkeeper') {
    const line = ahead({ x: 0, z: 0 }, angle, (rows - left - (rows - 1) / 2) * rowGap)
    const gap = 2 + Math.floor(rng() * 4)
    spots = [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => i !== gap).map((i) => ahead(line, angle + Math.PI / 2, (i - 3.5) * spacing))
    spots = spots.filter((at) => Math.hypot(at.x, at.z) < CFG.arena + 0.5)
  } else {
    const up = Object.values(g.players).filter((p) => !p.statue)
    spots = Array.from({ length: strays }, () => ahead({ x: 0, z: 0 }, rng() * Math.PI * 2, Math.sqrt(rng()) * (CFG.arena - 1)))
    if (up.length) spots.unshift({ ...up[left % up.length].pos })
  }
  return { shape: 'many', zones: spots.map((at) => ({ shape: 'circle', at, r })) }
}

export function stepBoss(g: Game, dt: number, rng: Rng): GameEvent[] {
  const b = g.boss
  if (g.time < b.toppledUntil) return []
  const monster = MONSTERS[b.kind]
  const wild = g.time < b.enragedUntil
  const rage = wild ? CFG.frenzy : monster.rage && b.hp < b.maxHp * monster.rage.at ? monster.rage : null
  if (b.hail) {
    if (g.time < b.hail.nextAt) return []
    const zone = hailZone(g, rng)
    const event = begin(g, 'hail', zone, CFG.attacks.hail.windup)
    if (b.kind === 'stag' && zone.shape === 'many') for (const z of zone.zones) if (z.shape === 'circle') light(g, z.at, g.time + CFG.attacks.hail.windup, CFG.fire.ember)
    b.hail.nextAt = g.time + (b.kind === 'tollkeeper' ? CFG.attacks.hail.rowStep : CFG.attacks.hail.step) * (rage?.windup ?? 1)
    if (--b.hail.left <= 0) b.hail = null
    return [event]
  }
  const done = b.attack
  if (done) {
    if (g.time < b.attackEnds) return []
    b.attack = null
    if (done.kind === 'charge' && done.zone.shape === 'lane') b.pos = { ...done.zone.to }
    if (done.kind === 'dive' && done.zone.shape === 'circle') b.pos = clearOfTrees(g, { ...done.zone.at }, CFG.bossBody)
    if (done.kind === 'stampede' && done.zone.shape === 'lane') {
      const fell = crash(g, done.zone.from, done.zone.to)
      if (fell.length) return fell
    }
    // The curse replays the slam in the same place.
    if (done.kind === 'glitch') return [begin(g, 'slam', done.zone, CFG.attacks.glitch.repeat, true)]
    const next = b.chain > 0 && chooseTarget(g)
    if (next && (done.kind === 'charge' || done.kind === 'stampede' || done.kind === 'dive' || done.kind === 'grasp' || done.kind === 'toll')) {
      b.chain--
      b.target = next.id
      return [begin(g, done.kind, aimAt(g, done.kind, next, !!rage, b.chain), CFG.attacks[done.kind].repeat, true)]
    }
    // Stunned hunters get to move again before the next attack starts.
    b.nextAttackAt = g.time + Math.max((rage ?? monster).gap, STUNS[done.kind] === 'roar' ? CFG.stun.roar + 0.2 : 0)
  }

  const target = chooseTarget(g)
  if (!target) return []
  b.target = target.id
  if (g.time >= b.nextAttackAt) {
    if (b.chain > 0 && monster.chain?.stampede) {
      // A tree stopped the first stampede, but not the next.
      b.chain--
      return [begin(g, 'stampede', aimAt(g, 'stampede', target, !!rage, 0), CFG.attacks.stampede.windup * (rage?.windup ?? 1), true)]
    }
    const passed = monster.roars.filter((at) => b.hp <= b.maxHp * at).length
    const kind = passed > b.roars ? 'roar' : chooseMove(g, rng)
    b.roars = passed
    if (kind === 'hail') {
      const { rows, drops, rageDrops } = CFG.attacks.hail
      b.hail = { left: b.kind === 'tollkeeper' ? rows : (rage ? rageDrops : drops)[Object.keys(g.players).length - 1], nextAt: g.time, angle: angleTo(b.pos, target.pos) }
      b.chain = 0
      return stepBoss(g, 0, rng)
    }
    b.chain = (monster.chain?.[kind]?.[rage ? 1 : 0] ?? 1) - 1
    return [begin(g, kind, aimAt(g, kind, target, !!rage, b.chain), CFG.attacks[kind].windup * (rage?.windup ?? 1))]
  }
  const t = turn(angleTo(b.pos, target.pos), b.angle)
  b.angle = turn(b.angle + Math.sign(t) * Math.min(Math.abs(t), monster.turn * dt), 0)
  const pace = monster.walk * (wild ? CFG.frenzy.walk : 1) * dt
  const away = dist(b.pos, target.pos)
  if (away <= CFG.bossStop && !monster.prowls) return []
  const goal = away > CFG.bossStop ? ahead(b.pos, angleTo(b.pos, target.pos), pace) : clampToArena(ahead(target.pos, angleTo(target.pos, b.pos) + pace / CFG.bossStop, CFG.bossStop), CFG.arena)
  const room = CFG.bossBody + CFG.tree.r
  const tree = treesUp(g).find((o) => dist(o.pos, goal) < room)
  if (tree) {
    // Walks around it, on the side closer to its prey.
    const a = angleTo(tree.pos, b.pos)
    b.pos = ahead(tree.pos, a + (Math.sign(turn(angleTo(tree.pos, target.pos), a)) || 1) * (pace / room), room)
  } else b.pos = goal
  return []
}
