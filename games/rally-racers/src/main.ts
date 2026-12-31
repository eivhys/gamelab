import './ui/style.css'
import worldUrl from '../assets/world.bin?url'
import { createAudio } from './audio'
import { type Car, type Input, createCar } from './car'
import { createInput } from './input'
import { type Note, speak, writeNotes } from './notes'
import { type Run, bestRun, clock, recordRun } from './record'
import { type Built, VIEWS, type View, createStage } from './render/scene'
import { type Control, type Rig, SCREENS, type Screens, createFinder, createReader } from './rig'
import { SEASONS, type SeasonId } from './season'
import { type Hud, createHud } from './ui/hud'
import { FINISH, START, type World, createWorld, unpack } from './world'

const $ = <T extends Element = HTMLElement>(q: string) => document.querySelector<T>(q)!
/** What outside help costs, in seconds. */
const HELP = 20
const SPLITS = [1, 2, 3, 4].map((i) => START + i * 5000)
const CHOICE = 'rally-racers-season', CAMERA = 'rally-racers-view', SHIFT = 'rally-racers-gears', RIG = 'rally-racers-rig', SHOWN = 'rally-racers-screens'
const remember = (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* Storage can be blocked. */ } }
const recall = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }

const saved = <T extends object>(key: string, fallback: T): T => { try { return { ...fallback, ...JSON.parse(recall(key) ?? '{}') } } catch { return fallback } }

type Mode = 'loading' | 'menu' | 'countdown' | 'driving' | 'over' | 'failed'
let mode: Mode = 'loading', paused = false
let season: SeasonId = SEASONS[recall(CHOICE) as SeasonId] ? (recall(CHOICE) as SeasonId) : 'summer'
let view: View = VIEWS.find((v) => v === recall(CAMERA)) ?? 'chase'
let world: World, car: Car, built: Built | undefined, hud: Hud, notes: Note[] = [], best: Run | undefined
let time = 0, clockIn = 0, splits: number[] = [], called = 0, coasting = 0, orbit = 2.5, driven = 0, stuck = 0, ended = 0

/** A scripted driver, for tests. */
let robot: ((car: Car) => Input) | undefined

const stage = createStage($('#view')), audio = createAudio(), input = createInput($('#touch'))
const raw = fetch(worldUrl).then(async (r) => {
  if (!r.ok) throw new Error(`The stage data didn't load (${r.status}).`)
  return unpack(await r.arrayBuffer())
})

function show(next: Mode) {
  mode = next
  document.body.dataset.mode = next
}

let loading = 0
async function load(id: SeasonId) {
  const turn = ++loading
  season = id
  remember(CHOICE, id)
  show('loading')
  $('#status').textContent = 'Preparing the stage'
  for (const b of document.querySelectorAll<HTMLElement>('[data-season]')) b.setAttribute('aria-pressed', String(b.dataset.season === id))
  try {
    const bytes = await raw
    await document.fonts.ready.then(() => Promise.all(['700 italic 20px', '600 20px', '500 20px'].map((f) => document.fonts.load(`${f} 'Barlow Condensed'`))))
    const w = createWorld(bytes, SEASONS[id]), scene = await stage.build(w, id)
    // Someone may have picked another season meanwhile.
    if (turn !== loading) return scene.dispose()
    built?.dispose()
    built = scene
    world = w
    notes = writeNotes(w)
    hud = createHud(w, notes)
    ready()
    const total = 60
    for (let i = 0; built.stream(car.s, 2); i++) {
      $('#status').textContent = `Preparing the stage: ${Math.min(99, Math.round((i / total) * 100))}%`
      await new Promise((r) => setTimeout(r))
      if (turn !== loading) return
    }
    show('menu')
    $<HTMLButtonElement>('#start').focus({ preventScroll: true })
  } catch (e) {
    if (turn !== loading) return
    console.error(e)
    show('failed')
  }
}

/** A fresh car. In the menu it waits a little before the start, clear of the arch. */
function ready(at = START - 13) {
  car = createCar(world, at)
  time = driven = called = coasting = stuck = 0
  splits = []
  best = bestRun(season)
  input.first()
  hud.reset()
  const s = SEASONS[season]
  $('#best').innerHTML = best ? `<small>Time to beat</small>${clock(best.time)}` : '<small>Time to beat</small>None yet'
  $('#road').textContent = s.road
  for (const b of document.querySelectorAll<HTMLElement>('[data-season]')) {
    const run = bestRun(b.dataset.season as SeasonId)
    b.querySelector('em')!.textContent = run ? clock(run.time) : '–'
  }
}

