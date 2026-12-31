import type { Input } from './car'

const KEYS: Record<string, keyof typeof held> = {
  ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'hand', KeyB: 'look',
}
const held = { gas: false, brake: false, left: false, right: false, hand: false, look: false }

/** Keyboard, gamepad, and touch, blended into one set of pedals and a wheel. */
export function createInput(touch: HTMLElement) {
  const now: Input & { lookBack: boolean } = { throttle: 0, brake: 0, steer: 0, handbrake: 0, lookBack: false }
  const clear = () => { for (const k in held) held[k as keyof typeof held] = false }
  addEventListener('keydown', (e) => {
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

  /** Reads everything. `pressed` gets gamepad buttons that went down since the last call. */
  function read(dt: number, pressed: (button: number) => void) {
    const pad = navigator.getGamepads?.().find((p) => p?.connected)
    const axis = pad ? curve(pad.axes[0] ?? 0) : 0, gas = pad?.buttons[7]?.value ?? 0, stop = pad?.buttons[6]?.value ?? 0
    // Keys are on or off, but feet and hands aren't.
    const want = Number(held.right) - Number(held.left)
    now.steer = axis ? axis : toward(now.steer, want, dt * (want === 0 ? 5 : Math.sign(want) !== Math.sign(now.steer) && now.steer ? 6.5 : 2.9))
    now.throttle = gas > 0.02 ? gas : toward(now.throttle, Number(held.gas), dt * (held.gas ? 5 : 9))
    now.brake = stop > 0.02 ? stop : toward(now.brake, Number(held.brake), dt * (held.brake ? 4.5 : 9))
    now.handbrake = held.hand || pad?.buttons[0]?.pressed ? 1 : 0
    now.lookBack = held.look || Boolean(pad?.buttons[5]?.pressed)
    const buttons = pad?.buttons.map((b) => b.pressed) ?? []
    buttons.forEach((b, i) => b && !before[i] && pressed(i))
    before = buttons
    return now
  }
  return { read, clear }
}
