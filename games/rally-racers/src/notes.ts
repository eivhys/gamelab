import type { World } from './world'

export type Note = {
  /** Where it starts and ends, in meters along the road. */
  s: number
  end: number
  kind: 'corner' | 'jump' | 'crest'
  dir: -1 | 0 | 1
  /** 1 is a junction or hairpin, and 6 is nearly flat out. */
  grade: number
  long: boolean
  tightens: boolean
  /** Meters of straight road after it. */
  then: number
}

const GRADES = [22, 42, 68, 105, 165, 290]

/** Reads the road the way a co-driver writes it down on the recce. */
export function writeNotes(world: World): Note[] {
  const { points: n, step } = world
  const k = new Float32Array(n), lift = new Float32Array(n)
  for (let i = 5; i < n - 5; i++) {
    const a = world.at((i - 3) * step), b = world.at((i + 3) * step)
    k[i] = (a.dx * b.dz - a.dz * b.dx) / (6 * step) // Positive to the right
    lift[i] = (world.ry[i + 3] - 2 * world.ry[i] + world.ry[i - 3]) / (3 * step) ** 2
  }
  const notes: Note[] = []
  for (let i = 0; i < n; ) {
    const dir = Math.sign(k[i]) as -1 | 0 | 1
    if (Math.abs(k[i]) < 1 / 330) { i++; continue }
    let j = i, tight = i
    while (j < n && k[j] * dir > 1 / 420) { if (Math.abs(k[j]) > Math.abs(k[tight])) tight = j; j++ }
    const angle = k.subarray(i, j).reduce((a, b) => a + Math.abs(b), 0) * step
    if (angle > 0.14) {
      const radius = 1 / Math.abs(k[tight]), length = (j - i) * step
      const grade = GRADES.findIndex((r) => radius < r) + 1 || 6
      const early = k.subarray(i, i + Math.ceil((j - i) / 3)).reduce((a, b) => Math.max(a, Math.abs(b)), 0)
      notes.push({ s: i * step, end: j * step, kind: 'corner', dir, grade, long: length > 95 && angle > 0.7, tightens: grade < 6 && early < Math.abs(k[tight]) * 0.55 && length > 45, then: 0 })
    }
    i = j + 1
  }
  for (let i = 10; i < n - 10; i++) {
    const c = lift[i]
    if (c > -0.0052 || lift.subarray(i - 8, i + 9).some((v) => v < c)) continue
    notes.push({ s: i * step - 4, end: i * step + 8, kind: c < -0.0088 ? 'jump' : 'crest', dir: 0, grade: 6, long: false, tightens: false, then: 0 })
  }
  notes.sort((a, b) => a.s - b.s)
  notes.forEach((note, i) => (note.then = Math.max(0, Math.round(((notes[i + 1]?.s ?? world.length) - note.end) / 10) * 10)))
  return notes
}

const WORDS = ['', 'square', 'two', 'three', 'four', 'five', 'six']
/** What the co-driver says, such as "left four long, tightens, 80". */
export function speak(note: Note): string {
  const call = note.kind === 'corner'
    ? `${note.dir < 0 ? 'left' : 'right'} ${WORDS[note.grade]}${note.long ? ' long' : ''}${note.tightens ? ', tightens' : ''}`
    : note.kind === 'jump' ? 'jump' : 'over crest'
  return note.then < 25 ? `${call}, into` : note.then >= 50 ? `${call}, ${note.then}` : call
}
