/** What you can bind on a wheel, pedals, or a shifter. */
export type Control = 'steer' | 'gas' | 'brake' | 'clutch' | 'hand' | 'up' | 'down' | 'g1' | 'g2' | 'g3' | 'g4' | 'g5' | 'gR' | 'look' | 'reset' | 'pause'
/** One axis or button of one device. `rest` and `full` are its raw values when it's let go and pressed all the way. */
export type Binding = { pad: string; kind: 'axis' | 'button'; index: number; rest: number; full: number }
export type Rig = Partial<Record<Control, Binding>>
/** The part of a browser's `Gamepad` that this needs. */
export type Pad = { id: string; axes: readonly number[]; buttons: readonly { value: number; pressed: boolean }[] }

export const GEARS: [Control, number][] = [['gR', -1], ['g1', 1], ['g2', 2], ['g3', 3], ['g4', 4], ['g5', 5]]
const key = (pad: string, kind: string, index: number) => `${pad}|${kind}|${index}`
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/** Reads bound controls: -1 to 1 for the wheel, and 0 to 1 for everything else. */
export function createReader() {
  // Browsers say 0 for an axis until it first moves, which looks like a half-pressed pedal.
  const moved = new Set<string>()
  return (pads: Pad[], b: Binding | undefined, control?: Control) => {
    const pad = b && pads.find((p) => p.id === b.pad), raw = b && (b.kind === 'axis' ? pad?.axes[b.index] : pad?.buttons[b.index]?.value)
    if (!b || raw === undefined) return 0
    if (control === 'steer') return clamp(raw / b.full, -1, 1)
    if (b.kind === 'axis') {
      const k = key(b.pad, b.kind, b.index)
      if (raw !== 0) moved.add(k)
      if (!moved.has(k)) return 0
    }
    return clamp(((raw - b.rest) / (b.full - b.rest) - 0.03) / 0.94, 0, 1)
  }
}

type Seen = { start: number; min: number; max: number; last: number; still: number }
/**
 * Watches every device until someone uses a control, and returns it. A `turn` ends when an axis is held still away from where it
 * began, a `pedal` when something is pressed and let go again, and a `button` as soon as it goes down.
 */
export function createFinder(kind: 'turn' | 'pedal' | 'button', taken: Rig = {}, only?: Binding) {
  const seen = new Map<string, Seen>(), used = new Set(Object.values(taken).map((b) => key(b.pad, b.kind, b.index)))
  return (pads: Pad[], dt: number): Binding | undefined => {
    for (const pad of pads) for (const [type, values] of [['axis', pad.axes], ['button', pad.buttons.map((b) => b.value)]] as const) for (let index = 0; index < values.length; index++) {
      if (type === (kind === 'turn' ? 'button' : kind === 'button' ? 'axis' : '')) continue
      const k = key(pad.id, type, index), raw = values[index], s = seen.get(k)
      if (only ? k !== key(only.pad, only.kind, only.index) : used.has(k)) continue
      // An untouched axis says 0. Its first real value is where it rests.
      if (!s || (kind === 'pedal' && type === 'axis' && s.start === 0 && s.min === 0 && s.max === 0 && raw !== 0)) { seen.set(k, { start: raw, min: raw, max: raw, last: raw, still: 0 }); continue }
      s.still = Math.abs(raw - s.last) < 0.012 ? s.still + dt : 0
      s.last = raw
      s.min = Math.min(s.min, raw); s.max = Math.max(s.max, raw)
      const found = { pad: pad.id, kind: type, index }
      if (kind === 'button' && s.start < 0.5 && raw > 0.5) return { ...found, rest: 0, full: 1 }
      if (kind === 'button' && raw < 0.5) s.start = raw
      if (kind === 'turn' && Math.abs(raw - s.start) > 0.12 && s.still > 0.7) return { ...found, rest: 0, full: raw }
      const travel = s.max - s.min
      if (kind === 'pedal' && travel > 0.4 && s.still > 0.3 && Math.abs(raw - s.start) < travel * 0.2) return { ...found, rest: raw, full: s.max - raw > raw - s.min ? s.max : s.min }
    }
  }
}

/** Three equal screens around the driver. Lengths are in centimeters, and `angle` is how far the side ones turn in, in degrees. */
export type Screens = { count: 1 | 3; fov: number; width: number; distance: number; angle: number }
export const SCREENS: Screens = { count: 1, fov: 60, width: 60, distance: 70, angle: 50 }
/**
 * What one screen shows, as if it were a window: how far the view turns, and the edges of the picture at a distance of 1.
 * `side` is -1 for the left screen, 0 for the middle, and 1 for the right.
 */
export function windowOf({ width, distance, angle }: Screens, side: -1 | 0 | 1) {
  const a = side ? (angle * Math.PI) / 180 : 0, half = width / 2
  // The screens touch at the edge of the middle one, and swing around that edge.
  const away = half * Math.sin(a) + distance * Math.cos(a), edge = side * (half * Math.cos(a) - distance * Math.sin(a))
  const left = side > 0 ? edge : side < 0 ? edge - width : -half
  return { yaw: -side * a, left: left / away, right: (left + width) / away, unit: 1 / away }
}