async function restart() {
  const damaged = car.hits.length || driven > 0
  paused = false
  audio.hush()
  // Knocked-over trees and torn panels come back with a new scene.
  if (damaged) await load(season)
  if ((mode as Mode) === 'failed') return
  ready(START - 2.4)
  built!.reset()
  car.held = true
  clockIn = 5
  ;(document.activeElement as HTMLElement | null)?.blur()
  show('countdown')
}

function finish(reason?: string) {
  const run: Run = { time, splits: [...splits] }, old = best
  ended = 0
  const record = !reason && recordRun(season, run)
  $('#over').dataset.result = reason ? 'out' : record ? 'record' : 'done'
  $('#verdict').textContent = reason ? 'Retired' : record ? 'New best time' : 'Stage complete'
  $('#result').textContent = reason ? `${((Math.min(car.s, FINISH) - START) / 1000).toFixed(1)} km` : clock(time)
  const gap = old ? time - old.time : 0
  $('#story').textContent = reason ?? (old ? `${gap < 0 ? 'You beat your best by' : 'You missed your best by'} ${Math.abs(gap).toFixed(2)} s.` : `The first ${SEASONS[season].name.toLowerCase()} time to beat.`)
  $('#splits').innerHTML = splits.map((t, i) => {
    const d = old?.splits[i] === undefined ? undefined : t - old.splits[i]
    return `<tr><th>Split ${i + 1}</th><td>${clock(t, 1)}</td><td class="${d === undefined ? '' : d < 0 ? 'good' : 'bad'}">${d === undefined ? '' : `${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(1)}`}</td></tr>`
  }).join('')
  audio.hush()
  show('over')
  $<HTMLButtonElement>('#again').focus({ preventScroll: true })
}

/** Spectators push the car back onto the road. It costs time, and nothing gets fixed. */
function rescue() {
  if (mode !== 'driving' || paused) return
  time += HELP
  car.place(Math.min(FINISH - 5, Math.max(START, car.s - 4)))
  input.first()
  built!.reset()
  stuck = 0
  hud.tell(`Pushed back to the road: +${HELP} s`, 'bad')
}
function pause(on = !paused) {
  if (mode !== 'driving' && mode !== 'countdown') return
  paused = on
  document.body.classList.toggle('paused', on)
  input.clear()
  if (on) { audio.hush(); $<HTMLButtonElement>('#resume').focus() }
  else (document.activeElement as HTMLElement | null)?.blur()
}
function toMenu() {
  pause(false)
  void load(season)
}
function setView(v: View) {
  view = v
  document.body.dataset.view = v
  remember(CAMERA, v)
  $<HTMLSelectElement>('#camera').value = v
}
const nextView = () => setView(VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length])
function setGears(how: string) {
  const manual = how === 'manual'
  remember(SHIFT, manual ? 'manual' : 'auto')
  input.setManual(manual)
  document.body.classList.toggle('manual', manual)
  $<HTMLSelectElement>('#gears').value = manual ? 'manual' : 'auto'
}
function sound() {
  audio.toggle()
  const b = $('#sound')
  b.textContent = audio.muted() ? 'Sound off' : 'Sound on'
  b.setAttribute('aria-pressed', String(!audio.muted()))
}

function drive(dt: number) {
  const pedals = input.read(dt, car.gear, (b) => {
    if (document.querySelector('dialog[open]')) return
    if (b === 9) pause()
    if (b === 3) nextView()
    if (b === 1) rescue()
    if (b === 0 && mode === 'menu') void restart()
  })
  if (paused) return pedals
  if (robot) Object.assign(pedals, robot(car))
  if (mode === 'countdown') {
    const before = Math.ceil(clockIn)
    clockIn -= dt
    const now = Math.ceil(clockIn)
    if (now !== before) {
      audio.beep(now > 0 ? 660 : 1320, now > 0 ? 0.14 : 0.5, 0.25, 'square')
      if (now === 2 && notes[0]) audio.say(speak(notes[0]))
    }
    $('#count').textContent = now > 0 ? String(now) : 'Go'
    if (clockIn <= 0) {
      car.held = false
      called = 1
      show('driving')
      hud.tell('Go', 'good', 1)
    }
  }
  if (mode === 'driving') {
    const was = car.s, sub = Math.max(1, Math.ceil(dt * 60))
    for (let i = 0; i < sub; i++) car.step(pedals, dt / sub)
    time += dt
    driven = Math.max(driven, (car.s - START) / 1000)
    SPLITS.forEach((s, i) => {
      if (was < s && car.s >= s && splits.length === i) {
        splits.push(time)
        hud.split(i + 1, time, best)
        audio.beep(990, 0.2)
      }
    })
    const v = car.speed()
    while (called < notes.length && notes[called].s < car.s + 28 + v * 3.4) {
      if (notes[called].end > car.s) audio.say(speak(notes[called]))
      called++
    }
    stuck = v < 1.2 ? stuck + dt : 0
    if (stuck > 3.5 && stuck - dt <= 3.5 && !car.dead()) hud.tell('Press R to get pushed back to the road', 'info', 5)
    if (car.s >= FINISH) finish()
    else if (car.dead()) {
      // Let the wreck come to rest first.
      ended += dt
      if (ended > 2.5 && (v < 2 || ended > 8)) finish(car.health.engine <= 0 ? 'The engine is finished.' : car.health.gearbox <= 0 ? 'The gearbox is finished.' : 'No wheel is driven anymore.')
    }
  } else if (mode === 'countdown') {
    car.step({ ...pedals, brake: 0 }, dt)
  } else if (mode === 'over') {
    coasting += dt
    car.step({ throttle: 0, brake: car.speed() > 1 && car.s < world.length - 60 ? 0.35 : 1, steer: 0, handbrake: 0 }, dt)
  } else car.step({ throttle: 0, brake: 0, steer: 0, handbrake: 1 }, dt)
  const hits = car.hits.splice(0)
  hits.forEach(audio.hit)
  if (hits.length) built!.impact(hits)
  return pedals
}

