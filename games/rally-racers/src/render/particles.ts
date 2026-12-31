import * as THREE from 'three'
import type { V3 } from '../car'
import { AIR, AIR_PARS } from './air'
import type { Look } from './look'

const GRIT = 900, PUFFS = 1400
/** How fast the air itself moves, in meters a second. */
const WIND = [0.7, 0.05, 0.4]

/** Four puffs of dust in one picture: which way each spot faces in red, green, and blue, and how thick it is in alpha. */
function puffPicture() {
  const N = 256, S = N * 2, data = new Uint8Array(S * S * 4), thick = new Float32Array(N * N)
  let seed = 9
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  const grid = Float32Array.from({ length: 4096 }, rand), at = (x: number, y: number) => grid[((y & 63) << 6) | (x & 63)]
  const noise = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v)
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
  }
  for (let cell = 0; cell < 4; cell++) {
    const blobs = Array.from({ length: 9 }, () => { const a = rand() * 7, r = Math.sqrt(rand()) * 0.48; return [Math.cos(a) * r, Math.sin(a) * r, 0.26 + rand() * 0.22] })
    const off = cell * 17.3
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = (x / (N - 1)) * 2 - 1, v = (y / (N - 1)) * 2 - 1
      let billow = 0, k = 0.5, f = 2.6
      // Folded noise has the round lumps and sharp creases of rolling dust.
      for (let o = 0; o < 5; o++) { billow += Math.abs(noise(u * f + off + 20, v * f + off + 20) * 2 - 1) * k; k *= 0.5; f *= 2.1 }
      let body = 0
      for (const [bx, by, br] of blobs) body += Math.exp(-((u - bx) ** 2 + (v - by) ** 2) / (br * br))
      const edge = Math.min(1, Math.max(0, (1 - Math.hypot(u, v)) * 2.6))
      thick[y * N + x] = Math.max(0, Math.min(1, body * 0.42 * (1.15 - billow * 1.25))) * edge * edge * (3 - 2 * edge)
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const t = (a: number, b: number) => thick[Math.min(N - 1, Math.max(0, b)) * N + Math.min(N - 1, Math.max(0, a))]
      const u = (x / (N - 1)) * 2 - 1, v = (y / (N - 1)) * 2 - 1
      const nx = u * 0.8 - (t(x + 3, y) - t(x - 3, y)) * 2.2, ny = v * 0.8 - (t(x, y + 3) - t(x, y - 3)) * 2.2, l = Math.hypot(nx, ny, 0.8)
      const i = ((y + (cell >> 1) * N) * S + x + (cell & 1) * N) * 4
      data.set([(nx / l) * 127 + 128, (ny / l) * 127 + 128, (0.8 / l) * 127 + 128, thick[y * N + x] * 255], i)
    }
  }
  const t = new THREE.DataTexture(data, S, S)
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}

