import type { AttackKind, DamageType, ItemKind, Part, Weapon } from './types'

const rad = (deg: number) => (deg * Math.PI) / 180

/** Every tuning number in the game. Distances are world units, times are seconds. */
export const CFG = {
  maxPlayers: 4,
  maxItems: 2,
  arena: 12,
  walk: 5,
  dodge: { distance: 4, time: 0.25, cooldown: 1 },
  hp: 100,
  revive: { radius: 1.8, time: 3, hp: 50, autoDelay: 2 },
  pickupRadius: 1.2,
  // Indexed by player count - 1.
  bossHp: [1800, 3400, 5000, 6600],
  partHp: [300, 500, 700, 850],
  weakHp: 150,
  rematchHp: 1.5,
  bossWalk: 2,
  bossStop: 2.6,
  weapons: {
    club: { damage: 10, cooldown: 0.5, reach: 3.6 },
    whip: { damage: 60, cooldown: 4, reach: 5 },
    shield: { damage: 50, cooldown: 5, reach: 3.6 },
    lance: { damage: 80, cooldown: 6, reach: 7 },
  } satisfies Record<Weapon, { damage: number; cooldown: number; reach: number }>,
  // Allowances for network delay.
  lagReach: 1.5,
  lagTime: 0.1,
  lanceDash: { distance: 6, time: 0.3 },
  bossBody: 1.6,
  charmHeal: 60,
  blockRadius: 2.5,
  attacks: {
    slam: { r: 2.5, windup: 1.3, damage: 35 },
    charge: { w: 2.4, length: 9, windup: 1.5, damage: 45 },
    sweep: { r: 5, half: rad(60), windup: 1.1, damage: 30 },
    glitch: { r: 2.5, windup: 1.3, damage: 35, repeat: 0.9 },
  } satisfies Record<AttackKind, { windup: number; damage: number; [k: string]: number }>,
  gap: { fight: 1.6, rematch: 1.1 },
  resist: 0.25,
  resistOff: 10,
  weakReturn: 15,
  taunt: 4,
  lootTime: 45,
}

export const TYPE_OF: Record<Exclude<Weapon, 'club'>, DamageType> = { whip: 'slash', shield: 'blunt', lance: 'pierce' }
export const DROP: Record<Part, Exclude<ItemKind, 'charm'>> = { tail: 'whip', shell: 'shield', horn: 'lance' }
