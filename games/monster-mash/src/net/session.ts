import { pickUpgrade, setReady, toggleClaim } from '../game/loot'
import { addPlayer, backToLobby, block, closeCall, hitBoss, hurt, movePlayer, newGame, pickUp, removePlayer, startRun, step, swing, useCharm } from '../game/sim'
import type { Game, GameEvent, Look, Rng, Vec } from '../game/types'
import { type GuestMsg, type HostMsg, type Refusal, VERSION, parseGuestMsg } from './protocol'
import { type Link, type Transport, retry } from './transport'

const SILENCE = 5
/** A computer that wakes from sleep must not skip the fight ahead. */
const MAX_STEP = 0.25

export interface Session {
  myId: string
  isHost: boolean
  /** The latest state. Treat it as read-only. */
  game(): Game
  send(m: Exclude<GuestMsg, { t: 'move' | 'hello' }>): void
  move(pos: Vec, aim: number, blocking: boolean): void
  onEvents(f: (list: GameEvent[]) => void): void
  onEnd(f: (why: 'host-left') => void): void
  /** Host only. */
  startRun(): void
  /** Host only. */
  playAgain(): void
  /** Call about 20 times per second. */
  tick(dt: number): void
  leave(): void
}

export async function hostSession(transport: Transport, code: string, look: Look, rng: Rng): Promise<Session> {
  const myId = 'host'
  const g = newGame()
  addPlayer(g, myId, look)
  const guests = new Map<string, { link: Link; silent: number; moveSeq: number }>()
  const listeners: ((l: GameEvent[]) => void)[] = []
  let seq = 0

  // Only the host checks hits against `recent`, and it's most of the message.
  const state = (): HostMsg => ({ t: 'state', seq: ++seq, game: { ...g, boss: { ...g.boss, recent: [] } } })
  const broadcast = (m: HostMsg, fast = false) => guests.forEach(({ link }) => link.send(m, fast))
  function publish(list: GameEvent[]) {
    if (!list.length) return
    broadcast({ t: 'events', list })
    listeners.forEach((f) => f(list))
  }
  function drop(id: string) {
    const guest = guests.get(id)
    if (!guest) return
    guests.delete(id)
    removePlayer(g, id)
    guest.link.close()
  }
  function handle(id: string, m: GuestMsg) {
    const p = g.players[id]
    if (!p) return
    switch (m.t) {
      case 'look':
        if (g.phase === 'lobby') p.look = m.look
        break
      case 'move':
        // A move from the previous phase would undo the new starting position.
        if (m.phase === g.phase) movePlayer(g, id, m.pos, m.aim, m.blocking)
        break
      case 'swing':
        publish(swing(g, id, m.weapon, m.item))
        break
      case 'hit':
        publish(hitBoss(g, id, m.weapon, m.part, m.mobs, m.item, m.draw))
        break
      case 'hurt':
        publish(hurt(g, id, m.attack))
        break
      case 'closecall':
        publish(closeCall(g, id, m.attack))
        break
      case 'blocked':
        publish(block(g, id, m.attack, m.item))
        break
      case 'upgrade':
        pickUpgrade(g, id, m.upgrade)
        break
      case 'pickup':
        pickUp(g, id, m.item, m.swap)
        break
      case 'claim':
        toggleClaim(g, id, m.item)
        break
      case 'charm':
        publish(useCharm(g, id))
        break
      case 'ready':
        setReady(g, id, m.ready)
        break
    }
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
        if (m.t === 'move') {
          if (m.seq <= guest.moveSeq) return
          guest.moveSeq = m.seq
        }
        handle(link.id, m)
      } else if (m.t === 'hello') {
        if (m.v !== VERSION) return refuse(link, 'version')
        if (g.phase !== 'lobby') return refuse(link, 'started')
        if (!addPlayer(g, link.id, m.look)) return refuse(link, 'full')
        guests.set(link.id, { link, silent: 0, moveSeq: -1 })
        link.send({ t: 'welcome', id: link.id } satisfies HostMsg)
        link.send(state())
      }
    })
  }))

  return {
    myId,
    isHost: true,
    game: () => g,
    send: (m) => handle(myId, m),
    move: (pos, aim, blocking) => movePlayer(g, myId, pos, aim, blocking),
    onEvents: (f) => void listeners.push(f),
    onEnd: () => {},
    startRun: () => publish(startRun(g, rng)),
    playAgain: () => backToLobby(g),
    tick(dt) {
      for (const [id, guest] of guests) if ((guest.silent += dt) > SILENCE) drop(id)
      publish(step(g, Math.min(dt, MAX_STEP), rng))
      broadcast(state(), true)
    },
    leave() {
      for (const { link } of guests.values()) link.close()
      guests.clear()
      transport.close()
    },
  }
}

/** Rejects with { why }, where why is a Refusal or a JoinError. */
export const joinSession = (transport: Transport, code: string, look: Look): Promise<Session> => retry(transport, () => joinOnce(transport, code, look))

async function joinOnce(transport: Transport, code: string, look: Look): Promise<Session> {
  const link = await transport.join(code)
  const eventListeners: ((l: GameEvent[]) => void)[] = []
  const endListeners: ((why: 'host-left') => void)[] = []
  let myId = ''
  let game: Game | undefined
  let stateSeq = -1
  let silent = 0
  let over = false
  let seq = 0
  let last: Omit<GuestMsg & { t: 'move' }, 't' | 'seq'> = { phase: 'lobby', pos: { x: 0, z: 0 }, aim: 0, blocking: false }

  function end() {
    if (over) return
    over = true
    transport.close()
    endListeners.forEach((f) => f('host-left'))
  }

  await new Promise<void>((resolve, reject) => {
    link.onClose(() => {
      reject({ why: 'failed' })
      end()
    })
    link.onMessage((raw) => {
      const m = raw as HostMsg | null
      silent = 0
      if (m?.t === 'welcome') myId = m.id
      else if (m?.t === 'refuse') {
        over = true
        reject({ why: m.why })
      } else if (m?.t === 'events') eventListeners.forEach((f) => f(m.list))
      else if (m?.t === 'state' && m.seq > stateSeq) {
        stateSeq = m.seq
        // Forget the last position when the phase changes. Otherwise it would count in the next run's first fight.
        if (game && game.phase !== m.game.phase) last.phase = 'lobby'
        game = m.game
        if (myId) resolve()
      }
    })
    link.send({ t: 'hello', v: VERSION, look } satisfies GuestMsg)
    setTimeout(() => reject({ why: 'failed' }), 5000)
  })

  return {
    myId,
    isHost: false,
    game: () => game!,
    send: (m) => link.send(m),
    move: (pos, aim, blocking) => void (last = { phase: game!.phase, pos, aim, blocking }),
    onEvents: (f) => void eventListeners.push(f),
    onEnd: (f) => void endListeners.push(f),
    startRun() {},
    playAgain() {},
    tick(dt) {
      if (over) return
      if ((silent += Math.min(dt, MAX_STEP)) > SILENCE) return end()
      link.send({ t: 'move', seq: ++seq, ...last } satisfies GuestMsg, true)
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

/** Ticks 20 times per second, even when the tab is in the background. Returns a stop function. */
export function startTicker(f: (dt: number) => void): () => void {
  const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50)'], { type: 'text/javascript' }))
  const worker = new Worker(url)
  let last = performance.now()
  worker.onmessage = () => {
    const now = performance.now()
    f((now - last) / 1000)
    last = now
  }
  return () => {
    worker.terminate()
    URL.revokeObjectURL(url)
  }
}
