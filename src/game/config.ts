import type { Ability, AttackKind, DamageType, Fight, LootKind, MonsterKind, Part, Rng, Starter, UpgradeKind, Weapon } from './types'

const rad = (deg: number) => (deg * Math.PI) / 180

/** Every tuning number in the game. Distances are world units, times are seconds. */
export const CFG = {
  maxPlayers: 4,
  maxItems: 2,
  arena: 12,
  walk: 5,
  dodge: { distance: 4, time: 0.25, cooldown: 1, minCooldown: 0.5 },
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
    fan: { damage: 75, cooldown: 4, reach: 11, threat: 1, crowd: 99 },
    cage: { damage: 70, cooldown: 7, reach: 5, threat: 1, crowd: 99 },
    beak: { damage: 120, cooldown: 6, reach: 7, threat: 1, crowd: 99 },
    hooves: { damage: 85, cooldown: 5, reach: 4.6, threat: 1, crowd: 99 },
    /** Damage each time its fire burns something. */
    cloak: { damage: 14, cooldown: 9, reach: 0, threat: 1, crowd: 0 },
    /** Damage of a full draw. */
    bow: { damage: 115, cooldown: 4, reach: 14, threat: 1, crowd: 99 },
    claws: { damage: 105, cooldown: 6, reach: 4.6, threat: 1, crowd: 99 },
    plate: { damage: 110, cooldown: 7, reach: 9, threat: 1, crowd: 99 },
    /** Only a decoy. */
    skull: { damage: 0, cooldown: 11, reach: 0, threat: 1, crowd: 0 },
    chain: { damage: 90, cooldown: 4, reach: 8, threat: 1, crowd: 99 },
    grave: { damage: 160, cooldown: 8, reach: 4.4, threat: 1, crowd: 99 },
    bell: { damage: 100, cooldown: 8, reach: 6.5, threat: 1, crowd: 99 },
  } satisfies Record<Weapon, { damage: number; cooldown: number; reach: number; threat: number; crowd: number }>,
  /** Seconds to a full draw, and how much of the damage a shot without one does. */
  bow: { draw: 1.2, snap: 0.3 },
  hooves: { distance: 5, time: 0.45 },
  /** How long it leaves fire behind, how far apart, and how long each flame lasts. */
  cloak: { time: 3, gap: 1, burn: 4 },
  /** `trail` and `ember` are how many seconds the stag's fire burns, and `every` is the time between burns. */
  fire: { damage: 4, every: 0.5, r: 1.1, gap: 1.7, trail: 5, ember: 3.5 },
  tree: { count: 5, ring: 8, r: 0.6, regrow: 5, fall: 4 },
  /** `max` is how many boulders cave-ins leave, `stay` how long a thrown one lasts, and `fly` how long the throw takes. */
  rock: { r: 0.9, max: 4, stay: 6, fly: 0.3 },
  /** Radius, seconds from the first crack to the landing, how many of those come after the ground is gone, and seconds of light from a mushroom. */
  cave: { r: 7, fall: 2.4, land: 0.6, glow: 6 },
  burrow: { walk: 6, time: 2.2, least: 0.9 },
  /** Digging with the claws: how far and how fast. */
  claws: { distance: 7, time: 0.8 },
  skull: { time: 4 },
  /** What hunters do to be heard, and how fast it's forgotten. `step` is per unit walked. */
  noise: { step: 0.2, swing: 1, loot: 2, halfLife: 2 },
  /** How far a hunter's middle stays from a tree. */
  hunterR: 0.4,
  partBonus: 2,
  cageHeal: 20,
  /** How much faster the grave chain tears wounds. */
  chainTear: 3,
  /** Seconds the funeral bell takes off the cooldown of all other loot nearby. */
  bellCut: 1.5,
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
  /** How thick a fallen boss is at its head. */
  headR: 1.1,
  /** The tail's hitbox: a line behind the boss, from its body to the tip, and how thick it is. */
  tail: { from: 1.3, to: 4.2, r: 0.5 },
  charmHeal: 60,
  blockRadius: 2.5,
  attacks: {
    slam: { r: 2.5, windup: 1.3, damage: 35 },
    charge: { w: 2.4, length: 9, windup: 1.5, damage: 45, repeat: 0.75 },
    /** Runs across the whole arena, or into a tree. */
    stampede: { w: 2.6, windup: 1.3, damage: 32, repeat: 0.9 },
    /** Runs into a wall and bounces off. */
    rampage: { w: 2.6, windup: 1.4, damage: 30, repeat: 0.85 },
    /** Bursts out of the ground. */
    burrow: { r: 2.4, windup: 0.9, damage: 32 },
    /** Saw antlers fly along two lanes instead. They start `sawSide` to each side of the monster, cross at its prey, and come back after `repeat`. */
    toss: { r: 5, half: rad(65), windup: 1.1, damage: 26, sawW: 1.4, sawSide: 1.2, repeat: 0.9 },
    sweep: { r: 5, half: rad(60), windup: 1.1, damage: 30 },
    glitch: { r: 2.5, windup: 1.3, damage: 35, repeat: 0.9 },
    /** Leaps onto a hunter. */
    dive: { r: 2.6, windup: 1.1, damage: 35, repeat: 0.8 },
    /** Razor feathers in a fan of lanes. A gatling fires `bursts` fans, `sweep` radians apart. */
    volley: { w: 1.5, length: 15, gap: 0.42, lanes: 3, rageLanes: 5, windup: 1.2, damage: 30, repeat: 0.8, bursts: 3, sweep: 0.63 },
    /** Hurts everyone except those right next to it or far away. */
    shriek: { inner: 3, r: 9.5, windup: 1.4, damage: 35 },
    /** Hands burst out of the ground under every hunter. */
    grasp: { r: 1.7, windup: 1.1, damage: 25, repeat: 0.8 },
    /** Rings that spread outward, one after another. */
    toll: { rings: [[0, 3.6], [3.6, 6.4], [6.4, 9.4]], windup: 1.3, damage: 30, repeat: 0.8 },
    /** Drops chase the hunters while others land at random. Rows sweep the arena, each with a gap to stand in. Drops are indexed by player count - 1. */
    hail: { r: 1.7, windup: 1, damage: 16, drops: [4, 6, 8, 10], rageDrops: [6, 9, 12, 14], step: 0.3, strays: 2, rows: 6, rowStep: 0.55, rowGap: 3.6, spacing: 3 },
    /** Does no damage, but stuns. */
    roar: { r: 7, loud: 9.5, windup: 1.1, damage: 0 },
    /** Follows a mecha Crustjaw's roar, sooner than the stun ends. `ring` is how far out it leaves fire. */
    flame: { r: 7, windup: 0.7, damage: 35, ring: 5 },
    bite: { r: 0.95, windup: 0.7, damage: 8 },
    /** Covers the arena, and hurts only hunters who did anything since the warning appeared. */
    sonar: { windup: 1.6, damage: 30, grace: 0.5 },
    /** A searchlight: a lane from the monster outward that turns `step` radians at a time. */
    beam: { w: 2, windup: 1.2, damage: 30, repeat: 0.45, step: 0.5, steps: 8, rageSteps: 10 },
    /** Left behind while tunneling, one every `every` seconds. */
    mine: { r: 1.6, windup: 2.5, damage: 30, every: 0.4 },
  } satisfies Record<AttackKind, { windup: number; damage: number; [k: string]: number | number[] | number[][] }>,
  /** Odds that an attack leads into another one, normally and in a rage, and how much shorter the second one's warning is. */
  combo: { odds: [0.25, 0.75], windup: 0.8 },
  /** After a part breaks, some bosses rest less, wind up faster, and walk faster for a while. Time is indexed by player count - 1. */
  frenzy: { time: [4, 6, 10, 12],  gap: 0.2, windup: 0.75, walk: 1.6 },
  stun: {
    roar: 1,
    down: 1,
    /** Seconds after getting up in which nothing hurts you. */
    safe: 1,
    /** Seconds after a stun before the next one. */
    immune: 5,
    /** How far a knockdown throws you, and how quickly. */
    push: 3,
    pushTime: 0.3,
  },
  /** Small monsters that some bosses call. Each one shields its boss. */
  swarm: {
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
  /** Loot from the cursed Crustjaw and everything after it. */
  cursedLoot: { damage: 1.4, whipReach: 6.5, bash: 0.5, maxCharge: 3, lanceCut: 0.5 },
  /** How much one pick of each upgrade adds. Tough is health, daredevil is seconds, and the rest are parts of 1. */
  upgrades: { tough: 30, strong: 0.2, savage: 0.2, quick: 0.15, light: 0.1, breaker: 0.3, caretaker: 0.5, daredevil: 1 } satisfies Record<UpgradeKind, number>,
  lightDodge: 0.25,
  caretakerRevive: 0.4,
  offers: 3,
  resist: 0.25,
  resistOff: 10,
  weakReturn: 15,
  taunt: 4,
  lootTime: 45,
  /** How much each fight after the fourth multiplies health and damage. */
  deep: { hp: 1.15, damage: 1.08 },
  /** How much faster the mecha variants of fast monsters walk and turn, and how much shorter they rest. */
  mecha: { walk: 1.2, turn: 1.2, gap: 0.8 },
  /** How far a magnet toll drags a hunter, and how long that takes. */
  magnet: { pull: 4, time: 0.4 },
  /** A beating heart comes with every this many splits, starting with the second. */
  heartEvery: 4,
}

