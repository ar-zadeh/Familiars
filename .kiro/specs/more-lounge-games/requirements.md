# Requirements Document

## Introduction

Kiro Familiars has two calm wait-time games in the atrium, the Greenhouse and the Sand Tray. This feature adds four more: Lantern Nonogram, Lantern Circuit, Arcane Match and Spirit Sweeper. Each game follows the existing lounge rules. It is one entry in the game registry (`src/webview/games/registry.ts`), it has no timers or streaks, it freezes behind the curtain when an agent finishes or needs the user, and it saves on every action by sending only its own slice through `minigame:patch`. Each game stands at its own station around the atrium carpet, in one of the five free station slots (indexes 2 to 6 of `STATION_SLOTS` in `src/webview/engine/geometry.ts`), with a candle and a brass plaque.

All game logic (clue computation, power spread, deck shuffle, mine placement, flood fill) lives in pure functions in `src/shared/games/`, so the React components stay thin. The puzzle data and UI strings in the Appendix were taken from the user's own checked notes. Every puzzle is verified solvable. The data SHALL be copied exactly as written.

## Glossary

- **Lounge**: The set of calm games in the atrium, opened from the game shelf.
- **Game_Registry**: The list `GAMES` in `src/webview/games/registry.ts`. One `GameDef` entry gives a game its id, tab label, shelf icon, atrium station, opening sound, component and default state.
- **Game_Overlay**: The panel that hosts the open game and passes it `state`, `patch`, `snapshot` and `frozen`.
- **Curtain**: The freeze curtain that drops over an open game when an agent finishes or needs the user. While it is down, `frozen` is true.
- **Game_Slice**: The saved fields of one game, stored under the game's id in the minigame state.
- **Patch**: A `minigame:patch` message carrying only the Game_Slice fields that changed.
- **Station**: The table that stands for a game in the atrium, at one slot of `STATION_SLOTS`, with a candle and a brass plaque showing the game's tab label.
- **House**: The canvas scene of the house and atrium in the webview.
- **Studio_Core**: `src/shared/studioCore.ts`, which owns all state and applies each Patch.
- **Game_Logic**: The pure functions in `src/shared/games/` that hold a game's rules. They use no `vscode`, no DOM and no React.
- **LCG_Shuffle**: The shuffle used by Arcane Match and Spirit Sweeper. Let `s = (seed >>> 0) || 12345`. Fisher-Yates runs from the last index down. At each step `s = (Math.imul(1664525, s) + 1013904223) >>> 0` and `j = s % (i + 1)`, and element `i` swaps with element `j`.
- **Nonogram**: Lantern Nonogram, game id `lantern-nonogram`, tab label "Lantern Nonogram".
- **Circuit**: Lantern Circuit, game id `lantern-circuit`, tab label "Lantern Circuit".
- **Match**: Arcane Match, game id `arcane-match`, tab label "Arcane Match".
- **Sweeper**: Spirit Sweeper, game id `spirit-sweeper`, tab label "Spirit Sweeper".
- **Clue**: For a row or column, the list of run lengths of consecutive filled cells, or `0` when none. Columns read top to bottom.
- **Run**: A maximal sequence of consecutive filled cells in one row or column.
- **Port**: One of the four sides of a Circuit tile. Directions are 0 North, 1 East, 2 South, 3 West.
- **Rotation**: A Circuit tile's clockwise quarter turns. A tile's ports are its base ports with each direction `d` mapped to `(d + r) % 4`.
- **Powered**: A Circuit tile that the power spread from the sources has reached.
- **Wisp**: A mine in Sweeper, drawn as a small ghost wisp.

## Requirements

### Requirement 1: Registry entries for the four games

**User Story:** As a user waiting on agents, I want four more games on the shelf, so that I have more calm things to do while agents work.

#### Acceptance Criteria

