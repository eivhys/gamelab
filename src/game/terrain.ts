import { CFG } from './config'
import { ahead, angleTo, dist, turn } from './geometry'
import type { Game, Tree, Vec } from './types'

/** Whether everyone is past the hole and in the cave. */
export const inCave = (g: Game) => g.caveAt !== null && g.time >= g.caveAt - CFG.cave.land
/** How far from the center anyone can go. */
export const arenaOf = (g: Game) => (inCave(g) ? CFG.cave.r : CFG.arena)
/** Glowing mushrooms along the wall of the cave. */
export const SHROOMS: Vec[] = [0, 1, 2, 3, 4].map((i) => ahead({ x: 0, z: 0 }, 0.6 + (i / 5) * Math.PI * 2, CFG.cave.r + 0.3))

export const sizeOf = (t: Tree) => (t.rock ? CFG.rock.r : CFG.tree.r)
/** Trees and boulders that stand right now, not broken or still to come. */
export const treesUp = (g: Game): Tree[] => g.trees.filter((t) => t.growsAt !== null && g.time >= t.growsAt && g.time < (t.until ?? Infinity))

/** Whether a boulder stands between the boss and this spot. */
export function covered(g: Game, at: Vec): boolean {
  const from = g.boss.pos
  const far = dist(from, at)
  return treesUp(g).some((t) => {
    const off = turn(angleTo(from, t.pos), angleTo(from, at))
    const d = dist(from, t.pos)
    return t.rock && d < far && Math.abs(off) < Math.PI / 2 && Math.abs(Math.sin(off)) * d <= CFG.rock.r
  })
}

/** A ring of trees. Without a turn, none of them is where the hunters or the boss start. */
export const plant = (growsAt: number, turned = 0): Tree[] =>
  Array.from({ length: CFG.tree.count }, (_, i) => ({ pos: ahead({ x: 0, z: 0 }, turned + ((i + 0.5) / CFG.tree.count) * Math.PI * 2, CFG.tree.ring), growsAt }))

/** The first tree in the way of something this wide, and how far off it is. */
export function treeAhead(g: Game, from: Vec, angle: number, w: number): { tree: Tree; along: number } | undefined {
  return treesUp(g)
    .map((tree) => {
      const off = turn(angleTo(from, tree.pos), angle)
      const d = dist(from, tree.pos)
      return { tree, along: Math.cos(off) * d, across: Math.abs(Math.sin(off)) * d }
    })
    .filter((t) => t.along > 0 && t.across <= w / 2 + sizeOf(t.tree) / 2)
    .sort((a, b) => a.along - b.along)[0]
}

/** Moves something this wide out of any tree it's in. */
export function clearOfTrees(g: Game, pos: Vec, r: number): Vec {
  const t = treesUp(g).find((t) => dist(t.pos, pos) < r + sizeOf(t))
  return t ? ahead(t.pos, angleTo(t.pos, pos), r + sizeOf(t)) : pos
}
