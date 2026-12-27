import * as THREE from 'three'
import { expect, test } from 'vitest'
import { COLORS, hunterModel } from '../src/render/models'
import { HATS, OUTFITS } from '../src/net/protocol'

function meshes(hat: number, outfit: number, color = 0) {
  const found: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>[] = []
  hunterModel({ name: 'Bo', hat, outfit, weapon: 0 }, color).traverse((o) => o instanceof THREE.Mesh && found.push(o))
  return found
}
const shape = (hat: number, outfit: number) => meshes(hat, outfit).map((m) => [...m.position.toArray(), ...m.scale.toArray()].map((n) => n.toFixed(3)).join()).join(' ')

test('there are five armor sets, each with a matching helmet', () => {
  for (const set of ['Knight', 'Samurai', 'Crustjaw', 'Bone', 'Ranger']) {
    expect(HATS.some((n) => n.startsWith(set))).toBe(true)
    expect(OUTFITS.some((n) => n.startsWith(set))).toBe(true)
  }
})

test('every name in the lobby has its own model', () => {
  expect(new Set(HATS.map((_, i) => shape(i, 0))).size).toBe(HATS.length)
  expect(new Set(OUTFITS.map((_, i) => shape(0, i))).size).toBe(OUTFITS.length)
})

test('every body piece shows the player color beyond the arms and hood', () => {
  const colored = (outfit: number) => meshes(0, outfit, 2).filter((m) => m.material.color.getHex() === COLORS[2]).length
  // The arms, the hood, and its tip.
  OUTFITS.forEach((name, i) => expect(colored(i), name).toBeGreaterThan(4))
})
