import * as THREE from 'three'
import type { Item, Look, Starter } from '../game/types'
import { STARTERS } from '../game/config'
import { type RetroOptions, retro } from './retro'

export const COLORS = [0x4a90e0, 0xe8c040, 0x58c070, 0xe05080]
export const ORANGE = 0xff7a3c
export const BONE = 0xc9c2a0
const DARK = 0x2a1f33
const METAL = 0x9aa8b8
const SKIN = 0xe0b090

export type P = [number, number, number]
type Mat = THREE.Material

export const ball = (at: P, r: number | P, m: Mat, detail = 7) => {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, detail, Math.max(4, detail - 2)), m)
  mesh.position.set(...at)
  if (typeof r === 'number') mesh.scale.setScalar(r)
  else mesh.scale.set(...r)
  return mesh
}
/** A tapered cylinder from a to b. */
export const limb = (a: P, b: P, r1: number, r2: number, m: Mat, sides = 6) => {
  const from = new THREE.Vector3(...a)
  const to = new THREE.Vector3(...b)
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, from.distanceTo(to), sides), m)
  mesh.position.copy(from).add(to).multiplyScalar(0.5)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.sub(from).normalize())
  return mesh
}
export const box = (at: P, size: P, m: Mat) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), m)
  mesh.position.set(...at)
  return mesh
}
export const group = (name: string, ...parts: THREE.Object3D[]) => {
  const g = new THREE.Group()
  g.name = name
  if (parts.length) g.add(...parts)
  return g
}

export function dispose(o: THREE.Object3D): void {
  o.removeFromParent()
  o.traverse((c) => {
    if (c instanceof THREE.Mesh) {
      c.geometry.dispose()
      for (const m of [c.material].flat()) m.dispose()
    }
  })
}

const sides = (f: (s: number) => THREE.Object3D[]) => [-1, 1].flatMap(f)
const STEEL = 0xa9b6c6
const BRASS = 0xb08a3c
const LACQUER = 0x33304a
const PLATE = 0x7a6496
const HIDE = 0x5e7f5a
const LEATHER = 0x6a4a38
const FUR = 0x6e5a4c

function hat(kind: number, m: (c: number, glow?: number) => Mat, color: number): THREE.Object3D[] {
  switch (kind) {
    case 1: // Wizard hat
      return [limb([0, 1.0, 0], [0, 1.05, 0], 0.42, 0.4, m(0x5a3f8c), 9), limb([0, 1.05, 0], [0.1, 1.62, -0.12], 0.25, 0.02, m(0x5a3f8c)), limb([0, 1.05, 0], [0, 1.12, 0], 0.265, 0.25, m(color))]
    case 2: // Bucket
      return [limb([0, 0.95, 0], [0, 1.32, 0], 0.32, 0.23, m(METAL), 8), limb([0, 0.95, 0], [0, 1.0, 0], 0.35, 0.35, m(0x6a7888), 8)]
    case 3: // Traffic cone
      return [limb([0, 1.02, 0], [0, 1.07, 0], 0.36, 0.36, m(0xd86a28), 4), limb([0, 1.07, 0], [0, 1.6, 0], 0.23, 0.05, m(0xd86a28), 8), limb([0, 1.24, 0], [0, 1.38, 0], 0.185, 0.14, m(0xf0f0e0), 8)]
    case 4: // Chef's hat
      return [limb([0, 1.0, 0], [0, 1.25, 0], 0.24, 0.24, m(0xe8e8e0), 8), ball([0, 1.34, 0], [0.34, 0.2, 0.34], m(0xf4f4ec), 8)]
    case 5: // Crown
      return [limb([0, 1.03, 0], [0, 1.17, 0], 0.24, 0.27, m(0xe8c040, 0x503800), 8), ...[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2
        return limb([Math.sin(a) * 0.24, 1.15, Math.cos(a) * 0.24], [Math.sin(a) * 0.29, 1.36, Math.cos(a) * 0.29], 0.075, 0.01, m(0xe8c040, 0x503800), 4)
      })]
    case 6: { // Knight helm
      const steel = m(STEEL)
      const plume = m(color)
      return [
        limb([0, 0.7, 0], [0, 1.08, 0], 0.27, 0.275, steel, 8),
        limb([0, 1.08, 0], [0, 1.22, 0], 0.275, 0.12, steel, 8),
        box([0, 0.93, 0.25], [0.34, 0.05, 0.06], m(DARK)),
        box([0, 0.9, 0.262], [0.045, 0.36, 0.05], m(BRASS)),
        ...[[1.26, 0.08, 0.1], [1.34, -0.08, 0.14], [1.26, -0.25, 0.14], [1.08, -0.36, 0.11]].map(([y, z, r]) => ball([0, y, z], [r * 0.6, r, r], plume, 6)),
      ]
    }
    case 7: { // Samurai helm
      const plate = m(LACQUER)
      const brass = m(0xd8b04c, 0x302000)
      return [
        ball([0, 1.04, -0.03], [0.29, 0.22, 0.3], plate, 8),
        limb([0, 0.86, -0.1], [0, 1.02, -0.05], 0.44, 0.3, m(color), 9),
        limb([0, 0.82, -0.12], [0, 0.88, -0.1], 0.47, 0.44, plate, 9),
        ball([0, 1.1, 0.25], 0.06, brass, 6),
        ...sides((s) => [limb([s * 0.03, 1.1, 0.26], [s * 0.24, 1.28, 0.27], 0.05, 0.045, brass, 4), limb([s * 0.24, 1.28, 0.27], [s * 0.27, 1.58, 0.25], 0.045, 0.005, brass, 4)]),
        // The scowling half mask.
        box([0, 0.78, 0.2], [0.22, 0.1, 0.08], plate),
      ]
    }
    case 8: { // Crustjaw helm
      const plate = m(PLATE)
      const bone = m(BONE)
      return [
        ball([0, 1.04, -0.03], [0.31, 0.25, 0.32], plate, 8),
        ball([0, 1.0, 0.2], [0.25, 0.09, 0.16], m(HIDE), 7),
        ...[-0.15, -0.05, 0.05, 0.15].map((x) => limb([x, 0.97, 0.31 - Math.abs(x) * 0.3], [x, 0.83, 0.33 - Math.abs(x) * 0.3], 0.035, 0.005, bone, 4)),
        ...sides((s) => [limb([s * 0.22, 1.1, 0.02], [s * 0.5, 1.2, 0.06], 0.09, 0.07, bone, 5), limb([s * 0.5, 1.19, 0.06], [s * 0.56, 1.56, 0.2], 0.07, 0.005, bone, 5)]),
        ...[0.1, -0.12, -0.3].map((z, i) => limb([0, 1.26 - i * i * 0.05, z], [0, 1.45 - i * i * 0.09, z - 0.08 - i * 0.05], 0.06, 0.005, bone, 4)),
        ball([0, 0.86, -0.22], [0.24, 0.16, 0.12], m(color)),
      ]
    }
    case 9: { // Bone helm
      const bone = m(BONE)
      const dark = m(DARK)
      return [
        ball([0, 1.06, 0], [0.28, 0.22, 0.29], bone, 8),
        limb([0, 1.06, 0.12], [0, 0.98, 0.46], 0.17, 0.09, bone, 5),
        ...sides((s) => [
          ball([s * 0.15, 1.09, 0.23], [0.07, 0.065, 0.05], dark, 5),
          ball([s * 0.04, 0.99, 0.53], [0.025, 0.025, 0.03], dark, 4),
          limb([s * 0.1, 0.96, 0.32], [s * 0.1, 0.8, 0.35], 0.035, 0.005, bone, 4),
          limb([s * 0.18, 1.2, -0.05], [s * 0.36, 1.48, -0.16], 0.05, 0.04, m(FUR), 5),
          limb([s * 0.36, 1.48, -0.16], [s * 0.32, 1.78, -0.08], 0.04, 0.005, m(FUR), 5),
          limb([s * 0.36, 1.48, -0.16], [s * 0.58, 1.62, -0.12], 0.035, 0.005, m(FUR), 5),
        ]),
        ball([0, 0.88, -0.16], [0.28, 0.2, 0.18], m(color)),
      ]
    }
    case 10: { // Ranger hood
      const cloth = m(color)
      return [
        ball([0, 0.98, -0.05], [0.31, 0.29, 0.29], cloth, 8),
        limb([0, 1.12, -0.1], [0, 1.2, -0.48], 0.2, 0.02, cloth, 6),
        limb([0, 1.16, 0.02], [0, 1.05, 0.3], 0.18, 0.1, cloth, 5),
        box([0, 0.77, 0.19], [0.26, 0.13, 0.09], m(DARK)),
        limb([0.24, 1.08, -0.05], [0.4, 1.42, -0.3], 0.03, 0.05, m(BONE), 4),
      ]
    }
    default:
      return [ball([0, 1.13, -0.12], [0.1, 0.1, 0.16], m(color))]
  }
}

