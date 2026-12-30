import * as THREE from 'three'
import { CFG, STARTERS, TYPE_OF } from '../game/config'
import { ahead, angleTo, bodyPoint, dist, tailPoint, turn } from '../game/geometry'
import { fighting, reachOf } from '../game/sim'
import { SHROOMS, inCave } from '../game/terrain'
import type { Attack, Game, GameEvent, HitPart, Item, MonsterKind, Player, Vec, Weapon, Zone } from '../game/types'
import { COLORS, ORANGE, arenaTree, boulderModel, caveScenery, crustlingModel, dispose, hunterModel, lootModel, scenery } from './models'
import type { Sound } from '../audio'
import { type BossHooks, createBoss, dropY } from './boss'
import { GHOSTFIRE, fallingModel, mineModel, mournerModel } from './monsters'
import { createEffects } from './effects'
import { FOG, createRetroRenderer } from './retro'

export type Me = { pos: Vec; aim: number; dodging?: boolean; swungAt?: number; blocking?: boolean }

type Hunter = { model: THREE.Group; key: string; light: THREE.PointLight; ring: THREE.Mesh; dome: THREE.Mesh; aura: THREE.Mesh; mark: THREE.Mesh; swungAt: number; backhand: boolean; walk: number; hopAt: number }
type Warning = { attack: Attack; start: number; group: THREE.Group; grow(t: number): void }
type Debris = { model: THREE.Object3D; v: THREE.Vector3; spin: number; until: number }

const RED = 0xff2a1c
const PING = 0x9fe8ff
const CAVE = 0x07060c
const HEAL = 0x7dffb0
const RISK = 0x7fe8ff
const FLESH = 0xff70c4
const CURSED = 0xc070ff
const WARM = 0xffd890
/** Effect colors avoid red and orange, which mean "move" and "break this part". */
const SWING: Record<Weapon, number> = {
  longsword: 0xd8f0ff, hammer: 0xb8c0ff, flail: 0xfff0a0, lantern: 0xffe8a0, whip: 0x9dff8a, shield: 0xc8a0ff, lance: 0xf4f0d0,
  fan: 0xa8b4ff, cage: 0x8dffe0, beak: 0xe8ffb0, hooves: 0xd8e0c8, cloak: GHOSTFIRE, bow: 0xb8ffe4, claws: 0xe0c8b0, plate: 0xb0b8d0, skull: 0xffe6b0, chain: 0xc8d0f0, grave: 0xa8c0c8, bell: 0xffe0a0,
}
const ease = (dt: number) => 1 - Math.exp(-dt / 0.08)
const flat = (color: number, opacity: number) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: false, side: THREE.DoubleSide })

/** The red ground of an attack. `grow` fills it up from 0 to 1. Sonar is pale blue instead, because the answer to it isn't to move. */
function zoneModel(z: Zone, color = RED): { group: THREE.Group; grow(t: number): void } {
  const g = new THREE.Group()
  if (z.shape === 'many') {
    const all = z.zones.map((one) => zoneModel(one, color))
    g.add(...all.map((one) => one.group))
    return { group: g, grow: (t) => all.forEach((one) => one.grow(t)) }
  }
  const fill = new THREE.Group()
  const lay = (geo: THREE.BufferGeometry, opacity: number, y: number) => {
    const m = new THREE.Mesh(geo.rotateX(-Math.PI / 2), flat(color, opacity))
    m.position.y = y
    return m
  }
  if (z.shape === 'lane') {
    const length = Math.hypot(z.to.x - z.from.x, z.to.z - z.from.z)
    const strip = (w: number, x: number, opacity: number, y: number) => {
      const m = lay(new THREE.PlaneGeometry(w, length), opacity, y)
      m.position.x = x
      m.position.z = length / 2
      return m
    }
    fill.add(strip(z.w, 0, 0.4, 0.05))
    g.add(strip(z.w, 0, 0.28, 0.04), strip(0.12, z.w / 2, 0.95, 0.06), strip(0.12, -z.w / 2, 0.95, 0.06), fill)
    g.position.set(z.from.x, 0, z.from.z)
    g.rotation.y = Math.atan2(z.to.x - z.from.x, z.to.z - z.from.z)
    return { group: g, grow: (t) => void (fill.scale.z = t) }
  }
  if (z.shape === 'ring') {
    const band = (a: number, b: number, opacity: number, y: number) => lay(new THREE.RingGeometry(a, b, 44), opacity, y)
    const heat = band(z.inner, z.r, 0, 0.05)
    g.add(band(z.inner, z.r, 0.28, 0.04), heat, band(z.r - 0.13, z.r, 0.95, 0.06))
    if (z.inner) g.add(band(z.inner, z.inner + 0.13, 0.95, 0.06))
    g.position.set(z.at.x, 0, z.at.z)
    return { group: g, grow: (t) => void (heat.material.opacity = t * 0.45) }
  }
  {
    const half = z.shape === 'arc' ? z.half : Math.PI
    const start = -Math.PI / 2 - half
    fill.add(lay(new THREE.CircleGeometry(z.r, 28, start, half * 2), 0.4, 0.05))
    g.add(lay(new THREE.CircleGeometry(z.r, 28, start, half * 2), 0.28, 0.04), lay(new THREE.RingGeometry(z.r - 0.13, z.r, 36, 1, start, half * 2), 0.95, 0.06), fill)
    g.position.set(z.at.x, 0, z.at.z)
    if (z.shape === 'arc') g.rotation.y = z.angle
  }
  return { group: g, grow: (t) => void fill.scale.set(t, 1, t) }
}

