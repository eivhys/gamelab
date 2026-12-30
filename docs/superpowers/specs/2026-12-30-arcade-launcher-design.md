# Arcade launcher

**Why:** the repo should be a real game lab: a retro arcade at the front, Monster Mash as its first game, and an obvious place to start the next one.

**The rule:** there's no database, so every game is roguelike. Runs start from zero, with no accounts, unlocks, or saved progress. A game may keep only a best score and cosmetic choices, in the player's browser.

## Approaches

1. **One package and one Vite build, with a page per game (picked).** Games stay isolated at runtime, and there's one install and one deploy.
2. A package per game. More isolation, but duplicate setup and a stitched deploy.
3. Games loaded inside the launcher. Smooth transitions, but styles, input, and room links would tangle.

## Design

- `games/<name>/` holds a whole game. Its `index.html` makes it a page in the build, and its `game.json` puts it in the arcade. `cover.png` is optional.
- `index.html` and `launcher/` are the arcade: a dark room of cabinets, with scanlines and the Jersey 10 font. Works with keys, mouse, and touch, and respects reduced motion.
- Monster Mash plays the same and gets an **Arcade** link in the lobby and on the error screen.
- The game moves to `/games/monster-mash/`. Browser storage is per origin, so looks and records carry over. Old invite links open the launcher.

**Not included:** gamepad support, shared game code, online leaderboards.

**Checks:** the game's tests move with it. A browser test starts Monster Mash from the arcade and comes back.
