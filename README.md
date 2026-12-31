# Gamelab

A small arcade of browser games. The front page is a row of cabinets, and each game is a folder in `games/`.

**The rule:** every game is roguelike. There's no database, so each run starts from zero, with no accounts, unlocks, or saved progress. A game may keep only a best score and cosmetic choices, in the player's own browser.

| Game | What it is |
|---|---|
| [Double Doodle](games/double-doodle/README.md) | Online draw-and-guess party for 2-16 players, with drawing duels |
| [Monster Mash](games/monster-mash/README.md) | Online co-op boss hunt for 1-4 players |
| [Rally Racers](games/rally-racers/README.md) | Time attack on the real Ouninpohja rally stage, in four seasons |

## Add a game

1. Create `games/<name>/index.html`. Load your code with a relative path, such as `./src/main.ts`.
2. Create `games/<name>/game.json`. Copy Monster Mash's and change the values:

   | Field | Value |
   |---|---|
   | `title`, `tagline`, `players` | The text on the cabinet |
   | `color` | The cabinet's color. Pick a bright one, because the title on it is dark |
   | `best` | Optional. The `localStorage` key that holds the best score as a number, and what it counts. Add `"format": "clock"` for a time in seconds |

3. Optional: add a 4:3 `cover.png` for the cabinet's screen.
4. Restart `npm run dev`. The cabinet is in the arcade.

Unit tests go in `games/<name>/tests/*.test.ts`, and browser tests go in `games/<name>/e2e/*.spec.ts`. All games share the root `package.json`, but players download only what the game they open imports. Every game shares one `localStorage`, so start your keys with the game's name. Link back to the arcade with `../../`.

## Develop

Run `npm install` once. Then use these commands:

| Command | Result |
|---|---|
| `npm run dev` | Starts the arcade locally |
| `npm test` | Runs every game's unit tests |
| `npm run test:e2e` | Plays the games in a real browser. Requires Chrome |
| `npm run build` | Creates static files in `dist/` |

Pushing to `main` publishes the site to GitHub Pages.

## Credits

The Jersey 10 font is licensed under the SIL Open Font License. See `launcher/jersey-10-LICENSE.txt`.