function clothes(kind: number, m: (c: number, glow?: number) => Mat, color: number): THREE.Object3D[] {
  const legs = (c: number) => [-1, 1].map((s) => limb([s * 0.12, 0.04, 0], [s * 0.11, 0.34, 0], 0.1, 0.1, m(c)))
  switch (kind) {
    case 1: // Robe
      return [limb([0, 0.02, 0], [0, 0.7, 0], 0.4, 0.15, m(color), 8), limb([0, 0.34, 0], [0, 0.41, 0], 0.305, 0.28, m(BONE), 8)]
    case 2: // Overalls
      return [...legs(color), limb([0, 0.3, 0], [0, 0.52, 0], 0.26, 0.25, m(color), 8), limb([0, 0.5, 0], [0, 0.7, 0], 0.24, 0.16, m(0xd8d0b8), 8), ...[-1, 1].map((s) => limb([s * 0.13, 0.48, 0.23], [s * 0.1, 0.71, 0.12], 0.045, 0.04, m(color), 4))]
    case 3: // Barrel
      return [...legs(DARK), limb([0, 0.22, 0], [0, 0.45, 0], 0.28, 0.35, m(color), 9), limb([0, 0.45, 0], [0, 0.7, 0], 0.35, 0.28, m(color), 9), ...[0.27, 0.6].map((y) => limb([0, y, 0], [0, y + 0.06, 0], 0.345, 0.345, m(0x4a3a3a), 9))]
    case 4: { // Knight armor
      const steel = m(STEEL)
      const cloth = m(color)
      const brass = m(BRASS)
      const cape = limb([0, 0.08, -0.36], [0, 0.68, -0.2], 0.36, 0.2, cloth, 4)
      cape.scale.z = 0.18
      return [
        ...sides((s) => [limb([s * 0.13, 0.03, 0.01], [s * 0.12, 0.34, 0], 0.115, 0.105, steel), ball([s * 0.13, 0.05, 0.08], [0.1, 0.06, 0.15], steel, 5)]),
        limb([0, 0.28, 0], [0, 0.48, 0], 0.31, 0.24, steel, 8),
        ball([0, 0.57, 0], [0.28, 0.2, 0.24], steel, 8),
        box([0, 0.3, 0.24], [0.26, 0.36, 0.07], cloth),
        box([0, 0.57, 0.22], [0.09, 0.2, 0.06], cloth),
        limb([0, 0.43, 0], [0, 0.48, 0], 0.28, 0.27, brass, 8),
        ...sides((s) => [ball([s * 0.33, 0.67, 0], [0.18, 0.14, 0.18], steel, 7), ball([s * 0.35, 0.6, 0], [0.19, 0.05, 0.19], brass, 7), limb([s * 0.32, 0.54, 0.1], [s * 0.39, 0.47, 0.19], 0.085, 0.095, steel)]),
        cape,
      ]
    }
    case 5: { // Samurai armor
      const cloth = m(color)
      const plate = m(LACQUER)
      const brass = m(0xd8b04c, 0x302000)
      return [
        // Wide trousers, then layered plates.
        ...sides((s) => [limb([s * 0.16, 0.04, 0], [s * 0.12, 0.36, 0], 0.17, 0.13, cloth), ball([s * 0.16, 0.04, 0.07], [0.09, 0.05, 0.14], plate, 5)]),
        ...[0, 1, 2].map((i) => limb([0, 0.24 + i * 0.07, 0], [0, 0.31 + i * 0.07, 0], 0.39 - i * 0.05, 0.35 - i * 0.05, i % 2 ? cloth : plate, 8)),
        limb([0, 0.45, 0], [0, 0.7, 0], 0.27, 0.23, plate, 8),
        ...[0.51, 0.6].map((y) => limb([0, y, 0], [0, y + 0.03, 0], 0.275, 0.27, cloth, 8)),
        ball([0, 0.56, 0.26], [0.06, 0.06, 0.03], brass, 6),
        ...sides((s) => [0, 1, 2].map((i) => {
          const board = box([s * (0.34 + i * 0.045), 0.7 - i * 0.09, 0.02], [0.08, 0.1, 0.34], i % 2 ? cloth : plate)
          board.rotation.z = s * 0.5
          return board
        })),
        ...sides((s) => [limb([s * 0.33, 0.53, 0.12], [s * 0.38, 0.48, 0.18], 0.085, 0.09, plate)]),
      ]
    }
    case 6: { // Crustjaw armor
      const hide = m(HIDE)
      const plate = m(PLATE)
      const bone = m(BONE)
      const cloth = m(color)
      return [
        ...sides((s) => [limb([s * 0.13, 0.04, 0], [s * 0.12, 0.34, 0], 0.13, 0.11, hide), ...[-0.05, 0.05].map((x) => limb([s * 0.13 + x, 0.05, 0.1], [s * 0.13 + x, 0.03, 0.24], 0.035, 0.005, bone, 4))]),
        limb([0, 0.26, 0], [0, 0.7, 0], 0.3, 0.2, hide, 7),
        ball([0, 0.56, 0.06], [0.26, 0.17, 0.22], plate, 7),
        ball([0, 0.52, -0.16], [0.3, 0.26, 0.2], plate, 7),
        ...[0.64, 0.46].map((y) => limb([0, y, -0.3], [0, y + 0.1, -0.52], 0.08, 0.005, bone, 5)),
        box([0, 0.27, 0.27], [0.22, 0.26, 0.05], cloth),
        limb([0, 0.37, 0], [0, 0.44, 0], 0.3, 0.285, cloth, 8),
        ...sides((s) => [
          ball([s * 0.35, 0.68, 0], [0.21, 0.16, 0.21], plate, 7),
          limb([s * 0.4, 0.76, 0], [s * 0.6, 1.0, -0.02], 0.08, 0.005, bone, 5),
          limb([s * 0.44, 0.68, 0.08], [s * 0.66, 0.76, 0.12], 0.06, 0.005, bone, 5),
          limb([s * 0.32, 0.54, 0.1], [s * 0.38, 0.48, 0.18], 0.09, 0.095, hide),
        ]),
      ]
    }
    case 7: { // Bone armor
      const cloth = m(color)
      const bone = m(BONE)
      const fur = m(FUR)
      return [
        ...sides((s) => [limb([s * 0.13, 0.04, 0], [s * 0.12, 0.34, 0], 0.11, 0.1, m(LEATHER)), limb([s * 0.13, 0.05, 0], [s * 0.13, 0.17, 0], 0.15, 0.14, fur, 7), ball([s * 0.13, 0.25, 0.09], [0.07, 0.07, 0.05], bone, 5)]),
        limb([0, 0.24, 0], [0, 0.7, 0], 0.31, 0.19, cloth, 7),
        box([0, 0.55, 0.235], [0.045, 0.24, 0.04], bone),
        ...sides((s) => [0.62, 0.54, 0.46].map((y, i) => limb([s * 0.02, y, 0.245 + i * 0.012], [s * 0.21, y - 0.03, 0.14 + i * 0.015], 0.024, 0.016, bone, 4))),
        // A ruff of fur around the shoulders.
        ...Array.from({ length: 9 }, (_, i) => {
          const a = (i / 9) * Math.PI * 2 + Math.PI / 9
          return ball([Math.sin(a) * 0.27, 0.7, Math.cos(a) * 0.2 - 0.03], [0.13, 0.1, 0.13], fur, 5)
        }),
        limb([0, 0.33, 0], [0, 0.38, 0], 0.3, 0.29, m(LEATHER), 8),
        ball([0, 0.35, 0.28], [0.08, 0.08, 0.05], bone, 6),
        ...sides((s) => [limb([s * 0.36, 0.76, -0.02], [s * 0.56, 0.92, -0.04], 0.06, 0.005, bone, 5)]),
      ]
    }
    case 8: { // Ranger gear
      const cloth = m(color)
      const leather = m(LEATHER)
      const strap = limb([-0.19, 0.68, 0.14], [0.22, 0.38, 0.26], 0.035, 0.035, leather, 4)
      return [
        ...sides((s) => [limb([s * 0.13, 0.03, 0], [s * 0.12, 0.3, 0], 0.115, 0.1, leather)]),
        limb([0, 0.14, -0.02], [0, 0.44, 0], 0.38, 0.24, cloth, 7),
        limb([0, 0.42, 0], [0, 0.7, 0], 0.25, 0.18, leather, 7),
        limb([0, 0.4, 0], [0, 0.46, 0], 0.265, 0.26, m(DARK), 7),
        box([0, 0.43, 0.25], [0.08, 0.08, 0.04], m(BRASS)),
        strap,
        // A short cape over the shoulders.
        limb([0, 0.54, -0.04], [0, 0.76, -0.02], 0.4, 0.17, cloth, 8),
        // A quiver, which leaves room for loot on the back.
        limb([0.12, 0.42, -0.34], [0.26, 0.82, -0.32], 0.08, 0.09, leather, 6),
        ...[-0.04, 0.02, 0.06].map((x, i) => limb([0.26 + x, 0.8, -0.32 + i * 0.03], [0.31 + x, 1.0, -0.32 + i * 0.03], 0.012, 0.035, m(BONE), 4)),
        ...sides((s) => [limb([s * 0.31, 0.55, 0.09], [s * 0.38, 0.48, 0.18], 0.08, 0.085, leather)]),
      ]
    }
    default: // Tunic
      return [...legs(DARK), limb([0, 0.24, 0], [0, 0.7, 0], 0.3, 0.16, m(color), 7), limb([0, 0.38, 0], [0, 0.45, 0], 0.27, 0.26, m(DARK), 7)]
  }
}