/** Attacks that stun, and how. */
export const STUNS: Partial<Record<AttackKind, 'roar' | 'down'>> = { roar: 'roar', shriek: 'roar', sweep: 'down', charge: 'down', stampede: 'down', rampage: 'down', burrow: 'down', toss: 'down', dive: 'down' }

/** Starting weapons, in the order the lobby lists them. */
export const STARTERS: Starter[] = ['longsword', 'hammer', 'flail', 'lantern']
/** Damage types of loot, which the boss can learn to resist. */
export const TYPE_OF: Record<Exclude<Weapon, Starter>, DamageType> = {
  whip: 'slash', shield: 'blunt', lance: 'pierce',
  fan: 'slash', cage: 'blunt', beak: 'pierce',
  hooves: 'slash', cloak: 'blunt', bow: 'pierce',
  claws: 'slash', plate: 'blunt', skull: 'pierce',
  chain: 'slash', grave: 'blunt', bell: 'pierce',
}
/** The damage type that breaks each part twice as fast. */
export const WEAK_TO: Record<Part, DamageType> = { tail: 'slash', shell: 'blunt', horn: 'blunt' }
const CRUSTJAW: Record<Part, LootKind> = { tail: 'whip', shell: 'shield', horn: 'lance' }
/** What each monster's parts turn into. */
export const DROPS: Record<MonsterKind, Record<Part, LootKind>> = {
  crustjaw: CRUSTJAW,
  cursed: CRUSTJAW,
  mourngale: { tail: 'fan', shell: 'cage', horn: 'beak' },
  stag: { tail: 'hooves', shell: 'cloak', horn: 'bow' },
  gnawdeep: { tail: 'claws', shell: 'plate', horn: 'skull' },
  tollkeeper: { tail: 'chain', shell: 'grave', horn: 'bell' },
}

