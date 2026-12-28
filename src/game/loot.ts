import { CFG, DROPS, RUN, TYPE_OF } from './config'
import type { Game, Item, ItemKind, Player, Rng, UpgradeKind, Vec } from './types'

export function addItem(g: Game, kind: ItemKind, pos: Vec | null, cursed = false): string {
  const id = `i${g.nextId++}`
  g.items[id] = { id, kind, pos, claims: [], ...(cursed && { cursed }) }
  return id
}

/** Puts everything the team holds or left on the ground, plus a charm, into one pool, and offers everyone upgrades. */
export function openSplit(g: Game, rng: Rng): void {
  for (const p of Object.values(g.players)) p.items = []
  for (const i of Object.values(g.items)) Object.assign(i, { pos: null, claims: [], charge: undefined })
  addItem(g, 'charm', null)
  if (RUN[g.stage] === 'cursed') addItem(g, 'heart', null)
  for (const p of Object.values(g.players)) {
    const left = Object.keys(CFG.upgrades) as UpgradeKind[]
    p.offers = Array.from({ length: CFG.offers }, () => left.splice(Math.floor(rng() * left.length), 1)[0])
    p.pick = null
  }
}

export function pickUpgrade(g: Game, id: string, upgrade: UpgradeKind): void {
  const p = g.players[id]
  if (g.phase === 'loot' && p?.offers.includes(upgrade)) p.pick = upgrade
}

/** Loot from later monsters is better: 0 for plain, 1 for cursed, then Mourngale's and the Tollkeeper's. */
function tier(i: Item): number {
  if (i.cursed) return 1
  return Math.max(0, RUN.findLastIndex((m) => Object.values<ItemKind>(DROPS[m]).includes(i.kind) && m !== 'cursed'))
}

/** Where an item from the ground would go: a free slot, or in place of the weakest worse loot. -1 means nowhere. */
export function slotFor(g: Game, p: Player, item: Item): number {
  if (p.items.length < CFG.maxItems) return p.items.length
  const worse = p.items.filter((i) => g.items[i] && Object.hasOwn(TYPE_OF, g.items[i].kind) && tier(g.items[i]) < tier(item))
  const [old] = worse.sort((a, b) => tier(g.items[a]) - tier(g.items[b]) || +(g.items[b].kind === item.kind) - +(g.items[a].kind === item.kind))
  return old ? p.items.indexOf(old) : -1
}

export function toggleClaim(g: Game, id: string, itemId: string): void {
  if (g.phase !== 'loot' || !g.players[id] || !Object.hasOwn(g.items, itemId)) return
  const item = g.items[itemId]
  if (item.claims.includes(id)) item.claims = item.claims.filter((c) => c !== id)
  else if (Object.values(g.items).filter((i) => i.claims.includes(id)).length < CFG.maxItems) item.claims.push(id)
}

export function setReady(g: Game, id: string, ready: boolean): void {
  if (g.phase === 'loot' && g.players[id]) g.players[id].ready = ready
}

export function settleLoot(g: Game, rng: Rng): void {
  for (const item of Object.values(g.items)) {
    const winner = item.claims[Math.floor(rng() * item.claims.length)]
    item.claims = []
    if (winner) g.players[winner].items.push(item.id)
    else delete g.items[item.id]
  }
  for (const p of Object.values(g.players)) {
    const upgrade = p.pick ?? p.offers[Math.floor(rng() * p.offers.length)]
    if (upgrade) p.upgrades.push(upgrade)
    p.offers = []
    p.pick = null
  }
}