/** A starting weapon, held at the origin and pointing up. */
function weaponModel(kind: Starter, m: (c: number, glow?: number) => Mat): THREE.Object3D[] {
  const wood = m(0x7a5238)
  switch (kind) {
    case 'longsword': {
      // A slim, single-edged blade that curves away from its cutting edge.
      const steel = m(0xd4deea, 0x2c3850)
      const spine = m(0x4a5068)
      const curve = (y: number, edge = 0): P => [0, y, edge - 0.17 * Math.max(0, y) ** 2]
      const blade = [0.1, 0.36, 0.62, 0.88, 1.14].flatMap((y) => {
        const cut = limb(curve(y), curve(y + 0.27), 0.075, 0.075, steel, 4)
        const back = limb(curve(y, -0.055), curve(y + 0.27, -0.055), 0.03, 0.03, spine, 4)
        cut.scale.x = 0.35
        return [cut, back]
      })
      const point = limb(curve(1.4), curve(1.6, 0.03), 0.075, 0.005, steel, 4)
      point.scale.x = 0.35
      const sword = group(
        '',
        limb([0, -0.36, 0.01], [0, 0.07, 0], 0.036, 0.036, m(DARK)),
        ...[-0.29, -0.19, -0.09, 0.01].map((y) => limb([0, y, 0], [0, y + 0.035, 0], 0.044, 0.044, m(BONE))),
        limb([0, 0.07, 0], [0, 0.1, 0], 0.125, 0.125, m(0xb08a3c), 8),
        ...blade,
        point,
      )
      // Held ready, with its broad side to the fight camera.
      sword.rotation.set(-0.1, 0.5, 0)
      return [sword]
    }
    case 'hammer':
      return [limb([0, -0.2, 0], [0, 0.75, 0], 0.05, 0.05, wood), limb([0, 0.75, -0.3], [0, 0.75, 0.32], 0.22, 0.22, m(0x7c8696), 7), limb([0, 0.75, 0.22], [0, 0.75, 0.36], 0.25, 0.25, m(0xa9b4c2), 7)]
    case 'flail': {
      const iron = m(0x6c7488)
      const at: P = [0, 0.3, 0.5]
      const spikes: P[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
      return [
        limb([0, -0.25, 0], [0, 0.62, 0], 0.05, 0.05, wood),
        limb([0, 0.55, 0], [0, 0.68, 0], 0.075, 0.075, iron),
        ...([[0.68, 0.1], [0.64, 0.23], [0.55, 0.36]] as const).map(([y, z]) => ball([0, y, z], [0.035, 0.06, 0.075], iron, 5)),
        ball(at, 0.2, iron),
        ...spikes.map(([x, y, z]) => limb([x * 0.15, at[1] + y * 0.15, at[2] + z * 0.15], [x * 0.36, at[1] + y * 0.36, at[2] + z * 0.36], 0.075, 0.01, m(BONE), 4)),
      ]
    }
    case 'lantern':
      return [limb([0, -0.3, 0], [0, 0.75, 0], 0.04, 0.04, wood), limb([0, 0.73, 0], [0, 0.73, 0.32], 0.03, 0.03, wood), box([0, 0.48, 0.32], [0.2, 0.26, 0.2], m(0xfff0a0, 0xc09030)), limb([0, 0.62, 0.32], [0, 0.72, 0.32], 0.17, 0.03, m(DARK), 4), box([0, 0.33, 0.32], [0.24, 0.05, 0.24], m(DARK))]
  }
}

/** Loot as worn: tail on the back, shield on the left arm, lance over the shoulder, charm on the belt. */
/** Cursed loot is tinted purple and glows. */
const cursedPaint = (c: number) => retro(new THREE.Color(c).lerp(new THREE.Color(0x8a30ff), 0.45), { glow: 0x8020d0, glowPower: 0.7, glitch: { value: 0.35 } })

export function lootModel({ kind, cursed }: Pick<Item, 'kind' | 'cursed'>, m: (c: number, glow?: number) => Mat = cursed ? cursedPaint : (c, glow) => retro(c, { glow })): THREE.Group {
  switch (kind) {
    case 'whip':
      return group(kind, limb([0, 0, 0], [0, 0.12, -0.4], 0.14, 0.11, m(0x5e7f5a)), limb([0, 0.12, -0.4], [0.05, 0.45, -0.7], 0.11, 0.07, m(0x5e7f5a)), ball([0.05, 0.52, -0.72], 0.14, m(0x6d5a86)), ...([[0.2, 0, 0], [-0.2, 0, 0], [0, 0.2, 0]] as P[]).map((d) => limb([0.05, 0.52, -0.72], [0.05 + d[0], 0.52 + d[1], -0.72], 0.06, 0.01, m(BONE), 4)))
    case 'shield':
      return group(kind, ball([0, 0, 0], [0.4, 0.46, 0.14], m(0x6d5a86), 8), ...([[0, 0, 0], [0.2, 0.2, -0.02], [-0.2, 0.2, -0.02], [0, -0.26, -0.02]] as P[]).map((p) => limb([p[0], p[1], 0.08], [p[0] * 1.2, p[1] * 1.2, 0.32], 0.07, 0.01, m(BONE), 4)))
    case 'lance':
      return group(kind, limb([0, -0.55, 0], [0, 0.2, 0], 0.04, 0.05, m(0x6a4a3a), 5), limb([0, 0.2, 0], [0, 1.1, 0], 0.13, 0.01, m(BONE), 6))
    case 'fan':
      return group(kind, ...[-2, -1, 0, 1, 2].flatMap((i) => [limb([0, 0, 0], [i * 0.2, 0.75 - Math.abs(i) * 0.09, 0], 0.03, 0.02, m(BONE), 4), limb([i * 0.07, 0.25, 0], [i * 0.24, 0.95 - Math.abs(i) * 0.1, 0], 0.11, 0.01, m(i % 2 ? 0x2a2c48 : 0x7a84c0), 3)]), ball([0, 0, 0], 0.07, m(0x9fffe8, 0x58ffd0), 5))
    case 'cage':
      return group(kind, ball([0, 0, 0], [0.15, 0.19, 0.15], m(0x9fffe8, 0x58ffd0), 6), ...[0, 1, 2, 3, 4, 5].flatMap((i) => {
        const [x, z] = [Math.sin((i * Math.PI) / 3) * 0.26, Math.cos((i * Math.PI) / 3) * 0.26]
        return [limb([0, 0.34, 0], [x, 0.05, z], 0.03, 0.035, m(BONE), 4), limb([x, 0.05, z], [x * 0.3, -0.3, z * 0.3], 0.035, 0.02, m(BONE), 4)]
      }))
    case 'beak':
      return group(kind, limb([0, -0.55, 0], [0, 0.2, 0], 0.045, 0.05, m(0x39405e), 5), limb([0, 0.15, 0], [0.03, 0.65, 0], 0.17, 0.1, m(BONE), 5), limb([0.03, 0.65, 0], [0.24, 1.15, 0], 0.1, 0.01, m(BONE), 5), ball([0, 0.25, 0.14], 0.05, m(0xe0ff70, 0xc0ff30), 4))
    case 'hooves':
      return group(kind, ...[-1, 1].flatMap((s) => [limb([s * 0.14, -0.05, 0], [s * 0.14, 0.42, 0], 0.11, 0.08, m(0x6a5f68), 5), limb([s * 0.14, -0.2, 0.05], [s * 0.14, -0.02, 0], 0.15, 0.1, m(DARK), 5), ball([s * 0.14, 0.42, 0], 0.09, m(BONE), 5)]))
    case 'cloak':
      return group(kind, limb([0, -0.42, -0.08], [0, 0.32, 0], 0.4, 0.17, m(0x7a6a62), 7), ...[-0.26, -0.09, 0.09, 0.26].map((x) => limb([x, -0.5, -0.1], [x * 1.1, -0.18, -0.14], 0.09, 0.01, m(0xa8ffe8, 0x58ffd0), 4)))
    case 'bow':
      return group(kind, ...[-1, 1].flatMap((s) => [limb([0, 0, 0], [0.24, s * 0.42, 0], 0.055, 0.045, m(0x8c7c68), 5), limb([0.24, s * 0.42, 0], [0.1, s * 0.85, 0], 0.045, 0.01, m(0x8c7c68), 5), limb([0.22, s * 0.36, 0], [0.45, s * 0.5, 0], 0.035, 0.005, m(BONE), 4), limb([0.1, s * 0.83, 0], [0.1, 0, 0], 0.012, 0.012, m(0xa8ffe8, 0x58ffd0), 3)]))
    case 'claws':
      return group(kind, ...[-1, 1].flatMap((s) => [ball([s * 0.2, 0, 0], [0.15, 0.1, 0.13], m(0x7c606c), 6), ...[-0.09, 0, 0.09].map((t) => limb([s * 0.2 + t, 0.02, 0], [s * 0.2 + t * 1.6, 0.52 - Math.abs(t) * 0.8, 0.08], 0.05, 0.005, m(BONE), 4))]))
    case 'plate':
      return group(kind, box([0, 0.1, 0], [0.6, 0.7, 0.16], m(0x6f7688)), box([0.03, 0.08, -0.06], [0.68, 0.6, 0.1], m(0x545a6c)), ...([[0.12, 0.25, 0], [-0.15, 0, 0]] as P[]).map(([x, y]) => limb([x, y, 0.05], [x * 1.2, y, 0.3], 0.09, 0.01, m(0x6f7688), 4)))
    case 'skull':
      return group(kind, ball([0, 0.08, 0], [0.24, 0.25, 0.26], m(BONE), 7), box([0, -0.16, 0.06], [0.24, 0.12, 0.2], m(BONE)), ball([0, 0.04, 0.2], [0.11, 0.11, 0.08], m(0xffe6b0, 0xffb860), 6), ...Array.from({ length: 7 }, (_, i) => {
        const [x, y] = [Math.sin((i / 7) * Math.PI * 2), Math.cos((i / 7) * Math.PI * 2)]
        return limb([x * 0.12, 0.04 + y * 0.12, 0.22], [x * 0.3, 0.04 + y * 0.3, 0.36], 0.045, 0.01, m(0xc88a90), 4)
      }))
    case 'chain':
      return group(kind, ...[0, 1, 2, 3, 4].map((i) => {
        const link = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.04, 4, 6), m(0x8a90a8))
        link.position.set(Math.sin(i * 1.3) * 0.12, i * 0.17, 0)
        link.rotation.y = i % 2 ? Math.PI / 2 : 0
        return link
      }), limb([0, -0.05, 0], [0, -0.35, 0], 0.07, 0.19, m(0xb08a4c), 6))
    case 'grave':
      return group(kind, box([0, 0.15, 0], [0.55, 0.75, 0.14], m(0x8088a0)), ball([0, 0.52, 0], [0.275, 0.24, 0.07], m(0x8088a0), 8), box([0, -0.2, 0.01], [0.6, 0.14, 0.18], m(0x5c7a66)), box([0, 0.3, 0.08], [0.07, 0.34, 0.03], m(DARK)), box([0, 0.35, 0.08], [0.24, 0.07, 0.03], m(DARK)))
    case 'bell':
      return group(kind, limb([0, -0.2, 0], [0, 0.18, 0], 0.27, 0.13, m(0x6f9478), 8), limb([0, -0.25, 0], [0, -0.18, 0], 0.3, 0.29, m(0xb08a4c), 8), ball([0, 0.2, 0], [0.14, 0.09, 0.14], m(0x6f9478), 7), ball([0, -0.29, 0], 0.08, m(0xffd070, 0xffa830), 5))
    case 'heart':
      return group(kind, ...[-1, 1].map((s) => ball([s * 0.09, 0.05, 0], [0.14, 0.15, 0.12], m(0xc03890, 0xa01870), 6)), limb([0, 0.04, 0], [0, -0.24, 0], 0.17, 0.01, m(0xc03890, 0xa01870), 6), limb([0.05, 0.15, 0], [0.1, 0.32, 0], 0.05, 0.04, m(0x6d5a86), 5))
    case 'charm':
      return group(kind, ball([0, 0, 0], [0.13, 0.17, 0.13], m(0x60ffa0, 0x30b060), 6))
  }
}