1. THE Game_Registry SHALL contain one entry each for `lantern-nonogram`, `lantern-circuit`, `arcane-match` and `spirit-sweeper`, in addition to the existing `greenhouse` and `sandtray` entries.
2. THE Game_Registry SHALL give each new entry an id, a tab label, a shelf icon, a station index, an opening sound, a component and default state.
3. THE Game_Registry SHALL use the station indexes 2, 3, 4 and 5 for the Nonogram, the Circuit, the Match and the Sweeper, in that order, so that no two games share a slot.
4. THE Game_Registry SHALL give each new entry an id of lower case letters, digits and dashes.
5. THE Game_Overlay SHALL list each new game on the shelf and as a tab, using the game's tab label.
6. WHEN the user opens a new game, THE Game_Overlay SHALL play the opening sound named in that game's registry entry.

### Requirement 2: Stations in the atrium

**User Story:** As a user, I want each game to have its own table in the atrium, so that I can find and open it in the house.

#### Acceptance Criteria

1. THE House SHALL draw one Station for each new game at the `STATION_SLOTS` index in the game's registry entry.
2. THE Station SHALL show a candle and a brass plaque carrying the game's tab label.
3. WHEN the user activates a Station, THE Game_Overlay SHALL open the game that Station stands for.
4. THE Station layout SHALL keep the walkable paths of the atrium clear, with each Station blocking only its own footprint.

### Requirement 3: Calm play, freeze and saving

**User Story:** As a user, I want the games to stay calm and stop when an agent needs me, so that waiting is gentle and I never miss an agent.

#### Acceptance Criteria

1. THE Lounge SHALL provide the new games without timers, countdowns, streak counters or scores that punish waiting.
2. WHILE the Curtain is down, THE Game_Overlay SHALL ignore all input to the open game.
3. WHILE a game's `frozen` flag is true, THE game component SHALL accept no clicks and start no new timeouts.
4. WHEN the user completes an action in a game, THE game component SHALL send one Patch carrying only that game's changed Game_Slice fields.
5. WHEN a Patch is applied, THE Studio_Core SHALL leave the Game_Slice fields that the Patch does not name unchanged, and SHALL leave every other game's slice unchanged.
6. WHEN saved game state is loaded, THE Game_Registry SHALL merge the saved fields over the entry's defaults one field at a time, and SHALL drop a saved field whose kind differs from its default.
7. WHEN a game closes or the webview hides, THE game component SHALL cancel any pending timeout it started.

### Requirement 4: Pure game logic

**User Story:** As a maintainer, I want game rules in plain functions, so that the UI stays thin and the same logic runs in every host.

#### Acceptance Criteria

1. THE Game_Logic for clue computation, power spread, deck shuffle, mine placement and flood fill SHALL live in files under `src/shared/games/`.
2. THE Game_Logic SHALL import no `vscode` module, no DOM type and no React module.
3. THE Game_Logic SHALL return new values and leave the input state unchanged.
4. THE game components SHALL call Game_Logic for every rule decision and SHALL hold only view concerns themselves.

### Requirement 5: Nonogram puzzles and clues

**User Story:** As a user, I want ten picture puzzles with number clues, so that I can solve calm grids while I wait.

#### Acceptance Criteria

1. THE Nonogram SHALL offer the ten puzzles in Appendix A, with their ids, titles, sizes, artifact names, glow colours and rows exactly as written, and all ten SHALL be selectable from the start.
2. THE Nonogram SHALL compute each row Clue and column Clue from the puzzle's rows as the Run lengths of 1s, or `0` when a line has no filled cell.
3. WHEN the puzzle is `tiny-ghost`, THE Nonogram SHALL show the row clues `3`, `5`, `1 1 1`, `5`, `1 1 1` and the column clues `4`, `2 1`, `5`, `2 1`, `4`.
4. THE Nonogram SHALL show the row clues beside the grid and the column clues above the grid.
5. WHILE the current cells of a row or column produce exactly that line's Runs, THE Nonogram SHALL show that line's Clue in green.

### Requirement 6: Nonogram controls

