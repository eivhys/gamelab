# Double Doodle

Draw the word while everyone else races to guess it. For 2-16 players, online, with no sign-up. In big groups, two artists draw the same word side by side and compete for the credit.

One player hosts from their browser and everyone else connects directly to it. There's no game server. The host must keep the tab open, and if the host leaves, the game ends for everyone.

## How to play

1. Open the game, enter your name, and send the invite link to your friends.
2. The host picks English or Norwegian words and starts.
3. The artist picks one of three words and has 60 seconds to draw it. The turn ends early when everyone has guessed.

| | Classic | Duel |
|---|---|---|
| Players when the round starts | 2-7 | 8-16 |
| Rounds | 3 | 2 |
| Artists per turn | 1 | 2, who can't see each other's sheet. The last one draws alone if the number is odd |

- **Points:** guessers get 50 to 100, depending on speed. Artists get up to 100, for the share of guessers who credit their drawing. In a duel, click the drawing that gave the word away.
- **Hints:** words of 5 letters or more reveal a letter with 30 seconds left and another with 15.
- **Spelling:** capitals, spaces, and hyphens don't matter. On keyboards without `æ`, `ø`, and `å`, type `ae`, `o`, and `a` or `aa`.
- **Joining late:** you can guess right away, and you draw last in the round.

## Develop

- `?local` connects tabs of one browser without a network. Add `&lag=150` for delay.
- The words are in `src/words.ts`, and the timings are in `CFG` in `src/game.ts`.
- When you change the messages, raise `VERSION` in `src/protocol.ts`.

The game tries a direct connection first, then the PeerJS TURN relay in `PEER_OPTIONS` in `src/transport.ts`. A network that blocks both still cannot join.

## Credits

The Shantell Sans font is licensed under the SIL Open Font License. See `src/shantell-sans-LICENSE.txt`.
