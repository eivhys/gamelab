import * as THREE from 'three'
import type { Rock, Tile, Tree, World } from '../world'
import type { Look } from './look'
import { IN_NEAR_MAP, NOISE, occlude } from './light'

const ease = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const seeded = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

export type PlantMaps = { boughs: THREE.Texture; boughsN: THREE.Texture; bark: THREE.Texture; meadow: THREE.Texture; rock: THREE.Texture; rockN: THREE.Texture }
type Head = { name: string; top: number; sheets: number; boughs: number; wood: [number, number][] }
type Shape = { sheets: number; boughs: Int16Array; wood: { pos: Int16Array; index: Uint16Array; uv?: Uint16Array }[] }

/** Reads trees.bin: nine trees and six rocks, made by tools/build-trees. */
function read(raw: ArrayBuffer) {
  const size = new DataView(raw).getUint32(0, true), head: Head[] = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size)))
  let at = 4 + size
  const take = <T>(A: { new (b: ArrayBuffer, o: number, n: number): T; BYTES_PER_ELEMENT: number }, n: number) => { const a = new A(raw, at, n); at += n * A.BYTES_PER_ELEMENT; return a }
  return head.map((h): Shape => {
    const wood = h.wood.map(([p, i]) => ({ pos: take(Int16Array, p), index: take(Uint16Array, i), uv: h.name === 'rock' ? take(Uint16Array, (p / 3) * 2) : undefined }))
    return { sheets: h.sheets, wood, boughs: take(Int16Array, h.boughs * 13) }
  })
}

/** Trees use models up close, simpler models from here... */
const SIMPLE = 24
/** ...and photographs of the models from here on. */
const NEAR = 58
const BLEND = 6
const VIEWS = 6, TALL = 384, WIDE = 0.62, CELL = Math.round(TALL * WIDE)
const VARIANTS = 3

/** The boughs of a tree that is 1 unit tall: each one is a bent card with a photographed branch on it. */
function crown(shape: Shape, row: number, simple: boolean, rand: () => number) {
  const pos: number[] = [], normal: number[] = [], uv: number[] = [], shade: number[] = [], index: number[] = []
  const B = shape.boughs, n = B.length / 13, c = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), up = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3()
  const wide = new Float32Array(24)
  for (let i = 0; i < n; i++) { const y = Math.min(23, Math.max(0, Math.floor((B[i * 13 + 1] / 30000) * 24))); wide[y] = Math.max(wide[y], Math.hypot(B[i * 13], B[i * 13 + 2]) / 30000) }
  const grow = simple ? 1.38 : 1.08
  for (let i = 0; i < n; i++) {
    const o = i * 13, get = (v: THREE.Vector3, k: number) => v.set(B[o + k], B[o + k + 1], B[o + k + 2]).divideScalar(30000), luck = rand(), cell = Math.floor(rand() * 4), flip = rand() < 0.5 ? -1 : 1, tone = 0.72 + rand() * 0.5
    if (simple && luck < 0.5) continue
    get(c, 0); get(a, 3).multiplyScalar(grow); get(b, 6).multiplyScalar(grow * flip); get(up, 9)
    const thick = up.length(), bend = B[o + 12] / 30000, R = Math.max(0.03, wide[Math.min(23, Math.max(0, Math.floor(c.y * 24)))])
    // Light barely reaches the middle of a crown.
    const deep = 0.38 + 0.62 * ease(0.05, 0.85, Math.hypot(c.x, c.z) / R) * (0.75 + 0.25 * c.y)
    for (let sheet = 0; sheet < (simple ? 1 : shape.sheets); sheet++) {
      const side = sheet ? up.clone().setLength(Math.max(thick, b.length() * 0.7)) : b, s0 = pos.length / 3
      for (let r = 0; r < 3; r++) for (const k of [-1, 1]) {
        const t = r - 1
        p.copy(c).addScaledVector(a, t).addScaledVector(side, k)
        if (!sheet) p.addScaledVector(up, (bend * (t * t - 0.4) * a.length()) / Math.max(thick, 0.004) * 0.6)
        pos.push(p.x, p.y, p.z)
        // A crown shades like one soft shape, with the boughs as detail on it.
        q.set(p.x / R, 0.55 + (p.y - 0.5) * 0.7, p.z / R).normalize().addScaledVector(up, 0.5 / Math.max(thick, 1e-4)).normalize()
        normal.push(q.x, q.y, q.z)
        uv.push((cell + 0.5 + k * 0.497) / 4, 1 - (row + 0.5 - t * 0.497) / 4)
        shade.push(deep, tone, c.y * 0.6 + r * 0.2)
      }
      for (let r = 0; r < 2; r++) { const k = s0 + r * 2; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2) }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 3)); g.setIndex(index)
  return g
}
function wood(shape: Shape, which: number, k = 1 / 30000) {
  const w = shape.wood[which], g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(Float32Array.from(w.pos, (v) => v * k), 3))
  if (w.uv) g.setAttribute('uv', new THREE.BufferAttribute(w.uv, 2, true))
  g.setIndex(new THREE.BufferAttribute(w.index, 1))
  g.computeVertexNormals()
  return g
}

