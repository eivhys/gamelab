# Double Doodle

**What:** a draw-and-guess party game for 2-16 players, online and peer to peer. In big groups, two artists draw the same word side by side and compete to get it guessed.

**Status:** approved and built on 2026-12-30. The user asked for a fun and light UI. Items marked *(call)* were proposals that the user approved.

## Decided by the user

- Draw the word, others guess. P2P online play, up to 16 players.
- At most 60 seconds to draw.
- Duel for big groups, Classic for small ones.
- The host picks English or Norwegian for each room.

## Goals and limits

- Join through a link, with no sign-up. Works with mouse and touch. *(call)*
- Follows the arcade rule: every game starts from zero, and only a best score and the player's name are saved.
- **Not included** *(call)*: custom words, teams, saved drawings, free chat outside guessing, host migration, cheat prevention. The host's browser knows every word.
- **Failure looks like:** long dead time between turns, or drawings that lag or differ between players.

## Approaches

| Networking | Trade-off | Result |
|---|---|---|
| Copy Monster Mash's `transport.ts` and adapt it | Some duplicate code, but the working game stays untouched | **Picked** *(call)* |
| Extract shared networking code | One copy, but it changes a working game, and the launcher design excludes shared game code | Rejected |
| Connect everyone to everyone | 120 connections for 16 players instead of 15 | Rejected |

## A game

1. **Lobby.** Enter a name and share the link. The host picks the language and starts. Needs 2 players.
2. **Rounds.** Three in Classic, two in Duel. Everyone draws once per round. The number of players when a round starts sets its format: 8 or more is Duel. The number of rounds is set when the game starts. *(call)*
3. **Result.** Final scores, and a button for the host to play again. Scores reset.

## A turn

All timings except the 60 seconds are calls.

1. **Pick, up to 10 seconds.** The artist chooses one of three words. In a duel, one random artist picks for both. If time runs out, the game picks.
2. **Draw, up to 60 seconds.** Ends early when everyone has guessed. Guessers see the word's length, plus one letter at 30 seconds left and another at 15 for words of 5 letters or more.
3. **Reveal, 5 seconds.** Shows the word, the drawings, and the points.

In a duel:

- The artists can't see each other's drawing until the reveal. Until then, they see only their own sheet, at full size.
- A guesser who types the word taps the drawing that gave it away. The time of the guess counts, not the tap. Without a tap before the turn ends, neither artist gets points for that guess.
- With an odd number of players, the last artist of the round draws alone.

## Guesses

- Ignore case, surrounding spaces, hyphens, and repeated spaces. Accept `ae`, `o`, and `a` or `aa` for `æ`, `ø`, and `å`, for keyboards without them.
- Wrong guesses are visible to everyone. Correct ones show only who guessed it.
- Artists and players who have already guessed can't type.

## Points

- **Guesser:** 50, plus up to 50 for the share of time left.
- **Artist:** 100 times the share of guessers who credited their drawing. In Classic, every correct guess counts as credit.
- The best score is the most points in one finished game.

## Drawing

- Eight colors, three brush sizes, an eraser, undo, and clear.
- Each canvas has a fixed 4:3 shape. Strokes use coordinates from 0 to 1, so they look the same on every screen.
- On narrow screens, the two duel canvases stack.

## Networking

- The host's browser owns phases, timers, words, guesses, and points. It uses a worker timer, so it continues in a background tab.
- Artists send new stroke points in batches, about 20 times a second, over the reliable channel. The host relays them.
- State messages are small and go out when something changes, not 20 times a second. They don't contain drawings.
- The secret word goes only to the artists until the reveal. The host never relays one artist's strokes to the other during a duel.
- The host checks the shape, size, and sender of every message. Names and guesses are length-limited and shown as text, never as HTML.
- Room IDs get their own prefix, so they can't collide with Monster Mash.

## Joining and leaving

- Late players see the drawings so far, can guess right away, and go last in the drawing order.
- If an artist leaves in Classic, the turn ends. In a duel, the other artist continues alone.
- If only one player is left, the room returns to the lobby. If the host leaves, the game ends for everyone.
- A 17th player sees that the room is full.

## Words

About 300 per language, stored in the game: common things that can be drawn, suitable for all ages. The Norwegian list is Bokmål and written on its own, not translated word by word. No word repeats in a game.

## Files

`games/double-doodle/`, with `index.html`, `game.json`, `README.md`, `src/`, `tests/`, and `e2e/`. Canvas 2D and PeerJS, with no new dependencies. Game rules are plain functions, separate from drawing and networking.

## Checks

- **Unit tests:** turn order with odd and changing player counts, format switching, points, guess matching in both languages, leaving and joining, message checks, and that the word never reaches a guesser.
- **Browser test:** three tabs play a Classic turn, and a drawing on one shows up on the others.
- **Load test:** 16 simulated players finish a Duel game.
- **By hand:** a real game across different networks, with at least one phone. Automated tests can't cover this.

## Left to the builder

Visual style, sounds, animation, cover art, and exact layout.
