import { type Sound, createAudio } from './audio'
import { CFG } from './game/config'
import { loadLook, saveLook } from './look'
import { hostSession, joinSession, newRoomCode, startTicker } from './net/session'
import { localTransport, peerTransport } from './net/transport'
import { bindInput, createLocalPlayer } from './player'
import { preview } from './preview'
import { createScene } from './render/scene'
import { type Problem, createUi } from './ui/ui'

const canvas = document.createElement('canvas')
const root = document.createElement('div')
document.body.append(canvas, root)
const params = new URLSearchParams(location.search)

async function play() {
  // ?local connects tabs of this browser without a network, for development and tests.
  const local = params.has('local')
  if (local && params.has('fast')) {
    CFG.bossHp = CFG.bossHp.map((n) => n / 20)
    CFG.partHp = CFG.partHp.map((n) => n / 20)
  }
  const audio = createAudio()
  const transport = local ? localTransport(Number(params.get('lag')) || 0) : peerTransport()
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
  const look = loadLook(Math.random)
  const joining = location.hash.slice(1)
  const code = joining || newRoomCode()

  const newRoom = () => location.assign(location.pathname + location.search)
  const ui = createUi(root, {
    look(l) {
      saveLook(l)
      session.send({ t: 'look', look: l })
    },
    start: () => session.startRun(),
    playAgain: () => session.playAgain(),
    claim: (item) => session.send({ t: 'claim', item }),
    ready: (ready) => session.send({ t: 'ready', ready }),
    newRoom,
    toggleMute: () => (audio.muted = !audio.muted),
  }, look, reducedMotion)
  addEventListener('hashchange', () => location.reload())

  ui.message(joining ? 'Joining the room…' : 'Opening a room…')
  let session: Awaited<ReturnType<typeof hostSession>>
  try {
    if (joining && !/^[a-z2-9]{10}$/.test(joining)) throw { why: 'not-found' }
    session = joining ? await joinSession(transport, code, look) : await hostSession(transport, code, look, Math.random)
  } catch (e) {
    transport.close()
    const why = (e as { why?: Problem }).why
    if (!why) console.error(e)
    return ui.error(why ?? 'failed')
  }
  addEventListener('pagehide', () => session.leave())

  const seconds = () => performance.now() / 1000
  const scene = createScene(canvas, reducedMotion)
  const me = createLocalPlayer(session)
  const input = bindInput(canvas, scene.groundAt)
  const link = `${location.origin}${location.pathname}${location.search}#${code}`
  let over = false
  // Lets automated tests see and drive the game.
  if (local) Object.assign(window, { cursed: { session, scene, me } })

  const sounds: Partial<Record<string, Sound>> = { attack: 'warn', hit: 'hit', break: 'break', fall: 'fall', revive: 'revive' }
  session.onEvents((list) => {
    const now = seconds()
    for (const e of list) {
      scene.event(e, now)
      const sound = sounds[e.e]
      if (sound) audio.play(sound)
      if (e.e === 'attack') me.onAttack(e.attack, now)
    }
  })

  let last = seconds()
  const advance = () => {
    const now = seconds()
    me.update(Math.min(0.1, now - last), now, input.read())
    last = now
    return now
  }
  const stopTicker = startTicker((dt) => {
    // Hidden tabs don't draw, but their hunter still takes hits.
    if (document.hidden) advance()
    session.tick(dt)
  })
  session.onEnd((why) => {
    over = true
    stopTicker()
    input.dispose()
    ui.error(why)
  })

  const frame = () => {
    if (over) return
    const now = advance()
    const game = session.game()
    const self = game.players[session.myId]
    const inFight = game.phase === 'fight' || game.phase === 'rematch'
    scene.draw(game, session.myId, self && inFight && !self.statue ? me : null, now)
    ui.show({ game, myId: session.myId, isHost: session.isHost, link, me, now, tagAt: (id) => scene.screenPos(id) })
    requestAnimationFrame(frame)
  }
  frame()
}

const which = params.get('preview')
if (which !== null && import.meta.env.DEV) preview(canvas, which || 'fight')
else void play()
