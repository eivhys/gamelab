import { expect, test } from 'vitest'
import { cleanLook, parseGuestMsg } from '../src/net/protocol'

const move = { t: 'move', seq: 1, phase: 'fight', pos: { x: 1, z: 2 }, aim: 0.5, blocking: false }

test.each([
  null, 'x', 7, [], {}, { t: 'nope' }, { t: 'constructor' },
  { ...move, pos: { x: NaN, z: 0 } }, { ...move, pos: { x: 1e9, z: 0 } }, { ...move, pos: null },
  { ...move, aim: Infinity }, { ...move, seq: '1' }, { ...move, blocking: 1 }, { ...move, phase: 'moon' },
  { t: 'hit', weapon: 'nuke', part: 'tail' }, { t: 'hit', weapon: 'longsword', part: 'toString' },
  { t: 'hit', weapon: 'whip', part: null }, { t: 'hit', weapon: 'whip', part: null, mobs: [] }, { t: 'hit', weapon: 'whip', part: 'tail', mobs: [7] },
  { t: 'hit', weapon: 'whip', part: 'tail', mobs: Array(99).fill('m1') }, { t: 'swing', weapon: 'toString' }, { t: 'hurt', attack: 1.5 }, { t: 'closecall', attack: -1 }, { t: 'claim', item: {} }, { t: 'pickup', item: 'x'.repeat(100) },
  { t: 'ready', ready: 'yes' }, { t: 'hello', v: 1 }, { t: 'hello', look: {} },
])('rejects %j', (m) => expect(parseGuestMsg(m)).toBeNull())

test.each([
  move, { t: 'hit', weapon: 'whip', part: null, mobs: ['m1', 'm2'] }, { t: 'hit', weapon: 'whip', part: 'tail', mobs: ['m1'] }, { t: 'hit', weapon: 'longsword', part: 'weak' }, { t: 'hurt', attack: 4 }, { t: 'closecall', attack: 4 }, { t: 'pickup', item: 'i4' },
  { t: 'claim', item: 'i4' }, { t: 'charm' }, { t: 'swing', weapon: 'whip' }, { t: 'ready', ready: true },
  { t: 'hello', v: 1, look: { name: 'Bo', hat: 5, outfit: 3, weapon: 3 } }, { t: 'look', look: { name: 'Bo', hat: 0, outfit: 0, weapon: 0 } },
])('accepts %j', (m) => expect(parseGuestMsg(m)).toEqual(m))

test.each([
  { t: 'upgrade', upgrade: 'tough' }, { t: 'blocked', attack: 3, item: 'i4' }, { t: 'swing', weapon: 'whip', item: 'i4' },
  { t: 'hit', weapon: 'whip', part: 'tail', item: 'i4' },

])('accepts the cursed loot message %j', (m) => expect(parseGuestMsg(m)).toEqual(m))

test.each([
  { t: 'upgrade', upgrade: 'toString' }, { t: 'upgrade' }, { t: 'blocked', attack: 1.5, item: 'i4' }, { t: 'blocked', attack: 1 },
  { t: 'swing', weapon: 'whip', item: 7 }, { t: 'hit', weapon: 'whip', part: 'tail', item: 'x'.repeat(100) },
])('rejects the cursed loot message %j', (m) => expect(parseGuestMsg(m)).toBeNull())

test('drops unknown fields', () => expect(parseGuestMsg({ ...move, evil: 1 })).toEqual(move))

test('another version still parses, so the host can explain the refusal', () =>
  expect(parseGuestMsg({ t: 'hello', v: 2, look: {} })).toMatchObject({ t: 'hello', v: 2 }))

test('unknown hat, outfit, and weapon become 0', () =>
  expect(cleanLook({ name: 'Bo', hat: 99, outfit: -1, weapon: 'x' })).toEqual({ name: 'Bo', hat: 0, outfit: 0, weapon: 0 }))

test('name is trimmed to 16 characters without splitting emoji', () =>
  expect(cleanLook({ name: '  ' + '🦀'.repeat(20) }).name).toBe('🦀'.repeat(16)))

test.each([undefined, '', '   ', '\u0000\u0007', '\u200b\u202e', 42])('blank or invisible name %j becomes Nobody', (name) =>
  expect(cleanLook({ name }).name).toBe('Nobody'))

test('joined emoji and accents survive', () => expect(cleanLook({ name: 'Åse 👩‍🚀' }).name).toBe('Åse 👩‍🚀'))

test('markup in a name stays literal text', () => expect(cleanLook({ name: '<b>Bo</b>' }).name).toBe('<b>Bo</b>'))

const shot = { t: 'hit', weapon: 'bow', part: 'horn', item: 'i4', draw: 0.5 }
test('accepts a bow shot', () => expect(parseGuestMsg(shot)).toEqual(shot))
test.each([NaN, -1, 2, '1', null])('rejects a draw of %j', (draw) => expect(parseGuestMsg({ ...shot, draw })).toBeNull())

test('accepts a swap', () => expect(parseGuestMsg({ t: 'pickup', item: 'i4', swap: 1 })).toEqual({ t: 'pickup', item: 'i4', swap: 1 }))
test.each([2, -1, 0.5, '1', null])('rejects a swap with slot %j', (swap) => expect(parseGuestMsg({ t: 'pickup', item: 'i4', swap })).toBeNull())
