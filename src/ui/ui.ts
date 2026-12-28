import './style.css'
import { CFG, STARTERS } from '../game/config'
import { unshielded } from '../game/sim'
import type { Game, ItemKind, Look, Part, Player, Starter } from '../game/types'
import { HATS, OUTFITS, WEAPONS, type Refusal, cleanLook } from '../net/protocol'
import type { JoinError } from '../net/transport'
import type { LocalPlayer } from '../player'

export type Problem = 'host-left' | Refusal | JoinError
export type UiActions = {
  look(l: Look): void
  start(): void
  playAgain(): void
  claim(item: string): void
  ready(r: boolean): void
  newRoom(): void
  toggleMute(): boolean
}
export type View = {
  game: Game
  myId: string
  isHost: boolean
  link: string
  me: LocalPlayer
  now: number
  tagAt(id: string): { x: number; y: number } | null
}

const PROBLEMS: Record<Problem, string> = {
  'host-left': 'The host left. This run is over.',
  full: 'This room is full.',
  started: 'This run has already started.',
  version: 'Your version is out of date. Refresh the page.',
  'not-found': 'Room not found. Check the link.',
  failed: "Couldn't connect. A strict network might be blocking direct connections.",
}
const ITEMS: Record<ItemKind, { name: string; text: string }> = {
  whip: { name: 'Tail whip', text: 'Slash. A wide sweep that clears a whole crowd and makes the boss come after you. Good against tails.' },
  shield: { name: 'Shell shield', text: 'Blunt. Hold to block for everyone behind you, release to bash everything in front of you. Good against horns and shells.' },
  lance: { name: 'Horn lance', text: 'Pierce. A long dash that stabs everything in the way.' },
  charm: { name: 'Healing charm', text: 'Restores 60 health. Works once.' },
}
const STARTER_TEXT: Record<Starter, string> = {
  longsword: 'Fast, flowing cuts that hit 2 crustlings at once. Breaks the tail twice as fast.',
  hammer: 'Slow and blunt, one target at a time. Breaks the horn and shell twice as fast.',
  flail: 'For tanks. Weaker hits on up to 3 crustlings, and the boss comes after you.',
  lantern: 'For healers. Hits heal everyone nearby and strengthen teammates.',
}
const PART_NAMES: Record<Part, string> = { tail: 'Tail', shell: 'Shell', horn: 'Horn' }
const BOSS = 'Old Crustjaw'

type Attrs = { class?: string; type?: string; label?: string; onclick?: () => void }
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string)[]) {
  const el = document.createElement(tag)
  if (attrs.class) el.className = attrs.class
  if (attrs.type) el.setAttribute('type', attrs.type)
  if (attrs.label) el.setAttribute('aria-label', attrs.label)
  if (attrs.onclick) el.addEventListener('click', attrs.onclick)
  el.append(...children)
  return el
}
const button = (text: string, onclick: () => void, cls = '') => h('button', { class: cls, type: 'button', onclick }, text)
const text = (el: Element, value: string) => {
  if (el.textContent !== value) el.textContent = value
}
const bar = (cls = '') => {
  const fill = h('i')
  return { el: h('span', { class: `bar ${cls}` }, fill), set: (part: number) => void (fill.style.width = `${Math.max(0, Math.min(1, part)) * 100}%`) }
}
const garble = (s: string, seed: number) =>
  [...s].map((c, i) => (Math.abs(Math.sin(i * 12.9 + seed * 78.2) * 43758) % 1 < 0.35 && c !== ' ' ? '#%&?!/0137'[(i * 7 + seed) % 10] : c)).join('')

/** A screen builds its elements once, then updates them every frame. */
type Screen = { el: HTMLElement; update(v: View): void }

