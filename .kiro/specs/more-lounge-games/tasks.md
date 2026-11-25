# Implementation Plan: More Lounge Games

## Overview

Add four calm games to the atrium lounge: Lantern Nonogram, Lantern Circuit, Arcane Match and Spirit Sweeper. The plan builds the pure game logic in `src/shared/games/` first, then the sounds and art, the four React components, the registry entries, the atrium stations, the styles, and a final wiring check. All puzzle, board, charm and colour data comes from the Appendices of `requirements.md` and is copied exactly as written. Per `.kiro/steering/testing.md`, no tests are written for these games.

## Tasks

- [x] 1. Build the shared pure game logic
  - [x] 1.1 Create `src/shared/games/lcg.ts`
    - Export `lcgShuffle<T>(items, seed)` exactly as the LCG_Shuffle in the Glossary: `s = (seed >>> 0) || 12345`, Fisher-Yates from the last index down, `s = (Math.imul(1664525, s) + 1013904223) >>> 0`, `j = s % (i + 1)`
    - Return a new array and leave the input unchanged
    - Import no `vscode`, DOM or React module
    - _Requirements: 4.1, 4.2, 4.3_

  - [x] 1.2 Create `nonogramData.ts` and `nonogram.ts` in `src/shared/games/`
    - `nonogramData.ts`: the ten puzzles of Appendix A, with ids, titles, sizes, artifacts, glow colours and rows copied exactly
    - `nonogram.ts`: `puzzleById`, `lineClue`, `rowClues`, `colClues`, `lineMatches`, `rowMatches`, `colMatches`, `isSolved`, `emptyGrid`, `clickCell`, `rightClickCell`, `shelfLabel`, following the signatures in design.md
    - A marked cell counts as empty when checking clues, and `isSolved` accepts any grid that fits all clues
    - Fill-mode click: empty to filled, filled to empty, marked to filled. Mark-mode click and right-click: empty to marked and marked to empty
    - `shelfLabel` returns "Lounge shelf (n/10 artifacts)"
    - _Requirements: 4.1, 4.2, 4.3, 5.1, 5.2, 5.3, 6.2, 6.3, 6.4, 7.1, 7.7_

  - [x] 1.3 Create `circuitData.ts` and `circuit.ts` in `src/shared/games/`
    - `circuitData.ts`: the six boards of Appendix B, with ids, titles, sizes, hints and cell strings copied exactly
    - `circuit.ts`: `BASE_PORTS`, `parseBoard`, `CIRCUIT_BOARDS`, `boardById`, `portsOf`, `startRotations`, `powered`, `lampCount`, `poweredLamps`, `isSolved`, `rotateTile`, `shelfLabel`, following design.md
    - Parse `<kind><solutionRot>/<startRot>` with a trailing `*` as locked, and lock sources, lamps and empty cells
    - Sources and lamps start at their solution rotation
    - Power spread is breadth-first from every source, using the `(dir + 2) % 4` port rule
    - `shelfLabel` returns "House blueprints (n/6 lit)"
    - _Requirements: 4.1, 4.2, 4.3, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 9.1, 9.5, 9.7, 9.9_

  - [x] 1.4 Create `matchData.ts` and `match.ts` in `src/shared/games/`
    - `matchData.ts`: the eight charms of Appendix C, in order, with ids, names and colours copied exactly
    - `match.ts`: `CHARMS`, `DEFAULT_SEED` (4201), `buildDeck`, `charmOf`, `flip`, `settleLoaded`, `isCleared`, `MISMATCH_MS` (820), following design.md
    - `buildDeck` uses the first six charms for 12 cards and all eight for 16, pushes `<charm>_a_<seed>` and `<charm>_b_<seed>` per charm, then applies `lcgShuffle`
    - `flip` resolves a pending mismatch at once when a face-down card is clicked, counts a turn on the second card, adds to `pairsFound` on a pair, and adds to `boardsCompleted` when every pair is found
    - `settleLoaded` turns a saved mismatched pair face down
    - Import `lcgShuffle` from `lcg.ts`
    - _Requirements: 4.1, 4.2, 4.3, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 16.7_

  - [x] 1.5 Create `src/shared/games/sweeper.ts`
    - Export `SWEEPER_SIZES` (Cozy 8×8 with 10 wisps, Classic 10×10 with 16 wisps), `placeWisps`, `firstRevealSeed`, `neighbours`, `wispCounts`, `reveal`, `toggleFlag`, `chord`, `wispsLeft`, following design.md
    - `placeWisps` lists every cell outside the 3×3 block around the first click in row-major order, shuffles with `lcgShuffle`, and takes the first cells up to the wisp count
    - `firstRevealSeed` uses the clock and returns 98765 when the seed is 0
    - `reveal` flood-fills zero cells, leaves flagged cells closed, loses on a wisp, and on a win turns every wisp cell into a flag and adds one to `boardsWon`
    - `chord` reveals the remaining unflagged neighbours when the flag count equals the number, and loses like a direct reveal if it opens a wisp
    - _Requirements: 4.1, 4.2, 4.3, 13.1, 13.4, 13.5, 13.6, 13.7, 14.5, 14.6, 14.7, 14.8, 15.1, 15.2, 15.4_