const swap = (s: string, pairs: [string, string][]) => pairs.reduce((t, [a, b]) => { if (!t.includes(a)) throw new Error(`Shader part is missing: ${a}`); return t.replace(a, b) }, s)

/** Leaves let light through: they glow when the sun is behind them. */
const LEAF = `#include <lights_lambert_pars_fragment>
  uniform float glow;
  void RE_Direct_Leaf(const in IncidentLight l, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 c, const in LambertMaterial m, inout ReflectedLight r) {
    float d = dot(n, l.direction), wrap = max(0., (d + .35) / 1.35), through = pow(max(0., -dot(v, l.direction)), 3.) * .75 + max(0., -d) * .22;
    r.directDiffuse += wrap * wrap * l.color * BRDF_Lambert(m.diffuseColor) + through * glow * l.color * BRDF_Lambert(m.diffuseColor * vec3(1.25, 1.2, .55)); }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Leaf`

export function createPlants(renderer: THREE.WebGLRenderer, world: World, raw: ArrayBuffer, maps: PlantMaps, look: Look, toSun: THREE.Vector3) {
  const shapes = read(raw), rand = seeded(77)
  const eye = { value: new THREE.Vector3() }, time = { value: 0 }, glow = { value: look.snow ? 0.15 : 1 }
  const TINT = [look.pine, look.spruce, look.birch].map((c) => new THREE.Color(c)), ROW = [0, 1, look.bareBirch ? 3 : 2]
  TINT[0].multiplyScalar(1.6)
  const trees = Array.from({ length: 9 }, (_, v) => {
    const kind = Math.floor(v / VARIANTS), s = shapes[v]
    return { kind, crowns: [crown(s, ROW[kind], false, rand), crown(s, ROW[kind], true, rand)], woods: [wood(s, 0), wood(s, 1)] }
  })

  const SNOW = look.snow ? 'float snowy = smoothstep(.38, .95, vUp.y * .9 + (n2(vSpot.xz * 2.1 + vSpot.y * 1.7) - .5) * 1.5);' : 'float snowy = 0.;'
  /** What the models and their photographs have in common: how a leaf or a trunk is colored. */
  const leafColor = `vec4 leaf = texture2D(map, vMapUv);
    float grown = max(0., length(fwidth(vMapUv * vec2(textureSize(map, 0)))) - 1.); leaf.a *= 1. + min(3., grown) * .32;
    leaf.rgb *= tint * vShade.y * vShade.x; ${SNOW} leaf.rgb = mix(leaf.rgb, vec3(.82, .87, .95) * (.55 + .45 * vShade.x), snowy * .8);`
  const barkColor = `float a = atan(vRound.y, vRound.x) / 6.2831853; vec2 at = vec2(a + .5, vSpot.y * barkScale), dx = dFdx(vSpot.xy) * barkScale, dy = dFdy(vSpot.xy) * barkScale;
    vec3 trunk = textureGrad(bark, vec2((column + clamp(at.x, .004, .996)) / 3., at.y), vec2(length(dx), dx.y) * vec2(.33, 1.), vec2(length(dy), dy.y) * vec2(.33, 1.)).rgb;
    // Old pines turn orange toward the top, and birches are black and cracked at the foot.
    if (column < .5) trunk = mix(trunk * vec3(.9, .82, .75), trunk * vec3(1.9, 1.15, .7), smoothstep(.25, .6, vHigh));
    if (column > 1.5) trunk *= mix(vec3(.3, .28, .26), vec3(1.), smoothstep(.0, .09, vHigh + (n2(vec2(a * 9., vSpot.y * 2.)) - .5) * .06)) * mix(1., .55, smoothstep(.55, .95, vHigh));
    trunk *= mix(.5, 1., smoothstep(0., .05, vHigh)); ${look.snow ? 'trunk = mix(trunk, vec3(.85, .89, .95), smoothstep(.42, .7, vRound.x * .7 + vRound.y * .3 + (n2(vec2(a * 14., vSpot.y * 3.)) - .5) * .5) * .75);' : ''}`

  // How the edge between two detail levels dissolves
  const DISSOLVE = 'float grainAt = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715))));'
  const place = `vec3 base = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz; float farAway = distance(base.xz, eye.xz);`
  const sway = `float gust = sin(time * 1.1 + base.x * .13 + base.z * .09) * .6 + sin(time * 2.7 + base.x * .5) * .25; `

  const leafMaterial = (kind: number, level: number) => {
    const m = new THREE.MeshLambertMaterial({ map: maps.boughs, normalMap: maps.boughsN, normalScale: new THREE.Vector2(0.9, 0.9), alphaTest: 0.4, side: THREE.DoubleSide })
    m.alphaToCoverage = true
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { eye, time, glow, tint: { value: TINT[kind] } })
      s.vertexShader = swap(s.vertexShader, [['#include <common>', '#include <common>\nattribute vec3 shade; uniform vec3 eye; uniform float time; varying vec3 vShade; varying vec3 vUp; varying vec3 vSpot; varying float vFar;'],
        ['#include <begin_vertex>', `#include <begin_vertex>
          ${place} ${sway} float tallness = length(instanceMatrix[1].xyz); vFar = farAway; vShade = shade; vUp = normal; vSpot = position * tallness;
          transformed.xz += (gust * .004 * position.y * position.y + sin(time * 4.3 + shade.z * 40. + base.x) * .0009) * vec2(1., .6);`]])
      s.fragmentShader = swap(s.fragmentShader, [['#include <common>', `#include <common>\nuniform vec3 tint; varying vec3 vShade, vUp, vSpot; varying float vFar;${NOISE}`],
        ['#include <map_fragment>', `${DISSOLVE} ${level ? `if (vFar > ${NEAR}. - grainAt * ${BLEND}. || vFar < ${SIMPLE}. - grainAt * 4.) discard;` : `if (vFar > ${SIMPLE}. - grainAt * 4.) discard;`}
          ${leafColor} diffuseColor = leaf;`],
        ['#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); mat3 tbn = getTangentFrame(-vViewPosition, normal, vNormalMapUv); vec3 nonPerturbedNormal = normal;'],
        ['#include <lights_lambert_pars_fragment>', LEAF]])
      occlude(s, 'vShade.x')
    }
    m.customProgramCacheKey = () => `leaf${level}${look.snow}`
    return m
  }
  const woodMaterial = (kind: number, level: number) => {
    const m = new THREE.MeshLambertMaterial()
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { eye, time, bark: { value: maps.bark }, column: { value: kind }, barkScale: { value: 0.32 } })
      s.vertexShader = swap(s.vertexShader, [['#include <common>', '#include <common>\nuniform vec3 eye; uniform float time; varying vec2 vRound; varying vec3 vSpot; varying float vFar, vHigh;'],
        ['#include <begin_vertex>', `#include <begin_vertex>
          ${place} ${sway} vFar = farAway; vRound = normal.xz; vHigh = position.y; vSpot = position * length(instanceMatrix[1].xyz); transformed.xz += gust * .004 * position.y * position.y * vec2(1., .6);`]])
      s.fragmentShader = swap(s.fragmentShader, [['#include <common>', `#include <common>\nuniform sampler2D bark; uniform float column, barkScale; varying vec2 vRound; varying vec3 vSpot; varying float vFar, vHigh;${NOISE}`],
        ['#include <map_fragment>', `${DISSOLVE} ${level ? `if (vFar > ${NEAR}. - grainAt * ${BLEND}. || vFar < ${SIMPLE}. - grainAt * 4.) discard;` : `if (vFar > ${SIMPLE}. - grainAt * 4.) discard;`}
          ${barkColor} diffuseColor.rgb = trunk;`]])
      occlude(s, '(.45 + .55 * smoothstep(0., .5, vHigh))')
    }
    m.customProgramCacheKey = () => `wood${level}${look.snow}`
    return m
  }

  // Photograph every tree from six sides: its color in one picture, and which way everything faces in another.
  const COLS = Math.floor(4096 / CELL), ROWS = Math.ceil((9 * VIEWS) / COLS)
  const target = new THREE.WebGLRenderTarget(COLS * CELL, ROWS * TALL, { count: 2, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.NoColorSpace })
  target.textures.forEach((t) => { t.anisotropy = 4 })
  {
    const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-WIDE / 2, WIDE / 2, 1, 0, -3, 3)
    const shot = (leaf: boolean, kind: number) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.DoubleSide,
      uniforms: { map: { value: maps.boughs }, bark: { value: maps.bark }, tint: { value: TINT[kind] }, column: { value: kind }, barkScale: { value: 0.32 } },
      vertexShader: `${leaf ? 'attribute vec3 shade;' : ''} varying vec3 vShade, vUp, vSpot; varying vec2 vMapUv, vRound; varying float vHigh;
        void main() { vUp = normal; vSpot = position * 17.; vHigh = position.y; vRound = normal.xz; ${leaf ? 'vShade = shade; vMapUv = uv;' : ''} gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `layout(location = 0) out vec4 oColor; layout(location = 1) out vec4 oNormal; uniform sampler2D map, bark; uniform vec3 tint; uniform float column, barkScale;
        varying vec3 vShade, vUp, vSpot; varying vec2 vMapUv, vRound; varying float vHigh;${NOISE}
        void main() { ${leaf ? `${leafColor} if (leaf.a < .4) discard; vec3 k = leaf.rgb; float ao = vShade.x;` : `${barkColor} vec3 k = trunk; float ao = .45 + .55 * smoothstep(0., .5, vHigh);`}
          oColor = vec4(sqrt(k), 1.); oNormal = vec4(normalize(vUp) * .5 + .5, 1.); oNormal.a = 1.; }`,
    })
    renderer.setRenderTarget(target)
    renderer.setClearColor(0, 0)
    renderer.clear()
    renderer.autoClear = false
    target.scissorTest = true
    trees.forEach((t, v) => {
      const group = new THREE.Group(), a = new THREE.Mesh(t.crowns[0], shot(true, t.kind)), b = new THREE.Mesh(t.woods[0], shot(false, t.kind))
      group.add(a, b); scene.add(group)
      for (let k = 0; k < VIEWS; k++) {
        const i = v * VIEWS + k
        group.rotation.y = -(k / VIEWS) * Math.PI * 2
        target.viewport.set((i % COLS) * CELL, Math.floor(i / COLS) * TALL, CELL, TALL)
        target.scissor.copy(target.viewport)
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
      }
      scene.remove(group); a.material.dispose(); b.material.dispose()
    })
    renderer.autoClear = true
    renderer.setRenderTarget(null)
  }

  const picturePars = `attribute float variant; attribute float tone; attribute float turn; uniform vec3 eye; varying vec2 vA, vB; varying float vMix, vTone, vTurn, vFar, vHigh;
    vec2 cellAt(float view, vec2 at) { float i = variant * ${VIEWS}. + mod(view, ${VIEWS}.); return vec2((mod(i, ${COLS}.) + clamp(at.x, .004, .996)) / ${COLS}., (floor(i / ${COLS}.) + clamp(at.y, .003, .997)) / ${ROWS}.); }`
  const pictureAim = (to: string) => `vec3 base = instanceMatrix[3].xyz; vec3 to = ${to}; to.y = 0.; float farAway = length(eye.xz - base.xz); to = normalize(to);
    float view = (atan(to.x, to.z) - turn) / 6.2831853 * ${VIEWS}. + ${VIEWS * 2}.; vA = cellAt(floor(view), uv); vB = cellAt(floor(view) + 1., uv); vMix = fract(view); vTone = tone; vTurn = turn; vFar = farAway; vHigh = position.y;
    vec3 transformed = vec3(to.z, 0., -to.x) * position.x + vec3(0., position.y, 0.);`
  // Shadows usually come from the back of a surface, and these pictures always face the sun with their front.
  const picture = new THREE.MeshLambertMaterial({ alphaTest: 0.38, shadowSide: THREE.FrontSide })
  picture.alphaToCoverage = true
  const photos = { color: { value: target.textures[0] }, facing: { value: target.textures[1] } }
  picture.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { eye, glow, ...photos })
    s.vertexShader = swap(s.vertexShader, [['#include <common>', `#include <common>\n${picturePars}`], ['#include <begin_vertex>', `${pictureAim('eye - instanceMatrix[3].xyz')} if (farAway < ${NEAR - BLEND - 1}.) transformed *= 0.;`]])
    s.fragmentShader = swap(s.fragmentShader, [['#include <common>', '#include <common>\nuniform sampler2D color, facing; varying vec2 vA, vB; varying float vMix, vTone, vTurn, vFar, vHigh;'],
      ['#include <map_fragment>', `${DISSOLVE} if (vFar < ${NEAR}. - grainAt * ${BLEND}.) discard;
        // Two neighboring views dissolve into each other, so a tree turns smoothly as you pass.
        vec2 seen = smoothstep(.44, .56, vMix) > fract(grainAt * 7.13) ? vB : vA; vec2 dx = dFdx(vA), dy = dFdy(vA); vec4 k = textureGrad(color, seen, dx, dy);
        // Thin branches fade out in smaller mipmaps. This keeps distant trees full.
        float grown = max(0., length(fwidth(vA * vec2(textureSize(color, 0)))) - 1.); k.rgb /= max(k.a, .05); k.a *= 1. + min(4., grown) * .4; diffuseColor = vec4(k.rgb * k.rgb * vTone, min(1., k.a));`],
      ['#include <normal_fragment_begin>', `vec4 f = textureGrad(facing, seen, dx, dy); vec3 o = f.xyz / max(f.a, .05) * 2. - 1.; float cs = cos(vTurn), sn = sin(vTurn);
        vec3 normal = normalize((viewMatrix * vec4(o.x * cs + o.z * sn, o.y, -o.x * sn + o.z * cs, 0.)).xyz); vec3 nonPerturbedNormal = normal;`],
      ['#include <lights_lambert_pars_fragment>', LEAF]])
    // Little light reaches the foot of a forest.
    occlude(s, '(.4 + .6 * smoothstep(0., .7, vHigh))')
  }
  // In the sun's eyes, the pictures turn toward the sun.
  const pictureShadow = new THREE.MeshDepthMaterial({ alphaTest: 0.4 })
  pictureShadow.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { eye, ...photos, toSun: { value: toSun } })
    s.vertexShader = swap(s.vertexShader, [['#include <common>', `#include <common>\nuniform vec3 toSun;\n${picturePars}`], ['#include <begin_vertex>', `${pictureAim('toSun')} if (${IN_NEAR_MAP} && farAway < ${NEAR}.) transformed *= 0.;`]])
    s.fragmentShader = swap(s.fragmentShader, [['#include <common>', '#include <common>\nuniform sampler2D color; varying vec2 vA;'], ['#include <map_fragment>', 'diffuseColor.a = texture2D(color, vA).a * 1.3;']])
  }
  const card = new THREE.PlaneGeometry(WIDE, 1).translate(0, 0.5, 0)
  // Young spruces have branches down to the ground, and tall ones a bare foot.
  const variantOf = (t: Tree) => t.kind * VARIANTS + (t.kind === 1 ? (t.h > 21 && t.turn % 1 < 0.5 ? 2 : Math.floor(t.turn * 10) % 2) : Math.floor(t.turn * 10) % VARIANTS)
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), scale = new THREE.Vector3()

  function distant(t: Tile) {
    const g = card.clone(), n = t.trees.length
    const variant = new Float32Array(n), tone = new Float32Array(n), turn = new Float32Array(n), mesh = new THREE.InstancedMesh(g, picture, n)
    q.identity()
    t.trees.forEach((o, i) => {
      variant[i] = variantOf(o)
      tone[i] = 0.78 + ((o.turn * 37) % 1) * 0.44
      turn[i] = o.turn
      mesh.setMatrixAt(i, m4.compose(v.set(o.x, o.y - 0.1, o.z), q, scale.setScalar(o.h)))
    })
    for (const [k, a] of Object.entries({ variant, tone, turn })) g.setAttribute(k, new THREE.InstancedBufferAttribute(a, 1))
    mesh.computeBoundingSphere()
    mesh.customDepthMaterial = pictureShadow
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }

  // The near shadow map holds the models and the pictures beyond them, and the far one holds only pictures.
  const nearOnly = (m: THREE.MeshDepthMaterial) => { m.onBeforeCompile = (s) => { s.vertexShader = swap(s.vertexShader, [['#include <begin_vertex>', `#include <begin_vertex>\nif (!(${IN_NEAR_MAP})) transformed *= 0.;`]]) }; return m }
  const leafShadow = nearOnly(new THREE.MeshDepthMaterial({ map: maps.boughs, alphaTest: 0.4, side: THREE.DoubleSide })), woodShadow = nearOnly(new THREE.MeshDepthMaterial())
  const MOST = 420, group = new THREE.Group()
  const close = [0, 1].map((level) => {
    const leaf = [0, 1, 2].map((k) => leafMaterial(k, level)), bole = [0, 1, 2].map((k) => woodMaterial(k, level))
    return trees.map((t) => [new THREE.InstancedMesh(t.crowns[level], leaf[t.kind], MOST), new THREE.InstancedMesh(t.woods[level], bole[t.kind], MOST)].map((m, i) => {
      m.count = 0
      m.frustumCulled = false
      m.castShadow = m.receiveShadow = true
      m.customDepthMaterial = i ? woodShadow : leafShadow
      group.add(m)
      return m
    }))
  })
  const rocky = new THREE.MeshStandardMaterial({ map: maps.rock, normalMap: maps.rockN, roughness: 0.95 })
  rocky.onBeforeCompile = (s) => {
    if (look.snow) {
      s.vertexShader = swap(s.vertexShader, [['#include <common>', '#include <common>\nvarying vec3 vUp;'], ['#include <begin_vertex>', '#include <begin_vertex>\nvUp = normal;']])
      s.fragmentShader = swap(s.fragmentShader, [['#include <common>', '#include <common>\nvarying vec3 vUp;'], ['#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .9, .96), smoothstep(.2, .55, vUp.y));']])
    }
    occlude(s, '1.')
  }
  const rocks = shapes.slice(9).map((r) => { const m = new THREE.InstancedMesh(wood(r, 0), rocky, 60); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.count = 0; group.add(m); return m })
  const last = new THREE.Vector3(1e9, 0, 0)

  /** Picks which trees are models this frame. */
  function update(camera: THREE.Vector3, seconds: number) {
    eye.value.copy(camera)
    time.value = seconds
    if (last.distanceToSquared(camera) < 4) return
    last.copy(camera)
    for (const m of [...close.flat(2), ...rocks]) m.count = 0
    for (const o of world.solids(camera.x, camera.z, NEAR + 4)) {
      const d = Math.hypot(o.x - camera.x, o.z - camera.z)
      if (d > NEAR + 3) continue
      q.setFromAxisAngle(up, o.turn)
      if ('h' in o) {
        m4.compose(v.set(o.x, o.y - 0.08, o.z), q, scale.setScalar(o.h))
        const t = variantOf(o)
        for (const level of [0, 1]) if (level ? d > SIMPLE - 8 : d < SIMPLE + 3) for (const m of close[level][t]) if (m.count < MOST) m.setMatrixAt(m.count++, m4)
      } else {
        const m = rocks[Math.floor(o.turn * 100) % rocks.length]
        if (m.count < 60) m.setMatrixAt(m.count++, m4.compose(v.set(o.x, o.y, o.z), q, scale.setScalar((o as Rock).r * 0.95)))
      }
    }
    for (const m of [...close.flat(2), ...rocks]) m.instanceMatrix.needsUpdate = true
  }

  // Grass, ferns, and shrubs along the road: three crossed pictures for each clump.
  const clumps = [0, 1, 2, 3].map((cell) => {
    const g = new THREE.BufferGeometry(), pos: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = []
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI + 0.3, s = i * 4
      for (const [x, y] of [[-0.7, 0], [0.7, 0], [-0.7, 0.7], [0.7, 0.7]]) {
        pos.push(x * Math.cos(a), y - 0.03, x * Math.sin(a)); normal.push(x * Math.cos(a) * 0.35, 1, x * Math.sin(a) * 0.35)
        uv.push(((cell % 2) + 0.5 + (x / 1.4) * 0.994) / 2, 1 - ((cell >> 1) + 0.996 - (y / 0.7) * 0.99) / 2)
      }
      index.push(s, s + 1, s + 2, s + 1, s + 3, s + 2)
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index)
    return g
  })
  const blades = new THREE.MeshLambertMaterial({ map: maps.meadow, alphaTest: 0.36, side: THREE.DoubleSide })
  blades.alphaToCoverage = true
  blades.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { eye, time, glow })
    s.vertexShader = swap(s.vertexShader, [['#include <common>', '#include <common>\nuniform vec3 eye; uniform float time; varying float vLow, vFar;'],
      ['#include <begin_vertex>', `vec3 base = instanceMatrix[3].xyz; vFar = distance(eye.xz, base.xz); vLow = position.y; vec3 transformed = position * (1. - smoothstep(95., 135., vFar + fract(base.x * 7.) * 20.));
        transformed.xz += position.y * position.y * (sin(time * 1.7 + base.x * .4 + base.z * .3) * .14 + sin(time * 5.1 + base.x * 2.) * .04) * vec2(1., .5);`]])
    s.fragmentShader = swap(s.fragmentShader, [['#include <common>', '#include <common>\nvarying float vLow, vFar;'],
      ['#include <map_fragment>', '#include <map_fragment>\nfloat grown = max(0., length(fwidth(vMapUv * vec2(textureSize(map, 0)))) - 1.); diffuseColor.a *= 1. + min(3., grown) * .35; diffuseColor.rgb *= mix(2.1, 1.1, smoothstep(0., .22, vLow));'],
      ['#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'], ['#include <lights_lambert_pars_fragment>', LEAF]])
    occlude(s, '(.45 + .55 * smoothstep(0., .3, vLow))')
  }
  const RED = new THREE.Color(1.3, 0.72, 0.45), WITHERED = new THREE.Color(0.85, 0.72, 0.62), GRASS = new THREE.Color(look.grass), c = new THREE.Color()
  /** Undergrowth beside one strip of road. */
  function undergrowth(s0: number, length: number) {
    const g = new THREE.Group(), rand = seeded(Math.floor(s0) + 17)
    if (look.snow) return g
    const n = Math.round(length * 34), meshes = clumps.map((k) => new THREE.InstancedMesh(k, blades, n)), used = [0, 0, 0, 0]
    for (let i = 0; i < n; i++) {
      const p = world.at(s0 + rand() * length), d = (3.75 + rand() ** 1.6 * 21) * (rand() < 0.5 ? -1 : 1), x = p.x + p.dz * d, z = p.z - p.dx * d
      const on = world.project(x, z), cover = world.coverAt(x, z), a = Math.abs(on?.d ?? 99), open = cover === 1 || cover === 3
      if (a < 3.7 || cover === 2 || cover === 4) continue
      const luck = rand(), verge = a < 7
      const kind = open ? (luck < 0.8 ? 0 : 1) : verge ? (a < 4.6 ? 0 : luck < 0.55 ? 0 : luck < 0.8 ? 1 : luck < 0.9 ? 2 : 3) : luck < 0.3 ? 2 : luck < 0.6 ? 3 : luck < 0.75 ? 0 : 1
      const size = (a < 4.6 ? 0.42 : kind === 0 ? 0.95 : 0.85) * (0.6 + rand() * 0.7)
      const m = meshes[kind]
      m.setMatrixAt(used[kind], m4.compose(v.set(x, world.height(x, z, on), z), q.setFromAxisAngle(up, rand() * 7), scale.set(size * 1.15, size * (0.75 + rand() * 0.5), size * 1.15)))
      c.copy(GRASS).multiplyScalar(0.72 + rand() * 0.56)
      if (kind === 1) c.multiplyScalar(1.7)
      if (kind > 1 && look.floor === 'leaves') c.multiply(look.bareBirch ? WITHERED : RED)
      m.setColorAt(used[kind]++, c)
    }
    meshes.forEach((m, i) => { m.count = used[i]; m.receiveShadow = true; m.computeBoundingSphere(); g.add(m) })
    return g
  }
  return { group, distant, undergrowth, update, dispose: () => target.dispose() }
}
