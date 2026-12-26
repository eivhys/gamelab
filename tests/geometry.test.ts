import { expect, test } from 'vitest'
import { inZone, partAt } from '../src/game/geometry'
import type { Boss } from '../src/game/types'

const boss = { pos: { x: 0, z: 0 }, angle: 0, parts: { tail: 1, shell: 1, horn: 1 }, weakHp: 1 } as Boss

test('circle edge counts as inside', () =>
  expect(inZone({ x: 2.5, z: 0 }, { shape: 'circle', at: { x: 0, z: 0 }, r: 2.5 })).toBe(true))

test('lane covers its width and ignores points past its end', () => {
  const lane = { shape: 'lane', from: { x: 0, z: 0 }, to: { x: 0, z: 9 }, w: 2.4 } as const
  expect(inZone({ x: 1.1, z: 5 }, lane)).toBe(true)
  expect(inZone({ x: 1.3, z: 5 }, lane)).toBe(false)
  expect(inZone({ x: 0, z: 9.1 }, lane)).toBe(false)
})

test('arc wraps across ±180°', () => {
  const arc = { shape: 'arc', at: { x: 0, z: 0 }, angle: Math.PI, half: Math.PI / 3, r: 5 } as const
  expect(inZone({ x: -0.5, z: -3 }, arc)).toBe(true)
  expect(inZone({ x: 0.5, z: -3 }, arc)).toBe(true)
  expect(inZone({ x: 0, z: 3 }, arc)).toBe(false)
})

test('part follows the side you attack from', () => {
  expect(partAt(boss, { x: 0, z: 3 }, false)).toBe('horn')
  expect(partAt(boss, { x: 0, z: -3 }, false)).toBe('tail')
  expect(partAt(boss, { x: 3, z: 0 }, false)).toBe('shell')
  expect(partAt(boss, { x: -3, z: 0 }, false)).toBe('shell')
  expect(partAt(boss, { x: -3, z: 0 }, true)).toBe('weak')
})

test('part turns with the boss', () =>
  expect(partAt({ ...boss, angle: Math.PI / 2 }, { x: 3, z: 0 }, false)).toBe('horn'))

test('broken part becomes body', () =>
  expect(partAt({ ...boss, parts: { tail: 0, shell: 1, horn: 1 } }, { x: 0, z: -3 }, false)).toBe('body'))
