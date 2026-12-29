import { CFG, MONSTERS } from './config'
import { ahead, angleTo, clampToArena, dist } from './geometry'
import { arenaOf } from './terrain'
import type { Attack, Game, GameEvent, Rng } from './types'

/** Small monsters dig their way up around the boss. */
export function spawnSwarm(g: Game, rng: Rng): GameEvent[] {
  const room = CFG.swarm.max - Object.keys(g.mobs).length
  const count = Math.min(room, CFG.swarm.count[Math.max(1, Object.keys(g.players).length) - 1])
  const turn = rng() * Math.PI * 2
  for (let i = 0; i < count; i++) {
    const id = `m${g.nextId++}`
    const angle = turn + (i / count) * Math.PI * 2
    const pos = clampToArena(ahead(g.boss.pos, angle, 3.6), arenaOf(g) - 0.5)
    // They come up one after another.
    g.mobs[id] = { id, pos, angle, hp: MONSTERS[g.boss.kind].swarm?.hp ?? CFG.swarm.hp, emergesAt: g.time + CFG.swarm.emerge + i * 0.12, readyAt: 0, bite: null }
  }
  return [{ e: 'swarm' }]
}

/** Moves every crustling toward its closest hunter and lets it bite. */
export function stepMobs(g: Game, dt: number): GameEvent[] {
  const events: GameEvent[] = []
  const up = Object.values(g.players).filter((p) => !p.statue)
  const mobs = Object.values(g.mobs)
  for (const m of mobs) {
    if (g.time < m.emergesAt) continue
    if (m.bite) {
      if (g.time < m.readyAt) continue
      m.bite = null
      m.readyAt = g.time + CFG.swarm.rest
    }
    const target = up.sort((a, b) => dist(a.pos, m.pos) - dist(b.pos, m.pos))[0]
    if (!target) continue
    m.angle = angleTo(m.pos, target.pos)
    const away = dist(m.pos, target.pos)
    if (away > CFG.swarm.near) m.pos = ahead(m.pos, m.angle, Math.min(CFG.swarm.walk * dt, away - CFG.swarm.near))
    else if (g.time >= m.readyAt) {
      const { r, windup, damage } = CFG.attacks.bite
      const attack: Attack = { id: g.nextId++, kind: 'bite', mob: m.id, zone: { shape: 'circle', at: ahead(m.pos, m.angle, 0.9), r }, windup, damage }
      m.bite = attack.id
      m.readyAt = g.time + windup
      g.bites = [...g.bites, attack].slice(-2 * CFG.swarm.max)
      events.push({ e: 'bite', attack })
      continue
    }
    for (const o of mobs) {
      const gap = dist(o.pos, m.pos)
      if (o !== m && gap < 0.9) m.pos = ahead(m.pos, gap ? angleTo(o.pos, m.pos) : 0, Math.min(1.5 * dt, 0.9 - gap))
    }
    m.pos = clampToArena(m.pos, arenaOf(g))
  }
  return events
}
