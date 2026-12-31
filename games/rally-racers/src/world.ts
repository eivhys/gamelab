import type { Season } from './season'

/** Half the width of the driven road, in meters. */
export const ROAD = 3.1
/** The stage, in meters along the road data. */
export const START = 40
export const FINISH = 25040

export type Projection = {
  /** Meters along the road. */
  s: number
  /** Meters to the left of the center line. */
  d: number
  /** Index of the road point before this one, and how far to the next. */
  i: number
  t: number
}
export type Tree = { x: number; y: number; z: number; h: number; r: number; kind: 0 | 1 | 2; turn: number }
export type Rock = { x: number; y: number; z: number; r: number; turn: number }
export type House = { x: number; z: number; w: number; l: number; turn: number }
export type Cover = 0 | 1 | 2 | 3 | 4
export type Tile = { x: number; z: number; heights: Float32Array; covers: Uint8Array; trees: Tree[]; rocks: Rock[]; grid: Map<number, (Tree | Rock)[]> }

type Part = { type: string; shape: number[]; at: number }
type Head = { step: number; cell: number; tile: number; box: [number, number, number, number]; parts: Record<string, Part> }

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const hash = (x: number, z: number) => {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
/** Smooth noise between -1 and 1, about one bump per unit. */
export function noise(x: number, z: number) {
  const a = Math.floor(x), b = Math.floor(z), u = x - a, v = z - b
  const p = u * u * (3 - 2 * u), q = v * v * (3 - 2 * v)
  const top = hash(a, b) * (1 - p) + hash(a + 1, b) * p
  const low = hash(a, b + 1) * (1 - p) + hash(a + 1, b + 1) * p
  return (top * (1 - q) + low * q) * 2 - 1
}

const key = (a: number, b: number) => (a + 4096) * 8192 + b + 4096
const BUCKET = 8

export async function unpack(gz: ArrayBuffer) {
  return new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

/** The real road and land around Ouninpohja. x is east, y is up, and z is south, in meters. */
export function createWorld(raw: ArrayBuffer, season: Season) {
  const jsonSize = new DataView(raw).getUint32(0, true)
  const head: Head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, jsonSize)))
  const part = (name: string) => {
    const { type, shape, at } = head.parts[name]
    const size = shape.reduce((a, b) => a * b, 1), from = 4 + jsonSize + at
    return type === 'f4' ? new Float32Array(raw, from, size) : type === 'i2' ? new Int16Array(raw, from, size) : new Uint8Array(raw, from, size)
  }
  const { step, cell, tile: T, box } = head
  const SIZE = T * cell

  const road = part('road')
  const n = road.length / 4
  const rx = road.subarray(0, n), rz = road.subarray(n, 2 * n), ry = road.subarray(2 * n, 3 * n), bank = road.subarray(3 * n)
  /** Which road segments pass near each 8 m square. */
  const near = new Map<number, number[]>()
  for (let i = 0; i < n - 1; i++) {
    const a = Math.floor((rx[i] - 9) / BUCKET), b = Math.floor((rx[i] + 9) / BUCKET), c = Math.floor((rz[i] - 9) / BUCKET), d = Math.floor((rz[i] + 9) / BUCKET)
    for (let u = a; u <= b; u++) for (let v = c; v <= d; v++) {
      const k = key(u, v), list = near.get(k)
      if (list) list.push(i)
      else near.set(k, [i])
    }
  }

  function onSegment(x: number, z: number, i: number): Projection & { far: number } {
    const dx = rx[i + 1] - rx[i], dz = rz[i + 1] - rz[i], len = Math.hypot(dx, dz)
    const t = Math.min(1, Math.max(0, ((x - rx[i]) * dx + (z - rz[i]) * dz) / (len * len)))
    const ox = x - rx[i] - dx * t, oz = z - rz[i] - dz * t
    return { i, t, s: (i + t) * step, d: Math.hypot(ox, oz) * Math.sign(ox * dz - oz * dx), far: Math.hypot(ox, oz) }
  }
  /** The closest spot on the road, or undefined more than about 9 m away from it. */
  function project(x: number, z: number): Projection | undefined {
    const list = near.get(key(Math.floor(x / BUCKET), Math.floor(z / BUCKET)))
    let best: (Projection & { far: number }) | undefined
    if (list) for (const i of list) {
      const p = onSegment(x, z, i)
      if (!best || p.far < best.far) best = p
    }
    return best
  }
  /** The closest spot on the road from anywhere, searching around `s` first. */
  function locate(x: number, z: number, s: number): Projection {
    const at = Math.round(s / step)
    let best = onSegment(x, z, Math.min(n - 2, Math.max(0, at)))
    for (let i = Math.max(0, at - 60); i < Math.min(n - 1, at + 60); i++) {
      const p = onSegment(x, z, i)
      if (p.far < best.far) best = p
    }
    return best
  }
  /** The center line at `s`, its height, and its unit direction of travel. */
  function at(s: number) {
    const f = Math.min(n - 1.001, Math.max(0, s / step)), i = Math.floor(f), t = f - i
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 2)
    const dx = rx[b] - rx[a], dz = rz[b] - rz[a], len = Math.hypot(dx, dz)
    return { x: rx[i] + (rx[i + 1] - rx[i]) * t, y: ry[i] + (ry[i + 1] - ry[i]) * t, z: rz[i] + (rz[i + 1] - rz[i]) * t, dx: dx / len, dz: dz / len, bank: bank[i] }
  }

  const tileList = part('tiles'), deltas = part('heights'), covers = part('covers') as Uint8Array
  const index = new Map<number, number>()
  for (let i = 0; i < tileList.length / 2; i++) index.set(key(tileList[2 * i], tileList[2 * i + 1]), i)

  const [farRows, farCols] = head.parts.far.shape
  const far = new Float32Array(farRows * farCols)
  {
    const d = part('far')
    for (let r = 0; r < farRows; r++) for (let c = 0, sum = 0; c < farCols; c++) far[r * farCols + c] = (sum += d[r * farCols + c]) / 10
  }
  function farHeight(x: number, z: number) {
    const u = Math.min(farCols - 1.001, Math.max(0, (x - box[0]) / 32 - 0.5)), v = Math.min(farRows - 1.001, Math.max(0, (z - box[1]) / 32 - 0.5))
    const c = Math.floor(u), r = Math.floor(v), p = u - c, q = v - r, i = r * farCols + c
    return (far[i] * (1 - p) + far[i + 1] * p) * (1 - q) + (far[i + farCols] * (1 - p) + far[i + farCols + 1] * p) * q
  }

  const kinds = part('kinds') as Uint8Array
  const [rows, cols] = head.parts.kinds.shape
  const wood = part('wood') as Uint8Array
  /** Forest at a spot: volume of pine, spruce, and birch (in 20 cubic meters per hectare), and tree height in meters. */
  function forest(x: number, z: number) {
    const c = Math.floor((x - box[0]) / 16), r = Math.floor((z - box[1]) / 16)
    const sum = [0, 0, 0, 0]
    if (c < 1 || r < 1 || c >= cols - 1 || r >= rows - 1) return { pine: 0, spruce: 0, birch: 0, top: 0, kind: 0 }
    const i = r * cols + c
    let used = 0
    const add = (j: number) => {
      const a = wood[j], b = wood[j + rows * cols]
      if ((b & 15) < 1) return
      sum[0] += a >> 4; sum[1] += a & 15; sum[2] += b >> 4; sum[3] += (b & 15) * 2
      used++
    }
    add(i)
    // The survey leaves out squares that a road crosses, although trees grow right beside it.
    if (!used) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) add(i + a * cols + b)
    const k = used || 1
    return { pine: sum[0] / k, spruce: sum[1] / k, birch: sum[2] / k, top: sum[3] / k, kind: kinds[i] }
  }

  const raw_houses = part('houses')
  const houses: House[] = []
  for (let i = 0; i < raw_houses.length; i += 5) houses.push({ x: raw_houses[i], z: raw_houses[i + 1], l: raw_houses[i + 2], w: raw_houses[i + 3], turn: raw_houses[i + 4] })

  const tiles = new Map<number, Tile>()
  /** The 128 m square of land that holds this spot, or undefined away from the road. */
  function tile(x: number, z: number): Tile | undefined {
    const tx = Math.floor(x / SIZE), tz = Math.floor(z / SIZE), k = key(tx, tz)
    const done = tiles.get(k)
    if (done) return done
    const at = index.get(k)
    if (at === undefined) return
    const W = T + 1, heights = new Float32Array(W * W)
    for (let r = 0; r < W; r++) for (let c = 0, sum = 0; c < W; c++) {
      sum += deltas[at * W * W + r * W + c]
      heights[r * W + c] = sum / 50 + (r ? heights[(r - 1) * W + c] : 0)
    }
    const t: Tile = { x: tx * SIZE, z: tz * SIZE, heights, covers: covers.subarray(at * T * T, (at + 1) * T * T), trees: [], rocks: [], grid: new Map() }
    tiles.set(k, t)
    plant(t, random(k))
    return t
  }

  function plant(t: Tile, rand: () => number) {
    const put = (o: Tree | Rock) => {
      const k = Math.floor((o.x - t.x) / BUCKET) * 64 + Math.floor((o.z - t.z) / BUCKET), list = t.grid.get(k)
      if (list) list.push(o)
      else t.grid.set(k, [o])
    }
    for (let a = 0; a < SIZE; a += 16) for (let b = 0; b < SIZE; b += 16) {
      const f = forest(t.x + a + 8, t.z + b + 8)
      const total = f.pine + f.spruce + f.birch
      const open = total < 0.3 || f.top < 1.5
      const each = 0.00004 * f.top ** 3 // Cubic meters in one tree.
      const count = open ? 1 : Math.min(17, Math.max(3, Math.round((total * 20 * 0.0256) / each)))
      for (let i = 0; i < count; i++) {
        const x = t.x + a + rand() * 16, z = t.z + b + rand() * 16, pick = rand() * total, size = 0.62 + rand() * 0.5, turn = rand() * 7, stray = rand()
        if (coverAt(x, z)) continue
        const p = project(x, z)
        if (p && Math.abs(p.d) < 5.9 + stray * 1.3) continue
        if (houses.some((o) => Math.hypot(o.x - x, o.z - z) < Math.max(o.l, o.w) * 0.6 + 2)) continue
        const kind = open ? 2 : pick < f.pine ? 0 : pick < f.pine + f.spruce ? 1 : 2
        const h = open ? 2 + stray * 4 : Math.max(2.5, f.top * size)
        const tree: Tree = { x, y: ground(x, z), z, h, r: 0.02 + h * 0.0085, kind, turn }
        t.trees.push(tree)
        put(tree)
      }
      if (rand() < 0.12) {
        const x = t.x + a + rand() * 16, z = t.z + b + rand() * 16, r = 0.25 + rand() ** 2 * 0.9, turn = rand() * 7
        const p = project(x, z)
        if (coverAt(x, z) || (p && Math.abs(p.d) < 5.4 + r)) continue
        const rock: Rock = { x, y: ground(x, z), z, r, turn }
        t.rocks.push(rock)
        put(rock)
      }
    }
  }

  function coverAt(x: number, z: number): Cover {
    const t = tile(x, z)
    if (!t) return 0
    return t.covers[Math.min(T - 1, Math.floor((z - t.z) / cell)) * T + Math.min(T - 1, Math.floor((x - t.x) / cell))] as Cover
  }
  /** The surveyed ground, without the road. */
  function ground(x: number, z: number) {
    const t = tile(x, z)
    if (!t) return farHeight(x, z)
    const u = (x - t.x) / cell, v = (z - t.z) / cell, c = Math.min(T - 1, Math.floor(u)), r = Math.min(T - 1, Math.floor(v)), p = u - c, q = v - r, i = r * (T + 1) + c
    return (t.heights[i] * (1 - p) + t.heights[i + 1] * p) * (1 - q) + (t.heights[i + T + 1] * (1 - p) + t.heights[i + T + 2] * p) * q
  }
  /** The surface a wheel meets. */
  function height(x: number, z: number, p = project(x, z)) {
    let g = ground(x, z)
    if (season.snow === 0 && coverAt(x, z) === 2) g -= 1.4 // A lake bed. In winter the ice carries a car.
    if (!p) return g
    const a = Math.abs(p.d)
    if (a < 6.5) {
      const i = p.i, mid = ry[i] + (ry[i + 1] - ry[i]) * p.t, tilt = bank[i] + (bank[i + 1] - bank[i]) * p.t
      const top = mid + tilt * Math.max(-4, Math.min(4, p.d)) - 0.005 * Math.min(16, p.d * p.d)
      const k = smooth(ROAD + 0.3, 6.5, a)
      g = top * (1 - k) + g * k
    }
    if (season.snow && a > 3.2 && a < 6.2) g += season.snow * smooth(3.3, 4.3, a) * (1 - smooth(4.7, 6.1, a)) * (0.85 + 0.3 * noise(p.s * 0.25, p.d))
    return g
  }
  /** What a wheel stands on. */
  function surface(x: number, z: number, p = project(x, z)): 'road' | 'verge' | 'forest' | 'water' {
    if (p && Math.abs(p.d) < ROAD + 0.25) return 'road'
    const c = coverAt(x, z)
    if (c === 2 && !(p && Math.abs(p.d) < 6)) return season.snow ? 'verge' : 'water'
    return c === 4 ? 'road' : c || (p && Math.abs(p.d) < 6) ? 'verge' : 'forest'
  }
  /** Trees and rocks within about `r` meters. */
  function solids(x: number, z: number, r: number) {
    const out: (Tree | Rock)[] = []
    for (let u = Math.floor((x - r) / BUCKET); u <= Math.floor((x + r) / BUCKET); u++) for (let v = Math.floor((z - r) / BUCKET); v <= Math.floor((z + r) / BUCKET); v++) {
      const t = tile(u * BUCKET + 1, v * BUCKET + 1)
      const list = t?.grid.get(Math.floor((u * BUCKET + 1 - t.x) / BUCKET) * 64 + Math.floor((v * BUCKET + 1 - t.z) / BUCKET))
      if (list) out.push(...list)
    }
    return out
  }
  /** Knocks down a tree. */
  function fell(o: Tree | Rock) {
    const t = tile(o.x, o.z)!
    for (const list of t.grid.values()) {
      const i = list.indexOf(o)
      if (i >= 0) list.splice(i, 1)
    }
    const i = t.trees.indexOf(o as Tree)
    if (i >= 0) t.trees.splice(i, 1)
  }

  const hasTile = (x: number, z: number) => index.has(key(Math.floor(x / SIZE), Math.floor(z / SIZE)))

  return { season, step, hasTile, points: n, length: (n - 1) * step, rx, ry, rz, SIZE, T, cell, box, far, farRows, farCols, houses, project, locate, at, tile, ground, farHeight, height, coverAt, surface, forest, solids, fell }
}
export type World = ReturnType<typeof createWorld>
