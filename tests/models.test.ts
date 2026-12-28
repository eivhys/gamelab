import * as THREE from 'three'
import { expect, test } from 'vitest'
import { COLORS, hunterModel } from '../src/render/models'
import { monsterModel } from '../src/render/monsters'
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

test('every monster has all the joints and parts that the animations move', () => {
  for (const look of ['crustjaw', 'mourngale', 'tollkeeper'] as const) {
    const names: string[] = []
    monsterModel(look, {}).traverse((o) => void (o.name && names.push(o.name)))
    for (const name of ['torso', 'head', 'jaw', 'snout', 'eyes', 'tail', 'shell', 'horn', 'weak', 'extra', 'gash-tail1', 'gash-shell', 'gash-horn', ...[0, 1, 2, 3].map((i) => `leg${i}`), ...[0, 1, 2, 3, 4, 5, 6].map((i) => `tail${i}`)])
      expect(names.filter((n) => n === name), `${look} ${name}`).toHaveLength(1)
  }
})