/** How far a toppled boss rolls onto its side, in radians. Its head lands to its right. */
export const FALL = 1.2

export type Monster = {
  name: string
  /** Where it lies after a fall: its head (sideways, forward) and how far its tail shifts sideways. */
  lying: { head: [number, number]; tail: number }
  walk: number
  /** Radians per second. Slow enough that you can run around it. */
  turn: number
  /** Seconds of rest between attacks. */
  gap: number
  /** Attacks and their odds. All of them also sweep their tail at anyone behind. */
  moves: [Exclude<AttackKind, 'bite' | 'sweep' | 'flame' | 'mine'>, number][]
  /** Roars at these parts of its health. */
  roars: number[]
  /** Below this part of its health, it rests less and winds up faster. */
  rage?: { at: number; gap: number; windup: number }
  /** Hunts the loudest hunter instead of the one who drew its attention. */
  blind?: true
  /** Breaks the ground at this part of its health. */
  caveAt?: number
  /** Circles its prey instead of standing next to it. */
  prowls?: true
  /** Goes wild after a part breaks. */
  temper?: true
  /** What an attack, or the last of a chain of them, can lead into. */
  combos: Partial<Record<AttackKind, Exclude<AttackKind, 'bite' | 'hail' | 'burrow' | 'flame' | 'sonar' | 'mine' | 'beam'>>>
  /** How many of an attack come in a row, normally and in a rage. */
  chain?: Partial<Record<AttackKind, [number, number]>>
  /** Calls small monsters at these parts of its health. */
  swarm?: { name: string; at: number[]; hp: number }
}

