import { CFG, MONSTERS, STUNS, baseOf, stageOf } from './config'
import { armed, monsterOf } from './mecha'
import { ahead, angleTo, clampToArena, dist, inZone, turn } from './geometry'
import { arenaOf, clearOfTrees, plant, sizeOf, treeAhead, treesUp } from './terrain'
import type { Attack, AttackKind, Game, GameEvent, Player, Rng, Tree, Vec, Zone } from './types'

/** Who it's after: a hunter, or an echo skull. */
type Prey = Pick<Player, 'id' | 'pos'>

function chooseTarget(g: Game): Prey | undefined {
  const b = g.boss
  if (g.decoy && g.time < g.decoy.until) return { id: 'decoy', pos: g.decoy.pos }
  const lure = (p: Player) => (MONSTERS[b.kind].blind ? p.noise : p.threat)
  const up = Object.values(g.players).filter((p) => !p.statue)
  const taunter = g.time < b.targetUntil ? up.find((p) => p.id === b.target) : undefined
  if (taunter) return taunter
  const top = up.sort((x, y) => lure(y) - lure(x) || dist(x.pos, b.pos) - dist(y.pos, b.pos))[0]
  const current = up.find((p) => p.id === b.target)
  // Two similar hitters would otherwise make the boss spin back and forth.
  return current && lure(current) > 0 && lure(top) < lure(current) * CFG.threatLead ? current : top
}

/** Knocks the boss over, unless it only just got up. Running into a tree or boulder always does. */
export function topple(g: Game, tree?: Tree): GameEvent[] {
  const b = g.boss
  if (!tree && g.time < b.toppleReadyAt) return []
  b.recent = b.recent.filter((a) => a.id !== b.attack?.id && a.kind !== 'hail' && a.kind !== 'mine')
  b.hail = null
  b.attack = null
  // A tree only interrupts a stampede.
  if (!tree) b.chain = 0
  g.fires = g.fires.filter((f) => f.by || f.from <= g.time)
  dropPending(g)
  b.toppledUntil = g.time + (tree ? CFG.tree.fall : CFG.wound.topple)
  b.toppleReadyAt = b.toppledUntil + CFG.wound.steady
  b.nextAttackAt = b.toppledUntil + 1
  return [{ e: 'topple', ...(tree && { tree: { ...tree.pos }, ...(tree.rock && { rock: true as const }) }) }]
}

/** Boulders that were still falling never land. */
function dropPending(g: Game): void {
  g.trees = g.trees.filter((t) => !t.rock || t.by || t.growsAt! <= g.time)
}

function light(g: Game, pos: Vec, from: number, time: number): void {
  g.fires.push({ id: g.nextId++, pos, r: CFG.fire.r, from, until: from + time })
}

/** A line of fire on the ground. */
function trail(g: Game, from: Vec, to: Vec): void {
  for (let d = CFG.fire.gap; d <= dist(from, to); d += CFG.fire.gap) light(g, ahead(from, angleTo(from, to), d), g.time, CFG.fire.trail)
}

/** The end of a stampede or rampage: a broken tree or boulder and a long fall, or a wall. Stampedes leave a burning trail. */
function crash(g: Game, kind: 'stampede' | 'rampage', from: Vec, to: Vec): GameEvent[] {
  const angle = angleTo(from, to)
  const hit = treeAhead(g, from, angle, CFG.attacks[kind].w)
  if (!hit) {
    g.boss.pos = { ...to }
    if (kind === 'stampede') trail(g, from, to)
    return []
  }
  g.boss.pos = ahead(to, angle, -(CFG.bossBody + sizeOf(hit.tree)))
  // A boulder ends a rampage for good, but another stampede can follow a tree.
  if (kind === 'rampage') g.boss.chain = 0
  if (hit.tree.rock) g.trees = g.trees.filter((t) => t !== hit.tree)
  else {
    hit.tree.growsAt = null
    const rocks = g.trees.filter((t) => t.rock)
    if (g.trees.every((t) => t.rock || t.growsAt === null)) g.trees = [...plant(g.time + CFG.tree.regrow, angle), ...rocks]
  }
  return topple(g, hit.tree)
}