export function hunterModel(look: Look, colorIndex: number, items: Pick<Item, 'kind' | 'cursed'>[] = [], statue = false): THREE.Group {
  const stone = retro(0x8c8ca4, { slice: true, glitch: { value: 0.35 } })
  const m = (c: number, glow?: number): Mat => (statue ? stone : retro(c, { glow }))
  const color = COLORS[colorIndex]
  const worn = items.map((item) => {
    const { kind } = item
    const g = statue ? lootModel(item, m) : lootModel(item)
    if (kind === 'whip') g.position.set(0, 0.35, -0.2)
    if (kind === 'shield') g.position.set(-0.36, 0.5, 0.3)
    if (kind === 'lance') {
      g.position.set(-0.1, 0.65, -0.3)
      g.rotation.z = 0.6
    }
    if (kind === 'fan' || kind === 'grave' || kind === 'chain' || kind === 'plate' || kind === 'claws') g.position.set(kind === 'fan' ? 0 : -0.1, 0.5, -0.34)
    if (kind === 'cloak') g.position.set(0, 0.5, -0.2)
    if (kind === 'hooves') g.position.set(0, 0.42, -0.32)
    if (kind === 'bow') {
      g.position.set(0.05, 0.62, -0.34)
      g.rotation.z = 0.5
    }
    if (kind === 'beak') {
      g.position.set(0.1, 0.65, -0.32)
      g.rotation.z = -0.6
    }
    if (kind === 'cage' || kind === 'bell' || kind === 'skull') {
      g.position.set(-0.42, 0.42, 0.1)
      g.scale.setScalar(0.75)
    }
    if (kind === 'charm' || kind === 'heart') g.position.set(-0.25, 0.32, 0.22)
    return g
  })
  const weapon = group('weapon', ...weaponModel(STARTERS[look.weapon], m))
  weapon.position.set(0.4, 0.48, 0.2)
  // Turned a little, so its shape reads from the front.
  weapon.rotation.y = 0.7
  const body = group(
    'hunter',
    ...clothes(look.outfit, m, color),
    ball([0, 0.88, 0.02], 0.22, m(SKIN)),
    ball([0, 0.94, -0.04], [0.25, 0.2, 0.24], m(color)),
    ...[-1, 1].map((s) => ball([s * 0.08, 0.87, 0.23], [0.03, 0.045, 0.02], m(DARK), 5)),
    limb([0.18, 0.6, 0], [0.38, 0.48, 0.18], 0.07, 0.065, m(color)),
    limb([-0.18, 0.6, 0], [-0.36, 0.48, 0.18], 0.07, 0.065, m(color)),
    weapon,
    ...hat(look.hat, m, color),
    ...worn,
  )
  body.scale.setScalar(1.15)
  return body
}

