import { expect, test } from 'vitest'
import { type Binding, type Pad, SCREENS, createFinder, createReader, windowOf } from '../src/rig'

const pad = (axes: number[], buttons: number[] = []): Pad => ({ id: 'wheel', axes, buttons: buttons.map((value) => ({ value, pressed: value > 0.5 })) })
/** Feeds raw values of one axis at 60 frames a second. */
function watch(find: ReturnType<typeof createFinder>, values: number[]) {
  for (const v of values) { const b = find([pad([0.01, v])], 1 / 60); if (b) return b }
}
const hold = (v: number, n = 60) => Array<number>(n).fill(v), slide = (a: number, b: number, n = 30) => Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 1)) / n)

test('finds an inverted pedal that says 0 until it moves', () => {
  const b = watch(createFinder('pedal'), [...hold(0), ...slide(0.99, -1), ...hold(-1), ...slide(-1, 1), ...hold(1)])
  expect(b).toMatchObject({ kind: 'axis', index: 1, rest: 1, full: -1 })
  const read = createReader()
  expect(read([pad([0, 0])], b)).toBe(0)
  expect(read([pad([0, 1])], b)).toBe(0)
  expect(read([pad([0, -1])], b)).toBe(1)
  expect(read([pad([0, 0])], b)).toBeCloseTo(0.5)
})

test('holding a pedal down does not end the search', () => {
  expect(watch(createFinder('pedal'), [...hold(-1), ...slide(-1, 1), ...hold(1, 200)])).toBeUndefined()
})

test('a held turn sets the range of the wheel, and bound controls are skipped', () => {
  const b = watch(createFinder('turn'), [...hold(0), ...slide(0, -0.5), ...hold(-0.5)])
  expect(b).toMatchObject({ index: 1, full: -0.5 })
  const wheel: Binding = { ...b!, full: 0.5 }, read = createReader()
  expect(read([pad([0, -0.25])], wheel, 'steer')).toBe(-0.5)
  expect(read([pad([0, 0.9])], wheel, 'steer')).toBe(1)
  expect(watch(createFinder('turn', { steer: wheel }), [...hold(0), ...slide(0, 0.5), ...hold(0.5)])).toBeUndefined()
})

test('a button that is already down must be let go first', () => {
  const find = createFinder('button')
  expect([1, 1, 0, 1].map((v) => find([pad([], [v])], 1 / 60)?.index)).toEqual([undefined, undefined, undefined, 0])
})

test('neighboring screens show the same thing where they touch', () => {
  const s = { ...SCREENS, count: 3 as const }, mid = windowOf(s, 0)
  for (const side of [-1, 1] as const) {
    const w = windowOf(s, side), seam = Math.atan(side > 0 ? mid.right : mid.left), edge = Math.atan(side > 0 ? w.left : w.right) - w.yaw
    expect(edge).toBeCloseTo(seam)
  }
})
