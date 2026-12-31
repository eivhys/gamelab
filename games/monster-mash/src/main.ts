import { type Sound, createAudio } from './audio'
import { CFG, MONSTERS } from './game/config'
import { maxHp } from './game/upgrades'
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
    CFG.bossHp = CFG.bossHp.map((n) => n / 40)
    CFG.partHp = CFG.partHp.map((n) => n / 40)
    for (const m of Object.values(MONSTERS)) if (m.swarm) m.swarm.hp /= 40
  }
  const audio = createAudio()
  const transport = local ? localTransport(Number(params.get('lag')) || 0) : peerTransport()
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
  const look = loadLook(Math.random)
  const invited = location.hash.slice(1)
  const code = invited || newRoomCode()
  // The host's address bar holds the room code too, so this tab remembers that the room is its own. Reloading reopens it.
  const HOSTING = 'monster-mash-hosting'
  const mine = sessionStorage.getItem(HOSTING) === code
  const joining = invited && !mine

  const newRoom = () => location.assign(location.pathname + location.search)
  const ui = createUi(root, {
    look(l) {
      saveLook(l)
      session.send({ t: 'look', look: l })
    },
    start: () => session.startRun(),
    playAgain: () => session.playAgain(),
    claim: (item) => session.send({ t: 'claim', item }),
    upgrade: (upgrade) => session.send({ t: 'upgrade', upgrade }),
    ready: (ready) => session.send({ t: 'ready', ready }),
    newRoom,
    toggleMute: () => (audio.muted = !audio.muted),
  }, look, reducedMotion)
  addEventListener('hashchange', () => location.reload())

  ui.message(joining ? 'Joining the room…' : 'Opening a room…')
  let session: Awaited<ReturnType<typeof hostSession>>
  try {
    if (joining && !/^[a-z2-9]{10}$/.test(code)) throw { why: 'not-found' }
    session = joining ? await joinSession(transport, code, look) : await hostSession(transport, code, look, Math.random).catch((e) => {
      // A duplicated tab also remembers the room, but the first tab still runs it.
      if (mine) return joinSession(transport, code, look)
      throw e
    })
    if (session.isHost) {
      sessionStorage.setItem(HOSTING, code)
      history.replaceState(null, '', `#${code}`)
    }
  } catch (e) {
    transport.close()
    const why = (e as { why?: Problem }).why
    if (!why) console.error(e)
    return ui.error(why ?? 'failed')
  }
  addEventListener('pagehide', () => session.leave())
  // Going back from the arcade can restore this page as it was, but its room is gone.
  addEventListener('pageshow', (e) => e.persisted && location.reload())

  const seconds = () => performance.now() / 1000
  const scene = createScene(canvas, reducedMotion, (s) => audio.play(s))
  const me = createLocalPlayer(session)
  const input = bindInput(canvas, scene.groundAt)
  const link = `${location.origin}${location.pathname}${location.search}#${code}`
  let over = false
  // Lets automated tests see and drive the game.
  if (local) Object.assign(window, { cursed: { session, scene, me } })

  const sounds: Partial<Record<string, Sound>> = { attack: 'warn', hit: 'hit', break: 'break', fall: 'fall', revive: 'revive', swing: 'swing', heal: 'heal' }
  me.onSwing = (weapon, cursed) => {
    scene.mySwing(session.myId, weapon, { at: me.pos, aim: me.aim }, seconds(), cursed)
    audio.play(weapon === 'bell' ? 'toll' : 'swing')
  }
  session.onEvents((list) => {
    const now = seconds()
    for (const e of list) {
      // Your own swings already showed when you made them.
      if (e.e === 'swing' && e.by === session.myId) continue
      scene.event(e, now)
      if (e.e === 'hit') {
        const kind = e.wound === 'burst' ? 'burst' : e.resisted || e.wound === 'tough' ? 'resisted' : e.wound ? 'wound' : e.strong ? 'strong' : ''
        ui.pop(String(Math.round(e.amount * (e.strong ? CFG.partBonus : 1))), scene.impactOnScreen(e.by, e.part), kind)
      }
      if (e.e === 'heal') {
        const { players } = session.game()
        const hurt = e.ids.filter((id) => players[id] && players[id].hp < maxHp(players[id]))
        for (const id of hurt) ui.pop(`+${Math.round(e.amount)}`, scene.screenPos(id), 'heal')
      }
      if (e.e === 'risk' && e.id === session.myId && me.recharge(e.cut, now)) {
        ui.pop(e.kind === 'dodge' ? `Close call -${e.cut} s` : `-${e.cut} s`, scene.screenPos(e.id), e.kind === 'dodge' ? 'dodge' : 'risk')
        if (e.kind === 'dodge') audio.play('risk')
      }
      const sound = e.e === 'hit' && e.strong ? 'heavy' : sounds[e.e]
      if (sound) audio.play(sound)
      if (e.e === 'attack' || e.e === 'bite') me.onAttack(e.attack, now)
      if (e.e === 'bite') audio.play('snap')
      if (e.e === 'mobhit') {
        ui.pop(String(Math.round(e.amount)), scene.toScreen(e.pos, 1.2), '')
        audio.play(e.killed ? 'crunch' : 'hit')
        if (e.killed || e.pulled) me.onKill(e.id)
      }
      if (e.e === 'recharge' && e.id === session.myId) {
        me.quicken(e.item, e.cut)
        ui.pop(`-${e.cut.toFixed(1)} s`, scene.screenPos(e.id), 'risk')
      }
      if (e.e === 'block') {
        audio.play('block')
        if (e.id === session.myId) ui.pop(`Bash +${Math.round(e.charge * CFG.cursedLoot.bash * 100)}%`, scene.screenPos(e.id), 'strong')
      }
      if (e.e === 'heart') {
        audio.play('revive')
        ui.pop('Saved by the heart!', scene.screenPos(e.id), 'burst')
      }
      if (e.e === 'stun') {
        audio.play(e.kind === 'down' ? 'heavy' : 'stun')
        ui.pop(e.kind === 'down' ? 'Knocked down' : 'Stunned', scene.screenPos(e.id), 'resisted')
        if (e.id === session.myId) me.onStun(e.kind, e.from, now)
      }
      if (e.e === 'pull') {
        audio.play('toll')
        me.onPull(e.to, now)
      }
      if (e.e === 'rescue') {
        audio.play('risk')
        ui.pop('Rescued!', scene.screenPos(e.id), 'heal')
        if (e.id === session.myId) me.onRescue()
      }
      if (e.e === 'swing' && e.weapon === 'bell') audio.play('toll')
      if (e.e === 'burn') {
        audio.play('burn')
        ui.pop(`-${e.amount}`, scene.screenPos(e.id), 'resisted')
      }
      if (e.e === 'topple' && e.tree) {
        audio.play('break')
        ui.pop('Crash!', scene.toScreen(e.tree, 2.5), 'burst')
      }
      if (e.e === 'enrage') ui.pop('Enraged!', scene.toScreen(session.game().boss.pos, 3), 'burst')
      if (e.e === 'calm') {
        audio.play('risk')
        ui.pop('Calmed down', scene.toScreen(session.game().boss.pos, 3), 'dodge')
      }
      if (e.e === 'topple' || e.e === 'collapse') me.onTopple()
      if (e.e === 'collapse') ui.pop('The ground breaks!', scene.toScreen(session.game().boss.pos, 3), 'burst')
      if (e.e === 'glow') audio.play('heal')
      if (e.e === 'wound') {
        audio.play(e.state === 'burst' ? 'burst' : 'tear')
        if (e.state === 'open') ui.pop('Wound!', scene.impactOnScreen(e.by, e.part), 'burst')
      }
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
    const inFight = game.phase === 'fight'
    scene.draw(game, session.myId, self && inFight && !self.statue ? me : null, now)
    ui.show({ game, myId: session.myId, isHost: session.isHost, link, me, now, tagAt: (id) => scene.screenPos(id) })
    requestAnimationFrame(frame)
  }
  frame()
}

const which = params.get('preview')
if (which !== null && import.meta.env.DEV) preview(canvas, which || 'fight')
else void play()