/** A group that rotates around `at`, while its parts keep whole-model coordinates. */
export const joint = (name: string, at: P, ...parts: THREE.Object3D[]) => {
  const inner = group('', ...parts)
  inner.position.set(-at[0], -at[1], -at[2])
  const outer = group(name, inner)
  outer.position.set(...at)
  outer.userData.y = at[1]
  return outer
}

/** Old Crustjaw, facing +z, with named joints for src/render/boss.ts to animate. */
export function bossModel(fx: Pick<RetroOptions, 'glitch' | 'flash' | 'dissolve'>): THREE.Group {
  const m = (c: number, glow?: number, glowPower?: number) => retro(c, { glow, glowPower, ...fx })
  const skin = m(0x5e7f5a)
  const claw = m(BONE)
  const dark = m(0x2a1426)
  // Each breakable part has its own materials, so its orange glow can pulse alone.
  const part = (c: number) => m(c, ORANGE, 0.1)

  const leg = (name: string, s: number, z: number) =>
    joint(name, [s * 0.85, 1.1, z * 0.8], limb([s * 0.85, 1.1, z * 0.8], [s * 1.25, 0.25, z * 1.05], 0.42, 0.3, skin), ball([s * 1.28, 0.2, z * 1.05 + 0.12], [0.38, 0.21, 0.46], skin), ...[-0.22, 0, 0.22].map((t) => limb([s * 1.28 + t, 0.14, z * 1.05 + 0.45], [s * 1.28 + t * 1.2, 0.05, z * 1.05 + 0.78], 0.09, 0.01, claw, 4)))

  const plate = part(0x6d5a86)
  const spike = part(BONE)
  const spots: [number, number, number][] = [[0, 0.75, 0.6], [0, 0, 0.85], [0, -0.8, 0.75], [-0.75, 0.4, 0.55], [0.75, 0.4, 0.55], [-0.8, -0.5, 0.65], [0.8, -0.5, 0.65]]
  const shell = group('shell', ball([0, 1.6, -0.25], [1.45, 1.1, 1.55], plate, 9), ...spots.map(([x, z, l]) => {
    const n = new THREE.Vector3(x / 1.1, Math.sqrt(Math.max(0.1, 1 - (x / 1.5) ** 2 - (z / 1.6) ** 2)), z / 1.2).normalize()
    const p: P = [n.x * 1.38, 1.55 + n.y * 1.02, -0.25 + n.z * 1.46]
    return limb(p, [p[0] + n.x * l, p[1] + n.y * l, p[2] + n.z * l], 0.24, 0.01, spike, 5)
  }))

  const tailSkin = part(0x5e7f5a)
  const mace = part(0x6d5a86)
  const maceSpike = part(BONE)
  // Nested segments, so each bend carries through to the tip.
  // Torn-open wounds: three claw marks on each spot, hidden until they're torn.
  const flesh = m(0xff8fd0, 0xff50b0, 1.1)
  const gash = (name: string, ...marks: [P, P][]) => {
    const g = group(name, ...marks.map(([at, size]) => ball(at, size, flesh, 5)))
    g.visible = false
    return g
  }
  const shellGash = gash('gash-shell', ...[-1, 1].flatMap((s) => [[0.5, 2.66], [0.8, 2.54], [1.08, 2.36]].map(([x, y]): [P, P] => [[s * x, y, -0.2 + x * 0.2], [0.1, 0.1, 0.62]])))
  const hornGash = gash('gash-horn', ...[-0.28, 0, 0.28].map((x): [P, P] => [[x, 2.0 - Math.abs(x) * 0.25, 1.85 + Math.abs(x) * 0.4], [0.085, 0.1, 0.46]]))

  const tail = group('tail')
  tail.position.set(0, 1.05, -1.35)
  let end: THREE.Object3D = tail
  let from: P = [0, 0, 0]
  for (let i = 0; i < 7; i++) {
    const to: P = [Math.sin(i * 0.32) * 0.5, i * i * 0.045 - 0.05, -0.4 - i * 0.36]
    const step: P = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
    const segment = group(`tail${i}`, limb([0, 0, 0], step, 0.52 - i * 0.05, 0.47 - i * 0.05, tailSkin), ball(step, 0.45 - i * 0.05, tailSkin, 6))
    if (i > 0 && i < 5) segment.add(gash(`gash-tail${i}`, [[0, step[1] / 2 + 0.44 - i * 0.045, step[2] / 2], [0.3 - i * 0.03, 0.12, 0.09]]))
    end.add(segment)
    const next = group('')
    next.position.set(...step)
    segment.add(next)
    end = next
    from = to
  }
  end.add(ball([0, 0, 0], 0.45, mace), ...([[1, 0.2, 0], [-1, 0.2, 0], [0, 1, 0], [0, 0.2, -1]] as P[]).map((d) => limb([d[0] * 0.35, d[1] * 0.35, d[2] * 0.35], [d[0] * 0.95, d[1] * 0.95, d[2] * 0.95], 0.16, 0.01, maceSpike, 4)))

  const eye = m(0xffd23c, 0xffb020, 0.9)
  const snout = group('snout')
  snout.position.set(0, 1.35, 2.7)
  const upper: THREE.Object3D[] = []
  const lower: THREE.Object3D[] = []
  for (let i = -3; i < 4; i++) {
    const x = Math.sin(i * 0.36) * 0.55
    const z = 2.12 + Math.cos(i * 0.36) * 0.62
    upper.push(limb([x, 1.34, z], [x, 1.08, z + 0.02], 0.08, 0.01, claw, 4))
    if (i % 2) lower.push(limb([x * 0.92, 1.08, z - 0.05], [x * 0.92, 1.32, z - 0.03], 0.07, 0.01, claw, 4))
  }
  const eyes = group('eyes', ...[-1, 1].map((s) => ball([s * 0.4, 1.78, 2.3], [0.19, 0.2, 0.16], eye, 5)))
  const jaw = joint('jaw', [0, 1.15, 1.5], ball([0, 1.05, 2.05], [0.6, 0.2, 0.7], skin), ball([0, 1.16, 2.08], [0.5, 0.12, 0.6], dark), ...lower)
  const hornMat = part(BONE)
  const horn = group('horn', ...[-1, 1].flatMap((s) => [limb([s * 0.45, 1.85, 1.7], [s * 1.05, 2.2, 1.75], 0.22, 0.17, hornMat), limb([s * 1.05, 2.16, 1.74], [s * 1.2, 2.85, 2.2], 0.17, 0.01, hornMat)]))

  // The mecha variant's weapons. Each sits inside the part that carries it, so it breaks off with that part.
  const steel = m(STEEL)
  const gun = m(0x2a2f3a)
  shell.add(group('mecha-shell', ...sides((s) => [
    box([s * 0.72, 2.74, -0.3], [0.62, 0.42, 1.15], steel),
    box([s * 0.72, 2.46, -0.3], [0.22, 0.3, 0.5], gun),
    ...[-0.16, 0.16].map((x) => limb([s * 0.72 + x, 2.76, 0.2], [s * 0.72 + x, 2.8, 0.42], 0.13, 0.13, gun, 6)),
  ])))
  horn.add(group('mecha-horn', ball([0, 2.2, 1.5], [0.3, 0.3, 0.42], steel, 6), limb([0, 2.04, 1.55], [0, 1.98, 2.7], 0.15, 0.13, steel), limb([0, 1.98, 2.7], [0, 1.97, 2.96], 0.2, 0.25, gun)))

  const weak = group('weak', ball([-1.3, 1.5, 0], [0.4, 0.45, 0.45], m(ORANGE, ORANGE, 1.2), 6))
  // The duplicated limb: a leg that shouldn't be there.
  const extra = leg('extra', 1, 0.05)
  extra.position.add(new THREE.Vector3(0.35, 0.9, 0))
  extra.rotation.z = 0.7
  weak.visible = extra.visible = false

  const head = joint('head', [0, 1.4, 1.2], ball([0, 1.45, 1.85], [0.72, 0.58, 0.78], skin), ball([0, 1.25, 2.05], [0.55, 0.16, 0.7], dark), eyes, snout, ...upper, jaw, horn, hornGash)
  // Everything except the hind legs hangs from the hips, so it can rear up.
  const torso = joint('torso', [0, 0.9, -0.95], ball([0, 1.2, 0], [1.2, 0.85, 1.55], skin, 9), ball([0, 0.95, 0.35], [1, 0.7, 1.35], m(0x98a070), 8), head, leg('leg0', -1, 1), leg('leg1', 1, 1), shell, shellGash, tail, weak, extra)
  return group('boss', torso, leg('leg2', -1, -0.95), leg('leg3', 1, -0.95))
}

