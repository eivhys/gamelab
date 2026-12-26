import type { Boss, HitPart, Vec, Zone } from './types'

export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.z - b.z)
export const angleTo = (from: Vec, to: Vec) => Math.atan2(to.x - from.x, to.z - from.z)
/** Signed shortest turn from b to a, in -π..π. */
export const turn = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))
export const ahead = (from: Vec, angle: number, d: number): Vec => ({
  x: from.x + Math.sin(angle) * d,
  z: from.z + Math.cos(angle) * d,
})
export function clampToArena(p: Vec, radius: number): Vec {
  const d = Math.hypot(p.x, p.z)
  return d <= radius ? p : { x: (p.x / d) * radius, z: (p.z / d) * radius }
}

export function inZone(p: Vec, z: Zone): boolean {
  if (z.shape === 'circle') return dist(p, z.at) <= z.r
  if (z.shape === 'arc') return dist(p, z.at) <= z.r && Math.abs(turn(angleTo(z.at, p), z.angle)) <= z.half
  const length = dist(z.from, z.to)
  const a = angleTo(z.from, z.to)
  const dx = p.x - z.from.x
  const dz = p.z - z.from.z
  const along = dx * Math.sin(a) + dz * Math.cos(a)
  const across = dx * Math.cos(a) - dz * Math.sin(a)
  return along >= 0 && along <= length && Math.abs(across) <= z.w / 2
}

/** Which part a hunter standing at `from` hits. */
export function partAt(boss: Boss, from: Vec, rematch: boolean): HitPart {
  const a = turn(angleTo(boss.pos, from), boss.angle)
  if (rematch && boss.weakHp > 0 && a < -Math.PI / 4 && a > (-3 * Math.PI) / 4) return 'weak'
  const part = Math.abs(a) <= Math.PI / 4 ? 'horn' : Math.abs(a) >= (3 * Math.PI) / 4 ? 'tail' : 'shell'
  return boss.parts[part] > 0 ? part : 'body'
}
