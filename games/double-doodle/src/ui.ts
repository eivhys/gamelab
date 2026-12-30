import { createAudio } from './audio'
import { type Stroke, applyOp } from './drawing'
import { CFG, type View } from './game'
import { type Pad, createPad, createTools } from './pad'
import type { Feed, Refusal } from './protocol'
import type { Session } from './session'
import { saveBest, saveName } from './store'
import './style.css'

/** One marker for each player. Neighbors in the list are easy to tell apart. */
const MARKERS = ['#ff4f79', '#2b9df4', '#ffc21a', '#22b573', '#a45cf0', '#ff7f2a', '#12b9c4', '#e63fc0', '#8ccc1f', '#5865f2', '#ff8a80', '#0f9d8a', '#c98a2b', '#7fb2ff', '#c23b5a', '#8792a6']

type Child = Node | string
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = Object.assign(document.createElement(tag), props)
  el.append(...children)
  return el
}
/** A hand-drawn line. The --part property sets how much of it is drawn. */
function scribble(): SVGSVGElement {
  const t = document.createElement('template')
  t.innerHTML = '<svg class="scribble" viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M3 7C20 3 34 10 52 6S88 4 104 7s34 2 50-1 28 3 43 0"/></svg>'
  return t.content.firstChild as SVGSVGElement
}
const names = (view: View, ids: string[]) => ids.map((id) => view.players.find((p) => p.id === id)?.name ?? 'Someone').join(' and ')

const PROBLEMS: Record<string, [string, string]> = {
  full: ['This room is full', `All ${CFG.maxPlayers} spots are taken. Try the link again when someone leaves, or start your own room.`],
  version: ['This room runs another version', 'Reload the page. If that doesn’t help, ask the host to reload and send a new link.'],
  'not-found': ['There’s no room here', 'The host might have closed it, or the link is incomplete. Ask for a new link, or start your own room.'],
  failed: ['Can’t connect', 'Check your internet connection and reload. Some work and school networks block games like this one.'],
  ended: ['The connection to the host is gone', 'If the host is still there, reload to join again. Otherwise, start a new room.'],
}

export function showMessage(root: HTMLElement, text: string) {
  root.replaceChildren(h('main', { className: 'message' }, h('h1', { className: 'logo', textContent: 'Double Doodle' }), h('p', { role: 'status', textContent: text })))
}
export function showProblem(root: HTMLElement, why: Refusal | 'not-found' | 'failed' | 'ended') {
  const [title, text] = PROBLEMS[why] ?? PROBLEMS.failed
  const reload = h('button', { className: 'big', textContent: 'Reload', onclick: () => location.reload() })
  const fresh = h('button', { textContent: 'Start a new room', onclick: () => location.assign(location.pathname + location.search) })
  root.replaceChildren(h('main', { className: 'message' }, h('h1', { textContent: title }), h('p', { textContent: text }), h('div', { className: 'row' }, reload, fresh), h('a', { href: '../../', textContent: 'Arcade' })))
}

