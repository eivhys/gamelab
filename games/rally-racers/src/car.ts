import { type World, noise } from './world'

export type V3 = [number, number, number]
export type Quat = [number, number, number, number]
/** 0 to 1, except `steer`, which is -1 (left) to 1. */
export type Input = {
  throttle: number; brake: number; steer: number; handbrake: number
  /** How far down the clutch pedal is. Without one, the clutch works by itself. */
  clutch?: number
  /** The gear the driver wants: -1 is reverse, and 0 is neutral. Without one, the gearbox shifts by itself. */
  gear?: number
  /** A real steering wheel turns the front wheels directly. Everything else gets help. */
  direct?: boolean
}
export const PARTS = ['engine', 'turbo', 'cooling', 'gearbox', 'driveshaft', 'steering', 'lights', 'wheelFL', 'wheelFR', 'wheelRL', 'wheelRR', 'tireFL', 'tireFR', 'tireRL', 'tireRR'] as const
export type Part = (typeof PARTS)[number]
export type Hit = {
  kind: 'tree' | 'rock' | 'ground' | 'house' | 'sapling' | 'landing'
  /** Where on the car, in its own frame: x right, y up, z back. */
  at: V3
  /** The push on the car, in its own frame. */
  dir: V3
  /** Speed lost, in m/s. */
  force: number
}

/** The 1984 Group B car, in SI units. Audi never published everything, so tune the rest by feel here. */
export const CAR = {
  mass: 1210, // With a crew and half a tank
  inertia: [1750, 1950, 480] as V3, // Pitch, yaw, roll
  front: 0.956, rear: 1.268, // Axles from the center of mass. The wheelbase is 2.224 m, with 57% of the weight in front
  track: 0.76, height: 0.49, radius: 0.315,
  spring: [36000, 29000], bump: [3000, 2600], rebound: [4600, 3900], roll: [9000, 7000], travel: 0.23, stop: 190000,
  lock: 0.58,
  gears: [3.5, 2.083, 1.368, 0.962, 0.759], final: 5.35, reverse: 3.5,
  engineInertia: 0.16, wheelInertia: 1.15, idle: 1100, limit: 8200,
  brakes: [2500, 1650], handbrake: 2600,
  drag: 0.52, lift: 0.22,
}
const G = 9.81, STEP = 1 / 300
const WHEELS: V3[] = [[-CAR.track, 0, -CAR.front], [CAR.track, 0, -CAR.front], [-CAR.track, 0, CAR.rear], [CAR.track, 0, CAR.rear]]
const REST = [0, 1].map((a) => (CAR.mass * G * (a ? CAR.front : CAR.rear)) / (CAR.front + CAR.rear) / 2 / CAR.spring[a])
/** The corners of the body, relative to the center of mass. */
export const HULL: V3[] = [
  [-0.8, -0.2, -1.86], [0.8, -0.2, -1.86], [-0.82, 0.2, -1.8], [0.82, 0.2, -1.8],
  [-0.86, -0.24, 0], [0.86, -0.24, 0], [-0.86, 0.35, 0.2], [0.86, 0.35, 0.2],
  [-0.8, -0.1, 2.2], [0.8, -0.1, 2.2], [-0.78, 0.42, 2.15], [0.78, 0.42, 2.15],
  [-0.56, 0.84, -0.1], [0.56, 0.84, -0.1], [-0.56, 0.82, 1.1], [0.56, 0.82, 1.1],
  [0, -0.27, -1], [0, -0.24, 0.8],
]
const NOSE = -1.9, TAIL = 2.25, SIDE = 0.87

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const sub = (a: V3, b: V3): V3 => add(a, b, -1)
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
export function rotate([x, y, z, w]: Quat, v: V3): V3 {
  const t = cross([x, y, z], v), u = cross([x, y, z], t)
  return [v[0] + 2 * (w * t[0] + u[0]), v[1] + 2 * (w * t[1] + u[1]), v[2] + 2 * (w * t[2] + u[2])]
}
const back = (q: Quat, v: V3) => rotate([-q[0], -q[1], -q[2], q[3]], v)

