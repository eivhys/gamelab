import * as THREE from 'three'
import { toCreasedNormals, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CAR, type Car, type Hit } from '../car'
import { noise } from '../world'
import type { Look } from './look'

/**
 * The Sport Quattro, 4.16 m long, built in code. Measurements are in meters from the ground, with z = 0 at the center of
 * mass and the nose at negative z.
 */
const NOSE = -1.86, TAIL = 2.22, FRONT = -CAR.front, REAR = CAR.rear, ARCH = 0.375, AXLE = CAR.radius

type Key = [number, number]
const curve = (keys: Key[]) => (x: number) => {
  if (x <= keys[0][0]) return keys[0][1]
  for (let i = 1; i < keys.length; i++) if (x <= keys[i][0]) {
    const [a, p] = keys[i - 1], [b, q] = keys[i]
    return p + ((q - p) * (x - a)) / (b - a)
  }
  return keys[keys.length - 1][1]
}
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** Height of the middle of the car: hood, windshield, roof, rear window, trunk. Rounded over a few centimeters. */
const line = curve([[NOSE, 0.79], [-1.79, 0.822], [-1.3, 0.882], [-0.76, 0.938], [-0.68, 0.95], [-0.1, 1.3], [0.04, 1.33], [0.4, 1.345], [0.82, 1.322], [0.96, 1.29], [1.5, 1.01], [1.6, 0.99], [2.1, 0.982], [TAIL, 0.962]])
const top = (z: number) => (line(z - 0.045) + line(z - 0.022) + line(z) * 2 + line(z + 0.022) + line(z + 0.045)) / 6
/** Seen from above, the nose and the tail are bowed, and the rear leans forward. Everything on the outside follows. */
function bow(x: number, y: number, z: number): number {
  const f = Math.max(0, (-z - 1.15) / 0.71), b = Math.max(0, (z - 1.55) / 0.67), w = Math.min(1.1, Math.abs(x) / 0.86)
  return z + f * f * (0.035 * w * w + 0.13 * w ** 7) - b * b * (0.03 * w * w + 0.12 * w ** 7) - b * Math.max(0, y - 0.62) * 0.16
}
const narrow = curve([[NOSE, 0.9], [-1.72, 0.955], [-1.4, 0.985], [-1, 1], [1.7, 1], [2.05, 0.975], [TAIL, 0.94]])
const SCREEN: Key = [-0.66, -0.12], BACK: Key = [0.95, 1.52], DOOR: Key = [-0.5, 0.52], HOOD: Key = [-1.8, -0.7], TRUNK: Key = [1.58, 2.16]

/** Half of the car's cross section at `z`, from the floor to the middle of the roof. */
function section(z: number): [number, number][] {
  const t = top(z), k = narrow(z), cab = Math.min(1, Math.max(0, (t - 0.96) / 0.34)), crown = 0.03
  const rail = t - crown, belt = Math.min(0.912, t - 0.03), hw = 0.765 - 0.19 * cab
  const base = Math.min(0.932, rail)
  // The boxy arches that gave the first quattro its look.
  const arch = (y: number) => {
    let f = 0
    for (const c of [FRONT, REAR]) f = Math.max(f, step(0.58, 0.47, Math.abs(z - c)))
    return f * step(0.78, 0.7, y) * step(0.18, 0.3, y) * 0.07
  }
  const side = (x: number, y: number): [number, number] => [(x + arch(y)) * k, y]
  const low = 0.21 + step(1.6, TAIL, z) * 0.22 + step(-1.5, NOSE, z) * 0.06
  return [
    side(0.77, low), side(0.815, low + 0.07), side(0.835, 0.43), side(0.85, Math.min(0.6, belt - 0.12)), side(0.84, Math.min(0.75, belt - 0.07)), side(0.815, belt - 0.02),
    [0.775 * k, belt], [(0.755 - 0.015 * cab) * k, base], [(hw + 0.03 * cab) * k, base + (rail - base) * 0.86], [hw * k, rail], [hw * 0.62 * k, t - crown * 0.35], [0, t],
  ]
}
const FINE = [2, 2, 3, 3, 3, 2, 2, 4, 2, 3, 3] // Pieces between the points above
const BELT = 6, SILL = 7, HEAD = 8, RAIL = 9

const range = (a: number, b: number, size: number) => { const n = Math.max(1, Math.round((b - a) / size)); return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / n) }

type Zone = 'body' | 'hood' | 'trunk' | 'doorL' | 'doorR' | 'screen' | 'back' | 'windowL' | 'windowR'

