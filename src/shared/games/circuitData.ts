/** Circuit board data, copied exactly from Appendix B of .kiro/specs/more-lounge-games/requirements.md. */

export interface CircuitBoardSource {
  id: string;
  title: string;
  size: number;
  hint: string;
  /** Rows separated by '|', cells by spaces. Each cell is `<kind><solutionRot>/<startRot>` with an optional trailing `*`, or `.`. */
  cells: string;
}

export const CIRCUIT_BOARD_SOURCES: readonly CircuitBoardSource[] = [
  {
    id: 'hallway-sconce',
    title: 'Hallway Sconce',
    size: 4,
    hint: 'Route warm candlelight across the corridor to two brass lamps.',
    cells: 'P0/0* S1/0 T1/3 B0/0* | . . S0/1 . | . L1/3 L3/1 . | . L0/2 S1/0 B0/0*',
  },
  {
    id: 'study-desk-loop',
    title: 'Study Desk Conduit',
    size: 4,
    hint: 'Light up the reading lamp and the corner alcove lantern.',
    cells: 'P1/1* . L1/2 B0/0* | L0/3 S1/0 X0/1 S1/0 | . . L0/2 L2/0 | B2/2* S1/0 S1/0 L3/1',
  },
  {
    id: 'library-arches',
    title: 'Library Arches',
    size: 4,
    hint: 'Branch one amber hearth line into three quiet reading lamps.',
    cells: 'B2/2* S1/0 T1/0 B0/0* | . . S0/1 . | P0/0* S1/0 T2/0 . | . . L0/2 B0/0*',
  },
  {
    id: 'greenhouse-warmth',
    title: 'Greenhouse Warmth',
    size: 5,
    hint: 'Guide gentle brass pipes around the potting bay to warm three lanterns.',
    cells: 'P0/0* L2/0 . L1/3 B0/0* | . S0/1 . S0/1 . | B2/2* X0/0 S1/0 L3/1 . | . S0/1 . . . | . L0/2 S1/0 S1/0 B0/0*',
  },
  {
    id: 'atrium-chandelier',
    title: 'Atrium Chandelier',
    size: 5,
    hint: 'Illuminate all four corners of the atrium from the central hearth.',
    cells: 'B2/2* S1/0 T1/3 S1/0 B0/0* | . . S0/1 . . | P0/0* S1/0 T2/0 . . | . . S0/1 . . | B2/2* S1/0 T3/1 S1/0 B0/0*',
  },
  {
    id: 'observatory-dome',
    title: 'Observatory Dome',
    size: 5,
    hint: 'Weave a calm twilight circuit across the upper tower.',
    cells: 'P1/1* . L1/3 S1/0 B0/0* | L0/2 S1/0 T2/1 . . | . . L0/3 L2/0 . | B2/2* S1/0 T1/3 T2/0 . | . . L0/3 T3/1 B0/0*',
  },
];