**User Story:** As a user, I want simple fill and mark controls, so that I can play with the mouse alone.

#### Acceptance Criteria

1. THE Nonogram SHALL provide the buttons "Fill tile", "Mark × (right-click)" and "Clear".
2. WHILE the mode is Fill, WHEN the user left-clicks a cell, THE Nonogram SHALL toggle that cell between filled and empty, and SHALL make a marked cell filled.
3. WHILE the mode is Mark, WHEN the user left-clicks a cell, THE Nonogram SHALL toggle that cell between marked and empty.
4. WHEN the user right-clicks a cell, THE Nonogram SHALL toggle that cell between marked and empty in either mode.
5. WHEN the user clicks a cell, THE Nonogram SHALL change that one cell only, SHALL support no drag painting, and SHALL add one to the move count.
6. WHEN the user presses "Clear", THE Nonogram SHALL empty the grid and SHALL keep the list of solved puzzles and the move count.
7. WHEN the user right-clicks a cell, THE Nonogram SHALL suppress the browser context menu.

### Requirement 7: Nonogram solving and shelf

**User Story:** As a user, I want a quiet reward and an easy way to pick the next puzzle, so that the game stays relaxed.

#### Acceptance Criteria

1. WHEN every row Clue and every column Clue matches the filled cells, THE Nonogram SHALL count the puzzle as solved, including a grid that differs from the stored rows but fits all clues.
2. WHEN a puzzle becomes solved, THE Nonogram SHALL draw the filled cells in the puzzle's glow colour.
3. WHEN a puzzle becomes solved and its id is not in `solvedIds`, THE Nonogram SHALL add the id to `solvedIds` once.
4. WHEN a puzzle becomes solved, THE Nonogram SHALL play the chime sound once for that solve.
5. WHEN a puzzle becomes solved, THE Nonogram SHALL show the banner "Revealed artifact: <artifact>! Pick another calm grid whenever you wait next." with `<artifact>` replaced by the puzzle's artifact name.
6. WHILE a puzzle is solved, THE Nonogram SHALL keep the board editable and SHALL start no other puzzle by itself.
7. THE Nonogram SHALL show a shelf headed "Lounge shelf (n/10 artifacts)", where n is the number of ids in `solvedIds`.
8. THE Nonogram SHALL list every puzzle on the shelf with its title and size, and SHALL add "[Solved]" to each puzzle whose id is in `solvedIds`.
9. WHEN the user picks a different puzzle on the shelf, THE Nonogram SHALL start that puzzle with an empty grid.
10. WHEN the user picks the puzzle that is already current, THE Nonogram SHALL keep the current grid and move count.

### Requirement 8: Circuit rules

**User Story:** As a user, I want to turn pipes to bring light to lamps, so that I can solve a small calm circuit.

#### Acceptance Criteria

1. THE Circuit SHALL use the base ports empty none, straight N and S, elbow N and E, tee N, E and S, cross N, E, S and W, source E, lamp W.
2. THE Circuit SHALL compute a tile's ports by mapping each base port direction `d` to `(d + r) % 4`, where `r` is the tile's Rotation.
3. THE Circuit SHALL treat every source as Powered at the start of the power spread.
4. WHEN a Powered tile has a Port toward a neighbour and the neighbour's ports include `(dir + 2) % 4`, THE Circuit SHALL mark that neighbour as Powered, and SHALL repeat this breadth-first until no new tile becomes Powered.
5. WHEN every lamp is Powered, THE Circuit SHALL count the board as solved, whatever the tile rotations are.
6. THE Circuit SHALL offer the six boards in Appendix B, with their ids, titles, sizes, hints and cells exactly as written.
7. THE Circuit SHALL read each cell `<kind><solutionRot>/<startRot>` with a trailing `*` meaning locked, and SHALL start each board at the start rotations.
8. THE Circuit SHALL lock sources, lamps and empty cells, with a source or lamp starting at its solution rotation, and SHALL let every pipe cell rotate.
9. THE Circuit SHALL show the hint of the current board.

