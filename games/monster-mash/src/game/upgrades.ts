import { CFG, TYPE_OF } from './config'
import type { Player, UpgradeKind, Weapon } from './types'

const picks = (p: Player, u: UpgradeKind) => p.upgrades.filter((x) => x === u).length
const boost = (p: Player, u: UpgradeKind) => 1 + picks(p, u) * CFG.upgrades[u]
const isLoot = (w: Weapon) => Object.hasOwn(TYPE_OF, w)

export const maxHp = (p: Player) => CFG.hp + picks(p, 'tough') * CFG.upgrades.tough
export const damageBoost = (p: Player, w: Weapon) => boost(p, isLoot(w) ? 'savage' : 'strong')
export const cooldownOf = (p: Player, w: Weapon) => CFG.weapons[w].cooldown / (isLoot(w) ? boost(p, 'quick') : 1)
export const walkSpeed = (p: Player) => CFG.walk * boost(p, 'light')
// Capped, because a dodge that recharges as fast as it lasts can't be hit at all.
export const dodgeCooldown = (p: Player) => Math.max(CFG.dodge.minCooldown, CFG.dodge.cooldown / (1 + picks(p, 'light') * CFG.lightDodge))
export const partBoost = (p: Player) => boost(p, 'breaker')
export const healBoost = (p: Player) => boost(p, 'caretaker')
export const reviveSpeed = (p: Player) => 1 + picks(p, 'caretaker') * CFG.caretakerRevive
export const dodgeReward = (p: Player) => CFG.risk.dodge + picks(p, 'daredevil') * CFG.upgrades.daredevil
