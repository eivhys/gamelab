import { CFG, DROP, TYPE_OF } from './config'
import { ahead, angleTo, dist } from './geometry'
import type { Boss, DamageType, Game, GameEvent, HitPart, ItemKind, Look, Part, Player, Vec, Weapon } from './types'

const PARTS: Part[] = ['tail', 'shell', 'horn']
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
  if (g.time < (p.cooldowns[weapon] ?? 0)) return []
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
      addItem(g, DROP[claimed], ahead(b.pos, b.angle + side, 3))
      events.push({ e: 'break', part })
    }
  }
  return [{ e: 'hit', part, amount, resisted }, ...events]
}

export function addItem(g: Game, kind: ItemKind, pos: Vec | null): string {
  const id = `i${g.nextId++}`
  g.items[id] = { id, kind, pos, claims: [] }
  return id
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

export { PARTS, startFight }
