import { stepBoss, topple } from './boss'
import { CFG, DROPS, MONSTERS, STARTERS, STUNS, TYPE_OF, WEAK_TO, newRun, nextFight, stageOf } from './config'
import { ahead, angleTo, bodyInReach, clampToArena, dist, inZone, mobReach, tailInReach } from './geometry'
import { monsterOf } from './mecha'
import { spawnSwarm, stepMobs } from './mobs'
import { addItem, openSplit, settleLoot, slotFor } from './loot'
import type { Attack, Boss, DamageType, Game, GameEvent, HitPart, Item, ItemKind, Look, Mob, MonsterKind, Player, Rng, Vec, Weapon } from './types'
import { SHROOMS, arenaOf, inCave, plant } from './terrain'
import { cooldownOf, damageBoost, dodgeReward, healBoost, maxHp, partBoost, reviveSpeed } from './upgrades'

const TYPES: DamageType[] = ['blunt', 'slash', 'pierce']

export const fighting = (g: Game) => g.phase === 'fight'
export const standing = (g: Game) => Object.values(g.players).filter((p) => !p.statue)

const unhurt = () => ({ tear: 0, openUntil: 0, toughUntil: 0 })

function newBoss(players: number, kind: MonsterKind, stage: number, resist: DamageType | null, mecha = false): Boss {
  const boost = stageOf(stage).hp
  const hp = CFG.bossHp[players - 1] * boost
  const part = CFG.partHp[players - 1] * boost
  return {
    kind,
    mecha,
    pos: { x: 0, z: -4 },
    angle: 0,
    hp,
    maxHp: hp,
    parts: { tail: part, shell: part, horn: part },
    partMax: part,
    wounds: { tail: unhurt(), shell: unhurt(), horn: unhurt() },
    // Later monsters meet hunters with stronger gear, so their hides tear less easily.
    tearAt: CFG.wound.tear[players - 1] * (stage > 1 ? boost : 1),
    toppledUntil: 0,
    toppleReadyAt: 0,
    chain: 0,
    chainFrom: 0,
    hail: null,
    under: null,
    enragedUntil: 0,
    roars: 0,
    waves: 0,
    weakHp: stage ? CFG.weakHp : 0,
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
    run: ['crustjaw'],
    mecha: [],
    stage: 0,
    time: 0,
    phaseEnds: null,
    players: {},
    boss: newBoss(1, 'crustjaw', 0, null),
    items: {},
    mobs: {},
    trees: [],
    caveAt: null,
    glowUntil: 0,
    decoy: null,
    fires: [],
    burnAt: {},
    bites: [],
    dealt: { slash: 0, blunt: 0, pierce: 0 },
    firstBroken: null,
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
    noise: 0,
    buffUntil: 0,
    stun: { kind: 'roar', until: 0 },
    autoRevive: false,
    cooldowns: {},
    cloakUntil: 0,
    underUntil: 0,
    hurtBy: [],
    upgrades: [],
    offers: [],
    pick: null,
    stats: { damage: 0, revives: 0, falls: 0 },
  }
  return true
}

const startPos = (color: number): Vec => ({ x: (color - 1.5) * 1.8, z: 6 })

export function startFight(g: Game, stage: number, resist: DamageType | null): GameEvent[] {
  const players = Object.values(g.players)
  g.phase = 'fight'
  g.stage = stage
  g.phaseEnds = null
  g.mobs = {}
  g.bites = []
  g.fires = []
  g.burnAt = {}
  g.caveAt = g.decoy = null
  g.glowUntil = 0
  g.trees = g.run[stage] === 'stag' ? plant(g.time) : []
  g.boss = newBoss(Math.max(1, players.length), g.run[stage], stage, resist, !!g.mecha[stage])
  // The next monster learns from this fight only.
  g.dealt = { slash: 0, blunt: 0, pierce: 0 }
  g.firstBroken = null
  g.boss.nextAttackAt = g.time + 2.5
  for (const p of players) {
    Object.assign(p, {
      pos: startPos(p.color),
      aim: Math.PI,
      hp: maxHp(p),
      statue: false,
      reviveProgress: 0,
      blocking: false,
      ready: false,
      threat: 0,
      noise: 0,
      buffUntil: 0,
      stun: { kind: 'roar', until: 0 },
      autoRevive: players.length === 1,
      cooldowns: {},
      cloakUntil: 0,
      underUntil: 0,
      hurtBy: [],
    })
  }
  return [{ e: 'phase', phase: 'fight' }]
}

