import { expect, test } from 'vitest'
import { bestFight, recordFight } from '../src/record'

function memory() {
  const data: Record<string, string> = {}
  return { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) }
}
const broken = {
  getItem(): string { throw new Error('blocked') },
  setItem(): void { throw new Error('blocked') },
}

test('a deeper fight is a new record, and a shallower one is not', () => {
  const store = memory()
  expect(bestFight(store)).toBe(0)
  expect(recordFight(7, store)).toBe(true)
  expect(bestFight(store)).toBe(7)
  expect(recordFight(5, store)).toBe(false)
  expect(recordFight(7, store)).toBe(false)
  expect(bestFight(store)).toBe(7)
})

test('a damaged record counts as none', () => {
  const store = memory()
  store.setItem('monster-mash-best', 'lots')
  expect(bestFight(store)).toBe(0)
})

test('blocked storage means no record and no error', () => {
  expect(bestFight(broken)).toBe(0)
  expect(recordFight(3, broken)).toBe(false)
})
