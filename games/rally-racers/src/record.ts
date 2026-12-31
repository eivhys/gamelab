import type { SeasonId } from './season'

/** A finished stage: seconds, and the seconds at each split. */
export type Run = { time: number; splits: number[] }

const KEY = 'rally-racers'
type Store = Pick<Storage, 'getItem' | 'setItem'>
/** The launcher reads this one: the best time over all seasons, in seconds. */
const OVERALL = `${KEY}-best`

const valid = (run: Run) => run && Number.isFinite(run.time) && run.time > 0 && Array.isArray(run.splits)

/** The time to beat in this season, if there is one. */
export function bestRun(season: SeasonId, store?: Store): Run | undefined {
  try {
    const run = JSON.parse((store ?? localStorage).getItem(`${KEY}-best-${season}`) ?? 'null')
    return valid(run) ? run : undefined
  } catch {
    // Storage can be blocked or damaged. Driving without a record is fine.
    return
  }
}

/** Remembers a faster run. Returns whether it's a new record. */
export function recordRun(season: SeasonId, run: Run, store?: Store): boolean {
  const best = bestRun(season, store)
  if (!valid(run) || (best && best.time <= run.time)) return false
  try {
    const to = store ?? localStorage
    to.setItem(`${KEY}-best-${season}`, JSON.stringify(run))
    const overall = Number(to.getItem(OVERALL))
    if (!overall || run.time < overall) to.setItem(OVERALL, String(run.time))
  } catch {
    // It still counts for this session.
  }
  return true
}

/** 754.32 becomes "12:34.32". */
export function clock(seconds: number, digits = 2) {
  const unit = 10 ** digits, all = Math.floor(Math.abs(seconds) * unit + 1e-6), m = Math.floor(all / unit / 60)
  return `${m}:${(all / unit - m * 60).toFixed(digits).padStart(digits ? 3 + digits : 2, '0')}`
}
