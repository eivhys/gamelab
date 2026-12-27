// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { HATS, OUTFITS } from '../src/net/protocol'
import { loadLook, saveLook } from '../src/look'
import { cleanLook } from '../src/net/protocol'

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})
const rng = () => 0.99

test('saved look is restored', () => {
  saveLook({ name: 'Bo', hat: 2, outfit: 3, weapon: 1 })
  expect(loadLook(rng)).toEqual({ name: 'Bo', hat: 2, outfit: 3, weapon: 1 })
})

test.each(['{broken', 'null', '[]', '"x"'])('corrupt storage %s gives a random valid look', (text) => {
  localStorage.setItem('cursed-cartridge-look', text)
  const look = loadLook(rng)
  expect(look).toMatchObject({ hat: HATS.length - 1, outfit: OUTFITS.length - 1, weapon: 3 })
  expect(cleanLook(look)).toEqual(look)
})

test('blocked storage gives a random look and does not throw', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
  expect(loadLook(rng).hat).toBe(HATS.length - 1)
  expect(() => saveLook({ name: 'Bo', hat: 0, outfit: 0, weapon: 0 })).not.toThrow()
})
