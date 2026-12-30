import { CFG } from '../src/game/config'
import { ahead } from '../src/game/geometry'
import { addPlayer, newGame, startRun } from '../src/game/sim'
import type { Game, ItemKind, MonsterKind, Vec } from '../src/game/types'

export const look = { name: 'Bo', hat: 0, outfit: 0, weapon: 0 }

/** A started fight with the boss at the center facing +z and everyone in reach of it. */
export function fight(...ids: string[]): Game {
  const g = newGame()
  for (const id of ids) addPlayer(g, id, look)
  startRun(g, () => 0)
  g.boss.pos = { x: 0, z: 0 }
  g.boss.angle = 0
  for (const id of ids) g.players[id].pos = { x: 0, z: 3 }
  return g
}

/** The same fight against a later monster. */
export function become(g: Game, kind: MonsterKind, stage = { crustjaw: 0, cursed: 1, mourngale: 2, stag: 2, gnawdeep: 2, tollkeeper: 3 }[kind]): Game {
  g.stage = stage
  g.run[stage] = kind
  g.boss.kind = kind
  return g
}

export function give(g: Game, id: string, kind: ItemKind): string {
  const itemId = `test-${g.nextId++}`
  g.items[itemId] = { id: itemId, kind, pos: null, claims: [] }
  g.players[id].items.push(itemId)
  return itemId
}

export function drop(g: Game, kind: ItemKind, pos: Vec): string {
  const itemId = `test-${g.nextId++}`
  g.items[itemId] = { id: itemId, kind, pos, claims: [] }
  return itemId
}

export const behindBoss = (g: Game) => ahead(g.boss.pos, g.boss.angle + Math.PI, 3)
export const far: Vec = { x: 0, z: CFG.arena }

/** The same fight against a mecha variant. */
export function mecha(g: Game, kind: MonsterKind): Game {
  become(g, kind)
  g.boss.mecha = true
  return g
}
