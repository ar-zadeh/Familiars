# Design Document

## Overview

This feature adds four calm games to the atrium lounge: Lantern Nonogram (`lantern-nonogram`), Lantern Circuit (`lantern-circuit`), Arcane Match (`arcane-match`) and Spirit Sweeper (`spirit-sweeper`). They follow the same pattern as the Greenhouse and the Sand Tray:

- Each game is one entry in `GAMES` (`src/webview/games/registry.ts`). The shelf, the tabs, the atrium station and the saved-state defaults all come from that entry.
- Each game is a controlled React component. It draws from `state` (the saved slice merged over the defaults) and saves by calling `patch(fields)`, which becomes one `minigame:patch` message carrying only that game's changed fields.
- Every rule decision is made by a pure function in `src/shared/games/`. The components only hold view concerns: the current hover, which mode button is lit, the 820 ms mismatch timeout.
- No game has a timer, a countdown, a streak or a punishing score. While `frozen` is true, a game ignores clicks and starts no timeouts.

All puzzle, board, charm and colour data is copied verbatim from the Appendices of `requirements.md` (A: Nonogram puzzles, B: Circuit boards, C: Match charms, D: Sweeper number colours). This document references those appendices and never restates or alters them. Where a puzzle looks odd, the data still stands as written.

No change is needed in `studioCore.ts` or `protocol.ts`. `minigame:patch` already carries `{ game: string; patch: Record<string, unknown> }`, and `Studio_Core.patchGame` merges named fields only into the slice stored under the game's id.

## Architecture

```mermaid
flowchart LR
  subgraph shared[src/shared/games - pure TS]
    NG[nonogram.ts]
    CI[circuit.ts]
    MA[match.ts]
    SW[sweeper.ts]
    LCG[lcg.ts]
    DATA[nonogramData.ts / circuitData.ts / matchData.ts]
  end
  subgraph webview[src/webview/games]
    C1[LanternNonogram.tsx]
    C2[LanternCircuit.tsx]
    C3[ArcaneMatch.tsx]
    C4[SpiritSweeper.tsx]
    REG[registry.ts]
    ICONS[icons.tsx + charmArt.tsx]
  end
  OV[GameOverlay.tsx] -->|state, patch, frozen| C1 & C2 & C3 & C4
  C1 --> NG
  C2 --> CI
  C3 --> MA
  C4 --> SW
  MA & SW --> LCG
  REG --> C1 & C2 & C3 & C4
  REG -->|setStations| GEO[engine/geometry.ts]
  C1 & C2 & C3 & C4 -->|patch| CORE[studioCore patchGame]
```

Data flow for one click: the component calls a pure function with the current slice values, gets a new value, then calls `patch({ ...changed fields })`. The core saves and posts a full `state:snapshot`. The overlay re-renders the component from the new `state`. A component never keeps a second copy of saved fields.

## File layout

```text
src/shared/games/
  lcg.ts              lcgShuffle (shared by Match and Sweeper)
  nonogramData.ts     the ten puzzles of Appendix A, as written
  nonogram.ts         clues, line check, solved check, cell toggles
  circuitData.ts      the six boards of Appendix B, as written (cell strings)
  circuit.ts          parse, ports, power spread, lamps, rotate, solved
  matchData.ts        the eight charms of Appendix C
  match.ts            deck build, flip rules, mismatch resolve
  sweeper.ts          sizes, mine placement, counts, reveal, flood fill, chord, result

src/webview/games/
  LanternNonogram.tsx   (+ NONOGRAM_DEFAULTS)
  LanternCircuit.tsx    (+ CIRCUIT_DEFAULTS)
  ArcaneMatch.tsx       (+ MATCH_DEFAULTS)
  SpiritSweeper.tsx     (+ SWEEPER_DEFAULTS)
  charmArt.tsx          eight 34x34 SVG charm icons, one wisp, one flag
  icons.tsx             existing file, gains four shelf icons
  registry.ts           existing file, gains four entries
src/webview/audio/sounds.ts     gains sound names (see Sounds)
src/webview/engine/geometry.ts  STATION_SLOTS already holds slots 2 to 6; no new slots
src/webview/styles/games.css    existing file, gains the four games' styles
```

