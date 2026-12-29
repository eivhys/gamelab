import { CFG, MECHA, MONSTERS, type Monster, baseOf } from './config'
import type { Ability, Boss } from './types'

/** Whether a mecha weapon still works: it's this monster's, and the part that carries it holds. */
export const armed = (b: Boss, a: Ability): boolean => b.mecha && baseOf(b.kind) === MECHA[a].on && b.parts[MECHA[a].part] > 0

/** Attacks that a weapon adds to its monster's own, and their odds before they're scaled. */
const MOVES: Partial<Record<Ability, Monster['moves'][number]>> = { missiles: ['hail', 0.3], flame: ['roar', 0.15], sonar: ['sonar', 0.25], searchlight: ['beam', 0.25] }

/** The monster's numbers and attacks as they are right now. A mecha one is faster, always has a temper, and uses the weapons it has left. */
export function monsterOf(b: Boss): Monster {
  const m = MONSTERS[b.kind]
  if (!b.mecha) return m
  const { walk, turn, gap, rage } = MONSTERS.cursed
  // The cursed Crustjaw is the measure for speed, and the others are fast already.
  const fast = b.kind === 'cursed' ? {} : b.kind === 'crustjaw' ? { walk, turn, gap, rage } : { walk: m.walk * CFG.mecha.walk, turn: m.turn * CFG.mecha.turn, gap: m.gap * CFG.mecha.gap }
  const moves = [...m.moves, ...(Object.keys(MOVES) as Ability[]).filter((a) => armed(b, a)).map((a) => MOVES[a]!)]
  const total = moves.reduce((sum, [, odds]) => sum + odds, 0)
  const { bursts } = CFG.attacks.volley
  const { steps, rageSteps } = CFG.attacks.beam
  const chain: Monster['chain'] = { ...m.chain, ...(armed(b, 'gatling') && { volley: [bursts, bursts] }), ...(armed(b, 'searchlight') && { beam: [steps, rageSteps] }) }
  return { ...m, ...fast, temper: true, chain, moves: moves.map(([kind, odds]) => [kind, odds / total]) }
}