export function startRun(g: Game, rng: Rng): GameEvent[] {
  if (g.phase !== 'lobby' || !Object.keys(g.players).length) return []
  g.run = newRun(rng)
  g.mecha = g.run.map(() => false)
  return startFight(g, 0, null)
}

const holds = (g: Game, p: Player, kind: ItemKind) => p.items.some((id) => g.items[id]?.kind === kind)
/** An item this player really holds. Guests can claim anything. */
const held = (g: Game, p: Player, item: string | undefined): Item | undefined => (item !== undefined && p.items.includes(item) ? g.items[item] : undefined)
const marked = (i: Item | undefined) => i?.cursed && { cursed: true as const }
/** How far a weapon reaches, measured to the boss's center. */
export const reachOf = (w: Weapon, cursed?: boolean) => (cursed && w === 'whip' ? CFG.cursedLoot.whipReach : CFG.weapons[w].reach)
const isLoot = (w: Weapon): w is keyof typeof TYPE_OF => Object.hasOwn(TYPE_OF, w)
const canUse = (g: Game, p: Player | undefined, w: Weapon): p is Player =>
  fighting(g) && !!p && !p.statue && (isLoot(w) ? holds(g, p, w) : STARTERS[p.look.weapon] === w)

/** Lets everyone see a swing, whether or not it hits. Swinging next to teammates who cower snaps them out of it. */
export function swing(g: Game, id: string, weapon: Weapon, item?: string): GameEvent[] {
  const p = g.players[id]
  if (!canUse(g, p, weapon)) return []
  const events: GameEvent[] = [{ e: 'swing', by: id, weapon, ...marked(held(g, p, item)) }]
  if (weapon === 'cloak' || weapon === 'skull' || weapon === 'claws' || weapon === 'plate') {
    if (held(g, p, item)?.kind !== weapon || g.time < (p.cooldowns[item!] ?? 0) - CFG.lagTime) return []
    if (weapon === 'claws') p.underUntil = g.time + CFG.claws.time + CFG.lagTime
    else if (weapon === 'plate') throwRock(g, p)
    else {
      // These never hit anything themselves, so their cooldown starts here.
      p.cooldowns[item!] = g.time + cooldownOf(p, weapon)
      if (weapon === 'cloak') p.cloakUntil = g.time + CFG.cloak.time
      else g.decoy = { pos: { ...p.pos }, until: g.time + CFG.skull.time }
    }
  }
  p.noise += (isLoot(weapon) ? CFG.noise.loot : CFG.noise.swing) * CFG.weapons[weapon].threat
  const shroom = inCave(g) && SHROOMS.find((at) => dist(p.pos, at) <= mobReach(CFG.weapons[weapon].reach) + 0.3)
  if (shroom) {
    g.glowUntil = g.time + CFG.cave.glow
    events.push({ e: 'glow', pos: shroom })
  }
  for (const o of standing(g)) {
    if (o === p || o.stun.kind !== 'roar' || g.time >= o.stun.until || dist(p.pos, o.pos) > mobReach(CFG.weapons[weapon].reach) + CFG.lagReach) continue
    o.stun.until = g.time
    events.push({ e: 'rescue', id: o.id, by: id })
  }
  return events
}

/** Leaves a boulder in front of the boss, or as far as the throw goes. Each hunter has one at a time. */
function throwRock(g: Game, p: Player): void {
  const { fly, stay, r } = CFG.rock
  const gap = dist(p.pos, g.boss.pos) - CFG.bossBody - r - 0.2
  const pos = clampToArena(ahead(p.pos, p.aim, Math.max(r + CFG.hunterR, Math.min(6, gap))), arenaOf(g))
  g.trees = [...g.trees.filter((t) => t.by !== p.id), { pos, growsAt: g.time + fly, rock: true, until: g.time + fly + stay, by: p.id }]
}

