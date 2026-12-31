import type { Car, Input } from '../src/car'
import type { World } from '../src/world'

/** A careful driver. `pace` is the share of the road's grip it dares to use. */
export function createDriver(world: World, pace: number) {
  const n = world.points, limit = new Float32Array(n).fill(52), k = new Float32Array(n)
  const g = 9.81 * world.season.grip.road * pace
  /** Curvature: 1 / the corner's radius. */
  const turn = (i: number) => {
    const a = world.at((i - 3) * world.step), b = world.at((i + 3) * world.step)
    return (a.dx * b.dz - a.dz * b.dx) / (6 * world.step)
  }
  for (let i = 0; i < n; i++) {
    k[i] = turn(i)
    limit[i] = Math.min(limit[i], Math.sqrt(g / Math.max(Math.abs(k[i]), 1e-4)))
  }
  for (let i = 5; i < n - 5; i++) {
    // Don't fly toward a corner.
    const crest = (world.ry[i + 4] - 2 * world.ry[i] + world.ry[i - 4]) / (4 * world.step) ** 2
    let bend = 0
    for (let j = i; j < Math.min(n, i + 45); j++) bend = Math.max(bend, Math.abs(k[j]))
    if (crest < -1e-4) limit[i] = Math.min(limit[i], Math.sqrt((9.81 * (bend > 1 / 300 ? 0.55 : 1.15)) / -crest))
  }
  for (let i = n - 2; i >= 0; i--) limit[i] = Math.min(limit[i], Math.sqrt(limit[i + 1] ** 2 + 2 * g * 0.6 * world.step))
  return (car: Car): Input => {
    const v = car.speed(), look = world.at(car.s + 5 + v * 0.55), f = car.forward()
    const dx = look.x - car.pos[0], dz = look.z - car.pos[2], angle = Math.atan2(f[0] * dz - f[2] * dx, f[0] * dx + f[2] * dz)
    const want = limit[Math.min(n - 1, Math.floor((car.s + v * 0.12) / world.step))]
    const lock = 0.58 / (1 + (v / 17) ** 1.5) + 0.07
    return { steer: Math.max(-1, Math.min(1, (angle * 1.5) / lock)), throttle: v < want ? Math.min(1, (want - v) * 0.6) : 0, brake: v > want + 0.8 ? Math.min(1, (v - want) * 0.25) : 0, handbrake: 0 }
  }
}