/** Stones and snowflakes: small, hard, and part of the scene. */
function createGrit() {
  const pos = new Float32Array(GRIT * 3), tint = new Float32Array(GRIT * 4), size = new Float32Array(GRIT)
  const vel = new Float32Array(GRIT * 3), info = new Float32Array(GRIT * 4) // age, life, gravity, alpha
  const g = new THREE.BufferGeometry(), scale = { value: 800 }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('tint', new THREE.BufferAttribute(tint, 4))
  g.setAttribute('size', new THREE.BufferAttribute(size, 1))
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { scale },
    vertexShader: `attribute vec4 tint; attribute float size; varying vec4 vTint; uniform float scale;
      void main() { vec4 p = modelViewMatrix * vec4(position, 1.); vTint = tint; vTint.a *= smoothstep(.4, 3.2, -p.z);
        gl_Position = projectionMatrix * p; gl_PointSize = size * scale / max(.1, -p.z); if (tint.a <= 0.) gl_Position = vec4(2., 2., 2., 1.); }`,
    fragmentShader: 'varying vec4 vTint; void main() { if (length(gl_PointCoord * 2. - 1.) > .8) discard; gl_FragColor = vTint; }',
  }))
  points.frustumCulled = false
  points.renderOrder = 5
  let next = 0
  return {
    points,
    add(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: THREE.Color, o: { size: number; life: number; fall: number; alpha: number }) {
      const i = next
      next = (next + 1) % GRIT
      pos.set([x, y, z], i * 3); vel.set([vx, vy, vz], i * 3)
      tint.set([c.r, c.g, c.b, 0], i * 4); info.set([0, o.life, o.fall, o.alpha], i * 4)
      size[i] = o.size
    },
    update(dt: number) {
      scale.value = innerHeight * Math.min(devicePixelRatio, 2) * 0.9
      for (let i = 0; i < GRIT; i++) {
        const k = i * 4, j = i * 3, life = info[k + 1]
        if (!life) continue
        const age = (info[k] += dt)
        if (age > life) { info[k + 1] = tint[k + 3] = 0; continue }
        vel[j + 1] -= info[k + 2] * dt
        for (let a = 0; a < 3; a++) pos[j + a] += vel[j + a] * dt
        tint[k + 3] = info[k + 3] * Math.min(1, age * 12) * (1 - age / life)
      }
      for (const a of Object.values(g.attributes)) a.needsUpdate = true
    },
  }
}

type Puff = { size: number; grown: number; life: number; alpha: number; rise?: number; drag?: number }

/**
 * Dust, spray, and smoke. The lens draws these after the scene, at half size, so that they can read how far away everything is and
 * fade out where they touch it. The sun lights each puff from its side, trees shade it, and it glows when the sun is behind it.
 */
