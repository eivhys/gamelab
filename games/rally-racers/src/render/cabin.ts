import * as THREE from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Car } from '../car'
import { occlude } from './light'
import { box, pipe, rod, slab } from './shapes'

const FONT = "'Barlow Condensed', 'Arial Narrow', sans-serif"
/** Where the steering wheel's hub is, how far the wheel leans, and how big it is. */
const HUB = new THREE.Vector3(-0.36, 0.845, -0.2), LEAN = -0.35, RIM = 0.17
const both = <T>(f: (s: number) => T | T[]) => [-1, 1].flatMap(f)

/** Soft noise that repeats in all three directions, as a texture: looking it up is far cheaper than working it out for every pixel. */
let noise: THREE.Data3DTexture | undefined
function noiseTexture() {
  if (noise) return noise
  const N = 32, data = new Uint8Array(N ** 3)
  let seed = 5
  for (let i = 0; i < data.length; i++) { seed = (seed * 16807) % 2147483647; data[i] = (seed / 2147483647) * 255 }
  noise = new THREE.Data3DTexture(data, N, N, N)
  noise.format = THREE.RedFormat
  noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping
  noise.minFilter = THREE.LinearMipmapLinearFilter
  noise.magFilter = THREE.LinearFilter
  noise.generateMipmaps = true
  noise.unpackAlignment = 1
  noise.needsUpdate = true
  return noise
}

