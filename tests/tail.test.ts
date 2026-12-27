import { expect, test } from 'vitest'
import { angleTo, struck } from '../src/game/geometry'
import { hitBoss } from '../src/game/sim'
import type { Vec } from '../src/game/types'
import { fight } from './helpers'

// The boss is at the center facing +z, so its tail runs from z = -1.3 to z = -4.2.
const beside: Vec = { x: 2, z: -4 }
const tip: Vec = { x: 0, z: -4 }
const center: Vec = { x: 0, z: 0 }
const swingAt = (from: Vec, at: Vec, g = fight('a'), rematch = false) => struck(g.boss, from, angleTo(from, at), 3.6, 1.2, rematch)

test('the whole tail can be hit, not only the body in front of it', () => {
  expect(swingAt(beside, tip)).toBe('tail')
  expect(swingAt({ x: -2, z: -4 }, tip)).toBe('tail')
  expect(swingAt({ x: 0, z: -6 }, tip)).toBe('tail')
})

test('the tail turns with the boss', () => {
  const g = fight('a')
  g.boss.angle = Math.PI / 2
  expect(swingAt({ x: -4, z: 2 }, { x: -4, z: 0 }, g)).toBe('tail')
  expect(swingAt(beside, tip, g)).toBe(null)
})

test('swinging away from the tail, or from too far, misses', () => {
  expect(swingAt(beside, { x: 9, z: -4 })).toBe(null)
  expect(swingAt({ x: 3.5, z: -4.2 }, tip)).toBe(null)
})

test('a broken tail leaves nothing to hit', () => {
  const g = fight('a')
  g.boss.parts.tail = 0
  expect(swingAt(beside, tip, g)).toBe(null)
})

test('where you aim decides between the tail and the body next to it', () => {
  const from = { x: 2.2, z: -1.9 }
  expect(swingAt(from, center)).toBe('shell')
  expect(swingAt(from, { x: 0, z: -3 })).toBe('tail')
  expect(swingAt({ x: 0, z: 3 }, center)).toBe('horn')
})

test('the host accepts tail hits from beside the tail, but no other part from there', () => {
  const g = fight('a')
  g.players.a.pos = { x: 3, z: -4.5 }
  expect(hitBoss(g, 'a', 'longsword', 'horn')).toEqual([])
  expect(hitBoss(g, 'a', 'longsword', 'tail')[0]).toMatchObject({ e: 'hit', part: 'tail', strong: true })
  g.time += 1
  g.players.a.pos = { x: 0, z: -9 }
  expect(hitBoss(g, 'a', 'longsword', 'tail')).toEqual([])
})
