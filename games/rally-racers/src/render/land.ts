import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { type Tile, type World } from '../world'
import type { Look } from './look'
import { NOISE, occlude } from './light'

type Maps = Record<'road' | 'roadN' | 'gravel' | 'gravelN' | 'floor' | 'floorN' | 'grass' | 'grassN' | 'moss', THREE.Texture>

/**
 * One material for all ground. Each vertex says what it is: `kind.x` is the distance to the middle of the road, `kind.y` is how
 * much field or yard, `kind.z` is how much side road, and `kind.w` is how much of the sky the trees cover.
 */
export function groundMaterial(maps: Maps, look: Look) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 })
  m.onBeforeCompile = (s) => {
    for (const [k, t] of Object.entries(maps)) s.uniforms[`${k}Map`] = { value: t }
    Object.assign(s.uniforms, { cRoad: { value: new THREE.Color(look.road) }, cTrack: { value: new THREE.Color(look.track) }, cFloor: { value: new THREE.Color(look.forest) }, cField: { value: new THREE.Color(look.field) }, wet: { value: look.wet }, snowy: { value: look.snow } })
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 kind;\nvarying vec4 vKind;\nvarying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = kind;\nvAt = position;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vKind; varying vec3 vAt;
        uniform sampler2D ${Object.keys(maps).map((k) => `${k}Map`).join(', ')};
        uniform vec3 cRoad, cTrack, cFloor, cField; uniform float wet, snowy;
        float gRoad, gField, gTrack, gPuddle, gTall, gBerm; vec3 gBump;${NOISE}
        // Shifts a picture around by patches, so that it never repeats in a way you can see.
        void loose(sampler2D map, sampler2D bump, vec2 uv, float patchy, out vec4 color, out vec3 n) {
          float k = patchy * 8., i = floor(k), f = fract(k); vec2 dx = dFdx(uv), dy = dFdy(uv), a = sin(vec2(3., 7.) * i) * 3.7, b = sin(vec2(3., 7.) * (i + 1.)) * 3.7;
          vec4 p = textureGrad(map, uv + a, dx, dy), q = textureGrad(map, uv + b, dx, dy); f = smoothstep(.2, .8, f - .12 * (p.a - q.a));
          color = mix(p, q, f); n = mix(textureGrad(bump, uv + a, dx, dy).xyz, textureGrad(bump, uv + b, dx, dy).xyz, f) * 2. - 1.; }`)
      .replace('#include <map_fragment>', `
        vec2 at = vAt.xz;
        float big = n2(at * .045), mid = n2(at * .31), fine = n2(at * 2.3), patchy = n2(at * .16 + 40.);
        float d = abs(vKind.x), away = length(vViewPosition), detail = 1. - smoothstep(25., 140., away);
        // Cars polish two tracks, and throw loose stones to the middle and the edges.
        gTrack = (1. - smoothstep(.2, .75, abs(d - .98 + (mid - .5) * .4))) * step(d, 6.) * (.55 + .45 * mid);
        gBerm = smoothstep(1.7, 2.6, d) * (1. - smoothstep(2.9, 3.7, d)) + (1. - smoothstep(.1, .45, d)) * .7;
        vec4 hard, stones, floorC, fieldC; vec3 hardB, stonesB, floorB, fieldB;
        loose(roadMap, roadNMap, at * .29, patchy, hard, hardB);
        loose(gravelMap, gravelNMap, at * .62, fine * .4 + patchy, stones, stonesB);
        float rubble = smoothstep(.35, .65, (stones.a - .5) * .7 + gBerm * .62 + (fine - .5) * .5 + (1. - gTrack) * .16);
        vec4 road = mix(hard, stones * vec4(.92, .84, .74, 1.), rubble); vec3 roadB = mix(hardB * vec3(.8, .8, 1.), stonesB * vec3(1.35, 1.35, 1.), rubble);
        road.rgb = mix(road.rgb, vec3(dot(road.rgb, vec3(.3, .5, .2))), .35) * mix(cRoad, cTrack, gTrack) * (.82 + .36 * big) * mix(1., .9, gTrack);
        loose(floorMap, floorNMap, at * .34, patchy, floorC, floorB);
        loose(grassMap, grassNMap, at * .3, patchy, fieldC, fieldB);
        ${look.floor === 'forest' ? '' : `if (snowy < .5) { vec4 green = texture2D(mossMap, at * .31); floorC = mix(floorC, green * vec4(.8, .74, .6, 1.), smoothstep(.5, .62, mid * .6 + big * .4 + (green.a - floorC.a) * .2)); }`}
        // Seen from afar, a meadow is a lawn of grass tips and not the soil between them.
        vec3 lawn = texture2D(mossMap, at * .19).rgb;
        gField = smoothstep(.3, .7, vKind.y + (mid - .5) * .5);
        float verge = 1. - smoothstep(6., 10., d + mid * 2.);
        float edge = d + (fine - .5) * .7 + (mid - .5) * .6 - (stones.a - .5) * .35;
        gRoad = max(1. - smoothstep(3.15, 3.75, edge), smoothstep(.35, .65, vKind.z + (fine - .5) * .4));
        floorC.rgb *= cFloor * (.72 + .5 * big); fieldC.rgb = mix(fieldC.rgb * .8, lawn, .55 + .35 * smoothstep(5., 40., away)) * cField * (.75 + .5 * n2(at * .11));
        gField = max(gField, verge * .8);
        vec3 ground = mix(floorC.rgb, fieldC.rgb, gField); gBump = mix(floorB, fieldB, gField); gTall = mix(floorC.a, fieldC.a, gField);
        gPuddle = wet * smoothstep(.56, .72, n2(at * .5) * .62 + gTrack * .42 - road.a * .16) * gRoad;
        road.rgb *= mix(1., .62, wet * (.5 + .5 * (1. - road.a))) * (1. - gPuddle * .4);
        if (snowy > .5) {
          vec3 white = mix(floorC.rgb, vec3(.86, .89, .94), .45) * (.9 + .16 * big);
          float worn = smoothstep(.42, .75, gTrack * .7 + fine * .28 + road.a * .22);
          ground = white; road.rgb = mix(mix(white * .95, vec3(.66, .72, .8), gTrack * .55), road.rgb * .75, worn * .4); roadB = mix(floorB * .7, roadB, worn * .5);
          // Ploughed banks
          ground *= mix(1., .93 + .1 * fine, verge);
        }
        // Dips between stones and leaves get less light.
        ground *= mix(1., .55 + .7 * gTall, .75 * detail); road.rgb *= mix(1., .62 + .6 * road.a, .7 * detail);
        gBump = mix(gBump, roadB, gRoad); gTall = mix(gTall, road.a, gRoad);
        diffuseColor.rgb = mix(ground, road.rgb, gRoad);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(.97, .86, gTrack * gRoad);
        roughnessFactor = mix(roughnessFactor, .5, wet * gRoad * .7 + wet * .2);
        roughnessFactor = mix(roughnessFactor, .06, gPuddle);
        roughnessFactor = mix(roughnessFactor, .45, snowy * gRoad * gTrack);`)
      .replace('#include <normal_fragment_maps>', `
        gBump.xy *= mix(1.25, 1., gRoad) * mix(1., .65, gTrack * gRoad) * (1. - gPuddle) * mix(.35, 1., detail);
        vec3 up = inverseTransformDirection(normal, viewMatrix);
        normal = normalize((viewMatrix * vec4(normalize(up + vec3(gBump.x, 0., -gBump.y) * 1.15), 0.)).xyz);`)
    occlude(s, '(1. - .72 * vKind.w) * mix(.75, 1., gTall)')
  }
  return m
}

/** How much of the sky the trees around a spot cover, from 0 to 1. */
const cover = (h: number, far2: number) => (h < 3 ? 0 : 0.34 * Math.exp(-far2 / (1.5 + h * 0.75)))

/** The 2 m grid of land in one tile. It drops away under the road, which has its own finer strip. */
export function tileMesh(world: World, t: Tile, material: THREE.Material) {
  const n = world.T, step = world.cell, W = n + 1
  const pos = new Float32Array(W * W * 3), kind = new Float32Array(W * W * 4), index: number[] = [], shade = new Float32Array(W * W)
  for (const o of t.trees) {
    const a = (o.x - t.x) / step, b = (o.z - t.z) / step, R = 3
    for (let r = Math.max(0, Math.ceil(b - R)); r <= Math.min(n, b + R); r++) for (let c = Math.max(0, Math.ceil(a - R)); c <= Math.min(n, a + R); c++) shade[r * W + c] += cover(o.h, ((r - b) ** 2 + (c - a) ** 2) * step * step)
  }
  for (let r = 0; r < W; r++) for (let c = 0; c < W; c++) {
    const i = (r * W + c) * 3, x = t.x + c * step, z = t.z + r * step, p = world.project(x, z), a = p ? Math.abs(p.d) : 99
    const ground = t.covers[Math.min(n - 1, r) * n + Math.min(n - 1, c)]
    pos[i] = x
    pos[i + 1] = world.height(x, z, p) - (a < 5.6 ? 0.55 : 0)
    pos[i + 2] = z
    kind.set([a, ground === 1 || ground === 3 ? 1 : 0, ground === 4 ? 1 : 0, 1 - Math.exp(-shade[r * W + c])], (r * W + c) * 4)
    if (r < n && c < n) index.push(r * W + c, (r + 1) * W + c, r * W + c + 1, r * W + c + 1, (r + 1) * W + c, (r + 1) * W + c + 1)
  }
  return build(pos, kind, index, material)
}

function build(pos: Float32Array, kind: Float32Array, index: number[], material: THREE.Material) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('kind', new THREE.BufferAttribute(kind, 4))
  g.setIndex(index)
  g.computeVertexNormals()
  const m = new THREE.Mesh(g, material)
  m.receiveShadow = true
  return m
}

const ACROSS = [-7, -6.2, -5.5, -4.9, -4.4, -3.9, -3.4, -2.6, -1.7, -0.95, 0, 0.95, 1.7, 2.6, 3.4, 3.9, 4.4, 4.9, 5.5, 6.2, 7]
export const STRIP = 64
/** A piece of road with its ditches, starting at `s`. */
export function roadMesh(world: World, s: number, material: THREE.Material) {
  const rows = STRIP + 1, cols = ACROSS.length
  const pos = new Float32Array(rows * cols * 3), kind = new Float32Array(rows * cols * 4), index: number[] = []
  for (let r = 0; r < rows; r++) {
    const p = world.at(Math.min(world.length, s + r))
    for (let c = 0; c < cols; c++) {
      const d = ACROSS[c], i = (r * cols + c) * 3, x = p.x + p.dz * d, z = p.z - p.dx * d
      const q = world.project(x, z)
      pos[i] = x
      pos[i + 1] = world.height(x, z, q) - (Math.abs(d) > 6.5 ? 0.3 : 0)
      pos[i + 2] = z
      let shade = 0
      for (const o of world.solids(x, z, 7)) if ('h' in o) shade += cover(o.h, (o.x - x) ** 2 + (o.z - z) ** 2)
      kind.set([q ? q.d : d, 0, 0, 1 - Math.exp(-shade)], (r * cols + c) * 4)
      if (r < rows - 1 && c < cols - 1) index.push(r * cols + c, (r + 1) * cols + c, r * cols + c + 1, r * cols + c + 1, (r + 1) * cols + c, (r + 1) * cols + c + 1)
    }
  }
  return build(pos, kind, index, material)
}

/** Lakes and streams in a tile, as flat squares at the surveyed water level. */
export function waterMesh(t: Tile, n: number, step: number, material: THREE.Material) {
  const pos: number[] = []
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (t.covers[r * n + c] !== 2) continue
    const x = t.x + c * step, z = t.z + r * step, h = (a: number, b: number) => t.heights[b * (n + 1) + a] - 0.12
    pos.push(x, h(c, r), z, x, h(c, r + 1), z + step, x + step, h(c + 1, r), z, x + step, h(c + 1, r), z, x, h(c, r + 1), z + step, x + step, h(c + 1, r + 1), z + step)
  }
  if (!pos.length) return
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  return new THREE.Mesh(g, material)
}

/** Everything beyond the tiles: the real hills at 64 m, with the forest's height on top. */
export function farMesh(world: World, look: Look) {
  const K = 2, cols = Math.floor(world.farCols / K), rows = Math.floor(world.farRows / K)
  const pos = new Float32Array(rows * cols * 3), color = new Float32Array(rows * cols * 3), index: number[] = []
  const tree = new THREE.Color(look.canopy), field = new THREE.Color(look.field).multiplyScalar(look.snow ? 0.85 : 0.36), water = new THREE.Color(look.water), c = new THREE.Color()
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    const i = r * cols + q, x = world.box[0] + (q * K + 1) * 32, z = world.box[1] + (r * K + 1) * 32
    const f = world.forest(x, z), wooded = f.kind === 0 || f.kind === 4
    const inside = [[0, 0], [70, 0], [-70, 0], [0, 70], [0, -70], [50, 50], [-50, 50], [50, -50], [-50, -50]].some(([a, b]) => world.hasTile(x + a, z + b))
    pos[i * 3] = x
    pos[i * 3 + 1] = world.farHeight(x, z) + (inside ? -9 : wooded ? 10 + ((i * 7919) % 13) * 0.5 : 0)
    pos[i * 3 + 2] = z
    c.copy(f.kind === 2 ? water : wooded ? tree : field).multiplyScalar(0.8 + ((i * 104729) % 17) / 42)
    c.toArray(color, i * 3)
    if (r < rows - 1 && q < cols - 1) index.push(i, i + cols, i + 1, i + 1, i + cols, i + cols + 1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.BufferAttribute(color, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  const m = new THREE.MeshLambertMaterial({ vertexColors: true })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt;${NOISE}`)
      // Treetops, as light and dark specks that stand upright
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat tops = n2(vec2(vAt.x + vAt.z * .6, vAt.z - vAt.x * .6) * .17) * .6 + n2(vAt.xz * .055) * .4; diffuseColor.rgb *= .45 + 1.05 * tops;')
  }
  return new THREE.Mesh(g, m)
}

