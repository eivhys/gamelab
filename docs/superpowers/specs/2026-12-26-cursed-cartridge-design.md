# Monster Mash design (first called Cursed Cartridge)

Status: approved 2026-12-26, including the loot pickup and adaptation revision made during planning.

## Intent

A co-op boss-hunt roguelike to play online with friends who enjoy WoW, Megabonk, CS:GO, League of Legends, and Monster Hunter. Open a link, play a self-contained run, close the tab. The game itself is cursed, and it's learning how you play.

This version answers one question: is hunting, looting, and re-fighting one adapting boss fun with friends?

## Goals

- 1-4 players online, peer to peer, joining through a link with no sign-up.
- Simple character customization: name, hat, and clothes.
- One complete run: fight, loot split, adapted rematch, result screen. About 8 minutes.
- Tense attacks, silly consequences.
- The cursed cartridge look, as chosen in the mockup.

## Non-goals

- Accounts, XP, unlocks, or any progress saved between runs.
- More bosses or arenas, matchmaking, chat, or mobile and gamepad controls.
- Cheat prevention, host migration, or rejoining a run in progress.

## Anti-goals

- A friend can't get in without installing or configuring something.
- Dodging feels unfair because of lag.
- The retro look makes attacks or the interface hard to read.

## Approaches considered

| Approach | Trade-off | Result |
|---|---|---|
| Browser, Three.js | Instant joining, but no visual editor | **Chosen by the user** |
| Godot | Visual editor, but builds to distribute and keep in sync | Rejected |
| Unity | Most ready-made assets, but heaviest setup | Rejected |

| Networking | Trade-off | Result |
|---|---|---|
| P2P, one player hosts | No game server; run depends on the host staying | **P2P required by the user; host model is a proposal** |
| P2P, everyone equal | No single host, but keeping four copies of the boss in agreement is hard | Rejected |
| Dedicated game server | Most stable, but must be run and paid for | Rejected by the user |

## Multiplayer

- Players connect directly over WebRTC data channels, using PeerJS. Every guest connects to the host, and the host relays.
- The host creates a room and shares `<game URL>#<room code>`. The code is random and hard to guess.
- A public PeerJS broker introduces the browsers. It carries connection setup, not gameplay. It's the one outside service P2P needs.
- Some strict networks block direct connections. A TURN relay fixes that, and gameplay for that player then passes through the relay. Test with real friends' networks before adding one. The relay settings live in one place.
- Players in a room can learn each other's IP addresses. This is normal for P2P and acceptable among friends.

Who decides what:

| Decided by | What |
|---|---|
| Each player's browser | Own movement, own dodge, and whether a boss attack hit them |
| Host's browser | Boss behavior and health, broken parts, loot ownership, revives, phases, and timers |

- Attackers report hits on the boss to the host, which applies the damage.
- Positions go out about 20 times per second on an unreliable channel, and other players' movement is smoothed. Events such as part breaks and loot claims use a reliable channel.
- Boss attacks are sent with a start time so that the warning zone is visible on every screen for its full duration.
- The host's simulation uses a worker timer, so it continues when the host switches tabs.
- The host checks the shape and range of every incoming message and ignores bad ones. Names are length-limited and shown as text, never as HTML.
- If a guest drops, their character disappears and their loot returns to the pool. If the host drops, guests see "The host left. This run is over." and a button to start a new room.
- A full room, a run in progress, an unknown code, and a failed connection each show their own message.

## A run

1. **Lobby.** Name and dress your character, share the link, see everyone's outfits live. The host starts.
2. **Fight one**, about 3 minutes.
3. **Loot split**, 45 seconds. Ends early when everyone is ready.
4. **Two different monsters** drawn at random from Cursed Crustjaw, Mourngale, the Hollow Stag, and the Gnawdeep, each followed by a split, then **the Tollkeeper**.
5. **Result.** Win or loss, a few silly stats, and "Play again" with the same group.

### Character customization