function shell() {
  const cuts = [NOSE, HOOD[0], HOOD[1], SCREEN[0], DOOR[0], SCREEN[1], DOOR[1], BACK[0], BACK[1], TRUNK[0], TRUNK[1], TAIL, -0.36, 0.44, 0.6, 1.2].sort((a, b) => a - b)
  const zs = [...cuts.slice(1).flatMap((b, i) => range(cuts[i], b, 0.045)), TAIL]
  const zones = new Map<Zone, number[]>()
  const rows = zs.map((z) => {
    const keys = section(z), out: { x: number; y: number; u: number }[] = []
    keys.slice(1).forEach((b, i) => { for (let j = 0; j < FINE[i]; j++) { const t = j / FINE[i]; out.push({ x: keys[i][0] + (b[0] - keys[i][0]) * t, y: keys[i][1] + (b[1] - keys[i][1]) * t, u: i + t }) } })
    out.push({ x: 0, y: keys[11][1], u: 11 })
    // Pressed steel has no sharp corners.
    for (let k = 0; k < 2; k++) { const old = out.map((o) => ({ ...o })); for (let i = 1; i < out.length - 1; i++) { out[i].x = (old[i - 1].x + old[i].x * 2 + old[i + 1].x) / 4; out[i].y = (old[i - 1].y + old[i].y * 2 + old[i + 1].y) / 4 } }
    return out
  })
  const place = (r: number, c: number): [number, number, number, boolean] => {
    const { x, y, u } = rows[r][c], z = zs[r]
    if (u <= BELT) for (const a of [FRONT, REAR]) {
      const dy = y - AXLE, dz = z - a, d = Math.hypot(dy, dz)
      if (d < ARCH) return d < 1e-3 ? [x, y, z, true] : [x, AXLE + (dy / d) * ARCH, a + (dz / d) * ARCH, true]
    }
    return [x, y, z, false]
  }
  for (let r = 0; r < zs.length - 1; r++) for (let c = 0; c < rows[0].length - 1; c++) {
    const z = (zs[r] + zs[r + 1]) / 2, u = (rows[r][c].u + rows[r][c + 1].u) / 2
    const quad = [place(r, c), place(r + 1, c), place(r + 1, c + 1), place(r, c + 1)]
    if (quad.every((p) => p[3])) continue
    const inside = ([a, b]: Key) => z > a && z < b
    for (const s of [1, -1]) {
      let zone: Zone = 'body'
      if (u > BELT && inside(HOOD)) zone = 'hood'
      else if (u > BELT && inside(TRUNK)) zone = 'trunk'
      else if (u > RAIL && inside(SCREEN)) zone = 'screen'
      else if (u > RAIL && inside(BACK)) zone = 'back'
      else if (u > SILL && u < HEAD && ((z > -0.36 && z < 0.44) || (z > 0.6 && z < 1.2))) zone = s > 0 ? 'windowR' : 'windowL'
      else if (u > 1 && u < SILL && inside(DOOR)) zone = s > 0 ? 'doorR' : 'doorL'
      const list = zones.get(zone) ?? []
      zones.set(zone, list)
      const v = quad.map(([x, y, w]) => [x * s, y, bow(x, y, w)])
      for (const i of s > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) list.push(...v[i])
    }
  }
  // Close the nose and the tail.
  for (const [r, s] of [[0, 1], [zs.length - 1, -1]]) {
    const row = rows[r], list = zones.get('body')!, z = zs[r]
    for (let c = 0; c < row.length - 1; c++) {
      const { x: a, y: b } = row[c], { x: e, y: f } = row[c + 1]
      // In columns, so that the cap can bow
      const N = 14
      for (let k = 0; k < N; k++) {
        const g = (k / N) * 2 - 1, h = ((k + 1) / N) * 2 - 1, quad = [[a * h, b], [a * g, b], [e * g, f], [e * h, f]].map(([x, y]) => [x, y, bow(x, y, z)])
        for (const i of s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) list.push(...quad[i])
      }
    }
  }
  return zones
}

/** Moves a panel's edge in by a few millimeters and folds it under, which leaves a real gap between panels. */
function fold(pos: number[]) {
  const id = (i: number) => `${pos[i * 3].toFixed(4)},${pos[i * 3 + 1].toFixed(4)},${pos[i * 3 + 2].toFixed(4)}`
  const edges = new Map<string, [number, number, number]>()
  const n = pos.length / 3
  for (let t = 0; t < n; t += 3) for (let k = 0; k < 3; k++) {
    const a = t + k, b = t + ((k + 1) % 3), there = `${id(b)}|${id(a)}`
    if (edges.has(there)) edges.delete(there)
    else edges.set(`${id(a)}|${id(b)}`, [a, b, t])
  }
  const v = (i: number) => new THREE.Vector3().fromArray(pos, i * 3), out: number[] = []
  for (const [a, b, t] of edges.values()) {
    const A = v(a), B = v(b), N = v(t + 1).sub(v(t)).cross(v(t + 2).sub(v(t))).normalize().multiplyScalar(-0.022)
    const C = A.clone().add(N), D = B.clone().add(N)
    for (const p of [A, C, B, B, C, D]) out.push(p.x, p.y, p.z)
  }
  return out
}

/** Paint picture: right side on top, left side in the middle, and the top view at the bottom. */
const uvOf = (p: THREE.Vector3, n: THREE.Vector3, right: boolean): [number, number] => {
  // The nose and tail are plain white.
  if (Math.abs(n.z) > 0.75) return [0.02, 0.6]
  const u = (p.z + 1.95) / 4.3
  if (Math.abs(n.y) > 0.72) return [u, (1 - (p.x + 1) / 2) / 3]
  const v = Math.min(0.999, Math.max(0, (p.y - 0.15) / 1.25))
  return right ? [u, (2 + v) / 3] : [u, (1 + v) / 3]
}