/** Heals everyone near the holder. The lantern's light also strengthens teammates. */
function shine(g: Game, holder: Player, weapon: 'lantern' | 'cage'): GameEvent {
  const near = standing(g).filter((p) => dist(p.pos, holder.pos) <= CFG.lantern.radius)
  const amount = (weapon === 'cage' ? CFG.cageHeal : CFG.lantern.heal) * healBoost(holder)
  for (const p of near) {
    p.hp = Math.min(maxHp(p), p.hp + amount)
    if (p !== holder && weapon === 'lantern') p.buffUntil = g.time + CFG.lantern.buffTime
  }
  return { e: 'heal', by: holder.id, weapon, amount, ids: near.map((p) => p.id) }
}

/** The funeral bell: recharges everyone's other loot nearby. */
function ring(g: Game, holder: Player, tool: string): GameEvent[] {
  return standing(g)
    .filter((p) => dist(p.pos, holder.pos) <= CFG.weapons.bell.reach)
    .flatMap((p) => p.items.filter((i) => i !== tool && (p.cooldowns[i] ?? 0) > g.time).map((item) => {
      p.cooldowns[item] -= CFG.bellCut
      return { e: 'recharge' as const, id: p.id, item, cut: CFG.bellCut }
    }))
}

/** The boss and any crustlings that one swing hits. */
export function hitBoss(g: Game, id: string, weapon: Weapon, claimed: HitPart | null, mobIds: string[] = [], item?: string, draw = 0): GameEvent[] {
  const p = g.players[id]
  const b = g.boss
  const w = CFG.weapons[weapon]
  if (!canUse(g, p, weapon) || b.hp <= 0 || weapon === 'cloak' || weapon === 'skull') return []
  const ready = (key: string) => g.time >= (p.cooldowns[key] ?? 0) - CFG.lagTime
  // Items of the same kind recharge separately, so use any that's ready.
  const tool = isLoot(weapon) ? p.items.find((i) => g.items[i]?.kind === weapon && (item === undefined || item === i) && ready(i)) : ready(weapon) ? weapon : undefined
  if (!tool) return []
  const loot = held(g, p, tool)
  const reach = reachOf(weapon, loot?.cursed) + CFG.lagReach
  // Swings made just before the boss got up can arrive late.
  const lying = g.time < b.toppledUntil + CFG.lagTime
  const inReach = b.under === null && [false, lying].some((down) => bodyInReach(b, p.pos, reach, down) || (claimed === 'tail' && tailInReach(b, p.pos, reach, down)))
  const prey = [...new Set(mobIds)]
    .flatMap((i) => (Object.hasOwn(g.mobs, i) ? [g.mobs[i]] : []))
    .filter((m) => g.time >= m.emergesAt && dist(p.pos, m.pos) <= mobReach(reach))
    .slice(0, w.crowd)
  if (!(claimed && inReach) && !prey.length) return []
  const cooldown = cooldownOf(p, weapon)
  p.cooldowns[tool] = g.time + cooldown
  const bash = 1 + (loot?.charge ?? 0) * CFG.cursedLoot.bash
  if (loot?.charge) loot.charge = 0
  const pull = weapon === 'bow' ? CFG.bow.snap + (1 - CFG.bow.snap) * Math.min(1, Math.max(0, draw)) : 1
  const power = pull * w.damage * (loot?.cursed ? CFG.cursedLoot.damage : 1) * damageBoost(p, weapon) * bash * buff(g, p)

  // Count the shield before anything dies, so the order doesn't matter.
  const events = claimed && inReach ? strikeBoss(g, p, weapon, claimed, power, loot) : []
  for (const m of prey) {
    events.push(strikeMob(g, p, weapon, m, power, loot))
  }
  if (loot?.cursed && weapon === 'lance' && events.some((e) => (e.e === 'mobhit' && e.killed) || (e.e === 'hit' && e.wound === 'burst'))) {
    const cut = cooldown * CFG.cursedLoot.lanceCut
    p.cooldowns[tool] -= cut
    events.push({ e: 'recharge', id, item: tool, cut })
  }
  if (weapon === 'lantern' || weapon === 'cage') events.push(shine(g, p, weapon))
  if (weapon === 'bell') events.push(...ring(g, p, tool))
  if (!isLoot(weapon) && b.attack && inZone(p.pos, b.attack.zone)) events.push(...reward(g, p, 'greed', w.cooldown * CFG.risk.greed))
  return events
}