- Pick a name, one of 11 head pieces (including none), and one of 9 body pieces. Five are Monster Hunter-style armor sets that can be mixed: Knight, Samurai, Crustjaw (made from the boss), Bone, and Ranger. The rest are silly: no hat, wizard hat, bucket, traffic cone, chef's hat, and crown; tunic, robe, overalls, and barrel.
- Everything is available from the start and is cosmetic only. Hats and outfits never change size, speed, or hit areas.
- The outfit's main color is always the player's color, which the host assigns so that no two match.
- Looks lock when the run starts, and can change again in the lobby after "Play again."
- Loot attaches to hands and back, so hats stay visible. Statues keep their hats.
- The browser remembers your last name and look on that computer. If it can't, you get a random look.
- Hats and outfits are sent as list numbers. The host replaces unknown ones with the default.

### Hunters

- Everyone has the same health and speed, and picks a starting weapon in the lobby. WASD moves, the mouse aims, left-click attacks, Space dodges, and Q and E use loot abilities.

Weapons look medieval, in the spirit of Monster Hunter: steel, iron, wood, and bone.

On touch screens, dragging moves, on-screen buttons attack, dodge, and use loot, and aiming is automatic: at the body or the tail, whichever is closer. Phones work upright and sideways.

| Starting weapon | Role | Behavior |
|---|---|---|
| Longsword | Cut damage | Fast, alternating cuts. Slim and curved, like a katana. Double damage to the tail |
| Hammer | Blunt damage | Slow and heavy. Double damage to the horn and shell |
| Flail | Tank | Lower damage, four times the attention |
| Lantern | Healer and buffer | Weak hits heal everyone nearby, including its holder, and give teammates 15% more damage for 4 seconds |

- **Wounds:** the head, shell, and tail each tear open after enough damage to that spot (120 solo). The damage type that suits the part tears it twice as fast.
  - Open for 12 seconds: hits there deal 60% more damage.
  - A loot hit bursts the wound: 2.5 times the damage, the wound closes, and the boss topples.
  - Closed: the spot is tough for 12 seconds. Hits there deal 30% less and can't tear it.
  - A broken horn or shell can still be wounded. A severed tail can't.
- **Topples:** bursting a wound or breaking a part knocks the boss down for 3 seconds and calls off its attack. It can't fall again until 8 seconds after it gets up.
- **The cursed boss** walks and turns faster, rests less between attacks, and chains 2 charges with a shorter warning on each follow-up. Below half health, it winds up faster still and chains 3. A topple breaks the chain.
- **Crustlings:** the cursed boss calls a swarm at 75%, 50%, and 25% of its health (3, 5, 6, or 8 of them for 1 to 4 players). They chase the closest hunter and bite for 8 after a 0.7-second warning. Each living one lowers damage to the boss by 10%, up to 60%.
  - Crustlings hit per swing: tail whip, shell shield, and horn lance all in range; flail 3; longsword 2; hammer and lantern 1.
- The boss turns slowly enough that one player can run around to its side.
- The tail can be hit along its whole length, until it breaks off.
- Double damage applies to the part's health, not the boss's health. Loot follows the same rule: slash breaks tails, blunt breaks horns and shells.
- The boss chases whoever has drawn the most attention. Damage adds attention, and it fades over time. Before anyone hits it, it chases the closest player. A marker shows its target.
- At zero health you become a corrupted statue. A teammate revives you by standing next to you for 3 seconds.
- All statues at once ends the run. A solo player gets one automatic revive per fight.

### Old Crustjaw

| Attack | Warning | Answer |
|---|---|---|
| Slam | Red circle under a player | Leave the circle |
| Charge | Red lane | Sidestep, or bait it away from teammates |
| Tail sweep | Red arc behind it | Don't stand behind it, or dodge through |

Boss health scales with player count. Each part has its own health, and breaking it visibly removes it.

| Broken part | Loot | Ability | Damage type |
|---|---|---|---|
| Tail | Tail whip | Wide sweep that shoves the boss's aim toward you | Slash |
| Shell | Shell shield | Raise it to block for teammates behind you, then bash | Blunt |
| Horn | Horn lance | Long dash that pierces | Pierce |

