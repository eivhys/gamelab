const KEY = 'monster-mash-best'

/** The deepest fight this browser has reached, or 0. */
export function bestFight(store?: Pick<Storage, 'getItem'>): number {
  try {
    return Math.max(0, Math.floor(Number((store ?? localStorage).getItem(KEY)))) || 0
  } catch {
    // Storage can be blocked. Playing without a record is fine.
    return 0
  }
}

/** Remembers a deeper fight. Returns whether it's a new record. */
export function recordFight(fight: number, store?: Pick<Storage, 'getItem' | 'setItem'>): boolean {
  if (fight <= bestFight(store)) return false
  try {
    ;(store ?? localStorage).setItem(KEY, String(fight))
    return true
  } catch {
    return false
  }
}
