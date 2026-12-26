import { CFG, STARTERS } from './game/config'
import { ahead, angleTo, clampToArena, dist, inZone, partAt, turn } from './game/geometry'
import { fighting } from './game/sim'
import type { Attack, Phase, Vec, Weapon } from './game/types'
import type { Session } from './net/session'

export type Input = { x: number; z: number; aim: Vec; attack: boolean; dodge: boolean; q: boolean; e: boolean }

/** Half-angle in front of the player that each weapon covers. */
const SPREAD = { cleaver: 1.2, hammer: 1.2, pan: 1.2, lantern: 1.2, shield: 1.2, whip: 1.8 }

/** Your own hunter: moves instantly on your screen and decides whether attacks hit you. */
export function createLocalPlayer(session: Session) {
  let phase: Phase | undefined
  let pending: { attack: Attack; lands: number }[] = []
  let dash: { angle: number; speed: number; until: number; lance: boolean; hit: boolean } | null = null
  let dodgeReady = 0
  let askedForLoot = 0
  let ready: Partial<Record<Weapon, number>> = {}
  let held: Input | undefined

  const me = {
    pos: { x: 0, z: 0 } as Vec,
    aim: 0,
    blocking: false,
    dodging: false,
    swungAt: -9,
    /** Seconds until a weapon can be used again. */
    cooldown: (w: Weapon, now: number) => Math.max(0, (ready[w] ?? 0) - now),

    /** Called right away for your own swings, so their effects don't wait for the host. */
    onSwing: (_: Weapon) => {},

    onAttack(attack: Attack, now: number) {
      pending.push({ attack, lands: now + attack.windup })
    },

    update(dt: number, now: number, input: Input) {
      const g = session.game()
      const self = g.players[session.myId]
      if (!self) return
      if (phase !== g.phase) {
        phase = g.phase
        me.pos = { ...self.pos }
        pending = []
        dash = null
        ready = {}
        me.blocking = false
      }
      const before = held
      held = input
      if (!fighting(g)) return
      if (self.statue) {
        dash = null
        pending = []
        me.blocking = me.dodging = false
        return
      }

      const boss = g.boss
      const pressed = (k: 'dodge' | 'q' | 'e') => input[k] && !before?.[k]
      const strike = (weapon: Weapon) => session.send({ t: 'hit', weapon, part: partAt(boss, me.pos, g.phase === 'rematch') })
      const announce = (weapon: Weapon) => {
        ready[weapon] = now + CFG.weapons[weapon].cooldown
        me.swungAt = now
        me.onSwing(weapon)
        session.send({ t: 'swing', weapon })
      }
      const swing = (weapon: keyof typeof SPREAD) => {
        announce(weapon)
        const inReach = dist(me.pos, boss.pos) <= CFG.weapons[weapon].reach
        if (inReach && Math.abs(turn(angleTo(me.pos, boss.pos), me.aim)) <= SPREAD[weapon]) strike(weapon)
      }

      if (dash && now >= dash.until - 1e-9) dash = null
      if (!dash) me.aim = angleTo(me.pos, input.aim)

      const starter = STARTERS[self.look.weapon]
      const wasBlocking = me.blocking
      const wantsBlock = (['q', 'e'] as const).some((k, slot) => input[k] && g.items[self.items[slot]]?.kind === 'shield')
      me.blocking = wantsBlock && me.cooldown('shield', now) === 0
      if (wasBlocking && !wantsBlock) swing('shield')
      ;(['q', 'e'] as const).forEach((k, slot) => {
        const kind = g.items[self.items[slot]]?.kind
        if (!kind) return
        if (kind === 'charm') {
          if (pressed(k)) session.send({ t: 'charm' })
        } else if (kind !== 'shield' && pressed(k) && me.cooldown(kind, now) === 0) {
          if (kind === 'whip') swing('whip')
          else {
            announce('lance')
            dash = { angle: me.aim, speed: CFG.lanceDash.distance / CFG.lanceDash.time, until: now + CFG.lanceDash.time, lance: true, hit: false }
          }
        }
      })
      if (input.attack && !me.blocking && !dash && me.cooldown(starter, now) === 0) swing(starter)
      if (pressed('dodge') && !dash && now >= dodgeReady) {
        const moving = input.x || input.z
        dash = {
          angle: moving ? Math.atan2(input.x, input.z) : me.aim,
          speed: CFG.dodge.distance / CFG.dodge.time,
          until: now + CFG.dodge.time,
          lance: false,
          hit: false,
        }
        dodgeReady = now + CFG.dodge.cooldown
      }
      me.dodging = !!dash && !dash.lance

      if (dash) {
        me.pos = ahead(me.pos, dash.angle, dash.speed * dt)
        if (dash.lance && !dash.hit && dist(me.pos, boss.pos) <= CFG.weapons.cleaver.reach) {
          dash.hit = true
          strike('lance')
        }
      } else {
        const length = Math.hypot(input.x, input.z)
        const speed = CFG.walk * (me.blocking ? 0.5 : 1) * dt
        if (length) me.pos = { x: me.pos.x + (input.x / length) * speed, z: me.pos.z + (input.z / length) * speed }
        const d = dist(me.pos, boss.pos)
        if (d < CFG.bossBody) me.pos = ahead(boss.pos, d ? angleTo(boss.pos, me.pos) : 0, CFG.bossBody)
      }
      me.pos = clampToArena(me.pos, CFG.arena)

      const sheltered = () =>
        me.blocking ||
        Object.values(g.players).some(
          (p) =>
            p.id !== session.myId && p.blocking && !p.statue &&
            dist(p.pos, me.pos) <= CFG.blockRadius && dist(p.pos, boss.pos) < dist(me.pos, boss.pos),
        )
      pending = pending.filter(({ attack, lands }) => {
        if (now < lands) return true
        if (inZone(me.pos, attack.zone) && !me.dodging && !sheltered()) session.send({ t: 'hurt', attack: attack.id })
        return false
      })

      if (self.items.length < CFG.maxItems && now >= askedForLoot) {
        const loot = Object.values(g.items).find((i) => i.pos && dist(i.pos, me.pos) <= CFG.pickupRadius)
        if (loot) {
          session.send({ t: 'pickup', item: loot.id })
          askedForLoot = now + 0.3
        }
      }
      session.move({ ...me.pos }, me.aim, me.blocking)
    },
  }
  return me
}
export type LocalPlayer = ReturnType<typeof createLocalPlayer>

