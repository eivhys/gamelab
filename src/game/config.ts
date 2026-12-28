import type { AttackKind, DamageType, ItemKind, Part, Starter, Weapon } from './types'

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
  wound: {
    // Damage to tear one, indexed by player count - 1.
    tear: [120, 220, 320, 400],
    open: 12,
    bonus: 1.6,
    /** Loot closes the wound for this much more damage, and topples the boss. */
    burst: 2.5,
    tough: 12,
    toughness: 0.7,
    topple: 3,
    /** Seconds after getting up before it can fall again. */
    steady: 8,
  },
  rematchHp: 1.5,
  bossWalk: 2,
  /** Radians per second. Slow enough that you can run around it. */
  bossTurn: 1.1,
  bossStop: 2.6,
  // `crowd` is how many crustlings one swing hits.
  weapons: {
    longsword: { damage: 10, cooldown: 0.5, reach: 3.6, threat: 1, crowd: 2 },
    hammer: { damage: 20, cooldown: 1, reach: 3.6, threat: 1, crowd: 1 },
    flail: { damage: 7, cooldown: 0.5, reach: 3.6, threat: 4, crowd: 3 },
    lantern: { damage: 5, cooldown: 0.5, reach: 3.6, threat: 1, crowd: 1 },
    whip: { damage: 60, cooldown: 4, reach: 5, threat: 1, crowd: 99 },
    shield: { damage: 50, cooldown: 5, reach: 3.6, threat: 1, crowd: 99 },
    lance: { damage: 80, cooldown: 6, reach: 7, threat: 1, crowd: 99 },
  } satisfies Record<Weapon, { damage: number; cooldown: number; reach: number; threat: number; crowd: number }>,
  partBonus: 2,
  lantern: { radius: 5, heal: 2, buff: 1.15, buffTime: 4 },
  /** Seconds until half of a player's drawn attention is gone. */
  threatHalfLife: 8,
  /** The boss changes target only for this much more attention. */
  threatLead: 1.1,
  // Allowances for network delay.
  lagReach: 1.5,
  lagTime: 0.1,
  /** Rewards for risky play, in seconds off item cooldowns. `greed` is per second of the weapon's swing time. */
  risk: { window: 0.35, dodge: 2, greed: 1 },
  lanceDash: { distance: 6, time: 0.3 },
  bossBody: 1.6,
  /** The tail's hitbox: a line behind the boss, from its body to the tip, and how thick it is. */
  tail: { from: 1.3, to: 4.2, r: 0.5 },
  charmHeal: 60,
  blockRadius: 2.5,
  attacks: {
    slam: { r: 2.5, windup: 1.3, damage: 35 },
    charge: { w: 2.4, length: 9, windup: 1.5, damage: 45 },
    sweep: { r: 5, half: rad(60), windup: 1.1, damage: 30 },
    glitch: { r: 2.5, windup: 1.3, damage: 35, repeat: 0.9 },
    bite: { r: 0.95, windup: 0.7, damage: 8 },
  } satisfies Record<AttackKind, { windup: number; damage: number; [k: string]: number }>,
  gap: { fight: 1.6, rematch: 0.8 },
  /** The cursed boss. Below `rage` of its health, it winds up faster, rests less, and charges once more. */
  cursed: { walk: 3, turn: 1.5, rage: 0.5, gap: 0.45, windup: 0.85, chain: 2, rageChain: 3, chainWindup: 0.75 },
  /** Crustlings, called at these parts of the cursed boss's health. */
  swarm: {
    at: [0.75, 0.5, 0.25],
    // Indexed by player count - 1.
    count: [3, 5, 6, 8],
    max: 12,
    hp: 30,
    r: 0.5,
    walk: 3,
    near: 1.1,
    emerge: 1.2,
    rest: 1,
    /** How much less damage the boss takes for each living crustling, and at most. */
    shield: 0.1,
    shieldMax: 0.6,
  },
  resist: 0.25,
  resistOff: 10,
  weakReturn: 15,
  taunt: 4,
  lootTime: 45,
}

/** Starting weapons, in the order the lobby lists them. */
export const STARTERS: Starter[] = ['longsword', 'hammer', 'flail', 'lantern']
/** Damage types of loot, which the boss can learn to resist. */
export const TYPE_OF: Record<Exclude<Weapon, Starter>, DamageType> = { whip: 'slash', shield: 'blunt', lance: 'pierce' }
/** The damage type that breaks each part twice as fast. */
export const WEAK_TO: Record<Part, DamageType> = { tail: 'slash', shell: 'blunt', horn: 'blunt' }
export const DROP: Record<Part, Exclude<ItemKind, 'charm'>> = { tail: 'whip', shell: 'shield', horn: 'lance' }