/** Hangs something above every spot of a hail zone and drops it as the attack lands. */
function rain(z: ReturnType<typeof zoneModel>, zone: Zone, look: Parameters<typeof fallingModel>[0]): ReturnType<typeof zoneModel> {
  const things = (zone.shape === 'many' ? zone.zones : []).flatMap((spot, i) => {
    if (spot.shape !== 'circle') return []
    const m = fallingModel(look)
    m.position.set(spot.at.x, 14, spot.at.z)
    m.rotation.set(0.12, i * 1.7, 0.1)
    z.group.add(m)
    return [m]
  })
  return {
    group: z.group,
    grow(t) {
      z.grow(t)
      const drop = Math.max(0, (t - 0.5) / 0.5)
      for (const m of things) m.position.y = 14 * (1 - drop ** 1.6)
    },
  }
}

export function createScene(canvas: HTMLCanvasElement, reducedMotion: boolean, sound: (s: Sound) => void = () => {}) {
  const retro = createRetroRenderer(canvas, !reducedMotion)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(FOG)
  const fog = new THREE.Fog(FOG, 17, 36)
  scene.fog = fog
  const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 80)
  const sky = new THREE.HemisphereLight(0x8a90d8, 0x2a3040, 1.7)
  const marsh = scenery(CFG.arena)
  const cave = caveScenery(CFG.cave.r, SHROOMS)
  cave.group.visible = false
  scene.add(sky, marsh, cave.group)
  const moon = new THREE.DirectionalLight(0xb8c4ff, 1.5)
  moon.position.set(-6, 10, 3)
  scene.add(moon)

  const hunters = new Map<string, Hunter>()
  const items = new Map<string, THREE.Group>()
  const mobs = new Map<string, { model: THREE.Group; flash: { value: number }; hitAt: number; up: boolean; biteAt: number; bite: number | null }>()
  const debris: Debris[] = []
  const trees: THREE.Group[] = []
  // Every flame in two draws, because a stampede leaves dozens.
  const MAX_FIRES = 80
  const many = (geo: THREE.BufferGeometry, material: THREE.Material, count: number) => {
    const m = new THREE.InstancedMesh(geo, material, count)
    m.frustumCulled = false
    m.count = 0
    scene.add(m)
    return m
  }
  const tongues = many(new THREE.ConeGeometry(0.26, 1, 5).translate(0, 0.5, 0), flat(GHOSTFIRE, 0.8), MAX_FIRES * 4)
  const danger = many(new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2), flat(RED, 0.3), MAX_FIRES)
  const friendly = many(new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2), flat(GHOSTFIRE, 0.2), MAX_FIRES)
  const decoy = lootModel({ kind: 'skull' })
  decoy.scale.setScalar(2.2)
  decoy.visible = false
  scene.add(decoy)
  let screamAt = 0
  /** How lit the cave is, from 0 to 1. */
  let shine = 0
  let warnings: Warning[] = []
  const effects = createEffects(scene, reducedMotion)
  let last = 0
  let shake = 0
  const hooks: BossHooks = {
    reducedMotion,
    sound,
    shake: (n) => {
      if (!reducedMotion) shake = Math.max(shake, n)
    },
  }
  const crustjaw = createBoss(scene, effects, hooks, 'crustjaw')
  // The cursed Crustjaw is the same animal.
  const rigs = { crustjaw, cursed: crustjaw, mourngale: createBoss(scene, effects, hooks, 'mourngale'), stag: createBoss(scene, effects, hooks, 'stag'), gnawdeep: createBoss(scene, effects, hooks, 'gnawdeep'), tollkeeper: createBoss(scene, effects, hooks, 'tollkeeper') }
  let rig = crustjaw
  let boss = rig.root
  let kind: MonsterKind = 'crustjaw'
  /** Whether the boss lies on its side. */
  let down = false
  function meet(kind: MonsterKind) {
    if (rig === rigs[kind]) return
    rig.leave()
    rig = rigs[kind]
    boss = rig.root
  }
  const look = new THREE.Vector3(0, 0, 0)
  let snapped = ''

  /** A hunter's place in the lobby, counted from the middle. */
  function lineup(g: Game, p: Player) {
    const all = Object.values(g.players)
    return all.filter((o) => o.color < p.color).length - (all.length - 1) / 2
  }

  function updateHunter(p: Player, g: Game, me: Me | null, now: number, dt: number) {
    const kinds = p.items.flatMap((i) => (g.items[i] ? [{ kind: g.items[i].kind, cursed: g.items[i].cursed }] : []))
    const key = JSON.stringify([p.look.hat, p.look.outfit, p.look.weapon, p.color, kinds, p.statue])
    let h = hunters.get(p.id)
    if (!h) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(CFG.revive.radius - 0.12, CFG.revive.radius, 32).rotateX(-Math.PI / 2), flat(0x9fe8ff, 0.8))
      const light = new THREE.PointLight(COLORS[p.color], 14, 7, 1.6)
      const dome = new THREE.Mesh(new THREE.SphereGeometry(1.25, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), flat(SWING.shield, 0.3))
      const aura = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.78, 20).rotateX(-Math.PI / 2), flat(WARM, 0.9))
      const mark = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 4).rotateX(-Math.PI / 2), flat(0xffe23c, 0.95))
      scene.add(ring, light, dome, aura, mark)
      h = { model: new THREE.Group(), key: '', light, ring, dome, aura, mark, swungAt: -9, backhand: false, walk: 0, hopAt: -9 }
      h.model.position.set(p.pos.x, 0, p.pos.z)
      hunters.set(p.id, h)
    }
    if (h.key !== key) {
      const old = h.model
      h.model = hunterModel(p.look, p.color, kinds, p.statue)
      h.model.position.copy(old.position)
      h.model.rotation.copy(old.rotation)
      dispose(old)
      scene.add(h.model)
      h.key = key
    }
    const m = h.model
    const lobby = g.phase === 'lobby'
    const x = lobby ? lineup(g, p) * 1.6 : (me?.pos.x ?? p.pos.x)
    const z = me?.pos.z ?? p.pos.z
    const k = me || lobby ? 1 : ease(dt)
    const moved = Math.hypot(x - m.position.x, z - m.position.z)
    m.position.x += (x - m.position.x) * k
    m.position.z += (z - m.position.z) * k
    m.rotation.y = lobby ? 0 : m.rotation.y + turn(me?.aim ?? p.aim, m.rotation.y) * k
    h.walk = moved > 0.005 && !p.statue ? h.walk + dt * 13 : 0
    m.position.y = p.statue ? 0 : lobby ? Math.abs(Math.sin(now * 2 + p.color)) * 0.04 : Math.abs(Math.sin(h.walk)) * 0.12
    m.rotation.x = me?.dodging ? 0.7 : 0
    const hop = (now - h.hopAt) / CFG.hooves.time
    if (hop < 1) m.position.y = Math.sin(hop * Math.PI) * 1.9
    // Thrown on their back, or cowering with their head down.
    const left = g.phase === 'fight' && !p.statue ? p.stun.until - g.time : 0
    if (left > 0 && p.stun.kind === 'down') {
      const s = CFG.stun.down - left
      m.rotation.x = -1.45 * Math.min(1, s / 0.15, left / 0.2)
      m.position.y = 0.25 + Math.sin(Math.min(1, s / CFG.stun.pushTime) * Math.PI) * 0.7
    } else if (left > 0) {
      m.rotation.x = 0.55
      if (!reducedMotion) m.position.x += Math.sin(now * 55) * 0.05
    }
    // Underground, only the dirt shows.
    const digging = g.phase === 'fight' && !p.statue && g.time < p.underUntil - CFG.lagTime
    if (digging !== !m.visible) effects.rocks({ x: m.position.x, z: m.position.z }, 10, 0x6a6074)
    m.visible = !digging
    if (digging) effects.dust({ x: m.position.x, z: m.position.z }, 1, 0.4)
    m.position.y += dropY(g)
    m.scale.y = left > 0 && p.stun.kind === 'roar' ? 0.8 : 1

    const swing = (now - Math.max(h.swungAt, me?.swungAt ?? -9)) / { longsword: 0.22, hammer: 0.34, flail: 0.26, lantern: 0.22 }[STARTERS[p.look.weapon]]
    const weapon = m.getObjectByName('weapon')
    if (weapon) {
      const cut = swing < 1 ? Math.sin(swing * Math.PI) : 0
      weapon.rotation.x = cut * 1.9
      weapon.rotation.z = p.look.weapon === 0 ? cut * (h.backhand ? -0.9 : 0.9) : 0
    }

    const at = (o: THREE.Object3D, y: number) => o.position.set(m.position.x, y, m.position.z)
    const active = fighting(g) && !p.statue
    const buffed = active && g.time < p.buffUntil
    h.dome.visible = active && (me?.blocking ?? p.blocking)
    h.aura.visible = buffed
    h.mark.visible = active && g.boss.target === p.id
    at(h.dome, 0)
    at(h.aura, 0.08)
    at(h.mark, 0.075)
    if (!reducedMotion) {
      h.dome.scale.setScalar(1 + Math.sin(now * 14) * 0.03)
      h.mark.rotation.y = now * 1.5
    }
    h.light.color.setHex(buffed ? WARM : COLORS[p.color])

    // In the lobby, light faces instead of hats.
    h.light.position.set(m.position.x, lobby ? 1.4 : 1.7, m.position.z + (lobby ? 1.6 : 0))
    h.light.intensity = p.statue ? 0 : (buffed ? 24 : 14) * (inCave(g) ? 1.7 : 1)
    h.light.distance = inCave(g) ? 8.5 : 7
    h.ring.visible = p.statue
    if (p.statue) {
      h.ring.position.set(m.position.x, 0.07, m.position.z)
      h.ring.scale.setScalar(1 - 0.75 * Math.min(1, p.reviveProgress / CFG.revive.time))
    }
  }

  function updateMobs(g: Game, now: number, dt: number) {
    for (const [id, m] of mobs) {
      if (g.mobs[id]) continue
      dispose(m.model)
      mobs.delete(id)
    }
    for (const mob of Object.values(g.mobs)) {
      let m = mobs.get(mob.id)
      if (!m) {
        const flash = { value: 0 }
        m = { model: (g.boss.kind === 'tollkeeper' ? mournerModel : crustlingModel)({ flash, glitch: { value: g.boss.kind === 'tollkeeper' ? 0 : 0.35 } }), flash, hitAt: -9, up: false, biteAt: -9, bite: null }
        m.model.scale.setScalar(1.25)
        m.model.position.set(mob.pos.x, -1, mob.pos.z)
        m.model.rotation.y = mob.angle
        scene.add(m.model)
        mobs.set(mob.id, m)
        effects.crack(mob.pos, 0.8)
      }
      const o = m.model
      const wait = mob.emergesAt - g.time
      if (wait <= 0 && !m.up) {
        m.up = true
        effects.dust(mob.pos, 6, 0.8)
        effects.rocks(mob.pos, 6, 0x5a5f7c)
      }
      if (mob.bite !== m.bite) {
        m.bite = mob.bite
        if (mob.bite) m.biteAt = now
      }
      const x = mob.pos.x - o.position.x
      const z = mob.pos.z - o.position.z
      const moving = Math.hypot(x, z) > 0.02
      o.position.x += x * ease(dt)
      o.position.z += z * ease(dt)
      o.rotation.y += turn(mob.angle, o.rotation.y) * ease(dt)
      // Crouch back, then snap forward as the bite lands.
      const t = (now - m.biteAt) / CFG.attacks.bite.windup
      const lunge = t < 0.85 ? -Math.max(0, t) * 0.4 : t < 1.25 ? Math.sin(((t - 0.85) / 0.4) * Math.PI) : 0
      o.position.y = wait > 0 ? -1 + (reducedMotion ? 0 : Math.sin(now * 40) * 0.03) : moving ? Math.abs(Math.sin(now * 16 + mob.pos.x)) * 0.1 : Math.max(0, lunge) * 0.3
      o.rotation.x = wait > 0 ? 0 : lunge * 0.5
      o.rotation.z = moving && !reducedMotion ? Math.sin(now * 16 + mob.pos.x) * 0.12 : 0
      const snap = Math.sin(now * (mob.bite ? 26 : 5)) * 0.22
      o.getObjectByName('claw1')!.rotation.y = snap
      o.getObjectByName('claw-1')!.rotation.y = -snap
      m.flash.value = reducedMotion ? 0 : Math.max(0, 1 - (now - m.hitAt) / 0.12) * 0.7
    }
  }

  function updateItems(list: Record<string, Item>, now: number) {
    for (const [id, m] of items) {
      if (list[id]?.pos) continue
      dispose(m)
      items.delete(id)
    }
    for (const item of Object.values(list)) {
      if (!item.pos) continue
      let m = items.get(item.id)
      if (!m) {
        m = new THREE.Group()
        const halo = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 20).rotateX(-Math.PI / 2), flat(item.cursed ? CURSED : 0x8dffb0, 0.9))
        halo.position.y = -0.75
        const model = lootModel(item)
        model.scale.setScalar(1.5)
        m.add(model, halo, new THREE.PointLight(item.cursed ? CURSED : 0x8dffb0, 8, 5, 1.6))
        scene.add(m)
        items.set(item.id, m)
      }
      m.position.set(item.pos.x, 0.8, item.pos.z)
      m.children[0].position.y = Math.sin(now * 3) * 0.1
      m.children[0].rotation.y = now * 1.5
    }
  }

  function updateWarnings(now: number) {
    warnings = warnings.filter((w) => {
      const t = (now - w.start) / w.attack.windup
      if (t > 1 + 0.12 / w.attack.windup) {
        dispose(w.group)
        return false
      }
      w.grow(Math.max(0.01, Math.min(1, t)))
      return true
    })
  }

  function dropWarnings(which: (w: Warning) => boolean) {
    warnings = warnings.filter((w) => {
      if (which(w)) dispose(w.group)
      return !which(w)
    })
  }

  function breakOff(name: HitPart) {
    if (name === 'body') return
    const source = rig.part(name)
    const model = source.clone()
    // Clones share geometry and materials with the boss, so give them their own to dispose of.
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      o.geometry = o.geometry.clone()
      o.material = new THREE.MeshLambertMaterial({ color: o.material.color, flatShading: true, emissive: ORANGE, emissiveIntensity: 0.3 })
    })
    model.visible = true
    source.getWorldPosition(model.position)
    source.getWorldQuaternion(model.quaternion)
    scene.add(model)
    const a = boss.rotation.y + { horn: 0, tail: Math.PI, shell: Math.PI / 2, weak: -Math.PI / 2 }[name]
    debris.push({ model, v: new THREE.Vector3(Math.sin(a) * 4, 7, Math.cos(a) * 4), spin: 4, until: last + 1.3 })
  }

  /** Swaps the marsh for the cave, and keeps most of the cave dark. */
  function updatePlace(g: Game, now: number, dt: number) {
    const under = inCave(g)
    marsh.visible = !under
    cave.group.visible = under
    shine += ((g.time < g.glowUntil ? 1 : 0) - shine) * (1 - Math.exp(-dt * 5))
    sky.intensity = under ? 0.22 + shine * 1.5 : 1.7
    sky.color.setHex(under ? 0x6ae0d0 : 0x8a90d8).lerp(new THREE.Color(0x8a90d8), under ? 1 - shine : 0)
    moon.intensity = under ? 0.06 + shine * 0.3 : 1.5
    cave.caps.emissiveIntensity = 0.7 + shine * 1.5 + Math.sin(now * 2) * 0.1
    const dark = under ? CAVE : FOG
    ;(scene.background as THREE.Color).setHex(dark)
    fog.color.setHex(dark)

    decoy.visible = !!g.decoy && g.phase === 'fight' && g.time < g.decoy.until
    if (!decoy.visible) return
    const { pos } = g.decoy!
    decoy.position.set(pos.x, 0.8 + Math.abs(Math.sin(now * 9)) * 0.25, pos.z)
    decoy.rotation.y = now * 3
    if (now < screamAt) return
    screamAt = now + 0.45
    effects.ring(pos, SWING.skull, 0.4, 3.4, 0.5, 0.8)
    sound('snap')
  }

  function updateTrees(g: Game) {
    // Boulders and trees can swap places in the list.
    while (g.trees.some((t, i) => trees[i] && !!t.rock !== (trees[i].name === 'boulder'))) dispose(trees.pop()!)
    while (trees.length > g.trees.length) dispose(trees.pop()!)
    while (trees.length < g.trees.length) {
      const t = g.trees[trees.length].rock ? boulderModel() : arenaTree()
      scene.add(t)
      trees.push(t)
    }
    g.trees.forEach(({ pos, growsAt, rock, until }, i) => {
      const t = trees[i]
      const size = rock ? (g.time < growsAt! ? 0 : Math.min(1, Math.max(0.01, ((until ?? Infinity) - g.time) / 0.4))) : growsAt === null ? 1 : Math.min(1, Math.max(0, (g.time - growsAt) / 0.6))
      t.visible = size > 0
      t.position.set(pos.x, 0, pos.z)
      t.rotation.y = i * 2.4
      t.scale.setScalar(size || 1)
      if (!rock) t.getObjectByName('tree')!.visible = growsAt !== null
    })
  }

  const matrix = new THREE.Matrix4()
  function updateFires(g: Game, now: number) {
    const lit = g.fires.filter((f) => g.time >= f.from).slice(-MAX_FIRES)
    let red = 0
    let green = 0
    lit.forEach((f, i) => {
      // Shrinks as it burns out.
      const life = Math.min(1, (f.until - g.time) / 0.8, 0.3 + (g.time - f.from) / 0.2)
      for (let j = 0; j < 4; j++) {
        const a = f.id * 2.4 + j * 1.9
        const at = ahead(f.pos, a, j ? f.r * 0.55 : 0)
        const tall = (j ? 0.65 : 1.05) * life * (reducedMotion ? 1 : 1 + Math.sin(now * 11 + a * 3) * 0.25)
        tongues.setMatrixAt(i * 4 + j, matrix.makeScale(life, tall, life).setPosition(at.x, 0.02, at.z))
      }
      matrix.makeScale(f.r, 1, f.r).setPosition(f.pos.x, 0.035 + (i % 9) * 0.001, f.pos.z)
      if (f.by) friendly.setMatrixAt(green++, matrix)
      else danger.setMatrixAt(red++, matrix)
    })
    tongues.count = lit.length * 4
    danger.count = red
    friendly.count = green
    for (const m of [tongues, danger, friendly]) m.instanceMatrix.needsUpdate = true
  }

  const spot = (id: string) => {
    const h = hunters.get(id)
    return h && { at: { x: h.model.position.x, z: h.model.position.z }, aim: h.model.rotation.y, h }
  }

  /** Where a hunter's hit lands: on the boss's near side. */
  function impact(id: string, part?: HitPart): THREE.Vector3 {
    const from = spot(id)?.at ?? { x: 0, z: 0 }
    const pos = { x: boss.position.x, z: boss.position.z }
    const body = { kind, pos, angle: boss.rotation.y }
    const b = bodyPoint(body, from, down)
    if (part === 'tail') {
      const t = tailPoint(body, from, down)
      return new THREE.Vector3(t.x, 1.7, t.z)
    }
    const p = ahead(b, angleTo(b, from), Math.min(1.7, dist(b, from)))
    return new THREE.Vector3(p.x, 1.4, p.z)
  }

  function showSwing(id: string, weapon: Weapon, now: number, cursed = false, from?: { at: Vec; aim: number }) {
    const s = spot(id)
    if (!s) return
    s.h.swungAt = now
    const { at, aim } = from ?? s
    const color = cursed ? CURSED : SWING[weapon]
    if (weapon === 'hooves') {
      s.h.hopAt = now
      const land = ahead(at, aim, CFG.hooves.distance)
      for (const i of [0, 1]) effects.ring(land, color, 0.4, 3.4, 0.4, 0.1, CFG.hooves.time + i * 0.08)
      effects.dust(land, 14, 2, CFG.hooves.time)
      effects.rocks(land, 8, 0x5a5f7c, CFG.hooves.time)
      return
    }
    if (weapon === 'claws') {
      effects.crack(at, 1.6)
      effects.dust(at, 12, 1.2)
      const up = ahead(at, aim, CFG.claws.distance)
      const late = CFG.claws.time
      const near = dist(at, { x: boss.position.x, z: boss.position.z }) < CFG.claws.distance ? { x: boss.position.x, z: boss.position.z } : up
      effects.ring(near, color, 0.4, 3.4, 0.4, 0.1, late)
      effects.rocks(near, 16, 0x6a6074, late)
      return
    }
    if (weapon === 'plate') {
      effects.streak(at, aim, color, 6)
      effects.dust(ahead(at, aim, 5), 10, 1.2, CFG.rock.fly)
      return
    }
    if (weapon === 'skull') {
      effects.ring(at, color, 0.4, 4, 0.5)
      return
    }
    if (weapon === 'cloak') {
      effects.ring(at, color, 0.4, 2.4, 0.5)
      effects.rise(at, color, 16)
      return
    }
    if (weapon === 'bow') {
      for (const i of [-0.02, 0, 0.02]) effects.streak(at, aim + i, color, CFG.weapons.bow.reach - 1.5)
      return
    }
    if (weapon === 'whip') effects.whip(at, aim, color, reachOf('whip', cursed))
    else if (weapon === 'chain') effects.whip(at, aim, color, CFG.weapons.chain.reach)
    else if (weapon === 'fan') {
      for (let i = 0; i < 12; i++) effects.streak(at, aim + (i / 12) * Math.PI * 2, color, CFG.weapons.fan.reach - 1.5)
      effects.ring(at, color, 0.5, CFG.weapons.fan.reach - 1.5, 0.4)
    }
    else if (weapon === 'grave') {
      effects.slash(at, aim, color, 3, 1.4, 0.36)
      effects.crack(ahead(at, aim, 2.2), 1.8)
      effects.rocks(ahead(at, aim, 2.2), 10, 0x8088a0)
      if (!reducedMotion) shake = Math.max(shake, 0.2)
    } else if (weapon === 'cage' || weapon === 'bell') {
      for (const i of [0, 1, 2]) effects.ring(at, color, 0.4, CFG.weapons[weapon].reach - 1, 0.55, 0.2 + i * 0.5, i * 0.09)
      if (weapon === 'cage') effects.rise(at, color, 12)
    } else if (weapon === 'lance' || weapon === 'beak') effects.streak(at, aim, color, CFG.lanceDash.distance)
    else if (weapon === 'shield') {
      effects.ring(at, color, 0.5, 3.6, 0.5)
      effects.ring(at, color, 0.3, 2.4, 0.5, 0.6, 0.06)
    } else if (weapon === 'hammer') effects.slash(at, aim, color, 2.3, 1.5, 0.34)
    else if (weapon === 'longsword') {
      s.h.backhand = !s.h.backhand
      effects.slash(at, aim, color, 2.4, 1.5, 0.2, s.h.backhand)
    } else effects.slash(at, aim, color, 2, 1.2)
  }

  function showHit(e: GameEvent & { e: 'hit' }) {
    const at = impact(e.by, e.part)
    const loot = Object.hasOwn(TYPE_OF, e.weapon)
    effects.sparks(at, e.resisted || e.wound === 'tough' ? 0x8088a0 : e.wound ? FLESH : e.cursed ? CURSED : SWING[e.weapon], loot ? 18 : e.strong ? 12 : 6, loot || e.strong ? 7 : 4.5, e.strong || loot ? 0.17 : 0.12)
    if (loot || e.weapon === 'hammer') {
      effects.ring({ x: at.x, z: at.z }, SWING[e.weapon], 0.3, loot ? 2.2 : 1.3, 0.35, 1.2)
      if (!reducedMotion) shake = Math.max(shake, loot ? 0.18 : 0.08)
    }
    // The whip makes the boss angry.
    if (e.weapon === 'whip') effects.sparks(new THREE.Vector3(boss.position.x, 3, boss.position.z), 0xffe23c, 14, 6, 0.2)
  }

  function updateDebris(now: number, dt: number) {
    for (const d of [...debris]) {
      d.v.y -= 16 * dt
      d.model.position.addScaledVector(d.v, dt)
      d.model.rotation.x += d.spin * dt
      if (now < d.until) continue
      dispose(d.model)
      debris.splice(debris.indexOf(d), 1)
    }
  }

  function updateCamera(g: Game, focus: Vec | undefined, dt: number) {
    if (g.phase === 'lobby') {
      // Fit everyone who's here into the space to the right of the panels (see .lobby in style.css).
      const { clientWidth: w, clientHeight: h } = canvas
      const tall = h > w
      const covered = tall ? 0 : Math.min(440, w * 0.52)
      const view = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
      const z = focus?.z ?? 8
      const away = Math.max(5, tall ? 2.7 / (view * 0.3) : 0, ((Object.keys(g.players).length * 1.6 + 0.2) * h) / (view * Math.max(1, w - covered)))
      const x = (-covered / 2) * ((view * away) / h)
      // On a tall screen, the hunters stand above the panels instead.
      const y = tall ? 1 - view * away * 0.27 : 0.9
      camera.position.set(x, y + away * 0.25, z + away)
      camera.lookAt(x, y, z)
      fog.near = Math.max(17, away + 6)
      fog.far = fog.near + 19
      snapped = 'lobby'
      return
    }
    const f = focus ?? { x: 0, z: 0 }
    // Players can't be hit during an entrance, so the boss gets the spotlight.
    const w = rig.onStage(last) ? 0.75 : 0.35
    const goal = new THREE.Vector3(f.x * (1 - w) + g.boss.pos.x * w, 0, f.z * (1 - w) + g.boss.pos.z * w)
    if (snapped !== 'fight') look.copy(goal)
    snapped = 'fight'
    look.lerp(goal, 1 - Math.exp(-dt / 0.25))
    shake = Math.max(0, shake - dt)
    // Step back on narrow screens, so attacks from the side stay visible.
    // Tall monsters need more room above them, or their heads end up behind the health bar.
    const tall = g.boss.kind === 'mourngale' || g.boss.kind === 'tollkeeper'
    const back = Math.max(1, 0.85 / camera.aspect) * (tall ? 1.18 : 1)
    // Upright phones have the controls at the bottom, so keep the action above them.
    const low = camera.aspect < 0.8 ? 3.5 : 0
    fog.near = 17 * back
    fog.far = (inCave(g) ? 27 : 36) * back
    camera.position.set(look.x + Math.sin(last * 60) * shake * 0.5, 13 * back + Math.sin(last * 47) * shake * 0.4, look.z + 11 * back + low)
    // Aim past the action, so the boss stays below its health bar.
    camera.lookAt(look.x, 0.6, look.z - (tall ? 2.4 : 0.7) + low)
  }

  const ray = new THREE.Raycaster()
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

  return {
    draw(g: Game, myId: string, me: Me | null, now: number) {
      const dt = Math.min(0.1, now - last)
      last = now
      for (const [id, h] of hunters) {
        if (g.players[id]) continue
        for (const o of [h.model, h.light, h.ring, h.dome, h.aura, h.mark]) dispose(o)
        hunters.delete(id)
      }
      if (g.phase !== 'fight' && warnings.length) {
        warnings.forEach((w) => dispose(w.group))
        warnings = []
      }
      meet(g.boss.kind)
      kind = g.boss.kind
      down = g.time < g.boss.toppledUntil
      updateWarnings(now)
      for (const p of Object.values(g.players)) updateHunter(p, g, p.id === myId ? me : null, now, dt)
      rig.update(g, now, dt)
      updateItems(g.items, now)
      updatePlace(g, now, dt)
      updateTrees(g)
      updateFires(g, now)
      updateMobs(g, now, dt)
      updateDebris(now, dt)
      effects.update(now, dt)
      updateCamera(g, me?.pos ?? g.players[myId]?.pos, dt)
      retro.render(scene, camera, now)
    },
    event(e: GameEvent, now: number) {
      rig.onEvent(e, now)
      if (e.e === 'attack' || e.e === 'bite') {
        const ground = zoneModel(e.attack.zone, e.attack.kind === 'sonar' ? PING : RED)
        if (e.attack.kind === 'mine') {
          // The warning's group already sits at the zone's middle.
          ground.group.add(mineModel())
        }
        const z = e.attack.kind === 'hail' ? rain(ground, e.attack.zone, rig === rigs.tollkeeper ? 'grave' : rig === rigs.stag ? 'branch' : rig === rigs.gnawdeep ? 'boulder' : rig === rigs.crustjaw ? 'missile' : 'quill') : ground
        scene.add(z.group)
        warnings.push({ attack: e.attack, start: now, ...z })
      } else if (e.e === 'stun' || e.e === 'rescue') {
        const s = spot(e.id)
        if (!s) return
        if (e.e === 'rescue') effects.ring(s.at, 0x8dffb0, 0.3, 1.8, 0.35, 0.8)
        else if (e.kind === 'down') {
          effects.dust(s.at, 10, 1)
          effects.sparks(new THREE.Vector3(s.at.x, 0.9, s.at.z), 0xffffff, 12, 7, 0.18)
        } else for (const i of [0, 1, 2]) effects.ring(s.at, 0xffe890, 0.9, 0.3, 0.3, 1.5, i * 0.3)
      } else if (e.e === 'topple') {
        dropWarnings((w) => w.attack.kind !== 'bite')
        if (e.tree) {
          effects.rocks(e.tree, 26, 0x9a8ea0)
          effects.dust(e.tree, 16, 1.8)
          effects.crack(e.tree, 2.4)
          const model = e.rock ? boulderModel() : arenaTree().children[0]
          model.position.set(e.tree.x, 0, e.tree.z)
          scene.add(model)
          const a = angleTo({ x: boss.position.x, z: boss.position.z }, e.tree)
          debris.push({ model, v: new THREE.Vector3(Math.sin(a) * 6, 6, Math.cos(a) * 6), spin: 4, until: now + 1.2 })
        }
      } else if (e.e === 'collapse') dropWarnings(() => true)
      else if (e.e === 'glow') {
        effects.rise(e.pos, 0x4ce0d0, 16)
        effects.ring(e.pos, 0x4ce0d0, 0.4, 5, 0.7)
      } else if (e.e === 'burn') {
        const s = spot(e.id)
        if (s) effects.sparks(new THREE.Vector3(s.at.x, 0.7, s.at.z), GHOSTFIRE, 7, 4, 0.16)
      } else if (e.e === 'mobhit') {
        const m = mobs.get(e.id)
        if (m) m.hitAt = now
        const at = new THREE.Vector3(e.pos.x, 0.6, e.pos.z)
        effects.sparks(at, SWING[e.weapon], e.killed ? 10 : 5, 5, 0.13)
        if (e.killed || e.pulled) dropWarnings((w) => w.attack.mob === e.id)
        if (e.pulled) effects.ring(e.pos, CURSED, 1.6, 0.3, 0.3)
        if (!e.killed) return
        effects.sparks(at, 0xb070ff, 20, 7, 0.2)
        effects.ring(e.pos, 0xb070ff, 0.2, 1.5, 0.35)
        effects.rocks(e.pos, 5, 0x8a62b8)
      } else if (e.e === 'wound') {
        const at = impact(e.by, e.part)
        const burst = e.state === 'burst'
        effects.sparks(at, FLESH, burst ? 46 : 22, burst ? 11 : 7, burst ? 0.26 : 0.18)
        effects.ring({ x: at.x, z: at.z }, FLESH, 0.3, burst ? 4.2 : 2, burst ? 0.55 : 0.4, 1.3)
        if (burst) effects.ring({ x: at.x, z: at.z }, 0xffffff, 0.3, 2.8, 0.4, 1.5, 0.07)
        if (!reducedMotion) shake = Math.max(shake, burst ? 0.4 : 0.15)
      } else if (e.e === 'break') breakOff(e.part)
      else if (e.e === 'swing') showSwing(e.by, e.weapon, now, e.cursed)
      else if (e.e === 'hit') showHit(e)
      else if (e.e === 'risk') {
        const s = spot(e.id)
        if (!s) return
        effects.rise(s.at, RISK, e.kind === 'dodge' ? 14 : 4)
        if (e.kind === 'dodge') effects.ring(s.at, RISK, 0.4, 2.6, 0.45)
      } else if (e.e === 'block' || e.e === 'recharge' || e.e === 'heart') {
        const s = spot(e.id)
        if (!s) return
        if (e.e === 'heart') {
          effects.sparks(new THREE.Vector3(s.at.x, 1, s.at.z), 0xff60c0, 40, 9, 0.22)
          for (const i of [0, 1, 2]) effects.ring(s.at, 0xff60c0, 0.4, 3 + i, 0.6, 0.2, i * 0.1)
        } else if (e.e === 'block') effects.ring(s.at, CURSED, 1.3, 1.6 + e.charge * 0.5, 0.35, 0.8)
        else effects.rise(s.at, CURSED, 8)
      } else if (e.e === 'heal') {
        const by = spot(e.by)
        if (by && e.weapon !== 'charm') effects.ring(by.at, HEAL, 0.6, CFG.lantern.radius, 0.5)
        for (const id of e.ids) {
          const s = spot(id)
          if (s) effects.rise(s.at, HEAL, e.weapon === 'charm' ? 14 : 6)
          if (s && e.weapon === 'charm') effects.ring(s.at, HEAL, 0.3, 1.8, 0.6)
        }
      }
    },
    groundAt(clientX: number, clientY: number): Vec {
      const r = canvas.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2), camera)
      const hit = ray.ray.intersectPlane(floor, new THREE.Vector3())
      return hit ? { x: hit.x, z: hit.z } : { x: 0, z: 0 }
    },
    /** Your own swing, from where you are on your screen. */
    mySwing: (id: string, weapon: Weapon, from: { at: Vec; aim: number }, now: number, cursed: boolean) => showSwing(id, weapon, now, cursed, from),
    impactOnScreen(id: string, part?: HitPart): { x: number; y: number } | null {
      const p = impact(id, part)
      return this.toScreen(p, 2)
    },
    /** Where to place a player's name tag, in page pixels. */
    screenPos(id: string): { x: number; y: number } | null {
      const h = hunters.get(id)
      return h ? this.toScreen(h.model.position, 2.15) : null
    },
    toScreen(at: Vec, height = 0): { x: number; y: number } | null {
      const v = new THREE.Vector3(at.x, height, at.z).project(camera)
      const r = canvas.getBoundingClientRect()
      return v.z > 1 ? null : { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height }
    },
  }
}
export type GameScene = ReturnType<typeof createScene>
