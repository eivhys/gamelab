import type { Input } from './car'
import { type Control, GEARS, type Rig, createReader } from './rig'

const KEYS: Record<string, keyof typeof held> = {
  ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'hand', KeyB: 'look',
}
const held = { gas: false, brake: false, left: false, right: false, hand: false, look: false }

/** Keyboard, gamepad, touch, and a wheel you set up, blended into one set of pedals and a wheel. */
export function createInput(touch: HTMLElement) {
  const now: Input & { lookBack: boolean } = { throttle: 0, brake: 0, steer: 0, handbrake: 0, lookBack: false }
  let rig: Rig = {}, manual = false, picked = 1, lever = 0, wanted = 0
  const read1 = createReader(), wasDown = new Set<Control>()
  const clear = () => { for (const k in held) held[k as keyof typeof held] = false }
  addEventListener('keydown', (e) => {
    if (manual && !e.repeat && (e.code === 'KeyE' || e.code === 'KeyQ')) wanted += e.code === 'KeyE' ? 1 : -1
    const k = KEYS[e.code]
    if (!k || e.ctrlKey || e.metaKey || e.altKey) return
    held[k] = true
    // Space must still press buttons in the menus.
    if (!(e.target instanceof HTMLButtonElement)) e.preventDefault()
  })
  addEventListener('keyup', (e) => { const k = KEYS[e.code]; if (k) held[k] = false })
  addEventListener('blur', clear)
  for (const b of touch.querySelectorAll<HTMLElement>('[data-hold]')) {
    const k = b.dataset.hold as keyof typeof held
    b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); held[k] = true })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(type, () => { held[k] = false })
  }
  const toward = (a: number, b: number, by: number) => a + Math.max(-by, Math.min(by, b - a))
  let before: boolean[] = []
  const curve = (v: number) => { const a = Math.max(0, Math.abs(v) - 0.08) / 0.92; return Math.sign(v) * a ** 1.4 }

  /** Reads everything. `gear` is the one the car is in. `pressed` gets gamepad buttons that went down since the last call. */
  function read(dt: number, gear: number, pressed: (button: number) => void) {
    const pads = (navigator.getGamepads?.() ?? []).filter((p) => p !== null && p.connected) as Gamepad[], bound = new Set(Object.values(rig).map((b) => b.pad))
    const pad = pads.find((p) => !bound.has(p.id)), of = (c: Control) => read1(pads, rig[c], c)
    /** Whether a bound button went down since the last call. */
    const tapped = (c: Control) => { const on = of(c) > 0.5, was = wasDown.has(c); if (on) wasDown.add(c); else wasDown.delete(c); return on && !was }
    const wheel = pads.some((p) => p.id === rig.steer?.pad)
    const axis = pad ? curve(pad.axes[0] ?? 0) : 0, gas = pad?.buttons[7]?.value ?? 0, stop = pad?.buttons[6]?.value ?? 0
    // Keys are on or off, but feet and hands aren't.
    const want = Number(held.right) - Number(held.left)
    now.steer = wheel ? of('steer') : axis ? axis : toward(now.steer, want, dt * (want === 0 ? 5 : Math.sign(want) !== Math.sign(now.steer) && now.steer ? 6.5 : 2.9))
    now.direct = wheel
    const feet = [of('gas'), of('brake')]
    now.throttle = feet[0] > 0 ? feet[0] : gas > 0.02 ? gas : toward(now.throttle, Number(held.gas), dt * (held.gas ? 5 : 9))
    now.brake = feet[1] > 0 ? feet[1] : stop > 0.02 ? stop : toward(now.brake, Number(held.brake), dt * (held.brake ? 4.5 : 9))
    now.clutch = of('clutch')
    now.handbrake = held.hand || pad?.buttons[0]?.pressed ? 1 : of('hand')
    now.lookBack = held.look || of('look') > 0.5 || Boolean(pad?.buttons[manual ? 2 : 5]?.pressed)
    if (tapped('pause')) pressed(9)
    if (tapped('reset')) pressed(1)
    const buttons = pad?.buttons.map((b) => b.pressed) ?? []
    const down = (i: number) => Boolean(buttons[i] && !before[i])
    buttons.forEach((_, i) => down(i) && pressed(i))
    const step = wanted + Number(tapped('up')) - Number(tapped('down')) + (manual ? Number(down(5)) - Number(down(4)) : 0)
    before = buttons
    wanted = 0
    // Paddles and an H-pattern lever both work. The one you moved last counts.
    const slot = GEARS.find(([c]) => of(c) > 0.5)?.[1] ?? 0
    if (slot !== lever) picked = lever = slot
    if (step) picked = Math.min(5, Math.max(-1, gear + Math.sign(step)))
    now.gear = manual ? picked : undefined
    return now
  }
  return {
    read, clear,
    setRig: (r: Rig) => { rig = r },
    setManual: (on: boolean) => { manual = on },
    /** For a car that was just put on the road: first gear, or wherever the lever is. */
    first: () => { picked = lever || 1 },
  }
}