- [x] 2. Add sounds and art assets
  - [x] 2.1 Add the new sounds to `src/webview/audio/sounds.ts`
    - Add `nonogram-open`, `circuit-open`, `match-open`, `sweeper-open`, `chime`, `brass-click` and `brass-click-high` to `SoundName`, synthesised with the existing `tone` and `hiss` helpers and no audio files
    - `chime` reuses the existing arpeggio notes. `brass-click-high` is the same tick pitched higher
    - Keep each new sound at or under gain 0.07
    - _Requirements: 1.6, 7.4, 9.2, 9.3, 9.4_

  - [x] 2.2 Create `src/webview/games/charmArt.tsx`
    - Eight 34×34 SVG charm icons (spirit, lantern, mug, fern, moon, key, book, flask), coloured from Appendix C
    - One small ghost wisp SVG and one little brass lantern flag SVG for the Sweeper
    - _Requirements: 10.1, 14.9_

  - [x] 2.3 Add four shelf icons to `src/webview/games/icons.tsx`
    - Add `NonogramIcon`, `CircuitIcon`, `MatchIcon` and `SweeperIcon`, in the style of the existing shelf icons
    - _Requirements: 1.2, 1.5_

- [x] 3. Build the game components
  - [x] 3.1 Create `src/webview/games/LanternNonogram.tsx`
    - Export the component and `NONOGRAM_DEFAULTS` (puzzleId `tiny-ghost`, grid `[]`, mode `fill`, moves 0, solvedIds `[]`)
    - Draw column clues above and row clues beside the grid, with a clue shown in green while its line matches
    - Buttons "Fill tile", "Mark × (right-click)" and "Clear". Left click follows the mode, right click toggles a mark and suppresses the context menu, no drag painting, one cell and one move per click
    - On solve: glow-colour cells, one chime, `solvedIds` patched once, and the banner "Revealed artifact: <artifact>! Pick another calm grid whenever you wait next."
    - Shelf headed "Lounge shelf (n/10 artifacts)" listing title and size, with "[Solved]". Picking another puzzle patches `{ puzzleId, grid, moves: 0 }`. Picking the current one sends no patch
    - Treat an unknown puzzle id or a wrong-length grid as the first puzzle or an empty grid. Return early from every handler while `frozen`
    - Send one patch with only the changed fields per action
    - _Requirements: 3.2, 3.3, 3.4, 4.4, 5.3, 5.4, 5.5, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 16.1, 16.5, 16.6_

  - [x] 3.2 Create `src/webview/games/LanternCircuit.tsx`
    - Export the component and `CIRCUIT_DEFAULTS` (boardId `hallway-sconce`, rots `[]`, litIds `[]`)
    - Draw 48 px tiles in SVG: each port as an arm from the centre, dark brass when unpowered, candle amber with a pale core when powered, a source as an ember disc, a lamp as a disc that lights when powered
    - Click rotates an unlocked non-empty tile one quarter turn clockwise. Locked and empty tiles change nothing
    - Sound: `brass-click-high` when the rotated tile is powered, `brass-click` otherwise, `chime` instead when the move solves the board
    - Show the board hint, the badge "Lamps a/b", a Reset button, the banner "All lanterns illuminated! Choose another blueprint whenever you wait next." and a lit id patched once
    - Shelf headed "House blueprints (n/6 lit)" with "[Lit]". Picking another board patches `{ boardId, rots }` with its start rotations. Picking the current one sends no patch
    - Treat an unknown board id or a wrong-length `rots` as the first board or the start rotations. Return early from every handler while `frozen`
    - _Requirements: 3.2, 3.3, 3.4, 4.4, 8.9, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12, 9.13, 9.14, 9.15, 9.16, 16.2, 16.5, 16.6_

  - [x] 3.3 Create `src/webview/games/ArcaneMatch.tsx`
    - Export the component and `MATCH_DEFAULTS` (size 12, seed 4201, cards `[]`, pairsFound 0, turnsTaken 0, boardsCompleted 0)
    - Rebuild the deck with `buildDeck(size, seed)` and pass the saved cards through `settleLoaded` on load
    - Face-down cards show a small star. Face-up cards show the charm icon and name. Face-up and matched cards ignore clicks
    - A mismatch starts one 820 ms timeout held in a ref, cleared on a click during the wait, on close, on hide and on unmount. Start no timeout while `frozen`
    - Buttons "4×3 cozy", "4×4 full" and "Reshuffle". A new deal uses `Date.now()` as the seed, resets `pairsFound` and `turnsTaken`, and keeps `boardsCompleted`
    - On a clear: the banner "Table cleared calmly in N turns (M completed)." and a "Deal fresh table" button
    - _Requirements: 3.2, 3.3, 3.4, 3.7, 4.4, 10.7, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 12.1, 12.2, 12.3, 12.4, 12.5, 16.3, 16.5, 16.7_

  - [x] 3.4 Create `src/webview/games/SpiritSweeper.tsx`
    - Export the component and `SWEEPER_DEFAULTS` (sizeId `cozy`, wisps `[]`, cells `[]`, mode `reveal`, firstReveal `true`, result `playing`, boardsWon 0)
    - Size selector with "Cozy 8×8 (10 wisps)" and "Classic 10×10 (16 wisps)", a "Fresh board" button, and a mode toggle "Reveal" and "Flag (right-click)"
    - Left click follows the mode. Right click on a closed cell toggles a flag. A click on a revealed number, or a right-click on a revealed cell, chords. Suppress the browser context menu
    - On the first reveal, place the wisps with `placeWisps` and `firstRevealSeed(Date.now())`, then patch `{ wisps, firstReveal: false }` with the reveal
    - Draw numbers 1 to 8 in the Appendix D colours, wisps and flags from `charmArt.tsx`. Show the badge "Wisps left: N" and the tip "Right-click places a brass lantern flag. Clicking a revealed number with matching flags opens its safe neighbours."
    - On a loss show every wisp, the banner "Bumped a sleepy ghost wisp! No rush, try a fresh courtyard whenever you like." and a "New board" button. On a win show the banner "Courtyard cleared cleanly! (N boards cleared)"
    - Accept no reveal, flag or chord once the board is won or lost, and none while `frozen`. A new board keeps `boardsWon`
    - _Requirements: 3.2, 3.3, 3.4, 4.4, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 14.10, 14.11, 15.1, 15.2, 15.3, 15.4, 16.4, 16.5_