export function createUi(root: HTMLElement, actions: UiActions, firstLook: Look, reducedMotion: boolean) {
  const tags = h('div', { class: 'tags' })
  const stage = h('div', { class: 'stage' })
  const mute = button('Mute', () => {
    text(mute, actions.toggleMute() ? 'Unmute' : 'Mute')
    // Otherwise Space would press this button instead of dodging.
    mute.blur()
  }, 'mute')
  root.append(tags, stage, mute)
  let look = firstLook
  let screen: Screen | undefined
  let shown = ''
  let phase = ''
  let since = 0

  function lobby(v: View): Screen {
    const change = (next: Partial<Look>) => {
      look = { ...look, ...next }
      text(hat, HATS[look.hat])
      text(outfit, OUTFITS[look.outfit])
      text(weapon, WEAPONS[look.weapon])
      text(about, STARTER_TEXT[STARTERS[look.weapon]])
      actions.look(cleanLook(look))
    }
    const hat = h('output', {}, HATS[look.hat])
    const outfit = h('output', {}, OUTFITS[look.outfit])
    const weapon = h('output', {}, WEAPONS[look.weapon])
    const about = h('p', { class: 'about' }, STARTER_TEXT[STARTERS[look.weapon]])
    const picker = (label: string, out: HTMLElement, list: string[], key: 'hat' | 'outfit' | 'weapon') => {
      const turn = (by: number) => change({ [key]: (look[key] + by + list.length) % list.length })
      const prev = h('button', { type: 'button', label: `Previous ${label.toLowerCase()}`, onclick: () => turn(-1) }, '<')
      const next = h('button', { type: 'button', label: `Next ${label.toLowerCase()}`, onclick: () => turn(1) }, '>')
      return h('div', { class: 'row' }, h('span', {}, label), h('span', { class: 'picker' }, prev, out, next))
    }
    const name = h('input', { type: 'text' })
    name.value = look.name
    name.autocomplete = 'off'
    name.spellcheck = false
    name.addEventListener('input', () => change({ name: name.value }))

    const link = h('input', { type: 'text', label: 'Invite link' })
    link.readOnly = true
    link.value = v.link
    link.addEventListener('focus', () => link.select())
    // Phones have a share menu, which is easier than pasting.
    const share = matchMedia('(pointer: coarse)').matches && 'share' in navigator
    const copy = button(share ? 'Share link' : 'Copy link', async () => {
      if (share) return void navigator.share({ title: 'Cursed Cartridge', url: v.link }).catch(() => {})
      try {
        await navigator.clipboard.writeText(v.link)
        text(copy, 'Copied')
        setTimeout(() => text(copy, 'Copy link'), 1500)
      } catch {
        link.focus()
      }
    })
    const count = h('p')
    const go = v.isHost ? button('Start hunt', actions.start, 'main') : h('p', { class: 'wait' }, 'Waiting for the host to start.')
    return {
      el: h('main', { class: 'lobby' },
        h('h1', {}, 'Cursed Cartridge'),
        h('section', { class: 'panel' }, h('h2', {}, 'Your hunter'), h('label', { class: 'row' }, h('span', {}, 'Name'), name), picker('Head', hat, HATS, 'hat'), picker('Body', outfit, OUTFITS, 'outfit'), picker('Weapon', weapon, WEAPONS, 'weapon'), about),
        h('section', { class: 'panel invite' }, h('h2', {}, 'Invite friends'), h('div', { class: 'row' }, link, copy), count, go),
      ),
      update(now) {
        const n = Object.keys(now.game.players).length
        text(count, `${n} of ${CFG.maxPlayers} hunters here`)
      },
    }
  }

  function hud(): Screen {
    const name = h('h2', { label: BOSS }, BOSS)
    const health = bar('boss')
    const resist = h('p', { class: 'resist' })
    const parts = (['tail', 'shell', 'horn'] as const).map((key) => {
      const b = bar('part')
      const label = h('span', {}, PART_NAMES[key])
      const tear = bar('tear')
      return { key, b, tear, label, el: h('li', {}, label, b.el, tear.el) }
    })
    const team = h('ul', { class: 'team' })
    const rows = new Map<string, { el: HTMLElement; name: HTMLElement; note: HTMLElement; b: ReturnType<typeof bar> }>()
    const slots = ['Q', 'E'].map((key) => {
      const label = h('span')
      const wait = h('span', { class: 'wait' })
      const el = h('div', { class: 'slot' }, h('kbd', {}, key), label, wait)
      el.dataset.hold = key.toLowerCase()
      return { label, wait, el }
    })
    const help = h('p', { class: 'help' })
    // Only shown on touch screens. Players hold them, so they aren't regular buttons.
    const pads = ['Attack', 'Dodge'].map((name) => {
      const el = h('div', { class: `pad ${name.toLowerCase()}` }, name)
      el.dataset.hold = name.toLowerCase()
      return el
    })
    const notice = h('p', { class: 'notice' })
    notice.setAttribute('role', 'status')
    const el = h('main', { class: 'hud' },
      h('section', { class: 'bossbox' }, name, health.el, resist, h('ul', { class: 'parts' }, ...parts.map((p) => p.el))),
      notice, team, h('div', { class: 'bottom' }, help, h('div', { class: 'slots' }, ...slots.map((s) => s.el))), ...pads)
    let began = -1
    let armed = -1
    let swarmed = -1
    let wounded: { part: Part; at: number } | null = null
    return {
      el,
      update({ game: g, myId, me, now }) {
        if (began < 0) began = now
        const b = g.boss
        const cursed = g.phase === 'rematch' && g.time >= b.resistOffUntil
        text(name, cursed ? garble(BOSS, reducedMotion ? 1 : Math.floor(now * 3)) : BOSS)
        health.set(b.hp / b.maxHp)
        const swarm = Object.values(g.mobs).filter((m) => g.time >= m.emergesAt).length
        if (swarm && swarmed < 0) swarmed = now
        text(resist, swarm ? `${swarm} crustling${swarm > 1 ? 's' : ''} shielding it: ${Math.round((1 - unshielded(g)) * 100)}% less damage` : !b.resist ? '' : cursed ? `Resists ${b.resist}` : `Resistance down for ${Math.ceil(b.resistOffUntil - g.time)} s`)
        const full = CFG.partHp.map((p) => p * (g.phase === 'rematch' ? CFG.rematchHp : 1))
        const max = full[CFG.bossHp.findIndex((p) => Math.abs(p * (g.phase === 'rematch' ? CFG.rematchHp : 1) - b.maxHp) < 1)] ?? 1
        for (const p of parts) {
          p.b.set(b.parts[p.key] / max)
          const spot = b.wounds[p.key]
          const gone = p.key === 'tail' && b.parts.tail <= 0
          const open = !gone && g.time < spot.openUntil
          const tough = !gone && !open && g.time < spot.toughUntil
          text(p.label, `${PART_NAMES[p.key]}${gone ? ' cut off' : open ? ' wounded' : tough ? ' tough' : b.parts[p.key] > 0 ? '' : ' broken'}`)
          // Fills up until the spot tears open, then counts down until it closes.
          p.tear.set(gone || tough ? 0 : open ? (spot.openUntil - g.time) / CFG.wound.open : spot.tear / b.tearAt)
          p.el.classList.toggle('open', open)
          p.el.classList.toggle('tough', tough)
          if (open && !wounded) wounded = { part: p.key, at: now }
        }
        for (const [id, r] of rows) if (!g.players[id]) r.el.remove(), rows.delete(id)
        for (const p of Object.values(g.players)) {
          let r = rows.get(p.id)
          if (!r) {
            const label = h('span', { class: 'name' })
            const note = h('span', { class: 'note' })
            const life = bar(`c${p.color}`)
            r = { name: label, note, b: life, el: h('li', {}, label, life.el, note) }
            rows.set(p.id, r)
            team.append(r.el)
          }
          text(r.name, p.look.name)
          text(r.note, p.statue ? 'Statue' : `${p.id === b.target ? 'Targeted ' : ''}${Math.ceil(p.hp)}`)
          r.b.set(p.hp / CFG.hp)
        }
        const self = g.players[myId]
        slots.forEach((s, i) => {
          const kind = g.items[self?.items[i] ?? '']?.kind
          const wait = kind && kind !== 'charm' ? me.cooldown(self!.items[i], now) : 0
          text(s.label, kind ? ITEMS[kind].name : 'Empty')
          text(s.wait, wait > 0 ? `${Math.ceil(wait)} s` : '')
          s.el.classList.toggle('off', !kind || wait > 0)
        })
        if (armed < 0 && self?.items.some((id) => g.items[id]?.kind !== 'charm')) armed = now
        // Explain the controls first, then the risk rewards once there's something to recharge.
        const learning = armed >= 0 && now - armed < 12
        const touch = document.body.classList.contains('touch')
        text(help, learning ? 'Escape a red zone at the last moment, or keep hitting from inside one, to recharge your loot faster.' : touch ? 'Drag to move. Hold Attack to swing at whatever is closest. Dodge out of the red zones.' : 'WASD to move, mouse to aim, click to attack, Space to dodge. Leave the red zones.')
        help.hidden = !learning && (g.phase !== 'fight' || now - began > 10)
        const early = g.phase === 'rematch' && now - began < 6
        if (early) help.hidden = true
        text(notice, self?.statue
          ? self.autoRevive ? "You're a statue. The curse lets go of you once." : "You're a statue. A teammate can stand next to you to revive you."
          : early ? `It learned from you. It resists ${b.resist}. Hit the orange growth on its side to break that.`
          : swarmed >= 0 && now - swarmed < 7 ? 'Crustlings! Each one shields the boss. Clear them with wide attacks, like the tail whip.'
          : g.time < b.toppledUntil ? "It's down! Hit it with everything!"
          : wounded && now - wounded.at < 7 ? `${PART_NAMES[wounded.part]} wounded! Hits there do 60% more damage. Use loot on it${touch ? '' : ' (Q or E)'} to knock the boss over.` : '')
        // One message at a time.
        if (notice.textContent) help.hidden = true
      },
    }
  }

  function split(): Screen {
    const time = h('strong')
    const list = h('div', { class: 'cards' })
    const cards = new Map<string, { claims: HTMLElement; go: HTMLButtonElement }>()
    let isReady = false
    const ready = button('Ready', () => actions.ready(!isReady), 'main')
    const waiting = h('p')
    return {
      el: h('main', { class: 'split panel' }, h('h1', {}, 'Split the loot'), h('p', {}, 'Claim up to two items. If several of you claim the same one, luck decides. Time left: ', time), list, h('div', { class: 'row' }, ready, waiting)),
      update({ game: g, myId }) {
        text(time, `${Math.max(0, Math.ceil((g.phaseEnds ?? g.time) - g.time))} s`)
        for (const item of Object.values(g.items)) {
          let c = cards.get(item.id)
          if (!c) {
            const info = ITEMS[item.kind]
            const claims = h('p', { class: 'claims' })
            const go = button('Claim', () => actions.claim(item.id))
            go.setAttribute('aria-label', `Claim ${info.name}`)
            go.setAttribute('aria-pressed', 'false')
            c = { claims, go }
            cards.set(item.id, c)
            list.append(h('article', {}, h('h2', {}, info.name), h('p', {}, info.text), claims, go))
          }
          const mine = item.claims.includes(myId)
          text(c.claims, item.claims.length ? `Claimed by ${item.claims.map((id) => g.players[id]?.look.name ?? '').join(', ')}` : 'Unclaimed')
          text(c.go, mine ? 'Give up claim' : 'Claim')
          c.go.setAttribute('aria-label', `${mine ? 'Give up claim on' : 'Claim'} ${ITEMS[item.kind].name}`)
          c.go.setAttribute('aria-pressed', String(mine))
        }
        isReady = !!g.players[myId]?.ready
        text(ready, isReady ? 'Not ready' : 'Ready')
        const slow = Object.values(g.players).filter((p) => !p.ready)
        text(waiting, `Waiting for ${slow.map((p) => p.look.name).join(', ')}`)
      },
    }
  }

  function result(v: View): Screen {
    const cell = (p: Player) => [p.look.name, String(Math.round(p.stats.damage)), String(p.stats.revives), String(p.stats.falls)]
    const head = h('tr', {}, ...['Hunter', 'Damage', 'Revives', 'Times petrified'].map((t) => h('th', {}, t)))
    const rows = Object.values(v.game.players).map((p) => h('tr', {}, ...cell(p).map((t) => h('td', {}, t))))
    return {
      el: h('main', { class: 'result panel' },
        h('h1', {}, v.game.won ? 'Cartridge beaten' : 'The cartridge keeps you'),
        h('table', {}, h('thead', {}, head), h('tbody', {}, ...rows)),
        v.isHost ? button('Play again', actions.playAgain, 'main') : h('p', {}, 'Waiting for the host to play again.')),
      update() {},
    }
  }

  function updateTags(v: View) {
    const visible = v.game.phase !== 'loot' && v.game.phase !== 'result'
    const all = visible ? Object.values(v.game.players) : []
    while (tags.children.length > all.length) tags.lastChild!.remove()
    while (tags.children.length < all.length) tags.append(h('span'))
    all.forEach((p, i) => {
      const at = v.tagAt(p.id)
      const el = tags.children[i] as HTMLElement
      el.hidden = !at
      const hunted = !p.statue && v.game.boss.target === p.id && v.game.phase !== 'lobby'
      el.className = `c${p.color}${hunted ? ' hunted' : ''}`
      text(el, p.look.name)
      if (at) el.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`
    })
  }

  return {
    /** A number that floats up from a hit. */
    pop(value: string, at: { x: number; y: number } | null, kind: string) {
      if (!at || document.hidden) return
      const el = h('span', { class: `pop ${kind}` }, value)
      el.setAttribute('aria-hidden', 'true')
      el.style.left = `${at.x + (Math.random() - 0.5) * 50}px`
      el.style.top = `${at.y + (Math.random() - 0.5) * 24}px`
      el.addEventListener('animationend', () => el.remove())
      root.append(el)
    },
    show(v: View) {
      if (v.game.phase !== phase) {
        phase = v.game.phase
        since = v.now
      }
      // Let the boss finish its death or victory scene before covering it.
      if (shown && shown !== phase && (phase === 'loot' || phase === 'result') && v.now - since < 2) {
        updateTags(v)
        return
      }
      if (shown !== v.game.phase) {
        shown = v.game.phase
        screen = { lobby, fight: hud, loot: split, rematch: hud, result }[v.game.phase](v)
        stage.replaceChildren(screen.el)
      }
      screen!.update(v)
      updateTags(v)
    },
    message(m: string) {
      shown = ''
      tags.replaceChildren()
      stage.replaceChildren(h('main', { class: 'panel message' }, h('p', {}, m)))
    },
    error(why: Problem) {
      shown = ''
      tags.replaceChildren()
      stage.replaceChildren(h('main', { class: 'panel message' }, h('h1', {}, PROBLEMS[why]), button('Start a new room', actions.newRoom, 'main')))
    },
  }
}
