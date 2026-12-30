/** Drawings use whole numbers on a sheet this big, whatever the size on screen. */
export const SHEET = { w: 1000, h: 750 }
/** The last one is the eraser, which paints the paper's color. */
export const INKS = ['#23204d', '#e8344e', '#ff8a1f', '#ffd338', '#1fa35c', '#2b83ea', '#a24bd8', '#8a5a3c', '#ffffff']
export const INK_NAMES = ['Black', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Brown', 'Eraser']
export const ERASER = INKS.length - 1
export const SIZES = [8, 20, 52]
/** Most numbers in one message. Two make a point. PeerJS drops JSON messages over 16 KB. */
export const MAX_CHUNK = 400
/** Most numbers in one drawing. */
const MAX_DRAWING = 60_000

/** A color of -1 is a cleared sheet, so that clearing can be undone. */
export type Stroke = { c: number; s: number; p: number[] }
export type Op = { k: 'ink'; first: boolean; c: number; s: number; p: number[] } | { k: 'undo' } | { k: 'clear' }

/** Changes the drawing. Returns whether anything changed. */
export function applyOp(strokes: Stroke[], op: Op): boolean {
  const last = strokes.at(-1)
  if (op.k === 'undo') return !!strokes.pop()
  if (op.k === 'clear') {
    if (!last || last.c < 0) return false
    strokes.push({ c: -1, s: 0, p: [] })
    return true
  }
  // Each stroke counts a little, so that endless dots also hit the limit.
  if (strokes.reduce((n, s) => n + s.p.length + 8, op.p.length) > MAX_DRAWING) return false
  if (op.first || !last || last.c < 0) strokes.push({ c: op.c, s: op.s, p: [...op.p] })
  else last.p.push(...op.p)
  return true
}

/** The operations that recreate a drawing, each small enough to send. */
export function toOps(strokes: Stroke[]): Op[] {
  return strokes.flatMap((s): Op[] => {
    if (s.c < 0) return [{ k: 'clear' }]
    const ops: Op[] = []
    for (let i = 0; i < s.p.length; i += MAX_CHUNK) ops.push({ k: 'ink', first: i === 0, c: s.c, s: s.s, p: s.p.slice(i, i + MAX_CHUNK) })
    return ops
  })
}
