export type Vec = { x: number; z: number }
export type Phase = 'lobby' | 'fight' | 'loot' | 'result'
export type MonsterKind = 'crustjaw' | 'cursed' | 'mourngale' | 'stag' | 'gnawdeep' | 'tollkeeper'
/** One fight of a run: a monster, or its mecha variant. */
export type Fight = { kind: MonsterKind; mecha?: true }
/** A weapon bolted onto a mecha monster. */
export type Ability = 'missiles' | 'flame' | 'afterburner' | 'gatling' | 'saws' | 'rocket' | 'sonar' | 'mines' | 'searchlight' | 'magnet'
export type DamageType = 'slash' | 'blunt' | 'pierce'
export type Part = 'tail' | 'shell' | 'horn'
export type HitPart = Part | 'weak' | 'body'
/** Loot that hits things, by the monster that drops it. */
export type LootKind = 'whip' | 'shield' | 'lance' | 'fan' | 'cage' | 'beak' | 'hooves' | 'cloak' | 'bow' | 'claws' | 'plate' | 'skull' | 'chain' | 'grave' | 'bell'
export type ItemKind = LootKind | 'charm' | 'heart'
export type UpgradeKind = 'tough' | 'strong' | 'savage' | 'quick' | 'light' | 'breaker' | 'caretaker' | 'daredevil'
export type Starter = 'longsword' | 'hammer' | 'flail' | 'lantern'
export type Weapon = Starter | LootKind
export type Look = { name: string; hat: number; outfit: number; weapon: number }
export type Rng = () => number

export type Player = {
  id: string
  look: Look
  color: number
  pos: Vec
  /** Radians. 0 faces +z, positive turns toward +x. */
  aim: number
  hp: number
  statue: boolean
  fellAt: number
  reviveProgress: number
  blocking: boolean
  /** Item ids, at most two. */
  items: string[]
  ready: boolean
  /** How much of the boss's attention this player has drawn. */
  threat: number
  /** How loud this player has been lately. Blind monsters hunt by it. */
  noise: number
  /** Deals extra damage until this game time. */
  buffUntil: number
  /** A roar makes a hunter cower, and heavy blows knock them down. */
  stun: { kind: 'roar' | 'down'; until: number }
  autoRevive: boolean
  /** Game time at which each item (by id) or starting weapon (by name) can hit again. */
  cooldowns: Record<string, number>
  /** The ember cloak leaves fire behind until this game time. */
  cloakUntil: number
  /** Digs underground, out of harm's way, until this game time. */
  underUntil: number
  /** Recent attack ids that already hurt this player or were a close call. */
  hurtBy: number[]
  /** Upgrades picked so far. They last for the run. */
  upgrades: UpgradeKind[]
  /** This split's choices, and which one is picked. */
  offers: UpgradeKind[]
  pick: UpgradeKind | null
  stats: { damage: number; revives: number; falls: number }
}

export type Item = { id: string; kind: ItemKind; pos: Vec | null; claims: string[]; cursed?: true; /** Hits a cursed shield has soaked up for its next bash. */ charge?: number }

export type Zone =
  | { shape: 'circle'; at: Vec; r: number }
  | { shape: 'lane'; from: Vec; to: Vec; w: number }
  | { shape: 'ring'; at: Vec; inner: number; r: number }
  | { shape: 'many'; zones: Zone[] }
  | { shape: 'arc'; at: Vec; angle: number; half: number; r: number }

export type AttackKind = 'slam' | 'charge' | 'stampede' | 'rampage' | 'burrow' | 'toss' | 'sweep' | 'glitch' | 'dive' | 'volley' | 'shriek' | 'grasp' | 'toll' | 'hail' | 'roar' | 'bite' | 'flame' | 'sonar' | 'mine' | 'beam'
export type Attack = {
  id: number
  kind: AttackKind
  zone: Zone
  windup: number
  damage: number
  /** Follows straight after another attack. */
  echo?: boolean
  /** Ends a combo. */
  finisher?: true
  /** A mecha weapon's second pass: saws on their way back, or a stampede off the wall. */
  back?: true
  /** The crustling that's biting. */
  mob?: string
}

/** A crustling. Its bite is the id of the attack it's winding up. */
export type Mob = { id: string; pos: Vec; angle: number; hp: number; emergesAt: number; readyAt: number; bite: number | null }

/**
 * A dead tree. It stands from the time it grows until something breaks it, which makes the time null.
 * A rock is a boulder instead, which is gone for good once it breaks. Boulders that hunters threw crumble after a while.
 */
export type Tree = { pos: Vec; growsAt: number | null; rock?: true; until?: number; by?: string }
/** Ghost fire on the ground. It burns monsters if a hunter lit it, and hunters if not. */
export type Fire = { id: number; pos: Vec; r: number; from: number; until: number; by?: string }