function createPuffs(look: Look, depth: THREE.IUniform, shadow: Record<'shade' | 'toShade', THREE.IUniform>) {
  const F = 13 // x, y, z, vx, vy, vz, age, life, size, grown size, alpha, rise, drag
  const s = new Float32Array(PUFFS * F), color = new Float32Array(PUFFS * 3), spin = new Float32Array(PUFFS * 3) // angle, speed, picture
  const at = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4), tint = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4), more = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 3), 3)
  const g = new THREE.InstancedBufferGeometry(), card = new THREE.PlaneGeometry(2, 2), picture = puffPicture()
  g.index = card.index
  g.setAttribute('position', card.getAttribute('position'))
  for (const [k, a] of Object.entries({ at, tint, more })) { a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a) }
  g.instanceCount = 0
  const sun = new THREE.Color(look.sunColor).multiplyScalar(look.sun / Math.PI), sky = new THREE.Color(look.fog).multiplyScalar(look.light)
  const m = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, premultipliedAlpha: true,
    uniforms: { ...AIR, ...shadow, depth, picture: { value: picture }, sun: { value: sun }, sky: { value: sky }, range: { value: new THREE.Vector2() }, screen: { value: new THREE.Vector2(1, 1) } },
    vertexShader: `attribute vec4 at, tint; attribute vec3 more; uniform mat4 toShade; uniform highp sampler2DShadow shade;
      varying vec2 vUv, vTurn; varying vec4 vTint; varying vec3 vTo; varying float vDeep, vSize, vAge, vLit;${AIR_PARS}
      void main() {
        float a = more.x, c = cos(a), s = sin(a); vTurn = vec2(c, s); vTint = tint; vAge = more.y; vSize = at.w;
        vec4 p = viewMatrix * vec4(at.xyz, 1.); p.xy += mat2(c, s, -s, c) * position.xy * at.w; vDeep = -p.z;
        vec3 world = (vec4(p.xyz, 0.) * viewMatrix).xyz; vTo = world; world += cameraPosition;
        // A cloud right at the lens would hide the road, so it thins out.
        vTint.a *= smoothstep(.5, 2.2 + at.w * 1.1, vDeep);
        vUv = (position.xy * .496 + .5 + vec2(mod(more.z, 2.), floor(more.z / 2.))) * .5;
        // Shade from trees, taken between the middle and this corner
        vec4 q = toShade * vec4(mix(at.xyz, world, .6), 1.); q.xyz /= q.w; vec2 off = abs(q.xy - .5);
        vLit = (max(off.x, off.y) < .49 && q.z < 1. ? texture(shade, vec3(q.xy, q.z - .002)) : 1.) * cloudShade(world);
        gl_Position = projectionMatrix * p; if (vTint.a <= .001) gl_Position = vec4(2., 2., 2., 1.); }`,
    fragmentShader: `uniform sampler2D picture; uniform highp sampler2D depth; uniform vec3 sun, sky; uniform vec2 range, screen;
      varying vec2 vUv, vTurn; varying vec4 vTint; varying vec3 vTo; varying float vDeep, vSize, vAge, vLit;${AIR_PARS}
      void main() {
        vec4 k = texture2D(picture, vUv);
        // Old dust breaks up into wisps from the thin parts in, instead of fading evenly.
        float worn = vAge * .5, a = smoothstep(worn, worn + .4, k.a) * vTint.a;
        float z = texelFetch(depth, ivec2(gl_FragCoord.xy * vec2(textureSize(depth, 0)) / screen), 0).r;
        float behind = range.x * range.y / (range.y - (range.y - range.x) * z);
        a *= smoothstep(0., 1., (behind - vDeep) / (vSize * .45 + .05)); if (a < .003) discard;
        vec3 n = k.xyz * 2. - 1.; n.xy = mat2(vTurn.x, vTurn.y, -vTurn.y, vTurn.x) * n.xy; n = normalize((vec4(n, 0.) * viewMatrix).xyz);
        vec3 ray = normalize(vTo); float side = max(0., dot(n, airSun) * .6 + .4), through = pow(max(0., dot(ray, airSun)), 5.) * (1.2 - k.a);
        vec3 c = vTint.rgb * (sun * vLit * (side + through * 1.3) + sky * (.75 + .3 * n.y));
        gl_FragColor = vec4(air(c, vTo) * a, a); }`,
  })
  const mesh = new THREE.Mesh(g, m), scene = new THREE.Scene()
  mesh.frustumCulled = false
  mesh.onBeforeRender = (r) => { const t = r.getRenderTarget(); if (t) m.uniforms.screen.value.set(t.width, t.height) }
  scene.add(mesh)

  let next = 0, seconds = 0
  const far = new Float32Array(PUFFS), live: number[] = []
  return {
    scene,
    add(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: THREE.Color, o: Puff) {
      const i = next
      next = (next + 1) % PUFFS
      s.set([x, y, z, vx, vy, vz, 0, o.life, o.size, o.grown, o.alpha, o.rise ?? 0, o.drag ?? 1.7], i * F)
      const tone = 0.88 + Math.random() * 0.24
      color.set([c.r * tone, c.g * tone, c.b * tone], i * 3)
      spin.set([Math.random() * 6.28, (Math.random() - 0.5) * 1.6, i % 4], i * 3)
    },
    update(dt: number, camera: THREE.PerspectiveCamera) {
      seconds += dt
      m.uniforms.range.value.set(camera.near, camera.far)
      const eye = camera.position
      live.length = 0
      for (let i = 0; i < PUFFS; i++) {
        const k = i * F
        if (!s[k + 7]) continue
        s[k + 6] += dt
        if (s[k + 6] > s[k + 7]) { s[k + 7] = 0; continue }
        // Dust loses its speed to the air, and then goes where the air goes: along with the wind, in slow swirls.
        const slow = 1 - Math.exp(-dt * s[k + 12]), x = s[k], y = s[k + 1], z = s[k + 2]
        s[k + 3] += (WIND[0] + Math.sin(z * 0.7 + seconds * 0.9 + y) * 0.7 - s[k + 3]) * slow
        s[k + 4] += (WIND[1] + s[k + 11] + Math.sin(x * 0.9 + z * 0.6 + seconds * 1.3) * 0.25 - s[k + 4]) * slow
        s[k + 5] += (WIND[2] + Math.sin(x * 0.7 - seconds * 0.8 + y) * 0.7 - s[k + 5]) * slow
        for (let a = 0; a < 3; a++) s[k + a] += s[k + 3 + a] * dt
        spin[i * 3] += spin[i * 3 + 1] * dt * Math.exp(-s[k + 6])
        // The distance, and not the depth, as side screens look elsewhere
        far[i] = (s[k] - eye.x) ** 2 + (s[k + 1] - eye.y) ** 2 + (s[k + 2] - eye.z) ** 2
        live.push(i)
      }
      live.sort((a, b) => far[b] - far[a])
      live.forEach((i, n) => {
        const k = i * F, age = s[k + 6], old = age / s[k + 7], size = s[k + 8] + (s[k + 9] - s[k + 8]) * (1 - Math.exp(-age * 1.5))
        at.array.set([s[k], s[k + 1], s[k + 2], size], n * 4)
        tint.array.set([color[i * 3], color[i * 3 + 1], color[i * 3 + 2], s[k + 10] * Math.min(1, age * 14) * (1 - old * old)], n * 4)
        more.array.set([spin[i * 3], old, spin[i * 3 + 2]], n * 3)
      })
      g.instanceCount = live.length
      at.needsUpdate = tint.needsUpdate = more.needsUpdate = true
    },
    dispose() { g.dispose(); m.dispose(); picture.dispose() },
  }
}

