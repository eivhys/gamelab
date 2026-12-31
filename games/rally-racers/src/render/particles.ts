import * as THREE from 'three'
import type { V3 } from '../car'
import type { Look } from './look'

const MOST = 1500

/** Dust, smoke, stones, and snow in one draw call. */
export function createParticles(look: Look) {
  const pos = new Float32Array(MOST * 3), tint = new Float32Array(MOST * 4), size = new Float32Array(MOST * 2)
  const vel = new Float32Array(MOST * 3), info = new Float32Array(MOST * 5) // age, life, growth, gravity, alpha
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('tint', new THREE.BufferAttribute(tint, 4))
  g.setAttribute('size', new THREE.BufferAttribute(size, 2))
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { scale: { value: 800 } },
    vertexShader: `attribute vec4 tint; attribute vec2 size; varying vec4 vTint; varying float vHard; varying float vSeed; uniform float scale;
      void main() { vec4 p = modelViewMatrix * vec4(position, 1.); vTint = tint; vHard = size.y; vSeed = fract(position.x * 7. + float(gl_VertexID) * .37) * 6.28;
        // Up close, a cloud would fill the screen, so it thins out.
        vTint.a *= smoothstep(.4, 3.2, -p.z);
        gl_Position = projectionMatrix * p; gl_PointSize = min(size.x * scale / max(.1, -p.z), 700.); if (tint.a <= 0.) gl_Position = vec4(2., 2., 2., 1.); }`,
    fragmentShader: `varying vec4 vTint; varying float vHard; varying float vSeed;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() { vec2 c = gl_PointCoord * 2. - 1.; float r = length(c);
        float cloud = smoothstep(1., .1, r + (n(c * 2.2 + vSeed * 9.) - .5) * .8) * (.6 + .4 * n(c * 4. + vSeed * 5.));
        float a = mix(cloud, step(r, .8), vHard) * vTint.a; if (a < .004) discard;
        gl_FragColor = vec4(vTint.rgb * (1. - c.y * .12), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  points.frustumCulled = false
  points.renderOrder = 5
  let next = 0
  const c = new THREE.Color(), DUST = new THREE.Color(look.dust).multiplyScalar(0.85), STONE = new THREE.Color(look.dust).multiplyScalar(0.35)
  const debt = { dust: 0, stone: 0, smoke: 0, snow: 0 }
  const spread = (k: number) => (Math.random() - 0.5) * 2 * k

  function add(p: THREE.Vector3, vx: number, vy: number, vz: number, color: THREE.Color, o: { size: number; grow?: number; life: number; fall?: number; alpha: number; hard?: number }) {
    const i = next
    next = (next + 1) % MOST
    pos.set([p.x, p.y, p.z], i * 3)
    vel.set([vx, vy, vz], i * 3)
    tint.set([color.r, color.g, color.b, 0], i * 4)
    size.set([o.size, o.hard ?? 0], i * 2)
    info.set([0, o.life, o.grow ?? 0, o.fall ?? 0, o.alpha], i * 5)
  }
  const times = (name: keyof typeof debt, rate: number, dt: number) => {
    debt[name] += rate * dt
    const n = Math.floor(debt[name])
    debt[name] -= n
    return Math.min(n, 12)
  }
  const at = new THREE.Vector3()
  return {
    points,
    dust(p: THREE.Vector3, car: V3, amount: number, dt: number) {
      if (amount < 0.05) return
      for (let n = times('dust', amount * 42, dt); n > 0; n--) {
        const back = Math.random() * dt
        at.set(p.x - car[0] * back + spread(0.15), p.y + 0.1, p.z - car[2] * back + spread(0.15))
        add(at, car[0] * 0.22 + spread(1), 0.7 + Math.random() * 1.2, car[2] * 0.22 + spread(1), DUST, { size: 0.55 + Math.random() * 0.5, grow: 1.9 + Math.random() * 1.4, life: 1.1 + Math.random() * 1.5, fall: 0.25, alpha: 0.32 * Math.min(1, 0.35 + amount) })
      }
    },
    stones(p: THREE.Vector3, car: V3, amount: number, dt: number) {
      for (let n = times('stone', amount * 60, dt); n > 0; n--) add(at.copy(p), car[0] * (0.2 + Math.random() * 0.4) + spread(2.4), 1.5 + Math.random() * 3.4, car[2] * (0.2 + Math.random() * 0.4) + spread(2.4), STONE, { size: 0.012 + Math.random() * 0.022, life: 0.8, fall: 9.8, alpha: 1, hard: 1 })
    },
    smoke(p: THREE.Vector3, color: number, amount: number, dt: number) {
      for (let n = times('smoke', amount * 34, dt); n > 0; n--) add(at.set(p.x + spread(0.35), p.y, p.z + spread(0.35)), spread(0.5), 1.4 + Math.random(), spread(0.5), c.set(color), { size: 0.4, grow: 1.5, life: 2.2, fall: -0.3, alpha: 0.3 * amount + 0.08 })
    },
    burst(p: THREE.Vector3, count: number, what: 'stone' | 'splinter') {
      c.set(what === 'stone' ? 0x6a645a : 0x7a5a38)
      for (let i = 0; i < count; i++) add(at.copy(p), spread(5), Math.random() * 5.5, spread(5), c, { size: 0.03 + Math.random() * 0.06, life: 1.3, fall: 9.8, alpha: 1, hard: 1 })
      for (let i = 0; i < count / 3; i++) add(at.copy(p), spread(1.5), Math.random() * 2, spread(1.5), DUST, { size: 0.6, grow: 2, life: 1.4, alpha: 0.3 })
    },
    snowfall(eye: THREE.Vector3, car: V3, dt: number) {
      c.setRGB(0.95, 0.97, 1)
      for (let n = times('snow', 150, dt); n > 0; n--) add(at.set(eye.x + spread(17) + car[0] * 0.55, eye.y + 2 + Math.random() * 6, eye.z + spread(17) + car[2] * 0.55), 0.7 + spread(0.5), -1.6, 0.4 + spread(0.5), c, { size: 0.03 + Math.random() * 0.025, life: 3, alpha: 0.75, hard: 1 })
    },
    update(dt: number) {
      ;(points.material as THREE.ShaderMaterial).uniforms.scale.value = innerHeight * Math.min(devicePixelRatio, 2) * 0.9
      for (let i = 0; i < MOST; i++) {
        const k = i * 5, life = info[k + 1]
        if (!life) continue
        const age = (info[k] += dt)
        if (age > life) { info[k + 1] = 0; tint[i * 4 + 3] = 0; continue }
        const drag = info[k + 3] > 5 ? 1 : Math.exp(-dt * 1.4), j = i * 3
        vel[j] *= drag; vel[j + 1] = vel[j + 1] * drag - info[k + 3] * dt; vel[j + 2] *= drag
        pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt
        size[i * 2] += info[k + 2] * dt
        tint[i * 4 + 3] = info[k + 4] * Math.min(1, age * 12) * (1 - age / life)
      }
      for (const a of Object.values(g.attributes)) a.needsUpdate = true
    },
  }
}