/** Surfaces you sit half a meter away from need a grain. It bends the light in the shader, and fades out before it could flicker. */
function grained(m: THREE.MeshStandardMaterial, kind: 'leather' | 'cloth' | 'cast') {
  const height = {
    leather: 'n3(vBody * 420.) * .7 + n3(vBody * 900.) * .3',
    cloth: 'n3(vBody * vec3(900., 500., 900.)) * .5 + n3(vBody * 190.) * .5',
    cast: 'n3(vBody * 700.) * .6 + n3(vBody * 160.) * .4',
  }[kind]
  m.onBeforeCompile = (s) => {
    s.uniforms.noise3 = { value: noiseTexture() }
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBody;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBody = position;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vBody; uniform highp sampler3D noise3;
      float n3(vec3 p) { return texture(noise3, p / 32.).r; }`)
      // Years of gloves and gravel: uneven color, and shine where hands go
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat used = n3(vBody * 11.) * .6 + n3(vBody * 47.) * .4; diffuseColor.rgb *= .72 + .56 * used;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= .8 + .3 * used;')
      .replace('#include <normal_fragment_maps>', `
        float fine = 1. - smoothstep(.0006, .0026, length(fwidth(vBody))), bump = (${height}) * fine * ${kind === 'cloth' ? '.0011' : '.0008'};
        vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition), rx = cross(py, normal), ry = cross(normal, px); float det = dot(px, rx);
        normal = normalize(abs(det) * normal + sign(det) * (dFdx(bump) * rx + dFdy(bump) * ry));`)
    // The footwells are dark, and the top of the dashboard gets most of the sky.
    occlude(s, 'mix(.28, 1., smoothstep(.3, .98, vBody.y))')
  }
  m.customProgramCacheKey = () => `cabin-${kind}`
  return m
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas'), x = c.getContext('2d')!, map = new THREE.CanvasTexture(c)
  c.width = w; c.height = h
  x.textAlign = 'center'; x.textBaseline = 'middle'
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  return { x, map }
}

/** Three lit dials and a shift light. The faces are one picture, and only the needles move. */
function createGauges() {
  const { x, map } = canvas(1024, 384), group = new THREE.Group(), FROM = -Math.PI * 1.25, SWEEP = Math.PI * 1.5
  x.fillStyle = '#0b0b0c'
  x.fillRect(0, 0, 1024, 384)
  const DIALS = [{ at: 512, r: 176, max: 9, step: 1, red: 7.8, name: 'rpm × 1000' }, { at: 172, r: 142, max: 240, step: 40, red: 999, name: 'km/h' }, { at: 852, r: 142, max: 140, step: 20, red: 112, name: '°C' }]
  for (const d of DIALS) {
    x.fillStyle = '#121315'
    x.beginPath(); x.arc(d.at, 192, d.r, 0, 7); x.fill()
    x.strokeStyle = '#4a4d50'; x.lineWidth = 5; x.stroke()
    const spot = (v: number, r: number): [number, number] => { const a = FROM + (v / d.max) * SWEEP; return [d.at + Math.cos(a) * r, 192 + Math.sin(a) * r] }
    x.strokeStyle = '#d8202c'; x.lineWidth = 10
    if (d.red < d.max) { x.beginPath(); x.arc(d.at, 192, d.r - 12, FROM + (d.red / d.max) * SWEEP, FROM + SWEEP); x.stroke() }
    x.strokeStyle = x.fillStyle = '#f0ede2'
    x.font = `600 ${d.r * 0.2}px ${FONT}`
    for (let v = 0; v <= d.max; v += d.step / 2) {
      const big = v % d.step === 0
      x.lineWidth = big ? 6 : 3
      x.beginPath(); x.moveTo(...spot(v, d.r - 8)); x.lineTo(...spot(v, d.r - (big ? 28 : 20))); x.stroke()
      if (big) x.fillText(String(v), ...spot(v, d.r - 48))
    }
    x.fillStyle = '#a8a69c'
    x.fillText(d.name, d.at, 192 + d.r * 0.45)
  }
  const W = 0.38, k = W / 1024
  group.add(new THREE.Mesh(new THREE.PlaneGeometry(W, 384 * k), new THREE.MeshStandardMaterial({ map, roughness: 0.6, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.35 })))
  const paint = new THREE.MeshStandardMaterial({ color: 0xff5a20, emissive: 0xff4a10, emissiveIntensity: 0.8, roughness: 0.6 }), light = new THREE.MeshStandardMaterial({ color: 0x300806, emissive: 0xff1a08, emissiveIntensity: 0, roughness: 0.3 })
  const needles = DIALS.map((d) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(d.r * k * 1.02, 0.0026, 0.002).translate(d.r * k * 0.36, 0, 0), paint)
    m.position.set((d.at - 512) * k, 0, 0.004)
    group.add(m)
    return m
  })
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.009, 14, 10), light)
  lamp.position.set(0.105, 0.052, 0.004)
  group.add(lamp)
  const shown = [0, 0, 0]
  return {
    group,
    update(car: Car, dt: number) {
      [car.engine.rpm / 1000, car.speed() * 3.6, car.engine.temp].forEach((v, i) => {
        shown[i] += (v - shown[i]) * Math.min(1, dt * 18)
        needles[i].rotation.z = -(FROM + (Math.min(DIALS[i].max, shown[i]) / DIALS[i].max) * SWEEP)
      })
      light.emissiveIntensity = car.engine.rpm > 7300 ? 14 : 0
    },
  }
}

/** A brushed panel with engraved labels. The switches on it are real. */
const SWITCHES = ['LAMPS', 'WIPERS', 'FAN', 'FUEL 1', 'FUEL 2', 'HORN']
function switchPanel() {
  const { x, map } = canvas(1024, 360)
  x.fillStyle = '#83878b'
  x.fillRect(0, 0, 1024, 360)
  for (let i = 0; i < 1400; i++) { x.fillStyle = `rgba(${i % 2 ? '255,255,255' : '0,0,0'},.05)`; x.fillRect(0, (i * 97) % 360, 1024, 1) }
  x.strokeStyle = '#3a3c3e'; x.lineWidth = 3
  x.strokeRect(12, 12, 1000, 336); x.strokeRect(30, 206, 330, 128)
  const write = (t: string, u: number, v: number, size: number, color = '#17181a') => { x.font = `600 ${size}px ${FONT}`; x.fillStyle = color; x.fillText(t, u, v) }
  SWITCHES.forEach((t, i) => { write(t, 98 + i * 166, 158, 34); write('ON', 98 + i * 166, 34, 20) })
  write('IGNITION', 110, 318, 26); write('START', 280, 318, 26)
  for (const [t, u] of [['ENGINE', 450], ['WATER', 570], ['OIL', 690], ['CHARGE', 810], ['BRAKES', 930]] as const) write(t, u, 312, 28)
  return map
}

export function createCabin(body: THREE.Object3D) {
  const std = (color: number, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
  const trim = grained(std(0x48484b, 0.8), 'leather'), flock = grained(std(0x2f2f31, 1), 'cloth'), leather = grained(std(0x4a403a, 0.6), 'leather'), seat = grained(std(0x23262c, 0.95), 'cloth')
  const tube = grained(std(0x6a6e72, 0.45, 0.1), 'cast'), pad = grained(std(0x29292b, 0.95), 'cloth'), suit = grained(std(0xb8b4aa, 0.9), 'cloth'), glove = grained(std(0x7c2a20, 0.75), 'leather'), belt = grained(std(0xb01822, 0.8), 'cloth')
  const alu = grained(std(0x9a9ea2, 0.42, 0.75), 'cast'), steel = std(0xb4b8bc, 0.28, 0.9), black = std(0x101011, 0.55), red = std(0xb8141e, 0.35), paper = std(0xe9e6da, 0.95), helmet = std(0xf2f0ea, 0.25), visor = std(0x141618, 0.1, 0.3)
  // Slabs come without normals, and this makes them.
  const merged = (list: THREE.BufferGeometry[]) => toCreasedNormals(mergeGeometries(list.map((l) => { const n = l.index ? l.toNonIndexed() : l; n.deleteAttribute('uv'); return n }))!, 0.9)
  const mesh = (material: THREE.Material, g: THREE.BufferGeometry, to: THREE.Object3D = body) => { const m = new THREE.Mesh(g, material); m.castShadow = m.receiveShadow = true; to.add(m); return m }
  const add = (material: THREE.Material, ...list: THREE.BufferGeometry[]) => mesh(material, merged(list))
  const ball = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => new THREE.SphereGeometry(r, 16, 12).scale(sx, sy, sz).translate(x, y, z)
  const knob = (r: number, d: number, x: number, y: number, z: number) => new THREE.CylinderGeometry(r, r * 1.08, d, 18).rotateX(Math.PI / 2).translate(x, y, z)
  const picture = (map: THREE.Texture, w: number, h: number, x: number, y: number, z: number, o: THREE.MeshStandardMaterialParameters = {}) => { const m = mesh(new THREE.MeshStandardMaterial({ map, roughness: 0.6, ...o }), new THREE.PlaneGeometry(w, h)); m.position.set(x, y, z); return m }

  // Roll cage, with crosses in the doors and foam where heads could hit it
  const hoop = (z: number, h: number) => pipe([[-0.68, 0.3, z], [-0.66, 0.88, z], [-0.5, h, z], [0.5, h, z], [0.66, 0.88, z], [0.68, 0.3, z]], 0.02)
  add(tube, hoop(0.52, 1.27), ...both((s) => [pipe([[s * 0.7, 0.35, -0.5], [s * 0.66, 0.92, -0.52], [s * 0.5, 1.24, -0.05], [s * 0.5, 1.27, 0.52], [s * 0.6, 0.9, 1.4]], 0.02), rod([s * 0.69, 0.36, -0.46], [s * 0.67, 0.84, 0.5], 0.018), rod([s * 0.67, 0.8, -0.48], [s * 0.69, 0.36, 0.48], 0.018)]), rod([-0.5, 1.24, -0.06], [0.5, 1.24, -0.06], 0.018), rod([-0.62, 0.45, 0.54], [0.5, 1.25, 0.54], 0.018), rod([-0.66, 0.74, -0.5], [0.66, 0.74, -0.5], 0.018))
  add(pad, ...both((s) => pipe([[s * 0.5, 1.247, 0.0], [s * 0.5, 1.262, 0.24], [s * 0.5, 1.27, 0.48]], 0.033)), slab(0.96, 0.012, 0.86, 0, 1.302, 0.46, 0.005))
  add(black, ...both((s) => [0.1, 0.24, 0.38].map((z) => new THREE.TorusGeometry(0.034, 0.004, 6, 18).translate(s * 0.5, 1.247 + z * 0.045, z))), pipe([[-0.62, 0.95, -0.48], [-0.47, 1.215, -0.07], [-0.2, 1.222, -0.045], [0, 1.235, -0.05]], 0.005))

  // Dashboard: a dull shelf that doesn't mirror in the windscreen, the padded front, and a hood over the gauges
  add(flock, slab(1.5, 0.03, 0.3, 0, 0.922, -0.56, 0.012), slab(1.52, 0.03, 0.09, 0, 0.941, -0.67, 0.01), slab(0.45, 0.02, 0.22, HUB.x, 1.0, -0.42, 0.01))
  add(trim, slab(1.4, 0.05, 0.09, 0, 0.9, -0.385, 0.022), slab(1.38, 0.2, 0.05, 0, 0.785, -0.385, 0.016), slab(0.02, 0.15, 0.22, -0.575, 0.925, -0.42, 0.007), slab(0.02, 0.15, 0.22, -0.145, 0.925, -0.42, 0.007), slab(0.25, 0.25, 0.56, 0, 0.41, -0.18, 0.04), ...both((s) => [slab(0.05, 0.44, 1.2, s * 0.745, 0.68, 0.08, 0.02), slab(0.085, 0.035, 1.24, s * 0.765, 0.918, 0.06, 0.014)]))
  // Vents, seams, and rivets
  add(black, ...[0.4, 0.56].flatMap((x) => [slab(0.13, 0.055, 0.012, x, 0.846, -0.358, 0.006)]), box(0.004, 0.19, 0.003, 0.325, 0.785, -0.358), box(0.004, 0.19, 0.003, -0.135, 0.785, -0.358), slab(0.03, 0.05, 0.03, HUB.x - 0.13, 0.79, -0.35, 0.008), new THREE.CylinderGeometry(0.034, 0.044, 0.2, 18).rotateX(Math.PI / 2 - 0.35).translate(HUB.x, 0.812, -0.3), ...both((s) => rod([HUB.x, 0.83, -0.27], [HUB.x + s * 0.115, 0.85, -0.262], 0.006)))
  add(tube, ...[0.4, 0.56].flatMap((x) => [0, 1, 2, 3].map((i) => box(0.12, 0.0035, 0.016, x, 0.827 + i * 0.0125, -0.352))))
  add(steel, ...[-0.62, -0.5, -0.22, 0.34, 0.48, 0.62].map((x) => ball(0.005, x, 0.7, -0.359)), ...both((s) => [[-0.095, 0.853], [0.315, 0.853], [-0.095, 0.727], [0.315, 0.727]].map(([x, y]) => ball(0.0045 + s * 0, x, y, -0.351))))
  picture(switchPanel(), 0.426, 0.15, 0.11, 0.79, -0.354, { roughness: 0.45, metalness: 0.5 })
  const SX = (i: number) => 0.11 - 0.213 + ((98 + i * 166) / 1024) * 0.426
  add(steel, ...SWITCHES.flatMap((_, i) => [knob(0.009, 0.008, SX(i), 0.835, -0.35), rod([SX(i), 0.835, -0.35], [SX(i), 0.835 + (i % 3 === 2 ? -0.013 : 0.013), -0.322], 0.0038), ball(0.0052, SX(i), 0.835 + (i % 3 === 2 ? -0.013 : 0.013), -0.322)]))
  add(red, knob(0.015, 0.02, -0.057, 0.757, -0.345), knob(0.013, 0.014, 0.0135, 0.757, -0.347), slab(0.028, 0.012, 0.036, -0.057, 0.779, -0.336, 0.003))
  /** Warning lamps for the engine and the water */
  const lamps = [450, 570, 690, 810, 930].map((u) => { const m = new THREE.MeshStandardMaterial({ color: 0x3a0a08, emissive: 0xff2408, emissiveIntensity: 0, roughness: 0.25 }); mesh(m, knob(0.0095, 0.01, 0.11 - 0.213 + (u / 1024) * 0.426, 0.757, -0.348)); return m })
  // The trip meter counts the stage, and shows the gear.
  const trip = canvas(512, 176)
  add(black, slab(0.21, 0.088, 0.09, 0.0, 0.982, -0.44, 0.01), slab(0.13, 0.02, 0.07, 0.0, 0.936, -0.44, 0.005))
  picture(trip.map, 0.19, 0.0653, 0.0, 0.984, -0.3935, { emissive: 0xffffff, emissiveMap: trip.map, emissiveIntensity: 1.1, roughness: 0.3 })

  // Doors: pull straps, winders, and map pockets
  add(belt, ...both((s) => slab(0.012, 0.03, 0.19, s * 0.708, 0.8, 0.06, 0.005)))
  add(steel, ...both((s) => [rod([s * 0.72, 0.7, -0.16], [s * 0.695, 0.7, -0.16], 0.012), rod([s * 0.697, 0.7, -0.16], [s * 0.697, 0.63, -0.13], 0.006)]))
  add(black, ...both((s) => [ball(0.014, s * 0.682, 0.63, -0.13), slab(0.03, 0.12, 0.42, s * 0.71, 0.54, 0.12, 0.01)]))
  // Pedals, floor plates, and an extinguisher
  add(alu, ...[-0.12, 0, 0.12].map((x) => slab(0.06, 0.085, 0.012, HUB.x + x, 0.37, -0.585, 0.004)), slab(0.44, 0.3, 0.012, 0.36, 0.4, -0.62, 0.004), slab(0.46, 0.012, 0.5, 0.36, 0.245, -0.34, 0.004), slab(0.46, 0.012, 0.5, HUB.x, 0.245, -0.34, 0.004))
  add(steel, ...[-0.12, 0, 0.12].map((x) => rod([HUB.x + x, 0.38, -0.59], [HUB.x + x, 0.62, -0.62], 0.007)), new THREE.CylinderGeometry(0.018, 0.022, 0.05, 14).rotateX(Math.PI / 2).translate(0.03, 0.6, 0.06))
  add(red, new THREE.CapsuleGeometry(0.05, 0.24, 6, 18).rotateX(Math.PI / 2).translate(0.03, 0.6, 0.25))

  // Bucket seats and the crew. You are the one on the left.
  add(seat, ...both((s) => [slab(0.44, 0.11, 0.46, s * 0.36, 0.42, 0.18, 0.04), slab(0.4, 0.66, 0.09, s * 0.36, 0.74, 0.45, 0.04), slab(0.26, 0.2, 0.08, s * 0.36, 1.13, 0.465, 0.035), ...both((e) => [slab(0.07, 0.17, 0.44, s * 0.36 + e * 0.225, 0.48, 0.18, 0.03), slab(0.07, 0.5, 0.19, s * 0.36 + e * 0.225, 0.76, 0.37, 0.03)])]))
  const leg = (x: number, foot: number) => pipe([[x, 0.53, 0.18], [x, 0.57, -0.14], [x, 0.45, -0.34], [x, 0.33, foot]], 0.066)
  add(suit, slab(0.36, 0.44, 0.22, 0.36, 0.73, 0.31, 0.08), slab(0.46, 0.13, 0.17, 0.36, 0.88, 0.32, 0.06), pipe([[0.15, 0.88, 0.3], [0.13, 0.69, 0.18], [0.25, 0.68, -0.01]], 0.045), pipe([[0.57, 0.88, 0.3], [0.59, 0.69, 0.18], [0.47, 0.68, -0.01]], 0.045), ...both((s) => [leg(0.36 + s * 0.09, -0.46), leg(HUB.x + s * 0.09, -0.46)]))
  add(belt, ...both((s) => [slab(0.045, 0.42, 0.012, 0.36 + s * 0.085, 0.76, 0.197, 0.004), slab(0.17, 0.045, 0.014, 0.36 + s * 0.09, 0.56, 0.192, 0.004)]))
  add(steel, slab(0.06, 0.06, 0.02, 0.36, 0.565, 0.183, 0.012))
  add(helmet, new THREE.SphereGeometry(0.135, 28, 20).scale(1, 1.1, 1.12).translate(0.36, 1.08, 0.26))
  add(visor, new THREE.SphereGeometry(0.137, 28, 10, Math.PI * 1.18, Math.PI * 0.64, 1.15, 0.55).scale(1, 1.1, 1.12).translate(0.36, 1.08, 0.255))
  add(black, pipe([[0.27, 1.02, 0.2], [0.28, 0.995, 0.1], [0.33, 0.992, 0.085]], 0.005), ball(0.013, 0.335, 0.992, 0.085))
  // From outside, someone also has to sit on the left. In first person, the camera is inside this head, where you don't see it.
  const self = [add(helmet, new THREE.SphereGeometry(0.135, 28, 20).scale(1, 1.1, 1.12).translate(HUB.x, 1.08, 0.26)), add(visor, new THREE.SphereGeometry(0.137, 28, 10, Math.PI * 1.18, Math.PI * 0.64, 1.15, 0.55).scale(1, 1.1, 1.12).translate(HUB.x, 1.08, 0.255)), add(suit, slab(0.36, 0.44, 0.22, HUB.x, 0.73, 0.33, 0.08), slab(0.46, 0.13, 0.15, HUB.x, 0.87, 0.34, 0.06))]
  // Pace notes
  const page = canvas(512, 360)
  page.x.fillStyle = '#efecdf'; page.x.fillRect(0, 0, 512, 360)
  page.x.strokeStyle = '#a9bdd0'; page.x.lineWidth = 2
  for (let y = 40; y < 360; y += 40) { page.x.beginPath(); page.x.moveTo(0, y); page.x.lineTo(512, y); page.x.stroke() }
  page.x.fillStyle = '#20252e'; page.x.textAlign = 'left'
  ;['R4 long', '80 L5 / crest', 'JUMP 60', 'R3 !! tight', '150 flat', 'L2 junction', 'R6 / L6', '40 crest'].forEach((t, i) => { page.x.font = `italic 700 36px ${FONT}`; page.x.fillText(t, (i >> 2) * 262 + 20, 62 + (i % 4) * 80) })
  add(paper, slab(0.25, 0.014, 0.18, 0, 0, 0, 0.004).rotateX(0.55).translate(0.36, 0.7, -0.03))
  const sheet = picture(page.map, 0.24, 0.169, 0.36, 0.708, -0.025, { roughness: 0.95 })
  sheet.rotation.x = 0.55 - Math.PI / 2
  add(steel, rod([0.36, 0.755, -0.11], [0.36, 0.665, 0.045], 0.005))
  add(glove, ball(0.042, 0.24, 0.69, -0.02, 0.8, 0.7, 1.1), ball(0.042, 0.48, 0.69, -0.02, 0.8, 0.7, 1.1))

  // Mirrors show the light behind you, though not a sharp picture.
  const mirror = std(0xdfe6ea, 0.04, 1)
  const rear = new THREE.Group()
  rear.position.set(0, 1.2, -0.1)
  rear.rotation.y = -0.45
  body.add(rear)
  mesh(black, merged([slab(0.21, 0.056, 0.02, 0, 0, 0, 0.008), rod([0, 0, -0.008], [0, 0.07, -0.04], 0.007)]), rear)
  mesh(mirror, new THREE.PlaneGeometry(0.192, 0.042).translate(0, 0, 0.0108), rear)
  for (const s of [-1, 1]) { const m = mesh(mirror, new THREE.PlaneGeometry(0.145, 0.078)); m.position.set(s * 0.9, 0.995, -0.367) }

  const gauges = createGauges()
  gauges.group.position.set(HUB.x, 0.918, -0.335)
  gauges.group.rotation.x = -0.25
  body.add(gauges.group)

  // The steering wheel. A mark on top tells you where straight ahead is.
  const wheel = new THREE.Group()
  wheel.position.copy(HUB)
  wheel.rotation.x = LEAN
  body.add(wheel)
  mesh(leather, new THREE.TorusGeometry(RIM, 0.0155, 14, 64), wheel)
  mesh(alu, merged([0, Math.PI, -Math.PI / 2].flatMap((a) => both((s) => new THREE.BoxGeometry(0.12, 0.0095, 0.005).translate(0.1, s * 0.012, -0.012).rotateZ(a)).concat(new THREE.BoxGeometry(0.02, 0.03, 0.005).translate(0.148, 0, -0.012).rotateZ(a)))), wheel)
  mesh(black, merged([knob(0.046, 0.03, 0, 0, 0)]), wheel)
  mesh(steel, merged([...Array.from({ length: 6 }, (_, i) => ball(0.0042, Math.cos(i * 1.047) * 0.036, Math.sin(i * 1.047) * 0.036, 0.016)), new THREE.TorusGeometry(0.022, 0.002, 8, 28).translate(0, 0, 0.016)]), wheel)
  mesh(red, new THREE.TorusGeometry(RIM, 0.0162, 12, 6, 0.13).rotateZ(Math.PI / 2 - 0.065), wheel)

  // The gear lever stands in the gear that's in.
  const lever = new THREE.Group(), KNOB = new THREE.Vector3(0, 0.255, 0.012)
  lever.position.set(-0.03, 0.53, -0.17)
  body.add(lever)
  mesh(steel, rod([0, 0, 0], KNOB.toArray(), 0.0075), lever)
  mesh(black, ball(0.027, KNOB.x, KNOB.y, KNOB.z, 1, 1.12, 1), lever)
  mesh(leather, new THREE.CylinderGeometry(0.016, 0.055, 0.075, 16).translate(0, 0.03, 0), lever)

  // Hands: four fingers and a thumb around the rim, and a palm outside it
  const hand = (s: number) => {
    const g = new THREE.Group()
    mesh(glove, merged([...[-0.03, -0.0105, 0.009, 0.028].map((y, i) => new THREE.TorusGeometry(0.0245, 0.0096 - Math.abs(i - 1.5) * 0.0006, 8, 14, Math.PI * 1.45).rotateX(Math.PI / 2).rotateY(s > 0 ? 0.6 : Math.PI + 0.95).translate(0, y, 0)), ball(0.036, s * 0.028, -0.002, 0.012, 0.72, 1.12, 0.95), rod([s * 0.02, 0.022, 0.03], [-s * 0.004, 0.05, 0.022], 0.0105), ball(0.0108, -s * 0.004, 0.05, 0.022)]), g)
    mesh(belt, new THREE.CylinderGeometry(0.031, 0.034, 0.026, 16).rotateX(Math.PI / 2 - 0.1).translate(s * 0.032, -0.018, 0.052), g)
    body.add(g)
    const arm = mesh(suit, merged([new THREE.CylinderGeometry(0.035, 0.05, 1, 16).rotateX(-Math.PI / 2).translate(0, 0, 0.5)]))
    return { g, arm, elbow: new THREE.Vector3(HUB.x + s * 0.27, 0.72, 0.2), s }
  }
  const hands = [hand(-1), hand(1)], GATE: Record<number, [number, number]> = { [-1]: [1, 1], 0: [0, 0], 1: [-1, -1], 2: [-1, 1], 3: [0, -1], 4: [0, 1], 5: [1, -1] }
  const at = new THREE.Vector3(), turn = new THREE.Quaternion(), leaning = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), LEAN), roll = new THREE.Vector3(0, 0, 1), wrist = new THREE.Vector3()
  let shifting = 0, shown = '', gx = 0, gz = 0, blink = 0

  return {
    /** Hides your own head and chest, which would block the view. */
    sit(on: boolean) { for (const m of self) m.visible = !on },
    update(car: Car, kilometers: number, dt: number) {
      gauges.update(car, dt)
      // 15:1, so full lock takes about 500 degrees
      const angle = -car.steer * 15
      wheel.rotation.z = angle
      const ease = 1 - Math.exp(-dt * 22), [tx, tz] = GATE[car.gear]
      gx += (tx - gx) * ease; gz += (tz - gz) * ease
      lever.rotation.set(gz * 0.13, 0, -gx * 0.12)
      shifting += (Number(car.shifting > 0) - shifting) * (1 - Math.exp(-dt * (car.shifting > 0 ? 26 : 9)))
      for (const h of hands) {
        // Hands follow the rim for a quarter turn, and then let it slide through.
        const a = Math.max(-1.35, Math.min(1.35, angle)) + (h.s > 0 ? 0 : Math.PI)
        h.g.position.set(Math.cos(a) * RIM, Math.sin(a) * RIM, 0).applyQuaternion(leaning).add(HUB)
        h.g.quaternion.copy(leaning).multiply(turn.setFromAxisAngle(roll, a - (h.s > 0 ? 0 : Math.PI)))
        if (h.s > 0) h.g.position.lerp(at.copy(KNOB).applyQuaternion(lever.quaternion).add(lever.position), shifting)
        wrist.set(h.s * 0.034, -0.022, 0.06).applyQuaternion(h.g.quaternion).add(h.g.position)
        h.arm.position.copy(wrist)
        h.arm.quaternion.setFromUnitVectors(roll, at.copy(h.elbow).sub(wrist).normalize())
        h.arm.scale.z = h.elbow.distanceTo(wrist)
      }
      blink += dt
      const { health, engine } = car
      ;[health.engine < 0.45, engine.temp > 112, health.engine < 0.2, health.engine <= 0, false].forEach((on, i) => { lamps[i].emissiveIntensity = on && (i !== 1 || blink % 0.6 < 0.35) ? 9 : 0 })
      const text = `${car.gear < 0 ? 'R' : car.gear || 'N'}|${kilometers.toFixed(2)}`
      if (text === shown) return
      shown = text
      const { x, map } = trip, [gear, km] = text.split('|')
      x.fillStyle = '#0c0807'; x.fillRect(0, 0, 512, 176)
      x.fillStyle = '#ff5a1e'
      x.textAlign = 'center'; x.font = `italic 700 170px ${FONT}`; x.fillText(gear, 82, 94)
      x.fillRect(164, 24, 3, 128)
      x.textAlign = 'right'; x.font = `italic 700 118px ${FONT}`; x.fillText(km, 484, 74)
      x.font = `600 40px ${FONT}`; x.fillText('km', 484, 148)
      map.needsUpdate = true
    },
  }
}
