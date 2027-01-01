import { expect, test } from 'vitest'
import type { GameEvent } from '../src/game/types'
import { VERSION } from '../src/net/protocol'
import { hostSession, joinSession, newRoomCode } from '../src/net/session'
import { PEER_OPTIONS, type Link, type Transport } from '../src/net/transport'

const look = (name: string, hat = 0) => ({ name, hat, outfit: 0, weapon: 0 })
const rng = () => 0.5

/** Two linked ends that deliver JSON copies immediately. */
function pair(id: string): [Link, Link] {
  type State = { msg: ((m: unknown) => void)[]; close: (() => void)[]; open: boolean; peer: State }
  const end = (linkId: string) => {
    const state = { msg: [], close: [], open: true } as unknown as State
    const link: Link = {
      id: linkId,
      send: (m) => { if (state.open) for (const f of state.peer.msg) f(JSON.parse(JSON.stringify(m))) },
      onMessage: (f) => void state.msg.push(f),
      onClose: (f) => void state.close.push(f),
      close: () => {
        if (!state.open) return
        state.open = state.peer.open = false
        for (const f of [...state.close, ...state.peer.close]) f()
      },
    }
    return { state, link }
  }
  const a = end(id)
  const b = end('host')
  a.state.peer = b.state
  b.state.peer = a.state
  return [a.link, b.link]
}
function memory() {
  let accept: (l: Link) => void = () => {}
  let n = 0
  const raw: Link[] = []
  const transport: Transport = {
    host: async (_code, onLink) => void (accept = onLink),
    join: async () => {
      const [hostEnd, guestEnd] = pair(`g${++n}`)
      raw.push(guestEnd)
      accept(hostEnd)
      return guestEnd
    },
    close: () => {},
  }
  return { transport, raw }
}
async function room(guests: number) {
  const net = memory()
  const host = await hostSession(net.transport, 'code', look('Host'), rng)
  const joined = []
  for (let i = 0; i < guests; i++) joined.push(await joinSession(net.transport, 'code', look(`G${i + 1}`, i + 1)))
  return { ...net, host, guests: joined }
}
const names = (g: { players: Record<string, { look: { name: string } }> }) => Object.values(g.players).map((p) => p.look.name)

test('guest look appears in host and guest state', async () => {
  const { host, guests } = await room(1)
  host.tick(0.05)
  expect(names(host.game())).toEqual(['Host', 'G1'])
  expect(guests[0].game().players[guests[0].myId].look).toEqual(look('G1', 1))
})

test('look changes in the lobby and locks after the start', async () => {
  const { host, guests } = await room(1)
  guests[0].send({ t: 'look', look: look('New', 3) })
  expect(names(host.game())).toContain('New')
  host.startRun()
  guests[0].send({ t: 'look', look: look('Late') })
  expect(names(host.game())).toContain('New')
})

test('fifth player is refused with full', async () => {
  const { transport } = await room(3)
  await expect(joinSession(transport, 'code', look('Fifth'))).rejects.toEqual({ why: 'full' })
})

test('joining after the start is refused with started', async () => {
  const { transport, host } = await room(1)
  host.startRun()
  await expect(joinSession(transport, 'code', look('Late'))).rejects.toEqual({ why: 'started' })
})

test('reloading mid-run removes the old character', async () => {
  const { transport, host, guests } = await room(1)
  host.startRun()
  guests[0].leave()
  expect(names(host.game())).toEqual(['Host'])
  await expect(joinSession(transport, 'code', look('G1'))).rejects.toEqual({ why: 'started' })
})

test('another version is refused', async () => {
  const { transport, host } = await room(0)
  const link = await transport.join('code')
  const got: unknown[] = []
  link.onMessage((m) => got.push(m))
  link.send({ t: 'hello', v: 999, look: look('Old') })
  expect(got).toContainEqual({ t: 'refuse', why: 'version' })
  expect(names(host.game())).toEqual(['Host'])
})

test('guest silent for 5 s is removed', async () => {
  const { host, guests } = await room(2)
  for (let t = 0; t < 5.2; t += 0.1) {
    guests[0].tick(0.1)
    host.tick(0.1)
  }
  expect(names(host.game())).toEqual(['Host', 'G1'])
})

test('host silent for 5 s ends with host-left', async () => {
  const { guests } = await room(1)
  const ends: string[] = []
  guests[0].onEnd((why) => ends.push(why))
  for (let t = 0; t < 6; t += 0.1) guests[0].tick(0.1)
  expect(ends).toEqual(['host-left'])
})