let last = performance.now(), slow = 0, frames = 0
function frame(now: number) {
  requestAnimationFrame(frame)
  const dt = Math.min(0.05, (now - last) / 1000)
  // Drops the resolution on machines that can't keep up.
  slow += (now - last > 24 ? 1 : 0)
  if (++frames === 90) {
    if (slow > 55 && stage.detail() > 0.7 && !document.hidden && mode === 'driving') stage.setDetail(Math.max(0.7, stage.detail() * 0.82))
    frames = slow = 0
  }
  last = now
  if (!built || !car || mode === 'loading' || mode === 'failed') return
  const pedals = drive(dt), still = mode === 'menu'
  if (still) orbit += dt * 0.12
  if (!paused) built.stream(car.s, 1)
  hud.update(car, time)
  built.draw(car, view, pedals, Math.max(0, driven), paused ? 0 : dt, still || mode === 'over' ? orbit + coasting * 0.15 : undefined)
  audio.update(car, paused || mode === 'menu' ? 0 : mode === 'over' ? 0.4 : 0.9)
}

$('#seasons').append(...Object.values(SEASONS).map((s) => {
  const b = document.createElement('button')
  b.dataset.season = s.id
  b.innerHTML = `<b>${s.name}</b><span>${s.month}</span><em></em>`
  b.onclick = () => { if (s.id !== season || mode === 'failed') void load(s.id) }
  return b
}))
$('#start').onclick = () => void restart()
$('#again').onclick = () => void restart()
$('#retry').onclick = () => void restart()
$('#resume').onclick = () => pause(false)
$('#reload').onclick = () => location.reload()
for (const b of document.querySelectorAll<HTMLElement>('[data-menu]')) b.onclick = toMenu
$('#sound').onclick = sound
$('#touch-pause').onclick = () => pause()
$('#touch-reset').onclick = rescue
sound(); sound()
$('#camera').onchange = (e) => setView((e.target as HTMLSelectElement).value as View)
$('#gears').onchange = (e) => setGears((e.target as HTMLSelectElement).value)
setView(view)
setGears(recall(SHIFT) ?? 'auto')

// Screens
let screens = saved<Screens>(SHOWN, SCREENS)
{
  const box = $<HTMLDialogElement>('#screenbox'), form = $<HTMLFormElement>('#screenbox form'), field = (k: string) => form.elements.namedItem(k) as HTMLInputElement
  const apply = () => {
    stage.setScreens(screens)
    document.body.classList.toggle('triple', screens.count === 3)
    for (const el of form.querySelectorAll<HTMLElement>('[data-for]')) el.hidden = el.dataset.for !== String(screens.count)
  }
  for (const [k, v] of Object.entries(screens)) if (field(k)) field(k).value = String(v)
  form.oninput = () => {
    // Half-typed numbers don't count.
    const next = Object.fromEntries(Object.keys(SCREENS).map((k) => [k, field(k).value !== '' && field(k).checkValidity() ? Number(field(k).value) : screens[k as keyof Screens]])) as Screens
    screens = next
    remember(SHOWN, JSON.stringify(next))
    apply()
  }
  apply()
  $('#open-screens').onclick = () => box.showModal()
}

