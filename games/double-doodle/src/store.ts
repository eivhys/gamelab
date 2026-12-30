const NAME = 'double-doodle-name'
const BEST = 'double-doodle-best'

// Storage can be blocked. Playing without it is fine.
function read(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {}
}
export const loadName = () => read(NAME)
export const saveName = (name: string) => write(NAME, name)

/** Remembers a better score. Returns whether it's a new record. */
export function saveBest(score: number): boolean {
  if (score <= (Number(read(BEST)) || 0)) return false
  write(BEST, String(score))
  return true
}