function strikeMob(g: Game, p: Player, weapon: Weapon, m: Mob, power: number, loot?: Item): GameEvent {
  const amount = Math.min(m.hp, power)
  m.hp -= amount
  p.stats.damage += amount
  const killed = m.hp <= 0
  // A cursed whip drags in whatever survives it.
  const pulled = !killed && weapon === 'whip' && !!loot?.cursed
  const event: GameEvent = { e: 'mobhit', by: p.id, weapon, id: m.id, pos: m.pos, amount, killed, ...marked(loot), ...(pulled && { pulled }) }
  if (killed) delete g.mobs[m.id]
  if (pulled) {
    m.pos = ahead(p.pos, angleTo(p.pos, m.pos), Math.min(CFG.bossBody, dist(p.pos, m.pos)))
    m.bite = null
    m.readyAt = g.time + CFG.swarm.rest
  }
  if (killed || pulled) g.bites = g.bites.filter((a) => a.mob !== m.id)
  return event
}

const buff = (g: Game, p: Player) => (g.time < p.buffUntil ? CFG.lantern.buff : 1)

/** How much of the damage gets past the crustlings that shield the boss. */
export function unshielded(g: Game): number {
  const up = Object.values(g.mobs).filter((m) => g.time >= m.emergesAt).length
  return 1 - Math.min(CFG.swarm.shieldMax, up * CFG.swarm.shield)
}

function strikeBoss(g: Game, p: Player, weapon: Weapon, claimed: HitPart, power: number, item?: Item): GameEvent[] {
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
  const amount = Math.min(b.hp, power * (resisted ? CFG.resist : 1) * unshielded(g) * depth)
  b.hp -= amount
  p.stats.damage += amount
  p.threat += amount * w.threat
  if (loot) g.dealt[loot] += amount
  if (weapon === 'whip') {
    b.target = id
    b.targetUntil = g.time + CFG.taunt
  }

  const wild = g.time < b.enragedUntil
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
    // The gravestone is heavy enough for any part.
    strong = type === WEAK_TO[zone] || weapon === 'grave'
    b.parts[zone] = Math.max(0, b.parts[zone] - amount * partBoost(p) * (strong ? CFG.partBonus : 1))
    if (b.parts[zone] === 0) {
      g.firstBroken ??= zone
      const side = zone === 'horn' ? 0 : zone === 'tail' ? Math.PI : angleTo(b.pos, p.pos) - b.angle
      // Charges end at the arena edge, so keep the drop where players can walk.
      const drop = DROPS[b.kind][zone]
      // A curse is more damage, and the skull does none.
      addItem(g, drop, clampToArena(ahead(b.pos, b.angle + side, 3), arenaOf(g) - 1), (b.kind === 'cursed' || b.mecha) && drop !== 'skull')
      // A mecha weapon stops the moment its part breaks, so the break knocks a mecha monster over even when it has only just got up.
      if (b.mecha && g.time >= b.toppledUntil) b.toppleReadyAt = 0
      events.push({ e: 'break', part }, ...topple(g))
      if (monsterOf(b).temper) {
        b.enragedUntil = Math.max(g.time, b.toppledUntil) + CFG.frenzy.time[Object.keys(g.players).length - 1]
        events.push({ e: 'enrage' })
      }
    }
  }
  if (zone && spot) {
    if (wound === 'burst') {
      Object.assign(spot, { openUntil: g.time, toughUntil: g.time + CFG.wound.tough })
      events.push({ e: 'wound', by: id, part: zone, state: 'burst' }, ...topple(g))
      // The hit that enraged it can't also calm it.
      if (wild) {
        b.enragedUntil = g.time
        events.push({ e: 'calm' })
      }
    } else if (!wound) {
      spot.tear += amount * partBoost(p) * (type === WEAK_TO[zone] ? CFG.partBonus : 1) * (weapon === 'chain' ? CFG.chainTear : 1)
      if (spot.tear >= b.tearAt) {
        const openUntil = g.time + CFG.wound.open
        Object.assign(spot, { tear: 0, openUntil, toughUntil: openUntil + CFG.wound.tough })
        events.push({ e: 'wound', by: id, part: zone, state: 'open' })
      }
    }
  }
  return [{ e: 'hit', by: id, weapon, part, amount, resisted, strong, wound, ...marked(item) }, ...events]
}

