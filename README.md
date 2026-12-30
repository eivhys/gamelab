# Monster Mash

An online co-op boss hunt for 1-4 players. Hunt one monster after another, each worse than the last, and see how far your team gets. Break parts off them, split the loot, and pick an upgrade before the next one. There are no accounts, and nothing carries over between runs except your record.

One player hosts from their browser and everyone else connects directly to it. There's no game server. The host must keep the tab open.

## Play

1. Open the game and dress your hunter.
2. Select **Copy link** and send the link to your friends.
3. Select **Start hunt** when everyone is in.

| Control | Action |
|---|---|
| WASD or arrow keys | Move |
| Mouse | Aim |
| Left-click | Attack |
| Space | Dodge |
| Q, E | Use loot |
| 1, 2 | Swap your first or second loot for the loot you stand on |

A run has no end. It's over when every hunter is a statue, and the fight you reached is your score. The lobby shows the deepest fight this browser has reached. Each fight is saved as it starts, so a dropped connection doesn't cost you the record.

The first four fights always start with Old Crustjaw and end with the Tollkeeper. The two in between are drawn at random from the other four:

| Monster | What to watch for |
|---|---|
| Old Crustjaw | Slams, charges, and a tail that sweeps behind it |
| Cursed Crustjaw | Resists the loot you used most, chains charges, and calls crustlings |
| Mourngale | Dives at whoever stands alone, fires fans of feathers, shrieks, and rains quills that chase you |
| Hollow Stag | Stampedes across the whole arena and leaves a burning trail, tosses its antlers, throws burning branches, and leaps at whoever is farthest away. Lure it into a tree to knock it down for 4 seconds |
| The Gnawdeep | Blind, so it hunts whoever makes the most noise. It tunnels after you, bounces off walls, and brings down rocks. At 70% health, it smashes the ground, and the fight moves to a small, dark cave. Boulders stop its charge and its roar, and mushrooms give light when you hit them |
| The Tollkeeper | Hands that burst up under everyone, tolls that spread in rings, rows of falling graves with a gap in each, and mourners |

From fight 5, you meet variants: the five mecha monsters, and the cursed Crustjaw if you haven't met it yet, in a random order. After that, the order is drawn again, with Cursed Mecha Crustjaw in the cursed Crustjaw's place. Every monster after the fourth has 15% more health and hits 8% harder than the one before it, and your upgrades keep stacking. A beating heart comes with the split after fights 2, 6, 10, and so on.

### Mecha monsters

A mecha monster is faster and more aggressive than the plain one, keeps all its attacks, and carries two weapons. Each weapon is bolted onto a part. Break the part to tear the weapon off, but expect a rage: breaking a part knocks a mecha monster over and enrages it. Mecha monsters drop cursed loot: the same item with 40% more damage. The echo skull does no damage, so it's never cursed.

| Mecha monster | Weapon | On its | What to do |
|---|---|---|---|
| Crustjaw | Missile barrage: rows of missiles sweep the arena | Shell | Find the gap in each row |
| Crustjaw | Flame roar: flames follow every roar before the stun ends, and leave a ring of fire | Horn | Dodge away from the roar or block it, or snap a stunned teammate out of it |
| Mourngale | Afterburner: every dive leaves a burning lane along its flight path | Plume | Stay off the line between it and its prey |
| Mourngale | Feather gatling: three fans of feathers in a row, each further around | Ribs | Move with the sweep |
| Hollow Stag | Saw antlers: the antlers fly out along two lanes that cross where their target stands, and come back the same way | Antlers | Step aside and stay there |
| Hollow Stag | Rocket stampede: it bounces off the wall and comes back once | Hind legs | Lure either leg into a tree |
| The Gnawdeep | Sonar: a pale blue pulse that hurts anyone who moves, swings, dodges, or uses loot after its first half second | Snout | Stop at once and do nothing, or hide behind a boulder |
| The Gnawdeep | Mines: it leaves mines along its tunnel, and they blow up after 2.5 seconds | Tail claw | Get off its path |
| The Tollkeeper | Searchlight: a beam that turns around it like a clock hand | Chain | Walk ahead of it, or dodge through it |
| The Tollkeeper | Magnet toll: the bell drags everyone toward it before the rings spread | Bell | Get out of the first ring at once |

Cursed Mecha Crustjaw has everything Mecha Crustjaw has, plus the chained charges, the repeated slam, and the crustlings of the cursed Crustjaw.

Breaking a part off Mourngale, the Hollow Stag, the Gnawdeep, or the Tollkeeper enrages it. Every monster can also end an attack with a second one, more often in a rage. Burst a wound with loot to calm it down.

The cursed Crustjaw drops cursed loot, which hits harder and has a perk. Mourngale, the Hollow Stag, the Gnawdeep, and the Tollkeeper each drop three items of their own. Between fights, everyone picks one of three upgrades for the rest of the run. Upgrades stack without a limit, with one exception: the dodge never recharges faster than every half second.

Every monster roars twice per fight, which stuns everyone in the red circle for a second. Dodge through it, block it, or swing next to a stunned teammate to snap them out of it. Tail sweeps, charges, stampedes, rampages, bursts from below, antler tosses, and dives knock you down.

Pick a starting weapon in the lobby:

| Weapon | Good for |
|---|---|
| Longsword | Breaking the tail |
| Hammer | Breaking the horn and shell |
| Flail | Keeping the boss's attention on you |
| Lantern | Healing everyone nearby and strengthening teammates |

A yellow marker shows who the boss is after.

Keep hitting one spot to tear it open. An open wound takes 60% more damage for 12 seconds, and loot bursts it for 2.5 times the damage and knocks the boss over. A closed wound leaves the spot tough for a while, so move to another one. Breaking a part also knocks the boss over.

On a phone or tablet, drag anywhere to move, and use the buttons on the right to attack, dodge, and use loot. Your hunter aims at whatever is closest.

Cursed Crustjaw and the Tollkeeper call small monsters. Each one shields the boss, so bring wide attacks: the tail whip, the shell shield, and the horn lance hit a whole group, the flail hits three, the longsword hits two, and the hammer and lantern hit one.

Each item has its own cooldown. To recharge items faster, escape a red zone at the last moment, or keep hitting the boss from inside one.

Attack from the front to break the horn, from behind to break the tail, and from the side to break the shell.

## Develop

Run `npm install` once. Then use these commands:

| Command | Result |
|---|---|
| `npm run dev` | Starts the game locally |
| `npm test` | Tests the rules, networking, and controls |
| `npm run test:e2e` | Plays a full run in four tabs. Requires Chrome |
| `npm run build` | Creates static files in `dist/` |

These URL parameters help during development:

- `?local` connects tabs of one browser without a network. Add `&lag=150` for delay or `&fast` for weak bosses.
- `?preview=fight` shows the art without starting a game. Other values are `effects`, `cursed`, `mourngale`, `tollkeeper`, `lobby`, and `lobby2`. Put `mecha-` in front of a monster for its mecha variant, for example `mecha-crustjaw`. It works only with `npm run dev`.

Every health, damage, and timing number is in `src/game/config.ts`.

## If someone can't connect

Strict networks can block direct connections. To fix that, add a TURN relay to `PEER_OPTIONS` in `src/net/transport.ts`.

## Credits

The Jersey 10 font is licensed under the SIL Open Font License. See `src/ui/jersey-10-LICENSE.txt`.