export function createParticles(look: Look, depth: THREE.IUniform, shadow: Record<'shade' | 'toShade', THREE.IUniform>) {
  const grit = createGrit(), puffs = createPuffs(look, depth, shadow)
  const c = new THREE.Color(), DUST = new THREE.Color(look.dust), STONE = new THREE.Color(look.dust).multiplyScalar(0.35)
  // Wet roads throw spray, which is heavy and gone quickly.
  const wet = look.wet > 0.5
  if (wet) DUST.lerp(new THREE.Color(0xdfe4e8), 0.45)
  const debt: Record<string, number> = {}
  const spread = (k: number) => (Math.random() - 0.5) * 2 * k
  const times = (name: string, rate: number, dt: number) => {
    const all = (debt[name] ?? 0) + rate * dt, n = Math.floor(all)
    debt[name] = all - n
    return Math.min(n, 12)
  }
  return {
    points: grit.points,
    clouds: puffs.scene,
    /** What one wheel throws up. `side` is -1 for the wheels on the left, and 1 on the right. */
    dust(p: THREE.Vector3, car: V3, side: number, wheel: number, amount: number, dt: number) {
      if (amount < 0.05) return
      const speed = Math.hypot(car[0], car[2]), rx = -car[2] / Math.max(speed, 1), rz = car[0] / Math.max(speed, 1), much = Math.min(1, 0.3 + amount * 0.7)
      for (let n = times(`dust${wheel}`, (wet ? 50 : 34) * Math.min(1.7, amount), dt); n > 0; n--) {
        const back = Math.random() * dt, x = p.x - car[0] * back + spread(0.12), z = p.z - car[2] * back + spread(0.12)
        const out = side * (0.5 + Math.random() * 1.8) * much, along = 0.12 + Math.random() * 0.3
        const vx = car[0] * along + rx * out + spread(0.7), vz = car[2] * along + rz * out + spread(0.7)
        if (wet) puffs.add(x, p.y + 0.05, z, vx, 1 + Math.random() * 1.8, vz, DUST, { size: 0.16, grown: 0.75 + Math.random() * 0.5, life: 0.5 + Math.random() * 0.6, alpha: 0.42 * much, rise: -3.5, drag: 2 })
        // Most of it stays low and breaks up soon. The rest billows up and hangs over the road.
        else if (Math.random() < 0.6) puffs.add(x, p.y + 0.02, z, vx, 0.3 + Math.random() * 0.8, vz, DUST, { size: 0.2 + Math.random() * 0.15, grown: 0.9 + Math.random() * 0.7, life: 0.8 + Math.random() * 0.9, alpha: 0.6 * much })
        else puffs.add(x, p.y + 0.12, z, vx, 0.9 + Math.random() * 1.7, vz, DUST, { size: 0.35 + Math.random() * 0.3, grown: 2.1 + Math.random() * 1.9, life: 2.8 + Math.random() * 3, alpha: 0.42 * much, rise: 0.12, drag: 1.2 })
      }
    },
    /** A wheel hits the ground after a jump. */
    land(p: THREE.Vector3, car: V3, hard: number) {
      const n = Math.round((wet ? 5 : 9) * hard * Math.min(1, look.dustAmount + 0.3))
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.28, v = 1.5 + Math.random() * 2.5
        puffs.add(p.x, p.y + 0.05, p.z, car[0] * 0.45 + Math.cos(a) * v, 0.5 + Math.random() * 1.2, car[2] * 0.45 + Math.sin(a) * v, DUST, { size: 0.3, grown: 1.5 + Math.random(), life: wet ? 0.8 : 1.6 + Math.random() * 1.6, alpha: 0.6, rise: wet ? -3 : 0, drag: 2.2 })
      }
    },
    stones(p: THREE.Vector3, car: V3, amount: number, dt: number) {
      for (let n = times('stone', amount * 60, dt); n > 0; n--) grit.add(p.x, p.y, p.z, car[0] * (0.2 + Math.random() * 0.4) + spread(2.4), 1.5 + Math.random() * 3.4, car[2] * (0.2 + Math.random() * 0.4) + spread(2.4), STONE, { size: 0.012 + Math.random() * 0.022, life: 0.8, fall: 9.8, alpha: 1 })
    },
    smoke(p: THREE.Vector3, color: number, amount: number, car: V3, dt: number) {
      for (let n = times('smoke', amount * 30, dt); n > 0; n--) puffs.add(p.x + spread(0.3), p.y, p.z + spread(0.3), car[0] * 0.5 + spread(0.4), 1.2 + Math.random(), car[2] * 0.5 + spread(0.4), c.set(color), { size: 0.25, grown: 1.8 + Math.random(), life: 2.4 + Math.random() * 1.5, alpha: 0.45 * amount + 0.1, rise: 1.1 })
    },
    burst(p: THREE.Vector3, count: number, what: 'stone' | 'splinter') {
      c.set(what === 'stone' ? 0x6a645a : 0x7a5a38)
      for (let i = 0; i < count; i++) grit.add(p.x, p.y, p.z, spread(5), Math.random() * 5.5, spread(5), c, { size: 0.03 + Math.random() * 0.06, life: 1.3, fall: 9.8, alpha: 1 })
      for (let i = 0; i < count / 3; i++) puffs.add(p.x, p.y, p.z, spread(3), Math.random() * 2.5, spread(3), DUST, { size: 0.4, grown: 1.6 + Math.random(), life: 1.6 + Math.random(), alpha: 0.5 })
    },
    snowfall(eye: THREE.Vector3, car: V3, dt: number) {
      c.setRGB(0.95, 0.97, 1)
      for (let n = times('snow', 150, dt); n > 0; n--) grit.add(eye.x + spread(17) + car[0] * 0.55, eye.y + 2 + Math.random() * 6, eye.z + spread(17) + car[2] * 0.55, WIND[0] + spread(0.5), -1.6, WIND[2] + spread(0.5), c, { size: 0.03 + Math.random() * 0.025, life: 3, fall: 0, alpha: 0.75 })
    },
    update(dt: number, camera: THREE.PerspectiveCamera) { grit.update(dt); puffs.update(dt, camera) },
    dispose: puffs.dispose,
  }
}