### Requirement 9: Circuit controls, solving and shelf

**User Story:** As a user, I want clear feedback when I turn a pipe, so that I can see the light spread.

#### Acceptance Criteria

1. WHEN the user left-clicks an unlocked non-empty tile, THE Circuit SHALL rotate that tile one quarter turn clockwise.
2. WHEN a rotation does not solve the board and the rotated tile is Powered after the move, THE Circuit SHALL play the brass click at a higher pitch.
3. WHEN a rotation does not solve the board and the rotated tile is not Powered after the move, THE Circuit SHALL play the brass click at the normal pitch.
4. WHEN a rotation solves the board, THE Circuit SHALL play the chime sound in place of the brass click.
5. WHEN the user clicks a locked or empty tile, THE Circuit SHALL change nothing.
6. WHEN the user presses Reset, THE Circuit SHALL return every tile to its start Rotation.
7. THE Circuit SHALL show the badge "Lamps a/b", where a is the number of Powered lamps and b is the number of lamps on the board.
8. WHEN a board becomes solved, THE Circuit SHALL show the banner "All lanterns illuminated! Choose another blueprint whenever you wait next." and SHALL record the board id as lit once.
9. THE Circuit SHALL show a shelf headed "House blueprints (n/6 lit)", where n is the number of lit boards.
10. THE Circuit SHALL list every board on the shelf with its title, and SHALL add "[Lit]" to each lit board.
11. WHEN the user picks a different board on the shelf, THE Circuit SHALL reset that board to its start Rotations.
12. WHEN the user picks the board that is already current, THE Circuit SHALL keep the current tile rotations.
13. THE Circuit SHALL draw tiles 48 px wide, and SHALL draw each Port as an arm from the tile's centre.
14. WHILE a tile is not Powered, THE Circuit SHALL draw its arms in dark brass.
15. WHILE a tile is Powered, THE Circuit SHALL draw its arms in candle amber with a pale core.
16. THE Circuit SHALL draw a source as an ember disc, and SHALL draw a lamp as a disc that lights while the lamp is Powered.
17. THE Circuit SHALL ensure that no board has every lamp Powered at its start Rotations.

### Requirement 10: Match deck

**User Story:** As a user, I want a repeatable, shuffled deck of charm pairs, so that each deal is a fresh calm memory game.

#### Acceptance Criteria

1. THE Match SHALL use the charms in Appendix C, with their ids, names and colours exactly as written, each drawn as a 34×34 SVG icon.
2. WHEN the table has 12 cards, THE Match SHALL use the first six charms in Appendix C.
3. WHEN the table has 16 cards, THE Match SHALL use all eight charms in Appendix C.
4. THE Match SHALL build the deck by pushing `<charm>_a_<seed>` and `<charm>_b_<seed>` for each charm in order, then applying the LCG_Shuffle with the seed.
5. WHEN the seed is 4201 and the table has 12 cards, THE Match SHALL produce the card order `key_b`, `moon_b`, `mug_b`, `fern_b`, `lantern_b`, `mug_a`, `fern_a`, `spirit_a`, `spirit_b`, `key_a`, `lantern_a`, `moon_a`.
6. THE Match SHALL use seed 4201 for the default deal.
7. WHEN the user starts a new deal, THE Match SHALL use `Date.now()` as the seed.

### Requirement 11: Match play

**User Story:** As a user, I want to flip cards at my own pace, so that the game stays relaxed.

#### Acceptance Criteria

