import * as THREE from 'three'
import { CFG, FALL, MONSTERS, TYPE_OF } from '../game/config'
import { ahead, angleTo, dist, turn } from '../game/geometry'
import { inCave } from '../game/terrain'
import type { Attack, AttackKind, Game, GameEvent, MonsterKind, Phase, Vec, Zone } from '../game/types'
import type { Sound } from '../audio'
import type { Effects } from './effects'
import { GHOSTFIRE, type Look, monsterModel } from './monsters'

const REST = { rear: 0, pitch: 0, roll: 0, yaw: 0, headX: 0, headY: 0, jaw: 0, crouch: 0, push: 0, tail: 0, tailLift: 0, paw: 0, reach: 0 }
type Pose = typeof REST

const PALE = 0xdfe4ff
const CURSE = 0xd040ff
const GHOST = 0x50f0ff
const FEATHER = 0xa8b4ff
const RISK_BLUE = 0x7fe8ff
const HANDS = 0xb8b0c8
const BRONZE = 0xffd890
const STEEL = new THREE.Color(0x8e9bb0)
const STRIKES: Record<AttackKind, [Sound, number]> = {
  slam: ['slam', 0.35], glitch: ['slam', 0.35], charge: ['slam', 0.4], stampede: ['slam', 0.5], rampage: ['slam', 0.5], burrow: ['slam', 0.5], toss: ['whoosh', 0.25], sweep: ['whoosh', 0.12], dive: ['slam', 0.45],
  volley: ['whoosh', 0.15], shriek: ['shriek', 0.35], grasp: ['slam', 0.25], toll: ['toll', 0.3], bite: ['snap', 0], roar: ['roar', 0], hail: ['crunch', 0.14], flame: ['burn', 0.3], sonar: ['shriek', 0.2], mine: ['slam', 0.3], beam: ['whoosh', 0.08],
}
const rushes = (kind: string) => kind === 'charge' || kind === 'stampede' || kind === 'rampage'
const smooth = (t: number) => t * t * (3 - 2 * t)
const clamp = (t: number) => Math.min(1, Math.max(0, t))
/** Overshoots a little before settling. */
const pop = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2

/** How far above or below the ground everyone is while they fall into the cave. */
export function dropY(g: Game): number {
  const left = g.caveAt === null || g.phase !== 'fight' ? 0 : g.caveAt - g.time
  const { land } = CFG.cave
  if (left <= 0 || left >= land * 2) return 0
  return inCave(g) ? 10 * (left / land) ** 0.7 : -9 * ((land * 2 - left) / land) ** 2
}

export type BossHooks = { reducedMotion: boolean; sound(s: Sound): void; shake(strength: number): void }

