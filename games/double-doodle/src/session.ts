import { type Op, type Stroke, applyOp, toOps } from './drawing'
import { type Rng, type View, addPlayer, canSee, credit, guess, newGame, pick, removePlayer, start, step, viewFor } from './game'
import { type Feed, type GuestMsg, type HostMsg, type Refusal, VERSION, cleanName, parseGuestMsg } from './protocol'
import { type Link, type Transport, retry } from './transport'
import type { Lang } from './words'

/** Seconds without a message before a connection counts as lost. */
const SILENCE = 15
const PING = 3

export type Handlers = { change(): void; drawing(): void; feed(item: Feed): void; end(): void }

/** One player's side of the game. The host has one too, so that it sees no more than anyone else. */
export interface Session {
  myId: string
  isHost: boolean
  view(): View
  drawing(artist: string): Stroke[]
  draw(op: Op): void
  send(m: Exclude<GuestMsg, { t: 'hello' | 'op' | 'ping' }>): void
  listen(h: Handlers): void
  /** Host only. */
  start(): void
  /** Host only. */
  setLang(lang: Lang): void
  /** Call about 10 times per second. */
  tick(dt: number): void
  leave(): void
}

/** Keeps what the host has told this player. */
function mirror() {
  let view: View | undefined
  let handlers: Handlers | undefined
  let drawings: Record<string, Stroke[]> = {}
  return {
    view: () => view!,
    drawing: (artist: string) => (drawings[artist] ??= []),
    listen: (h: Handlers) => void (handlers = h),
    end: () => handlers?.end(),
    receive(m: HostMsg) {
      if (m.t === 'state') {
        if (m.view.turn !== view?.turn) drawings = {}
        view = m.view
        handlers?.change()
      } else if (m.t === 'wipe') {
        drawings = {}
        handlers?.drawing()
      } else if (m.t === 'op' && m.turn === view?.turn) {
        applyOp((drawings[m.artist] ??= []), m.op)
        handlers?.drawing()
      } else if (m.t === 'feed') handlers?.feed(m.item)
    },
  }
}

export async function hostSession(transport: Transport, code: string, name: string, rng: Rng): Promise<Session> {
  const myId = 'host'
  const g = newGame()
  const me = mirror()
  const guests = new Map<string, { link: Link; silent: number }>()
  let phase = g.phase
  let sinceSync = 0
  addPlayer(g, myId, cleanName(name))

  const tell = (id: string, m: HostMsg) => (id === myId ? me.receive(m) : guests.get(id)?.link.send(m))
  const everyone = (m: HostMsg) => [myId, ...guests.keys()].forEach((id) => tell(id, m))
  function sendDrawings(id: string) {
    tell(id, { t: 'wipe' })
    for (const [artist, strokes] of Object.entries(g.drawings))
      if (canSee(g, id, artist)) for (const op of toOps(strokes)) tell(id, { t: 'op', turn: g.turn, artist, op })
  }
  function sync() {
    sinceSync = 0
    for (const id of [myId, ...guests.keys()]) tell(id, { t: 'state', view: viewFor(g, id) })
    // Artists get to see the other drawing, and their own the way everyone else saw it.
    if (g.phase === 'reveal' && phase !== 'reveal') g.artists.forEach(sendDrawings)
    phase = g.phase
  }
  const nameOf = (id: string) => g.players.find((p) => p.id === id)?.name ?? ''

  function drop(id: string) {
    const guest = guests.get(id)
    if (!guest) return
    guests.delete(id)
    const left = nameOf(id)
    removePlayer(g, id, rng)
    guest.link.close()
    everyone({ t: 'feed', item: { kind: 'left', id, name: left } })
    sync()
  }
  function handle(id: string, m: GuestMsg) {
    const player = g.players.find((p) => p.id === id)
    if (!player) return
    if (m.t === 'op') {
      if (g.phase !== 'draw' || m.turn !== g.turn || !g.artists.includes(id) || !applyOp(g.drawings[id], m.op)) return
      for (const p of g.players) if (p.id !== id && canSee(g, p.id, id)) tell(p.id, { t: 'op', turn: g.turn, artist: id, op: m.op })
      return
    }
    if (m.t === 'name') player.name = m.name
    else if (m.t === 'pick') {
      if (!pick(g, id, m.choice, rng)) return
    } else if (m.t === 'credit') {
      if (!credit(g, id, m.artist)) return
      everyone({ t: 'feed', item: { kind: 'got', id, name: player.name, from: nameOf(m.artist) } })
    } else if (m.t === 'guess') {
      const result = guess(g, id, m.text)
      if (!result) return
      const item: Feed = { kind: 'guess', id, name: player.name, text: m.text }
      if (result === 'leak') tell(id, { t: 'feed', item })
      else everyone({ t: 'feed', item: result === 'right' ? { kind: 'got', id, name: player.name } : item })
      if (result !== 'right') return
    } else return
    sync()
  }
  function refuse(link: Link, why: Refusal) {
    link.send({ t: 'refuse', why } satisfies HostMsg)
    // Closing right away could discard the message.
    setTimeout(() => link.close(), 1000)
  }

  await retry(transport, () => transport.host(code, (link) => {
    link.onClose(() => drop(link.id))
    link.onMessage((raw) => {
      const m = parseGuestMsg(raw)
      if (!m) return
      const guest = guests.get(link.id)
      if (guest) {
        guest.silent = 0
        handle(link.id, m)
      } else if (m.t === 'hello') {
        if (m.v !== VERSION) return refuse(link, 'version')
        if (!addPlayer(g, link.id, m.name)) return refuse(link, 'full')
        guests.set(link.id, { link, silent: 0 })
        link.send({ t: 'welcome', id: link.id } satisfies HostMsg)
        everyone({ t: 'feed', item: { kind: 'joined', id: link.id, name: m.name } })
        sync()
        sendDrawings(link.id)
      }
    })
  }))
  sync()

  return {
    myId,
    isHost: true,
    view: me.view,
    drawing: me.drawing,
    listen: me.listen,
    draw(op) {
      if (applyOp(me.drawing(myId), op)) handle(myId, { t: 'op', turn: g.turn, op })
    },
    send(m) {
      const known = parseGuestMsg(m)
      if (known) handle(myId, known)
    },
    start: () => void (start(g, rng) && sync()),
    setLang(lang) {
      if (g.phase !== 'lobby' && g.phase !== 'result') return
      g.lang = lang
      sync()
    },
    tick(dt) {
      // A computer that wakes from sleep must not skip a whole turn, or drop everyone.
      dt = Math.min(dt, 1)
      for (const [id, guest] of guests) if ((guest.silent += dt) > SILENCE) drop(id)
      // A regular update keeps the clocks together and tells guests that the host is alive.
      if (step(g, dt, rng) || (sinceSync += dt) >= PING) sync()
    },
    leave() {
      for (const { link } of guests.values()) link.close()
      guests.clear()
      transport.close()
    },
  }
}

