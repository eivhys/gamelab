import { INKS, MAX_CHUNK, type Op, SHEET, SIZES } from './drawing'
import type { View } from './game'

export const VERSION = 1
export type GuestMsg =
  | { t: 'hello'; v: number; name: string }
  | { t: 'name'; name: string }
  | { t: 'pick'; choice: number }
  | { t: 'op'; turn: number; op: Op }
  | { t: 'guess'; text: string }
  | { t: 'credit'; artist: string }
  | { t: 'ping' }
export type Refusal = 'full' | 'version'
export type Feed = { kind: 'guess'; id: string; name: string; text: string } | { kind: 'got'; id: string; name: string; from?: string } | { kind: 'joined' | 'left'; id: string; name: string }
export type HostMsg =
  | { t: 'welcome'; id: string }
  | { t: 'refuse'; why: Refusal }
  | { t: 'state'; view: View }
  | { t: 'op'; turn: number; artist: string; op: Op }
  /** All drawings follow from scratch. */
  | { t: 'wipe' }
  | { t: 'feed'; item: Feed }

const obj = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const below = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < max

/** Control characters and text-direction overrides could garble the interface. */
function clean(raw: unknown, max: number): string {
  const text = typeof raw === 'string' ? raw.slice(0, 500) : ''
  const visible = [...text.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '').trim()].slice(0, max).join('').trim()
  return /[^\p{Cf}\p{Z}]/u.test(visible) ? visible : ''
}
export const cleanName = (raw: unknown) => clean(raw, 14) || 'Mystery artist'

function parseOp(raw: unknown): Op | null {
  const o = obj(raw)
  if (o?.k === 'undo' || o?.k === 'clear') return { k: o.k }
  if (o?.k !== 'ink' || typeof o.first !== 'boolean' || !below(o.c, INKS.length) || !below(o.s, SIZES.length) || !Array.isArray(o.p)) return null
  const { p } = o
  if (!p.length || p.length % 2 || p.length > MAX_CHUNK || !p.every((n, i) => below(n, (i % 2 ? SHEET.h : SHEET.w) + 1))) return null
  return { k: 'ink', first: o.first, c: o.c, s: o.s, p: p as number[] }
}

/** Turns anything a guest sends into a known message with known fields, or null. */
export function parseGuestMsg(raw: unknown): GuestMsg | null {
  const m = obj(raw)
  switch (m?.t) {
    case 'hello':
      return typeof m.v === 'number' ? { t: 'hello', v: m.v, name: cleanName(m.name) } : null
    case 'name':
      return { t: 'name', name: cleanName(m.name) }
    case 'pick':
      return below(m.choice, 3) ? { t: 'pick', choice: m.choice } : null
    case 'op': {
      const op = parseOp(m.op)
      return op && Number.isSafeInteger(m.turn) ? { t: 'op', turn: m.turn as number, op } : null
    }
    case 'guess': {
      const text = clean(m.text, 40)
      return text ? { t: 'guess', text } : null
    }
    case 'credit':
      return typeof m.artist === 'string' ? { t: 'credit', artist: m.artist } : null
    case 'ping':
      return { t: 'ping' }
    default:
      return null
  }
}