export const MONSTERS: Record<MonsterKind, Monster> = {
  crustjaw: { name: 'Old Crustjaw', lying: { head: [2, 1.9], tail: 1.8 }, walk: 2, turn: 1.1, gap: 1.6, moves: [['slam', 0.6], ['charge', 0.4]], roars: [0.66, 0.33], combos: { charge: 'sweep' } },
  cursed: {
    name: 'Cursed Crustjaw', lying: { head: [2, 1.9], tail: 1.8 }, walk: 3, turn: 1.5, gap: 0.8,
    moves: [['slam', 0.35], ['charge', 0.3], ['glitch', 0.35]],
    roars: [0.6, 0.3],
    rage: { at: 0.5, gap: 0.45, windup: 0.85 },
    chain: { charge: [2, 3] },
    combos: { charge: 'sweep' },
    swarm: { name: 'crustling', at: [0.75, 0.5, 0.25], hp: CFG.swarm.hp },
  },
  mourngale: {
    name: 'Mourngale', lying: { head: [3.6, 2], tail: 1.8 }, walk: 3.8, turn: 1.8, gap: 0.8,
    moves: [['dive', 0.3], ['volley', 0.2], ['shriek', 0.2], ['hail', 0.3]],
    temper: true,
    roars: [0.65, 0.3],
    rage: { at: 0.5, gap: 0.45, windup: 0.85 },
    chain: { dive: [2, 3] },
    combos: { dive: 'volley' },
  },
  stag: {
    name: 'Hollow Stag', lying: { head: [4.4, 2.2], tail: 1.5 }, walk: 4, turn: 2, gap: 1,
    moves: [['stampede', 0.35], ['toss', 0.2], ['hail', 0.25], ['dive', 0.2]],
    prowls: true,
    temper: true,
    roars: [0.65, 0.3],
    chain: { stampede: [1, 2] },
    combos: { stampede: 'toss', dive: 'toss' },
  },
  gnawdeep: {
    name: 'The Gnawdeep', lying: { head: [1.4, 2.4], tail: 1.1 }, walk: 2.6, turn: 1.4, gap: 0.9,
    moves: [['burrow', 0.35], ['rampage', 0.25], ['hail', 0.25], ['roar', 0.15]],
    blind: true,
    caveAt: 0.7,
    temper: true,
    roars: [0.45, 0.2],
    chain: { burrow: [1, 2], rampage: [3, 4] },
    combos: { burrow: 'rampage', rampage: 'sweep' },
  },
  tollkeeper: {
    name: 'The Tollkeeper', lying: { head: [4.1, 0.9], tail: 0.7 }, walk: 1.7, turn: 1, gap: 0.9,
    moves: [['grasp', 0.3], ['toll', 0.3], ['slam', 0.1], ['hail', 0.3]],
    temper: true,
    roars: [0.65, 0.4],
    rage: { at: 0.5, gap: 0.5, windup: 0.85 },
    chain: { grasp: [3, 4], toll: [3, 3] },
    combos: { grasp: 'slam', slam: 'sweep' },
    swarm: { name: 'mourner', at: [0.8, 0.55, 0.3], hp: 100 },
  },
}
/** Each fight of a run multiplies CFG.bossHp, CFG.partHp, and all damage, whichever monster it is. */
export const STAGES = [{ hp: 1, damage: 1 }, { hp: 1.5, damage: 1 }, { hp: 2.8, damage: 1.2 }, { hp: 3.8, damage: 1.3 }]
/** Two of these come between the first and the last monster. */
export const MIDDLE: MonsterKind[] = ['cursed', 'mourngale', 'stag', 'gnawdeep']
/** The first four fights. Everything after them comes from nextFight. */
export function newRun(rng: Rng): MonsterKind[] {
  const left = [...MIDDLE]
  const draw = () => left.splice(Math.floor(rng() * left.length), 1)[0]
  return ['crustjaw', draw(), draw(), 'tollkeeper']
}
/** How much stronger the monster of a fight is. Past the table, it keeps growing. */
export function stageOf(stage: number): { hp: number; damage: number } {
  const last = STAGES.length - 1
  const deep = Math.max(0, stage - last)
  const { hp, damage } = STAGES[Math.min(stage, last)]
  return { hp: hp * CFG.deep.hp ** deep, damage: damage * CFG.deep.damage ** deep }
}

