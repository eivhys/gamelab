import type { Look, Rng } from './game/types'
import { HATS, OUTFITS, WEAPONS, cleanLook } from './net/protocol'

const KEY = 'cursed-cartridge-look'
const NAMES = ['Bogwin', 'Lumpkin', 'Moss', 'Turnip', 'Gristle', 'Dregs', 'Puddle', 'Crumb']

/** The look last used on this computer, or a random one. */
export function loadLook(rng: Rng): Look {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (saved && typeof saved === 'object' && 'name' in saved) return cleanLook(saved)
  } catch {
    // Storage can be blocked or damaged. A random look is fine.
  }
  const pick = (list: string[]) => Math.floor(rng() * list.length)
  return { name: NAMES[pick(NAMES)], hat: pick(HATS), outfit: pick(OUTFITS), weapon: pick(WEAPONS) }
}

export function saveLook(look: Look): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(look))
  } catch {
    // Not remembering the look is fine.
  }
}