/** Wooden houses with gable roofs, boarded walls, and white trim, in the usual Finnish colors. */
export function houseMeshes(world: World, look: Look) {
  const group = new THREE.Group()
  // The yellow house by the jump is what everyone remembers about this road.
  const paints = [0x74241a, 0xc9a23c, 0x74241a, 0xc4bfb0, 0x681f16, 0x857659]
  /** Draws boards or roof sheets into a plain material, with weather on them. */
  const worn = (color: number, roughness: number, kind: 'boards' | 'roof' | 'plain') => {
    const m = new THREE.MeshStandardMaterial({ color, roughness })
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt, vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position; vN = normal;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt, vN;${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
        float run = abs(vN.x) > abs(vN.z) ? vAt.z : vAt.x, streak = n2(vec2(run * 9., vAt.y * .5)) * .6 + n2(vec2(run * 2., vAt.y * 1.3)) * .4, fine = 1. - smoothstep(.02, .09, fwidth(run));
        ${kind === 'boards' ? `float board = run / .145, joint = abs(fract(board) - .5) * 2.; diffuseColor.rgb *= (.8 + .3 * h2(vec2(floor(board), 3.))) * mix(.92, mix(1.12, .3, smoothstep(.72, .97, joint)), fine) * (.72 + .42 * streak) * mix(.55, 1., smoothstep(-.1, 1.1, vAt.y + streak * .5));
          if (vAt.y < .32) diffuseColor.rgb = vec3(.3, .29, .27) * (.7 + .5 * streak);`
        : kind === 'roof' ? `float rib = abs(fract(vAt.x / .42) - .5) * 2.; diffuseColor.rgb *= (.65 + .6 * streak) * mix(1., mix(.75, 1.25, smoothstep(.8, .95, rib)), fine);` : 'diffuseColor.rgb *= .78 + .3 * streak;'}`)
    }
    m.customProgramCacheKey = () => kind
    return m
  }
  const roof = worn(look.snow ? 0xe8eef6 : 0x3b3937, 0.7, look.snow ? 'plain' : 'roof'), trim = worn(0xdedacd, 0.75, 'plain'), brick = worn(0x6a4032, 0.95, 'plain'), glass = new THREE.MeshStandardMaterial({ color: 0x0c1216, roughness: 0.06, metalness: 0.2 })
  const walls = paints.map((c) => worn(c, 0.88, 'boards'))
  world.houses.forEach((h, i) => {
    if (h.l < 3 || h.w < 2.5) return
    const g = new THREE.Group(), tall = Math.min(6, 2.6 + Math.min(h.w, h.l) * 0.14), rise = Math.min(4.2, h.w * 0.36)
    const add = (m: THREE.Material, w: number, t: number, d: number, x: number, y: number, z: number) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, t, d), m); o.position.set(x, y, z); g.add(o); return o }
    const end = new THREE.Shape([[-h.w / 2, -1.5], [h.w / 2, -1.5], [h.w / 2, tall], [0, tall + rise], [-h.w / 2, tall]].map(([x, y]) => new THREE.Vector2(x, y)))
    g.add(new THREE.Mesh(new THREE.ExtrudeGeometry(end, { depth: h.l, bevelEnabled: false }).translate(0, 0, -h.l / 2).rotateY(Math.PI / 2), walls[i % walls.length]))
    const slope = Math.hypot(h.w / 2, rise) + 0.55, tilt = Math.atan2(rise, h.w / 2)
    /** A window with a frame, a sill, and a cross. `turn` puts it on a gable. */
    const pane = (x: number, y: number, z: number, turn: boolean) => {
      const f = (m: THREE.Material, w: number, t: number, d: number, dx = 0, dy = 0) => (turn ? add(m, d, t, w, x, y + dy, z + dx) : add(m, w, t, d, x + dx, y + dy, z))
      f(glass, 1, 1.25, 0.05)
      for (const s of [-1, 1]) { f(trim, 0.13, 1.5, 0.13, s * 0.55); f(trim, 1.2, 0.13, 0.13, 0, s * 0.68) }
      f(trim, 0.05, 1.25, 0.09); f(trim, 1, 0.05, 0.09, 0, 0.2)
    }
    for (const side of [-1, 1]) {
      const m = add(roof, h.l + 1, look.snow ? 0.34 : 0.1, slope, 0, tall + rise / 2 + (look.snow ? 0.2 : 0.06), (side * h.w) / 4)
      m.rotation.x = side * tilt
      for (const e of [-1, 1]) { const b = add(trim, 0.05, 0.2, slope, e * (h.l / 2 + 0.5), tall + rise / 2 - 0.04, (side * h.w) / 4); b.rotation.x = side * tilt; add(trim, 0.14, tall + 1.3, 0.14, e * h.l / 2, (tall - 1.3) / 2 + 0.3, (side * h.w) / 2) }
      for (let x = -h.l / 2 + 1.7; x < h.l / 2 - 1.2; x += 3) pane(x, 1.75, (side * h.w) / 2, false)
      for (let z = -h.w / 2 + 1.6; z < h.w / 2 - 1.2; z += 2.9) pane((side * h.l) / 2, 1.75, z, true)
      if (rise > 2) pane((side * h.l) / 2, tall + 0.65, 0, true)
    }
    if (h.l > 7) add(brick, 0.7, 1.7, 0.7, h.l * 0.18, tall + rise + 0.35, 0.3)
    g.position.set(h.x, world.ground(h.x, h.z), h.z)
    g.rotation.y = h.turn
    // Far fewer draw calls: one mesh for each material.
    g.updateMatrixWorld(true)
    const by = new Map<THREE.Material, THREE.BufferGeometry[]>(), back = g.matrixWorld.clone().invert()
    for (const o of g.children as THREE.Mesh[]) { const k = o.material as THREE.Material, q = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry; q.applyMatrix4(back.clone().multiply(o.matrixWorld)); by.set(k, [...(by.get(k) ?? []), q]) }
    g.clear()
    for (const [m, list] of by) { const o = new THREE.Mesh(mergeGeometries(list)!, m); o.castShadow = o.receiveShadow = true; g.add(o) }
    group.add(g)
  })
  return group
}