/** A crustling: a small, big-clawed copy of its parent, facing +z. */
export function crustlingModel(fx: Pick<RetroOptions, 'glitch' | 'flash'>): THREE.Group {
  const shell = retro(0x8a62b8, fx)
  const skin = retro(HIDE, fx)
  const bone = retro(BONE, fx)
  const eye = retro(0xffd23c, { ...fx, glow: 0xffb020, glowPower: 1 })
  return group(
    'crustling',
    ball([0, 0.36, -0.06], [0.42, 0.33, 0.46], shell, 7),
    ball([0, 0.26, 0.3], [0.26, 0.17, 0.24], skin, 6),
    ...[[0, 0.66, -0.05], [-0.2, 0.58, -0.2], [0.2, 0.58, -0.2]].map(([x, y, z]) => limb([x, y - 0.04, z], [x * 1.5, y + 0.24, z - 0.1], 0.08, 0.005, bone, 4)),
    ...[-0.1, 0, 0.1].map((x) => limb([x, 0.27, 0.5], [x, 0.15, 0.55], 0.035, 0.005, bone, 4)),
    ...[-1, 1].flatMap((s) => [
      ball([s * 0.14, 0.42, 0.42], 0.075, eye, 5),
      group(`claw${s}`, limb([s * 0.3, 0.26, 0.2], [s * 0.48, 0.24, 0.5], 0.08, 0.1, skin, 5), ball([s * 0.47, 0.25, 0.62], [0.13, 0.11, 0.18], shell, 5), limb([s * 0.4, 0.25, 0.7], [s * 0.36, 0.25, 0.92], 0.06, 0.005, bone, 4), limb([s * 0.54, 0.25, 0.7], [s * 0.48, 0.25, 0.94], 0.06, 0.005, bone, 4)),
      ...[-0.25, 0.02].map((z) => limb([s * 0.3, 0.24, z], [s * 0.56, 0.02, z - 0.06], 0.06, 0.02, skin, 4)),
    ]),
  )
}

