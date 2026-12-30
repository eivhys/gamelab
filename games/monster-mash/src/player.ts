import { CFG, STARTERS } from './game/config'
import { ahead, angleTo, autoAim, clampToArena, dist, inZone, mobsInReach, struck } from './game/geometry'
import { slotFor } from './game/loot'
import { fighting, reachOf } from './game/sim'
import { arenaOf, clearOfTrees, covered } from './game/terrain'
import type { Attack, AttackKind, Item, Phase, Vec, Weapon } from './game/types'
import { cooldownOf, dodgeCooldown, walkSpeed } from './game/upgrades'
import type { Session } from './net/session'

/** Without an aim, the player aims at whatever is closest. */
export type Input = { x: number; z: number; aim: Vec | null; attack: boolean; dodge: boolean; q: boolean; e: boolean; /** Which held item to swap for the loot on the ground. */ swap?: number | null }

/** How far the thumb stick's knob travels, in pixels. */
const STICK = 46

/** Half-angle in front of the player that each weapon covers. */
const SPREAD = { longsword: 1.2, hammer: 1.2, flail: 1.2, lantern: 1.2, shield: 1.2, whip: 1.8, fan: Math.PI, cage: Math.PI, chain: 0.6, grave: 1.2, bell: Math.PI, bow: 0.3, hooves: Math.PI, claws: Math.PI, plate: 0.5 }
/** Boulders stop these. */
const BLOCKED: AttackKind[] = ['roar', 'shriek', 'volley']

