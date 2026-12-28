import { CFG } from './config'
import { ahead, angleTo, dist, inZone, turn } from './geometry'
import type { Attack, AttackKind, Game, GameEvent, Player, Rng, Zone } from './types'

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

function chargeAt(g: Game, target: Player): Zone {
  const b = g.boss
  b.angle = angleTo(b.pos, target.pos)
  let length = CFG.attacks.charge.length
  while (length > 0.5 && Math.hypot(...Object.values(ahead(b.pos, b.angle, length))) > CFG.arena) length -= 0.25
  return { shape: 'lane', from: { ...b.pos }, to: ahead(b.pos, b.angle, length), w: CFG.attacks.charge.w }
}

function chooseAttack(g: Game, target: Player, rng: Rng): { kind: Exclude<AttackKind, 'bite'>; zone: Zone } {
  const b = g.boss
  const a = CFG.attacks
  const sweep: Zone = { shape: 'arc', at: { ...b.pos }, angle: b.angle + Math.PI, half: a.sweep.half, r: a.sweep.r }
  // Never twice in a row. Otherwise anyone standing behind would block every other attack.
  const swept = b.recent.at(-1)?.kind === 'sweep'
  if (!swept && Object.values(g.players).some((p) => !p.statue && inZone(p.pos, sweep))) return { kind: 'sweep', zone: sweep }

  const roll = rng()
  const [slam, charge] = g.phase === 'rematch' ? [0.35, 0.65] : [0.6, 1]
  if (roll >= slam && roll < charge) return { kind: 'charge', zone: chargeAt(g, target) }
  const kind = roll < slam ? 'slam' : 'glitch'
  return { kind, zone: { shape: 'circle', at: { ...target.pos }, r: a[kind].r } }
}

function begin(g: Game, kind: AttackKind, zone: Zone, windup: number, echo = false): GameEvent {
  const attack: Attack = { id: g.nextId++, kind, zone, windup, damage: CFG.attacks[kind].damage, ...(echo && { echo }) }
  g.boss.attack = attack
  g.boss.attackEnds = g.time + windup
  g.boss.recent = [...g.boss.recent, attack].slice(-5)
  return { e: 'attack', attack }
}

export function stepBoss(g: Game, dt: number, rng: Rng): GameEvent[] {
  const b = g.boss
  if (g.time < b.toppledUntil) return []
  const cursed = g.phase === 'rematch'
  const rage = cursed && b.hp < b.maxHp * CFG.cursed.rage
  const done = b.attack
  if (done) {
    if (g.time < b.attackEnds) return []
    b.attack = null
    if (done.kind === 'charge' && done.zone.shape === 'lane') b.pos = { ...done.zone.to }
    // The curse replays the slam in the same place.
    if (done.kind === 'glitch') return [begin(g, 'slam', done.zone, CFG.attacks.glitch.repeat, true)]
    const next = done.kind === 'charge' && b.chain > 0 && chooseTarget(g)
    if (next) {
      b.chain--
      b.target = next.id
      return [begin(g, 'charge', chargeAt(g, next), CFG.cursed.chainWindup, true)]
    }
    b.nextAttackAt = g.time + (rage ? CFG.cursed.gap : cursed ? CFG.gap.rematch : CFG.gap.fight)
  }

  const target = chooseTarget(g)
  if (!target) return []
  b.target = target.id
  if (g.time >= b.nextAttackAt) {
    const { kind, zone } = chooseAttack(g, target, rng)
    b.chain = kind === 'charge' && cursed ? (rage ? CFG.cursed.rageChain : CFG.cursed.chain) - 1 : 0
    return [begin(g, kind, zone, CFG.attacks[kind].windup * (rage ? CFG.cursed.windup : 1))]
  }
  const t = turn(angleTo(b.pos, target.pos), b.angle)
  b.angle = turn(b.angle + Math.sign(t) * Math.min(Math.abs(t), (cursed ? CFG.cursed.turn : CFG.bossTurn) * dt), 0)
  if (dist(b.pos, target.pos) > CFG.bossStop) b.pos = ahead(b.pos, angleTo(b.pos, target.pos), (cursed ? CFG.cursed.walk : CFG.bossWalk) * dt)
  return []
}
