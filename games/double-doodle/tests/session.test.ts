import { expect, test } from 'vitest'
import { type Op, type Stroke, applyOp, toOps } from '../src/drawing'
import { parseGuestMsg } from '../src/protocol'
import { type Session, hostSession, joinSession } from '../src/session'
import { PEER_OPTIONS, type Link, type Transport } from '../src/transport'

/** Connects sessions in memory, with JSON copies as on a real connection. */
function memory() {
  let accept: (l: Link) => void = () => {}
  let n = 0
  const raw: Link[] = []
  const heard: string[][] = []
  const end = (id: string) => ({ id, msg: [] as ((m: unknown) => void)[], close: [] as (() => void)[] })
  const transport: Transport = {
    host: async (_c, f) => void (accept = f),
    join: async () => {
      const a = end(`g${n++}`)
      const b = end('host')
      const log: string[] = []
      heard.push(log)
      let open = true
      const link = (me: typeof a, peer: typeof a): Link => ({
        id: me.id,
        send(m) {
          const text = JSON.stringify(m)
          // PeerJS drops bigger ones.
          expect(text.length).toBeLessThan(16_000)
          if (peer === b) log.push(text)
          if (open) peer.msg.forEach((f) => f(JSON.parse(text)))
        },
        onMessage: (f) => void me.msg.push(f),
        onClose: (f) => void me.close.push(f),
        close() {
          if (!open) return
          open = false
          ;[...a.close, ...b.close].forEach((f) => f())
        },
      })
      accept(link(a, b))
      const guest = link(b, a)
      raw.push(guest)
      return guest
    },
    close() {},
  }
  return { transport, raw, heard }
}
async function room(n: number) {
  const net = memory()
  const host = await hostSession(net.transport, 'code', 'Host', Math.random)
  const all: Session[] = [host]
  while (all.length < n) all.push(await joinSession(net.transport, 'code', `P${all.length}`))
  return { ...net, host, all }
}
const ink = (...p: number[]): Op => ({ k: 'ink', first: true, c: 1, s: 1, p })
const by = (all: Session[], id: string) => all.find((s) => s.myId === id)!

test('16 players finish a game of duels, and a 17th is refused', async () => {
  const { host, all, transport, heard } = await room(16)
  await expect(joinSession(transport, 'code', 'P17')).rejects.toEqual({ why: 'full' })
  host.start()
  let duels = 0
  for (let i = 0; i < 100_000 && host.view().phase !== 'result'; i++) {
    const v = host.view()
    if (v.phase === 'pick') by(all, v.picker!).send({ t: 'pick', choice: 0 })
    else if (v.phase === 'draw') {
      duels++
      expect(v.artists).toHaveLength(2)
      const [a, b] = v.artists.map((id) => by(all, id))
      const guessers = all.filter((s) => s !== a && s !== b)
      const before = heard.map((h) => h.length)
      a.draw(ink(1, 2, 3, 4))
      b.draw(ink(5, 6))
      expect(b.drawing(a.myId)).toEqual([])
      for (const s of guessers) expect(s.drawing(a.myId)).toEqual([{ c: 1, s: 1, p: [1, 2, 3, 4] }])
      // Nobody hears the word before guessing it.
      const word = a.view().word
      expect(guessers[0].view().word).toContain('_')
      guessers.forEach((s) => s.isHost || expect(heard[all.indexOf(s) - 1].slice(before[all.indexOf(s) - 1]).join()).not.toContain(`"${word}"`))
      for (const s of guessers) {
        s.send({ t: 'guess', text: word })
        s.send({ t: 'credit', artist: a.myId })
      }
      expect(host.view().phase).toBe('reveal')
      expect(b.drawing(a.myId)).toHaveLength(1)
    } else host.tick(0.5)
  }
  expect(duels).toBe(16)
  for (const s of all) expect(s.view()).toMatchObject({ phase: 'result', players: host.view().players })
})

test('late players get the drawing so far, in small pieces', async () => {
  const { host, all, transport } = await room(2)
  host.start()
  by(all, host.view().picker!).send({ t: 'pick', choice: 1 })
  const artist = by(all, host.view().artists[0])
  const p = Array.from({ length: 400 }, () => 700)
  for (let i = 0; i < 20; i++) artist.draw({ k: 'ink', first: i === 0, c: 2, s: 0, p })
  const late = await joinSession(transport, 'code', 'Late')
  expect(late.drawing(artist.myId)).toEqual(artist.drawing(artist.myId))
  expect(late.drawing(artist.myId)[0].p).toHaveLength(8000)
})