/** Picks loot off the ground. Unless it's an upgrade, full hands have to say which of their items (0 or 1) to put down for it. */
export function pickUp(g: Game, id: string, itemId: string, swap?: number): boolean {
  const p = g.players[id]
  const item = Object.hasOwn(g.items, itemId) ? g.items[itemId] : undefined
  if (!fighting(g) || !p || p.statue || !item?.pos) return false
  const own = slotFor(g, p, item)
  const slot = own < 0 ? swap : own
  if (slot === undefined) return false
  if (dist(p.pos, item.pos) > CFG.pickupRadius + CFG.lagReach) return false
  item.pos = null
  const old = p.items[slot]
  if (old) g.items[old].pos = { ...p.pos }
  p.items[slot] = itemId
  return true
}

export function useCharm(g: Game, id: string): GameEvent[] {
  const p = g.players[id]
  const charm = p?.items.find((i) => g.items[i]?.kind === 'charm')
  if (!fighting(g) || !charm || p.statue) return []
  const amount = CFG.charmHeal * healBoost(p)
  p.hp = Math.min(maxHp(p), p.hp + amount)
  p.items = p.items.filter((i) => i !== charm)
  delete g.items[charm]
  return [{ e: 'heal', by: id, weapon: 'charm', amount, ids: [id] }]
}

/** The damage type the boss learns to resist for the next fight. */
export function pickResist(g: Game): DamageType {
  const top = TYPES.reduce((a, b) => (g.dealt[b] > g.dealt[a] ? b : a))
  if (g.dealt[top] > 0) return top
  return g.firstBroken ? TYPE_OF[DROPS[g.boss.kind][g.firstBroken]] : 'blunt'
}

export function movePlayer(g: Game, id: string, pos: Vec, aim: number, blocking: boolean): void {
  const p = g.players[id]
  if (!fighting(g) || !p || p.statue) return
  const to = clampToArena(pos, arenaOf(g))
  p.noise += dist(p.pos, to) * CFG.noise.step
  p.pos = to
  p.aim = aim
  p.blocking = blocking && holds(g, p, 'shield')
}

/** Stuns a player, unless another stun only just ended. */
function stun(g: Game, p: Player, attack: Attack): GameEvent[] {
  const kind = STUNS[attack.kind]
  // Without a tail, a sweep has little weight behind it.
  if (!kind || g.time < p.stun.until + (p.stun.until && CFG.stun.immune) || (attack.kind === 'sweep' && g.boss.parts.tail <= 0)) return []
  p.stun = { kind, until: g.time + CFG.stun[kind] }
  p.blocking = false
  return [{ e: 'stun', id: p.id, kind, from: { ...(attack.zone.shape === 'circle' ? attack.zone.at : g.boss.pos) } }]
}

/** Nothing hurts a hunter who's underground, down, or just got up. */
const safe = (g: Game, p: Player) => g.time < p.underUntil || p.stun.kind === 'down' && p.stun.until > 0 && g.time < p.stun.until + CFG.stun.safe

export function hurt(g: Game, id: string, attackId: number): GameEvent[] {
  const p = g.players[id]
  const attack = [...g.boss.recent, ...g.bites].find((a) => a.id === attackId)
  if (!fighting(g) || !p || p.statue || !attack || p.hurtBy.includes(attackId)) return []
  if (safe(g, p)) return []
  p.hurtBy = [...p.hurtBy, attackId].slice(-20)
  const fell = harm(g, p, attack.damage)
  return p.hp > 0 && !fell.length ? stun(g, p, attack) : fell
}