test('host leaving ends guests once', async () => {
  const { host, guests } = await room(1)
  const ends: string[] = []
  guests[0].onEnd((why) => ends.push(why))
  host.leave()
  expect(ends).toEqual(['host-left'])
})

test('leaving on purpose does not report host-left', async () => {
  const { guests } = await room(1)
  const ends: string[] = []
  guests[0].onEnd((why) => ends.push(why))
  guests[0].leave()
  expect(ends).toEqual([])
})

test('older moves are ignored', async () => {
  const { host, guests, raw } = await room(1)
  host.startRun()
  const move = (seq: number, x: number) => raw[0].send({ t: 'move', seq, phase: 'fight', pos: { x, z: 0 }, aim: 0, blocking: false })
  move(500, 3)
  move(499, 9)
  expect(host.game().players[guests[0].myId].pos.x).toBe(3)
})

test('a move from an earlier phase is ignored', async () => {
  const { host, guests } = await room(1)
  guests[0].move({ x: 0, z: 0 }, 0, false)
  host.startRun()
  guests[0].tick(0.05)
  expect(host.game().players[guests[0].myId].pos.z).toBe(6)
})

test('garbage from a guest changes nothing and does not throw', async () => {
  const { host, raw } = await room(1)
  host.startRun()
  const before = JSON.stringify(host.game())
  for (const m of [null, 'x', { t: 'hit' }, { t: 'startRun' }, { t: 'hello', v: VERSION, look: look('Again') }]) raw[0].send(m)
  expect(JSON.stringify(host.game())).toBe(before)
})

test('only the host can start', async () => {
  const { host, guests } = await room(1)
  guests[0].startRun()
  expect(host.game().phase).toBe('lobby')
  host.startRun()
  host.tick(0.05)
  expect(guests[0].game().phase).toBe('fight')
})

test('events reach host and guests', async () => {
  const { host, guests } = await room(1)
  const seen: GameEvent[][] = [[], []]
  host.onEvents((l) => seen[0].push(...l))
  guests[0].onEvents((l) => seen[1].push(...l))
  host.startRun()
  expect(seen[0]).toEqual([{ e: 'phase', phase: 'fight' }])
  expect(seen[1]).toEqual(seen[0])
})

test('room codes are long and vary', () => {
  expect(newRoomCode()).toMatch(/^[a-z2-9]{10}$/)
  expect(newRoomCode()).not.toBe(newRoomCode())
})

test('playing again starts guests at the start line, not where they fell', async () => {
  const { host, guests } = await room(1)
  const [guest] = guests
  host.startRun()
  host.tick(0.05)
  guest.move({ x: 7, z: -7 }, 0, false)
  guest.tick(0.05)
  const g = host.game()
  expect(g.players[guest.myId].pos).toEqual({ x: 7, z: -7 })
  for (const p of Object.values(g.players)) p.statue = true
  host.tick(0.05)
  expect(guest.game().phase).toBe('result')
  host.playAgain()
  host.tick(0.05)
  host.startRun()
  guest.tick(0.05)
  expect(host.game().players[guest.myId].pos.z).toBe(6)
})

test('guests get the game, but not the list the host checks hits against', async () => {
  const { host, guests } = await room(1)
  host.startRun()
  const attack = { id: 7, kind: 'slam' as const, zone: { shape: 'circle' as const, at: { x: 0, z: 0 }, r: 1 }, windup: 9, damage: 1 }
  host.game().boss.recent = [attack]
  host.game().boss.nextAttackAt = Infinity
  host.tick(0.05)
  expect(guests[0].game().stage).toBe(0)
  expect(guests[0].game().boss.recent).toEqual([])
  expect(host.game().boss.recent).toEqual([attack])
})

test('ICE config keeps a TURN relay, because PeerJS drops its defaults when config is set', () => {
  const servers: RTCIceServer[] = PEER_OPTIONS.config?.iceServers ?? []
  const urls = servers.flatMap((s) => s.urls).flat()
  expect(urls.some((u) => String(u).startsWith('turn:'))).toBe(true)
})

test('a dropped connection is tried again, but not forever', async () => {
  const { transport } = await room(0)
  let drops = 1
  const flaky: Transport = {
    ...transport,
    close() {},
    join: (code) => (drops-- > 0 ? Promise.reject({ why: 'failed' }) : transport.join(code)),
  }
  expect((await joinSession(flaky, 'code', look('G1'))).isHost).toBe(false)
  drops = Infinity
  await expect(joinSession(flaky, 'code', look('G1'))).rejects.toEqual({ why: 'failed' })
})
