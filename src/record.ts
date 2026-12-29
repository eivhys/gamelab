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

/** Follows one run after another: saves each fight as it starts, and says whether this run has set a record. */
export function runRecord(store?: Pick<Storage, 'getItem' | 'setItem'>): (fight: number) => boolean {
  let seen = 0
  let fresh = false
  return (fight) => {
    if (fight < seen) fresh = false
    if (fight !== seen) fresh = recordFight((seen = fight), store) || fresh
    return fresh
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
