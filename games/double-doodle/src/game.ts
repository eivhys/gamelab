import type { Stroke } from './drawing'
import { type Lang, WORDS } from './words'

export const CFG = {
  maxPlayers: 16,
  /** A round that starts with this many players is a duel. */
  duelAt: 8,
  pick: 10,
  draw: 60,
  reveal: 5,
  /** How long the last guessers of a duel get to credit an artist. */
  tap: 5,
  /** Seconds left when each letter appears. */
  hints: [30, 15],
  hintLetters: 5,
}
export type Rng = () => number
export type Phase = 'lobby' | 'pick' | 'draw' | 'reveal' | 'result'
export type Player = { id: string; name: string; color: number; score: number; gained: number }
export type Game = {
  phase: Phase
  lang: Lang
  players: Player[]
  round: number
  rounds: number
  duel: boolean
  /** Counts every turn since the room opened, so that late messages can't land in the wrong turn. */
  turn: number
  turnInRound: number
  /** Who still draws in this round, in order. */
  queue: string[]
  artists: string[]
  picker: string | null
  choices: string[]
  word: string
  /** Letters that get revealed, in order. */
  hints: number[]
  used: Set<string>
  /** Seconds until the phase ends. */
  left: number
  /** Correct guesses: the time that was left, and the artist who gave it away. */
  guessed: Map<string, { left: number; credit: string | null }>
  drawings: Record<string, Stroke[]>
}

/** What one player is allowed to know. */
export type View = {
  phase: Phase
  lang: Lang
  round: number
  rounds: number
  turn: number
  turnInRound: number
  turnsInRound: number
  left: number
  players: (Player & { got: boolean })[]
  artists: string[]
  picker: string | null
  /** Only for the player who picks. */
  choices: string[]
  /** Unknown letters are underscores. */
  word: string
  /** Whether you still have to say which drawing gave it away. */
  creditDue: boolean
}

export function newGame(): Game {
  return {
    phase: 'lobby', lang: 'en', players: [], round: 0, rounds: 0, duel: false, turn: 0, turnInRound: 0, queue: [], artists: [], picker: null,
    choices: [], word: '', hints: [], used: new Set(), left: 0, guessed: new Map(), drawings: {},
  }
}

function shuffled<T>(list: readonly T[], rng: Rng): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
const playing = (g: Game) => g.phase === 'pick' || g.phase === 'draw' || g.phase === 'reveal'
const guessers = (g: Game) => g.players.filter((p) => !g.artists.includes(p.id))

export function addPlayer(g: Game, id: string, name: string): boolean {
  if (g.players.length >= CFG.maxPlayers || g.players.some((p) => p.id === id)) return false
  let color = 0
  while (g.players.some((p) => p.color === color)) color++
  g.players.push({ id, name, color, score: 0, gained: 0 })
  if (playing(g)) g.queue.push(id)
  return true
}

export function removePlayer(g: Game, id: string, rng: Rng) {
  g.players = g.players.filter((p) => p.id !== id)
  g.queue = g.queue.filter((q) => q !== id)
  g.guessed.delete(id)
  const wasArtist = g.artists.includes(id)
  if (!playing(g)) return
  if (g.players.length < 2) {
    g.phase = 'lobby'
    g.artists = []
    return
  }
  // The reveal still shows the drawing of an artist who left.
  if (g.phase === 'reveal') return
  if (wasArtist) {
    g.artists = g.artists.filter((a) => a !== id)
    if (!g.artists.length) return g.phase === 'pick' ? nextTurn(g, rng) : endTurn(g)
    if (g.picker === id) g.picker = g.artists[0]
    for (const guess of g.guessed.values()) guess.credit ??= g.artists[0]
  }
  // With nobody left to guess, the other artist guesses instead of drawing.
  if (!guessers(g).length) {
    if (g.phase === 'draw') return endTurn(g)
    g.queue.unshift(g.artists.pop()!)
    if (!g.artists.includes(g.picker!)) g.picker = g.artists[0]
  }
  settle(g)
}

export function start(g: Game, rng: Rng): boolean {
  if (playing(g) || g.players.length < 2) return false
  for (const p of g.players) p.score = p.gained = 0
  g.used.clear()
  g.rounds = g.players.length >= CFG.duelAt ? 2 : 3
  g.round = 0
  g.queue = []
  nextTurn(g, rng)
  return true
}

function nextTurn(g: Game, rng: Rng) {
  if (!g.queue.length) {
    if (g.round === g.rounds) {
      g.phase = 'result'
      g.artists = []
      return
    }
    g.round++
    g.turnInRound = 0
    g.duel = g.players.length >= CFG.duelAt
    g.queue = shuffled(g.players.map((p) => p.id), rng)
  }
  g.turn++
  g.turnInRound++
  // Somebody has to be left to guess, even if many players leave during a round of duels.
  g.artists = g.queue.splice(0, g.duel && g.players.length > 2 ? 2 : 1)
  g.picker = g.artists[Math.floor(rng() * g.artists.length)]
  g.choices = shuffled(WORDS[g.lang].filter((w) => !g.used.has(w)), rng).slice(0, 3)
  g.word = ''
  g.guessed.clear()
  g.drawings = Object.fromEntries(g.artists.map((a) => [a, []]))
  for (const p of g.players) p.gained = 0
  g.phase = 'pick'
  g.left = CFG.pick
}