function panel(pos: number[], crease = 0.5) {
  const all = new THREE.BufferGeometry()
  all.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  const g = toCreasedNormals(all, crease)
  const P = g.attributes.position, uv: number[] = [], p = new THREE.Vector3(), m = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3()
  for (let i = 0; i < P.count; i += 3) {
    // Whole triangles use one side of the picture, so nothing smears across a seam.
    m.copy(b.fromBufferAttribute(P, i + 1)).sub(a.fromBufferAttribute(P, i)).cross(p.fromBufferAttribute(P, i + 2).sub(a)).normalize()
    const right = P.getX(i) + P.getX(i + 1) + P.getX(i + 2) > 0
    for (let k = 0; k < 3; k++) uv.push(...uvOf(p.fromBufferAttribute(P, i + k), m, right))
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('scrape', new THREE.BufferAttribute(new Float32Array(P.count), 1))
  return g
}

function livery() {
  const c = document.createElement('canvas'), W = 2048, H = 1536
  c.width = W; c.height = H
  const x = c.getContext('2d')!, U = (z: number) => ((z + 1.95) / 4.3) * W
  x.fillStyle = '#eceae2'
  x.fillRect(0, 0, W, H)
  const stripes = ['#8f1420', '#c8202c', '#2a2624'], font = "'Barlow Condensed', 'Arial Narrow', sans-serif"
  for (const right of [true, false]) {
    x.save()
    x.translate(0, right ? 0 : H / 3)
    const Y = (y: number) => (1 - (y - 0.15) / 1.25) * (H / 3)
    // Bands along the sill that climb over the rear arch.
    stripes.forEach((s, i) => {
      const y = 0.52 - i * 0.07
      x.fillStyle = s
      x.beginPath()
      x.moveTo(U(-1.95), Y(y)); x.lineTo(U(0.55), Y(y)); x.lineTo(U(1.5 + i * 0.1), Y(1.5)); x.lineTo(U(1.5 + i * 0.1 + 0.11), Y(1.5)); x.lineTo(U(0.6 + i * 0.03), Y(y - 0.052)); x.lineTo(U(-1.95), Y(y - 0.052))
      x.fill()
    })
    x.fillStyle = '#1c1b1b'
    x.fillRect(0, Y(0.315), W, H / 3 - Y(0.315))
    // Mirrored on the left, because the picture runs from nose to tail.
    const write = (text: string, z: number, y: number, size: number, color: string, style = 'italic 700') => {
      x.save()
      x.translate(U(z), Y(y))
      if (right) x.scale(-1, 1)
      x.scale((W / 4.3) / (H / 3 / 1.25), 1)
      x.font = `${style} ${size}px ${font}`
      x.fillStyle = color; x.textAlign = 'center'; x.textBaseline = 'middle'
      x.fillText(text, 0, 0)
      x.restore()
    }
    x.fillStyle = '#fff'
    x.fillRect(U(-0.4), Y(0.875), U(0.12) - U(-0.4), Y(0.55) - Y(0.875))
    x.strokeStyle = '#111'; x.lineWidth = 4
    x.strokeRect(U(-0.4), Y(0.875), U(0.12) - U(-0.4), Y(0.55) - Y(0.875))
    write('1', -0.14, 0.7, 128, '#111')
    write('RALLY RACERS', -0.14, 0.84, 23, '#8f1420')
    write('quattro', 0.44, 0.72, 44, '#2a2624')
    // Shut lines, window trim, and a door handle
    x.fillStyle = '#17181a'
    x.beginPath()
    x.moveTo(U(-0.5), Y(0.935)); x.lineTo(U(-0.2), Y(1.17)); x.lineTo(U(1.02), Y(1.2)); x.lineTo(U(1.3), Y(0.935)); x.fill()
    x.strokeStyle = 'rgba(20,20,20,.75)'; x.lineWidth = 5
    x.strokeRect(U(-0.5), Y(0.915), U(0.52) - U(-0.5), Y(0.33) - Y(0.915))
    x.fillRect(U(0.34), Y(0.875), U(0.47) - U(0.34), 9)
    x.restore()
  }
  // Seen from above
  const X = (v: number) => (2 / 3) * H + ((v + 1) / 2) * (H / 3)
  stripes.forEach((s, i) => { x.fillStyle = s; x.fillRect(0, X(-0.36 + i * 0.075), U(-0.7), 0.066 * (H / 6)); x.fillRect(U(1.0), X(-0.36 + i * 0.075), W, 0.066 * (H / 6)) })
  x.strokeStyle = 'rgba(20,20,20,.6)'; x.lineWidth = 4
  for (const [a, b] of [HOOD, TRUNK]) x.strokeRect(U(a), X(-0.77), U(b) - U(a), X(0.77) - X(-0.77))
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

function cracks() {
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const x = c.getContext('2d')!
  x.clearRect(0, 0, 512, 512)
  for (let k = 0; k < 3; k++) {
    const ox = 90 + k * 160, oy = 200 + ((k * 97) % 150)
    x.strokeStyle = 'rgba(235,245,250,.9)'
    for (let i = 0; i < 22; i++) {
      let a = (i / 22) * 6.28, px = ox, py = oy
      x.lineWidth = 1.6
      x.beginPath(); x.moveTo(px, py)
      for (let j = 0; j < 9; j++) { a += Math.sin(i * 7 + j * 3 + k) * 0.32; px += Math.cos(a) * (9 + j * 4); py += Math.sin(a) * (9 + j * 4); x.lineTo(px, py) }
      x.stroke()
    }
    for (let r = 14; r < 90; r += 17) { x.lineWidth = 1; x.beginPath(); for (let a = 0; a <= 22; a++) { const R = r * (0.85 + 0.25 * Math.sin(a * 5 + r)); x.lineTo(ox + Math.cos((a / 22) * 6.28) * R, oy + Math.sin((a / 22) * 6.28) * R) } x.stroke() }
  }
  return new THREE.CanvasTexture(c)
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d, Math.ceil(w / 0.12), Math.ceil(h / 0.12), Math.ceil(d / 0.12)).translate(x, y, z)
/** A box with rounded edges, fine enough to bend. */
function slab(w: number, h: number, d: number, x: number, y: number, z: number, r = 0.02) {
  const cuts = (l: number) => { const e = Math.min(r, l * 0.499), n = Math.max(1, Math.round((l - 2 * e) / 0.07)); return [-l / 2, -l / 2 + e * 0.3, ...Array.from({ length: n + 1 }, (_, i) => -l / 2 + e + ((l - 2 * e) * i) / n), l / 2 - e * 0.3, l / 2] }
  const size = [w, h, d], C = size.map(cuts), pos: number[] = [], inner = new THREE.Vector3(), p = new THREE.Vector3(), e = Math.min(r, Math.min(w, h, d) * 0.499)
  for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
    const A = (axis + 1) % 3, B = (axis + 2) % 3, at = (i: number, j: number) => {
      const v = [0, 0, 0]; v[axis] = (s * size[axis]) / 2; v[A] = C[A][i]; v[B] = C[B][j]
      p.set(v[0], v[1], v[2]); inner.set(...(v.map((q, k) => Math.max(-size[k] / 2 + e, Math.min(size[k] / 2 - e, q))) as [number, number, number]))
      return p.sub(inner).normalize().multiplyScalar(e).add(inner).toArray()
    }
    for (let i = 0; i < C[A].length - 1; i++) for (let j = 0; j < C[B].length - 1; j++) {
      const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]
      for (const k of s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) pos.push(q[k][0] + x, q[k][1] + y, q[k][2] + z)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3))
  return g
}
const rod = (a: number[], b: number[], r: number) => {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), g = new THREE.CylinderGeometry(r, r, A.distanceTo(B), 8)
  return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)
}
const pipe = (points: number[][], r: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 20, r, 8)