1. WHEN the user clicks a face-down card and no other card is waiting for a partner, THE Match SHALL turn that card face up.
2. WHEN the user clicks a face-down card while one card is face up and waiting, THE Match SHALL turn the second card face up and count one turn by adding one to `turnsTaken`.
3. WHEN the two face-up cards are a pair of the same charm, THE Match SHALL keep both face up and SHALL add one to `pairsFound`.
4. WHEN the two face-up cards are not a pair, THE Match SHALL show both for 820 ms and then turn both face down.
5. WHEN the user clicks a face-down card during those 820 ms, THE Match SHALL turn the two mismatched cards face down at once and SHALL start a new turn with the clicked card face up.
6. WHEN the user clicks a card that is face up or matched, THE Match SHALL change nothing.
7. WHEN every pair is found, THE Match SHALL add one to `boardsCompleted`.
8. WHEN every pair is found, THE Match SHALL show the banner "Table cleared calmly in N turns (M completed)." with N replaced by `turnsTaken` and M by `boardsCompleted`, and a "Deal fresh table" button.
9. THE Match SHALL draw a face-down card with a small star, and SHALL draw a face-up card with its charm icon and the charm's name.

### Requirement 12: Match controls

**User Story:** As a user, I want to choose the table size and reshuffle, so that I can pick an easier or fuller game.

#### Acceptance Criteria

1. THE Match SHALL provide the buttons "4×3 cozy", "4×4 full" and "Reshuffle".
2. WHEN the user presses "4×3 cozy", THE Match SHALL deal a new 12-card table.
3. WHEN the user presses "4×4 full", THE Match SHALL deal a new 16-card table.
4. WHEN the user presses "Reshuffle" or "Deal fresh table", THE Match SHALL deal a new table of the current size.
5. WHEN a new table is dealt, THE Match SHALL reset `pairsFound` and `turnsTaken` and SHALL keep `boardsCompleted`.

### Requirement 13: Sweeper boards and mine placement

**User Story:** As a user, I want a gentle minesweeper where the first click is always safe, so that I never lose on the first move.

#### Acceptance Criteria

1. THE Sweeper SHALL offer the sizes "Cozy 8×8 (10 wisps)" and "Classic 10×10 (16 wisps)", with "Cozy 8×8 (10 wisps)" as the default.
2. THE Sweeper SHALL provide a "Fresh board" button that deals a new board of the current size.
3. WHEN a new board is dealt, THE Sweeper SHALL keep `boardsWon`.
4. THE Sweeper SHALL place no Wisp until the first reveal.
5. WHEN the user makes the first reveal, THE Sweeper SHALL list every cell outside the 3×3 block around the clicked cell in row-major order, clipped at the board edges, shuffle that list with the LCG_Shuffle, and place the Wisps on the first cells of the shuffled list up to the board's wisp count.
6. WHEN the first reveal is made, THE Sweeper SHALL use a seed from the clock, and SHALL use 98765 when that seed is 0.
7. WHEN the first reveal is made, THE Sweeper SHALL reveal a cell with zero neighbouring Wisps and SHALL open at least its 3×3 block.

### Requirement 14: Sweeper play

**User Story:** As a user, I want reveal, flag and chord actions, so that I can clear the courtyard with the mouse.

#### Acceptance Criteria

1. THE Sweeper SHALL provide a mode toggle with the labels "Reveal" and "Flag (right-click)".
2. WHILE the mode is Reveal, WHEN the user left-clicks an unrevealed unflagged cell, THE Sweeper SHALL reveal that cell.
3. WHILE the mode is Flag, WHEN the user left-clicks an unrevealed cell, THE Sweeper SHALL toggle a flag on that cell.
4. WHEN the user right-clicks an unrevealed cell, THE Sweeper SHALL toggle a flag on that cell.
5. WHEN a revealed cell has zero neighbouring Wisps, THE Sweeper SHALL reveal its neighbours by flood fill, and SHALL leave flagged cells closed during the flood fill.
6. WHEN the user clicks a revealed number, or right-clicks a revealed cell, and the number of flagged neighbours equals that number, THE Sweeper SHALL reveal the remaining unflagged neighbours.
7. IF a chord reveals a Wisp, THEN THE Sweeper SHALL lose the board as for a direct reveal of a Wisp.
8. THE Sweeper SHALL show the badge "Wisps left: N", where N is the wisp count minus the number of flags.
9. THE Sweeper SHALL draw the numbers 1 to 8 in the colours of Appendix D, a Wisp as a small ghost wisp, and a flag as a little brass lantern flag.
10. THE Sweeper SHALL show the tip "Right-click places a brass lantern flag. Clicking a revealed number with matching flags opens its safe neighbours."
11. WHEN the user right-clicks a cell, THE Sweeper SHALL suppress the browser context menu.

