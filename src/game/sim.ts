import { stepBoss } from './boss'
import { CFG, DROP, STARTERS, TYPE_OF, WEAK_TO } from './config'
import { ahead, angleTo, clampToArena, dist, inZone, mobReach, tailInReach } from './geometry'
import { spawnSwarm, stepMobs } from './mobs'
import { addItem, openSplit, settleLoot } from './loot'
import type { Boss, DamageType, Game, GameEvent, HitPart, ItemKind, Look, Player, Rng, Vec, Weapon } from './types'

const TYPES: DamageType[] = ['blunt', 'slash', 'pierce']

export const fighting = (g: Game) => g.phase === 'fight' || g.phase === 'rematch'
export const standing = (g: Game) => Object.values(g.players).filter((p) => !p.statue)

const unhurt = () => ({ tear: 0, openUntil: 0, toughUntil: 0 })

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
    wounds: { tail: unhurt(), shell: unhurt(), horn: unhurt() },
    tearAt: CFG.wound.tear[players - 1],
    toppledUntil: 0,
    toppleReadyAt: 0,
    chain: 0,
    waves: 0,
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
    mobs: {},
    bites: [],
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
    threat: 0,
    buffUntil: 0,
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
  g.mobs = {}
  g.bites = []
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
      threat: 0,
      buffUntil: 0,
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
const isLoot = (w: Weapon): w is keyof typeof TYPE_OF => Object.hasOwn(TYPE_OF, w)
const canUse = (g: Game, p: Player | undefined, w: Weapon): p is Player =>
  fighting(g) && !!p && !p.statue && (isLoot(w) ? holds(g, p, w) : STARTERS[p.look.weapon] === w)

/** Lets everyone see a swing, whether or not it hits. */
export function swing(g: Game, id: string, weapon: Weapon): GameEvent[] {
  return canUse(g, g.players[id], weapon) ? [{ e: 'swing', by: id, weapon }] : []
}

/** The lantern's light: heals everyone near its holder and strengthens teammates. */
function shine(g: Game, holder: Player): GameEvent {
  const near = standing(g).filter((p) => dist(p.pos, holder.pos) <= CFG.lantern.radius)
  for (const p of near) {
    p.hp = Math.min(CFG.hp, p.hp + CFG.lantern.heal)
    if (p !== holder) p.buffUntil = g.time + CFG.lantern.buffTime
  }
  return { e: 'heal', by: holder.id, weapon: 'lantern', ids: near.map((p) => p.id) }
}

/** Knocks the boss over, unless it only just got up. */
function topple(g: Game): GameEvent[] {
  const b = g.boss
  if (g.time < b.toppleReadyAt) return []
  b.recent = b.recent.filter((a) => a.id !== b.attack?.id)
  b.attack = null
  b.chain = 0
  b.toppledUntil = g.time + CFG.wound.topple
  b.toppleReadyAt = b.toppledUntil + CFG.wound.steady
  b.nextAttackAt = b.toppledUntil + 1
  return [{ e: 'topple' }]
}

/** The boss and any crustlings that one swing hits. */
export function hitBoss(g: Game, id: string, weapon: Weapon, claimed: HitPart | null, mobIds: string[] = []): GameEvent[] {
  const p = g.players[id]
  const b = g.boss
  const w = CFG.weapons[weapon]
  if (!canUse(g, p, weapon) || b.hp <= 0) return []
  const ready = (key: string) => g.time >= (p.cooldowns[key] ?? 0) - CFG.lagTime
  // Items of the same kind recharge separately, so use any that's ready.
  const tool = isLoot(weapon) ? p.items.find((i) => g.items[i]?.kind === weapon && ready(i)) : ready(weapon) ? weapon : undefined
  if (!tool) return []
  const reach = w.reach + CFG.lagReach
  const inReach = dist(p.pos, b.pos) <= reach || (claimed === 'tail' && tailInReach(b, p.pos, reach))
  const prey = [...new Set(mobIds)]
    .flatMap((i) => (Object.hasOwn(g.mobs, i) ? [g.mobs[i]] : []))
    .filter((m) => g.time >= m.emergesAt && dist(p.pos, m.pos) <= mobReach(reach))
    .slice(0, w.crowd)
  if (!(claimed && inReach) && !prey.length) return []
  p.cooldowns[tool] = g.time + w.cooldown

  // Count the shield before anything dies, so the order doesn't matter.
  const events = claimed && inReach ? strikeBoss(g, p, weapon, claimed) : []
  for (const m of prey) {
    const amount = Math.min(m.hp, w.damage * buff(g, p))
    m.hp -= amount
    p.stats.damage += amount
    if (m.hp <= 0) {
      delete g.mobs[m.id]
      g.bites = g.bites.filter((a) => a.mob !== m.id)
    }
    events.push({ e: 'mobhit', by: id, weapon, id: m.id, pos: m.pos, amount, killed: m.hp <= 0 })
  }
  if (weapon === 'lantern') events.push(shine(g, p))
  if (!isLoot(weapon) && b.attack && inZone(p.pos, b.attack.zone)) events.push(...reward(g, p, 'greed', w.cooldown * CFG.risk.greed))
  return events
}

