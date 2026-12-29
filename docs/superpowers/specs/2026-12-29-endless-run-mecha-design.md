# Endless run and mecha monsters design

Status: approved 2026-12-29.

This design builds on `2026-12-26-cursed-cartridge-design.md`. Every rule in that document still holds unless this one changes it.

## Intent

The game is live, and a run is fun. A run ends after four fights, though, so a team never learns how far it could have gone.

This version turns the run into a climb. It never ends in a win. It continues until the team falls, and the fight you reached is the score. Past the fourth fight, the team meets hand-made variants of the monsters it already knows: faster, more aggressive, and with new abilities that need new answers.

## Goals

- A run continues until every hunter is a statue. There is no win screen.
- The depth the team reaches is visible during the run, on the result screen, and as a best-ever record.
- Upgrades keep stacking for as long as the run lasts.
- Monsters get stronger with every fight.
- From fight 5, the team fights mecha variants. Each one is hand-made for its monster, with two new abilities.
- Each mecha ability asks for an answer the plain monster doesn't ask for.

## Non-goals

- Cursed variants of Mourngale, the Hollow Stag, the Gnawdeep, and the Tollkeeper. They're the next batch.
- Scenery that changes as the team progresses. It gets its own design after this one.
- A generic trait system that fits any monster. The user chose hand-made variants.
- New loot, new loot perks, or new upgrades.
- Online leaderboards, accounts, or saving a run in progress.

## Anti-goals

- Fights 1 to 4 feel different from today's game.
- A deep fight is the same fight with a longer health bar and nothing new to do.
- A mecha ability can't be read or dodged with 150 ms of delay.
- A mecha weapon stays on after its part is broken off.

## Approaches considered

| Approach | Trade-off | Result |
|---|---|---|
| Trait kits that fit any monster | One kit gives a variant of every monster, and kits stack without extra work. Every mecha monster has the same abilities | Rejected by the user |
| A hand-made variant for each monster | Each fight is tailored. Every variant is separate design and build work, so there are fewer of them | **Chosen by the user** |
| Fully random monsters | Unlimited variety, but no fight has an identity to learn | Rejected |

## The endless run

Decided by the user:

- The run has no end. It's over when the team falls.
- Variants appear after the team has beaten the plain monsters.

Proposed by Claude, and approved in conversation:

- Fights 1 to 4 are unchanged: Old Crustjaw, two of the four middle monsters at random, then the Tollkeeper.
- Beating the Tollkeeper opens a loot split like any other fight.
- From fight 5, each monster is drawn at random from a pool, without repeats, until the pool is empty. Then the pool refills.
  - First pool: the five mecha variants, plus Cursed Crustjaw if the team didn't meet it in fights 2 or 3.
  - Every later pool: the five mecha variants plus Cursed Mecha Crustjaw.
- The split screen names the next monster, as it does today.

Claude's calls, not yet seen by the user:

- **Scaling.** Fights 1 to 4 keep the `STAGES` numbers. Each fight after that multiplies health, part health, and wound toughness by 1.15, and attack damage by 1.08, on top of fight 4. These are starting values in `src/game/config.ts`. Tune them by playing.
- **Upgrades.** One pick per split, as today, with no limit on how often one upgrade stacks. The builder checks each upgrade for a pick count that breaks play, and caps only those.
- **Beating heart.** Today it comes once, after the second fight. In the endless run it comes after fights 2, 6, 10, and so on.
- **Loot from variants.** Mecha monsters drop their base monster's loot as cursed loot: 40% more damage, as the code already does for any cursed item. Only the whip, shield, and lance have perks.
- **Depth on screen.** The fight screen shows "Fight 7". The result screen's heading is "Fell in fight 7 to Mecha Mourngale", above the same stats table.
- **Record.** Each browser remembers the deepest fight it has reached, in local storage, as it remembers the hunter's look. The lobby and the result screen show it. A new record is called out on the result screen. This is a record, not progress: it unlocks nothing.

## Mecha monsters

Decided by the user:

- A mecha monster is as fast and aggressive as the cursed Crustjaw, and has new abilities.
- Mecha Crustjaw fires missiles from its back that blanket the arena.
- Mecha Crustjaw has a flamethrower, so its roar also shoots flames, which makes dodging the roar essential.

Everything else in this section is Claude's proposal. The user approved the table of ten abilities, the rule about breaking parts, and the look.

### Rules for every mecha monster

- It keeps all the attacks, parts, loot, and special rules of its base monster. A mecha Stag still has trees, and a mecha Gnawdeep still falls into the cave.
- **Speed.** Mecha Crustjaw uses the cursed Crustjaw's walk, turn, rest, and rage numbers. The other four are already fast: they walk and turn 20% faster and rest 20% less. These are starting values.
- **Weapons are mounted on parts.** Each of its two abilities belongs to one part. When that part breaks, the ability is gone for the rest of the fight, and the weapon visibly falls off. Breaking a part off any mecha monster enrages it, so the team trades a weapon for a rage. This is new for Mecha Crustjaw and Cursed Mecha Crustjaw, because the plain and the cursed Crustjaw don't enrage. Claude's call: without it, breaking Mecha Crustjaw's weapons would cost nothing.
- **Look.** The base model with steel plating, and its two weapons bolted onto the parts that carry them. No new body.
- **Name.** "Mecha" plus the monster's short name: Mecha Crustjaw, Mecha Mourngale, Mecha Stag, Mecha Gnawdeep, Mecha Tollkeeper.
- Each one gets a one-line tip on the fight screen, like the plain monsters, and a `?preview=` value.

