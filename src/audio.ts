export type Sound = 'burn' | 'stun' | 'toll' | 'shriek' | 'block' | 'crunch' | 'snap' | 'tear' | 'burst' | 'roar' | 'growl' | 'slam' | 'whoosh' | 'swing' | 'heavy' | 'heal' | 'risk' | 'warn' | 'hit' | 'break' | 'fall' | 'revive'

/** [wave, start Hz, end Hz, seconds, volume], played one after another. */
type Note = [OscillatorType, number, number, number, number]
const SOUNDS: Record<Sound, Note[]> = {
  stun: [['triangle', 900, 300, 0.12, 0.08], ['triangle', 700, 220, 0.16, 0.07]],
  toll: [['sine', 131, 130, 0.12, 0.2], ['triangle', 98, 96, 0.9, 0.2]],
  shriek: [['sawtooth', 700, 2300, 0.12, 0.08], ['sawtooth', 2300, 1500, 0.4, 0.09], ['square', 1500, 300, 0.25, 0.07]],
  block: [['square', 300, 500, 0.06, 0.06], ['triangle', 900, 1100, 0.12, 0.07]],
  burn: [['sawtooth', 240, 900, 0.05, 0.05], ['square', 700, 160, 0.08, 0.05]],
  crunch: [['square', 420, 90, 0.08, 0.08], ['triangle', 240, 70, 0.1, 0.1]],
  snap: [['square', 520, 700, 0.05, 0.025]],
  tear: [['sawtooth', 900, 180, 0.14, 0.09], ['square', 260, 520, 0.12, 0.06]],
  burst: [['square', 1200, 90, 0.22, 0.13], ['sawtooth', 140, 35, 0.3, 0.15]],
  roar: [['sawtooth', 70, 160, 0.18, 0.14], ['sawtooth', 160, 95, 0.35, 0.16], ['sawtooth', 95, 38, 0.45, 0.14]],
  growl: [['sawtooth', 110, 60, 0.3, 0.09]],
  slam: [['square', 95, 28, 0.32, 0.17]],
  whoosh: [['triangle', 160, 520, 0.12, 0.09], ['triangle', 520, 120, 0.16, 0.08]],
  swing: [['triangle', 420, 140, 0.08, 0.04]],
  heavy: [['square', 140, 45, 0.16, 0.1]],
  risk: [['square', 700, 1400, 0.09, 0.05], ['square', 1050, 2100, 0.09, 0.04]],
  heal: [['sine', 620, 930, 0.16, 0.06]],
  warn: [['square', 180, 260, 0.12, 0.05], ['square', 180, 260, 0.12, 0.05]],
  hit: [['square', 220, 90, 0.07, 0.05]],
  break: [['sawtooth', 500, 60, 0.3, 0.12], ['triangle', 660, 880, 0.18, 0.12]],
  fall: [['sawtooth', 300, 40, 0.6, 0.12]],
  revive: [['triangle', 440, 440, 0.1, 0.12], ['triangle', 660, 660, 0.1, 0.12], ['triangle', 880, 880, 0.18, 0.12]],
}

export function createAudio() {
  let context: AudioContext | undefined
  // Browsers only allow sound after the player interacts with the page.
  const unlock = () => {
    context ??= new AudioContext()
    void context.resume()
  }
  addEventListener('pointerdown', unlock)
  // On touch screens, lifting the finger is what counts.
  addEventListener('pointerup', unlock)
  addEventListener('keydown', unlock)

  return {
    muted: false,
    play(sound: Sound) {
      if (!context || this.muted) return
      let at = context.currentTime
      for (const [wave, from, to, length, volume] of SOUNDS[sound]) {
        const tone = context.createOscillator()
        const gain = context.createGain()
        tone.type = wave
        tone.frequency.setValueAtTime(from, at)
        tone.frequency.exponentialRampToValueAtTime(to, at + length)
        gain.gain.setValueAtTime(volume, at)
        gain.gain.exponentialRampToValueAtTime(0.001, at + length)
        tone.connect(gain).connect(context.destination)
        tone.start(at)
        tone.stop(at + length)
        at += length
      }
    },
  }
}