Styles stay in `src/webview/styles/games.css`, using the tokens from `tokens.css` only (`--ink-2`, `--hair`, `--brass`, `--candle`, `--done`, `--rose`, `--spectral`, `--bone`). The glow colours, charm colours and number colours come from the appendices, so they are the only raw colours in these components. Board banners and the shelf use the parchment gradient and serif display type, with section rules in the usual 11 px brass style.

## Components and Interfaces

### Shared helpers: `src/shared/games/lcg.ts`

```ts
/**
 * The LCG_Shuffle. s = (seed >>> 0) || 12345. Fisher-Yates from the last index down.
 * At each step s = (Math.imul(1664525, s) + 1013904223) >>> 0, j = s % (i + 1), swap i and j.
 * Returns a new array and leaves the input unchanged.
 */
export function lcgShuffle<T>(items: readonly T[], seed: number): T[];
```

### Nonogram: `src/shared/games/nonogram.ts`

```ts
export interface NonogramPuzzle {
  id: string; title: string; size: number; artifact: string; glow: string;
  rows: readonly string[];            // '01110', as in Appendix A
}
/** 0 empty, 1 filled, 2 marked. The grid is size*size, row-major. */
export type NonogramCell = 0 | 1 | 2;
export type NonogramMode = 'fill' | 'mark';

export const NONOGRAM_PUZZLES: readonly NonogramPuzzle[];       // nonogramData.ts, Appendix A
export function puzzleById(id: string): NonogramPuzzle | undefined;

/** Run lengths of consecutive 1s, or [0] when the line has none. */
export function lineClue(line: readonly number[]): number[];
export function rowClues(rows: readonly string[]): number[][];
export function colClues(rows: readonly string[]): number[][];

/** A marked cell counts as empty. True when the filled cells of the line give exactly `clue`. */
export function lineMatches(cells: readonly NonogramCell[], clue: readonly number[]): boolean;
export function rowMatches(grid: readonly NonogramCell[], size: number, rowClues: number[][]): boolean[];
export function colMatches(grid: readonly NonogramCell[], size: number, colClues: number[][]): boolean[];
/** Every row and column clue is matched. A grid that differs from the stored rows but fits all clues is solved. */
export function isSolved(grid: readonly NonogramCell[], puzzle: NonogramPuzzle): boolean;

export function emptyGrid(size: number): NonogramCell[];
/** Left click in Fill mode: empty<->filled, marked->filled. In Mark mode: empty<->marked, filled->marked. */
export function clickCell(grid: readonly NonogramCell[], index: number, mode: NonogramMode): NonogramCell[];
/** Right click, either mode: empty<->marked, filled->marked. */
export function rightClickCell(grid: readonly NonogramCell[], index: number): NonogramCell[];
export function shelfLabel(solvedIds: readonly string[]): string;   // 'Lounge shelf (n/10 artifacts)'
```

Clue example: `tiny-ghost` gives rows `3 | 5 | 1 1 1 | 5 | 1 1 1` and columns `4 | 2 1 | 5 | 2 1 | 4`, as Requirement 5.3 states. Clue lists are computed, never stored.

Mark mode on a filled cell: Requirement 6.3 only names empty<->marked, so `clickCell` in Mark mode leaves a filled cell as it is. Right-click on a filled cell likewise changes nothing. The `Fill` rule "make a marked cell filled" is the only conversion between marked and filled.

### Circuit: `src/shared/games/circuit.ts`

