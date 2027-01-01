import { Peer, type DataConnection, type PeerOptions } from 'peerjs'

/** One connection between a guest and the host. `fast` messages can get lost or arrive out of order. */
export interface Link {
  id: string
  send(m: unknown, fast?: boolean): void
  onMessage(f: (m: unknown) => void): void
  onClose(f: () => void): void
  close(): void
}
export type JoinError = 'not-found' | 'failed'
export interface Transport {
  host(code: string, onLink: (l: Link) => void): Promise<void>
  /** Rejects with { why: JoinError }. */
  join(code: string): Promise<Link>
  close(): void
}

/**
 * PeerJS replaces its whole ICE config when `config` is set, so STUN and TURN both have to be listed.
 * Without TURN, two players who cannot reach each other directly never finish joining.
 */
export const PEER_OPTIONS: PeerOptions = {
  config: {
    iceServers: [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
      { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
    ],
    sdpSemantics: 'unified-plan',
  },
}
const JOIN_TIMEOUT = 12_000
const TRIES = 3

/** The broker and the network drop a message now and then, so a failed connection gets a fresh start before the player sees an error. */
export async function retry<T>(transport: Transport, connect: () => Promise<T>): Promise<T> {
  for (let tried = 1; ; tried++) {
    try {
      return await connect()
    } catch (e) {
      if ((e as { why?: string }).why !== 'failed' || tried === TRIES) throw e
      transport.close()
      await new Promise((r) => setTimeout(r, tried * 1000))
    }
  }
}

function peerLink(conn: DataConnection): Link {
  const listeners: ((m: unknown) => void)[] = []
  const emit = (m: unknown) => listeners.forEach((f) => f(m))
  // PeerJS only offers reliable delivery, so positions use an extra channel on the same connection.
  const pc = conn.peerConnection
  const fast = pc?.createDataChannel('fast', { negotiated: true, id: 100, ordered: false, maxRetransmits: 0 })
  if (fast) {
    fast.onmessage = (e) => {
      try {
        emit(JSON.parse(e.data))
      } catch {
        // Not JSON, so not from this game.
      }
    }
  }
  conn.on('data', emit)
  return {
    id: conn.connectionId,
    send(m, isFast) {
      if (isFast && fast?.readyState === 'open') fast.send(JSON.stringify(m))
      else if (conn.open) void conn.send(m)
    },
    onMessage: (f) => void listeners.push(f),
    onClose: (f) => void conn.on('close', f),
    close: () => conn.close(),
  }
}

export function peerTransport(): Transport {
  let peer: Peer | undefined
  const peerId = (code: string) => `cursedcart-${code}`
  return {
    host: (code, onLink) =>
      new Promise((resolve, reject) => {
        const p = (peer = new Peer(peerId(code), PEER_OPTIONS))
        let opened = false
        const timer = setTimeout(() => {
          if (!opened) reject({ why: 'failed' })
        }, JOIN_TIMEOUT)
        p.on('open', () => {
          opened = true
          clearTimeout(timer)
          resolve()
        })
        p.on('error', () => {
          if (opened) return
          clearTimeout(timer)
          reject({ why: 'failed' })
        })
        // Losing the broker doesn't affect connected players, but new ones need it.
        p.on('disconnected', () => setTimeout(() => !p.destroyed && p.disconnected && p.reconnect(), 2000))
        p.on('connection', (conn) => conn.on('open', () => onLink(peerLink(conn))))
      }),
    join: (code) =>
      new Promise((resolve, reject) => {
        const p = (peer = new Peer(PEER_OPTIONS))
        let settled = false
        const fail = (why: JoinError) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          reject({ why })
        }
        const timer = setTimeout(() => fail('failed'), JOIN_TIMEOUT)
        p.on('error', (e) => fail(e.type === 'peer-unavailable' ? 'not-found' : 'failed'))
        p.on('open', () => {
          const conn = p.connect(peerId(code), { reliable: true, serialization: 'json' })
          if (!conn) return fail('failed')
          conn.on('error', () => fail('failed'))
          conn.on('open', () => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            resolve(peerLink(conn))
          })
        })
      }),
    close: () => peer?.destroy(),
  }
}

type Packet = { from: string; to: string; kind: 'open' | 'accept' | 'msg' | 'close'; m?: unknown }

/** Connects tabs of one browser without a network. For development and automated tests. */
export function localTransport(lagMs = 0): Transport {
  let channel: BroadcastChannel | undefined
  const me = crypto.randomUUID()
  const links = new Map<string, { message: ((m: unknown) => void)[]; close: (() => void)[] }>()
  const post = (p: Packet) => setTimeout(() => channel?.postMessage(p), lagMs)
  function link(other: string): Link {
    const l = { message: [] as ((m: unknown) => void)[], close: [] as (() => void)[] }
    links.set(other, l)
    return {
      id: other,
      send: (m) => void post({ from: me, to: other, kind: 'msg', m: structuredClone(m) }),
      onMessage: (f) => void l.message.push(f),
      onClose: (f) => void l.close.push(f),
      close() {
        // Sent immediately, because a closing tab doesn't run timers.
        if (links.delete(other)) channel?.postMessage({ from: me, to: other, kind: 'close' } satisfies Packet)
      },
    }
  }
  function receive(p: Packet) {
    const l = links.get(p.from)
    if (p.kind === 'msg') l?.message.forEach((f) => f(p.m))
    if (p.kind === 'close' && links.delete(p.from)) l?.close.forEach((f) => f())
  }
  return {
    async host(code, onLink) {
      channel = new BroadcastChannel(`cursedcart-${code}`)
      channel.onmessage = ({ data: p }: MessageEvent<Packet>) => {
        if (p.to === 'host' && p.kind === 'open') {
          onLink(link(p.from))
          post({ from: me, to: p.from, kind: 'accept' })
        } else if (p.to === me) receive(p)
      }
    },
    join: (code) =>
      new Promise((resolve, reject) => {
        channel = new BroadcastChannel(`cursedcart-${code}`)
        const timer = setTimeout(() => reject({ why: 'not-found' }), 1500 + lagMs * 2)
        channel.onmessage = ({ data: p }: MessageEvent<Packet>) => {
          if (p.to !== me) return
          if (p.kind === 'accept') {
            clearTimeout(timer)
            resolve(link(p.from))
          } else receive(p)
        }
        post({ from: me, to: 'host', kind: 'open' })
      }),
    close() {
      const c = channel
      channel = undefined
      c?.close()
    },
  }
}