- Broken parts drop on the ground right away. Walk over one with a free slot to use it for the rest of that fight.
- After fight one, all dropped and held loot goes into the split, plus one healing charm, so there's rarely enough for everyone.
- During the split, click an item to claim it. If several players claim the same one, they see each other's names and can back off. If nobody does before time runs out, the host's browser picks one of them at random.
- Every item has its own cooldown, so two horn lances give two separate dashes.
- Taking risks recharges loot faster:
  - **Close call:** being in a red zone during the last 0.35 seconds and escaping unhurt takes 2 seconds off every item's cooldown. Blocking doesn't count.
  - **Greed:** each starting weapon hit made while standing in an active red zone takes that weapon's own swing time off every item's cooldown, which roughly doubles the recharge speed.
- A player can hold two items. Equipped loot is visible on the body.

### Cursed loot and upgrades

- The cursed Crustjaw's parts drop cursed loot: 40% more damage and a perk. Loot on the ground goes into a free hand by itself. A cursed item also replaces the plain version of itself. Otherwise, full hands never lose anything unless the player swaps: standing on loot offers a choice of which item to put down for it (1 or 2, or a tap).
  - Tail whip: reaches 6.5 instead of 5, and drags in small monsters that survive it.
  - Shell shield: each blocked hit adds 50% to the next bash, up to three times.
  - Horn lance: a kill or an open wound halves its cooldown.
- Beating the second monster, whichever it is, adds a beating heart to the split. It revives its holder once, on the spot, with 50 health.
- In every split, each player picks one of three random upgrades out of eight. They stack and last for the run. Without a pick, luck decides. The numbers are in `CFG.upgrades`.

### Later monsters

- All monsters share the same rules for parts, wounds, topples, and the weak point. They differ in body, stats, and moves, which are listed in `MONSTERS`.
- **Mourngale** (plume, ribs, beak): dives at the hunter farthest from teammates and chains dives, fires 3 lanes of feathers (5 below half health), and shrieks in a ring that is safe up close.
- **The Tollkeeper** (chain, graves, bell): hands under every hunter 3 or 4 times in a row, three rings that spread outward, slams, and mourners with 100 health.
- Health and damage depend on the fight (`STAGES`), not the monster, so any order gets harder as it goes.
- **Hollow Stag** (hind legs, hide, antlers):
  - Five trees stand in the arena, and nobody can walk through them. They're in the shared game state, and new ones grow once all are broken.
  - The stampede runs to the arena's edge and leaves fire for 5 seconds. A tree in its way breaks, puts the fire out, and knocks the stag down for 4 seconds, even if it only just got up. In a rage it stampedes twice, and a tree stops only the first one.
  - It also tosses its antlers in front, throws branches that leave small fires, and leaps at the hunter farthest from it. It circles its prey instead of standing still.
  - The host decides who burns, from the positions it knows. Fire burns twice a second, however many flames overlap.
  - Loot: antler bow (hold to draw; a snap shot does 30% of the damage), ember cloak (3 seconds of fire that burns monsters only), stag hooves (a leap that stomps where it lands).
- **The Gnawdeep** (tail claw, stone back, snout):
  - It's blind. It goes after the loudest hunter, not the one with the most attention. Moving, swinging, and dodging make noise, which halves every 2 seconds. The flail is the loudest weapon.
  - At 70% health, it breaks the ground. After a 2.4-second fall that does no damage, everyone is in a cave with a radius of 7 instead of 12, until the fight ends. The host keeps the cave in the shared game state.
  - The cave is dark except for the hunters' lights. A swing next to one of five mushrooms lights it for 6 seconds.
  - Burrow: it can't be hit while it tunnels after its prey, then bursts out. Rampage: it runs into walls and bounces off up to 3 times in a rage. A boulder breaks and knocks it down for 4 seconds. Cave-in: falling rocks, of which up to 4 stay as boulders. It also roars across the whole cave.
  - Boulders also stop roars, shrieks, and feathers for whoever stands behind them.
  - Loot: digging claws (a dive that nothing can hurt you during), boulder plate (a thrown boulder that stays for 6 seconds), echo skull (a decoy that any monster chases for 4 seconds; no damage).
- **Combos:** the last attack of a chain can lead into one finisher, 25% of the time normally and 75% in a rage. The finisher's warning is 20% shorter. For example, the cursed Crustjaw ends its charges with a tail sweep where it stopped. Knocking a monster down calls the combo off.
- Each monster resists the loot damage type used most in the fight before it.

### Hail, rage, and later loot