### Requirement 15: Sweeper win and loss

**User Story:** As a user, I want a calm win or loss message, so that a mistake never feels like failure.

#### Acceptance Criteria

1. IF the user reveals a Wisp, THEN THE Sweeper SHALL show every Wisp on the board, SHALL show the banner "Bumped a sleepy ghost wisp! No rush, try a fresh courtyard whenever you like.", and SHALL show a "New board" button.
2. WHEN every cell without a Wisp is revealed, THE Sweeper SHALL turn every Wisp cell into a flag and SHALL add one to `boardsWon`.
3. WHEN every cell without a Wisp is revealed, THE Sweeper SHALL show the banner "Courtyard cleared cleanly! (N boards cleared)", with N replaced by `boardsWon`.
4. WHILE a board is won or lost, THE Sweeper SHALL accept no further reveals, flags or chords on that board.

### Requirement 16: Saved state per game

**User Story:** As a user, I want each game to remember where I left it, so that I can come back after an agent finishes.

#### Acceptance Criteria

1. THE Nonogram Game_Slice SHALL hold the current puzzle id, the grid, the mode, the move count and `solvedIds`.
2. THE Circuit Game_Slice SHALL hold the current board id, the tile rotations and the ids of lit boards.
3. THE Match Game_Slice SHALL hold the table size, the seed, the card state, `pairsFound`, `turnsTaken` and `boardsCompleted`.
4. THE Sweeper Game_Slice SHALL hold the board size, the seed or placed Wisps, the cell state, the mode, the first-reveal flag, the result and `boardsWon`.
5. WHEN a game opens, THE game component SHALL draw from the saved Game_Slice merged over the registry defaults, so that the user finds the game as it was left.
6. WHEN the user re-selects the puzzle or board that is already current, THE game component SHALL send no Patch that resets the grid.
7. THE Match SHALL save a mismatched pair as already hidden when saved state is loaded, so that no timeout is needed after a reload.

## Appendix A: Nonogram puzzles (exact data)

Rows run top to bottom, and `1` means filled. The colour is the glow colour.

| id | title | size | artifact | glow | rows |
|---|---|---|---|---|---|
| tiny-ghost | Kiro Spirit | 5 | Tiny Spirit Figurine | #7ee8dc | 01110 11111 10101 11111 10101 |
| warm-mug | Steaming Mug | 5 | Ceramic Tea Cup | #f4c58a | 01010 00000 11111 11101 11110 |
| house-lantern | Brass Lantern | 5 | Glowing Sconce | #fbbf24 | 00100 01110 01010 01110 00100 |
| crescent-moon | Twilight Moon | 5 | Moon Charm | #c4b5fd | 01110 11000 11000 11000 01110 |
| potted-fern | Studio Fern | 5 | Potted Sprout | #86efac | 01010 10101 00100 01110 01110 |
| ghost-cat | Ghost Cat | 5 | Spectral Cat | #f9a8d4 | 10001 11111 10101 11111 01110 |
| brass-key | Attic Key | 7 | Skeleton Key | #fcd34d | 0011100 0100010 0011100 0001000 0001100 0001000 0001110 |
| potion-flask | Test Elixir | 7 | Bubbling Test Flask | #67e8f9 | 0011100 0001000 0011100 0110110 1111111 1111111 0111110 |
| retro-floppy | Spectral Disk | 7 | Archive Diskette | #93c5fd | 1111110 1011011 1011011 1111111 1000001 1011101 1111111 |
| spell-book | Code Grimoire | 7 | Bound Spec Book | #d8b4fe | 0111110 1100010 1101010 1101010 1100010 1111110 0111111 |