/** A bare, crooked tree. */
const deadTree = (bark: Mat) => group('tree', limb([0, -0.3, 0], [0.15, 1.7, 0], 0.32, 0.18, bark), limb([0.15, 1.6, 0], [-0.5, 3, 0.1], 0.17, 0.03, bark, 5), limb([0.12, 1.5, 0], [0.95, 2.5, -0.2], 0.14, 0.02, bark, 5), limb([-0.2, 2.3, 0], [0.25, 2.95, 0], 0.08, 0.01, bark, 4))

/** A tree inside the arena, pale enough to spot, and the stump it leaves. */
export function arenaTree(): THREE.Group {
  const bark = retro(0x9a8ea0)
  const tree = deadTree(bark)
  tree.scale.setScalar(1.55)
  const roots = [0, 1, 2, 3, 4].map((i) => limb([0, 0.25, 0], [Math.sin(i * 1.26) * 0.85, 0, Math.cos(i * 1.26) * 0.85], 0.2, 0.03, bark, 4))
  return group('arena-tree', tree, group('stump', ...roots, limb([0, -0.1, 0], [0.03, 0.55, 0], 0.5, 0.42, bark, 7)))
}

export function boulderModel(): THREE.Group {
  const stone = retro(0x8a90a8)
  const dark = retro(0x666c84)
  return group('boulder', ball([0, 0.62, 0], [0.95, 0.9, 0.9], stone, 6), ball([0.45, 0.35, 0.35], [0.5, 0.42, 0.45], dark, 5), ball([-0.5, 0.3, 0.2], [0.42, 0.38, 0.5], dark, 5), ball([-0.1, 1.25, -0.1], [0.5, 0.38, 0.5], stone, 5))
}

