// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test } from 'vitest'
import { autoAim } from '../src/game/geometry'
import { bindInput } from '../src/player'
import { fight } from './helpers'

let input: ReturnType<typeof bindInput>
let canvas: HTMLElement
beforeEach(() => {
  canvas = document.body.appendChild(document.createElement('canvas'))
  input = bindInput(canvas, () => ({ x: 5, z: 5 }))
})
afterEach(() => {
  input.dispose()
  document.body.replaceChildren()
  document.body.className = ''
})
const send = (type: string, target: EventTarget, id: number, x = 0, y = 0, pointerType = 'touch') =>
  target.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType, clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true }))
function control(name: string) {
  const b = document.body.appendChild(document.createElement('button'))
  b.dataset.hold = name
  return b
}

test('dragging a thumb moves in that direction and never attacks', () => {
  send('pointerdown', canvas, 1, 100, 200)
  expect(input.read()).toMatchObject({ x: 0, z: 0, attack: false })
  send('pointermove', canvas, 1, 140, 170)
  const { x, z } = input.read()
  expect(Math.atan2(z, x)).toBeCloseTo(Math.atan2(-30, 40))
  send('pointerup', canvas, 1, 140, 170)
  expect(input.read()).toMatchObject({ x: 0, z: 0 })
})

test('a resting thumb does not drift', () => {
  send('pointerdown', canvas, 1, 100, 200)
  send('pointermove', canvas, 1, 104, 203)
  expect(input.read()).toMatchObject({ x: 0, z: 0 })
})

test('one thumb moves while another holds attack', () => {
  const attack = control('attack')
  send('pointerdown', canvas, 1, 100, 200)
  send('pointermove', canvas, 1, 150, 200)
  send('pointerdown', attack, 2, 700, 300)
  send('pointermove', attack, 2, 720, 310)
  expect(input.read()).toMatchObject({ x: 1, z: 0, attack: true })
  send('pointerup', attack, 2)
  expect(input.read()).toMatchObject({ x: 1, z: 0, attack: false })
})

test('a tap shorter than one frame still counts, once', () => {
  const dodge = control('dodge')
  send('pointerdown', dodge, 3)
  send('pointerup', dodge, 3)
  expect(input.read().dodge).toBe(true)
  expect(input.read().dodge).toBe(false)
})

test('an interrupted touch lets go of everything', () => {
  send('pointerdown', control('q'), 4)
  input.read()
  send('pointerdown', canvas, 1, 100, 200)
  send('pointermove', canvas, 1, 150, 200)
  send('pointercancel', canvas, 1)
  window.dispatchEvent(new Event('blur'))
  expect(input.read()).toMatchObject({ x: 0, z: 0, q: false })
})

test('touch aims by itself, and using a mouse switches back', () => {
  send('pointerdown', canvas, 1, 100, 200)
  expect(input.read().aim).toBeNull()
  expect(document.body.classList.contains('touch')).toBe(true)
  send('pointerup', canvas, 1)
  send('pointermove', canvas, 9, 10, 10, 'mouse')
  expect(input.read().aim).toEqual({ x: 5, z: 5 })
  expect(document.body.classList.contains('touch')).toBe(false)
})

test('automatic aim picks the closest thing to hit', () => {
  const g = fight('a')
  expect(autoAim(g.boss, { x: 0, z: 3 })).toEqual(g.boss.pos)
  expect(autoAim(g.boss, { x: 2.8, z: 0 })).toEqual(g.boss.pos)
  const tail = autoAim(g.boss, { x: 2, z: -4 })
  expect(tail.x).toBeCloseTo(0)
  expect(tail.z).toBeCloseTo(-4)
  g.boss.parts.tail = 0
  expect(autoAim(g.boss, { x: 2, z: -4 })).toEqual(g.boss.pos)
})