export function pick(g: Game, id: string, choice: number, rng: Rng): boolean {
  if (g.phase !== 'pick' || id !== g.picker || !g.choices[choice]) return false
  g.word = g.choices[choice]
  g.used.add(g.word)
  const letters = [...g.word].flatMap((c, i) => (/\p{L}/u.test(c) ? [i] : []))
  g.hints = letters.length >= CFG.hintLetters ? shuffled(letters, rng).slice(0, CFG.hints.length) : []
  g.phase = 'draw'
  g.left = CFG.draw
  return true
}

/** Ends the turn when there's nothing left to wait for. */
function settle(g: Game) {
  if (g.phase !== 'draw' || g.guessed.size < guessers(g).length) return
  if ([...g.guessed.values()].every((x) => x.credit)) endTurn(g)
  else g.left = Math.min(g.left, CFG.tap)
}

function endTurn(g: Game) {
  const crowd = guessers(g).length
  const guesses = [...g.guessed.values()]
  for (const p of g.players) {
    const mine = g.guessed.get(p.id)
    if (mine) p.gained = 50 + Math.round((50 * mine.left) / CFG.draw)
    else if (g.artists.includes(p.id) && crowd) p.gained = Math.round((100 * guesses.filter((x) => x.credit === p.id).length) / crowd)
    p.score += p.gained
  }
  g.phase = 'reveal'
  g.left = CFG.reveal
}

const letters = (s: string) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
/** Accepts the usual spellings for keyboards without the Norwegian letters. */
const pattern = (word: string) => letters(word).replace(/æ/g, '(?:æ|ae)').replace(/ø/g, '(?:ø|oe?)').replace(/å/g, '(?:å|aa?)')
export function matches(guess: string, word: string): boolean {
  const exact = new RegExp(`^${pattern(word)}$`, 'u')
  return exact.test(letters(guess)) || exact.test(letters(guess.trim().replace(/^(an?|the|en|ei|et)\s+/i, '')))
}

/** `leak` is a wrong guess that contains the word, so the others must not see it. */
export type GuessResult = 'right' | 'wrong' | 'leak' | null
export function guess(g: Game, id: string, text: string): GuessResult {
  if (g.phase !== 'draw' || g.guessed.has(id) || !guessers(g).some((p) => p.id === id) || !letters(text)) return null
  if (!matches(text, g.word)) return new RegExp(pattern(g.word), 'u').test(letters(text)) ? 'leak' : 'wrong'
  g.guessed.set(id, { left: g.left, credit: g.artists.length === 1 ? g.artists[0] : null })
  settle(g)
  return 'right'
}

export function credit(g: Game, id: string, artist: string): boolean {
  const mine = g.guessed.get(id)
  if (g.phase !== 'draw' || !mine || mine.credit || !g.artists.includes(artist)) return false
  mine.credit = artist
  settle(g)
  return true
}

const hintsShown = (g: Game) => CFG.hints.filter((at) => g.left <= at).length

/** Moves time forward. Returns whether players need to hear about it. */
export function step(g: Game, dt: number, rng: Rng): boolean {
  if (!playing(g)) return false
  const before = hintsShown(g)
  g.left = Math.max(0, g.left - dt)
  if (g.left > 0) return g.phase === 'draw' && hintsShown(g) !== before
  if (g.phase === 'pick') pick(g, g.picker!, Math.floor(rng() * g.choices.length), rng)
  else if (g.phase === 'draw') endTurn(g)
  else nextTurn(g, rng)
  return true
}

/** During a duel, artists can't see what the other one draws. */
export const canSee = (g: Game, id: string, artist: string) => id === artist || g.phase !== 'draw' || !g.artists.includes(id)

export function viewFor(g: Game, id: string): View {
  const knows = g.phase === 'reveal' || g.artists.includes(id) || g.guessed.has(id)
  const open = g.hints.slice(0, hintsShown(g))
  const word = g.phase !== 'draw' && g.phase !== 'reveal' ? '' : knows ? g.word : [...g.word].map((c, i) => (/\p{L}/u.test(c) && !open.includes(i) ? '_' : c)).join('')
  const mine = g.guessed.get(id)
  return {
    phase: g.phase, lang: g.lang, round: g.round, rounds: g.rounds, turn: g.turn, turnInRound: g.turnInRound,
    turnsInRound: g.turnInRound + Math.ceil(g.queue.length / (g.duel ? 2 : 1)),
    left: g.left,
    players: g.players.map((p) => ({ ...p, got: g.guessed.has(p.id) })),
    artists: g.artists,
    picker: g.phase === 'pick' ? g.picker : null,
    choices: g.phase === 'pick' && id === g.picker ? g.choices : [],
    word,
    creditDue: g.phase === 'draw' && !!mine && !mine.credit,
  }
}