/** Your own hunter: moves instantly on your screen and decides whether attacks hit you. */
export function createLocalPlayer(session: Session) {
  let phase: Phase | undefined
  /** `loud` is whether you did anything since a sonar's warning appeared. */
  let pending: { attack: Attack; lands: number; inside: number; loud?: boolean }[] = []
  let dash: { angle: number; speed: number; until: number; lance: string | null; weapon?: 'lance' | 'beak' | 'hooves' | 'claws'; hit: boolean; from: Vec } | null = null
  let dodgeReady = 0
  let askedForLoot = 0
  /** When each item (by id) or starting weapon (by name) can be used again. */
  let ready: Record<string, number> = {}
  /** The shield item that's raised, if any. */
  let raised: string | undefined
  /** The bow item that's being drawn, if any. */
  let drawn: { id: string; since: number } | null = null
  let held: Input | undefined
  let stun: { until: number; slideUntil: number; angle: number } | null = null
  /** A magnet that's dragging you toward it. */
  let pull: { to: Vec; until: number } | null = null

  const me = {
    pos: { x: 0, z: 0 } as Vec,
    aim: 0,
    blocking: false,
    dodging: false,
    /** How far the bow is drawn, from 0 to 1. */
    draw: 0,
    /** Loot on the ground that full hands could swap for. */
    offer: null as string | null,
    swungAt: -9,
    /** Seconds until an item (by id) or starting weapon (by name) can be used again. */
    cooldown: (key: string, now: number) => Math.max(0, (ready[key] ?? 0) - now),
    /** Takes time off every item's cooldown. Returns whether any was still recharging. */
    recharge(cut: number, now: number): boolean {
      const cooling = (session.game().players[session.myId]?.items ?? []).filter((id) => me.cooldown(id, now) > 0)
      for (const id of cooling) ready[id] -= cut
      return cooling.length > 0
    },

    /** Called right away for your own swings, so their effects don't wait for the host. */
    /** A perk recharged one item. */
    quicken(item: string, cut: number) {
      if (ready[item]) ready[item] -= cut
    },
    onSwing: (_: Weapon, _cursed: boolean) => {},

    onAttack(attack: Attack, now: number) {
      pending.push({ attack, lands: now + attack.windup, inside: -9 })
    },

    /** The boss fell over, so nothing it started will land. */
    onTopple() {
      pending = pending.filter((p) => p.attack.kind === 'bite')
    },

    onStun(kind: 'roar' | 'down', from: Vec, now: number) {
      stun = { until: now + CFG.stun[kind], slideUntil: kind === 'down' ? now + CFG.stun.pushTime : 0, angle: angleTo(from, me.pos) }
      dash = drawn = null
      raised = undefined
      me.draw = 0
      me.blocking = me.dodging = false
    },

    /** A magnet drags you toward it. Walking still works, and a dodge resists it. */
    onPull(to: Vec, now: number) {
      pull = { to, until: now + CFG.magnet.time }
    },
    /** A teammate snapped you out of it. */
    onRescue() {
      stun = null
    },

    onKill(mob: string) {
      pending = pending.filter((p) => p.attack.mob !== mob)
    },

    update(dt: number, now: number, input: Input) {
      const g = session.game()
      const self = g.players[session.myId]
      if (!self) return
      me.offer = null
      if (phase !== g.phase) {
        phase = g.phase
        me.pos = { ...self.pos }
        pending = []
        dash = drawn = null
        me.draw = 0
        ready = {}
        raised = undefined
        me.blocking = false
        stun = pull = null
      }
      if (stun && (now >= stun.until || self.statue)) stun = null
      // Keys held through a stun count again when it ends.
      if (stun || (g.caveAt !== null && g.time < g.caveAt)) input = { ...input, x: 0, z: 0, attack: false, dodge: false, q: false, e: false, swap: null }
      const before = held
      held = input
      if (!fighting(g)) return
      if (self.statue) {
        dash = drawn = null
        me.draw = 0
        pending = []
        raised = undefined
        me.blocking = me.dodging = false
        return
      }

      const boss = g.boss
      const down = g.time < boss.toppledUntil
      const pressed = (k: 'dodge' | 'q' | 'e') => input[k] && !before?.[k]
      /** Hits whatever is in reach. */
      const strike = (weapon: Weapon, spread: number, item?: string, draw?: number) => {
        const reach = reachOf(weapon, g.items[item ?? '']?.cursed)
        const part = struck(boss, me.pos, me.aim, reach, spread, down)
        const mobs = mobsInReach(g, me.pos, me.aim, reach, spread).slice(0, CFG.weapons[weapon].crowd)
        if (part || mobs.length) session.send({ t: 'hit', weapon, part, ...(mobs.length && { mobs }), ...(item && { item }), ...(draw !== undefined && { draw }) })
      }
      /** The dash stabs the boss on contact, in any direction, and every crustling along the way. */
      const lance = (d: NonNullable<typeof dash>, ending: boolean) => {
        const part = struck(boss, me.pos, me.aim, CFG.weapons.hammer.reach, Math.PI, down)
        if (!part && !ending) return
        const lane = { shape: 'lane', from: d.from, to: ahead(d.from, d.angle, CFG.lanceDash.distance), w: 2.4 } as const
        const mobs = Object.values(g.mobs).filter((m) => g.time >= m.emergesAt && inZone(m.pos, lane)).map((m) => m.id)
        d.hit = true
        if (part || mobs.length) session.send({ t: 'hit', weapon: d.weapon!, part, ...(mobs.length && { mobs }), item: d.lance! })
      }
      const announce = (weapon: Weapon, key: string) => {
        ready[key] = now + cooldownOf(self, weapon)
        me.swungAt = now
        me.onSwing(weapon, !!g.items[key]?.cursed)
        session.send({ t: 'swing', weapon, ...(key !== weapon && { item: key }) })
      }
      const swing = (weapon: keyof typeof SPREAD, key: string = weapon) => {
        announce(weapon, key)
        strike(weapon, SPREAD[weapon], key === weapon ? undefined : key)
      }

      if (dash && now >= dash.until - 1e-9) {
        if (dash.weapon === 'hooves' || dash.weapon === 'claws') strike(dash.weapon, SPREAD[dash.weapon], dash.lance!)
        else if (dash.lance && !dash.hit) lance(dash, true)
        dash = null
      }
      if (!dash && !stun) me.aim = angleTo(me.pos, input.aim ?? autoAim(boss, me.pos, Object.values(g.mobs).filter((m) => g.time >= m.emergesAt), down))

      const starter = STARTERS[self.look.weapon]
      const heldShields = (['q', 'e'] as const).flatMap((k, slot) => (input[k] && g.items[self.items[slot]]?.kind === 'shield' ? [self.items[slot]] : []))
      if (raised && !heldShields.includes(raised)) {
        // Letting go of a shield bashes with it, unless it's gone.
        if (self.items.includes(raised)) swing('shield', raised)
        raised = undefined
      }
      raised ??= heldShields.find((id) => me.cooldown(id, now) === 0)
      me.blocking = !!raised
      ;(['q', 'e'] as const).forEach((k, slot) => {
        const id = self.items[slot]
        const kind = g.items[id]?.kind
        if (!kind) return
        if (kind === 'heart') return
        if (kind === 'charm') {
          if (pressed(k)) session.send({ t: 'charm' })
        } else if (kind === 'bow') {
          if (input[k] && !drawn && !raised && me.cooldown(id, now) === 0) drawn = { id, since: now }
        } else if (kind === 'cloak' || kind === 'skull') {
          if (pressed(k) && me.cooldown(id, now) === 0) announce(kind, id)
        } else if (kind !== 'shield' && pressed(k) && me.cooldown(id, now) === 0) {
          if (kind !== 'lance' && kind !== 'beak' && kind !== 'hooves' && kind !== 'claws') swing(kind, id)
          else if (!dash) {
            announce(kind, id)
            const { distance, time } = kind === 'hooves' ? CFG.hooves : kind === 'claws' ? CFG.claws : CFG.lanceDash
            dash = { angle: me.aim, speed: distance / time, until: now + time, lance: id, weapon: kind, hit: false, from: me.pos }
          }
        }
      })
      if (drawn) {
        me.draw = Math.min(1, (now - drawn.since) / CFG.bow.draw)
        const key = (['q', 'e'] as const)[self.items.indexOf(drawn.id)]
        if (!key || !input[key]) {
          // Letting go shoots, unless the bow is gone.
          if (key) {
            announce('bow', drawn.id)
            strike('bow', SPREAD.bow, drawn.id, me.draw)
          }
          drawn = null
          me.draw = 0
        }
      }
      if (input.attack && !me.blocking && !drawn && !dash && me.cooldown(starter, now) === 0) swing(starter)
      if (pressed('dodge') && !dash && now >= dodgeReady) {
        const moving = input.x || input.z
        dash = {
          angle: moving ? Math.atan2(input.x, input.z) : me.aim,
          speed: CFG.dodge.distance / CFG.dodge.time,
          until: now + CFG.dodge.time,
          lance: null,
          hit: false,
          from: me.pos,
        }
        dodgeReady = now + dodgeCooldown(self)
      }
      // The gale beak and the claws carry you through attacks.
      me.dodging = !!dash && dash.weapon !== 'lance' && dash.weapon !== 'hooves'

      if (stun && now < stun.slideUntil) me.pos = ahead(me.pos, stun.angle, (CFG.stun.push / CFG.stun.pushTime) * dt)
      else if (dash) {
        me.pos = ahead(me.pos, dash.angle, dash.speed * dt)
        // Digging ends right below the boss.
        if (dash.weapon === 'claws' && boss.under === null && dist(me.pos, boss.pos) < 0.5) dash.speed = 0
        if (dash.lance && !dash.hit && dash.weapon !== 'hooves' && dash.weapon !== 'claws') lance(dash, false)
      } else {
        const length = Math.hypot(input.x, input.z)
        const speed = walkSpeed(self) * (me.blocking || drawn ? 0.5 : 1) * dt
        if (length) me.pos = { x: me.pos.x + (input.x / length) * speed, z: me.pos.z + (input.z / length) * speed }
        const d = dist(me.pos, boss.pos)
        if (d < CFG.bossBody && boss.under === null) me.pos = ahead(boss.pos, d ? angleTo(boss.pos, me.pos) : 0, CFG.bossBody)
      }
      if (pull && now < pull.until && !dash) me.pos = ahead(me.pos, angleTo(me.pos, pull.to), Math.min((CFG.magnet.pull / CFG.magnet.time) * dt, Math.max(0, dist(me.pos, pull.to) - CFG.bossBody)))
      // The hooves leap over trees, and the claws dig under them.
      if (dash?.weapon !== 'hooves' && dash?.weapon !== 'claws') me.pos = clearOfTrees(g, me.pos, CFG.hunterR)
      me.pos = clampToArena(me.pos, arenaOf(g))

      const sheltered = () =>
        me.blocking ||
        Object.values(g.players).some(
          (p) =>
            p.id !== session.myId && p.blocking && !p.statue &&
            dist(p.pos, me.pos) <= CFG.blockRadius && dist(p.pos, boss.pos) < dist(me.pos, boss.pos),
        )
      const loud = !!(input.x || input.z || input.attack || input.dodge || input.q || input.e || dash)
      pending = pending.filter((hit) => {
        const inside = inZone(me.pos, hit.attack.zone)
        if (inside) hit.inside = now
        // Its first moment is for stopping.
        if (hit.attack.kind === 'sonar' && now >= hit.lands - hit.attack.windup + CFG.attacks.sonar.grace) hit.loud ||= loud
        if (now < hit.lands) return true
        const { id } = hit.attack
        if (hit.attack.kind === 'sonar') {
          // It finds whoever made a sound, however they move when it arrives. Boulders and shields still stop it.
          if (inside && hit.loud && !sheltered() && !covered(g, me.pos)) session.send({ t: 'hurt', attack: id })
          return false
        }
        if (inside && !me.dodging) {
          if (!sheltered() && BLOCKED.includes(hit.attack.kind) && covered(g, me.pos)) return false
          if (!sheltered()) session.send({ t: 'hurt', attack: id })
          else if (raised && g.items[raised]?.cursed) session.send({ t: 'blocked', attack: id, item: raised })
        } else if (!stun && hit.attack.kind !== 'bite' && hit.attack.kind !== 'hail' && now - hit.inside <= CFG.risk.window) session.send({ t: 'closecall', attack: id })
        return false
      })

      const away = (i: Item) => (i.pos ? dist(i.pos, me.pos) : Infinity)
      const loot = Object.values(g.items).sort((a, b) => away(a) - away(b))[0]
      if (loot && away(loot) <= CFG.pickupRadius) {
        if (slotFor(g, self, loot) < 0) {
          me.offer = loot.id
          if (typeof input.swap === 'number' && input.swap !== before?.swap) session.send({ t: 'pickup', item: loot.id, swap: input.swap })
        } else if (now >= askedForLoot) {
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
  // Touch: drag anywhere to move, and hold elements marked data-hold.
  let touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  let thumb: { id: number; x: number; y: number; dx: number; dy: number } | null = null
  const holding = new Map<number, string>()
  /** Holds since the last read, so that even the shortest tap counts. */
  const taps = new Set<string>()
  const stick = document.createElement('div')
  stick.className = 'stick'
  stick.hidden = true
  stick.append(document.createElement('i'))
  document.body.append(stick)
  const useTouch = (on: boolean) => {
    touch = on
    document.body.classList.toggle('touch', on)
  }
  useTouch(touch)
  const stop = new AbortController()
  const on = <K extends keyof WindowEventMap>(target: EventTarget, type: K, f: (e: WindowEventMap[K]) => void) =>
    target.addEventListener(type, f as EventListener, { signal: stop.signal })
  // Text boxes and buttons keep their normal keyboard behavior.
  const busy = (e: Event) => e.target instanceof Element && !!e.target.closest('input, textarea, button, a')
  const release = () => {
    keys.clear()
    attack = false
    thumb = null
    stick.hidden = true
    holding.clear()
    taps.clear()
  }

  on(window, 'keydown', (e) => {
    if (busy(e) || e.ctrlKey || e.metaKey || e.altKey) return
    keys.add(e.code)
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
  })
  on(window, 'keyup', (e) => void keys.delete(e.code))
  on(window, 'blur', release)
  on(window, 'pointermove', (e) => {
    if (e.pointerType !== 'touch') {
      if (touch) useTouch(false)
      mouse = { x: e.clientX, y: e.clientY }
    } else if (thumb?.id === e.pointerId) {
      thumb.dx = e.clientX - thumb.x
      thumb.dy = e.clientY - thumb.y
      const far = Math.max(1, Math.hypot(thumb.dx, thumb.dy) / STICK)
      ;(stick.firstChild as HTMLElement).style.translate = `${thumb.dx / far}px ${thumb.dy / far}px`
    }
  })
  on(window, 'pointerdown', (e) => {
    if (e.pointerType === 'touch') useTouch(true)
    const hold = e.target instanceof Element && e.target.closest<HTMLElement>('[data-hold]')?.dataset.hold
    if (!hold) return
    e.preventDefault()
    holding.set(e.pointerId, hold)
    taps.add(hold)
  })
  on(el, 'pointerdown', (e) => {
    if (e.pointerType !== 'touch') {
      if (e.button === 0) attack = true
    } else if (!thumb) {
      thumb = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }
      stick.hidden = false
      stick.style.left = `${e.clientX}px`
      stick.style.top = `${e.clientY}px`
      ;(stick.firstChild as HTMLElement).style.translate = '0'
    }
  })
  const lift = (e: PointerEvent) => {
    holding.delete(e.pointerId)
    if (thumb?.id === e.pointerId) {
      thumb = null
      stick.hidden = true
    }
    if (e.pointerType !== 'touch') attack = false
  }
  on(window, 'pointerup', lift)
  on(window, 'pointercancel', lift)
  // iPhones zoom on quick double taps and pinches, whatever the page asks for.
  const still = { signal: stop.signal, passive: false }
  addEventListener('touchstart', (e) => {
    const typing = document.activeElement instanceof HTMLInputElement
    if (!typing && e.target instanceof Element && (e.target === el || e.target.closest('[data-hold]'))) e.preventDefault()
  }, still)
  document.addEventListener('gesturestart', (e) => e.preventDefault(), still)
  // A long press would open a menu in the middle of a fight.
  on(window, 'contextmenu', (e) => {
    if (touch && !(e.target instanceof HTMLInputElement)) e.preventDefault()
  })

  const axis = (plus: string[], minus: string[]) => +plus.some((k) => keys.has(k)) - +minus.some((k) => keys.has(k))
  return {
    read(): Input {
      const held = new Set([...holding.values(), ...taps])
      taps.clear()
      const push = thumb ? Math.hypot(thumb.dx, thumb.dy) : 0
      const drag = thumb && push > 10 ? { x: thumb.dx / push, z: thumb.dy / push } : { x: 0, z: 0 }
      return {
        x: axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']) || drag.x,
        z: axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']) || drag.z,
        aim: touch ? null : groundAt(mouse.x, mouse.y),
        attack: attack || held.has('attack'),
        dodge: keys.has('Space') || held.has('dodge'),
        q: keys.has('KeyQ') || held.has('q'),
        e: keys.has('KeyE') || held.has('e'),
        swap: keys.has('Digit1') || held.has('swap0') ? 0 : keys.has('Digit2') || held.has('swap1') ? 1 : null,
      }
    },
    dispose() {
      stop.abort()
      stick.remove()
    },
  }
}
