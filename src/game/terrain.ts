import { CFG } from './config'
import { ahead, angleTo, dist, turn } from './geometry'
import type { Game, Tree, Vec } from './types'

/** Trees that stand right now, not broken or still to grow. */
export const treesUp = (g: Game): Tree[] => g.trees.filter((t) => t.growsAt !== null && g.time >= t.growsAt)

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
    .filter((t) => t.along > 0 && t.across <= w / 2 + CFG.tree.r / 2)
    .sort((a, b) => a.along - b.along)[0]
}

/** Moves something this wide out of any tree it's in. */
export function clearOfTrees(g: Game, pos: Vec, r: number): Vec {
  const t = treesUp(g).find((t) => dist(t.pos, pos) < r + CFG.tree.r)
  return t ? ahead(t.pos, angleTo(t.pos, pos), r + CFG.tree.r) : pos
}
