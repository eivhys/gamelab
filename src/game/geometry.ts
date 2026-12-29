import { CFG, MONSTERS } from './config'
import type { Boss, Game, HitPart, Mob, Vec, Zone } from './types'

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
  if (z.shape === 'ring') return dist(p, z.at) >= z.inner && dist(p, z.at) <= z.r
  if (z.shape === 'many') return z.zones.some((one) => inZone(p, one))
  const length = dist(z.from, z.to)
  const a = angleTo(z.from, z.to)
  const dx = p.x - z.from.x
  const dz = p.z - z.from.z
  const along = dx * Math.sin(a) + dz * Math.cos(a)
  const across = dx * Math.cos(a) - dz * Math.sin(a)
  return along >= 0 && along <= length && Math.abs(across) <= z.w / 2
}

/** Which part a hunter standing at `from` hits. */
export function partAt(boss: Boss, from: Vec): HitPart {
  const a = turn(angleTo(boss.pos, from), boss.angle)
  if (boss.weakHp > 0 && a < -Math.PI / 4 && a > (-3 * Math.PI) / 4) return 'weak'
  const part = Math.abs(a) <= Math.PI / 4 ? 'horn' : Math.abs(a) >= (3 * Math.PI) / 4 ? 'tail' : 'shell'
  // A severed tail is gone. A broken horn or shell still leaves a spot to hit.
  return part === 'tail' && boss.parts.tail <= 0 ? 'body' : part
}

type Body = Pick<Boss, 'kind' | 'pos' | 'angle'>
/** The side a toppled boss falls toward. */
const fallen = (boss: Body, side: number) => ahead(boss.pos, boss.angle - Math.PI / 2, side)

/** The point on the tail closest to `from`. `down` means the boss lies on its side. */
export function tailPoint(boss: Body, from: Vec, down = false): Vec {
  const base = down ? fallen(boss, MONSTERS[boss.kind].lying.tail) : boss.pos
  const back = boss.angle + Math.PI
  const along = (from.x - base.x) * Math.sin(back) + (from.z - base.z) * Math.cos(back)
  return ahead(base, back, Math.min(CFG.tail.to, Math.max(CFG.tail.from, along)))
}

/** How far along a fallen body, from its feet (0) to its head (1), the point closest to `from` is. A standing boss is all feet. */
function along(boss: Body, from: Vec, down: boolean): { at: Vec; t: number } {
  if (!down) return { at: boss.pos, t: 0 }
  const [side, forward] = MONSTERS[boss.kind].lying.head
  const head = ahead(fallen(boss, side), boss.angle, forward)
  const [x, z] = [head.x - boss.pos.x, head.z - boss.pos.z]
  const t = Math.min(1, Math.max(0, ((from.x - boss.pos.x) * x + (from.z - boss.pos.z) * z) / (x * x + z * z)))
  return { at: { x: boss.pos.x + x * t, z: boss.pos.z + z * t }, t }
}
/** The point on the body closest to `from`. */
export const bodyPoint = (boss: Body, from: Vec, down = false): Vec => along(boss, from, down).at

/** Whether a weapon reaches the body. Reach is measured to the boss's center, and its head is thinner than its body. */
export function bodyInReach(boss: Body, from: Vec, reach: number, down = false): boolean {
  const { at, t } = along(boss, from, down)
  return dist(from, at) <= reach - t * (CFG.bossBody - CFG.headR)
}

/** Whether a weapon reaches the tail. Reach is measured to the boss's center, so trade its body for the tail's thickness. */
export const tailInReach = (boss: Boss, from: Vec, reach: number, down = false) =>
  boss.parts.tail > 0 && dist(from, tailPoint(boss, from, down)) <= reach - CFG.bossBody + CFG.tail.r

/** What a swing hits: the body or the tail, whichever is closer to the aim, or null for a miss. */
export function struck(boss: Boss, from: Vec, aim: number, reach: number, spread: number, down = false): HitPart | null {
  if (boss.under !== null) return null
  const off = (at: Vec) => Math.abs(turn(angleTo(from, at), aim))
  const { at, t } = along(boss, from, down)
  const body = bodyInReach(boss, from, reach, down) ? off(at) : Infinity
  const tail = tailInReach(boss, from, reach, down) ? off(tailPoint(boss, from, down)) : Infinity
  if (Math.min(body, tail) > spread) return null
  if (tail < body) return 'tail'
  if (t < 0.6) return partAt(boss, from)
  // Up by the head, its back is on the far side of its face.
  return Math.abs(turn(angleTo(boss.pos, from), boss.angle)) > Math.PI / 2 ? 'shell' : 'horn'
}

/** Reach is measured to the boss's center, so trade its body for a crustling's. */
export const mobReach = (reach: number) => reach - CFG.bossBody + CFG.swarm.r

/** The crustlings a swing could hit, closest first. */
export const mobsInReach = (g: Game, from: Vec, aim: number, reach: number, spread: number): string[] =>
  Object.values(g.mobs)
    .filter((m) => g.time >= m.emergesAt && dist(from, m.pos) <= mobReach(reach) && Math.abs(turn(angleTo(from, m.pos), aim)) <= spread)
    .sort((a, b) => dist(from, a.pos) - dist(from, b.pos))
    .map((m) => m.id)

/** Where a touch player aims: the body, the tail, or a crustling, whichever is closest. */
export function autoAim(boss: Boss, from: Vec, mobs: Mob[] = [], down = false): Vec {
  const tail = tailPoint(boss, from, down)
  const { at, t } = along(boss, from, down)
  const spots = [{ at, r: CFG.bossBody - t * (CFG.bossBody - CFG.headR) }, ...(boss.parts.tail > 0 ? [{ at: tail, r: CFG.tail.r }] : []), ...mobs.map((m) => ({ at: m.pos, r: CFG.swarm.r }))]
  return spots.reduce((best, s) => (dist(from, s.at) - s.r < dist(from, best.at) - best.r ? s : best)).at
}
