import { CFG } from './config'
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
  if (g.stage % CFG.heartEvery === 1) addItem(g, 'heart', null)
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

/** Where loot from the ground goes by itself: a free hand, or in place of the plain version of the same thing. -1 means nowhere. */
export function slotFor(g: Game, p: Player, item: Item): number {
  if (p.items.length < CFG.maxItems) return p.items.length
  return item.cursed ? p.items.findIndex((i) => g.items[i]?.kind === item.kind && !g.items[i].cursed) : -1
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