export type Boss = {
  kind: MonsterKind
  /** A mecha variant: faster, and armed with a weapon on two of its parts. */
  mecha: boolean
  pos: Vec
  angle: number
  hp: number
  maxHp: number
  parts: Record<Part, number>
  partMax: number
  /** Focused damage tears a spot open. It's open until one time, then tough until another. */
  wounds: Record<Part, { tear: number; openUntil: number; toughUntil: number }>
  /** Damage it takes to tear a wound. */
  tearAt: number
  toppledUntil: number
  toppleReadyAt: number
  /** Follow-up attacks still to come in the current chain. */
  chain: number
  /** How many follow-ups the chain started with. */
  chainFrom: number
  /** Things still to fall from the sky, one after another. `angle` is where rows of them sweep. */
  hail: { left: number; nextAt: number; angle: number } | null
  /** Tunnels after its prey until this time at the latest, and stays under until it bursts out. */
  under: number | null
  /** A broken part makes some bosses go wild until this time. */
  enragedUntil: number
  /** Roar points passed so far. */
  roars: number
  /** Swarms called so far. */
  waves: number
  weakHp: number
  weakBackAt: number
  resist: DamageType | null
  resistOffUntil: number
  target: string | null
  targetUntil: number
  attack: Attack | null
  attackEnds: number
  nextAttackAt: number
  /** Recent attacks, so late "hurt" reports still find their damage. */
  recent: Attack[]
}

export type Game = {
  phase: Phase
  /** The monsters of this run so far, in order. It grows by one each time the last one is beaten. */
  run: MonsterKind[]
  /** Which fights of the run are against a mecha variant. */
  mecha: boolean[]
  /** Which monster of the run the team is on. */
  stage: number
  time: number
  phaseEnds: number | null
  players: Record<string, Player>
  boss: Boss
  items: Record<string, Item>
  mobs: Record<string, Mob>
  trees: Tree[]
  /** When everyone lands in the cave, if the ground gave way. */
  caveAt: number | null
  /** The cave's mushrooms shine until this time. */
  glowUntil: number
  /** An echo skull that monsters chase instead of hunters. */
  decoy: { pos: Vec; until: number } | null
  fires: Fire[]
  /** When fire can burn each hunter again, and when each hunter's own fire can burn monsters again. */
  burnAt: Record<string, number>
  /** Recent bites, so late "hurt" reports still find their damage. */
  bites: Attack[]
  dealt: Record<DamageType, number>
  firstBroken: Part | null
  nextId: number
}

export type GameEvent =
  | { e: 'attack'; attack: Attack }
  | { e: 'bite'; attack: Attack }
  | { e: 'swarm' }
  | { e: 'mobhit'; by: string; weapon: Weapon; id: string; pos: Vec; amount: number; killed: boolean; cursed?: true; pulled?: true }
  | { e: 'break'; part: HitPart }
  | { e: 'swing'; by: string; weapon: Weapon; cursed?: true }
  /** `strong` means the weapon's type suits the part, which takes double damage. */
  | { e: 'hit'; by: string; weapon: Weapon; part: HitPart; amount: number; resisted: boolean; strong: boolean; wound: 'open' | 'tough' | 'burst' | null; cursed?: true }
  | { e: 'wound'; by: string; part: Part; state: 'open' | 'burst' }
  /** The boss falls over, which calls off its attack. */
  | { e: 'topple'; /** The tree or boulder it ran into. */ tree?: Vec; rock?: true }
  /** It digs in, or the ground gives way under everyone. */
  | { e: 'dig' | 'collapse' }
  /** Someone hit a mushroom. */
  | { e: 'glow'; pos: Vec }
  | { e: 'enrage' | 'calm' }
  /** A magnet drags every hunter toward this spot. */
  | { e: 'pull'; to: Vec }
  | { e: 'burn'; id: string; amount: number }
  | { e: 'heal'; by: string; weapon: 'lantern' | 'charm' | 'cage'; amount: number; ids: string[] }
  /** A risk that took `cut` seconds off this player's item cooldowns. */
  | { e: 'risk'; id: string; kind: 'dodge' | 'greed'; cut: number }
  /** A perk took `cut` seconds off one item's cooldown. */
  | { e: 'recharge'; id: string; item: string; cut: number }
  | { e: 'block'; id: string; charge: number }
  /** `from` is where the blow came from. */
  | { e: 'stun'; id: string; kind: 'roar' | 'down'; from: Vec }
  | { e: 'rescue'; id: string; by: string }
  | { e: 'fall' | 'revive' | 'heart'; id: string }
  | { e: 'phase'; phase: Phase }
