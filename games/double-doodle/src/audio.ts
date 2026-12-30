const TUNES = {
  pop: [[520, 0], [780, 0.07]],
  got: [[660, 0], [880, 0.09], [1320, 0.18]],
  turn: [[440, 0], [554, 0.1]],
  tick: [[1100, 0]],
  reveal: [[523, 0], [659, 0.1], [784, 0.2]],
  win: [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.36], [784, 0.5], [1047, 0.62]],
} satisfies Record<string, [number, number][]>

export function createAudio() {
  let ctx: AudioContext | undefined
  // Browsers allow sound only after a click or key press.
  const wake = () => void (ctx ??= new AudioContext()).resume()
  addEventListener('pointerdown', wake)
  addEventListener('keydown', wake)
  return {
    muted: false,
    play(name: keyof typeof TUNES) {
      if (!ctx || this.muted) return
      for (const [pitch, delay] of TUNES[name]) {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        const at = ctx.currentTime + delay
        osc.type = 'triangle'
        osc.frequency.value = pitch
        gain.gain.setValueAtTime(0.0001, at)
        gain.gain.exponentialRampToValueAtTime(name === 'tick' ? 0.05 : 0.16, at + 0.01)
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.2)
        osc.connect(gain).connect(ctx.destination)
        osc.start(at)
        osc.stop(at + 0.22)
      }
    },
  }
}
