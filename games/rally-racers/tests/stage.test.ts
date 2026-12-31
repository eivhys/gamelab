import { expect, test } from 'vitest'
import { speak, writeNotes } from '../src/notes'
import { bestRun, clock, recordRun } from '../src/record'
import { FINISH, START } from '../src/world'
import { load } from './load'

const world = load('summer')

test('the stage is 25 km, and its road is smooth and clear', () => {
  expect(FINISH - START).toBe(25000)
  expect(world.length).toBeGreaterThan(FINISH + 200)
  for (let s = 0; s < world.length - 2; s += 2) {
    const a = world.at(s), b = world.at(s + 2)
    expect(Math.abs(b.y - a.y)).toBeLessThan(0.45)
    expect(world.surface(a.x, a.z)).toBe('road')
    expect(world.height(a.x, a.z)).toBeCloseTo(a.y, 1)
  }
  for (let s = START; s < FINISH; s += 20) {
    const p = world.at(s)
    for (const o of world.solids(p.x, p.z, 8)) expect(Math.hypot(o.x - p.x, o.z - p.z)).toBeGreaterThan(4)
  }
})

test('left is left', () => {
  const p = world.at(5000)
  expect(world.project(p.x + p.dz * 2, p.z - p.dx * 2)!.d).toBeCloseTo(2, 1)
})

test('pace notes call the real junctions', () => {
  const notes = writeNotes(world), mutanen = notes.find((n) => n.grade === 1)!
  expect(mutanen.dir).toBe(1)
  expect(mutanen.s).toBeGreaterThan(11200)
  expect(mutanen.s).toBeLessThan(11350)
  expect(speak(mutanen)).toMatch(/^right square/)
  expect(notes.filter((n) => n.kind === 'jump').length).toBeGreaterThan(5)
})

function store(broken = false) {
  const data = new Map<string, string>()
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { if (broken) throw new Error('blocked'); data.set(k, v) } }
}

test('only a faster time replaces the best, for each season on its own', () => {
  const s = store()
  expect(recordRun('summer', { time: 900, splits: [200] }, s)).toBe(true)
  expect(recordRun('summer', { time: 950, splits: [190] }, s)).toBe(false)
  expect(recordRun('winter', { time: 1100, splits: [] }, s)).toBe(true)
  expect(s.data.get('rally-racers-best')).toBe('900')
  expect(recordRun('summer', { time: 880.5, splits: [195] }, s)).toBe(true)
  expect(bestRun('summer', s)).toEqual({ time: 880.5, splits: [195] })
  expect(bestRun('winter', s)?.time).toBe(1100)
  expect(s.data.get('rally-racers-best')).toBe('880.5')
})

test('damaged or blocked storage does no harm', () => {
  const s = store()
  s.data.set('rally-racers-best-summer', '{oops')
  expect(bestRun('summer', s)).toBeUndefined()
  expect(recordRun('summer', { time: 900, splits: [] }, store(true))).toBe(true)
})

test('the clock', () => {
  expect(clock(754.32)).toBe('12:34.32')
  expect(clock(59.999)).toBe('0:59.99')
  expect(clock(5.04, 1)).toBe('0:05.0')
})