- **Hail:** Mourngale drops quills every 0.3 seconds. One always aims at where a hunter stands right then, and two land at random. The Tollkeeper drops six rows of graves that sweep the arena, each with a gap. Dodging hail isn't a close call, because there's so much of it.
- **Rage:** breaking a part off either of them topples it, and then it goes wild (`frenzy` in `CFG`): almost no rest, faster wind-ups, and faster walking. Bursting a wound calms it, unless that same hit broke the part. Any topple stops the hail.
- Hail drops and rage time grow with team size, because a lone hunter faces all of it.
- **Mourngale's loot:** feather fan (feathers in every direction, with the longest reach of the loot that hits all around), soul cage (hits all around and heals the team for 20), gale beak (a dash that nothing can hurt you during).
- **The Tollkeeper's loot:** grave chain (tears wounds three times as fast), gravestone (double damage to any part), funeral bell (takes 1.5 seconds off all other loot nearby). It only helps in the last fight, so it drops as soon as a part breaks.

### Stuns

- **Roar:** at two health points per monster (`roars` in `MONSTERS`), it does no damage but makes everyone in 7 units cower for 1 second. The shriek does this too, on top of its damage. The monster waits for the stun to end before it starts another attack.
- **Knockdown:** sweeps, charges, stampedes, rampages, bursts from below, antler tosses, and dives throw a hunter 3 units back for 1 second. Nothing hurts them until 1 second after they get up. A sweep without a tail only does damage.
- After any stun, a hunter can't be stunned again for 5 seconds.
- Any swing close to a cowering teammate, in any direction, ends their stun. The direction doesn't matter, because touch players can't aim at teammates.
- The host decides who is stunned. Each player's own computer stops their hunter from moving.

### Adaptation

- The rematch resists whichever loot damage type did the most damage in fight one. Starting weapons don't count and are never resisted. If nobody dealt loot damage, the boss resists the type of the first part broken, or blunt if none broke. Resisted hits do a quarter of the damage.
- It regrows its parts and gains one new attack: a glitch slam that repeats in the same place a moment later.
- The resistance is announced in words and shown by scrambled textures, a duplicated limb, and a corrupted name on the health bar.
- Breaking the glowing orange weak point turns the resistance off for 10 seconds, so no build is useless.

## Look and sound

- Every ability has an effect that all players can see: swing trails, sparks, damage numbers, the whip's crack, a dome and shockwave for the shield, a streak for the lance, and green rings for healing. Reduced motion tones them down.
- The boss acts out everything: an entrance and roar, a distinct wind-up and strike for each attack, flinches, staggers when a part breaks, and a death or victory scene of about 2 seconds before the next screen. Every wind-up peaks exactly as the attack lands.
- Yellow marks the boss's target. Red and orange keep their single meanings.

- Foggy marsh at night: murky purple, blue, and green, lit mostly by the players.
- Low-resolution 3D, chunky polygons, slight wobble, dithered fog. Interface text and bars render crisp on top.
- Red on the ground always means "move." Orange glow always means "break this part." Each player owns one bright color, plus a name tag so that color is never the only cue.
- Screen flashes and wobble are reduced when the system asks for reduced motion.
- Characters are built from simple shapes in code. No model pipeline.
- A few synthesized sounds for warnings, hits, breaks, and revives, with a mute button.
- Reference: `.superpowers/brainstorm/44894-1798290325/content/art-styles.html`, third scene. It's a throwaway mockup; don't build on its code.

## Technology

- TypeScript, Three.js, PeerJS, and Vite. The output is static files that any static host can serve.
- Game rules are plain functions, separate from rendering and networking, so they can be tested without a browser.
- Health, damage, and timing numbers live in one file, because they need tuning after real play.

## Done when

- Two browsers on different networks finish a full run through a shared link.
- With 150 ms of simulated delay, leaving a warning zone in time on your own screen always counts.
- Automated checks cover damage and resistance, loot ties, revives and wipes, and rejecting bad messages, including unknown hats and outfits.
- Four tabs on one computer can lobby, fight, split loot, and reach the result screen.
- Friends play it, and someone asks for another run.

## Left to the builder

Exact tuning numbers, animation, sound design, menu layout, and file structure. Where to host it is decided with the user before anything goes online.