/** Rejects with { why }, where why is a Refusal or a JoinError. */
export const joinSession = (transport: Transport, code: string, name: string): Promise<Session> => retry(transport, () => joinOnce(transport, code, name))

async function joinOnce(transport: Transport, code: string, name: string): Promise<Session> {
  const link = await transport.join(code)
  const me = mirror()
  let myId = ''
  let silent = 0
  let sincePing = 0
  let over = false
  function end() {
    if (over) return
    over = true
    transport.close()
    me.end()
  }

  await new Promise<void>((resolve, reject) => {
    link.onClose(() => {
      reject({ why: 'failed' })
      end()
    })
    link.onMessage((raw) => {
      const m = raw as HostMsg
      silent = 0
      if (m.t === 'welcome') myId = m.id
      else if (m.t === 'refuse') {
        over = true
        reject({ why: m.why })
      } else {
        me.receive(m)
        if (m.t === 'state' && myId) resolve()
      }
    })
    link.send({ t: 'hello', v: VERSION, name } satisfies GuestMsg)
    setTimeout(() => reject({ why: 'failed' }), 5000)
  })

  return {
    get myId() {
      return myId
    },
    isHost: false,
    view: me.view,
    drawing: me.drawing,
    listen: me.listen,
    draw(op) {
      if (applyOp(me.drawing(myId), op)) link.send({ t: 'op', turn: me.view().turn, op } satisfies GuestMsg)
    },
    send: (m) => link.send(m),
    start() {},
    setLang() {},
    tick(dt) {
      if (over) return
      if ((silent += Math.min(dt, 1)) > SILENCE) return end()
      if ((sincePing += dt) < PING) return
      sincePing = 0
      link.send({ t: 'ping' } satisfies GuestMsg)
    },
    leave() {
      over = true
      link.close()
      transport.close()
    },
  }
}

export function newRoomCode(): string {
  const letters = 'abcdefghijkmnpqrstuvwxyz23456789'
  return [...crypto.getRandomValues(new Uint8Array(10))].map((b) => letters[b % 32]).join('')
}

/** Ticks 10 times per second, even when the tab is in the background. */
export function startTicker(f: (dt: number) => void) {
  const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 100)'], { type: 'text/javascript' }))
  const worker = new Worker(url)
  let last = performance.now()
  worker.onmessage = () => {
    const now = performance.now()
    f((now - last) / 1000)
    last = now
  }
}