- [x] 4. Register the games and place their stations
  - [x] 4.1 Add four entries to `GAMES` in `src/webview/games/registry.ts`
    - Add `lantern-nonogram` (station 2), `lantern-circuit` (station 3), `arcane-match` (station 4) and `spirit-sweeper` (station 5), after `greenhouse` and `sandtray`
    - Give each its tab label, shelf icon, opening sound, component and `*_DEFAULTS` as in the registry table of design.md
    - Check that saved fields merge over the defaults field by field and that a field of a different kind is dropped
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 3.6, 16.5_

  - [x] 4.2 Check the atrium stations in `src/webview/engine/geometry.ts` and related engine files
    - Confirm that the station drawing reads `GAMES` and draws one table, candle and brass plaque with the tab label at `STATION_SLOTS` indexes 2 to 5, and that activating a station opens its game
    - Confirm each station blocks only its own footprint in `nav.ts`. If a slot overlaps a walkable path, adjust the slot in `geometry.ts`
    - _Requirements: 2.1, 2.2, 2.3, 2.4_

- [x] 5. Style the games
  - [x] 5.1 Add the four games' styles to `src/webview/styles/games.css`
    - Style the clue strips, cell grid, buttons, banners and shelves, Circuit tiles and badge, Match cards, and Sweeper cells and badge
    - Use the tokens from `tokens.css`. Raw colours are only the Appendix glow, charm and number colours
    - Banners and shelves use the parchment gradient and serif display type, with 11 px brass section rules. Add no timers, countdowns or streak displays
    - _Requirements: 3.1, 5.4, 5.5, 7.2, 9.13, 9.14, 9.15, 9.16, 11.9, 14.9_

- [x] 6. Final integration
  - [x] 6.1 Wire and verify all pieces
    - Check that `GameOverlay.tsx` lists each new game on the shelf and as a tab, plays the entry's opening sound on open, and ignores input while the Curtain is down
    - Check that every component imports its logic only from `src/shared/games/`, and that no file in that folder imports `vscode`, DOM or React
    - Check that `studioCore.ts` and `protocol.ts` need no change, since `minigame:patch` already merges named fields only
    - Fix any unused or unreferenced exports left behind
    - _Requirements: 1.5, 1.6, 3.2, 3.5, 4.1, 4.2, 4.4_

## Notes

- Every task is required. No test tasks exist because `.kiro/steering/testing.md` allows no tests for games.
- Puzzle, board, charm and colour data live in the Appendices of `requirements.md` and must be copied exactly.
- The Agent Stop hook runs the typecheck and the existing tests, so no task runs them.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["1.4", "1.5", "2.1", "2.2", "2.3"] },
    { "id": 2, "tasks": ["3.1", "3.2", "3.3", "3.4"] },
    { "id": 3, "tasks": ["4.1", "5.1"] },
    { "id": 4, "tasks": ["4.2"] },
    { "id": 5, "tasks": ["6.1"] }
  ]
}
```