/** Takes health away. Returns what happens if that was the last of it. */
function harm(g: Game, p: Player, damage: number): GameEvent[] {
  const { id } = p
  p.hp = Math.max(0, p.hp - damage)
  if (p.hp > 0) return []
  const heart = p.items.find((i) => g.items[i]?.kind === 'heart')
  if (heart) {
    p.hp = CFG.revive.hp
    p.items = p.items.filter((i) => i !== heart)
    delete g.items[heart]
    return [{ e: 'heart', id }]
  }
  p.statue = true
  p.blocking = false
  p.threat = 0
  p.fellAt = g.time
  p.reviveProgress = 0
  p.stats.falls++
  return [{ e: 'fall', id }]
}

/** A hit that a cursed shield soaked up makes its next bash stronger. */
export function block(g: Game, id: string, attackId: number, itemId: string): GameEvent[] {
  const p = g.players[id]
  const shield = p && held(g, p, itemId)
  if (!fighting(g) || !p || p.statue || !shield?.cursed || shield.kind !== 'shield') return []
  if (p.hurtBy.includes(attackId) || ![...g.boss.recent, ...g.bites].some((a) => a.id === attackId)) return []
  p.hurtBy = [...p.hurtBy, attackId].slice(-20)
  shield.charge = Math.min(CFG.cursedLoot.maxCharge, (shield.charge ?? 0) + 1)
  return [{ e: 'block', id, charge: shield.charge }]
}

/** Shortens the cooldown of every item that's still recharging. */
function reward(g: Game, p: Player, kind: 'dodge' | 'greed', cut: number): GameEvent[] {
  for (const i of p.items) if (p.cooldowns[i]) p.cooldowns[i] -= cut
  // A missed swing starts a cooldown only on that player's side, so they decide whether this helped.
  return p.items.some((i) => g.items[i] && Object.hasOwn(TYPE_OF, g.items[i].kind)) ? [{ e: 'risk', id: p.id, kind, cut }] : []
}

/** Rewards a player who escaped an attack at the last moment. */
export function closeCall(g: Game, id: string, attackId: number): GameEvent[] {
  const p = g.players[id]
  if (!fighting(g) || !p || p.statue || p.hurtBy.includes(attackId) || !g.boss.recent.some((a) => a.id === attackId && a.kind !== 'hail' && a.kind !== 'beam')) return []
  p.hurtBy = [...p.hurtBy, attackId].slice(-20)
  return reward(g, p, 'dodge', dodgeReward(p))
}

export function removePlayer(g: Game, id: string): void {
  const p = g.players[id]
  if (!p) return
  for (const i of p.items) if (g.items[i]) g.items[i].pos = { ...p.pos }
  for (const i of Object.values(g.items)) i.claims = i.claims.filter((c) => c !== id)
  delete g.players[id]
}

/** The team fell. Nothing else ends a run. */
function finish(g: Game): GameEvent[] {
  g.phase = 'result'
  g.phaseEnds = null
  g.boss.attack = null
  g.mobs = {}
  g.fires = []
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
    p.reviveProgress = helpers.length ? p.reviveProgress + dt * Math.max(...helpers.map(reviveSpeed)) : 0
    if (p.reviveProgress >= CFG.revive.time) {
      for (const h of helpers) h.stats.revives++
      events.push(revive(p))
    }
  }
  return events
}