export function createUi(root: HTMLElement, session: Session, name: string, link: string) {
  const audio = createAudio()
  let view = session.view()
  /** When the phase ends, by this computer's clock. */
  let endsAt = 0

  // Lobby
  const warmup: Stroke[] = []
  const scratch = (op: Parameters<typeof applyOp>[1]) => {
    applyOp(warmup, op)
    practice.refresh()
  }
  const practice = createPad(() => warmup, scratch)
  practice.canvas.ariaLabel = 'Practice sheet'
  const hint = h('p', { className: 'hint', textContent: 'Warm up here while you wait' })
  practice.canvas.addEventListener('pointerdown', () => (hint.hidden = true))
  const nameBox = h('input', { id: 'name', value: name, maxLength: 14, autocomplete: 'off', placeholder: 'Mystery artist' })
  nameBox.onchange = () => {
    saveName(nameBox.value.trim())
    session.send({ t: 'name', name: nameBox.value })
  }
  const linkBox = h('input', { id: 'link', value: link, readOnly: true, onfocus: () => linkBox.select() })
  const copy = h('button', { textContent: 'Copy link' })
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(link)
      copy.textContent = 'Copied'
      setTimeout(() => (copy.textContent = 'Copy link'), 1500)
    } catch {
      linkBox.select()
    }
  }
  const languages = () => {
    const pick = (lang: 'en' | 'no', label: string) => h('button', { textContent: label, onclick: () => session.setLang(lang) })
    const all = [pick('en', 'English'), pick('no', 'Norsk')]
    const el = h('div', { className: 'row lang', role: 'group', ariaLabel: 'Words in' }, h('span', { textContent: 'Words in' }), ...all)
    return { el, show: () => all.forEach((b, i) => (b.ariaPressed = String((view.lang === 'no') === (i === 1)))) }
  }
  const lobbyLang = languages()
  const lobbyPlayers = h('ul', { className: 'players' })
  const lobbyCount = h('h2')
  const startButton = h('button', { className: 'big', textContent: 'Start drawing', onclick: () => session.start() })
  const lobbyStatus = h('p', { className: 'status' })
  const lobby = h('main', { className: 'lobby' },
    h('section', { className: 'warmup' },
      h('h1', { className: 'logo', textContent: 'Double Doodle' }),
      h('div', { className: 'sheet' }, practice.canvas, hint),
      createTools(scratch)),
    h('section', { className: 'setup' },
      h('p', { textContent: `Draw the word, and everyone else races to guess it. With ${CFG.duelAt} players or more, two artists draw the same word and fight for the credit.` }),
      h('label', { htmlFor: 'name', textContent: 'Your name' }), nameBox,
      h('label', { htmlFor: 'link', textContent: 'Invite link' }), h('div', { className: 'row' }, linkBox, copy),
      lobbyCount, lobbyPlayers, lobbyLang.el, startButton, lobbyStatus))

  // Game
  const roundText = h('span', { className: 'round' })
  const word = h('div', { className: 'word' })
  const seconds = h('span', { className: 'seconds' })
  const ink = scribble()
  const mute = h('button', { className: 'text', textContent: 'Mute' })
  mute.onclick = () => {
    audio.muted = !audio.muted
    mute.textContent = audio.muted ? 'Unmute' : 'Mute'
  }
  const sheets = h('div', { className: 'sheets' })
  const cover = h('div', { className: 'cover' })
  const stage = h('div', { className: 'stage' }, sheets, cover)
  const draw = (op: Parameters<typeof applyOp>[1]) => {
    session.draw(op)
    pads.get(session.myId)?.refresh()
  }
  const tools = createTools(draw)
  const guessBox = h('input', { id: 'guess', maxLength: 40, autocomplete: 'off', placeholder: 'Type your guess', ariaLabel: 'Your guess', enterKeyHint: 'send' })
  guessBox.setAttribute('autocapitalize', 'off')
  const guessForm = h('form', { className: 'row guess' }, guessBox, h('button', { textContent: 'Guess' }))
  guessForm.onsubmit = (e) => {
    e.preventDefault()
    if (guessBox.value.trim()) session.send({ t: 'guess', text: guessBox.value })
    guessBox.value = ''
  }
  const note = h('p', { className: 'note', role: 'status' })
  const gamePlayers = h('ul', { className: 'players' })
  const feed = h('ol', { className: 'feed', ariaLabel: 'Guesses' })
  const game = h('main', { className: 'game' },
    h('header', {}, roundText, word, seconds, ink),
    stage,
    h('div', { className: 'controls' }, tools, guessForm, note),
    h('aside', {}, gamePlayers, feed, mute))

  // Result
  const winner = h('h1')
  const record = h('p', { className: 'record' })
  const resultPlayers = h('ul', { className: 'players' })
  const resultLang = languages()
  const again = h('button', { className: 'big', textContent: 'Play again', onclick: () => session.start() })
  const resultStatus = h('p', { className: 'status' })
  const result = h('main', { className: 'result' }, winner, record, resultPlayers, resultLang.el, again, resultStatus)

  const arcade = h('a', { className: 'arcade', href: '../../', textContent: 'Arcade' })
  root.replaceChildren(lobby, game, result, arcade)

  let pads = new Map<string, Pad>()
  let shown = ''
  function showSheets() {
    // Leaving artists keep their sheet until the next turn.
    const key = `${view.turn}:${view.artists.join()}:${view.phase === 'draw'}`
    if (shown === key) return
    shown = key
    const blind = view.phase === 'draw' && view.artists.includes(session.myId)
    // Artists can't see a rival's sheet, so their own gets all the space.
    pads = new Map((blind ? [session.myId] : view.artists).map((id) => [id, createPad(() => session.drawing(id), id === session.myId && view.phase === 'draw' ? draw : undefined)]))
    const rival = view.artists.find((id) => id !== session.myId)
    sheets.replaceChildren(...[...pads].map(([id, pad]) => {
      pad.canvas.role = 'img'
      pad.canvas.ariaLabel = `Drawing by ${names(view, [id])}`
      const tap = h('button', { className: 'credit', textContent: `${names(view, [id])}’s drawing`, onclick: () => session.send({ t: 'credit', artist: id }) })
      const sheet = h('figure', { className: 'sheet' }, pad.canvas, h('figcaption', { textContent: id !== session.myId ? names(view, [id]) : blind && rival ? `You against ${names(view, [rival])}` : 'You' }), tap)
      sheet.style.setProperty('--c', MARKERS[view.players.find((p) => p.id === id)?.color ?? 0])
      return sheet
    }))
    fit()
  }

  /** Two sheets go side by side or on top of each other, whichever makes them bigger. */
  function fit() {
    const n = Math.max(1, pads.size)
    const gap = 14
    const { clientWidth: w, clientHeight: tall } = stage
    const across = Math.min((w - gap * (n - 1)) / n, (tall * 4) / 3)
    const down = Math.min(w, (((tall - gap * (n - 1)) / n) * 4) / 3)
    sheets.style.flexDirection = across >= down ? 'row' : 'column'
    sheets.style.setProperty('--w', `${Math.floor(Math.max(across, down, 60))}px`)
  }
  new ResizeObserver(fit).observe(stage)
  // On phones, the keyboard covers part of the page. The game uses what's left.
  const seen = window.visualViewport
  const resize = () => {
    root.style.setProperty('--tall', `${seen?.height ?? innerHeight}px`)
    root.style.setProperty('--top', `${seen?.offsetTop ?? 0}px`)
  }
  seen?.addEventListener('resize', resize)
  seen?.addEventListener('scroll', resize)
  addEventListener('resize', resize)
  resize()

  function showPlayers(list: HTMLElement) {
    const sorted = view.phase === 'lobby' ? view.players : [...view.players].sort((a, b) => b.score - a.score)
    const top = Math.max(1, ...sorted.map((p) => p.score))
    const old = new Map([...list.children].map((el) => [(el as HTMLElement).dataset.id, el as HTMLElement]))
    const rows = sorted.map((p) => {
      const row = old.get(p.id) ?? h('li', {}, h('span', { className: 'who' }), h('span', { className: 'gained' }), h('span', { className: 'score' }), scribble())
      row.dataset.id = p.id
      const [who, gained, score] = row.children as unknown as HTMLElement[]
      who.textContent = p.id === session.myId ? `${p.name} (you)` : p.name
      gained.textContent = view.phase === 'reveal' && p.gained ? `+${p.gained}` : view.artists.includes(p.id) ? 'drawing' : view.phase === 'draw' && p.got ? 'got it' : ''
      score.textContent = view.phase === 'lobby' ? '' : String(p.score)
      row.style.setProperty('--c', MARKERS[p.color])
      row.style.setProperty('--part', String(view.phase === 'lobby' ? 1 : p.score / top))
      return row
    })
    // Moving a row restarts its animation, so move rows only when the order changes.
    if (rows.length !== list.children.length || rows.some((r, i) => r !== list.children[i])) list.replaceChildren(...rows)
  }

  let wordKey = ''
  function showWord() {
    const mine = view.artists.includes(session.myId)
    const lead = view.phase === 'pick' ? 'Get ready' : view.phase === 'reveal' ? 'It was' : mine ? 'Draw' : view.word.includes('_') ? `${[...view.word].filter((c) => /[\p{L}_]/u.test(c)).length} letters` : ''
    const key = `${view.turn}|${lead}|${view.word}`
    if (key === wordKey) return
    wordKey = key
    const count = [...view.word].filter((c) => c === '_').length
    const parts = view.word.split(' ').map((w) => h('span', {}, ...[...w].map((c) => h('i', { className: c === '_' ? 'blank' : '', textContent: c === '_' ? '' : c }))))
    parts.forEach((p) => (p.ariaHidden = 'true'))
    word.replaceChildren(h('b', { textContent: lead }), ...parts)
    word.role = 'img'
    word.ariaLabel = count ? `${view.word.length} characters: ${[...view.word].map((c) => (c === '_' ? 'blank' : c === ' ' ? 'space' : c)).join(', ')}` : `${lead} ${view.word}`
  }

  function showCover() {
    cover.hidden = view.phase !== 'pick'
    const key = `${view.turn}:${view.phase}:${view.picker}:${view.choices.join()}`
    if (cover.dataset.key === key) return
    cover.dataset.key = key
    if (view.choices.length) {
      const buttons = view.choices.map((w, choice) => h('button', { className: 'big', textContent: w, onclick: () => session.send({ t: 'pick', choice }) }))
      const rival = view.artists.find((a) => a !== session.myId)
      cover.replaceChildren(h('h2', { textContent: rival ? `Pick a word for you and ${names(view, [rival])}` : 'Pick a word to draw' }), h('div', { className: 'choices' }, ...buttons))
    } else if (view.picker) {
      const text = view.artists.includes(session.myId) ? `${names(view, [view.picker])} picks a word, and you both draw it` : view.artists.length > 1 ? `${names(view, view.artists)} are about to duel` : `${names(view, view.artists)} is picking a word`
      cover.replaceChildren(h('h2', { textContent: text }))
    }
  }

  let phase = ''
  function change() {
    view = session.view()
    endsAt = performance.now() + view.left * 1000
    const key = `${view.turn}:${view.phase}`
    const fresh = key !== phase
    phase = key
    const inGame = view.phase === 'pick' || view.phase === 'draw' || view.phase === 'reveal'
    lobby.hidden = view.phase !== 'lobby'
    game.hidden = !inGame
    result.hidden = view.phase !== 'result'
    arcade.hidden = inGame
    document.body.classList.toggle('playing', inGame)

    // The page takes the artists' colors.
    const colors = inGame && view.artists.length ? view.artists.map((id) => MARKERS[view.players.find((p) => p.id === id)?.color ?? 0]) : [MARKERS[0], MARKERS[1]]
    document.body.style.setProperty('--left', colors[0])
    document.body.style.setProperty('--right', colors.at(-1)!)

    const host = view.players[0]?.name
    const few = view.players.length < 2
    if (view.phase === 'lobby') {
      lobbyCount.textContent = `${view.players.length} of ${CFG.maxPlayers} players`
      showPlayers(lobbyPlayers)
      lobbyLang.show()
      lobbyLang.el.hidden = startButton.hidden = !session.isHost
      startButton.disabled = few
      lobbyStatus.textContent = !session.isHost ? `${host} starts the game. Words are in ${view.lang === 'no' ? 'Norwegian' : 'English'}.` : few ? 'Send the link to at least one friend to start.' : 'Keep this tab open. The game runs in it.'
    } else if (view.phase === 'result') {
      const best = Math.max(...view.players.map((p) => p.score))
      const first = view.players.filter((p) => p.score === best)
      const me = view.players.find((p) => p.id === session.myId)
      winner.textContent = first.length > 1 ? `${names(view, first.map((p) => p.id))} share the win` : first[0].id === session.myId ? 'You win!' : `${first[0].name} wins!`
      if (fresh) {
        record.textContent = me && saveBest(me.score) ? `New personal best: ${me.score} points` : ''
        audio.play('win')
      }
      showPlayers(resultPlayers)
      resultLang.show()
      resultLang.el.hidden = again.hidden = !session.isHost
      again.disabled = few
      resultStatus.textContent = session.isHost ? (few ? 'Everyone else left. Send the link again to play more.' : '') : `${host} can start another game.`
    } else {
      const mine = view.artists.includes(session.myId)
      const got = view.players.find((p) => p.id === session.myId)?.got
      roundText.replaceChildren(h('span', { textContent: `Round ${view.round} of ${view.rounds}` }), ' ', h('span', { textContent: `Turn ${view.turnInRound} of ${view.turnsInRound}` }))
      showWord()
      showSheets()
      showCover()
      showPlayers(gamePlayers)
      const guessing = view.phase === 'draw' && !mine && !got
      const wasGuessing = !guessForm.hidden
      tools.hidden = !(view.phase === 'draw' && mine)
      guessForm.hidden = !guessing
      note.hidden = guessing || !tools.hidden
      note.textContent = view.phase === 'pick' ? (view.picker === session.myId ? 'The game picks one if time runs out.' : 'Sharpen your eyes.')
        : view.phase === 'reveal' ? 'Next turn in a moment.'
        : view.creditDue ? 'You got it! Which drawing gave it away?' : 'You got it! Waiting for the others.'
      game.classList.toggle('crediting', view.creditDue)
      // On touch screens, focusing would open the keyboard over the drawing.
      if (guessing && !wasGuessing && matchMedia('(pointer: fine)').matches) guessBox.focus()
      if (fresh) {
        if (view.phase !== 'draw') guessBox.value = ''
        if (view.phase === 'draw') feed.replaceChildren()
        audio.play(view.phase === 'reveal' ? 'reveal' : 'turn')
      }
    }
  }

  function say(item: Feed) {
    const row = h('li', { className: item.kind }, h('b', { textContent: item.name }), item.kind === 'guess' ? ` ${item.text}` : item.kind === 'got' ? (item.from ? ` got it from ${item.from}` : ' got it!') : item.kind === 'joined' ? ' joined' : ' left')
    feed.prepend(row)
    while (feed.children.length > 40) feed.lastChild!.remove()
    if (item.kind === 'got') audio.play(item.id === session.myId ? 'got' : 'pop')
  }

  addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z' || e.target instanceof HTMLInputElement) return
    const pad = view.phase === 'lobby' ? practice : tools.hidden ? undefined : pads.get(session.myId)
    if (!pad || pad.busy()) return
    e.preventDefault()
    if (pad === practice) scratch({ k: 'undo' })
    else draw({ k: 'undo' })
  })

  let lastSecond = 0
  function clock() {
    requestAnimationFrame(clock)
    if (game.hidden) return
    const left = Math.max(0, (endsAt - performance.now()) / 1000)
    const total = view.phase === 'draw' ? CFG.draw : view.phase === 'pick' ? CFG.pick : CFG.reveal
    ink.style.setProperty('--part', String(Math.min(1, left / total)))
    const now = Math.ceil(left)
    if (now === lastSecond) return
    lastSecond = now
    seconds.textContent = String(now)
    const hurry = view.phase === 'draw' && now <= 10
    game.classList.toggle('hurry', hurry)
    if (hurry && now) audio.play('tick')
  }
  clock()

  session.listen({ change, feed: say, drawing: () => pads.forEach((p) => p.refresh()), end: () => {
    document.body.classList.remove('playing')
    showProblem(root, 'ended')
  } })
  change()
}
