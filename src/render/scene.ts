import * as THREE from 'three'
import { CFG } from '../game/config'
import { ahead, angleTo, dist, turn } from '../game/geometry'
import { fighting } from '../game/sim'
import type { Attack, Game, GameEvent, HitPart, Item, Player, Vec, Weapon, Zone } from '../game/types'
import { COLORS, ORANGE, bossModel, dispose, hunterModel, lootModel, scenery } from './models'
import { createEffects } from './effects'
import { FOG, createRetroRenderer } from './retro'

export type Me = { pos: Vec; aim: number; dodging?: boolean; swungAt?: number; blocking?: boolean }

type Hunter = { model: THREE.Group; key: string; light: THREE.PointLight; ring: THREE.Mesh; dome: THREE.Mesh; aura: THREE.Mesh; mark: THREE.Mesh; swungAt: number; walk: number }
type Warning = { attack: Attack; start: number; group: THREE.Group; fill: THREE.Object3D }
type Debris = { model: THREE.Object3D; v: THREE.Vector3; spin: number; until: number }

const RED = 0xff2a1c
const HEAL = 0x7dffb0
const RISK = 0x7fe8ff
const WARM = 0xffd890
/** Effect colors avoid red and orange, which mean "move" and "break this part". */
const SWING: Record<Weapon, number> = {
  cleaver: 0xd8f0ff, hammer: 0xb8c0ff, pan: 0xfff0a0, lantern: 0xffe8a0, whip: 0x9dff8a, shield: 0xc8a0ff, lance: 0xf4f0d0,
}
const ease = (dt: number) => 1 - Math.exp(-dt / 0.08)
const flat = (color: number, opacity: number) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: false, side: THREE.DoubleSide })

function zoneModel(z: Zone): { group: THREE.Group; fill: THREE.Object3D } {
  const g = new THREE.Group()
  const fill = new THREE.Group()
  const lay = (geo: THREE.BufferGeometry, opacity: number, y: number) => {
    const m = new THREE.Mesh(geo.rotateX(-Math.PI / 2), flat(RED, opacity))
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
  } else {
    const half = z.shape === 'arc' ? z.half : Math.PI
    const start = -Math.PI / 2 - half
    fill.add(lay(new THREE.CircleGeometry(z.r, 28, start, half * 2), 0.4, 0.05))
    g.add(lay(new THREE.CircleGeometry(z.r, 28, start, half * 2), 0.28, 0.04), lay(new THREE.RingGeometry(z.r - 0.13, z.r, 36, 1, start, half * 2), 0.95, 0.06), fill)
    g.position.set(z.at.x, 0, z.at.z)
    if (z.shape === 'arc') g.rotation.y = z.angle
  }
  return { group: g, fill }
}