/** The hole below the marsh: a floor of black rock, and walls too steep to climb. */
export function caveScenery(r: number, shrooms: { x: number; z: number }[]): { group: THREE.Group; caps: THREE.MeshLambertMaterial } {
  const g = group('cave')
  const noise = (n: number) => Math.abs(Math.sin(n * 91.7) * 43758.5) % 1
  const ground = new THREE.PlaneGeometry(60, 60, 60, 60).rotateX(-Math.PI / 2)
  const at = ground.attributes.position
  const colors: number[] = []
  for (let i = 0; i < at.count; i++) {
    const c = new THREE.Color(0x3a3a4c).lerp(new THREE.Color(0x5a5468), noise(i))
    colors.push(c.r, c.g, c.b)
    if (Math.hypot(at.getX(i), at.getZ(i)) > r + 1.5) at.setY(i, noise(i + 5) * 0.6)
  }
  ground.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  ground.computeVertexNormals()
  const floor = retro(0xffffff)
  floor.vertexColors = true
  g.add(new THREE.Mesh(ground, floor))
  const wall = retro(0x5c566e)
  const deep = retro(0x3c384c)
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 24; i++) {
      const a = ((i + row / 2) / 24) * Math.PI * 2
      const d = r + 1.1 + row * 1.5 + noise(i + row * 40) * 0.5
      const [x, z] = [Math.sin(a) * d, Math.cos(a) * d]
      // Low toward the camera, so the wall never hides the fight.
      const height = (1.4 + row * 2 + noise(i + 9 * row) * 1.6) * (z > 0 ? Math.max(0.25, 1 - z / (r * 0.8)) : 1)
      g.add(limb([x, -0.4, z], [x * 1.05, height, z * 1.05], 1.05 + noise(i) * 0.3, 0.25 + noise(i + 3) * 0.3, row ? deep : wall, 5))
    }
  const caps = retro(0x4ce0d0, { glow: 0x2ec8b8, glowPower: 0.8 })
  const stem = retro(BONE)
  for (const [i, { x, z }] of shrooms.entries())
    for (const [dx, dz, k] of [[0, 0, 1], [0.45, 0.15, 0.6], [-0.4, 0.2, 0.5]]) g.add(limb([x + dx, 0, z + dz], [x + dx, 0.85 * k, z + dz], 0.13 * k, 0.1 * k, stem, 5), ball([x + dx, 0.9 * k, z + dz], [0.5 * k, 0.3 * k + (i % 2) * 0.03, 0.5 * k], caps, 7))
  return { group: g, caps }
}

export function scenery(arena: number): THREE.Group {
  const g = group('scenery')
  const noise = (n: number) => Math.abs(Math.sin(n * 127.1) * 43758.5) % 1
  const ground = new THREE.PlaneGeometry(110, 110, 90, 90).rotateX(-Math.PI / 2)
  const at = ground.attributes.position
  const colors: number[] = []
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i)
    const z = at.getZ(i)
    const wave = Math.sin(x * 0.55 + Math.sin(z * 0.4) * 1.7) * Math.cos(z * 0.5 + Math.sin(x * 0.3)) * 0.5 + 0.5
    const c = new THREE.Color(wave < 0.17 ? 0x3c4f78 : 0x3a5148).lerp(new THREE.Color(0x5c7050), wave * 0.7 + noise(i) * 0.3)
    colors.push(c.r, c.g, c.b)
    if (Math.hypot(x, z) > arena + 1.5) at.setY(i, (noise(i + 7) - 0.4) * 0.5)
  }
  ground.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  ground.computeVertexNormals()
  const dirt = retro(0xffffff)
  dirt.vertexColors = true
  g.add(new THREE.Mesh(ground, dirt))

  const bark = retro(0x4c3f52)
  const stone = retro(0x5a5f7c)
  const cap = retro(0x3cd0c0, { glow: 0x1f9088 })
  const stem = retro(BONE)
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2
    const r = arena + 0.7 + noise(i) * 0.5
    g.add(ball([Math.sin(a) * r, 0.1, Math.cos(a) * r], [0.35 + noise(i + 3) * 0.3, 0.25 + noise(i + 5) * 0.5, 0.35], stone, 5))
  }
  for (let i = 0; i < 22; i++) {
    const a = noise(i + 20) * Math.PI * 2
    const r = arena + 3 + noise(i + 50) * 12
    const tree = deadTree(bark)
    tree.position.set(Math.sin(a) * r, 0, Math.cos(a) * r)
    tree.rotation.y = a * 3
    tree.scale.setScalar(1.1 + noise(i + 80))
    g.add(tree)
  }
  for (let i = 0; i < 18; i++) {
    const a = noise(i + 200) * Math.PI * 2
    const r = arena + 1.4 + noise(i + 230) * 4
    const x = Math.sin(a) * r
    const z = Math.cos(a) * r
    g.add(limb([x, 0, z], [x, 0.35, z], 0.07, 0.06, stem, 5), ball([x, 0.4, z], [0.26, 0.15, 0.26], cap, 6))
  }
  return g
}