/** Engine torque in newton meters. The 2.1 liter five is weak until the turbo wakes up at about 4,000 rpm. */
export function torque(rpm: number, boost: number) {
  const breathe = clamp(1 - ((rpm - 5600) / 6200) ** 2, 0, 1)
  return (175 + 305 * boost) * breathe
}

/** Dampers open up on sharp bumps, so gravel ripples don't shake the car off the road. */
const knee = (v: number) => (Math.abs(v) < 0.5 ? v : Math.sign(v) * (0.5 + (Math.abs(v) - 0.5) * 0.4))

type Coupling = { g: number[]; k: number; cap: number }
/** Solves the speeds of the engine and four wheels together, so stiff clutches and locks stay stable. */
function solve(w: number[], inertia: number[], push: number[], grip: number[], couplings: Coupling[], dt: number) {
  const slipping = couplings.map(() => 0)
  let out = w
  for (let pass = 0; pass < 3; pass++) {
    const A = w.map((_, r) => w.map((_, c) => (r === c ? inertia[r] + grip[r] * dt : 0)))
    const b = w.map((v, r) => inertia[r] * v + push[r] * dt)
    couplings.forEach(({ g, k, cap }, i) => {
      for (let r = 0; r < 5; r++) {
        if (slipping[i]) b[r] -= g[r] * cap * slipping[i] * dt
        else for (let c = 0; c < 5; c++) A[r][c] += g[r] * g[c] * k * dt
      }
    })
    for (let i = 0; i < 5; i++) for (let r = i + 1; r < 5; r++) {
      const f = A[r][i] / A[i][i]
      if (!f) continue
      for (let c = i; c < 5; c++) A[r][c] -= f * A[i][c]
      b[r] -= f * b[i]
    }
    out = [0, 0, 0, 0, 0]
    for (let r = 4; r >= 0; r--) {
      let sum = b[r]
      for (let c = r + 1; c < 5; c++) sum -= A[r][c] * out[c]
      out[r] = sum / A[r][r]
    }
    let changed = false
    couplings.forEach(({ g, k, cap }, i) => {
      const t = k * g.reduce((sum, v, r) => sum + v * out[r], 0)
      if (!slipping[i] && Math.abs(t) > cap) { slipping[i] = Math.sign(t); changed = true }
    })
    if (!changed) break
  }
  return out
}