/** A monster's body language. It only reads the game state and never changes the rules. */
export function createBoss(scene: THREE.Scene, effects: Effects, { reducedMotion, sound, shake }: BossHooks, look: Look) {
  const fx = { glitch: { value: 0 }, flash: { value: 0 }, dissolve: { value: 0 } }
  const root = monsterModel(look, fx)
  // Yaw first, so rolling over always happens around its own length.
  root.rotation.order = 'YXZ'
  root.visible = false
  /** The dirt it pushes up while it tunnels. */
  const mound = new THREE.Mesh(new THREE.ConeGeometry(1.2, 0.7, 7), new THREE.MeshLambertMaterial({ color: 0x6a6074, flatShading: true }))
  mound.visible = false
  const light = new THREE.PointLight(CURSE, 0, 9, 1.4)
  scene.add(root, light, mound)

  const parts = new Map<string, THREE.Object3D>()
  root.traverse((o) => o.name && parts.set(o.name, o))
  const part = (name: string) => parts.get(name)!
  const materials = (name: string) => {
    const all = new Set<THREE.MeshLambertMaterial>()
    part(name).traverse((o) => o instanceof THREE.Mesh && !o.parent!.name.startsWith('gash') && all.add(o.material))
    return [...all]
  }
  const glowing = (['tail', 'shell', 'horn'] as const).map((name) => ({ name, all: materials(name) }))
  const eyes = materials('eyes')
  const gashes = (['tail', 'shell', 'horn'] as const).map((name) => ({ name, all: [...parts].filter(([n]) => n.startsWith(`gash-${name}`)).map(([, o]) => o) }))
  const tail = Array.from({ length: 7 }, (_, i) => part(`tail${i}`))
  // A mecha variant is the same animal under steel plating, with weapons bolted onto two of its parts.
  const bare = /^(eyes|weak|flames|embers|gash|mecha)/
  const hide = new Map<THREE.MeshLambertMaterial, THREE.Color>()
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (bare.test(p.name)) return
    hide.set(o.material, o.material.color.clone())
  })
  const bolted = [...parts].filter(([name]) => name.startsWith('mecha-')).map(([, o]) => o)
  let plated = false
  const legs = [0, 1, 2, 3].map((i) => part(`leg${i}`))

  const hips = part('torso').position.clone()
  const pose: Pose = { ...REST }
  let kind: MonsterKind = 'crustjaw'
  let phase: Phase = 'lobby'
  let changed = 0
  let done = new Set<string>()
  let act: { attack: Attack; start: number; repeat: boolean } | null = null
  let landed = { at: -9, kind: '' }
  let roarAt = -9
  let flinch = { at: -9, side: 1, power: 0 }
  let staggerAt = -9
  let toppledAt = -9
  let downFor = 0
  let dizzyAt = 0
  let stride = 0
  let walking = 0
  let steamAt = 0
  let sunk = 0
  let ridgeAt = 0
  let collapseAt = -9
  /** Hail that's still in the air. */
  let falling: { attack: Attack; lands: number }[] = []
  let prey: Vec = { x: 0, z: 0 }

  /** Runs something a single time per phase or attack. */
  const once = (key: string, f: () => void) => {
    if (done.has(key)) return
    done.add(key)
    f()
  }
  const here = (): Vec => ({ x: root.position.x, z: root.position.z })
  const mouth = () => part('snout').getWorldPosition(new THREE.Vector3())

  function roar(now: number, loud = true) {
    roarAt = now
    sound(loud ? 'roar' : 'growl')
    if (loud) shake(0.35)
    const at = ahead(here(), root.rotation.y, 2.2)
    for (let i = 0; i < (loud ? 4 : 2); i++) effects.ring(at, PALE, 0.4, loud ? 7 : 3, 0.6, 1.5, i * 0.12)
  }

  /** Shows an attack landing in its zone. */
  function impact(attack: Attack, zone: Zone, repeat: boolean) {
    const { kind } = attack
    if (zone.shape === 'many') return zone.zones.forEach((z) => impact(attack, z, repeat))
    if (zone.shape === 'circle' && kind === 'hail') {
      effects.crack(zone.at, zone.r)
      effects.dust(zone.at, 3, zone.r * 0.6)
      effects.rocks(zone.at, 3, { tollkeeper: 0x8088a0, stag: 0x4c3f52, gnawdeep: 0x8a90a8, mourngale: 0x59608c, crustjaw: 0x59608c }[look])
      if (look === 'stag') effects.sparks(new THREE.Vector3(zone.at.x, 0.5, zone.at.z), GHOSTFIRE, 8, 5, 0.2)
      return
    }
    if (kind === 'sonar') {
      for (const i of [0, 1, 2, 3]) effects.ring(here(), RISK_BLUE, 1, CFG.arena, 0.7, 0.3, i * 0.12)
      return
    }
    if (zone.shape === 'circle' && kind === 'flame') {
      // Ghost fire, like every other flame in the game.
      for (const i of [0, 1, 2, 3]) effects.ring(zone.at, i % 2 ? PALE : GHOSTFIRE, 1, zone.r, 0.5, 0.25 + i * 0.3, i * 0.06)
      for (let i = 0; i < 12; i++) effects.sparks(new THREE.Vector3(...((v) => [v.x, 0.7, v.z] as const)(ahead(zone.at, (i / 12) * Math.PI * 2, zone.r * 0.6))), GHOSTFIRE, 5, 6, 0.22)
      return
    }
    if (zone.shape === 'circle') {
      const cursed = kind === 'glitch' || repeat
      effects.crack(zone.at, zone.r)
      if (kind === 'dive') {
        for (const i of [0, 1, 2]) effects.ring(zone.at, PALE, 0.4, 3 + i * 1.6, 0.45, 0.1, i * 0.08)
        effects.sparks(new THREE.Vector3(zone.at.x, 0.8, zone.at.z), look === 'stag' ? GHOSTFIRE : FEATHER, 24, 8, 0.24)
      } else effects.spikes(zone.at, zone.r, kind === 'grasp' ? HANDS : cursed ? (repeat ? GHOST : CURSE) : 0x7c80a4)
      effects.dust(zone.at, kind === 'grasp' ? 6 : 12, zone.r)
      effects.rocks(zone.at, kind === 'grasp' ? 6 : 14, cursed ? CURSE : 0x5a5f7c)
      if (cursed) effects.sparks(new THREE.Vector3(zone.at.x, 0.6, zone.at.z), repeat ? GHOST : CURSE, 26, 8, 0.24)
    } else if (zone.shape === 'lane') {
      const angle = angleTo(zone.from, zone.to)
      const length = dist(zone.from, zone.to)
      effects.streak(zone.from, angle, kind === 'volley' ? FEATHER : kind === 'stampede' ? GHOSTFIRE : kind === 'beam' ? BRONZE : PALE, length)
      // A beam is light, so it leaves the ground alone.
      if (kind === 'beam') return
      if (kind === 'volley') {
        for (let i = 2; i <= length; i += 3) effects.sparks(new THREE.Vector3(...((v) => [v.x, 0.7, v.z] as const)(ahead(zone.from, angle, i))), FEATHER, 4, 4, 0.2)
        return
      }
      for (let i = 0; i <= 8; i++) effects.dust(ahead(zone.from, angle, (length * i) / 8), 3, 1.1, i * 0.025)
      effects.rocks(zone.to, 12, 0x5a5f7c, 0.18)
      effects.ring(zone.to, PALE, 0.5, 3.4, 0.45, 0.1, 0.18)
    } else if (zone.shape === 'ring') {
      const color = kind === 'toll' ? BRONZE : FEATHER
      for (const i of [0, 1, 2]) effects.ring(zone.at, color, Math.max(0.4, zone.inner), zone.r, 0.5, 0.2 + i * 0.5, i * 0.07)
      for (let i = 0; i < 14; i++) effects.dust(ahead(zone.at, (i / 14) * Math.PI * 2, (zone.inner + zone.r) / 2), 1, 0.6)
    } else {
      effects.slash(zone.at, zone.angle, 0xd8c8ff, zone.r, zone.half * 1.2, 0.32)
      for (let i = -2; i <= 2; i++) effects.dust(ahead(zone.at, zone.angle + (i / 2) * zone.half, zone.r * 0.8), 2, 0.7, (i + 2) * 0.03)
    }
  }

  function strike(g: Game, now: number) {
    const { attack, repeat } = act!
    const { kind } = attack
    landed = { at: now, kind }
    if (kind === 'roar') {
      roar(now)
      if (attack.zone.shape === 'circle') for (const i of [0, 1, 2]) effects.ring(attack.zone.at, PALE, 1, attack.zone.r, 0.55, 0.3 + i * 0.6, i * 0.1)
      return
    }
    const [noise, power] = STRIKES[kind]
    sound(noise)
    shake(power)
    if (kind === 'slam' || kind === 'glitch') {
      const front = ahead(here(), root.rotation.y, 1.6)
      effects.dust(front, 8, 1.8)
      effects.ring(front, PALE, 0.4, 3, 0.4)
    }
    impact(attack, attack.zone, repeat)
    if (g.boss.hp / g.boss.maxHp < 0.3 && kind !== 'sweep' && !attack.echo) roar(now, false)
  }

  /** Wind-up poses build with t from 0 to 1 and must peak as the attack lands. */
  function windUp(to: Pose, now: number, t: number) {
    const { attack, repeat } = act!
    const { zone, kind } = attack
    // It's still underground.
    if (kind === 'burrow') return
    if (kind === 'dive') {
      // Crouches, leaps out of sight, and comes down on its prey.
      const c = clamp(t / 0.35)
      to.crouch = t < 0.35 ? 0.8 * smooth(c) : 0
      to.reach = t < 0.35 ? -0.4 * c : 1
      to.headX = t < 0.35 ? 0.3 : 0.7
      to.tailLift = 0.15
      if (t > 0.35) once('leap', () => {
        effects.dust(here(), 14, 1.6)
        effects.sparks(new THREE.Vector3(root.position.x, 1.5, root.position.z), look === 'stag' ? GHOSTFIRE : FEATHER, 14, 5, 0.22)
        sound('whoosh')
      })
    } else if (kind === 'volley') {
      to.reach = smooth(t) * 1.2
      to.rear = -0.35 * smooth(t)
      to.headX = 0.3 * t
      to.yaw = reducedMotion ? 0 : Math.sin(now * 30) * 0.05 * t
    } else if (kind === 'shriek' || kind === 'roar' || kind === 'flame' || kind === 'sonar') {
      // Rears back and breathes in.
      to.headX = -0.75 * smooth(t)
      to.rear = -0.2 * smooth(t)
      to.jaw = 0.25 * t
      to.reach = 0.5 * t
      to.crouch = 0.25 * t
    } else if (kind === 'toll') {
      // Swings its head like the bell it is, harder and harder.
      to.roll = Math.sin(t * Math.PI * 3) * 0.3 * (repeat ? 1 : t)
      to.headY = Math.sin(t * Math.PI * 3 + 0.6) * 0.5
      to.crouch = 0.15
    } else if (kind === 'grasp') {
      // Raises both hands, then drives them into the ground.
      const up = t < 0.8 ? smooth(t / 0.8) : 1 - ((t - 0.8) / 0.2) ** 2 * 1.5
      to.reach = 1.7 * up
      to.rear = -0.25 * up
      to.headX = 0.35 * (1 - up)
    } else if (kind === 'slam' || kind === 'glitch') {
      const up = t < 0.84 ? smooth(t / 0.84) : 1 - ((t - 0.84) / 0.16) ** 2
      to.rear = -0.72 * up
      to.reach = up
      to.headX = 0.35 * up
      to.jaw = 0.5 * up
      to.tail = Math.sin(now * 5) * 0.06
      if (zone.shape === 'circle' && t > 0.55) {
        // The ground shows where the blow is headed.
        once('tremor', () => {
          const from = here()
          for (let i = 1; i < 6; i++) effects.dust(ahead(from, angleTo(from, zone.at), (dist(from, zone.at) * i) / 6), 2, 0.4, i * 0.06)
        })
      }
      if (kind === 'glitch' || repeat) once('curse', () => effects.sparks(mouth(), CURSE, 16, 5, 0.18))
    } else if (kind === 'toss') {
      // Dips its antlers to one side, almost to the ground.
      to.headX = 0.95 * smooth(t)
      to.headY = -0.7 * smooth(t)
      to.crouch = 0.35 * smooth(t)
      to.yaw = -0.3 * smooth(t)
    } else if (rushes(kind)) {
      to.crouch = 0.28 * smooth(t)
      to.push = -0.7 * smooth(t)
      to.headX = 0.5 * smooth(t)
      to.tailLift = 0.12 * t
      // Paws the ground like a bull.
      to.paw = t < 0.85 ? Math.sin(t * 22) * 0.7 : 0
      for (const [i, at] of [0.2, 0.48, 0.76].entries())
        if (t > at) once(`paw${i}`, () => effects.dust(ahead(here(), root.rotation.y - 0.6, 1.4), 4, 0.6))
    } else {
      to.yaw = 0.75 * smooth(t)
      to.tail = -0.24 * smooth(t)
      to.crouch = 0.15 * t
      to.headY = -0.5 * t
      to.tailLift = -0.05 * t
    }
  }

  function followThrough(to: Pose, s: number) {
    if (landed.kind === 'toss') {
      if (s < 0.45) Object.assign(to, { headX: -0.8, headY: 0.8 * (1 - s / 0.45), rear: -0.35, yaw: 0.5 })
    } else if (landed.kind === 'shriek') {
      if (s < 0.6) Object.assign(to, { headX: 0.45, jaw: 1, reach: 0.9, headY: reducedMotion ? 0 : Math.sin(s * 60) * 0.12 })
    } else if (landed.kind === 'volley') {
      if (s < 0.4) Object.assign(to, { reach: -0.6, pitch: 0.3, headX: 0.2, jaw: 0.4 })
    } else if (landed.kind === 'grasp') {
      if (s < 0.45) Object.assign(to, { reach: -0.25, pitch: 0.35, crouch: 0.2 })
    } else if (landed.kind === 'slam' || landed.kind === 'glitch' || landed.kind === 'dive') {
      if (s < 0.4) Object.assign(to, { rear: 0.1, crouch: 0.3 * (1 - s / 0.4), headX: 0.25, jaw: 0.2 })
    } else if (rushes(landed.kind)) {
      if (s < 0.25) Object.assign(to, { crouch: 0.2, push: 0.4, headX: 0.45, tailLift: 0.1 })
      else if (s < 0.75) Object.assign(to, { headX: -0.35, jaw: 0.4, headY: Math.sin(s * 28) * 0.2 })
    } else if (landed.kind === 'sweep' && s < 0.55) {
      const spin = s < 0.16 ? s / 0.16 : 1 - (s - 0.16) / 0.39
      to.yaw = -1.05 * spin
      to.tail = 0.26 * spin
      to.roll = 0.12 * spin
    }
  }

  function applyPose(now: number, dt: number, to: Pose, quick: boolean) {
    const k = 1 - Math.exp(-dt * (quick ? 34 : 13))
    for (const key of Object.keys(pose) as (keyof Pose)[]) pose[key] += (to[key] - pose[key]) * k
    const breath = Math.sin(now * 2.2)
    const torso = part('torso')
    torso.rotation.set(pose.rear + pose.pitch, pose.yaw, pose.roll)
    torso.position.y = hips.y - pose.crouch + breath * 0.025 + Math.abs(Math.sin(stride)) * 0.06 * walking
    torso.position.z = hips.z + pose.push
    torso.rotation.z += Math.sin(stride) * 0.05 * walking
    part('head').rotation.set(pose.headX + breath * 0.03 + Math.sin(stride * 2) * 0.04 * walking, pose.headY, Math.sin(now * 1.3) * 0.03)
    part('jaw').rotation.x = pose.jaw + Math.max(0, breath) * 0.06
    tail.forEach((o, i) => {
      // Each segment lags the one before it, so the tail moves like a whip.
      o.rotation.y = pose.tail + Math.sin(now * 2 - i * 0.55) * 0.07 + Math.sin(stride - i * 0.5) * 0.05 * walking
      o.rotation.x = pose.tailLift + Math.sin(now * 1.4 - i * 0.4) * 0.03
    })
    legs.forEach((leg, i) => {
      // Diagonal pairs step together.
      const step = stride + (i === 1 || i === 2 ? Math.PI : 0)
      const front = i < 2
      leg.rotation.x = Math.sin(step) * 0.5 * walking + (front ? -0.95 * pose.reach : 0) + (i === 0 ? pose.paw : 0)
      leg.position.y = leg.userData.y + Math.max(0, Math.cos(step)) * 0.24 * walking + (front ? 0 : -pose.crouch * 0.2)
    })
  }

  /** The bow-out. Returns false once nothing is left to draw. */
  function die(now: number, s: number, won: boolean): boolean {
    once('last words', () => {
      roar(now)
      effects.sparks(mouth(), PALE, 20, 7, 0.2)
    })
    const fall = clamp((s - 0.45) / 0.45) ** 2
    root.rotation.z = 1.35 * fall
    root.position.y = 0.95 * fall
    if (s > 0.9)
      once('thud', () => {
        sound('slam')
        shake(0.4)
        effects.dust(here(), 18, 2.6)
        effects.rocks(here(), 10, 0x5a5f7c)
      })
    const gone = clamp((s - 1.1) / 0.8)
    fx.glitch.value = Math.max(fx.glitch.value, gone)
    fx.dissolve.value = gone
    for (let i = 0; i < 5; i++)
      if (gone > i / 5)
        once(`fade${i}`, () => {
          const at = new THREE.Vector3(root.position.x + (Math.random() - 0.5) * 3, 0.9, root.position.z + (Math.random() - 0.5) * 3)
          effects.sparks(at, won ? [0xffe23c, GHOST, CURSE][i % 3] : [CURSE, GHOST][i % 2], won ? 26 : 14, won ? 9 : 5, 0.22)
          if (won) effects.ring(here(), 0xffe23c, 0.5, 4 + i, 0.6)
        })
    return gone < 1
  }

  return {
    root,
    part,

    /** Off the stage, because another monster is next. */
    leave() {
      phase = 'lobby'
      root.visible = light.visible = mound.visible = false
    },

    /** Whether it's making an entrance or bowing out, and deserves the camera. */
    onStage: (now: number) => phase !== 'lobby' && (now - changed < 2 || now - collapseAt < CFG.cave.fall),

    update(g: Game, now: number, dt: number) {
      const b = g.boss
      if (g.phase !== phase) {
        phase = g.phase
        kind = b.kind
        changed = now
        act = null
        falling = []
        done = new Set()
        if (phase === 'fight') {
          Object.assign(pose, REST)
          landed.at = roarAt = staggerAt = toppledAt = flinch.at = collapseAt = -9
          sunk = 0
          root.position.set(b.pos.x, 0, b.pos.z)
          root.rotation.set(0, b.angle, 0)
          root.visible = true
        }
      }
      const s = now - changed
      const alive = phase === 'fight'
      const dead = phase === 'loot'
      const cursed = b.resist !== null && g.time >= b.resistOffUntil
      if (phase === 'lobby') root.visible = false
      light.visible = true
      light.intensity = 0
      mound.visible = false
      if (!root.visible) return

      const to: Pose = { ...REST }
      let quick = false
      fx.flash.value = reducedMotion ? 0 : Math.max(0, 1 - (now - flinch.at) / 0.12) * 0.55
      // The new monsters keep more of their own look under the curse.
      fx.glitch.value = cursed && phase !== 'loot' ? (look === 'crustjaw' ? 1 : 0.3) : 0
      fx.dissolve.value = 0
      part('extra').visible = cursed && phase !== 'loot'
      part('weak').visible = b.weakHp > 0
      if (b.mecha !== plated) {
        plated = b.mecha
        for (const [m, base] of hide) m.color.copy(base).lerp(STEEL, plated ? 0.62 : 0)
      }
      for (const o of bolted) o.visible = b.mecha
      part('weak').scale.setScalar(1 + Math.sin(now * 6) * 0.08)
      for (const { name, all } of glowing) {
        part(name).visible = b.parts[name] > 0
        for (const m of all) m.emissiveIntensity = 0.2 + 0.12 * Math.sin(now * 3)
      }

      if (look === 'stag') {
        // The fire goes out with the antlers.
        part('flames').visible = b.parts.horn > 0
        if (!reducedMotion) for (const name of ['flames', 'embers']) part(name).children.forEach((o, i) => o.scale.set(1, 1 + Math.sin(now * 9 + i * 1.7) * 0.22, 1))
      }
      for (const { name, all } of gashes)
        for (const o of all) {
          o.visible = alive && g.time < b.wounds[name].openUntil
          // Under a broken shell, the wound sits closer to the body.
          o.scale.setScalar((name === 'shell' && b.parts.shell <= 0 ? 0.8 : 1) * (reducedMotion ? 1 : 1 + Math.sin(now * 9) * 0.03))
        }

      if (alive) {
        // Follow the host's position, with extra snap during a charge.
        const rushing = rushes(landed.kind) && now - landed.at < 0.4
        const k = 1 - Math.exp(-dt / (rushing ? 0.05 : 0.08))
        // A leap travels during its wind-up, before the host says it has moved.
        const leap = act?.attack.kind === 'dive' && act.attack.zone.shape === 'circle' ? { at: act.attack.zone.at, t: clamp(((now - act.start) / act.attack.windup - 0.4) / 0.6) } : null
        if (leap) prey = leap.at
        const goal = leap ? (leap.t > 0 ? leap.at : root.position) : landed.kind === 'dive' && now - landed.at < 0.4 ? prey : b.pos
        const go = leap ? 1 - (1 - leap.t) ** (dt * 9) : k
        const dx = (goal.x - root.position.x) * go
        const dz = (goal.z - root.position.z) * go
        const turned = turn(b.angle, root.rotation.y) * k
        root.position.x += dx
        root.position.z += dz
        root.rotation.y += turned
        const speed = dt > 0 ? Math.hypot(dx, dz) / dt + Math.abs(turned / dt) * 0.7 : 0
        walking += ((speed > 0.15 && !act && !rushing ? 1 : 0) - walking) * (1 - Math.exp(-dt * 9))
        const before = Math.floor(stride / Math.PI)
        stride += Math.min(speed, 4) * 2.7 * dt
        if (walking > 0.5 && Math.floor(stride / Math.PI) !== before)
          effects.dust(ahead(here(), root.rotation.y + (before % 2 ? 0.7 : -0.7), 1.5), 2, 0.4)
      } else walking = 0

      // Entrance: it bursts out of the ground, or reassembles itself as the curse.
      if (alive && s < 2.3) {
        const t = clamp(s / 0.9)
        if (kind === 'mourngale') {
          // Drops out of the dark.
          root.position.y = 11 * (1 - Math.min(1, s / 0.7)) ** 1.5
          to.reach = s < 0.7 ? 1 : 0
          if (s > 0.7)
            once('land', () => {
              effects.crack(here(), 3)
              effects.dust(here(), 20, 2.8)
              effects.sparks(new THREE.Vector3(root.position.x, 2, root.position.z), FEATHER, 40, 8, 0.24)
              sound('slam')
              shake(0.5)
            })
        } else if (kind === 'tollkeeper') {
          // Climbs out of its grave to three slow tolls.
          root.position.y = -5.6 * (1 - smooth(clamp(s / 1.7)))
          for (let i = 0; i < 3; i++)
            if (s > i * 0.55)
              once(`toll${i}`, () => {
                sound('toll')
                shake(0.2)
                effects.crack(here(), 2 + i)
                effects.rocks(here(), 10, 0x5a5f7c)
                effects.ring(here(), BRONZE, 0.5, 5 + i * 3, 0.9)
              })
        } else if (kind === 'crustjaw' || kind === 'gnawdeep') {
          root.position.y = -3.4 * (1 - pop(t))
          once('dig', () => {
            effects.crack(here(), 3)
            effects.dust(here(), 20, 2.6)
            effects.rocks(here(), 22, 0x5a5f7c)
            sound('slam')
            shake(0.5)
          })
        } else {
          root.position.y = 0
          fx.dissolve.value = 1 - t
          for (let i = 0; i < 4; i++)
            if (t > i / 4) once(`form${i}`, () => effects.sparks(new THREE.Vector3(root.position.x, 0.6 + i * 0.6, root.position.z), kind === 'stag' ? GHOSTFIRE : i % 2 ? CURSE : GHOST, 18, 6, 0.22))
        }
        if (s > (kind === 'tollkeeper' ? 1.75 : 0.95)) once('hello', () => roar(now))
      } else if (alive) root.position.y = 0
      if (alive && act?.attack.kind === 'dive') {
        const u = clamp(((now - act.start) / act.attack.windup - 0.35) / 0.65)
        root.position.y = Math.sin(u ** 0.8 * Math.PI) * 5
      }

      // Knocked over: it crashes onto its side, kicks, and rolls back up.
      const down = now - toppledAt
      const length = downFor
      if (alive && s > 2.3) {
        const lie = down < length ? Math.min(1, (down / 0.35) ** 2, Math.max(0, (length - down) / 0.45)) : 0
        root.rotation.z = FALL * smooth(lie)
        root.position.y = 0.9 * smooth(lie)
        if (lie > 0) {
          to.jaw = 0.6
          to.reach = 0.5 + Math.sin(now * 11) * 0.5
          to.paw = Math.sin(now * 13) * 0.6
          to.headY = Math.sin(now * 5) * 0.35
          to.tail = Math.sin(now * 6) * 0.1
          if (down > 0.33)
            once('crash', () => {
              sound('slam')
              shake(0.45)
              effects.dust(here(), 18, 2.8)
              effects.rocks(here(), 12, 0x5a5f7c)
              effects.ring(here(), PALE, 0.5, 4.5, 0.5)
            })
          if (now > dizzyAt) {
            dizzyAt = now + 0.45
            effects.sparks(mouth().setY(2.6), 0xfff0a0, 5, 2.5, 0.13)
          }
        }
      }

      if (alive && act) {
        const t = (now - act.start) / act.attack.windup
        if (t >= 1) {
          strike(g, now)
          act = null
        } else {
          windUp(to, now, t)
          quick = t > 0.84
          const heat = smooth(t)
          for (const m of eyes) m.emissiveIntensity = 0.9 + heat * 1.6
          light.color.setHex(0xffe060)
          light.intensity = 9 * heat
        }
      }
      if (!act) for (const m of eyes) m.emissiveIntensity = 0.9
      for (const f of falling) {
        if (now < f.lands) continue
        impact(f.attack, f.attack.zone, false)
        sound(STRIKES[f.attack.kind][0])
        shake(STRIKES[f.attack.kind][1])
      }
      falling = falling.filter((f) => now < f.lands)
      if (alive && falling.some((f) => f.attack.kind === 'hail')) {
        // Calls the hail down with its arms or wings spread wide, or by tossing its head.
        to.reach = 1.5 + Math.sin(now * (look === 'mourngale' ? 16 : 6)) * 0.35
        to.rear = -0.3
        to.headX = -0.55
        to.jaw = 0.7
        if (look === 'mourngale') root.position.y = 1.1 + Math.sin(now * 5) * 0.2
        light.color.setHex({ mourngale: FEATHER, stag: GHOSTFIRE, tollkeeper: BRONZE, gnawdeep: BRONZE, crustjaw: BRONZE }[look])
        light.intensity = 9
      }
      // Wild: it shakes, steams, and burns pink until it calms down.
      if (alive && g.time < b.enragedUntil && g.time >= b.toppledUntil) {
        once('snap', () => {
          roar(now)
          effects.ring(here(), 0xff60e0, 0.5, 7, 0.6, 0.8)
        })
        for (const m of eyes) m.emissiveIntensity = 2.4
        light.color.setHex(0xff50d0)
        light.intensity = 11 + Math.sin(now * 14) * 4
        if (!reducedMotion) to.roll += Math.sin(now * 38) * 0.035
        if (now > steamAt) {
          steamAt = now + 0.18
          effects.steam(mouth())
        }
      }
      const after = now - landed.at
      if (alive && !act && after < 0.75) {
        followThrough(to, after)
        quick = after < 0.3
      }

      const roaring = now - roarAt
      if (roaring < 0.95 && !act) {
        to.jaw = 0.85
        to.headX = -0.5
        to.rear = -0.16
        to.headY = reducedMotion ? 0 : Math.sin(now * 32) * 0.09
        to.tailLift = 0.1
      }
      const reel = now - staggerAt
      if (reel < 0.8) {
        const f = 1 - reel / 0.8
        to.roll += Math.sin(reel * 17) * 0.28 * f
        to.headY += Math.sin(reel * 23) * 0.6 * f
        to.jaw = Math.max(to.jaw, 0.8 * f)
        to.crouch += 0.2 * f
      }
      const hurt = 1 - (now - flinch.at) / 0.16
      if (hurt > 0) to.roll += flinch.side * flinch.power * hurt

      // Below 30% health it seethes.
      if (alive && b.hp / b.maxHp < (MONSTERS[kind].rage?.at ?? 0.3) && now > steamAt) {
        steamAt = now + 0.35
        effects.steam(mouth())
      }
      if (cursed && !act && alive && !falling.length && g.time >= b.enragedUntil) {
        light.color.setHex(CURSE)
        light.intensity = 8 + Math.sin(now * 3) * 3
        // The curse tugs it sideways now and then.
        if (!reducedMotion && Math.sin(now * 1.9) > 0.985) to.push += 0.35
      }
      if (phase === 'result') {
        // It won. It lets you know.
        once('gloat', () => roar(now))
        if (s > 1.3) once('gloat again', () => roar(now, false))
        to.reach = 0.25
      }

      const caving = now - collapseAt
      if (alive && caving < CFG.cave.fall) {
        // Rears up, and both fists go through the ground.
        const t = caving / (CFG.cave.fall - CFG.cave.land * 2)
        const up = t < 0.7 ? smooth(t / 0.7) : Math.max(0, 1 - (t - 0.7) / 0.15)
        Object.assign(to, { rear: -0.75 * up, reach: 1.3 * up, headX: 0.3 * up, jaw: 0.8 * up })
        quick = t > 0.6
        if (t > 0.82)
          once('cave', () => {
            sound('slam')
            shake(0.9)
            for (const r of [3, 6, 9]) effects.crack(here(), r)
            effects.dust(here(), 30, 6)
            effects.rocks(here(), 40, 0x5a5f7c)
          })
        if (caving > CFG.cave.fall - 0.06)
          once('landed', () => {
            sound('slam')
            shake(0.6)
            effects.dust(here(), 24, 4)
            effects.rocks(here(), 16, 0x666c84)
          })
      }
      sunk += ((alive && b.under !== null ? 1 : 0) - sunk) * (1 - Math.exp(-dt * (b.under !== null ? 9 : 22)))
      if (alive) {
        root.position.y += dropY(g) - 5.5 * sunk
        if (b.under !== null) {
          to.reach = Math.sin(now * 20)
          mound.visible = sunk > 0.5
          mound.position.set(root.position.x, 0.2 + (reducedMotion ? 0 : Math.sin(now * 30) * 0.06), root.position.z)
          mound.rotation.y = now * 4
          if (now > ridgeAt) {
            ridgeAt = now + 0.09
            effects.dust(here(), 2, 0.7)
            effects.rocks(here(), 2, 0x6a6074)
          }
        }
      }
      applyPose(now, dt, to, quick)
      light.position.set(root.position.x, 2.6, root.position.z)
      if (dead && !die(now, s, phase === 'result')) root.visible = false
    },

    onEvent(e: GameEvent, now: number) {
      if (e.e === 'attack' && e.attack.kind === 'mine') {
        // It lays these while it tunnels, so they go off without any body language.
        falling.push({ attack: e.attack, lands: now + e.attack.windup })
      } else if (e.e === 'attack' && e.attack.kind === 'hail') {
        act = null
        if (!falling.length) roar(now)
        falling.push({ attack: e.attack, lands: now + e.attack.windup })
      } else if (e.e === 'dig') {
        act = null
        roar(now, false)
        sound('crunch')
        effects.crack(here(), 2.6)
        effects.dust(here(), 20, 2.2)
        effects.rocks(here(), 16, 0x6a6074)
      } else if (e.e === 'collapse') {
        act = null
        falling = []
        collapseAt = now
        done.delete('cave')
        done.delete('landed')
        roar(now)
      } else if (e.e === 'pull') {
        for (const i of [0, 1, 2]) effects.ring(e.to, BRONZE, 9, 1.5, 0.4, 0.3, i * 0.08)
      } else if (e.e === 'enrage') {
        done.delete('snap')
        effects.sparks(mouth(), 0xff60e0, 30, 9, 0.24)
      } else if (e.e === 'calm') {
        effects.steam(mouth())
        effects.ring(here(), RISK_BLUE, 0.5, 4, 0.6, 1)
      } else if (e.e === 'attack') {
        if (act) act = null
        for (const key of ['tremor', 'curse', 'leap', 'paw0', 'paw1', 'paw2']) done.delete(key)
        act = { attack: e.attack, start: now, repeat: !!e.attack.echo && !e.attack.finisher && e.attack.kind === 'slam' }
      } else if (e.e === 'hit') {
        const heavy = Object.hasOwn(TYPE_OF, e.weapon)
        flinch = { at: now, side: -flinch.side, power: heavy ? 0.3 : e.strong ? 0.16 : 0.07 }
      } else if (e.e === 'swarm') {
        roar(now)
        effects.sparks(mouth(), CURSE, 24, 7, 0.2)
      } else if (e.e === 'topple') {
        act = null
        falling = []
        landed.at = -9
        toppledAt = now
        downFor = e.tree ? CFG.tree.fall : CFG.wound.topple
        done.delete('crash')
        roar(now, false)
      } else if (e.e === 'break') {
        staggerAt = now
        roar(now, false)
        effects.dust(here(), 8, 1.8)
      }
    },
  }
}
