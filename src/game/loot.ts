import { CFG } from './config'
import type { Game, ItemKind, Rng, Vec } from './types'

export function addItem(g: Game, kind: ItemKind, pos: Vec | null): string {
  const id = `i${g.nextId++}`
  g.items[id] = { id, kind, pos, claims: [] }
  return id
}

/** Puts everything the team holds or left on the ground, plus a charm, into one pool. */
export function openSplit(g: Game): void {
  for (const p of Object.values(g.players)) p.items = []
  for (const i of Object.values(g.items)) Object.assign(i, { pos: null, claims: [] })
  addItem(g, 'charm', null)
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
}