```ts
export type CircuitKind = 'P' | 'B' | 'S' | 'L' | 'T' | 'X' | '.';
export type Dir = 0 | 1 | 2 | 3;                 // N E S W

export interface CircuitTile { kind: CircuitKind; solutionRot: number; startRot: number; locked: boolean }
export interface CircuitBoard { id: string; title: string; size: number; hint: string; tiles: CircuitTile[] }

/** Base ports: '.' none, S [0,2], L [0,1], T [0,1,2], X [0,1,2,3], P [1], B [3]. */
export const BASE_PORTS: Readonly<Record<CircuitKind, readonly Dir[]>>;

/** The cell strings of Appendix B, as written. */
export const CIRCUIT_BOARD_SOURCES: readonly { id: string; title: string; size: number; hint: string; cells: string }[];
/** Parses '<kind><solutionRot>/<startRot>' with optional '*'. Sources, lamps and '.' are always locked. */
export function parseBoard(src: CircuitBoardSource): CircuitBoard;
export const CIRCUIT_BOARDS: readonly CircuitBoard[];
export function boardById(id: string): CircuitBoard | undefined;

/** Each base direction d maps to (d + rot) % 4. */
export function portsOf(kind: CircuitKind, rot: number): Dir[];
/** Start rotations, with sources and lamps at their solution rotation. */
export function startRotations(board: CircuitBoard): number[];

/** Breadth-first spread from every source. A powered tile with a port toward a neighbour powers the
 *  neighbour when its ports include (dir + 2) % 4. Returns one flag per tile. */
export function powered(board: CircuitBoard, rots: readonly number[]): boolean[];
export function lampCount(board: CircuitBoard): number;
export function poweredLamps(board: CircuitBoard, power: readonly boolean[]): number;
/** Every lamp is powered, whatever the rotations are. */
export function isSolved(board: CircuitBoard, rots: readonly number[]): boolean;
/** Rotates one unlocked non-empty tile one quarter turn clockwise. Returns the same array contents when locked. */
export function rotateTile(board: CircuitBoard, rots: readonly number[], index: number): number[];
export function shelfLabel(litIds: readonly string[]): string;   // 'House blueprints (n/6 lit)'
```

Requirement 9.17 (no board starts solved) is a property of the Appendix B data. It is not enforced in code and not tested; the data is used as written. `isSolved` is checked after a rotation to choose between the chime and the brass click.

### Match: `src/shared/games/match.ts`

```ts
export interface Charm { id: string; name: string; color: string }     // matchData.ts, Appendix C, in order
export const CHARMS: readonly Charm[];
export type TableSize = 12 | 16;
export const DEFAULT_SEED = 4201;

/** First 6 charms for 12 cards, all 8 for 16. Pushes `<id>_a_<seed>` then `<id>_b_<seed>` for each
 *  charm in order, then applies lcgShuffle with the seed. */
export function buildDeck(size: TableSize, seed: number): string[];
/** 'key_b_4201' -> 'key'. */
export function charmOf(cardId: string): string;

/** Card state per slot: 0 face down, 1 face up (waiting or mismatched), 2 matched. */
export type CardState = 0 | 1 | 2;

export interface FlipResult {
  cards: CardState[];
  turnsTaken: number; pairsFound: number; boardsCompleted: number;
  /** Set when the flip showed a mismatched pair: the two slots to turn face down after 820 ms. */
  mismatch: [number, number] | null;
  cleared: boolean;
}
export const MISMATCH_MS = 820;

/** One click on slot `index`. Face-up or matched cards change nothing. A click while a mismatch is
 *  showing first turns the two mismatched cards face down, then starts a new turn with the clicked card up. */
export function flip(deck: readonly string[], cards: readonly CardState[], index: number,
                     counters: { turnsTaken: number; pairsFound: number; boardsCompleted: number }): FlipResult;
/** Loading saved state: a mismatched pair (two face-up cards that are not a pair) becomes face down. */
export function settleLoaded(deck: readonly string[], cards: readonly CardState[]): CardState[];
export function isCleared(cards: readonly CardState[]): boolean;
```

