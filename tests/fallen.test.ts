import * as THREE from 'three'
import { expect, test } from 'vitest'
import { FALL, MONSTERS } from '../src/game/config'
import { angleTo, autoAim, bodyPoint, dist, struck, tailPoint } from '../src/game/geometry'
import { hitBoss } from '../src/game/sim'
import type { MonsterKind, Vec } from '../src/game/types'
import { monsterModel } from '../src/render/monsters'
import { become, fight } from './helpers'

const KINDS = Object.keys(MONSTERS) as MonsterKind[]
/** A boss on its side, facing +z, with its head toward -x. */
function fallen(kind: MonsterKind) {
  const g = become(fight('a'), kind)
  g.boss.toppledUntil = g.time + 3
  return g
}
const head = (kind: MonsterKind): Vec => ({ x: -MONSTERS[kind].lying.head[0], z: MONSTERS[kind].lying.head[1] })
const swing = (g: ReturnType<typeof fallen>, from: Vec, at: Vec, down = true) => struck(g.boss, from, angleTo(from, at), 3.6, 1.2, down)

test.each(KINDS)('the hitbox of a fallen %s lies where its model does', (kind) => {
  const root = monsterModel(kind === 'cursed' ? 'crustjaw' : kind, {})
  root.rotation.z = FALL
  root.updateMatrixWorld(true)
  const middle = (name: string) => new THREE.Box3().setFromObject(root.getObjectByName(name)!).getCenter(new THREE.Vector3())
  const g = fallen(kind)
  expect(dist(middle('head'), head(kind))).toBeLessThan(0.6)
  const tail = middle('tail')
  expect(dist(tail, tailPoint(g.boss, tail, true))).toBeLessThan(0.6)
})

test.each(KINDS)('you can hit the head of a fallen %s from right next to it', (kind) => {
  const g = fallen(kind)
  const at = head(kind)
  for (const from of [{ x: at.x, z: at.z + 1.8 }, { x: at.x - 1.8, z: at.z + 0.3 }]) {
    expect(swing(g, from, at)).toBe('horn')
    g.players.a.pos = from
    g.time += 1
    g.boss.toppledUntil = g.time + 3
    expect(hitBoss(g, 'a', 'longsword', 'horn')[0]).toMatchObject({ e: 'hit', part: 'horn' })
  }
})

test('the back of a fallen giant is its shell', () => {
  const g = fallen('tollkeeper')
  expect(swing(g, { x: -3.5, z: -2 }, { x: -3.5, z: 0 })).toBe('shell')
})

test('the hitbox turns with the boss', () => {
  const g = fallen('tollkeeper')
  g.boss.angle = Math.PI / 2 // Its head falls toward +z.
  const [side, forward] = MONSTERS.tollkeeper.lying.head
  expect(swing(g, { x: forward + 1.8, z: side }, { x: forward, z: side })).toBe('horn')
})

test('once it stands again, there is nothing left where the head lay', () => {
  const g = fallen('tollkeeper')
  const from = { x: -6, z: 1 }
  expect(swing(g, from, head('tollkeeper'))).toBe('horn')
  expect(swing(g, from, head('tollkeeper'), false)).toBeNull()
  g.players.a.pos = from
  g.time += 5
  expect(hitBoss(g, 'a', 'longsword', 'horn')).toEqual([])
})

test('its feet can still be hit, and touch players aim at the closest spot on its body', () => {
  const g = fallen('tollkeeper')
  expect(swing(g, { x: 3, z: 0 }, { x: 0, z: 0 })).toBe('shell')
  const from = { x: -4.1, z: 4 }
  expect(dist(autoAim(g.boss, from, [], true), head('tollkeeper'))).toBeLessThan(0.7)
  expect(bodyPoint(g.boss, from)).toEqual(g.boss.pos)
})