/** The hunter farthest from any teammate, unless someone is taunting. */
function chooseLoner(g: Game, target: Prey): Prey {
  if (g.time < g.boss.targetUntil || target.id === 'decoy') return target
  const up = Object.values(g.players).filter((p) => !p.statue)
  const apart = (p: Player) => Math.min(...up.filter((o) => o !== p).map((o) => dist(o.pos, p.pos)))
  return up.length < 2 ? target : up.reduce((a, b) => (apart(b) > apart(a) ? b : a))
}

type Move = Exclude<AttackKind, 'bite' | 'hail' | 'flame' | 'mine'>

/** Whether its hail comes in rows with a gap: graves, or a mecha Crustjaw's missiles. */
const inRows = (b: Game['boss']) => b.kind === 'tollkeeper' || (b.mecha && baseOf(b.kind) === 'crustjaw')

/** How far it can run before it leaves the arena. */
function room(g: Game, at: Vec, angle: number, most = CFG.arena * 2): number {
  let length = most
  while (length > 0.5 && Math.hypot(...Object.values(ahead(at, angle, length))) > arenaOf(g)) length -= 0.25
  return length
}

/** Off the wall like a ball, leaning toward its prey. */
function bounce(g: Game, target: Vec): number {
  const b = g.boss
  const wall = angleTo({ x: 0, z: 0 }, b.pos)
  const back = wall + Math.PI
  const angle = back - turn(b.angle, wall)
  const lean = turn(angleTo(b.pos, target), angle)
  const leant = turn(angle + Math.sign(lean) * Math.min(0.5, Math.abs(lean)), back)
  // Too flat, and it would only scrape along the wall.
  return back + Math.sign(leant) * Math.min(0.9, Math.abs(leant))
}

