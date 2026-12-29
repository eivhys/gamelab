import { CFG } from '../game/config'
import type { Game, GameEvent, HitPart, Look, Phase, UpgradeKind, Vec, Weapon } from '../game/types'

export const VERSION = 11
export const HATS = ['None', 'Wizard hat', 'Bucket', 'Traffic cone', "Chef's hat", 'Crown', 'Knight helm', 'Samurai helm', 'Crustjaw helm', 'Bone helm', 'Ranger hood']
/** In the same order as STARTERS. */
export const WEAPONS = ['Longsword', 'Hammer', 'Flail', 'Lantern']
export const OUTFITS = ['Tunic', 'Robe', 'Overalls', 'Barrel', 'Knight armor', 'Samurai armor', 'Crustjaw armor', 'Bone armor', 'Ranger gear']

export type GuestMsg =
  | { t: 'hello'; v: number; look: Look }
  | { t: 'look'; look: Look }
  | { t: 'move'; seq: number; phase: Phase; pos: Vec; aim: number; blocking: boolean }
  | { t: 'swing'; weapon: Weapon; item?: string }
  | { t: 'hit'; weapon: Weapon; part: HitPart | null; mobs?: string[]; item?: string; /** How far a bow was drawn. */ draw?: number }
  | { t: 'hurt' | 'closecall'; attack: number }
  | { t: 'claim'; item: string }
  | { t: 'pickup'; item: string; /** Which held item to put down for it. */ swap?: number }
  | { t: 'charm' }
  | { t: 'blocked'; attack: number; item: string }
  | { t: 'upgrade'; upgrade: UpgradeKind }
  | { t: 'ready'; ready: boolean }

export type Refusal = 'full' | 'started' | 'version'
export type HostMsg =
  | { t: 'welcome'; id: string }
  | { t: 'refuse'; why: Refusal }
  | { t: 'state'; seq: number; game: Game }
  | { t: 'events'; list: GameEvent[] }

const PARTS: unknown[] = ['tail', 'shell', 'horn', 'weak', 'body'] satisfies HitPart[]
const PHASES: unknown[] = ['lobby', 'fight', 'loot', 'result'] satisfies Phase[]
const obj = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const isWeapon = (v: unknown): v is Weapon => typeof v === 'string' && Object.hasOwn(CFG.weapons, v)
const int = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0
const isId = (v: unknown): v is string => typeof v === 'string' && v.length <= 20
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
      if (!isWeapon(m.weapon) || (m.item !== undefined && !isId(m.item))) return null
      return { t: 'swing', weapon: m.weapon, ...(m.item !== undefined && { item: m.item }) }
    case 'hit':
      if (!isWeapon(m.weapon) || (m.item !== undefined && !isId(m.item))) return null
      if (m.mobs !== undefined && !(Array.isArray(m.mobs) && m.mobs.length <= CFG.swarm.max && m.mobs.every(isId))) return null
      if (m.draw !== undefined && !(within(m.draw, 1) && m.draw >= 0)) return null
      // A swing has to hit something.
      if (!PARTS.includes(m.part) && !(m.part === null && (m.mobs as string[] | undefined)?.length)) return null
      return { t: 'hit', weapon: m.weapon, part: m.part as HitPart | null, ...(m.mobs !== undefined && { mobs: m.mobs as string[] }), ...(m.item !== undefined && { item: m.item }), ...(m.draw !== undefined && { draw: m.draw as number }) }
    case 'hurt':
    case 'closecall':
      return int(m.attack) ? { t: m.t, attack: m.attack } : null
    case 'claim':
      return isId(m.item) ? { t: 'claim', item: m.item } : null
    case 'pickup':
      if (!isId(m.item) || (m.swap !== undefined && !(int(m.swap) && m.swap < CFG.maxItems))) return null
      return { t: 'pickup', item: m.item, ...(m.swap !== undefined && { swap: m.swap as number }) }
    case 'blocked':
      return int(m.attack) && isId(m.item) ? { t: 'blocked', attack: m.attack, item: m.item } : null
    case 'upgrade':
      return typeof m.upgrade === 'string' && Object.hasOwn(CFG.upgrades, m.upgrade) ? { t: 'upgrade', upgrade: m.upgrade as UpgradeKind } : null
    case 'charm':
      return { t: 'charm' }
    case 'ready':
      return typeof m.ready === 'boolean' ? { t: 'ready', ready: m.ready } : null
    default:
      return null
  }
}
