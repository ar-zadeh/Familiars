import type { NonogramPuzzle } from './nonogram';

/**
 * The ten Lantern Nonogram puzzles of more-lounge-games/requirements.md, Appendix A.
 * Copied exactly as written. Rows run top to bottom and '1' means filled.
 */
export const NONOGRAM_PUZZLES: readonly NonogramPuzzle[] = [
  {
    id: 'tiny-ghost',
    title: 'Kiro Spirit',
    size: 5,
    artifact: 'Tiny Spirit Figurine',
    glow: '#7ee8dc',
    rows: ['01110', '11111', '10101', '11111', '10101'],
  },
  {
    id: 'warm-mug',
    title: 'Steaming Mug',
    size: 5,
    artifact: 'Ceramic Tea Cup',
    glow: '#f4c58a',
    rows: ['01010', '00000', '11111', '11101', '11110'],
  },
  {
    id: 'house-lantern',
    title: 'Brass Lantern',
    size: 5,
    artifact: 'Glowing Sconce',
    glow: '#fbbf24',
    rows: ['00100', '01110', '01010', '01110', '00100'],
  },
  {
    id: 'crescent-moon',
    title: 'Twilight Moon',
    size: 5,
    artifact: 'Moon Charm',
    glow: '#c4b5fd',
    rows: ['01110', '11000', '11000', '11000', '01110'],
  },
  {
    id: 'potted-fern',
    title: 'Studio Fern',
    size: 5,
    artifact: 'Potted Sprout',
    glow: '#86efac',
    rows: ['01010', '10101', '00100', '01110', '01110'],
  },
  {
    id: 'ghost-cat',
    title: 'Ghost Cat',
    size: 5,
    artifact: 'Spectral Cat',
    glow: '#f9a8d4',
    rows: ['10001', '11111', '10101', '11111', '01110'],
  },
  {
    id: 'brass-key',
    title: 'Attic Key',
    size: 7,
    artifact: 'Skeleton Key',
    glow: '#fcd34d',
    rows: ['0011100', '0100010', '0011100', '0001000', '0001100', '0001000', '0001110'],
  },
  {
    id: 'potion-flask',
    title: 'Test Elixir',
    size: 7,
    artifact: 'Bubbling Test Flask',
    glow: '#67e8f9',
    rows: ['0011100', '0001000', '0011100', '0110110', '1111111', '1111111', '0111110'],
  },
  {
    id: 'retro-floppy',
    title: 'Spectral Disk',
    size: 7,
    artifact: 'Archive Diskette',
    glow: '#93c5fd',
    rows: ['1111110', '1011011', '1011011', '1111111', '1000001', '1011101', '1111111'],
  },
  {
    id: 'spell-book',
    title: 'Code Grimoire',
    size: 7,
    artifact: 'Bound Spec Book',
    glow: '#d8b4fe',
    rows: ['0111110', '1100010', '1101010', '1101010', '1100010', '1111110', '0111111'],
  },
];
