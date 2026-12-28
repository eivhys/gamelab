import { CFG, MONSTERS, STUNS } from './config'
import { ahead, angleTo, dist, inZone, turn } from './geometry'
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
    case 'charge': {
      b.angle = angleTo(b.pos, target.pos)
      let length = a.charge.length
      while (length > 0.5 && Math.hypot(...Object.values(ahead(at, b.angle, length))) > CFG.arena) length -= 0.25
      return { shape: 'lane', from: at, to: ahead(at, b.angle, length), w: a.charge.w }
    }
    case 'sweep':
      return { shape: 'arc', at, angle: b.angle + Math.PI, half: a.sweep.half, r: a.sweep.r }
    case 'dive': {
      const prey = chooseLoner(g, target)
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
  const damage = Math.round(CFG.attacks[kind].damage * MONSTERS[g.boss.kind].damage)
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
    const event = begin(g, 'hail', hailZone(g, rng), CFG.attacks.hail.windup)
    b.hail.nextAt = g.time + (b.kind === 'tollkeeper' ? CFG.attacks.hail.rowStep : CFG.attacks.hail.step) * (rage?.windup ?? 1)
    if (--b.hail.left <= 0) b.hail = null
    return [event]
  }
  const done = b.attack
  if (done) {
    if (g.time < b.attackEnds) return []
    b.attack = null
    if (done.kind === 'charge' && done.zone.shape === 'lane') b.pos = { ...done.zone.to }
    if (done.kind === 'dive' && done.zone.shape === 'circle') b.pos = { ...done.zone.at }
    // The curse replays the slam in the same place.
    if (done.kind === 'glitch') return [begin(g, 'slam', done.zone, CFG.attacks.glitch.repeat, true)]
    const next = b.chain > 0 && chooseTarget(g)
    if (next && (done.kind === 'charge' || done.kind === 'dive' || done.kind === 'grasp' || done.kind === 'toll')) {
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
  if (dist(b.pos, target.pos) > CFG.bossStop) b.pos = ahead(b.pos, angleTo(b.pos, target.pos), monster.walk * (wild ? CFG.frenzy.walk : 1) * dt)
  return []
}