Clue example, `tiny-ghost`: rows `3` | `5` | `1 1 1` | `5` | `1 1 1`; columns `4` | `2 1` | `5` | `2 1` | `4`.

## Appendix B: Circuit boards (exact data)

Directions: 0 N, 1 E, 2 S, 3 W. Each cell is `<kind><solutionRot>/<startRot>`, and `*` means locked. Kinds: `P` source, `B` lamp, `S` straight, `L` elbow, `T` tee, `X` cross, `.` empty (locked). Rows are separated by `|`.

1. `hallway-sconce`, "Hallway Sconce", 4x4, hint "Route warm candlelight across the corridor to two brass lamps."
   `P0/0* S1/0 T1/3 B0/0* | . . S0/1 . | . L1/3 L3/1 . | . L0/2 S1/0 B0/0*`
2. `study-desk-loop`, "Study Desk Conduit", 4x4, hint "Light up the reading lamp and the corner alcove lantern."
   `P1/1* . L1/2 B0/0* | L0/3 S1/0 X0/1 S1/0 | . . L0/2 L2/0 | B2/2* S1/0 S1/0 L3/1`
3. `library-arches`, "Library Arches", 4x4, hint "Branch one amber hearth line into three quiet reading lamps."
   `B2/2* S1/0 T1/0 B0/0* | . . S0/1 . | P0/0* S1/0 T2/0 . | . . L0/2 B0/0*`
4. `greenhouse-warmth`, "Greenhouse Warmth", 5x5, hint "Guide gentle brass pipes around the potting bay to warm three lanterns."
   `P0/0* L2/0 . L1/3 B0/0* | . S0/1 . S0/1 . | B2/2* X0/0 S1/0 L3/1 . | . S0/1 . . . | . L0/2 S1/0 S1/0 B0/0*`
5. `atrium-chandelier`, "Atrium Chandelier", 5x5, hint "Illuminate all four corners of the atrium from the central hearth."
   `B2/2* S1/0 T1/3 S1/0 B0/0* | . . S0/1 . . | P0/0* S1/0 T2/0 . . | . . S0/1 . . | B2/2* S1/0 T3/1 S1/0 B0/0*`
6. `observatory-dome`, "Observatory Dome", 5x5, hint "Weave a calm twilight circuit across the upper tower."
   `P1/1* . L1/3 S1/0 B0/0* | L0/2 S1/0 T2/1 . . | . . L0/3 L2/0 . | B2/2* S1/0 T1/3 T2/0 . | . . L0/3 T3/1 B0/0*`

## Appendix C: Match charms (exact data)

| order | id | name | icon | colour |
|---|---|---|---|---|
| 1 | spirit | Kiro Spirit | spirit | #7ee8dc |
| 2 | lantern | Brass Lantern | lantern | #fbbf24 |
| 3 | mug | Spiced Mug | mug | #f59e0b |
| 4 | fern | Moon Fern | fern | #4ade80 |
| 5 | moon | Crescent | moon | #c4b5fd |
| 6 | key | Attic Key | key | #fcd34d |
| 7 | book | Spec Book | book | #f9a8d4 |
| 8 | flask | Test Elixir | flask | #38bdf8 |

Charms 1 to 6 make the 12-card table. Charms 1 to 8 make the 16-card table. Seed 4201 gives the 12-card order: key_b, moon_b, mug_b, fern_b, lantern_b, mug_a, fern_a, spirit_a, spirit_b, key_a, lantern_a, moon_a.

## Appendix D: Sweeper number colours (exact data)

| number | colour |
|---|---|
| 1 | #7ee8dc |
| 2 | #86efac |
| 3 | #fbbf24 |
| 4 | #c4b5fd |
| 5 | #fda4af |
| 6 | #7dd3fc |
| 7 | #e2e8f0 |
| 8 | #94a3b8 |