/** The cursed Crustjaw is the same animal as the plain one. */
export const baseOf = (kind: MonsterKind): Exclude<MonsterKind, 'cursed'> => (kind === 'cursed' ? 'crustjaw' : kind)
/** Monsters that have a mecha variant. */
export const MECHAS: MonsterKind[] = ['crustjaw', 'mourngale', 'stag', 'gnawdeep', 'tollkeeper']
/** Which monster carries each mecha weapon, and on which part. Breaking the part takes the weapon away. */
export const MECHA: Record<Ability, { on: Exclude<MonsterKind, 'cursed'>; part: Part }> = {
  missiles: { on: 'crustjaw', part: 'shell' }, flame: { on: 'crustjaw', part: 'horn' },
  afterburner: { on: 'mourngale', part: 'tail' }, gatling: { on: 'mourngale', part: 'shell' },
  saws: { on: 'stag', part: 'horn' }, rocket: { on: 'stag', part: 'tail' },
  sonar: { on: 'gnawdeep', part: 'horn' }, mines: { on: 'gnawdeep', part: 'tail' },
  searchlight: { on: 'tollkeeper', part: 'tail' }, magnet: { on: 'tollkeeper', part: 'horn' },
}
const MECHA_NAMES: Record<MonsterKind, string> = {
  crustjaw: 'Mecha Crustjaw', cursed: 'Cursed Mecha Crustjaw', mourngale: 'Mecha Mourngale', stag: 'Mecha Stag', gnawdeep: 'Mecha Gnawdeep', tollkeeper: 'Mecha Tollkeeper',
}
export const nameOf = (f: { kind: MonsterKind; mecha?: boolean }): string => (f.mecha ? MECHA_NAMES[f.kind] : MONSTERS[f.kind].name)

/**
 * The monster after the first four: a variant the team hasn't met in this pool yet.
 * The first pool is every mecha variant, and the cursed Crustjaw for teams that didn't meet it.
 * Every pool after that swaps the cursed Crustjaw for its mecha variant.
 */
export function nextFight(run: Fight[], rng: Rng): Fight {
  const mechas: Fight[] = MECHAS.map((kind) => ({ kind, mecha: true }))
  const first: Fight[] = [...mechas, ...(run.slice(1, 3).some((f) => f.kind === 'cursed') ? [] : [{ kind: 'cursed' as const }])]
  const later: Fight[] = [...mechas, ...(MECHAS.includes('crustjaw') ? [{ kind: 'cursed' as const, mecha: true as const }] : [])]
  const deep = run.slice(STAGES.length)
  const used = later.length ? (deep.length - first.length) % later.length : 0
  const [pool, met] = deep.length < first.length ? [first, deep] : [later, used ? deep.slice(-used) : []]
  const left = pool.filter((f) => !met.some((m) => m.kind === f.kind && !m.mecha === !f.mecha))
  return left[Math.floor(rng() * left.length)] ?? { kind: 'cursed' }
}