test('only artists can draw, and only in the current turn', async () => {
  const { host, all, raw } = await room(3)
  host.start()
  by(all, host.view().picker!).send({ t: 'pick', choice: 0 })
  const { turn, artists } = host.view()
  all.slice(1).forEach((s, i) => {
    raw[i].send({ t: 'op', turn: turn - 1, op: ink(1, 1) })
    if (!artists.includes(s.myId)) raw[i].send({ t: 'op', turn, op: ink(1, 1) })
  })
  for (const s of all) expect(host.drawing(s.myId)).toEqual([])
})

test('silent guests are dropped, and guests notice a silent host', async () => {
  const { host, all } = await room(3)
  let ended = 0
  all[1].listen({ change() {}, drawing() {}, feed() {}, end: () => ended++ })
  for (let i = 0; i < 40; i++) {
    host.tick(0.5)
    all[2].tick(0.5)
  }
  expect(host.view().players.map((p) => p.name)).toEqual(['Host', 'P2'])
  expect(ended).toBe(1)
  let gone = 0
  all[2].listen({ change() {}, drawing() {}, feed() {}, end: () => gone++ })
  for (let i = 0; i < 40; i++) all[2].tick(0.5)
  expect(gone).toBe(1)
})

test('bad messages are ignored', () => {
  const op = (o: object) => parseGuestMsg({ t: 'op', turn: 1, op: { ...ink(1, 2), ...o } })
  expect(op({})).not.toBeNull()
  for (const bad of [{ p: [1] }, { p: [] }, { p: [1001, 1] }, { p: [1, 751] }, { p: [0.5, 1] }, { p: ['1', 1] }, { p: Array(402).fill(1) }, { c: 9 }, { c: -1 }, { s: 3 }, { first: 1 }]) expect(op(bad)).toBeNull()
  for (const bad of [null, 1, [], {}, { t: 'pick', choice: 3 }, { t: 'guess', text: ' ' }, { t: 'guess' }]) expect(parseGuestMsg(bad)).toBeNull()
  expect(parseGuestMsg({ t: 'name', name: '\u202e<b>way too long a name</b>' })).toEqual({ t: 'name', name: '<b>way too lon' })
  expect(parseGuestMsg({ t: 'name', name: 7 })).toEqual({ t: 'name', name: 'Mystery artist' })
})

test('undo, clear, and undoing a clear', () => {
  const s: Stroke[] = []
  applyOp(s, ink(1, 1))
  applyOp(s, { ...ink(2, 2), first: false } as Op)
  expect(s).toEqual([{ c: 1, s: 1, p: [1, 1, 2, 2] }])
  applyOp(s, { k: 'clear' })
  expect(applyOp(s, { k: 'clear' })).toBe(false)
  applyOp(s, ink(3, 3))
  const copy: Stroke[] = []
  toOps(s).forEach((op) => applyOp(copy, op))
  expect(copy).toEqual(s)
  applyOp(s, { k: 'undo' })
  applyOp(s, { k: 'undo' })
  expect(s).toHaveLength(1)
  let n = 0
  while (applyOp(s, ink(...Array(400).fill(5)))) n++
  expect(n).toBeLessThan(200)
})

test('ICE config keeps a TURN relay, because PeerJS drops its defaults when config is set', () => {
  const servers: RTCIceServer[] = PEER_OPTIONS.config?.iceServers ?? []
  const urls = servers.flatMap((s) => s.urls).flat()
  expect(urls.some((u) => String(u).startsWith('turn:'))).toBe(true)
})

test('a dropped connection is tried again, but not forever', async () => {
  const { transport } = await room(1)
  let drops = 1
  const flaky: Transport = {
    ...transport,
    close() {},
    join: (code) => (drops-- > 0 ? Promise.reject({ why: 'failed' }) : transport.join(code)),
  }
  expect((await joinSession(flaky, 'code', 'P1')).isHost).toBe(false)
  drops = Infinity
  await expect(joinSession(flaky, 'code', 'P1')).rejects.toEqual({ why: 'failed' })
})