### The ten abilities

| Monster | Ability | Mounted on | What it does | Answer |
|---|---|---|---|---|
| Crustjaw | Missile barrage | Shell | Rows of missiles sweep the arena, each row with a gap. It works like the Tollkeeper's rows of graves | Find the gap in each row |
| Crustjaw | Flame roar | Horn | Straight after a roar, flames burst over the same circle, with a warning shorter than the stun. They leave fire on the ground for a few seconds. It also roars as a regular attack, not only twice a fight | Dodge or block the roar, or snap a stunned teammate out of it before the flames land |
| Mourngale | Afterburner | Plume | Every dive leaves a burning lane from where it took off to where it lands | Don't stand between it and its prey, and don't cross the lane |
| Mourngale | Feather gatling | Ribs | It fires its fan of feathers three times in a row, turning the same way between bursts | Move with the sweep, or go where the last burst hit |
| Stag | Saw antlers | Antlers | The tossed antlers fly out along two narrow lanes, then come back along them a moment later | Step out of the lane and stay out |
| Stag | Rocket stampede | Hind legs | The stampede bounces off the wall and comes back once. Both legs leave fire. A tree still knocks it down on either leg | Lure either leg into a tree |
| Gnawdeep | Sonar | Snout | A ring spreads across the arena and hurts only hunters who are loud when it reaches them | Stand still and don't swing |
| Gnawdeep | Mines | Tail claw | While it tunnels, it leaves mines along its path. They blow up a few seconds later | Get off its path, which is hard in the cave |
| Tollkeeper | Searchlight | Chain | A beam from its body to the wall turns around it like a clock hand | Walk ahead of it, or dodge through it |
| Tollkeeper | Magnet toll | Bell | The bell drags every hunter toward it, then the toll rings spread from the inside out | Get out of the inner ring at once, then step into each ring that just rang |

Rules that go with the table:

- **Sonar** hurts a hunter who moved, swung, dodged, or used loot at any time since its warning appeared. Each player's browser decides this from its own inputs, as it decides every other hit. The noise level that the Gnawdeep hunts by doesn't count, because it fades too slowly: a flail user who stops at once would still be louder than a hunter who keeps walking. Claude's call.
- **Flame roar** deliberately breaks today's rule that a monster waits for a roar's stun to end before its next attack. It's the only attack that does.
- **Magnet toll** moves hunters, and each player's browser owns its hunter's movement. The host announces the pull, and each browser moves its own hunter, as it does for a knockdown. The pull doesn't stun.
- **One thing at a time.** A monster does nothing else while its barrage, searchlight, sonar, or gatling runs, as the Tollkeeper stands still while its graves fall today. Mines are the exception, because they're left behind by the tunneling itself. A topple calls off whatever is running. Claude's call: attacks that overlap would need a second set of rules, and they can come later if these fights turn out too easy.
- Every new attack shows its red warning for its full length on every screen, like the existing ones. Fire on the ground keeps its existing look and rules.
- A mecha weapon whose part is broken off is removed from the monster's attacks. For Flame roar that means roars still happen, without flames. For Afterburner and Rocket stampede, the dive and the stampede go back to the plain versions.

### Cursed Mecha Crustjaw

It has both hand-made kits at once: everything Mecha Crustjaw does, plus the glitch slam, chained charges, and crustlings of the cursed Crustjaw. It needs no design of its own. Its name on the health bar is "Cursed Mecha Crustjaw".

## Build order

Each step leaves a game that can be played and shipped:

1. The endless run, scaling, depth, and record, with Mecha Crustjaw as the only new monster. While the pool is small, it refills more often.
2. Mecha Mourngale.
3. Mecha Stag.
4. Mecha Gnawdeep.
5. Mecha Tollkeeper.
6. Cursed Mecha Crustjaw joins the later pools.

## Constraints

- The technology, the hosting, and the peer-to-peer model don't change. The host decides everything about the monster. Each player's browser decides its own movement and whether an attack hit it.
- Game rules stay plain functions that are tested without a browser. Every tuning number stays in `src/game/config.ts`.
- Code that asks which monster this is, for example to plant the Stag's trees or to open the Gnawdeep's cave, gives the same answer for a variant as for its base monster.
- Red on the ground means "move", and orange means "break this part". The new effects don't reuse those colors for anything else.
- Reduced motion tones down the new effects.

## Done when

- A run continues past the Tollkeeper, and ends only when the team falls.
- Automated checks cover the order of monsters from fight 5, the scaling numbers, the heart schedule, each of the ten abilities, and each ability switching off when its part breaks.
- The four-tab test plays through the Tollkeeper into fight 5, lets the team fall, and sees the fight number on the result screen.
- With 150 ms of simulated delay, leaving a warning zone in time on your own screen always counts for every new attack.
- The README describes the endless run and the mecha monsters.
- Friends play it, reach a mecha monster, and compare how far they got.

## Left to the builder

- How a variant is stored in the game state and in `MONSTERS`, as long as the constraint about base monsters holds.
- Exact tuning numbers, warning times, animation, effects, sound, and the layout of the depth and record displays.
- How the four-tab test ends a run that no longer ends by itself.