Expected order for seed 4201 and 12 cards (Requirement 10.5): `key_b`, `moon_b`, `mug_b`, `fern_b`, `lantern_b`, `mug_a`, `fern_a`, `spirit_a`, `spirit_b`, `key_a`, `lantern_a`, `moon_a`. The slice stores the deck order as these `charm_a`/`charm_b` ids (without the `_<seed>` suffix, which is added only for the key stored in `buildDeck`'s output), so a reload shows the same table.

### Sweeper: `src/shared/games/sweeper.ts`

```ts
export interface SweeperSize { id: 'cozy' | 'classic'; label: string; cols: number; rows: number; wisps: number }
export const SWEEPER_SIZES: readonly SweeperSize[];
//  cozy    'Cozy 8×8 (10 wisps)'      8x8,   10
//  classic 'Classic 10×10 (16 wisps)' 10x10, 16

/** Cell state: 0 closed, 1 revealed, 2 flagged. Row-major. */
export type SweeperCell = 0 | 1 | 2;
export type SweeperResult = 'playing' | 'won' | 'lost';

/** Every cell outside the 3x3 block around `first` (clipped at the edges), in row-major order,
 *  shuffled with lcgShuffle(seed), then the first `wisps` cells. Returns sorted indexes. */
export function placeWisps(size: SweeperSize, first: number, seed: number): number[];
/** The first-reveal seed: clock-based, 98765 when it would be 0. */
export function firstRevealSeed(now: number): number;

export function neighbours(size: SweeperSize, index: number): number[];
export function wispCounts(size: SweeperSize, wisps: readonly number[]): number[];

export interface RevealOutcome { cells: SweeperCell[]; result: SweeperResult; boardsWon: number }
/** Reveals one cell. A flagged or revealed cell is ignored. A zero cell flood-fills its neighbours
 *  and leaves flagged cells closed. A wisp loses the board. When every non-wisp cell is revealed,
 *  every wisp cell becomes a flag and boardsWon goes up by one. */
export function reveal(size: SweeperSize, wisps: readonly number[], cells: readonly SweeperCell[],
                       index: number, boardsWon: number): RevealOutcome;
export function toggleFlag(cells: readonly SweeperCell[], index: number): SweeperCell[];
/** A revealed number whose flagged neighbours equal it reveals the other unflagged neighbours.
 *  A chord that reveals a wisp loses the board as a direct reveal does. */
export function chord(size: SweeperSize, wisps: readonly number[], cells: readonly SweeperCell[],
                      index: number, boardsWon: number): RevealOutcome;
export function wispsLeft(size: SweeperSize, cells: readonly SweeperCell[]): number;   // wisps - flags
```

The first reveal calls `placeWisps` with `firstRevealSeed(Date.now())`, saves the placed `wisps` and clears `firstReveal`, then calls `reveal`. The 3×3 exclusion guarantees that the first cell has zero neighbouring wisps, so its flood fill opens at least the 3×3 block. A won or lost board accepts no further `reveal`, `toggleFlag` or `chord`; the component checks `result` before it calls them.

On a loss, the component shows every wisp from the saved `wisps` list; the saved `cells` stay as they were. On a win, `reveal` turns each wisp cell into a flag.

### Components (`src/webview/games/`)

All four implement `GameProps` from `types.ts` and export a `*_DEFAULTS` constant that the registry uses.

| Component | Draws | Calls |
|---|---|---|
| `LanternNonogram` | clue strip above, clue column beside, size×size cell grid, Fill/Mark/Clear buttons, banner, shelf | `rowClues`, `colClues`, `rowMatches`, `colMatches`, `isSolved`, `clickCell`, `rightClickCell`, `shelfLabel` |
| `LanternCircuit` | 48 px tile grid on a canvas-free SVG, hint, "Lamps a/b" badge, Reset, banner, shelf | `parseBoard` data, `powered`, `poweredLamps`, `rotateTile`, `isSolved`, `startRotations`, `shelfLabel` |
| `ArcaneMatch` | card grid (4×3 or 4×4), buttons, banner, "Deal fresh table" | `buildDeck`, `flip`, `settleLoaded`, `isCleared` |
| `SpiritSweeper` | board grid, size selector, mode toggle, badge, tip, banners | `placeWisps`, `reveal`, `toggleFlag`, `chord`, `wispsLeft`, `wispCounts` |

Behaviour that stays in the component:

- `onContextMenu` calls `preventDefault()` on the Nonogram and Sweeper grids, then runs the right-click action.
- Every handler returns at once when `frozen` is true. No `setTimeout` starts while `frozen` is true.
- Match: a mismatch starts one `setTimeout(MISMATCH_MS)` held in a ref. The effect cleanup clears it on close, on hide and on unmount. A click on a face-down card during the wait clears the timeout and calls `flip`, which resolves the mismatch at once.
- Sounds play from the handler that makes the move, never from a render.
- Banners and shelf labels use the exact strings in the requirements. Counts come from the shared helpers.
- Circuit tiles are 48 px wide. Each port is an arm from the tile centre: dark brass when not powered, candle amber with a pale core when powered. A source is an ember disc and a lamp is a disc that lights while powered.
- Match draws a face-down card with a small star, and a face-up card with its charm icon (34×34 SVG from `charmArt.tsx`) and its name. Sweeper draws numbers in the Appendix D colours, a wisp as a small ghost wisp and a flag as a little brass lantern flag.

## Data Models

Each game's slice is stored under its id. The registry merges saved fields over the defaults one field at a time, and drops a saved field whose kind differs from the default (`gameState` in `registry.ts`). Arrays must stay arrays and strings strings, so the defaults below fix each field's kind. Grids are stored as arrays of small integers, not strings.

### `lantern-nonogram`

```ts
export const NONOGRAM_DEFAULTS = {
  puzzleId: 'tiny-ghost',      // string
  grid: [] as number[],        // [] means "empty grid of the current puzzle's size"
  mode: 'fill',                // 'fill' | 'mark'
  moves: 0,                    // number, adds one per cell click
  solvedIds: [] as string[],
};
```

A grid of the wrong length (for example after switching puzzle in an older save) is treated as empty by the component. Patches:

- Cell click: `{ grid, moves }`.
- Mode button: `{ mode }`.
- Clear: `{ grid: <all zeros> }` (keeps `solvedIds` and `moves`).
- Solve: `{ solvedIds: [...solvedIds, id] }` in the same action as the click that solved it, only when the id is not yet listed.
- Pick a different puzzle: `{ puzzleId, grid: <all zeros>, moves: 0 }`.
- Pick the current puzzle: no patch.

### `lantern-circuit`

```ts
export const CIRCUIT_DEFAULTS = {
  boardId: 'hallway-sconce',
  rots: [] as number[],        // [] means "the start rotations of the current board"
  litIds: [] as string[],
};
```

Patches: tile click `{ rots }` (plus `litIds` when the move solves a board not yet lit); Reset `{ rots: <start rotations> }`; pick a different board `{ boardId, rots: <start rotations> }`; pick the current board sends no patch. A `rots` array of the wrong length is treated as the start rotations.

### `arcane-match`

```ts
export const MATCH_DEFAULTS = {
  size: 12,                    // 12 | 16
  seed: 4201,
  cards: [] as number[],       // 0 down, 1 up, 2 matched; [] means all face down
  pairsFound: 0,
  turnsTaken: 0,
  boardsCompleted: 0,
};
```

The deck is not saved; it is rebuilt with `buildDeck(size, seed)`. `settleLoaded` runs when the component first reads a saved slice, so a mismatched pair that was face up at save time is drawn face down and needs no timeout. Patches: a flip `{ cards, turnsTaken, pairsFound, boardsCompleted }`; "4×3 cozy" `{ size: 12, seed: Date.now(), cards: [], pairsFound: 0, turnsTaken: 0 }`; "4×4 full" the same with `size: 16`; "Reshuffle" and "Deal fresh table" the same with the current size. `boardsCompleted` is never reset by a deal. The first deal after a fresh install uses the default seed 4201.

### `spirit-sweeper`

```ts
export const SWEEPER_DEFAULTS = {
  sizeId: 'cozy',              // 'cozy' | 'classic'
  wisps: [] as number[],       // placed at the first reveal; [] before it
  cells: [] as number[],       // 0 closed, 1 revealed, 2 flagged; [] means all closed
  mode: 'reveal',              // 'reveal' | 'flag'
  firstReveal: true,           // true until the first reveal places the wisps
  result: 'playing',           // 'playing' | 'won' | 'lost'
  boardsWon: 0,
};
```

Patches: a reveal, flag or chord `{ cells, result, boardsWon }` (the first reveal also sends `{ wisps, firstReveal: false }`); mode toggle `{ mode }`; size change or "Fresh board" / "New board" `{ sizeId, wisps: [], cells: [], firstReveal: true, result: 'playing' }`, which keeps `boardsWon`. Only changed fields are named, so a late save cannot overwrite another field.

### Registry entries

Added to `GAMES` in this order, after `greenhouse` (station 0) and `sandtray` (station 1):

| id | tab | icon | station | sound | component | defaults |
|---|---|---|---|---|---|---|
| `lantern-nonogram` | Lantern Nonogram | `NonogramIcon` | 2 | `nonogram-open` | `LanternNonogram` | `NONOGRAM_DEFAULTS` |
| `lantern-circuit` | Lantern Circuit | `CircuitIcon` | 3 | `circuit-open` | `LanternCircuit` | `CIRCUIT_DEFAULTS` |
| `arcane-match` | Arcane Match | `MatchIcon` | 4 | `match-open` | `ArcaneMatch` | `MATCH_DEFAULTS` |
| `spirit-sweeper` | Spirit Sweeper | `SweeperIcon` | 5 | `sweeper-open` | `SpiritSweeper` | `SWEEPER_DEFAULTS` |

`setStations(GAMES.map(...))` already reads this list, so the engine draws one table, candle and brass plaque per entry at `STATION_SLOTS[station]` (slots 2 to 5; slot 6 stays free), with the plaque showing the tab label. The Game_Overlay lists each entry on the shelf and as a tab, and plays the entry's `sound` when the game opens. The existing station layout reserves each table's own footprint only, so atrium paths stay clear. If a slot's footprint overlaps a path in `nav.ts`, fix the station slot in `geometry.ts`, not the game.

### Sounds (`src/webview/audio/sounds.ts`)

`SoundName` gains these names, each synthesised with the existing `tone` and `hiss` helpers (no audio files):

| Name | Used by | Voice |
|---|---|---|
| `nonogram-open` | opening the Nonogram | soft chalk hiss and one low sine |
| `circuit-open` | opening the Circuit | two short brass tones |
| `match-open` | opening the Match | three light triangle notes |
| `sweeper-open` | opening the Sweeper | low sine with a short hush |
| `chime` | Nonogram solve, Circuit solve | the existing `arpeggio` notes, as an alias or a copy |
| `brass-click` | Circuit rotation | short bandpass tick with a low tone |
| `brass-click-high` | Circuit rotation that ends powered | the same tick, pitched higher |

Each new sound stays at or under the gain of the existing opening sounds (0.07).

## Error Handling

- **Bad saved data.** `gameState` drops fields of the wrong kind. Components also check values that kind alone cannot catch: an unknown `puzzleId` or `boardId` falls back to the first entry; a `grid`, `rots` or `cells` array of the wrong length is treated as empty; a number outside the allowed range in `cards` or `cells` is treated as 0.
- **Unknown size or mode strings.** Fall back to the default (`cozy`, `fill`, `reveal`).
- **Frozen.** All handlers return before they call a pure function or `patch`.
- **Stale timeout.** The Match clears its mismatch timeout in effect cleanup and before every new flip, so a closed or hidden game never patches late.
- **Pure functions.** They never throw on in-range input and return new arrays. An out-of-range `index` returns the input values unchanged.
- **Sound.** `playSound` already does nothing while sound is off or before a user gesture.

## Testing Strategy

No tests are written for these games; see `.kiro/steering/testing.md`.
