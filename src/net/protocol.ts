import { CFG } from '../game/config'
import type { Game, GameEvent, HitPart, Look, Phase, Vec, Weapon } from '../game/types'

export const VERSION = 6
export const HATS = ['None', 'Wizard hat', 'Bucket', 'Traffic cone', "Chef's hat", 'Crown', 'Knight helm', 'Samurai helm', 'Crustjaw helm', 'Bone helm', 'Ranger hood']
/** In the same order as STARTERS. */
export const WEAPONS = ['Longsword', 'Hammer', 'Flail', 'Lantern']
export const OUTFITS = ['Tunic', 'Robe', 'Overalls', 'Barrel', 'Knight armor', 'Samurai armor', 'Crustjaw armor', 'Bone armor', 'Ranger gear']

export type GuestMsg =
  | { t: 'hello'; v: number; look: Look }
  | { t: 'look'; look: Look }
  | { t: 'move'; seq: number; phase: Phase; pos: Vec; aim: number; blocking: boolean }
  | { t: 'swing'; weapon: Weapon }
  | { t: 'hit'; weapon: Weapon; part: HitPart | null; mobs?: string[] }
  | { t: 'hurt' | 'closecall'; attack: number }
  | { t: 'pickup' | 'claim'; item: string }
  | { t: 'charm' }
  | { t: 'ready'; ready: boolean }

export type Refusal = 'full' | 'started' | 'version'
export type HostMsg =
  | { t: 'welcome'; id: string }
  | { t: 'refuse'; why: Refusal }
  | { t: 'state'; seq: number; game: Game }
  | { t: 'events'; list: GameEvent[] }

const PARTS: unknown[] = ['tail', 'shell', 'horn', 'weak', 'body'] satisfies HitPart[]
const PHASES: unknown[] = ['lobby', 'fight', 'loot', 'rematch', 'result'] satisfies Phase[]
const obj = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const isWeapon = (v: unknown): v is Weapon => typeof v === 'string' && Object.hasOwn(CFG.weapons, v)
const int = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0
const within = (v: unknown, max: number): v is number => typeof v === 'number' && Math.abs(v) <= max

export function cleanLook(raw: unknown): Look {
  const o = obj(raw) ?? {}
  const text = typeof o.name === 'string' ? o.name : ''
  // Control characters and text-direction overrides could garble the interface.
  const visible = text.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '').trim()
  const name = [...visible].slice(0, 16).join('').trim()
  const pick = (v: unknown, list: string[]) => (int(v) && v < list.length ? v : 0)
  return {
    name: /[^\p{Cf}\p{Z}]/u.test(name) ? name : 'Nobody',
    hat: pick(o.hat, HATS),
    outfit: pick(o.outfit, OUTFITS),
    weapon: pick(o.weapon, WEAPONS),
  }
}

/** Turns anything a guest sends into a known message with known fields, or null. */
export function parseGuestMsg(raw: unknown): GuestMsg | null {
  const m = obj(raw)
  if (!m) return null
  switch (m.t) {
    case 'hello':
      return int(m.v) && obj(m.look) ? { t: 'hello', v: m.v, look: cleanLook(m.look) } : null
    case 'look':
      return obj(m.look) ? { t: 'look', look: cleanLook(m.look) } : null
    case 'move': {
      const pos = obj(m.pos)
      const max = CFG.arena * 2
      if (!pos || !within(pos.x, max) || !within(pos.z, max) || !within(m.aim, 10)) return null
      if (!int(m.seq) || !PHASES.includes(m.phase) || typeof m.blocking !== 'boolean') return null
      return { t: 'move', seq: m.seq, phase: m.phase as Phase, pos: { x: pos.x, z: pos.z }, aim: m.aim, blocking: m.blocking }
    }
    case 'swing':
      return isWeapon(m.weapon) ? { t: 'swing', weapon: m.weapon } : null
    case 'hit':
      if (!isWeapon(m.weapon)) return null
      if (m.mobs !== undefined && !(Array.isArray(m.mobs) && m.mobs.length <= CFG.swarm.max && m.mobs.every((id) => typeof id === 'string' && id.length <= 20))) return null
      // A swing has to hit something.
      if (!PARTS.includes(m.part) && !(m.part === null && (m.mobs as string[] | undefined)?.length)) return null
      return { t: 'hit', weapon: m.weapon, part: m.part as HitPart | null, ...(m.mobs !== undefined && { mobs: m.mobs as string[] }) }
    case 'hurt':
    case 'closecall':
      return int(m.attack) ? { t: m.t, attack: m.attack } : null
    case 'pickup':
    case 'claim':
      return typeof m.item === 'string' && m.item.length <= 20 ? { t: m.t, item: m.item } : null
    case 'charm':
      return { t: 'charm' }
    case 'ready':
      return typeof m.ready === 'boolean' ? { t: 'ready', ready: m.ready } : null
    default:
      return null
  }
}