const buff = (g: Game, p: Player) => (g.time < p.buffUntil ? CFG.lantern.buff : 1)

/** How much of the damage gets past the crustlings that shield the boss. */
export function unshielded(g: Game): number {
  const up = Object.values(g.mobs).filter((m) => g.time >= m.emergesAt).length
  return 1 - Math.min(CFG.swarm.shieldMax, up * CFG.swarm.shield)
}

function strikeBoss(g: Game, p: Player, weapon: Weapon, claimed: HitPart): GameEvent[] {
  const { id } = p
  const b = g.boss
  const w = CFG.weapons[weapon]

  const loot = isLoot(weapon) ? TYPE_OF[weapon] : null
  const type = loot ?? (weapon === 'longsword' ? 'slash' : weapon === 'hammer' ? 'blunt' : null)
  // The boss only learns to resist loot, so a starting weapon always works.
  const resisted = loot !== null && loot === b.resist && g.time >= b.resistOffUntil
  const zone = claimed === 'weak' || claimed === 'body' || (claimed === 'tail' && b.parts.tail <= 0) ? null : claimed
  const spot = zone && b.wounds[zone]
  const wound = !spot ? null : g.time < spot.openUntil ? (loot ? 'burst' : 'open') : g.time < spot.toughUntil ? 'tough' : null
  const depth = wound === 'burst' ? CFG.wound.burst : wound === 'open' ? CFG.wound.bonus : wound === 'tough' ? CFG.wound.toughness : 1
  const amount = Math.min(b.hp, w.damage * (resisted ? CFG.resist : 1) * buff(g, p) * unshielded(g) * depth)
  b.hp -= amount
  p.stats.damage += amount
  p.threat += amount * w.threat
  if (loot) g.dealt[loot] += amount
  if (weapon === 'whip') {
    b.target = id
    b.targetUntil = g.time + CFG.taunt
  }

  const events: GameEvent[] = []
  let part: HitPart = zone ?? 'body'
  let strong = false
  if (claimed === 'weak' && b.weakHp > 0) {
    part = 'weak'
    b.weakHp = Math.max(0, b.weakHp - amount)
    if (b.weakHp === 0) {
      b.resistOffUntil = g.time + CFG.resistOff
      b.weakBackAt = b.resistOffUntil + CFG.weakReturn
      events.push({ e: 'break', part })
    }
  } else if (zone && b.parts[zone] > 0) {
    strong = type === WEAK_TO[zone]
    b.parts[zone] = Math.max(0, b.parts[zone] - amount * (strong ? CFG.partBonus : 1))
    if (b.parts[zone] === 0) {
      g.firstBroken ??= zone
      const side = zone === 'horn' ? 0 : zone === 'tail' ? Math.PI : angleTo(b.pos, p.pos) - b.angle
      // Charges end at the arena edge, so keep the drop where players can walk.
      addItem(g, DROP[zone], clampToArena(ahead(b.pos, b.angle + side, 3), CFG.arena - 1))
      events.push({ e: 'break', part }, ...topple(g))
    }
  }
  if (zone && spot) {
    if (wound === 'burst') {
      Object.assign(spot, { openUntil: g.time, toughUntil: g.time + CFG.wound.tough })
      events.push({ e: 'wound', by: id, part: zone, state: 'burst' }, ...topple(g))
    } else if (!wound) {
      spot.tear += amount * (type === WEAK_TO[zone] ? CFG.partBonus : 1)
      if (spot.tear >= b.tearAt) {
        const openUntil = g.time + CFG.wound.open
        Object.assign(spot, { tear: 0, openUntil, toughUntil: openUntil + CFG.wound.tough })
        events.push({ e: 'wound', by: id, part: zone, state: 'open' })
      }
    }
  }
  return [{ e: 'hit', by: id, weapon, part, amount, resisted, strong, wound }, ...events]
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

export function useCharm(g: Game, id: string): GameEvent[] {
  const p = g.players[id]
  const charm = p?.items.find((i) => g.items[i]?.kind === 'charm')
  if (!fighting(g) || !charm || p.statue) return []
  p.hp = Math.min(CFG.hp, p.hp + CFG.charmHeal)
  p.items = p.items.filter((i) => i !== charm)
  delete g.items[charm]
  return [{ e: 'heal', by: id, weapon: 'charm', ids: [id] }]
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
  const attack = [...g.boss.recent, ...g.bites].find((a) => a.id === attackId)
  if (!fighting(g) || !p || p.statue || !attack || p.hurtBy.includes(attackId)) return []
  p.hurtBy = [...p.hurtBy, attackId].slice(-20)
  p.hp = Math.max(0, p.hp - attack.damage)
  if (p.hp > 0) return []
  p.statue = true
  p.blocking = false
  p.threat = 0
  p.fellAt = g.time
  p.reviveProgress = 0
  p.stats.falls++
  return [{ e: 'fall', id }]
}

/** Shortens the cooldown of every item that's still recharging. */
function reward(g: Game, p: Player, kind: 'dodge' | 'greed', cut: number): GameEvent[] {
  for (const i of p.items) if (p.cooldowns[i]) p.cooldowns[i] -= cut
  // A missed swing starts a cooldown only on that player's side, so they decide whether this helped.
  return p.items.some((i) => g.items[i] && g.items[i].kind !== 'charm') ? [{ e: 'risk', id: p.id, kind, cut }] : []
}

/** Rewards a player who escaped an attack at the last moment. */
export function closeCall(g: Game, id: string, attackId: number): GameEvent[] {
  const p = g.players[id]
  if (!fighting(g) || !p || p.statue || p.hurtBy.includes(attackId) || !g.boss.recent.some((a) => a.id === attackId)) return []
  p.hurtBy = [...p.hurtBy, attackId].slice(-20)
  return reward(g, p, 'dodge', CFG.risk.dodge)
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
  g.mobs = {}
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

  for (const p of players) p.threat *= 0.5 ** (dt / CFG.threatHalfLife)
  const b = g.boss
  if (b.hp <= 0) {
    if (g.phase === 'rematch') return finish(g, true)
    openSplit(g)
    g.mobs = {}
    b.attack = null
    g.phase = 'loot'
    g.phaseEnds = g.time + CFG.lootTime
    for (const p of players) Object.assign(p, { statue: false, hp: CFG.hp, blocking: false, ready: false })
    return [{ e: 'phase', phase: 'loot' }]
  }
  if (!players.some((p) => !p.statue || p.autoRevive)) return finish(g, false)

  if (g.phase === 'rematch' && b.weakHp === 0 && g.time >= b.weakBackAt) b.weakHp = CFG.weakHp
  const events = [...stepRevives(g, dt), ...stepBoss(g, dt, rng), ...stepMobs(g, dt)]
  if (g.phase === 'rematch' && b.hp <= b.maxHp * (CFG.swarm.at[b.waves] ?? -1)) {
    b.waves++
    events.push(...spawnSwarm(g, rng))
  }
  return events
}

export function backToLobby(g: Game): void {
  if (g.phase !== 'result') return
  const looks = Object.values(g.players)
  Object.assign(g, newGame())
  for (const p of looks) addPlayer(g, p.id, p.look)
}
