import type { Car, Hit } from './car'

const MUTE = 'rally-racers-muted'
const LOOPS = [1800, 3400, 5200, 7400]

/** One loop of the five-cylinder: uneven pulses that ring through the exhaust. */
function engineLoop(ctx: BaseAudioContext, rpm: number, load: number) {
  const cycles = 10, rate = ctx.sampleRate, cycle = Math.round((rate * 120) / rpm), n = cycle * cycles, buffer = ctx.createBuffer(1, n, rate), out = buffer.getChannelData(0)
  // The firing order 1-2-4-5-3 into one manifold makes the off-beat warble.
  const loud = [1, 0.72, 0.94, 0.62, 0.84]
  for (let i = 0; i < cycles * 5; i++) {
    const at = Math.round(((i + (Math.random() - 0.5) * 0.02) / 5) * cycle), a = loud[i % 5] * (0.9 + Math.random() * 0.2)
    for (let j = 0; j < rate * 0.05; j++) {
      const t = j / rate
      const v = Math.sin(6.283 * 92 * t) * Math.exp(-t * 55) * 1.1 + Math.sin(6.283 * 235 * t + 0.4) * Math.exp(-t * 90) * 0.8 + Math.sin(6.283 * 610 * t) * Math.exp(-t * 160) * 0.5 * load + (Math.random() * 2 - 1) * Math.exp(-t * 230) * 0.55 * load
      out[(((at + j) % n) + n) % n] += v * a
    }
  }
  let peak = 0
  for (const v of out) peak = Math.max(peak, Math.abs(v))
  for (let i = 0; i < n; i++) out[i] = Math.tanh((out[i] / peak) * (1.4 + load)) * 0.6
  return buffer
}

