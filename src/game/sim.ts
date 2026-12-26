import { stepBoss } from './boss'
import { CFG, DROP, TYPE_OF } from './config'
import { ahead, angleTo, clampToArena, dist } from './geometry'
import { addItem, openSplit, settleLoot } from './loot'
import type { Boss, DamageType, Game, GameEvent, HitPart, ItemKind, Look, Player, Rng, Vec, Weapon } from './types'

const TYPES: DamageType[] = ['blunt', 'slash', 'pierce']

export const fighting = (g: Game) => g.phase === 'fight' || g.phase === 'rematch'
export const standing = (g: Game) => Object.values(g.players).filter((p) => !p.statue)

function newBoss(players: number, rematch: boolean, resist: DamageType | null): Boss {
  const boost = rematch ? CFG.rematchHp : 1
  const hp = CFG.bossHp[players - 1] * boost
  const part = CFG.partHp[players - 1] * boost
  return {
    pos: { x: 0, z: -4 },
    angle: 0,
    hp,
    maxHp: hp,
    parts: { tail: part, shell: part, horn: part },
    weakHp: rematch ? CFG.weakHp : 0,
    weakBackAt: 0,
    resist,
    resistOffUntil: 0,
    target: null,
    targetUntil: 0,
    attack: null,
    attackEnds: 0,
    nextAttackAt: 0,
    recent: [],
  }
}

export function newGame(): Game {
  return {
    phase: 'lobby',
    time: 0,
    phaseEnds: null,
    players: {},
    boss: newBoss(1, false, null),
    items: {},
    dealt: { slash: 0, blunt: 0, pierce: 0 },
    firstBroken: null,
    won: false,
    nextId: 1,
  }
}

export function addPlayer(g: Game, id: string, look: Look): boolean {
  const others = Object.values(g.players)
  if (others.length >= CFG.maxPlayers || g.players[id]) return false
  const color = [0, 1, 2, 3].find((c) => !others.some((p) => p.color === c))!
  g.players[id] = {
    id,
    look,
    color,
    pos: startPos(color),
    aim: Math.PI,
    hp: CFG.hp,
    statue: false,
    fellAt: 0,
    reviveProgress: 0,
    blocking: false,
    items: [],
    ready: false,
    autoRevive: false,
    cooldowns: {},
    hurtBy: [],
    stats: { damage: 0, revives: 0, falls: 0 },
  }
  return true
}

const startPos = (color: number): Vec => ({ x: (color - 1.5) * 1.8, z: 6 })

function startFight(g: Game, phase: 'fight' | 'rematch', resist: DamageType | null): GameEvent[] {
  const players = Object.values(g.players)
  g.phase = phase
  g.phaseEnds = null
  g.boss = newBoss(Math.max(1, players.length), phase === 'rematch', resist)
  g.boss.nextAttackAt = g.time + 2.5
  for (const p of players) {
    Object.assign(p, {
      pos: startPos(p.color),
      aim: Math.PI,
      hp: CFG.hp,
      statue: false,
      reviveProgress: 0,
      blocking: false,
      ready: false,
      autoRevive: players.length === 1,
      cooldowns: {},
      hurtBy: [],
    })
  }
  return [{ e: 'phase', phase }]
}

export function startRun(g: Game): GameEvent[] {
  if (g.phase !== 'lobby' || !Object.keys(g.players).length) return []
  return startFight(g, 'fight', null)
}

const holds = (g: Game, p: Player, kind: ItemKind) => p.items.some((id) => g.items[id]?.kind === kind)

export function hitBoss(g: Game, id: string, weapon: Weapon, claimed: HitPart): GameEvent[] {
  const p = g.players[id]
  const b = g.boss
  const w = CFG.weapons[weapon]
  if (!fighting(g) || !p || p.statue || b.hp <= 0) return []
  if (weapon !== 'club' && !holds(g, p, weapon)) return []
  if (g.time < (p.cooldowns[weapon] ?? 0) - CFG.lagTime) return []
  if (dist(p.pos, b.pos) > w.reach + CFG.lagReach) return []
  p.cooldowns[weapon] = g.time + w.cooldown

  const type = weapon === 'club' ? null : TYPE_OF[weapon]
  const resisted = type !== null && type === b.resist && g.time >= b.resistOffUntil
  const amount = Math.min(b.hp, w.damage * (resisted ? CFG.resist : 1))
  b.hp -= amount
  p.stats.damage += amount
  if (type) g.dealt[type] += amount
  if (weapon === 'whip') {
    b.target = id
    b.targetUntil = g.time + CFG.taunt
  }

  const events: GameEvent[] = []
  let part: HitPart = 'body'
  if (claimed === 'weak' && b.weakHp > 0) {
    part = 'weak'
    b.weakHp = Math.max(0, b.weakHp - amount)
    if (b.weakHp === 0) {
      b.resistOffUntil = g.time + CFG.resistOff
      b.weakBackAt = b.resistOffUntil + CFG.weakReturn
      events.push({ e: 'break', part })
    }
  } else if (claimed !== 'weak' && claimed !== 'body' && b.parts[claimed] > 0) {
    part = claimed
    b.parts[claimed] = Math.max(0, b.parts[claimed] - amount)
    if (b.parts[claimed] === 0) {
      g.firstBroken ??= claimed
      const side = claimed === 'horn' ? 0 : claimed === 'tail' ? Math.PI : angleTo(b.pos, p.pos) - b.angle
      // Charges end at the arena edge, so keep the drop where players can walk.
      addItem(g, DROP[claimed], clampToArena(ahead(b.pos, b.angle + side, 3), CFG.arena - 1))
      events.push({ e: 'break', part })
    }
  }
  return [{ e: 'hit', part, amount, resisted }, ...events]
}

