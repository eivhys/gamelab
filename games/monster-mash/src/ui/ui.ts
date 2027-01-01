import './style.css'
import { CFG, MONSTERS, STARTERS, baseOf, nameOf } from '../game/config'
import { bestFight, runRecord } from '../record'
import { unshielded } from '../game/sim'
import type { Game, Item, ItemKind, Look, MonsterKind, Part, Player, Starter, UpgradeKind } from '../game/types'
import { maxHp } from '../game/upgrades'
import { HATS, OUTFITS, WEAPONS, type Refusal, cleanLook } from '../net/protocol'
import type { JoinError } from '../net/transport'
import type { LocalPlayer } from '../player'

export type Problem = 'host-left' | Refusal | JoinError
export type UiActions = {
  look(l: Look): void
  start(): void
  playAgain(): void
  claim(item: string): void
  upgrade(u: UpgradeKind): void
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
  failed: "Couldn't connect. Check that the host's tab is still open, then reload this page.",
}
const ITEMS: Record<ItemKind, { name: string; text: string }> = {
  whip: { name: 'Tail whip', text: 'Slash. A wide sweep that clears a whole crowd and makes the boss come after you. Good against tails.' },
  shield: { name: 'Shell shield', text: 'Blunt. Hold to block for everyone behind you, release to bash everything in front of you. Good against horns and shells.' },
  lance: { name: 'Horn lance', text: 'Pierce. A long dash that stabs everything in the way.' },
  fan: { name: 'Feather fan', text: 'Slash. Throws razor feathers in every direction that hit everything around you, from almost anywhere. Good against tails.' },
  cage: { name: 'Soul cage', text: 'Blunt. Lets the souls out: they hit everything around you and heal every hunter nearby for 20.' },
  beak: { name: 'Gale beak', text: 'Pierce. A stabbing dash that nothing can hurt you during.' },
  hooves: { name: 'Stag hooves', text: 'Slash. Leap over anything and stomp everything where you land. Good against hind legs and tails.' },
  cloak: { name: 'Ember cloak', text: 'Blunt. For 3 seconds, you leave ghost fire behind you. It burns monsters and spares hunters.' },
  bow: { name: 'Antler bow', text: 'Pierce. Hold to draw, release to shoot. A full draw hits three times as hard, but you walk slowly.' },
  claws: { name: 'Digging claws', text: 'Slash. Dive underground, where nothing can hurt you, and burst up under the monster. Good against tails.' },
  plate: { name: 'Boulder plate', text: 'Blunt. Throw a boulder that hits hard and stays for 6 seconds. It stops roars and feathers, and the Hollow Stag and the Gnawdeep trip over it.' },
  skull: { name: 'Echo skull', text: 'Leaves a screaming skull that any monster chases for 4 seconds. Does no damage.' },
  chain: { name: 'Grave chain', text: 'Slash. A long lash that tears wounds open three times as fast.' },
  grave: { name: 'Gravestone', text: 'Blunt. One huge, slow blow that does double damage to any part.' },
  bell: { name: 'Funeral bell', text: 'Pierce. Rings out in all directions. Takes 1.5 seconds off the cooldown of all other loot nearby, including your teammates\'.' },
  charm: { name: 'Healing charm', text: 'Restores 60 health. Works once.' },
  heart: { name: 'Beating heart', text: 'Beats for you once. When you would turn to stone, you get back up with 50 health instead.' },
}
/** Each fight is saved as it starts, so a dropped host costs nobody their record. */
const reach = runRecord()
let fresh = false
const PERKS: Partial<Record<ItemKind, string>> = {
  whip: 'Slash. Reaches farther, hits 40% harder, and drags whatever survives to your feet. The boss still comes after you.',
  shield: 'Blunt. Hits 40% harder. Each hit you block makes your next bash 50% stronger, up to three times.',
  lance: 'Pierce. Hits 40% harder. Killing a small monster or stabbing an open wound halves its cooldown.',
}
const about = (i: Item) => (i.cursed ? { name: `Cursed ${ITEMS[i.kind].name.toLowerCase()}`, text: PERKS[i.kind] ?? `${ITEMS[i.kind].text} Cursed: 40% more damage.` } : ITEMS[i.kind])
const UPGRADES: Record<UpgradeKind, { name: string; text: string }> = {
  tough: { name: 'Tough', text: '+30 health' },
  strong: { name: 'Strong', text: '+20% starting weapon damage' },
  savage: { name: 'Savage', text: '+20% loot damage' },
  quick: { name: 'Quick hands', text: 'Loot recharges 15% faster' },
  light: { name: 'Light feet', text: '+10% move speed, and dodge recharges 25% faster' },
  breaker: { name: 'Breaker', text: '+30% damage to parts, and wounds tear 30% faster' },
  caretaker: { name: 'Caretaker', text: '+50% healing, and you revive 40% faster' },
  daredevil: { name: 'Daredevil', text: 'Close calls take 1 more second off your cooldowns' },
}
const STARTER_TEXT: Record<Starter, string> = {
  longsword: 'Fast, flowing cuts that hit 2 crustlings at once. Breaks the tail twice as fast.',
  hammer: 'Slow and blunt, one target at a time. Breaks the horn and shell twice as fast.',
  flail: 'For tanks. Weaker hits on up to 3 crustlings, and the boss comes after you.',
  lantern: 'For healers. Hits heal everyone nearby and strengthen teammates.',
}
const CRUSTJAW: Record<Part, string> = { tail: 'Tail', shell: 'Shell', horn: 'Horn' }
const PART_NAMES: Record<MonsterKind, Record<Part, string>> = {
  crustjaw: CRUSTJAW,
  cursed: CRUSTJAW,
  mourngale: { tail: 'Plume', shell: 'Ribs', horn: 'Beak' },
  stag: { tail: 'Hind legs', shell: 'Hide', horn: 'Antlers' },
  gnawdeep: { tail: 'Tail claw', shell: 'Stone back', horn: 'Snout' },
  tollkeeper: { tail: 'Chain', shell: 'Graves', horn: 'Bell' },
}
/** What's new about each mecha variant. The cursed Crustjaw's is the Crustjaw's. */
const MECHA_TIPS: Partial<Record<MonsterKind, string>> = {
  mourngale: 'Stay off the line it dives along, because it burns. Its feathers come three fans in a row, each further around. Break the plume to stop the fire, and the ribs to stop the extra fans.',
  stag: 'Its saws cross where you stand and come back the same way, so step aside and stay there. Its stampede bounces off the wall once, and a tree stops either leg. Break the antlers to stop the saws, and the hind legs to stop the bounce.',
  gnawdeep: 'When the pale blue pulse appears, stop at once and do nothing until it passes. It leaves mines where it tunnels. Break the snout to stop the pulse, and the tail claw to stop the mines.',
  tollkeeper: 'Walk ahead of the searchlight as it turns, or dodge through it. When the bell drags you in, get out of the first ring. Break the chain to stop the light, and the bell to stop the pull.',
  crustjaw: 'Find the gap in each row of missiles. Its roar ends in flames, so dodge away from it. Break the shell to stop the missiles, and the horn to stop the flames.',
}
const TIPS: Partial<Record<MonsterKind, string>> = {
  mourngale: 'Run in close when it shrieks. Keep running when quills rain down.',
  stag: 'Stand in front of a tree, then dodge the stampede. Stay out of the fire.',
  gnawdeep: "It's blind, so stand still to go quiet. Put a boulder between you and its charge, and hit mushrooms for light.",
  tollkeeper: 'Step into the ring that just rang. Find the gap in each row of falling graves.',
}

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
const arcade = () => {
  const el = h('a', { class: 'arcade' }, 'Arcade')
  el.href = '../../'
  return el
}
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
      text(summary, STARTER_TEXT[STARTERS[look.weapon]])
      actions.look(cleanLook(look))
    }
    const hat = h('output', {}, HATS[look.hat])
    const outfit = h('output', {}, OUTFITS[look.outfit])
    const weapon = h('output', {}, WEAPONS[look.weapon])
    const summary = h('p', { class: 'about' }, STARTER_TEXT[STARTERS[look.weapon]])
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
      if (share) return void navigator.share({ title: 'Monster Mash', url: v.link }).catch(() => {})
      try {
        await navigator.clipboard.writeText(v.link)
        text(copy, 'Copied')
        setTimeout(() => text(copy, 'Copy link'), 1500)
      } catch {
        link.focus()
      }
    })
    const count = h('p')
    const best = bestFight()
    const go = v.isHost ? button('Start hunt', actions.start, 'main') : h('p', { class: 'wait' }, 'Waiting for the host to start.')
    return {
      el: h('main', { class: 'lobby' },
        h('h1', {}, 'Monster Mash'),
        arcade(),
        h('section', { class: 'panel' }, h('h2', {}, 'Your hunter'), h('label', { class: 'row' }, h('span', {}, 'Name'), name), picker('Head', hat, HATS, 'hat'), picker('Body', outfit, OUTFITS, 'outfit'), picker('Weapon', weapon, WEAPONS, 'weapon'), summary),
        h('section', { class: 'panel invite' }, h('h2', {}, 'Invite friends'), h('div', { class: 'row' }, link, copy), count, ...(best ? [h('p', { class: 'best' }, `Best: fight ${best}`)] : []), go),
      ),
      update(now) {
        const n = Object.keys(now.game.players).length
        text(count, `${n} of ${CFG.maxPlayers} hunters here`)
      },
    }
  }

  function hud(): Screen {
    const name = h('h2')
    const depth = h('p', { class: 'depth' })
    const health = bar('boss')
    const resist = h('p', { class: 'resist' })
    const parts = (['tail', 'shell', 'horn'] as const).map((key) => {
      const b = bar('part')
      const label = h('span')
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
    const swaps = [0, 1].map((slot) => {
      const label = h('span')
      const el = h('div', { class: 'choice' }, h('kbd', {}, String(slot + 1)), label)
      el.dataset.hold = `swap${slot}`
      return { label, el }
    })
    const found = h('strong')
    const swap = h('div', { class: 'swap' }, h('p', {}, 'Take ', found, ' and drop:'), h('div', { class: 'row' }, ...swaps.map((s) => s.el)))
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
      h('section', { class: 'bossbox' }, depth, name, health.el, resist, h('ul', { class: 'parts' }, ...parts.map((p) => p.el))),
      notice, swap, team, h('div', { class: 'bottom' }, help, h('div', { class: 'slots' }, ...slots.map((s) => s.el))), ...pads)
    let began = -1
    let armed = -1
    let swarmed = -1
    let wounded: { part: Part; at: number } | null = null
    return {
      el,
      update({ game: g, myId, me, now }) {
        if (began < 0) began = now
        const b = g.boss
        const monster = MONSTERS[b.kind]
        const names = PART_NAMES[b.kind]
        const cursed = !!b.resist && g.time >= b.resistOffUntil
        const called = nameOf(b)
        text(depth, `Fight ${g.stage + 1}`)
        fresh = reach(g.stage + 1)
        name.setAttribute('aria-label', called)
        text(name, cursed && b.kind === 'cursed' ? garble(called, reducedMotion ? 1 : Math.floor(now * 3)) : called)
        health.set(b.hp / b.maxHp)
        const swarm = Object.values(g.mobs).filter((m) => g.time >= m.emergesAt).length
        if (swarm && swarmed < 0) swarmed = now
        const rage = g.time < b.toppledUntil ? 0 : Math.ceil(b.enragedUntil - g.time)
        text(resist, rage > 0 ? `Enraged for ${rage} s` : swarm ? `${swarm} ${monster.swarm?.name ?? 'crustling'}${swarm > 1 ? 's' : ''} shielding it: ${Math.round((1 - unshielded(g)) * 100)}% less damage` : !b.resist ? '' : cursed ? `Resists ${b.resist}` : `Resistance down for ${Math.ceil(b.resistOffUntil - g.time)} s`)
        for (const p of parts) {
          p.b.set(b.parts[p.key] / b.partMax)
          const spot = b.wounds[p.key]
          const gone = p.key === 'tail' && b.parts.tail <= 0
          const open = !gone && g.time < spot.openUntil
          const tough = !gone && !open && g.time < spot.toughUntil
          text(p.label, `${names[p.key]}${gone ? ' cut off' : open ? ' wounded' : tough ? ' tough' : b.parts[p.key] > 0 ? '' : ' broken'}`)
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
          r.b.set(p.hp / maxHp(p))
        }
        const self = g.players[myId]
        const offer = me.offer && g.items[me.offer]
        swap.hidden = !offer || !self
        if (offer) {
          text(found, about(offer).name)
          swaps.forEach((s, i) => {
            const mine = g.items[self?.items[i] ?? '']
            text(s.label, mine ? about(mine).name : '')
          })
        }
        slots.forEach((s, i) => {
          const item = g.items[self?.items[i] ?? '']
          const kind = item?.kind
          const wait = kind && kind !== 'charm' && kind !== 'heart' ? me.cooldown(self!.items[i], now) : 0
          text(s.label, item ? about(item).name : 'Empty')
          text(s.wait, kind === 'bow' && me.draw > 0 ? (me.draw === 1 ? 'Full' : `${Math.floor(me.draw * 100)}%`) : wait > 0 ? `${Math.ceil(wait)} s` : item?.charge ? `+${Math.round(item.charge * CFG.cursedLoot.bash * 100)}%` : '')
          s.el.classList.toggle('cursed', !!item?.cursed)
          s.el.classList.toggle('off', !kind || wait > 0)
        })
        if (armed < 0 && self?.items.some((id) => !['charm', 'heart'].includes(g.items[id]?.kind))) armed = now
        // Explain the controls first, then the risk rewards once there's something to recharge.
        const learning = armed >= 0 && now - armed < 12
        const touch = document.body.classList.contains('touch')
        text(help, learning ? 'Escape a red zone at the last moment, or keep hitting from inside one, to recharge your loot faster.' : touch ? 'Drag to move. Hold Attack to swing at whatever is closest. Dodge out of the red zones.' : 'WASD to move, mouse to aim, click to attack, Space to dodge. Leave the red zones.')
        help.hidden = !learning && (g.stage > 0 || now - began > 10)
        const early = g.stage > 0 && now - began < 7
        if (early) help.hidden = true
        text(notice, self?.statue
          ? self.autoRevive ? "You're a statue. The curse lets go of you once." : "You're a statue. A teammate can stand next to you to revive you."
          : self && g.time < self.stun.until && self.stun.kind === 'roar' && Object.keys(g.players).length > 1 ? 'The roar stuns you! A teammate can swing next to you to snap you out of it.'
          : b.attack?.kind === 'roar' ? "It's about to roar! Dodge through it, block it, or get out of the red."
          : early ? (b.mecha ? MECHA_TIPS[baseOf(b.kind)] : undefined) ?? TIPS[b.kind] ?? `It learned from you. It resists ${b.resist}. Hit the orange growth on its side to break that.`
          : swarmed >= 0 && now - swarmed < 7 ? `${monster.swarm?.name === 'mourner' ? 'Mourners' : 'Crustlings'}! Each one shields the boss. Clear them with wide attacks, like the tail whip.`
          : g.time < b.toppledUntil ? "It's down! Hit it with everything!"
          : rage > 0 ? 'Breaking that part made it furious! Dodge until it calms down, or burst a wound with loot to calm it.'
          : wounded && now - wounded.at < 7 ? `${names[wounded.part]} wounded! Hits there do 60% more damage. Use loot on it${touch ? '' : ' (Q or E)'} to knock the boss over.` : '')
        // One message at a time.
        if (notice.textContent) help.hidden = true
      },
    }
  }

  function split(): Screen {
    const time = h('strong')
    const list = h('div', { class: 'cards' })
    const cards = new Map<string, { claims: HTMLElement; go: HTMLButtonElement }>()
    const picks = new Map<UpgradeKind, HTMLButtonElement>()
    const upgrades = h('div', { class: 'cards upgrades' })
    const have = h('p')
    const next = h('strong')
    let isReady = false
    const ready = button('Ready', () => actions.ready(!isReady), 'main')
    const waiting = h('p')
    return {
      el: h('main', { class: 'split panel' }, h('h1', {}, 'Split the loot'), h('p', {}, 'Claim up to two items. If several of you claim the same one, luck decides. Time left: ', time, '. Next up: ', next), list, h('h2', {}, 'Pick an upgrade'), upgrades, have, h('div', { class: 'row foot' }, ready, waiting)),
      update({ game: g, myId }) {
        text(time, `${Math.max(0, Math.ceil((g.phaseEnds ?? g.time) - g.time))} s`)
        text(next, nameOf({ kind: g.run[g.stage + 1] ?? g.boss.kind, mecha: g.mecha[g.stage + 1] }))
        const self = g.players[myId]
        for (const u of self?.offers ?? []) {
          let b = picks.get(u)
          if (!b) {
            b = h('button', { type: 'button', onclick: () => actions.upgrade(u) }, h('strong', {}, UPGRADES[u].name), h('span', {}, UPGRADES[u].text))
            picks.set(u, b)
            upgrades.append(b)
          }
          b.setAttribute('aria-pressed', String(self.pick === u))
        }
        text(have, `${self?.upgrades.length ? `You have: ${self.upgrades.map((u) => UPGRADES[u].name).join(', ')}` : ''}`)
        for (const item of Object.values(g.items)) {
          let c = cards.get(item.id)
          if (!c) {
            const info = about(item)
            const claims = h('p', { class: 'claims' })
            const go = button('Claim', () => actions.claim(item.id))
            go.setAttribute('aria-label', `Claim ${info.name}`)
            go.setAttribute('aria-pressed', 'false')
            c = { claims, go }
            cards.set(item.id, c)
            list.append(h('article', { class: item.cursed ? 'cursed' : '' }, h('h2', {}, info.name), h('p', {}, info.text), claims, go))
          }
          const mine = item.claims.includes(myId)
          text(c.claims, item.claims.length ? `Claimed by ${item.claims.map((id) => g.players[id]?.look.name ?? '').join(', ')}` : 'Unclaimed')
          text(c.go, mine ? 'Give up claim' : 'Claim')
          c.go.setAttribute('aria-label', `${mine ? 'Give up claim on' : 'Claim'} ${about(item).name}`)
          c.go.setAttribute('aria-pressed', String(mine))
        }
        isReady = !!g.players[myId]?.ready
        text(ready, isReady ? 'Not ready' : 'Ready')
        const slow = Object.values(g.players).filter((p) => !p.ready)
        // The upgrades can be below the fold, so remind people next to the button.
        text(waiting, !isReady && self && !self.pick ? 'Pick an upgrade first, or luck picks one for you.' : `Waiting for ${slow.map((p) => p.look.name).join(', ')}`)
      },
    }
  }

  function result(v: View): Screen {
    const cell = (p: Player) => [p.look.name, String(Math.round(p.stats.damage)), String(p.stats.revives), String(p.stats.falls)]
    const head = h('tr', {}, ...['Hunter', 'Damage', 'Revives', 'Times petrified'].map((t) => h('th', {}, t)))
    const rows = Object.values(v.game.players).map((p) => h('tr', {}, ...cell(p).map((t) => h('td', {}, t))))
    const fight = v.game.stage + 1
    const record = fresh ? 'New record' : `Best: fight ${bestFight() || fight}`
    return {
      el: h('main', { class: 'result panel' },
        h('h1', {}, `Fell in fight ${fight} to ${nameOf(v.game.boss)}`),
        h('p', { class: 'best' }, record),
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
        screen = { lobby, fight: hud, loot: split, result }[v.game.phase](v)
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
      stage.replaceChildren(h('main', { class: 'panel message' }, h('h1', {}, PROBLEMS[why]), button('Start a new room', actions.newRoom, 'main'), arcade()))
    },
  }
}