export function createAudio() {
  let ctx: AudioContext | undefined, muted = false
  try { muted = localStorage.getItem(MUTE) === '1' } catch { /* Storage can be blocked. */ }
  let nodes: ReturnType<typeof wire> | undefined

  function wire(ctx: AudioContext) {
    const master = ctx.createGain(), squash = ctx.createDynamicsCompressor()
    master.gain.value = 0
    master.connect(squash).connect(ctx.destination)
    const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    const muffler = ctx.createBiquadFilter()
    muffler.type = 'lowpass'
    muffler.connect(master)
    const loops = LOOPS.map((rpm) => {
      const source = ctx.createBufferSource(), gain = ctx.createGain()
      source.buffer = engineLoop(ctx, rpm, rpm / 7400)
      source.loop = true
      gain.gain.value = 0
      source.connect(gain).connect(muffler)
      source.start()
      return { source, gain, rpm }
    })
    const hiss = (type: BiquadFilterType, freq: number, q: number) => {
      const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
      source.buffer = noise
      source.loop = true
      filter.type = type; filter.frequency.value = freq; filter.Q.value = q
      gain.gain.value = 0
      source.connect(filter).connect(gain).connect(master)
      source.start(0, Math.random() * 2)
      return { filter, gain }
    }
    const tone = (type: OscillatorType) => {
      const o = ctx.createOscillator(), gain = ctx.createGain()
      o.type = type
      gain.gain.value = 0
      o.connect(gain).connect(master)
      o.start()
      return { o, gain }
    }
    return { master, noise, muffler, loops, gravel: hiss('lowpass', 500, 0.4), scrub: hiss('bandpass', 900, 0.8), wind: hiss('bandpass', 420, 0.5), whistle: tone('sine'), gears: tone('triangle') }
  }
  const unlock = () => {
    ctx ??= new AudioContext()
    nodes ??= wire(ctx)
    void ctx.resume()
  }
  for (const e of ['pointerdown', 'pointerup', 'keydown']) addEventListener(e, unlock)

  function burst(freq: number, seconds: number, volume: number, type: BiquadFilterType = 'lowpass') {
    if (!ctx || !nodes) return
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime
    s.buffer = nodes.noise
    f.type = type
    f.frequency.setValueAtTime(freq, t)
    f.frequency.exponentialRampToValueAtTime(freq * 0.25, t + seconds)
    g.gain.setValueAtTime(volume, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + seconds)
    s.connect(f).connect(g).connect(nodes.master)
    s.start(t, Math.random() * 2, seconds)
  }
  function beep(freq: number, seconds: number, volume = 0.2, type: OscillatorType = 'sine') {
    if (!ctx || !nodes) return
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime
    o.type = type
    o.frequency.value = freq
    g.gain.setValueAtTime(volume, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + seconds)
    o.connect(g).connect(nodes.master)
    o.start(t)
    o.stop(t + seconds)
  }

  let lastBoost = 0, lastHit = 0
  return {
    muted: () => muted,
    toggle() {
      muted = !muted
      try { localStorage.setItem(MUTE, muted ? '1' : '0') } catch { /* Storage can be blocked. */ }
      if (muted) speechSynthesis?.cancel()
    },
    beep, burst,
    hit(h: Hit) {
      if (!ctx || ctx.currentTime - lastHit < 0.06) return
      lastHit = ctx.currentTime
      const v = Math.min(1, h.force / 12 + 0.08)
      burst(h.kind === 'landing' ? 260 : 1400, 0.16 + v * 0.35, v * 0.9)
      beep(58, 0.2 + v * 0.2, v * 0.5)
      if (h.kind !== 'landing' && h.kind !== 'sapling' && v > 0.2) for (const f of [310, 523, 1170]) beep(f * (0.9 + Math.random() * 0.2), 0.3 * v + 0.08, v * 0.1, 'square')
    },
    /** Follows the car. `volume` is 0 when the game is paused. */
    update(car: Car, volume: number) {
      if (!ctx || !nodes) return
      const t = ctx.currentTime, set = (p: AudioParam, v: number, k = 0.03) => p.setTargetAtTime(v, t, k), { engine } = car
      set(nodes.master.gain, muted ? 0 : volume, 0.05)
      const alive = car.health.engine > 0 ? 1 : 0, rpm = Math.max(300, engine.rpm), speed = car.speed()
      const rough = car.health.engine < 0.5 && Math.random() > 0.55 + car.health.engine ? 0.35 : 1
      for (const l of nodes.loops) {
        const near = Math.max(0, 1 - Math.abs(Math.log2(rpm / l.rpm)) / 0.95)
        set(l.gain.gain, alive * near * (0.2 + 0.34 * engine.load) * rough)
        set(l.source.playbackRate, rpm / l.rpm)
      }
      set(nodes.muffler.frequency, 500 + engine.load * 3800 + rpm * 0.35)
      set(nodes.whistle.o.frequency, 2600 + engine.boost * 6200)
      set(nodes.whistle.gain.gain, alive * engine.boost * 0.018 * (1 + (1 - car.health.turbo) * 3))
      set(nodes.gears.o.frequency, Math.max(40, Math.abs(car.wheels[2].spin) * 13.5))
      set(nodes.gears.gain.gain, Math.min(1, speed / 25) * (0.014 + (1 - car.health.gearbox) * 0.06))
      const touching = car.wheels.filter((w) => w.contact).length / 4, slide = car.wheels.reduce((a, w) => a + w.slide, 0) / 4, rim = car.wheels.some((_, i) => car.health[(['tireFL', 'tireFR', 'tireRL', 'tireRR'] as const)[i]] <= 0)
      set(nodes.gravel.gain.gain, touching * Math.min(0.42, speed * 0.0105))
      set(nodes.gravel.filter.frequency, 260 + speed * 22)
      set(nodes.scrub.gain.gain, touching * Math.min(0.3, slide * 0.022) + (rim ? Math.min(0.2, speed * 0.02) : 0))
      set(nodes.wind.gain.gain, Math.min(0.22, (speed / 60) ** 2 * 0.3))
      // The wastegate sighs when you lift.
      if (lastBoost > 0.55 && engine.boost < lastBoost - 0.02 && engine.load < 0.2) { burst(3800, 0.3, 0.16, 'bandpass'); lastBoost = 0 }
      else lastBoost = engine.load > 0.2 ? engine.boost : Math.min(lastBoost, engine.boost + 0.3)
    },
    say(text: string) {
      if (muted || !('speechSynthesis' in window)) return
      // Late notes are worse than none.
      if (speechSynthesis.pending) speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(text)
      u.lang = 'en-GB'
      u.rate = 1.3
      speechSynthesis.speak(u)
    },
    hush: () => { if ('speechSynthesis' in window) speechSynthesis.cancel() },
  }
}
