import { expect, test } from 'vitest'
import { type Game, addPlayer, credit, guess, matches, newGame, pick, removePlayer, start, step, viewFor } from '../src/game'
import { WORDS } from '../src/words'

const rng = Math.random
function room(n: number): Game {
  const g = newGame()
  for (let i = 0; i < n; i++) addPlayer(g, `p${i}`, `P${i}`)
  return g
}
const guessers = (g: Game) => g.players.filter((p) => !g.artists.includes(p.id)).map((p) => p.id)
const toDraw = (g: Game) => pick(g, g.picker!, 0, rng)
/** Lets the clock run until the phase changes. */
function wait(g: Game) {
  const { phase, turn } = g
  while (g.phase === phase && g.turn === turn) step(g, 0.5, rng)
}

test.each([[2, 6, 3], [7, 21, 3], [8, 8, 2], [9, 10, 2], [16, 16, 2]])('%i players finish a game in %i turns', (n, turns, rounds) => {
  const g = room(n)
  const drew: string[] = []
  const words = new Set<string>()
  start(g, rng)
  while (g.phase !== 'result') {
    if (g.phase === 'draw') {
      drew.push(...g.artists)
      words.add(g.word)
      expect(guessers(g).length).toBeGreaterThan(0)
    }
    wait(g)
  }
  expect(g.turn).toBe(turns)
  expect(words.size).toBe(turns)
  for (const p of g.players) expect(drew.filter((d) => d === p.id)).toHaveLength(rounds)
})

test('one player cannot start', () => expect(start(room(1), rng)).toBe(false))

test('the turn lasts 60 seconds, and ends early when everyone has guessed', () => {
  const g = room(3)
  start(g, rng)
  toDraw(g)
  step(g, 59, rng)
  expect(g.phase).toBe('draw')
  step(g, 1, rng)
  expect(g.phase).toBe('reveal')
  wait(g)
  toDraw(g)
  const [a, b] = guessers(g)
  const [artist] = g.artists
  const before = Object.fromEntries(g.players.map((p) => [p.id, p.score]))
  expect(guess(g, a, g.word)).toBe('right')
  step(g, 30, rng)
  expect(guess(g, a, g.word)).toBeNull()
  expect(guess(g, artist, g.word)).toBeNull()
  expect(guess(g, b, g.word)).toBe('right')
  expect(g.phase).toBe('reveal')
  const gained = (id: string) => g.players.find((p) => p.id === id)!.score - before[id]
  expect([gained(a), gained(b), gained(artist)]).toEqual([100, 75, 100])
})

test('duel guesses score for the credited artist, and the last one gets time to tap', () => {
  const g = room(8)
  start(g, rng)
  toDraw(g)
  const [x, y] = g.artists
  const ids = guessers(g)
  for (const id of ids) guess(g, id, g.word)
  expect(g.phase).toBe('draw')
  expect(g.left).toBe(5)
  expect(viewFor(g, ids[0]).creditDue).toBe(true)
  expect(credit(g, ids[0], ids[1])).toBe(false)
  for (const id of ids.slice(0, 3)) credit(g, id, x)
  expect(credit(g, ids[0], y)).toBe(false)
  credit(g, ids[3], y)
  credit(g, ids[4], y)
  wait(g) // The sixth never taps.
  const gained = (id: string) => g.players.find((p) => p.id === id)!.gained
  expect([gained(x), gained(y), gained(ids[5])]).toEqual([50, 33, 100])
})

test('the word stays secret until it is guessed or revealed', () => {
  const g = room(8)
  start(g, rng)
  const [a, b] = guessers(g)
  expect(viewFor(g, a).choices).toEqual([])
  expect(viewFor(g, g.picker!).choices).toHaveLength(3)
  g.choices[0] = 'hot-air balloon'
  toDraw(g)
  expect(viewFor(g, a).word).toBe('___-___ _______')
  for (const artist of g.artists) expect(viewFor(g, artist).word).toBe(g.word)
  const open = () => 13 - viewFor(g, a).word.split('_').length + 1
  expect(step(g, 29, rng)).toBe(false)
  expect(step(g, 1, rng)).toBe(true)
  expect(open()).toBe(1)
  step(g, 15, rng)
  expect(open()).toBe(2)
  guess(g, b, 'Hot air balloon')
  expect(viewFor(g, b).word).toBe(g.word)
  expect(JSON.stringify(viewFor(g, a))).not.toContain(g.word)
})