/** Something that can bend, and fall off when it has taken `holds` worth of hits. */
type Piece = { mesh: THREE.Mesh; at: THREE.Vector3; taken: number; holds: number; name: string; original: Float32Array; gone: boolean }

export function createCarModel(look: Look) {
  const root = new THREE.Group(), body = new THREE.Group()
  body.position.y = -CAR.height
  root.add(body)

  const dirt = { value: 0 }, dirtColor = { value: new THREE.Color(look.dust).multiplyScalar(look.snow ? 0.95 : 0.62) }
  /** Adds road dirt that builds up from the bottom, and bare metal where paint is scraped off. */
  const weather = <M extends THREE.MeshStandardMaterial>(m: M) => {
    m.onBeforeCompile = (s) => {
      s.uniforms.dirt = dirt; s.uniforms.dirtColor = dirtColor
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float scrape; varying float vScrape; varying vec3 vBody;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvScrape = scrape; vBody = position;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying float vScrape; varying vec3 vBody; uniform float dirt; uniform vec3 dirtColor;
        float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
        float gDirt, gMetal;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float grit = n3(vBody * 9.) * .5 + n3(vBody * 31.) * .3 + n3(vBody * 90.) * .2;
        float film = dirt * (1.25 - vBody.y * .95 + max(0., vBody.z) * .14); gDirt = max(smoothstep(.3, .85, film + (grit - .5) * .75) * .88, min(.4, film * .5 * (.5 + grit))) * min(1., dirt * 3.);
        if (!gl_FrontFacing) diffuseColor.rgb = vec3(.035);
        gMetal = smoothstep(.35, .6, vScrape + (n3(vBody * 14.) * .5 + n3(vBody * vec3(50., 120., 24.)) * .5 - .5) * 1.1 * step(.02, vScrape));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33, .33, .34), gMetal);
        diffuseColor.rgb = mix(diffuseColor.rgb, dirtColor * (.75 + .5 * grit), gDirt);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, .42, gMetal), .95, gDirt);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, .85, gMetal) * (1. - gDirt);')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= (1. - gDirt) * (1. - gMetal);\n#endif')
    }
    return m
  }
  const std = (color: number, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
  const paint = weather(new THREE.MeshPhysicalMaterial({ map: livery(), roughness: 0.42, clearcoat: 0.8, clearcoatRoughness: 0.09, side: THREE.DoubleSide }))
  const plastic = weather(std(0x17181a, 0.62))
  const black = std(0x0b0b0c, 0.9), steel = std(0x8e9296, 0.38, 0.9), iron = std(0x4a4643, 0.7, 0.6), alloy = std(0xb9bcbe, 0.35, 0.85), red = std(0x9c1a1a, 0.5), rust = std(0x6a3a22, 0.85, 0.4)
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0f1a1c, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 })
  const cracked = glass.clone()
  Object.assign(cracked, { opacity: 0.85, map: cracks(), color: new THREE.Color(0xffffff) })
  /** Molded glass: ribs that catch the light, and for the tail lights, separate chambers. */
  const ribbed = (m: THREE.MeshPhysicalMaterial, light: string) => {
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBody;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBody = position;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBody;').replace('#include <emissivemap_fragment>', light)
        .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + vec3(sin(vBody.x * 420.) * .22, sin(vBody.y * 300.) * .1, 0.));')
    }
    m.customProgramCacheKey = () => light
    return m
  }
  const lamp = ribbed(new THREE.MeshPhysicalMaterial({ color: 0xaeb4ba, emissive: 0xfff0cc, emissiveIntensity: 1.6, roughness: 0.16, metalness: 0.75, clearcoat: 1, clearcoatRoughness: 0.02 }), 'totalEmissiveRadiance *= .55 + .45 * sin(vBody.x * 420.);')
  const tail = ribbed(new THREE.MeshPhysicalMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.03 }), `
    float a = abs(vBody.x), rib = .72 + .28 * sin(vBody.y * 520.); vec3 c = a > .645 ? vec3(.62, .2, .01) : a < .42 ? vec3(.42, .42, .4) : vec3(.42, .008, .012);
    float seam = min(abs(a - .645), abs(a - .42)); c *= smoothstep(.002, .005, seam); diffuseColor.rgb = c * rib; totalEmissiveRadiance *= a > .42 && a < .645 ? vec3(1., .03, .02) * rib : vec3(0.);`)
  const plateArt = document.createElement('canvas')
  plateArt.width = 512; plateArt.height = 112
  { const x = plateArt.getContext('2d')!; x.fillStyle = '#e9e9e2'; x.fillRect(0, 0, 512, 112); x.strokeStyle = '#222'; x.lineWidth = 5; x.strokeRect(5, 5, 502, 102); x.fillStyle = '#161616'; x.font = "600 92px 'Barlow Condensed', sans-serif"; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('RALLY 84', 256, 62) }
  const plateMap = new THREE.CanvasTexture(plateArt)
  plateMap.colorSpace = THREE.SRGBColorSpace
  const plate = new THREE.MeshStandardMaterial({ map: plateMap, roughness: 0.4 })
  const amber = std(0xd87a14, 0.3)

  const pieces: Piece[] = []
  const piece = (name: string, g: THREE.BufferGeometry, material: THREE.Material, holds: number) => {
    const mesh = new THREE.Mesh(g, material)
    mesh.castShadow = true
    mesh.receiveShadow = true
    g.computeBoundingBox()
    const p: Piece = { mesh, at: g.boundingBox!.getCenter(new THREE.Vector3()), taken: 0, holds, name, original: new Float32Array(g.attributes.position.array), gone: false }
    pieces.push(p)
    body.add(mesh)
    return p
  }
  const solid = (list: THREE.BufferGeometry[]) => {
    const flat = list.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n })
    const pos = Array.from(mergeGeometries(flat)!.attributes.position.array)
    for (let i = 0; i < pos.length; i += 3) pos[i + 2] = bow(pos[i], pos[i + 1], pos[i + 2])
    return panel(pos, 0.9)
  }

  const HOLDS: Record<Zone, number> = { body: 1e9, hood: 15, trunk: 14, doorL: 22, doorR: 22, screen: 13, back: 9, windowL: 6, windowR: 6 }
  for (const [zone, pos] of shell()) {
    const isGlass = zone === 'screen' || zone === 'back' || zone.startsWith('window')
    piece(zone, panel(isGlass ? pos : [...pos, ...fold(pos)]), isGlass ? glass : paint, HOLDS[zone])
  }

  // Front: a black band with the grille and four rectangular headlights, and the bumper with its lamps.
  const z0 = NOSE, twice = <T>(f: (s: number) => T[]) => [-1, 1].flatMap(f)
  piece('band', solid([slab(1.52, 0.162, 0.05, 0, 0.7, z0 + 0.008, 0.012)]), plastic, 26)
  piece('grille', solid([...[0, 1, 2, 3, 4, 5].map((i) => slab(0.74, 0.007, 0.03, 0, 0.64 + i * 0.024, z0 - 0.022, 0.003)), slab(0.76, 0.01, 0.02, 0, 0.626, z0 - 0.026, 0.004), slab(0.76, 0.01, 0.02, 0, 0.774, z0 - 0.026, 0.004)]), std(0x2c2e30, 0.4, 0.5), 12)
  piece('lampFrames', solid(twice((s) => [0.455, 0.62].map((x) => slab(0.156, 0.128, 0.03, s * x, 0.7, z0 - 0.012, 0.012)))), steel, 9)
  piece('lamps', solid(twice((s) => [0.455, 0.62].map((x) => slab(0.138, 0.11, 0.03, s * x, 0.7, z0 - 0.021, 0.014)))), lamp, 8)
  piece('bumper', solid([slab(1.7, 0.175, 0.17, 0, 0.5, z0 - 0.015, 0.045), slab(1.62, 0.13, 0.14, 0, 0.345, z0 + 0.02, 0.05), ...twice((s) => [slab(0.09, 0.175, 0.36, s * 0.812, 0.5, z0 + 0.24, 0.04)])]), paint, 8)
  piece('intake', solid([slab(1.02, 0.07, 0.03, 0, 0.345, z0 - 0.045, 0.012), slab(1.66, 0.035, 0.03, 0, 0.545, z0 - 0.092, 0.012), slab(1.5, 0.018, 0.2, 0, 0.272, z0 + 0.03, 0.008), ...twice((s) => [slab(0.2, 0.06, 0.03, s * 0.64, 0.345, z0 - 0.04, 0.012)])]), plastic, 8)
  const SPOTS = [-0.47, -0.17, 0.17, 0.47], round = (r: number, d: number, x: number, z: number, r2 = r) => new THREE.CylinderGeometry(r, r2, d, 28, 1).rotateX(-Math.PI / 2).translate(x, 0.685, z)
  const pod = piece('pod', solid([...SPOTS.flatMap((x) => [new THREE.SphereGeometry(0.1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1).rotateX(Math.PI / 2).translate(x, 0.685, z0 - 0.155), slab(0.03, 0.07, 0.03, x, 0.585, z0 - 0.13, 0.008)])]), plastic, 6)
  piece('rings', solid(SPOTS.map((x) => new THREE.TorusGeometry(0.099, 0.009, 10, 32).translate(x, 0.685, z0 - 0.158))), steel, 6)
  const spots = piece('spots', solid(SPOTS.map((x) => round(0.095, 0.02, x, z0 - 0.162, 0.09))), lamp, 6)
  piece('indicators', solid(twice((s) => [slab(0.13, 0.052, 0.03, s * 0.71, 0.5, z0 - 0.088, 0.012)])), amber, 6)
  // Rear: a black panel with wide lights, the plate, the lip on the trunk, and the bumper.
  const z1 = TAIL
  piece('panel', solid([slab(1.54, 0.178, 0.04, 0, 0.805, z1 - 0.004, 0.014)]), plastic, 30)
  piece('brakes', solid(twice((s) => [slab(0.42, 0.138, 0.03, s * 0.53, 0.805, z1 + 0.012, 0.014)])), tail, 10)
  piece('plate', solid([slab(0.5, 0.11, 0.012, 0, 0.8, z1 + 0.022, 0.005)]), plate, 10)
  { const g = pieces[pieces.length - 1].mesh.geometry, P = g.attributes.position; g.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: P.count }, (_, i) => [P.getX(i) / 0.5 + 0.5, (P.getY(i) - 0.745) / 0.11]).flat(), 2)) }
  piece('rearBumper', solid([slab(1.7, 0.18, 0.17, 0, 0.6, z1 + 0.015, 0.045), slab(1.5, 0.08, 0.1, 0, 0.51, z1 - 0.05, 0.03), ...twice((s) => [slab(0.09, 0.18, 0.4, s * 0.812, 0.6, z1 - 0.25, 0.04)])]), paint, 9)
  piece('rearStrip', solid([slab(1.66, 0.036, 0.03, 0, 0.64, z1 + 0.09, 0.012), slab(1.1, 0.05, 0.03, 0, 0.49, z1 - 0.01, 0.012)]), plastic, 9)
  const lip = slab(1.46, 0.05, 0.24, 0, 0, 0, 0.02), LP = lip.attributes.position
  for (let i = 0; i < LP.count; i++) { const x = LP.getX(i), t = LP.getZ(i) / 0.24 + 0.5; LP.setXYZ(i, x, 0.968 - 0.02 * (x / 0.7) ** 2 + LP.getY(i) + 0.075 * t * t * (1 - (Math.abs(x) / 0.78) ** 6 * 0.6), z1 - 0.12 + LP.getZ(i)) }
  piece('wing', solid([lip]), plastic, 9)
  for (const s of [-1, 1]) piece(s < 0 ? 'mirrorL' : 'mirrorR', solid([slab(0.19, 0.12, 0.1, s * 0.9, 0.995, -0.42, 0.04), slab(0.1, 0.03, 0.05, s * 0.79, 0.955, -0.41, 0.012)]), plastic, 4)
  piece('scoop', solid([slab(0.36, 0.045, 0.2, 0, 1.352, 0.14, 0.018), new THREE.CylinderGeometry(0.003, 0.005, 0.42, 6).rotateX(0.35).translate(0.3, 1.52, 0.78)]), plastic, 8)
  piece('vents', solid([...twice((s) => [0, 1, 2, 3].map((i) => slab(0.26, 0.008, 0.022, s * 0.36, top(-1.18 + i * 0.05) + 0.002, -1.18 + i * 0.05, 0.003))), ...twice((s) => [slab(0.02, 0.026, 0.13, s * 0.845, 0.845, 0.4, 0.008)]), ...[-0.32, 0.3].map((x) => rod([x, 0.965, -0.7], [x + 0.36, 1.05, -0.56], 0.006))]), plastic, 14)
  for (const s of [-1, 1]) piece('flap', solid([slab(0.19, 0.2, 0.012, s * 0.73, 0.33, REAR + 0.43, 0.005), slab(0.22, 0.17, 0.012, s * 0.79, 0.26, FRONT + 0.43, 0.005)]), red, 7)
  piece('sills', solid([-1, 1].map((s) => slab(0.06, 0.11, 1.32, s * 0.8, 0.245, 0.14, 0.025))), plastic, 40)

  // Under the skin
  const inner = (material: THREE.Material, ...list: THREE.BufferGeometry[]) => {
    const g = mergeGeometries(list.map((l) => { const n = l.index ? l.toNonIndexed() : l; n.deleteAttribute('uv'); return n }))!
    const m = new THREE.Mesh(g, material)
    m.castShadow = true
    body.add(m)
    return m
  }
  inner(black, box(1.1, 0.03, 3.2, 0, 0.215, -0.12), box(1.46, 0.42, 0.03, 0, 0.62, -0.68), box(1.4, 0.5, 0.03, 0, 0.68, 1.45), box(1.44, 0.03, 0.75, 0, 0.88, 1.18),
    ...[FRONT, REAR].flatMap((z) => [-1, 1].map((s) => new THREE.CylinderGeometry(0.385, 0.385, 0.44, 20, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).translate(s * 0.645, AXLE, z))))
  const tub = new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 1, side: THREE.DoubleSide })
  ;(body.children[body.children.length - 1] as THREE.Mesh).material = tub
  // The five-cylinder leans far ahead of the front axle, with the turbo on the right.
  const engine = new THREE.Group()
  body.add(engine)
  const bay = (m: THREE.Material, ...g: THREE.BufferGeometry[]) => engine.add(inner(m, ...g))
  bay(iron, box(0.26, 0.26, 0.56, 0, 0.42, -1.42), box(0.3, 0.1, 0.5, 0, 0.27, -1.42))
  bay(alloy, box(0.24, 0.12, 0.56, 0, 0.6, -1.42), ...[0, 1, 2, 3, 4].map((i) => rod([-0.1, 0.62, -1.62 + i * 0.1], [-0.33, 0.68, -1.62 + i * 0.1], 0.024)), box(0.1, 0.1, 0.54, -0.37, 0.69, -1.42))
  bay(red, box(0.2, 0.055, 0.54, 0, 0.685, -1.42))
  bay(steel, ...[0, 1, 2, 3, 4, 5].map((i) => box(0.21, 0.012, 0.012, 0, 0.716, -1.66 + i * 0.094)), rod([-0.62, 0.76, -0.98], [0.62, 0.76, -0.98], 0.018))
  bay(rust, ...[0, 1, 2, 3, 4].map((i) => pipe([[0.12, 0.56, -1.62 + i * 0.1], [0.22, 0.57, -1.6 + i * 0.09], [0.29, 0.5, -1.36]], 0.02)), new THREE.TorusGeometry(0.075, 0.045, 10, 18).rotateY(Math.PI / 2).translate(0.32, 0.5, -1.27))
  bay(alloy, new THREE.TorusGeometry(0.07, 0.04, 10, 18).rotateY(Math.PI / 2).translate(0.42, 0.5, -1.27), box(0.42, 0.26, 0.06, -0.4, 0.5, -1.74))
  bay(black, pipe([[0.46, 0.56, -1.28], [0.5, 0.72, -1.5], [0.2, 0.74, -1.72], [-0.3, 0.66, -1.72]], 0.036), pipe([[-0.55, 0.62, -1.7], [-0.6, 0.72, -1.4], [-0.38, 0.72, -1.12]], 0.036), box(0.5, 0.34, 0.05, 0.38, 0.5, -1.75), box(0.2, 0.17, 0.26, 0.55, 0.66, -0.86))
  // Gearbox, propshaft, exhaust, and diff under the floor
  inner(alloy, new THREE.CylinderGeometry(0.15, 0.1, 0.62, 12).rotateX(Math.PI / 2).translate(0, 0.33, -0.82), box(0.24, 0.2, 0.24, 0, 0.32, REAR))
  inner(steel, rod([0, 0.27, -0.5], [0, 0.29, REAR], 0.032), rod([-0.62, 0.31, FRONT], [0.62, 0.31, FRONT], 0.022), rod([-0.62, 0.31, REAR], [0.62, 0.31, REAR], 0.022), pipe([[0.3, 0.42, -1.2], [0.32, 0.23, -0.7], [0.32, 0.215, 0.8], [0.5, 0.26, 1.7], [0.52, 0.27, 2.3]], 0.036))
  // Roll cage, seats, dashboard, and crew
  const hoop = (z: number, h: number) => pipe([[-0.68, 0.3, z], [-0.66, 0.88, z], [-0.5, h, z], [0.5, h, z], [0.66, 0.88, z], [0.68, 0.3, z]], 0.02)
  inner(std(0x54575a, 0.55), hoop(0.52, 1.27), pipe([[-0.7, 0.35, -0.5], [-0.66, 0.92, -0.52], [-0.5, 1.24, -0.05], [-0.5, 1.27, 0.52], [-0.6, 0.9, 1.4]], 0.02), pipe([[0.7, 0.35, -0.5], [0.66, 0.92, -0.52], [0.5, 1.24, -0.05], [0.5, 1.27, 0.52], [0.6, 0.9, 1.4]], 0.02), rod([-0.5, 1.24, -0.06], [0.5, 1.24, -0.06], 0.018), rod([-0.62, 0.45, 0.54], [0.5, 1.25, 0.54], 0.018))
  inner(black, slab(1.4, 0.15, 0.26, 0, 0.85, -0.5, 0.05), ...[-0.36, 0.36].flatMap((x) => [box(0.46, 0.12, 0.46, x, 0.42, 0.18), box(0.46, 0.66, 0.1, x, 0.74, 0.44)]), slab(0.36, 0.09, 0.2, -0.36, 0.93, -0.47, 0.035))
  const suit = std(0xb8b4aa, 0.9), helmet = std(0xf2f0ea, 0.25), visor = std(0x141618, 0.1, 0.3)
  inner(suit, ...[-0.36, 0.36].map((x) => box(0.38, 0.46, 0.22, x, 0.72, 0.3)), rod([-0.5, 0.82, 0.22], [-0.45, 0.82, -0.16], 0.045), rod([-0.22, 0.82, 0.22], [-0.27, 0.82, -0.16], 0.045))
  inner(helmet, ...[-0.36, 0.36].map((x) => new THREE.SphereGeometry(0.135, 20, 14).scale(1, 1.1, 1.12).translate(x, 1.08, 0.26)))
  inner(visor, ...[-0.36, 0.36].map((x) => new THREE.SphereGeometry(0.137, 20, 8, Math.PI * 1.18, Math.PI * 0.64, 1.15, 0.55).scale(1, 1.1, 1.12).translate(x, 1.08, 0.255)))
  const wheelHand = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.016, 8, 28), black)
  wheelHand.add(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.035, 0.012), black))
  wheelHand.position.set(-0.36, 0.86, -0.2)
  wheelHand.rotation.x = -0.35
  body.add(wheelHand)

  // Wheels
  const rubber = weather(std(0x18181a, 0.95)), rimPaint = weather(std(0xe6e4dc, 0.4, 0.1))
  const R = CAR.radius, tread: THREE.Vector2[] = [[0.2, -0.1], [0.27, -0.112], [R - 0.022, -0.106], [R, -0.086], [R, 0.086], [R - 0.022, 0.106], [0.27, 0.112], [0.2, 0.1]].map(([r, y]) => new THREE.Vector2(r, y))
  const withScrape = (g: THREE.BufferGeometry) => { g.setAttribute('scrape', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1)); return g }
  const plain = (list: THREE.BufferGeometry[]) => withScrape(mergeGeometries(list.map((l) => { const n = l.index ? l.toNonIndexed() : l; n.deleteAttribute('uv'); return n }))!)
  const blocks: THREE.BufferGeometry[] = []
  for (let i = 0; i < 36; i++) for (const y of [-0.062, 0, 0.062]) blocks.push(new THREE.BoxGeometry(0.016, 0.05, 0.036).translate(R + 0.002, y, 0).rotateY(((i + (y ? 0.5 : 0)) / 36) * Math.PI * 2))
  const tireG = plain([new THREE.LatheGeometry(tread, 44), ...blocks])
  const face = [[0.03, 0.055], [0.075, 0.06], [0.13, 0.035], [0.175, 0.05], [0.196, 0.098], [0.21, 0.104], [0.205, 0.08], [0.19, -0.09], [0.208, -0.1]].map(([r, y]) => new THREE.Vector2(r, y))
  const rimG = plain([new THREE.LatheGeometry(face, 40), ...Array.from({ length: 6 }, (_, i) => new THREE.BoxGeometry(0.1, 0.014, 0.045).translate(0.12, 0.064, 0).rotateY((i / 6) * Math.PI * 2)), new THREE.CylinderGeometry(0.036, 0.036, 0.03, 12).translate(0, 0.066, 0)])
  const holes = plain(Array.from({ length: 6 }, (_, i) => new THREE.CylinderGeometry(0.026, 0.026, 0.016, 12).translate(0.132, 0.045, 0).rotateY(((i + 0.5) / 6) * Math.PI * 2)))
  const discG = new THREE.CylinderGeometry(0.14, 0.14, 0.02, 24)
  const wheels = [0, 1, 2, 3].map((i) => {
    const hub = new THREE.Group(), spin = new THREE.Group(), s = i % 2 ? 1 : -1
    const tire = new THREE.Mesh(tireG, rubber), rim = new THREE.Mesh(rimG, rimPaint), dark = new THREE.Mesh(holes, black), disc = new THREE.Mesh(discG, steel)
    disc.position.y = -0.03
    spin.add(tire, rim, dark, disc)
    spin.rotation.z = -s * Math.PI / 2
    const turning = new THREE.Group()
    turning.add(spin)
    hub.add(turning)
    hub.traverse((o) => { o.castShadow = true })
    root.add(hub)
    return { hub, turning, tire, gone: false }
  })

  /** Pieces that broke off since the last look. The scene throws them. */
  const loose: { object: THREE.Object3D; push: THREE.Vector3 }[] = []
  const tmp = new THREE.Vector3(), from = new THREE.Vector3(), into = new THREE.Vector3()

  function drop(p: Piece, push: THREE.Vector3) {
    if (p.gone) return
    p.gone = true
    if (p.mesh.material === glass || p.mesh.material === cracked) {
      p.mesh.visible = false
      return
    }
    p.mesh.updateWorldMatrix(true, false)
    const g = p.mesh.geometry
    g.computeBoundingBox()
    const c = g.boundingBox!.getCenter(new THREE.Vector3()), holder = new THREE.Group()
    p.mesh.matrixWorld.decompose(holder.position, holder.quaternion, tmp)
    holder.position.copy(c).applyMatrix4(p.mesh.matrixWorld)
    body.remove(p.mesh)
    p.mesh.position.copy(c).negate()
    p.mesh.rotation.set(0, 0, 0)
    holder.add(p.mesh)
    loose.push({ object: holder, push: push.clone() })
  }

  /** Bends the bodywork around a hit. */
  function dent(h: Hit) {
    if (h.kind === 'landing') return
    from.set(h.at[0], h.at[1] + CAR.height, h.at[2])
    into.set(...h.dir)
    if (h.kind === 'tree' || h.kind === 'house') from.y = 0.55
    const soft = h.kind === 'sapling' ? 0.35 : h.kind === 'ground' ? 0.55 : 1
    const force = h.force * soft, depth = Math.min(0.42, 0.012 * force + 0.0011 * force * force), reach = 0.26 + Math.min(0.75, force * 0.035)
    for (const p of pieces) {
      if (p.gone) continue
      const g = p.mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute, scrape = g.attributes.scrape as THREE.BufferAttribute
      let touched = 0
      for (let i = 0; i < pos.count; i++) {
        tmp.fromBufferAttribute(pos, i)
        // Trunks and corners leave tall dents.
        const d = Math.hypot(tmp.x - from.x, (tmp.y - from.y) * 0.55, tmp.z - from.z)
        if (d > reach * 1.8) continue
        const w = Math.exp(-((d / reach) ** 2) * 1.7)
        touched = Math.max(touched, w)
        const crumple = 0.72 + 0.55 * noise(tmp.x * 7 + 31, tmp.z * 7 + tmp.y * 9)
        const o = p.original, x = i * 3
        tmp.addScaledVector(into, depth * w * crumple)
        tmp.y += depth * w * 0.3 * noise(tmp.z * 11, tmp.x * 11)
        const dx = tmp.x - o[x], dy = tmp.y - o[x + 1], dz = tmp.z - o[x + 2], far = Math.hypot(dx, dy, dz), k = far > 0.5 ? 0.5 / far : 1
        pos.setXYZ(i, o[x] + dx * k, o[x + 1] + dy * k, o[x + 2] + dz * k)
        scrape.setX(i, Math.min(1, scrape.getX(i) + w * w * Math.min(0.9, force * 0.09)))
      }
      if (touched < 0.02) continue
      pos.needsUpdate = scrape.needsUpdate = true
      if (depth > 0.015) {
        const n = toCreasedNormals(g, 0.6)
        g.setAttribute('normal', n.attributes.normal)
      }
      p.taken += force * touched
      if ((p.name === 'screen' || p.name === 'back') && p.taken > 4 && p.mesh.material === glass) p.mesh.material = cracked
      if (p.name === 'hood' && p.taken > 6) {
        // The latch gives up, and the hood rides on its hinges.
        const lift = Math.min(0.5, (p.taken - 5) * 0.03)
        p.mesh.rotation.x = lift
        const y = 0.915, z = -0.7
        p.mesh.position.set(0, y - (y * Math.cos(lift) - z * Math.sin(lift)), z - (y * Math.sin(lift) + z * Math.cos(lift)))
      }
      if (p.taken > p.holds) drop(p, into)
    }
    engine.position.z = Math.min(0.14, engine.position.z + (from.z < -1.5 ? depth * 0.3 : 0))
  }

  function update(car: Car, braking: boolean, kilometers: number, dt: number) {
    root.position.set(...car.pos)
    root.quaternion.set(...car.rot)
    dirt.value = Math.min(1, kilometers / 16) * (look.snow ? 0.75 : 1)
    const lit = car.health.lights > 0.3
    lamp.emissiveIntensity = lit ? 2.6 : 0
    tail.emissiveIntensity = braking ? 5 : 0.5
    wheelHand.rotation.z = -car.steer * 5
    car.wheels.forEach((w, i) => {
      const m = wheels[i], name = (['FL', 'FR', 'RL', 'RR'] as const)[i], health = car.health[`wheel${name}`]
      const rest = CAR.radius - CAR.height - (i < 2 ? 0.105 : 0.095)
      m.hub.position.set((i % 2 ? 1 : -1) * CAR.track, rest + Math.min(w.compression, CAR.travel), i < 2 ? -CAR.front : CAR.rear)
      m.hub.rotation.set(0, -w.turn, 0)
      // A bent arm shows as a leaning wheel.
      m.hub.rotation.z = (i % 2 ? 1 : -1) * (1 - health) * 0.24
      m.turning.rotation.x -= w.spin * dt
      m.tire.scale.setScalar(car.health[`tire${name}`] <= 0 ? 0.88 : 1)
      if (health <= 0 && !m.gone) {
        m.gone = true
        m.hub.updateWorldMatrix(true, true)
        const o = m.turning.clone()
        m.hub.getWorldPosition(o.position)
        m.hub.getWorldQuaternion(o.quaternion)
        loose.push({ object: o, push: new THREE.Vector3(i % 2 ? 0.7 : -0.7, 0.6, 0) })
        m.hub.visible = false
      }
    })
    if (!lit) for (const p of [spots, pod]) if (!p.gone && p.taken > 3) drop(p, tmp.set(0, 0, 0))
  }
  /** Shows new surroundings in everything shiny. */
  const reflect = (t: THREE.Texture) => root.traverse((o) => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) { o.material.envMap = t; o.material.envMapIntensity = 1.1 } })
  return { root, body, dent, update, reflect, loose, wheels, paint }
}
export type CarModel = ReturnType<typeof createCarModel>