export function bindInput(el: HTMLElement, groundAt: (x: number, y: number) => Vec) {
  const keys = new Set<string>()
  let mouse = { x: innerWidth / 2, y: innerHeight / 2 }
  let attack = false
  const stop = new AbortController()
  const on = <K extends keyof WindowEventMap>(target: EventTarget, type: K, f: (e: WindowEventMap[K]) => void) =>
    target.addEventListener(type, f as EventListener, { signal: stop.signal })
  // Text boxes and buttons keep their normal keyboard behavior.
  const busy = (e: Event) => e.target instanceof Element && !!e.target.closest('input, textarea, button, a')
  const release = () => {
    keys.clear()
    attack = false
  }

  on(window, 'keydown', (e) => {
    if (busy(e) || e.ctrlKey || e.metaKey || e.altKey) return
    keys.add(e.code)
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
  })
  on(window, 'keyup', (e) => void keys.delete(e.code))
  on(window, 'blur', release)
  on(window, 'pointermove', (e) => void (mouse = { x: e.clientX, y: e.clientY }))
  on(el, 'pointerdown', (e) => {
    if (e.button === 0) attack = true
  })
  on(window, 'pointerup', () => void (attack = false))

  const axis = (plus: string[], minus: string[]) => +plus.some((k) => keys.has(k)) - +minus.some((k) => keys.has(k))
  return {
    read: (): Input => ({
      x: axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']),
      z: axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']),
      aim: groundAt(mouse.x, mouse.y),
      attack,
      dodge: keys.has('Space'),
      q: keys.has('KeyQ'),
      e: keys.has('KeyE'),
    }),
    dispose: () => stop.abort(),
  }
}