export function createCar(world: World, s = 38) {
  const { season } = world
  const health = Object.fromEntries(PARTS.map((p) => [p, 1])) as Record<Part, number>
  const wheels = WHEELS.map((_, i) => ({ spin: 0, turn: 0, compression: REST[i >> 1], load: 0, slide: 0, contact: false, surface: 'road' as ReturnType<World['surface']>, x: 0, y: 0, z: 0 }))
  const car = {
    pos: [0, 0, 0] as V3, rot: [0, 0, 0, 1] as Quat, vel: [0, 0, 0] as V3, spin: [0, 0, 0] as V3,
    wheels, health,
    engine: { rpm: CAR.idle, boost: 0, temp: 82, on: true, load: 0 },
    gear: 1, shifting: 0, steer: 0, held: true, manual: false,
    /** Where on the road the car is. */
    s, d: 0,
    airborne: 0,
    /** How far the front wheels point off after a bent steering arm, in radians. */
    bent: 0,
    hits: [] as Hit[],
    step, place, forward: () => rotate(car.rot, [0, 0, -1]), speed: () => Math.hypot(...car.vel), dead: () => health.engine <= 0 || health.gearbox <= 0 || wheels.every((_, i) => !drive(i)),
    local: (v: V3) => back(car.rot, v),
  }
  let rest = 0, sinceShift = 1, flywheel = (CAR.idle * Math.PI) / 30

  /** Puts the car on the road, upright and standing still. */
  function place(at: number) {
    const p = world.at(at)
    const a = Math.atan2(-p.dx, -p.dz)
    car.pos = [p.x, p.y + CAR.height + 0.02, p.z]
    // Lean with the hill, so the car doesn't drop.
    const next = world.at(at + 1.2), prev = world.at(at - 1.2), pitch = Math.atan2(next.y - prev.y, 2.4)
    const c = Math.cos(a / 2), d = Math.sin(a / 2), e = Math.cos(pitch / 2), f = Math.sin(pitch / 2)
    car.rot = [c * f, d * e, -d * f, c * e]
    car.vel = [0, 0, 0]
    car.spin = [0, 0, 0]
    car.gear = 1
    car.steer = 0
    car.s = at
    for (const w of wheels) w.spin = 0
  }
  place(s)
  const axle = (i: number) => (i < 2 ? 'F' : 'R') + (i % 2 ? 'R' : 'L')
  const wheelOf = (i: number) => `wheel${axle(i)}` as Part
  const tireOf = (i: number) => `tire${axle(i)}` as Part
  /** Whether the engine still turns this wheel. */
  function drive(i: number) { return health[wheelOf(i)] > 0 && (i > 1 || health.driveshaft > 0) }
  const hurt = (p: Part, by: number) => { if (by > 0) health[p] = clamp(health[p] - by, 0, 1) }

  /** Breaks what's behind the dent. `force` is the speed lost in m/s. */
  function damage({ kind, at, dir, force }: Hit) {
    const x = clamp((force - (kind === 'landing' ? 3 : 1.6)) / 15, 0, 1.4)
    if (!x) return
    const front = clamp((-at[2] - 1) / 0.8, 0, 1), tail = clamp((at[2] - 1.5) / 0.6, 0, 1), under = clamp(dir[1], 0, 1), side = Math.abs(dir[0])
    if (kind === 'ground' || kind === 'landing') {
      // A bare sump and gearbox hang under the nose.
      hurt('engine', x * 0.35 * under * front)
      hurt('gearbox', x * 0.5 * under * (1 - front) * (at[1] < 0 ? 1 : 0))
    } else {
      // The engine sits ahead of the front axle, right behind the radiator.
      hurt('cooling', x * 1.7 * front)
      hurt('engine', x * 0.75 * front)
      hurt('turbo', x * 0.9 * front * (at[0] > 0 ? 1 : 0.4))
      hurt('lights', x * 2.5 * front)
      hurt('gearbox', x * 0.45 * front)
      hurt('driveshaft', x * 0.4 * front)
    }
    WHEELS.forEach((w, i) => {
      const reach = clamp(1.25 - Math.hypot(at[0] - w[0], (at[2] - w[2]) * 0.8), 0, 1)
      if (!reach || at[1] > 0.45) return
      const hard = x * reach * (kind === 'landing' ? 0.55 : 0.6 + side)
      hurt(wheelOf(i), hard)
      hurt(tireOf(i), hard * 1.2)
      if (i < 2) {
        hurt('steering', hard * 0.8)
        car.bent = clamp(car.bent + hard * 0.07 * Math.sign(dir[0] || (i ? -1 : 1)), -0.14, 0.14)
      }
    })
    if (tail) hurt('gearbox', x * 0.1 * tail)
  }
  function hit(h: Hit) {
    car.hits.push(h)
    damage(h)
  }

  /** Pushes the car away from something solid. Returns the speed that the contact took. */
  function collide(point: V3, normal: V3, depth: number, friction: number, bounce: number, give = 1) {
    const r = sub(point, car.pos), v = add(car.vel, cross(car.spin, r)), into = dot(v, normal)
    if (depth > 0) car.pos = add(car.pos, normal, depth * 0.25)
    if (into >= 0) return 0
    const inv = (dir: V3) => {
      const a = back(car.rot, cross(r, dir))
      const b = rotate(car.rot, [a[0] / CAR.inertia[0], a[1] / CAR.inertia[1], a[2] / CAR.inertia[2]])
      return 1 / CAR.mass + dot(cross(b, r), dir)
    }
    const j = (-(1 + bounce) * into * give) / inv(normal)
    push(normal, j, r)
    const slide = add(v, normal, -into), speed = Math.hypot(...slide)
    if (speed > 0.01) {
      const dir = unit(slide)
      push(dir, -Math.min(friction * j, speed / inv(dir)), r)
    }
    return j / CAR.mass
  }
  function push(dir: V3, j: number, r: V3) {
    car.vel = add(car.vel, dir, j / CAR.mass)
    const a = back(car.rot, cross(r, [dir[0] * j, dir[1] * j, dir[2] * j]))
    car.spin = add(car.spin, rotate(car.rot, [a[0] / CAR.inertia[0], a[1] / CAR.inertia[1], a[2] / CAR.inertia[2]]))
  }

  function solids() {
    const reach = 2.7 + car.speed() * STEP
    for (const o of world.solids(car.pos[0], car.pos[2], reach + 1)) {
      const tree = 'h' in o
      const c = back(car.rot, sub([o.x, car.pos[1], o.z], car.pos))
      if (o.y + (tree ? o.h : o.r * 0.9) < car.pos[1] - 0.25 || car.pos[1] - 0.4 > o.y + (tree ? o.h : o.r)) continue
      // The nearest point of the car's outline to the trunk.
      const px = clamp(c[0], -SIDE, SIDE), pz = clamp(c[2], NOSE, TAIL)
      let dx = px - c[0], dz = pz - c[2], gap = Math.hypot(dx, dz)
      if (gap > o.r) continue
      if (gap < 1e-4) {
        // Its center is already inside. Leave by the closest side.
        const sides = [c[0] + SIDE, SIDE - c[0], c[2] - NOSE, TAIL - c[2]], i = sides.indexOf(Math.min(...sides))
        dx = [1, -1, 0, 0][i]; dz = [0, 0, 1, -1][i]; gap = -sides[i]
      } else { dx /= gap; dz /= gap }
      const normal = rotate(car.rot, [dx, 0, dz]), at: V3 = [px, tree ? 0 : -0.1, pz], point = add(car.pos, rotate(car.rot, at))
      const small = tree && o.r < 0.062
      const force = collide(point, normal, small ? 0 : o.r - gap, 0.35, 0.08, small ? 0.02 + (o.r / 0.062) ** 2 * 0.1 : 1)
      if (small) {
        world.fell(o)
        hit({ kind: 'sapling', at, dir: [dx, 0, dz], force: Math.max(force, 0.3) })
      } else if (force > 0.5) hit({ kind: tree ? 'tree' : 'rock', at, dir: [dx, 0, dz], force })
    }
    for (const b of world.houses) {
      if (Math.hypot(b.x - car.pos[0], b.z - car.pos[2]) > Math.max(b.l, b.w) + 4) continue
      const c = Math.cos(b.turn), n = Math.sin(b.turn)
      for (const h of HULL) {
        const p = add(car.pos, rotate(car.rot, h)), dx = p[0] - b.x, dz = p[2] - b.z
        const u = dx * c - dz * n, v = -dx * n - dz * c // Along the building's length and width
        const iu = b.l / 2 - Math.abs(u), iv = b.w / 2 - Math.abs(v)
        if (iu < 0 || iv < 0) continue
        const su = Math.sign(u), sv = Math.sign(v)
        const normal: V3 = iu < iv ? [c * su, 0, -n * su] : [-n * sv, 0, -c * sv]
        const force = collide(p, normal, Math.min(iu, iv), 0.4, 0.1)
        if (force > 0.5) hit({ kind: 'house', at: h, dir: back(car.rot, normal), force })
      }
    }
  }

  function shiftGears(input: Input, forward: number, dt: number) {
    const { engine } = car
    if (car.shifting > 0) {
      car.shifting -= dt
      return
    }
    sinceShift += dt
    const ratio = (g: number) => CAR.gears[g - 1] * CAR.final, rpmIn = (g: number) => (Math.abs(forward) / CAR.radius) * ratio(g) * (30 / Math.PI)
    const go = (g: number) => {
      car.gear = g
      sinceShift = 0
      // A hurt gearbox is slow to find the next gear.
      car.shifting = 0.16 + (1 - health.gearbox) * 0.9
    }
    // A failing gearbox loses its top gears, and then sticks.
    const top = health.gearbox > 0.5 ? 5 : health.gearbox > 0.25 ? 4 : 3
    car.manual = input.gear !== undefined
    if (input.gear !== undefined) {
      const want = Math.min(input.gear, top)
      if (want === 0) car.gear = 0
      // The next gear has to wait while it would wreck the engine, or while the car rolls the other way.
      else if (want !== car.gear && health.gearbox > 0.12 && (want < 0 ? forward < 2 : forward > -2 && rpmIn(want) < CAR.limit + 700)) go(want)
      return
    }
    if (car.gear === 0) return go(1)
    if (car.gear === -1) {
      if (input.throttle > 0.1 && forward > -1) go(1)
      return
    }
    if (input.brake > 0.5 && input.throttle < 0.1 && forward < 0.6) {
      if ((rest += dt) > 0.45) { rest = 0; go(-1) }
      return
    }
    rest = 0
    if (health.gearbox < 0.12 && car.gear === 3) return
    const up = 5400 + 2350 * input.throttle
    if (car.gear < top && engine.rpm > up && rpmIn(car.gear) > up * 0.72 && sinceShift > 0.25) go(car.gear + 1)
    else if (car.gear > top) go(top)
    else if (car.gear > 1 && sinceShift > 0.3) {
      const low = 3300 + 1500 * Math.max(input.throttle, input.brake)
      if (rpmIn(car.gear) < low && rpmIn(car.gear - 1) < 7300) go(car.gear - 1)
    }
  }

  function tick(input: Input, dt: number) {
    const { engine } = car
    const up = rotate(car.rot, [0, 1, 0]), ahead = rotate(car.rot, [0, 0, -1]), right = rotate(car.rot, [1, 0, 0])
    const forward = dot(car.vel, ahead), speed = car.speed()
    const p = world.project(car.pos[0], car.pos[2]) ?? world.locate(car.pos[0], car.pos[2], car.s)
    car.s = p.s
    car.d = p.d

    // Steering. The wheels want to roll the way the car is moving, as they do through a real steering rack.
    const lock = input.direct ? CAR.lock : CAR.lock / (1 + (speed / 17) ** 1.5) + 0.07
    const drift = !input.direct && speed > 4 && forward > 2 ? Math.atan2(dot(car.vel, right), forward) - (dot(car.spin, up) * -CAR.front) / Math.max(6, forward) : 0
    const aim = clamp(clamp(input.steer, -1, 1) * lock + clamp(drift, -0.5, 0.5) * 0.72, -CAR.lock, CAR.lock) * (0.45 + 0.55 * health.steering)
    car.steer += clamp(aim - car.steer, (input.direct ? -9 : -3.4) * dt, (input.direct ? 9 : 3.4) * dt)

    // Suspension
    const force: V3 = [0, -G * CAR.mass, 0]
    let twist: V3 = [0, 0, 0]
    const apply = (f: V3, r: V3) => { force[0] += f[0]; force[1] += f[1]; force[2] += f[2]; twist = add(twist, cross(r, f)) }
    const contacts = WHEELS.map((m, i) => {
      const w = wheels[i], a = i >> 1, lost = health[wheelOf(i)] <= 0
      const radius = lost ? 0.17 : CAR.radius - (health[tireOf(i)] <= 0 ? 0.05 : 0)
      const drop = CAR.radius - CAR.height - REST[a]
      const hub = add(car.pos, rotate(car.rot, [m[0], drop, m[2]]))
      const q = world.project(hub[0], hub[2]), kind = world.surface(hub[0], hub[2], q)
      const rough = kind === 'road' ? 0.008 : kind === 'verge' ? 0.03 : 0.055
      const h = (x: number, z: number) => world.height(x, z) + noise(x * 0.5, z * 0.5) * rough
      const g = h(hub[0], hub[2]), e = 0.25
      const n = unit([(g - h(hub[0] + e, hub[2])) / e, 1, (g - h(hub[0], hub[2] + e)) / e])
      const away = Math.max(0.3, dot(up, n)), c = up[1] > 0 ? (radius - (hub[1] - g) * n[1]) / away : 0
      w.surface = kind
      w.x = hub[0]; w.y = g; w.z = hub[2]
      w.contact = c > 0
      const old = w.compression
      w.compression = clamp(c, 0, CAR.travel + 0.06)
      return { n, c, a, lost, radius, kind, r: sub(add(hub, up, -radius + Math.min(c, CAR.travel)), car.pos), old }
    })
    let grounded = 0
    contacts.forEach((c, i) => {
      const w = wheels[i]
      w.load = 0
      if (c.c <= 0) return
      grounded++
      const v = add(car.vel, cross(car.spin, c.r)), rate = -dot(v, c.n), soft = 0.45 + 0.55 * health[wheelOf(i)]
      let f = CAR.spring[c.a] * soft * c.c + knee(rate) * (rate > 0 ? CAR.bump : CAR.rebound)[c.a] * soft + CAR.roll[c.a] * (Math.min(c.c, 0.3) - Math.max(0, Math.min(0.3, contacts[i ^ 1].c)))
      if (c.c > CAR.travel) {
        f += CAR.stop * (c.c - CAR.travel) + 5000 * Math.max(0, rate)
        car.pos = add(car.pos, c.n, Math.max(0, c.c - CAR.travel - 0.05) * 0.2)
        if (rate > 3.6 && c.old <= CAR.travel) {
          hit({ kind: 'landing', at: [WHEELS[i][0], -0.35, WHEELS[i][2]], dir: [0, 1, 0], force: rate * 0.85 })
          // Landing with the power on shocks the transmission.
          hurt('gearbox', (rate - 3.6) * 0.006 * input.throttle)
        }
      }
      w.load = clamp(f, 0, 60000)
      apply([c.n[0] * w.load, c.n[1] * w.load, c.n[2] * w.load], c.r)
    })
    car.airborne = grounded ? 0 : car.airborne + dt

    // Engine
    const running = engine.on && health.engine > 0
    const cut = engine.rpm > CAR.limit || car.shifting > 0
    // The automatic gearbox reverses with the brake pedal.
    const reverse = car.gear === -1, swap = reverse && input.gear === undefined
    const pedal = swap && !car.held ? input.brake : input.throttle, brake = swap ? input.throttle : input.brake
    const misfire = health.engine < 0.5 && noise(rest + car.pos[0] * 0.7 + engine.rpm * 0.002, 3) > health.engine * 1.6 ? 0.2 : 1
    const spool = running ? pedal * clamp((engine.rpm - 2300) / 2300, 0, 1) * (0.25 + 0.75 * health.turbo) * (health.turbo > 0 ? 1 : 0) : 0
    engine.boost += (spool - engine.boost) * (1 - Math.exp(-dt / (spool > engine.boost ? 0.38 : 0.16)))
    engine.load = running && !cut ? pedal : 0
    let make = 0
    if (running) {
      make = cut ? 0 : torque(engine.rpm, engine.boost) * pedal * (0.4 + 0.6 * health.engine) * misfire
      if (engine.rpm < CAR.idle) make = Math.max(make, (CAR.idle - engine.rpm) * 0.35 + 25)
    }
    const heat = running ? (engine.rpm / 7000) * (0.35 + 0.65 * pedal) : 0
    const cool = (0.35 + 0.65 * clamp(speed / 22, 0, 1)) * health.cooling
    engine.temp += (heat * 1.35 - cool * ((engine.temp - 20) / 66) * 1.05 - (engine.temp - 20) * 0.0016) * dt * (season.id === 'winter' ? 0.9 : 1)
    engine.temp = Math.max(20, engine.temp)
    if (engine.temp > 125 && running) hurt('engine', (engine.temp - 125) * 0.0009 * dt)

    // Drivetrain. The solver finds speeds for the engine and the four wheels at once.
    shiftGears(input, forward, dt)
    const total = (reverse ? -CAR.reverse : CAR.gears[Math.max(0, car.gear - 1)]) * CAR.final
    const live = [0, 1, 2, 3].map(drive), count = live.filter(Boolean).length || 1
    const slipping = input.handbrake > 0.3
    const launch = clamp((engine.rpm - 1500) / 3200, 0, 1)
    const rolling = Math.abs(forward) > 5 || Math.abs(wheels[2].spin * total * 9.55) > 2600
    const bite = car.held || !car.gear || slipping || car.shifting > 0 || health.gearbox <= 0 || !running ? 0 : rolling ? 900 : 620 * launch * Math.min(1, pedal * 3)
    const grab = bite * (1 - clamp(((input.clutch ?? 0) - 0.15) / 0.6, 0, 1))
    const couplings: Coupling[] = [{ g: [1, ...live.map((l) => (l ? -total / count : 0))], k: 45, cap: grab }]
    if (!slipping && live[0] && live[1] && live[2] && live[3]) couplings.push({ g: [0, -0.5, -0.5, 0.5, 0.5], k: 500, cap: 1700 })
    if (live[2] && live[3]) couplings.push({ g: [0, 0, 0, -1, 1], k: 260, cap: 420 })
    if (live[0] && live[1]) couplings.push({ g: [0, -1, 1, 0, 0], k: 60, cap: 90 })
    const stop = [0, 1, 2, 3].map((i) => (health[wheelOf(i)] <= 0 ? 0 : CAR.brakes[i >> 1] * brake + (i > 1 ? CAR.handbrake * Math.max(input.handbrake, car.held ? 1 : 0) : car.held ? 2000 : 0)))
    stop.forEach((cap, i) => cap > 1 && couplings.push({ g: [0, 1, 2, 3, 4].map((j) => (j === i + 1 ? 1 : 0)), k: 900, cap }))

    // Tires
    const push5 = [make - (running ? 14 + engine.rpm * 0.0062 : 60), 0, 0, 0, 0], grip5 = [0, 0, 0, 0, 0]
    const inertia = [CAR.engineInertia, 1, 1, 1, 1].map((v, i) => (i ? CAR.wheelInertia : v))
    const tires = contacts.map((c, i) => {
      const w = wheels[i]
      w.slide = 0
      const toe = car.bent * (i < 2 ? 1 : 0) + (1 - health[wheelOf(i)]) * (i % 2 ? -0.05 : 0.05)
      w.turn = i < 2 ? car.steer + toe : toe * 0.6
      if (w.load <= 0) return
      const flat = health[tireOf(i)] <= 0
      const aimAt = add([ahead[0] * Math.cos(w.turn), ahead[1] * Math.cos(w.turn), ahead[2] * Math.cos(w.turn)], right, Math.sin(w.turn))
      const f = unit(add(aimAt, c.n, -dot(aimAt, c.n))), l = cross(f, c.n)
      const v = add(car.vel, cross(car.spin, c.r)), vf = dot(v, f), vl = dot(v, l), base = Math.max(Math.abs(vf), 2.5)
      const road = c.kind === 'road', grade = season.grip[road ? 'road' : c.kind === 'forest' ? 'forest' : 'verge']
      const mu = (c.kind === 'water' ? 0.25 : grade) * (flat ? 0.55 : 1) * (c.lost ? 0.6 : 1) * (1 - 0.07 * clamp(w.load / 3000 - 1, -1, 3))
      const peakF = 0.13 * season.slip * (road ? 1 : 1.4), peakL = 0.19 * season.slip * (road ? 1 : 1.3)
      const sf = c.lost ? -Math.sign(vf) * 0.2 : (w.spin * c.radius - vf) / base, sl = -vl / base
      const rho = Math.hypot(sf / peakF, sl / peakL)
      // Rises to a peak, then falls a little. On loose ground a sliding tire also digs, so it holds on.
      const curve = Math.sin(1.42 * Math.atan(1.75 * rho)), hold = (mu * w.load * curve) / Math.max(rho, 1e-3)
      const kf = hold / peakF / base
      // Wheels that share the drivetrain need this slope for a stable solution.
      grip5[i + 1] = c.lost ? 0 : kf * c.radius * c.radius
      push5[i + 1] = c.lost ? 0 : kf * vf * c.radius
      w.slide = Math.hypot(w.spin * c.radius - vf, vl)
      return { f, l, vf, vl, kf, side: (hold * sl) / peakL, sf, mu, flat, c }
    })
    const before = [flywheel, ...wheels.map((w) => w.spin)]
    const after = solve(before, inertia, push5, grip5, couplings, dt)
    flywheel = clamp(after[0], 0, 1100)
    engine.rpm += ((flywheel * 30) / Math.PI - engine.rpm) * Math.min(1, dt * 60)
    tires.forEach((t, i) => {
      const w = wheels[i]
      w.spin = health[wheelOf(i)] <= 0 ? 0 : after[i + 1]
      if (!t) return
      const { c } = t
      const long = c.lost ? -Math.sign(t.vf) * t.mu * w.load * Math.min(1, Math.abs(t.vf)) : clamp(t.kf * (w.spin * c.radius - t.vf), -t.mu * w.load, t.mu * w.load)
      const speedHere = Math.hypot(t.vf, t.vl), sink = c.kind === 'road' ? 0.014 : c.kind === 'water' ? 0.9 : season.soft * (c.kind === 'forest' ? 1.25 : 1)
      const resist = -(sink + (t.flat ? 0.07 : 0)) * w.load * Math.min(1, speedHere / 2) / Math.max(speedHere, 0.1)
      const ff = long + resist * t.vf, fl = t.side + resist * t.vl
      // Tire forces act a little above the ground, which stands in for the suspension's roll center.
      const r = add(c.r, up, 0.09)
      apply([t.f[0] * ff + t.l[0] * fl, t.f[1] * ff + t.l[1] * fl, t.f[2] * ff + t.l[2] * fl], r)
      if (t.flat && speedHere > 3 && c.kind === 'road') hurt(wheelOf(i), 0.0025 * dt * (speedHere / 20)) // Running on the rim
    })

    // Air
    const wind = -CAR.drag * speed
    apply([car.vel[0] * wind, car.vel[1] * wind, car.vel[2] * wind], [0, 0, 0])
    const press = -CAR.lift * forward * forward
    apply([up[0] * press, up[1] * press, up[2] * press], rotate(car.rot, [0, 0, 0.35]))

    // Move
    car.vel = add(car.vel, force, dt / CAR.mass)
    const local = back(car.rot, twist), spinLocal = back(car.rot, car.spin), I = CAR.inertia
    const gyro = cross(spinLocal, [spinLocal[0] * I[0], spinLocal[1] * I[1], spinLocal[2] * I[2]])
    car.spin = rotate(car.rot, [0, 1, 2].map((k) => (spinLocal[k] + ((local[k] - gyro[k]) * dt) / I[k]) * (1 - 0.12 * dt)) as V3)
    car.pos = add(car.pos, car.vel, dt)
    const [x, y, z, w] = car.rot, [a, b, c] = [car.spin[0] * dt * 0.5, car.spin[1] * dt * 0.5, car.spin[2] * dt * 0.5]
    const r: Quat = [x + a * w + b * z - c * y, y + b * w + c * x - a * z, z + c * w + a * y - b * x, w - a * x - b * y - c * z]
    const len = Math.hypot(...r)
    car.rot = [r[0] / len, r[1] / len, r[2] / len, r[3] / len]

    // The body against the ground, trees, rocks, and houses
    for (const h of HULL) {
      const point = add(car.pos, rotate(car.rot, h)), g = world.height(point[0], point[2])
      if (point[1] > g) continue
      const e = 0.3, n = unit([(g - world.height(point[0] + e, point[2])) / e, 1, (g - world.height(point[0], point[2] + e)) / e])
      const snowy = season.snow > 0 && world.surface(point[0], point[2]) !== 'road'
      const f = collide(point, n, (g - point[1]) * n[1], snowy ? 0.25 : 0.45, 0.05, snowy ? 0.4 : 1)
      if (f > 0.7) hit({ kind: 'ground', at: h, dir: back(car.rot, n), force: f * (snowy ? 0.5 : 1) })
    }
    solids()
    // An engine under water stops.
    if (world.surface(car.pos[0], car.pos[2]) === 'water' && car.pos[1] < world.ground(car.pos[0], car.pos[2]) + 0.1) hurt('engine', dt * 0.5)
    if (car.held && speed < 1) { car.vel = [0, Math.min(0, car.vel[1]), 0]; car.spin = [car.spin[0], 0, car.spin[2]] }
  }

  let left = 0
  /** Runs the simulation for `dt` seconds. */
  function step(input: Input, dt: number) {
    left = Math.min(left + dt, 0.1)
    while (left >= STEP) {
      tick(input, STEP)
      left -= STEP
    }
  }
  return car
}
export type Car = ReturnType<typeof createCar>