// Wheel, pedals, and shifter
{
  let rig = saved<Rig>(RIG, {}), fresh: Rig = {}, step = 0, loop = 0, last = 0, find: ReturnType<typeof createFinder> | undefined
  const box = $<HTMLDialogElement>('#rigbox'), next = $('#rig-next'), test = $('#rig-test'), look = createReader()
  const pads = () => (navigator.getGamepads?.() ?? []).filter((p) => p !== null && p.connected) as Gamepad[]
  const gear = (c: Control, name: string): Step => ({ c, kind: 'button', text: `Move the lever to ${name}. Skip this if you don't have an H-pattern shifter.` })
  type Step = { c: Control; kind: 'turn' | 'pedal' | 'button'; text: string }
  const STEPS: Step[] = [
    { c: 'steer', kind: 'turn', text: 'Start with the wheel straight. Turn it to the right, as far as you want full lock to be, and hold it there.' },
    { c: 'gas', kind: 'pedal', text: 'Press the gas pedal all the way down, and let go.' },
    { c: 'brake', kind: 'pedal', text: 'Press the brake as hard as you want full braking to be, and let go.' },
    { c: 'clutch', kind: 'pedal', text: 'Press the clutch all the way down, and let go. You can drive without one.' },
    { c: 'hand', kind: 'pedal', text: 'Pull the handbrake, or press a button for it, and let go.' },
    { c: 'up', kind: 'button', text: 'Pull the paddle that shifts up.' },
    { c: 'down', kind: 'button', text: 'Pull the paddle that shifts down.' },
    gear('g1', 'first gear'), gear('g2', 'second gear'), gear('g3', 'third gear'), gear('g4', 'fourth gear'), gear('g5', 'fifth gear'), gear('gR', 'reverse'),
    { c: 'look', kind: 'button', text: 'Press a button for looking back.' },
    { c: 'reset', kind: 'button', text: 'Press a button for getting pushed back to the road.' },
    { c: 'pause', kind: 'button', text: 'Press a button for pausing.' },
  ]
  const METERS: [Control, string][] = [['steer', 'Steering'], ['gas', 'Gas'], ['brake', 'Brake'], ['clutch', 'Clutch'], ['hand', 'Handbrake']]
  function begin(n: number) {
    step = n
    const s = STEPS[n]
    find = s && createFinder(s.kind, fresh)
    next.textContent = s ? 'Skip' : 'Save'
    if (!s) $('#rig-step').textContent = 'Try everything. If something is wrong, close this and start over.'
    test.innerHTML = s ? '' : METERS.filter(([c]) => fresh[c]).map(([c, name]) => `<span>${name}</span><meter data-control="${c}" min="${c === 'steer' ? -1 : 0}" max="1"></meter>`).join('')
  }
  function watch(now: number) {
    loop = requestAnimationFrame(watch)
    const dt = Math.min(0.05, (now - last) / 1000), s = STEPS[step], all = pads()
    last = now
    if (!s) { for (const m of test.querySelectorAll('meter')) { const c = m.dataset.control as Control; m.value = look(all, fresh[c], c) } return }
    $('#rig-step').textContent = all.length ? s.text : 'Press any button on the wheel, so that the browser can see it.'
    const b = find!(all, dt)
    if (!b) return
    fresh[s.c] = b
    begin(step + 1)
  }
  const use = (r: Rig) => { rig = r; input.setRig(r); $('#rig-forget').hidden = !Object.keys(r).length }
  use(rig)
  $('#open-rig').onclick = () => { fresh = {}; begin(0); box.showModal(); last = performance.now(); loop = requestAnimationFrame(watch) }
  next.onclick = () => {
    const s = STEPS[step]
    // H-pattern gears belong together, so skipping the first one skips them all.
    if (s) return begin(s.c === 'g1' ? STEPS.findIndex((x) => x.c === 'look') : step + 1)
    use(fresh)
    remember(RIG, JSON.stringify(rig))
    box.close()
  }
  $('#rig-forget').onclick = () => { use({}); remember(RIG, '{}'); box.close() }
  $('#rig-close').onclick = () => box.close()
  box.onclose = () => cancelAnimationFrame(loop)
}
addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]') || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.code === 'Escape' || e.code === 'KeyP') pause()
  else if (e.code === 'KeyC') nextView()
  else if (e.code === 'KeyR') rescue()
  else if (e.code === 'KeyM') sound()
})
addEventListener('blur', () => mode === 'driving' && pause(true))
document.addEventListener('visibilitychange', () => document.hidden && pause(true))

// Lets tests and curious drivers look inside.
Object.assign(window, { rally: { get car() { return car }, get world() { return world }, get time() { return time }, get built() { return built }, stage, get mode() { return mode }, jump(s: number) { car.place(s); driven = (s - START) / 1000; called = notes.findIndex((n) => n.s > s); while (built!.stream(s, 50)); built!.reset() }, view: setView, orbit: (v: number) => { orbit = v }, robot: (r: typeof robot) => { robot = r } } })

void load(season)
requestAnimationFrame(frame)