/** Where an attack lands. `left` is how many follow-ups are still to come. */
function aimAt(g: Game, kind: Move, target: Prey, raging: boolean, left: number): Zone {
  const b = g.boss
  const a = CFG.attacks
  const at = { ...b.pos }
  switch (kind) {
    case 'rampage':
    case 'stampede': {
      b.angle = kind === 'rampage' && left < b.chainFrom ? bounce(g, target.pos) : angleTo(b.pos, target.pos)
      const length = room(g, at, b.angle, treeAhead(g, at, b.angle, a[kind].w)?.along)
      return { shape: 'lane', from: at, to: ahead(at, b.angle, length), w: a[kind].w }
    }
    case 'burrow':
      return { shape: 'circle', at, r: a.burrow.r }
    case 'toss':
      b.angle = angleTo(b.pos, target.pos)
      // One saw from each antler, crossing where the prey stands, so standing still is no answer.
      if (armed(b, 'saws')) return { shape: 'many', zones: [-1, 1].map((s) => {
        const from = ahead(at, b.angle + (s * Math.PI) / 2, a.toss.sawSide)
        const aim = angleTo(from, target.pos)
        return { shape: 'lane', from, to: ahead(from, aim, room(g, from, aim)), w: a.toss.sawW }
      }) }
      return { shape: 'arc', at, angle: b.angle, half: a.toss.half, r: a.toss.r }
    case 'charge':
      b.angle = angleTo(b.pos, target.pos)
      return { shape: 'lane', from: at, to: ahead(at, b.angle, room(g, at, b.angle, a.charge.length)), w: a.charge.w }
    case 'sweep':
      return { shape: 'arc', at, angle: b.angle + Math.PI, half: a.sweep.half, r: a.sweep.r }
    case 'dive': {
      const far = Object.values(g.players).filter((p) => !p.statue).sort((x, y) => dist(y.pos, b.pos) - dist(x.pos, b.pos))[0]
      const prey = b.kind !== 'stag' ? chooseLoner(g, target) : g.time < b.targetUntil || target.id === 'decoy' ? target : far
      b.angle = angleTo(b.pos, prey.pos)
      return { shape: 'circle', at: { ...prey.pos }, r: a.dive.r }
    }
    case 'volley': {
      // A gatling's later bursts sweep on instead of aiming again.
      b.angle = left < b.chainFrom ? b.angle + a.volley.sweep : angleTo(b.pos, target.pos)
      const lanes = raging ? a.volley.rageLanes : a.volley.lanes
      return { shape: 'many', zones: Array.from({ length: lanes }, (_, i) => ({ shape: 'lane', from: at, to: ahead(at, b.angle + (i - (lanes - 1) / 2) * a.volley.gap, a.volley.length), w: a.volley.w })) }
    }
    case 'roar':
      return { shape: 'circle', at, r: b.kind === 'gnawdeep' ? a.roar.loud : a.roar.r }
    case 'beam':
      // After the first, each one turns on instead of aiming again.
      b.angle = left < b.chainFrom ? b.angle + a.beam.step : angleTo(b.pos, target.pos)
      return { shape: 'lane', from: at, to: ahead(at, b.angle, CFG.arena * 2), w: a.beam.w }
    case 'sonar':
      return { shape: 'circle', at: { x: 0, z: 0 }, r: arenaOf(g) + 0.5 }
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
  const { moves } = monsterOf(b)
  let roll = rng()
  return (moves.find(([, odds]) => (roll -= odds) < 0) ?? moves.at(-1)!)[0]
}

/** Warns of an attack without making it what the boss is busy with. */
function warn(g: Game, kind: AttackKind, zone: Zone, windup: number, echo = false): Attack {
  const damage = Math.round(CFG.attacks[kind].damage * stageOf(g.stage).damage)
  const attack: Attack = { id: g.nextId++, kind, zone, windup, damage, ...(echo && { echo }) }
  // Long enough for a tunnel's worth of mines on top of everything else.
  g.boss.recent = [...g.boss.recent, attack].slice(-40)
  return attack
}

function begin(g: Game, kind: AttackKind, zone: Zone, windup: number, echo = false): GameEvent {
  const attack = warn(g, kind, zone, windup, echo)
  g.boss.attack = attack
  g.boss.attackEnds = g.time + windup
  return { e: 'attack', attack }
}

/** A mecha weapon's second pass, which never leads to a third. */
function again(g: Game, kind: AttackKind, zone: Zone, windup: number): GameEvent {
  const event = begin(g, kind, zone, windup, true)
  g.boss.attack!.back = true
  return event
}

/** What falls next: a drop on a hunter with strays around it, or a row of graves with a gap. */
function hailZone(g: Game, rng: Rng): Zone {
  const b = g.boss
  const { r, rows, rowGap, spacing, strays } = CFG.attacks.hail
  const { left, angle } = b.hail!
  let spots: Vec[]
  if (inRows(b)) {
    const line = ahead({ x: 0, z: 0 }, angle, (rows - left - (rows - 1) / 2) * rowGap)
    const gap = 2 + Math.floor(rng() * 4)
    spots = [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => i !== gap).map((i) => ahead(line, angle + Math.PI / 2, (i - 3.5) * spacing))
    spots = spots.filter((at) => Math.hypot(at.x, at.z) < CFG.arena + 0.5)
  } else {
    const up = Object.values(g.players).filter((p) => !p.statue)
    spots = Array.from({ length: strays }, () => ahead({ x: 0, z: 0 }, rng() * Math.PI * 2, Math.sqrt(rng()) * (arenaOf(g) - 1)))
    if (up.length) spots.unshift({ ...up[left % up.length].pos })
  }
  return { shape: 'many', zones: spots.map((at) => ({ shape: 'circle', at, r })) }
}

/** Now and then, a falling rock stays as a boulder. */
function settle(g: Game, zone: Zone): void {
  // The last spot is a stray, so boulders don't land on hunters.
  const spot = zone.shape === 'many' && zone.zones.at(-1)
  if (!spot || spot.shape !== 'circle' || g.boss.hail!.left % 2) return
  const rocks = g.trees.filter((t) => t.rock && !t.by)
  const apart = 2 * (CFG.rock.r + CFG.hunterR) + 0.2
  if (rocks.length >= CFG.rock.max || rocks.some((t) => dist(t.pos, spot.at) < apart)) return
  g.trees.push({ pos: { ...spot.at }, growsAt: g.time + CFG.attacks.hail.windup, rock: true })
}

export function stepBoss(g: Game, dt: number, rng: Rng): GameEvent[] {
  const b = g.boss
  if (g.time < b.toppledUntil || (g.caveAt !== null && g.time < g.caveAt)) return []
  const monster = monsterOf(b)
  const wild = g.time < b.enragedUntil
  const rage = wild ? CFG.frenzy : monster.rage && b.hp < b.maxHp * monster.rage.at ? monster.rage : null
  if (b.hail) {
    if (g.time < b.hail.nextAt) return []
    const zone = hailZone(g, rng)
    const event = begin(g, 'hail', zone, CFG.attacks.hail.windup)
    if (b.kind === 'stag' && zone.shape === 'many') for (const z of zone.zones) if (z.shape === 'circle') light(g, z.at, g.time + CFG.attacks.hail.windup, CFG.fire.ember)
    if (b.kind === 'gnawdeep') settle(g, zone)
    b.hail.nextAt = g.time + (inRows(b) ? CFG.attacks.hail.rowStep : CFG.attacks.hail.step) * (rage?.windup ?? 1)
    if (--b.hail.left <= 0) b.hail = null
    return [event]
  }
  if (b.under !== null && !b.attack) {
    const prey = chooseTarget(g)
    const pace = CFG.burrow.walk * (wild ? CFG.frenzy.walk : 1) * dt
    if (prey) {
      b.target = prey.id
      b.angle = angleTo(b.pos, prey.pos)
      b.pos = clampToArena(dist(b.pos, prey.pos) <= pace ? { ...prey.pos } : ahead(b.pos, b.angle, pace), arenaOf(g))
    }
    const { r, windup, every } = CFG.attacks.mine
    const mines: GameEvent[] = armed(b, 'mines') && Math.floor(g.time / every) > Math.floor((g.time - dt) / every) ? [{ e: 'attack', attack: warn(g, 'mine', { shape: 'circle', at: { ...b.pos }, r }, windup) }] : []
    const close = prey && dist(b.pos, prey.pos) < 0.3 && g.time >= b.under - CFG.burrow.time + CFG.burrow.least
    if (g.time < b.under && !close) return mines
    return [...mines, begin(g, 'burrow', { shape: 'circle', at: { ...b.pos }, r: CFG.attacks.burrow.r }, CFG.attacks.burrow.windup * (rage?.windup ?? 1))]
  }
  const done = b.attack
  if (done) {
    if (g.time < b.attackEnds) return []
    b.attack = null
    if (done.kind === 'charge' && done.zone.shape === 'lane') b.pos = { ...done.zone.to }
    if (done.kind === 'dive' && done.zone.shape === 'circle') {
      if (armed(b, 'afterburner')) trail(g, b.pos, done.zone.at)
      b.pos = clearOfTrees(g, { ...done.zone.at }, CFG.bossBody)
    }
    if ((done.kind === 'stampede' || done.kind === 'rampage') && done.zone.shape === 'lane') {
      const fell = crash(g, done.kind, done.zone.from, done.zone.to)
      if (fell.length) return fell
      const prey = chooseTarget(g)
      if (done.kind === 'stampede' && !done.back && prey && armed(b, 'rocket')) {
        // Its rockets carry it off the wall and back across the arena.
        const { w, repeat } = CFG.attacks.stampede
        const from = { ...b.pos }
        b.angle = bounce(g, prey.pos)
        return [again(g, 'stampede', { shape: 'lane', from, to: ahead(from, b.angle, room(g, from, b.angle, treeAhead(g, from, b.angle, w)?.along)), w }, repeat)]
      }
    }
    if (done.kind === 'burrow') {
      b.under = null
      const { zone } = done
      g.trees = g.trees.filter((t) => !t.rock || t.growsAt! > g.time || !inZone(t.pos, zone))
      if (b.chain > 0) {
        b.chain--
        b.under = g.time + CFG.burrow.time
        return [{ e: 'dig' }]
      }
    }
    // The saws come back the way they went.
    if (done.kind === 'toss' && !done.back && armed(b, 'saws')) return [again(g, 'toss', done.zone, CFG.attacks.toss.repeat)]
    // The flamethrower fires while the roar still has everyone cowering.
    if (done.kind === 'roar' && armed(b, 'flame')) return [begin(g, 'flame', done.zone, CFG.attacks.flame.windup, true)]
    if (done.kind === 'flame' && done.zone.shape === 'circle') {
      const { ring } = CFG.attacks.flame
      const count = Math.floor((ring * Math.PI * 2) / CFG.fire.gap)
      for (let i = 0; i < count; i++) light(g, ahead(done.zone.at, (i / count) * Math.PI * 2, ring), g.time, CFG.fire.ember)
    }
    // The curse replays the slam in the same place.
    if (done.kind === 'glitch') return [begin(g, 'slam', done.zone, CFG.attacks.glitch.repeat, true)]
    const next = b.chain > 0 && chooseTarget(g)
    if (next && (done.kind === 'charge' || done.kind === 'stampede' || done.kind === 'rampage' || done.kind === 'dive' || done.kind === 'grasp' || done.kind === 'toll' || done.kind === 'volley' || done.kind === 'beam')) {
      b.chain--
      b.target = next.id
      return [begin(g, done.kind, aimAt(g, done.kind, next, !!rage, b.chain), CFG.attacks[done.kind].repeat, true)]
    }
    const finisher = !done.finisher && monster.combos[done.kind]
    const prey = finisher && chooseTarget(g)
    if (finisher && prey && rng() < CFG.combo.odds[rage ? 1 : 0]) {
      b.target = prey.id
      const event = begin(g, finisher, aimAt(g, finisher, prey, !!rage, (b.chainFrom = 0)), CFG.attacks[finisher].windup * CFG.combo.windup * (rage?.windup ?? 1), true)
      b.attack!.finisher = true
      return [event]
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
      b.hail = { left: inRows(b) ? rows : (rage ? rageDrops : drops)[Object.keys(g.players).length - 1], nextAt: g.time, angle: angleTo(b.pos, target.pos) }
      b.chain = 0
      return stepBoss(g, 0, rng)
    }
    b.chain = b.chainFrom = (monster.chain?.[kind]?.[rage ? 1 : 0] ?? 1) - 1
    if (kind === 'burrow') {
      b.under = g.time + CFG.burrow.time
      return [{ e: 'dig' }]
    }
    const event = begin(g, kind, aimAt(g, kind, target, !!rage, b.chain), CFG.attacks[kind].windup * (rage?.windup ?? 1))
    // The magnet drags everyone in before the first ring, which is the one closest to it.
    return kind === 'toll' && armed(b, 'magnet') ? [event, { e: 'pull', to: { ...b.pos } }] : [event]
  }
  const t = turn(angleTo(b.pos, target.pos), b.angle)
  b.angle = turn(b.angle + Math.sign(t) * Math.min(Math.abs(t), monster.turn * dt), 0)
  const pace = monster.walk * (wild ? CFG.frenzy.walk : 1) * dt
  const away = dist(b.pos, target.pos)
  if (away <= CFG.bossStop && !monster.prowls) return []
  const goal = away > CFG.bossStop ? ahead(b.pos, angleTo(b.pos, target.pos), pace) : clampToArena(ahead(target.pos, angleTo(target.pos, b.pos) + pace / CFG.bossStop, CFG.bossStop), arenaOf(g))
  const tree = treesUp(g).find((o) => dist(o.pos, goal) < CFG.bossBody + sizeOf(o))
  if (tree) {
    const space = CFG.bossBody + sizeOf(tree)
    // Walks around it, on the side closer to its prey.
    const a = angleTo(tree.pos, b.pos)
    b.pos = ahead(tree.pos, a + (Math.sign(turn(angleTo(tree.pos, target.pos), a)) || 1) * (pace / space), space)
  } else b.pos = goal
  return []
}
