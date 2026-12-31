import type { Car, Part } from '../car'
import type { Note } from '../notes'
import { type Run, clock } from '../record'
import { FINISH, START, type World } from '../world'

const $ = <T extends Element = HTMLElement>(q: string) => document.querySelector<T>(q)!

/** A pace note as an arrow that bends as much as the corner does. */
export function noteIcon(n: Note) {
  if (n.kind !== 'corner') return `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M6 ${n.kind === 'jump' ? 50 : 46}Q32 ${n.kind === 'jump' ? 2 : 22} 58 ${n.kind === 'jump' ? 50 : 46}" />${n.kind === 'jump' ? '<path d="M32 44V14M22 24 32 13l10 11"/>' : ''}</svg>`
  const angle = [0, 112, 84, 64, 46, 30, 16][n.grade] * (Math.PI / 180), len = 30, x = 32 - n.dir * 9
  const ex = x + n.dir * Math.sin(angle) * len, ey = 32 - Math.cos(angle) * len
  const wing = (t: number) => `${(ex - n.dir * Math.sin(angle + t) * 13).toFixed(1)} ${(ey + Math.cos(angle + t) * 13).toFixed(1)}`
  return `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M${x} 60V38Q${x} 30 ${((x + ex) / 2).toFixed(1)} ${((32 + ey) / 2).toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}M${wing(0.62)}L${ex.toFixed(1)} ${ey.toFixed(1)}L${wing(-0.62)}"/></svg>`
}
const label = (n: Note) => (n.kind === 'corner' ? String(n.grade) : n.kind === 'jump' ? 'Jump' : 'Crest')
const extra = (n: Note) => [n.long && 'long', n.tightens && 'tightens'].filter(Boolean).join(', ')

/** Parts in the damage drawing, and the words for a fault. */
const FAULTS: Partial<Record<Part, [string, string]>> = {
  engine: ['Engine losing power', 'Engine dead'], turbo: ['Turbo leaking boost', 'Turbo gone'], cooling: ['Radiator leaking', 'Radiator gone'], gearbox: ['Gearbox slow to shift', 'Gearbox broken'],
  driveshaft: ['Front driveshaft bent', 'Front-wheel drive lost'], steering: ['Steering bent', 'Steering barely works'], lights: ['Lights cracked', 'Lights out'],
}
const CORNERS = { FL: 'Front left', FR: 'Front right', RL: 'Rear left', RR: 'Rear right' }

export function createHud(world: World, notes: Note[]) {
  // The stage's real height profile, with the car on it.
  const W = 1000, H = 60, n = 250, ys = Array.from({ length: n + 1 }, (_, i) => world.at(START + (i / n) * (FINISH - START)).y), lo = Math.min(...ys), hi = Math.max(...ys)
  const line = ys.map((y, i) => `${((i / n) * W).toFixed(1)} ${(H - 4 - ((y - lo) / (hi - lo)) * (H - 10)).toFixed(1)}`)
  $('#profile').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="land" d="M0 ${H}L${line.join('L')}L${W} ${H}Z"/><path class="done" d="M0 ${H}L${line.join('L')}L${W} ${H}Z"/>${[1, 2, 3, 4].map((i) => `<path class="split" d="M${i * 200} 0V${H}"/>`).join('')}</svg><i></i>`
  const done = $<SVGPathElement>('#profile .done'), marker = $('#profile i')
  const needle = $('#needle'), arc = $<SVGPathElement>('#boost')
  let shown = -1, faults = new Map<Part, number>(), toast = 0

  function tell(text: string, tone: 'bad' | 'good' | 'info' = 'info', seconds = 3) {
    const t = $('#toast')
    t.textContent = text
    t.className = `on ${tone}`
    clearTimeout(toast)
    toast = window.setTimeout(() => (t.className = ''), seconds * 1000)
  }
  function update(car: Car, time: number) {
    $('#time').textContent = clock(time, 1)
    $('#speed').textContent = String(Math.round(car.speed() * 3.6))
    $('#gear').textContent = car.gear < 0 ? 'R' : !car.gear || (!car.manual && car.held) || (!car.manual && car.speed() < 0.5 && car.engine.load === 0) ? 'N' : String(car.gear)
    needle.style.transform = `rotate(${-130 + (Math.min(9000, car.engine.rpm) / 9000) * 260}deg)`
    arc.style.strokeDashoffset = String(100 - car.engine.boost * 100)
    const at = Math.min(1, Math.max(0, (car.s - START) / (FINISH - START)))
    done.style.clipPath = `inset(0 ${(1 - at) * 100}% 0 0)`
    marker.style.left = `${at * 100}%`
    const next = notes.findIndex((x) => x.end > car.s + 3)
    if (next !== shown) {
      shown = next
      $('#notes').innerHTML = next < 0 ? '' : notes.slice(next, next + 3).map((x) => `<li class="${x.kind === 'corner' ? `g${x.grade}` : x.kind}">${noteIcon(x)}<b>${label(x)}</b><span>${extra(x)}</span></li>`).join('')
    }
    if (next >= 0) $('#ahead').textContent = notes[next].s > car.s ? `${Math.round((notes[next].s - car.s) / 10) * 10} m` : 'now'
    const temp = $('#temp')
    temp.textContent = `${Math.round(car.engine.temp)}°`
    temp.classList.toggle('hot', car.engine.temp > 112)

    for (const [part, value] of Object.entries(car.health) as [Part, number][]) {
      const level = value <= 0 ? 3 : value < 0.35 ? 2 : value < 0.8 ? 1 : 0, old = faults.get(part) ?? 0
      if (level === old) continue
      faults.set(part, level)
      for (const el of document.querySelectorAll(`#damage [data-part="${part}"]`)) el.setAttribute('class', `l${level}`)
      if (level <= old) continue
      const corner = CORNERS[part.slice(-2) as keyof typeof CORNERS]
      if (part.startsWith('tire')) { if (level === 3 && car.health[`wheel${part.slice(4)}` as Part] > 0) tell(`${corner} puncture`, 'bad') }
      else if (part.startsWith('wheel')) { if (level >= 2) tell(level === 3 ? `${corner} wheel lost` : `${corner} suspension bent`, 'bad') }
      else if (FAULTS[part]) tell(FAULTS[part]![level === 3 ? 1 : 0], 'bad')
    }
  }
  function reset() {
    faults = new Map()
    shown = -1
    for (const el of document.querySelectorAll('#damage [data-part]')) el.setAttribute('class', 'l0')
    $('#delta').textContent = ''
    $('#toast').className = ''
  }
  function split(number: number, time: number, best: Run | undefined) {
    const old = best?.splits[number - 1], d = old === undefined ? undefined : time - old, el = $('#delta')
    el.textContent = d === undefined ? `Split ${number}  ${clock(time, 1)}` : `Split ${number}  ${d < 0 ? '−' : '+'}${clock(d, 1).replace(/^0:0?/, '')}`
    el.className = d === undefined ? '' : d < 0 ? 'good' : 'bad'
  }
  reset()
  return { update, split, tell, reset }
}
export type Hud = ReturnType<typeof createHud>