export function pickUp(g: Game, id: string, itemId: string): boolean {
  const p = g.players[id]
  const item = Object.hasOwn(g.items, itemId) ? g.items[itemId] : undefined
  if (!fighting(g) || !p || p.statue || !item?.pos || p.items.length >= CFG.maxItems) return false
  if (dist(p.pos, item.pos) > CFG.pickupRadius + CFG.lagReach) return false
  item.pos = null
  p.items.push(itemId)
  return true
}

export function useCharm(g: Game, id: string): boolean {
  const p = g.players[id]
  const charm = p?.items.find((i) => g.items[i]?.kind === 'charm')
  if (!fighting(g) || !charm || p.statue) return false
  p.hp = Math.min(CFG.hp, p.hp + CFG.charmHeal)
  p.items = p.items.filter((i) => i !== charm)
  delete g.items[charm]
  return true
}

/** The damage type the boss learns to resist for the rematch. */
export function pickResist(g: Game): DamageType {
  const top = TYPES.reduce((a, b) => (g.dealt[b] > g.dealt[a] ? b : a))
  if (g.dealt[top] > 0) return top
  return g.firstBroken ? TYPE_OF[DROP[g.firstBroken]] : 'blunt'
}

export function movePlayer(g: Game, id: string, pos: Vec, aim: number, blocking: boolean): void {
  const p = g.players[id]
  if (!fighting(g) || !p || p.statue) return
  p.pos = clampToArena(pos, CFG.arena)
  p.aim = aim
  p.blocking = blocking && holds(g, p, 'shield')
}

export function hurt(g: Game, id: string, attackId: number): GameEvent[] {
  const p = g.players[id]
  const attack = g.boss.recent.find((a) => a.id === attackId)
  if (!fighting(g) || !p || p.statue || !attack || p.hurtBy.includes(attackId)) return []
  p.hurtBy = [...p.hurtBy, attackId].slice(-5)
  p.hp = Math.max(0, p.hp - attack.damage)
  if (p.hp > 0) return []
  p.statue = true
  p.blocking = false
  p.fellAt = g.time
  p.reviveProgress = 0
  p.stats.falls++
  return [{ e: 'fall', id }]
}

export function removePlayer(g: Game, id: string): void {
  const p = g.players[id]
  if (!p) return
  for (const i of p.items) if (g.items[i]) g.items[i].pos = { ...p.pos }
  for (const i of Object.values(g.items)) i.claims = i.claims.filter((c) => c !== id)
  delete g.players[id]
}

function finish(g: Game, won: boolean): GameEvent[] {
  g.phase = 'result'
  g.phaseEnds = null
  g.won = won
  g.boss.attack = null
  return [{ e: 'phase', phase: 'result' }]
}

function revive(p: Player): GameEvent {
  p.statue = false
  p.hp = CFG.revive.hp
  p.reviveProgress = 0
  return { e: 'revive', id: p.id }
}

function stepRevives(g: Game, dt: number): GameEvent[] {
  const events: GameEvent[] = []
  const up = standing(g)
  for (const p of Object.values(g.players)) {
    if (!p.statue) continue
    if (p.autoRevive) {
      if (g.time - p.fellAt < CFG.revive.autoDelay) continue
      p.autoRevive = false
      events.push(revive(p))
      continue
    }
    const helpers = up.filter((o) => dist(o.pos, p.pos) <= CFG.revive.radius)
    p.reviveProgress = helpers.length ? p.reviveProgress + dt : 0
    if (p.reviveProgress >= CFG.revive.time) {
      for (const h of helpers) h.stats.revives++
      events.push(revive(p))
    }
  }
  return events
}

/** Advances the whole game by dt seconds. Only the host calls this. */
export function step(g: Game, dt: number, rng: Rng): GameEvent[] {
  g.time += dt
  const players = Object.values(g.players)
  if (g.phase === 'loot') {
    if (g.time < g.phaseEnds! && !players.every((p) => p.ready)) return []
    settleLoot(g, rng)
    return startFight(g, 'rematch', pickResist(g))
  }
  if (!fighting(g)) return []

  const b = g.boss
  if (b.hp <= 0) {
    if (g.phase === 'rematch') return finish(g, true)
    openSplit(g)
    b.attack = null
    g.phase = 'loot'
    g.phaseEnds = g.time + CFG.lootTime
    for (const p of players) Object.assign(p, { statue: false, hp: CFG.hp, blocking: false, ready: false })
    return [{ e: 'phase', phase: 'loot' }]
  }
  if (!players.some((p) => !p.statue || p.autoRevive)) return finish(g, false)

  if (g.phase === 'rematch' && b.weakHp === 0 && g.time >= b.weakBackAt) b.weakHp = CFG.weakHp
  return [...stepRevives(g, dt), ...stepBoss(g, dt, rng)]
}

export function backToLobby(g: Game): void {
  if (g.phase !== 'result') return
  const looks = Object.values(g.players)
  Object.assign(g, newGame())
  for (const p of looks) addPlayer(g, p.id, p.look)
}