/** Lays the ember cloak's trail and burns whatever stands in a fire. */
export function stepFires(g: Game): GameEvent[] {
  const events: GameEvent[] = []
  const up = standing(g)
  for (const p of up) {
    const last = g.fires.findLast((f) => f.by === p.id)
    if (g.time < p.cloakUntil && !(last && last.until > g.time + CFG.cloak.burn - 1 && dist(last.pos, p.pos) < CFG.cloak.gap)) g.fires.push({ id: g.nextId++, pos: { ...p.pos }, r: CFG.fire.r, from: g.time, until: g.time + CFG.cloak.burn, by: p.id })
  }
  g.fires = g.fires.filter((f) => g.time < f.until)
  const lit = g.fires.filter((f) => g.time >= f.from)
  const due = (key: string) => g.time >= (g.burnAt[key] ?? 0) - 1e-9
  for (const p of up) {
    if (!due(p.id) || safe(g, p) || !lit.some((f) => !f.by && dist(f.pos, p.pos) <= f.r)) continue
    g.burnAt[p.id] = g.time + CFG.fire.every
    events.push({ e: 'burn', id: p.id, amount: CFG.fire.damage }, ...harm(g, p, CFG.fire.damage))
  }
  for (const p of Object.values(g.players)) {
    const key = `by ${p.id}`
    const own = lit.filter((f) => f.by === p.id)
    if (!own.length || !due(key)) continue
    const touches = (at: Vec, r: number) => own.some((f) => dist(f.pos, at) <= f.r + r)
    const cursed = p.items.some((i) => g.items[i]?.kind === 'cloak' && g.items[i].cursed)
    const power = CFG.weapons.cloak.damage * (cursed ? CFG.cursedLoot.damage : 1) * damageBoost(p, 'cloak') * buff(g, p)
    const burnt = [
      ...(g.boss.hp > 0 && g.boss.under === null && touches(g.boss.pos, CFG.bossBody) ? strikeBoss(g, p, 'cloak', 'body', power) : []),
      ...Object.values(g.mobs).filter((m) => g.time >= m.emergesAt && touches(m.pos, CFG.swarm.r)).map((m) => strikeMob(g, p, 'cloak', m, power)),
    ]
    if (burnt.length) g.burnAt[key] = g.time + CFG.fire.every
    events.push(...burnt)
  }
  return events
}

/** The ground gives way, and everyone falls into the cave below. */
function collapse(g: Game): GameEvent[] {
  const b = g.boss
  b.attack = b.hail = null
  b.chain = 0
  b.recent = []
  g.fires = []
  g.trees = []
  g.caveAt = g.time + CFG.cave.fall
  b.nextAttackAt = g.caveAt + 1
  return [{ e: 'collapse' }]
}

/** Advances the whole game by dt seconds. Only the host calls this. */
export function step(g: Game, dt: number, rng: Rng): GameEvent[] {
  g.time += dt
  const players = Object.values(g.players)
  if (g.phase === 'loot') {
    if (g.time < g.phaseEnds! && !players.every((p) => p.ready)) return []
    settleLoot(g, rng)
    return startFight(g, g.stage + 1, pickResist(g))
  }
  if (!fighting(g)) return []

  for (const p of players) {
    p.threat *= 0.5 ** (dt / CFG.threatHalfLife)
    p.noise *= 0.5 ** (dt / CFG.noise.halfLife)
  }
  const b = g.boss
  if (b.hp <= 0) {
    openSplit(g, rng)
    if (!g.run[g.stage + 1]) {
      const next = nextFight(g.run.map((kind, i) => ({ kind, ...(g.mecha[i] && { mecha: true as const }) })), rng)
      g.run[g.stage + 1] = next.kind
      g.mecha[g.stage + 1] = !!next.mecha
    }
    g.mobs = {}
    g.fires = []
    b.attack = null
    g.phase = 'loot'
    g.phaseEnds = g.time + CFG.lootTime
    for (const p of players) Object.assign(p, { statue: false, hp: maxHp(p), blocking: false, ready: false })
    return [{ e: 'phase', phase: 'loot' }]
  }
  if (!players.some((p) => !p.statue || p.autoRevive)) return finish(g)

  if (g.stage > 0 && b.weakHp === 0 && g.time >= b.weakBackAt) b.weakHp = CFG.weakHp
  const { caveAt } = MONSTERS[b.kind]
  if (caveAt && g.caveAt === null && b.hp <= b.maxHp * caveAt && g.time >= b.toppledUntil && b.under === null) return collapse(g)
  g.trees = g.trees.filter((t) => g.time < (t.until ?? Infinity))
  if (inCave(g)) {
    // Guests move their own hunters, but everything else has to come along.
    b.pos = clampToArena(b.pos, arenaOf(g))
    for (const o of [...players.filter((p) => p.statue), ...Object.values(g.items)]) if (o.pos) o.pos = clampToArena(o.pos, arenaOf(g))
  }
  const events = [...stepRevives(g, dt), ...stepBoss(g, dt, rng), ...stepMobs(g, dt), ...stepFires(g)]
  if (b.hp <= b.maxHp * (MONSTERS[b.kind].swarm?.at[b.waves] ?? -1)) {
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