test('guess spelling', () => {
  for (const s of ['Hot Dog', ' hotdog ', 'hot-dog', 'a hot dog!']) expect(matches(s, 'hot dog'), s).toBe(true)
  for (const s of ['blåbær', 'BLÅBÆR', 'blabaer', 'blaabær', 'bla\u030abær']) expect(matches(s, 'blåbær'), s).toBe(true)
  expect(matches('bjorn', 'bjørn')).toBe(true)
  expect(matches('ei and', 'and')).toBe(true)
  expect(matches('ant', 'ant')).toBe(true)
  expect(matches('hot dogs', 'hot dog')).toBe(false)
  const g = room(3)
  start(g, rng)
  g.choices[0] = 'cat'
  toDraw(g)
  const [a] = guessers(g)
  expect([guess(g, a, 'is it a cat'), guess(g, a, 'dog'), guess(g, a, '...')]).toEqual(['leak', 'wrong', null])
})

test('late players guess right away and draw last', () => {
  const g = room(3)
  start(g, rng)
  toDraw(g)
  addPlayer(g, 'late', 'Late')
  expect(g.queue.at(-1)).toBe('late')
  expect(guess(g, 'late', g.word)).toBe('right')
  for (let i = g.players.length; i < 16; i++) expect(addPlayer(g, `x${i}`, 'X')).toBe(true)
  expect(addPlayer(g, 'x16', 'X')).toBe(false)
})

test('leaving', () => {
  const classic = room(3)
  start(classic, rng)
  toDraw(classic)
  removePlayer(classic, classic.artists[0], rng)
  expect(classic.phase).toBe('reveal')
  removePlayer(classic, classic.players[0].id, rng)
  expect(classic.phase).toBe('lobby')

  const duel = room(8)
  start(duel, rng)
  const gone = duel.picker!
  removePlayer(duel, gone, rng)
  expect(duel.artists).toEqual([duel.picker])
  expect(duel.picker).not.toBe(gone)
  toDraw(duel)
  expect(duel.phase).toBe('draw')
})

test('random joins, leaves, and guesses never break a game', () => {
  for (let run = 0; run < 300; run++) {
    const g = room(2 + (run % 15))
    start(g, rng)
    for (let i = 0; i < 400 && g.phase !== 'result' && g.phase !== 'lobby'; i++) {
      const dice = rng()
      const someone = g.players[Math.floor(rng() * g.players.length)].id
      if (dice < 0.04) removePlayer(g, someone, rng)
      else if (dice < 0.07) addPlayer(g, `n${run}-${i}`, 'N')
      else if (dice < 0.4) guess(g, someone, g.word)
      else if (dice < 0.6) credit(g, someone, g.artists[0])
      else step(g, 1 + rng() * 4, rng)
      // Plain checks, because hundreds of thousands of expect() calls are slow.
      const broken =
        ((g.phase === 'pick' || g.phase === 'draw') &&
          ((!g.artists.every((a) => g.players.some((p) => p.id === a)) && 'an artist is gone') ||
            (!g.artists.length && 'nobody draws') ||
            (!guessers(g).length && 'nobody guesses') ||
            (g.queue.some((q) => g.artists.includes(q)) && 'an artist is also in the queue'))) ||
        (g.phase === 'pick' && !g.artists.includes(g.picker!) && 'the picker is not an artist') ||
        (new Set(g.players.map((p) => p.color)).size !== g.players.length && 'two players share a color')
      if (broken) expect.fail(broken)
    }
  }
})

test.each(['en', 'no'] as const)('%s words are unique, tidy, and plentiful', (lang) => {
  const words = WORDS[lang]
  expect(words.filter((w, i) => words.indexOf(w) !== i)).toEqual([])
  expect(words.filter((w) => !/^[a-zæøå]+([ -][a-zæøå]+)*$/.test(w))).toEqual([])
  expect(words.length).toBeGreaterThanOrEqual(300)
})
