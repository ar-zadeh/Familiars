// Flat colours for the world, from art-direction.md and the themes in rooms.ts.

import type { Theme } from '../../shared/types';

export const CANVAS_CLEAR = '#07060a';
export const TABLE_WOOD = '#5b2f22';
export const TABLE_WOOD_LIGHT = '#7a4330';
export const BRASS_DARK = '#8a6a2c';

export const GRASS = '#17231a';
export const GRASS_DARK = '#101a12';
export const GRASS_LIGHT = '#22331f';
export const GRAVEL = '#6b5f52';
export const FLAGSTONE = '#4a4147';
export const STONE_CAP = '#6a5a5e';
export const WALL_SIDE = '#3a2f34';

export type FloorKind = 'parquet' | 'checker' | 'planks' | 'flagstone' | 'wide';

export interface ThemeStyle {
  floor: FloorKind;
  floorA: string;
  floorB: string;
  wall: string;
  wainscot: string;
  rug: string;
  rugTrim: string;
  chair: string;
  label: string;
}

export const THEME_STYLES: Record<Theme, ThemeStyle> = {
  docs: {
    floor: 'parquet',
    floorA: '#8a5a3a',
    floorB: '#7a4c30',
    wall: '#4b2a33',
    wainscot: '#5a3a2a',
    rug: '#7a2437',
    rugTrim: '#d6b26e',
    chair: '#6a2a3a',
    label: 'Printing press',
  },
  tests: {
    floor: 'checker',
    floorA: '#cdbf9f',
    floorB: '#4b3a3e',
    wall: '#3d3a2e',
    wainscot: '#54483a',
    rug: '#2f5a3d',
    rugTrim: '#d6b26e',
    chair: '#2f4a3a',
    label: 'Flasks',
  },
  frontend: {
    floor: 'planks',
    floorA: '#7a5238',
    floorB: '#6a4530',
    wall: '#3a2f4f',
    wainscot: '#4a3a3a',
    rug: '#5b3a73',
    rugTrim: '#e0b86a',
    chair: '#4b2f5e',
    label: 'Easel',
  },
  backend: {
    floor: 'flagstone',
    floorA: '#5d5148',
    floorB: '#4e443d',
    wall: '#3b3430',
    wainscot: '#4a3f38',
    rug: '#8a3d22',
    rugTrim: '#d6b26e',
    chair: '#5e3d24',
    label: 'Server rack',
  },
  general: {
    floor: 'wide',
    floorA: '#8b6a48',
    floorB: '#7a5b3c',
    wall: '#43312a',
    wainscot: '#5a4232',
    rug: '#6b5a2a',
    rugTrim: '#efe4cc',
    chair: '#6b4a2a',
    label: 'Workbench',
  },
};

/** The look of a closed wing: worn grey-brown planks, dull greyish-purple walls, a faded rug. */
export const CLOSED_STYLE: ThemeStyle = {
  floor: 'planks',
  floorA: '#4f4640',
  floorB: '#463e3c',
  wall: '#413a49',
  wainscot: '#4a4350',
  rug: '#4a4350',
  rugTrim: '#6d6470',
  chair: '#4a4350',
  label: 'Dust sheets',
};