export function createScene(canvas: HTMLCanvasElement, reducedMotion: boolean) {
  const retro = createRetroRenderer(canvas, !reducedMotion)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(FOG)
  scene.fog = new THREE.Fog(FOG, 17, 36)
  const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 80)
  scene.add(new THREE.HemisphereLight(0x8a90d8, 0x2a3040, 1.7), scenery(CFG.arena))
  const moon = new THREE.DirectionalLight(0xb8c4ff, 1.5)
  moon.position.set(-6, 10, 3)
  scene.add(moon)

  const glitch = { value: 0 }
  const boss = bossModel(glitch)
  scene.add(boss)
  const part = (name: string) => boss.getObjectByName(name)!
  const glowing = (['tail', 'shell', 'horn'] as const).map((name) => {
    const materials = new Set<THREE.MeshLambertMaterial>()
    part(name).traverse((o) => o instanceof THREE.Mesh && materials.add(o.material))
    return { name, materials: [...materials] }
  })

  const hunters = new Map<string, Hunter>()
  const items = new Map<string, THREE.Group>()
  const debris: Debris[] = []
  let warnings: Warning[] = []
  const effects = createEffects(scene, reducedMotion)
  let last = 0
  let shake = 0
  let hitFlash = 0
  let slamAt = -9
  const look = new THREE.Vector3(0, 0, 0)
  let snapped = ''

  function updateHunter(p: Player, g: Game, me: Me | null, now: number, dt: number) {
    const kinds = p.items.flatMap((i) => (g.items[i] ? [g.items[i].kind] : []))
    const key = JSON.stringify([p.look.hat, p.look.outfit, p.look.weapon, p.color, kinds, p.statue])
    let h = hunters.get(p.id)
    if (!h) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(CFG.revive.radius - 0.12, CFG.revive.radius, 32).rotateX(-Math.PI / 2), flat(0x9fe8ff, 0.8))
      const light = new THREE.PointLight(COLORS[p.color], 14, 7, 1.6)
      const dome = new THREE.Mesh(new THREE.SphereGeometry(1.25, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), flat(SWING.shield, 0.3))
      const aura = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.78, 20).rotateX(-Math.PI / 2), flat(WARM, 0.9))
      const mark = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 4).rotateX(-Math.PI / 2), flat(0xffe23c, 0.95))
      scene.add(ring, light, dome, aura, mark)
      h = { model: new THREE.Group(), key: '', light, ring, dome, aura, mark, swungAt: -9, walk: 0 }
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
    const x = lobby ? (p.color - 1.5) * 1.3 : (me?.pos.x ?? p.pos.x)
    const z = me?.pos.z ?? p.pos.z
    const k = me || lobby ? 1 : ease(dt)
    const moved = Math.hypot(x - m.position.x, z - m.position.z)
    m.position.x += (x - m.position.x) * k
    m.position.z += (z - m.position.z) * k
    m.rotation.y = lobby ? 0 : m.rotation.y + turn(me?.aim ?? p.aim, m.rotation.y) * k
    h.walk = moved > 0.005 && !p.statue ? h.walk + dt * 13 : 0
    m.position.y = p.statue ? 0 : lobby ? Math.abs(Math.sin(now * 2 + p.color)) * 0.04 : Math.abs(Math.sin(h.walk)) * 0.12
    m.rotation.x = me?.dodging ? 0.7 : 0

    const swing = (now - Math.max(h.swungAt, me?.swungAt ?? -9)) / (p.look.weapon === 1 ? 0.34 : 0.22)
    const weapon = m.getObjectByName('weapon')
    if (weapon) weapon.rotation.x = swing < 1 ? Math.sin(swing * Math.PI) * 1.9 : 0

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
    h.light.intensity = p.statue ? 0 : buffed ? 24 : 14
    h.ring.visible = p.statue
    if (p.statue) {
      h.ring.position.set(m.position.x, 0.07, m.position.z)
      h.ring.scale.setScalar(1 - 0.75 * Math.min(1, p.reviveProgress / CFG.revive.time))
    }
  }

  function updateBoss(g: Game, now: number, dt: number) {
    const b = g.boss
    boss.visible = g.phase === 'fight' || g.phase === 'rematch'
    if (!boss.visible) return
    const k = ease(dt)
    const moved = Math.hypot(b.pos.x - boss.position.x, b.pos.z - boss.position.z)
    boss.position.x += (b.pos.x - boss.position.x) * k
    boss.position.z += (b.pos.z - boss.position.z) * k
    boss.rotation.y += turn(b.angle, boss.rotation.y) * k

    const rematch = g.phase === 'rematch'
    const cursed = rematch && g.time >= b.resistOffUntil
    glitch.value = cursed ? 1 : 0
    part('extra').visible = cursed
    part('weak').visible = b.weakHp > 0
    part('weak').scale.setScalar(1 + Math.sin(now * 6) * 0.05)
    for (const { name, materials } of glowing) {
      part(name).visible = b.parts[name] > 0
      for (const m of materials) m.emissiveIntensity = 0.2 + 0.12 * Math.sin(now * 3)
    }

    // Poses: rear up before a slam, lash the tail for a sweep, tremble before a charge.
    const w = warnings.find((v) => v.attack.id === b.attack?.id)
    const t = w ? Math.min(1, (now - w.start) / w.attack.windup) : 0
    const kind = w?.attack.kind
    const drop = Math.max(0, 1 - (now - slamAt) / 0.25)
    boss.rotation.x = kind === 'slam' || kind === 'glitch' ? -0.32 * t : 0.12 * drop
    boss.position.y = kind === 'slam' || kind === 'glitch' ? 0.35 * t : 0
    part('tail').rotation.y = kind === 'sweep' ? Math.sin(t * 9) * 0.9 * t : Math.sin(now * 1.7) * 0.18
    part('head').rotation.x = kind === 'charge' ? 0.25 * t : Math.sin(now * 2) * 0.03
    if (kind === 'charge' && !reducedMotion) boss.position.x += Math.sin(now * 70) * 0.05 * t
    const stride = moved > 0.004 ? now * 7 : 0
    for (let i = 0; i < 4; i++) part(`leg${i}`).position.y = Math.max(0, Math.sin(stride + (i % 3 ? Math.PI : 0))) * 0.22 * (stride ? 1 : 0)
    const flash = reducedMotion ? 0 : Math.max(0, 1 - (now - hitFlash) / 0.1)
    boss.scale.setScalar(1 + flash * 0.03)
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
        const halo = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 20).rotateX(-Math.PI / 2), flat(0x8dffb0, 0.9))
        halo.position.y = -0.75
        const model = lootModel(item.kind)
        model.scale.setScalar(1.5)
        m.add(model, halo, new THREE.PointLight(0x8dffb0, 8, 5, 1.6))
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
      if (t >= 1 && w.attack.kind !== 'sweep') slamAt = Math.max(slamAt, w.start + w.attack.windup)
      if (t > 1 + 0.12 / w.attack.windup) {
        if (!reducedMotion && w.attack.kind !== 'sweep') shake = 0.25
        dispose(w.group)
        return false
      }
      const s = Math.max(0.01, Math.min(1, t))
      if (w.attack.zone.shape === 'lane') w.fill.scale.z = s
      else w.fill.scale.set(s, 1, s)
      return true
    })
  }

  function breakOff(name: HitPart) {
    if (name === 'body') return
    const source = part(name)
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

  const spot = (id: string) => {
    const h = hunters.get(id)
    return h && { at: { x: h.model.position.x, z: h.model.position.z }, aim: h.model.rotation.y, h }
  }

  /** Where a hunter's hit lands: on the boss's near side. */
  function impact(id: string): THREE.Vector3 {
    const from = spot(id)?.at ?? { x: 0, z: 0 }
    const b = { x: boss.position.x, z: boss.position.z }
    const p = ahead(b, angleTo(b, from), Math.min(1.7, dist(b, from)))
    return new THREE.Vector3(p.x, 1.4, p.z)
  }

  function showSwing(id: string, weapon: Weapon, now: number, from?: { at: Vec; aim: number }) {
    const s = spot(id)
    if (!s) return
    s.h.swungAt = now
    const { at, aim } = from ?? s
    const color = SWING[weapon]
    if (weapon === 'whip') effects.whip(at, aim, color, CFG.weapons.whip.reach)
    else if (weapon === 'lance') effects.streak(at, aim, color, CFG.lanceDash.distance)
    else if (weapon === 'shield') {
      effects.ring(at, color, 0.5, 3.6, 0.5)
      effects.ring(at, color, 0.3, 2.4, 0.5, 0.6, 0.06)
    } else if (weapon === 'hammer') effects.slash(at, aim, color, 2.3, 1.5, 0.34)
    else effects.slash(at, aim, color, 2, 1.2)
  }

  function showHit(e: GameEvent & { e: 'hit' }, now: number) {
    hitFlash = now
    const at = impact(e.by)
    const loot = e.weapon === 'whip' || e.weapon === 'shield' || e.weapon === 'lance'
    effects.sparks(at, e.resisted ? 0x8088a0 : SWING[e.weapon], loot ? 18 : e.strong ? 12 : 6, loot || e.strong ? 7 : 4.5, e.strong || loot ? 0.17 : 0.12)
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
      // Off-center, because the panels cover the left side.
      camera.position.set(-1.45, 2.1, 12.8)
      camera.lookAt(-1.45, 0.95, 6)
      snapped = 'lobby'
      return
    }
    const f = focus ?? { x: 0, z: 0 }
    const goal = new THREE.Vector3(f.x * 0.65 + g.boss.pos.x * 0.35, 0, f.z * 0.65 + g.boss.pos.z * 0.35)
    if (snapped !== 'fight') look.copy(goal)
    snapped = 'fight'
    look.lerp(goal, 1 - Math.exp(-dt / 0.2))
    shake = Math.max(0, shake - dt)
    camera.position.set(look.x + Math.sin(last * 60) * shake * 0.5, 13, look.z + 11)
    // Aim past the action, so the boss stays below its health bar.
    camera.lookAt(look.x, 0.6, look.z - 0.7)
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
      if (g.phase !== 'fight' && g.phase !== 'rematch' && warnings.length) {
        warnings.forEach((w) => dispose(w.group))
        warnings = []
      }
      updateWarnings(now)
      for (const p of Object.values(g.players)) updateHunter(p, g, p.id === myId ? me : null, now, dt)
      updateBoss(g, now, dt)
      updateItems(g.items, now)
      updateDebris(now, dt)
      effects.update(now, dt)
      updateCamera(g, me?.pos ?? g.players[myId]?.pos, dt)
      retro.render(scene, camera, now)
    },
    event(e: GameEvent, now: number) {
      if (e.e === 'attack') {
        const z = zoneModel(e.attack.zone)
        scene.add(z.group)
        warnings.push({ attack: e.attack, start: now, ...z })
      } else if (e.e === 'break') breakOff(e.part)
      else if (e.e === 'swing') showSwing(e.by, e.weapon, now)
      else if (e.e === 'hit') showHit(e, now)
      else if (e.e === 'risk') {
        const s = spot(e.id)
        if (!s) return
        effects.rise(s.at, RISK, e.kind === 'dodge' ? 14 : 4)
        if (e.kind === 'dodge') effects.ring(s.at, RISK, 0.4, 2.6, 0.45)
      } else if (e.e === 'heal') {
        const by = spot(e.by)
        if (by && e.weapon === 'lantern') effects.ring(by.at, HEAL, 0.6, CFG.lantern.radius, 0.5)
        for (const id of e.ids) {
          const s = spot(id)
          if (s) effects.rise(s.at, HEAL, e.weapon === 'charm' ? 14 : 6)
          if (s && e.weapon === 'charm') effects.ring(s.at, HEAL, 0.3, 1.8, 0.6)
        }
      }
      else if (e.e === 'phase') boss.position.set(0, 0, -4)
    },
    groundAt(clientX: number, clientY: number): Vec {
      const r = canvas.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2), camera)
      const hit = ray.ray.intersectPlane(floor, new THREE.Vector3())
      return hit ? { x: hit.x, z: hit.z } : { x: 0, z: 0 }
    },
    /** Your own swing, from where you are on your screen. */
    mySwing: (id: string, weapon: Weapon, from: { at: Vec; aim: number }, now: number) => showSwing(id, weapon, now, from),
    impactOnScreen(id: string): { x: number; y: number } | null {
      const p = impact(id)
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
