// Generates a familiar's look from its session id. The same id always gives the same character.
// Plain TypeScript: no vscode, no DOM, no node: imports.

import type { CostumePiece } from './costumes';
export type HairStyle = 'short' | 'bob' | 'long' | 'bun' | 'spiky' | 'curly' | 'ponytail';
export type Accessory = 'glasses' | 'scarf' | 'beanie' | 'headphones' | 'lantern' | 'none';
export type Trinket = 'mug' | 'plant' | 'duck' | 'crystal' | 'notes';

export interface Character {
  firstName: string;
  lastName: string;
  skin: string;
  hairStyle: HairStyle;
  hairColour: string;
  eyeColour: string;
  /** Shirt colour. */
  outfitTop: string;
  /** Trousers or skirt colour. */
  outfitBottom: string;
  cloak: string;
  cloakLining: string;
  accessory: Accessory;
  /** Colour of the scarf, beanie or headphones. */
  accessoryColour: string;
  trinket: Trinket;
  /** One short line, shown in the speech tag when the hood lifts. */
  intro: string;
  /** Costume pieces from a persona. Set by withCostume in costumes.ts. */
  costume?: readonly CostumePiece[];
}

const FIRST_NAMES = [
  'Ada', 'Bram', 'Cassia', 'Dorian', 'Edda', 'Fenn', 'Greta', 'Hollis', 'Ivo', 'Juno', 'Kestrel', 'Linnea',
  'Mortimer', 'Nell', 'Orla', 'Percival', 'Quill', 'Rowan', 'Sable', 'Thaddeus', 'Una', 'Vesper', 'Wren', 'Yorick',
] as const;

const LAST_NAMES = [
  'Ashgrove', 'Blackwood', 'Candlewick', 'Duskmantle', 'Emberly', 'Foxglove', 'Gravesend', 'Hollowell',
  'Inkwell', 'Larkspur', 'Mothwing', 'Nightingale', 'Oakenshaw', 'Pennywhistle', 'Rookwood', 'Starling',
  'Thistledown', 'Underhill', 'Wickerby', 'Yarrow',
] as const;

const SKIN_TONES = ['#f3d2b3', '#e6b48a', '#cf9167', '#a96d49', '#7d4d33', '#573424'] as const;

const HAIR_STYLES: readonly HairStyle[] = ['short', 'bob', 'long', 'bun', 'spiky', 'curly', 'ponytail'];

const HAIR_COLOURS = [
  '#2a1a14', '#4a2c1e', '#7a4a28', '#b9783a', '#dcb56e', '#c9c0b0', '#8a2f3a', '#3a2f55',
] as const;

const EYE_COLOURS = ['#2b1d14', '#4a3320', '#3b5a45', '#4a4f8f', '#6a3a2a'] as const;

const OUTFIT_TOPS = [
  '#a5483f', '#c98b3a', '#5e7a4a', '#8a5a8f', '#b86b5c', '#4a4f8f', '#d9c9a0', '#7a3b52',
] as const;

const OUTFIT_BOTTOMS = ['#3a2f3a', '#4b3a2a', '#2f3b34', '#53384a', '#3d3a52', '#5a4a3a'] as const;

const CLOAKS = ['#4b2f5e', '#2f4a3a', '#6a2a3a', '#3c3a63', '#5e3d24', '#44323f', '#6b4a2a', '#3a2f55'] as const;

const CLOAK_LININGS = ['#d6b26e', '#b9aaff', '#f2b45a', '#ff8da2', '#93e2b6', '#efe4cc'] as const;

const ACCESSORIES: readonly Accessory[] = ['glasses', 'scarf', 'beanie', 'headphones', 'lantern', 'none', 'none'];

const ACCESSORY_COLOURS = ['#c98b3a', '#a5483f', '#5e7a4a', '#8a5a8f', '#d9c9a0', '#4a4f8f'] as const;

const TRINKETS: readonly Trinket[] = ['mug', 'plant', 'duck', 'crystal', 'notes'];

const INTROS = [
  '{first} here. Where do I start?',
  'The candle is lit. Let us begin.',
  'A fresh note. Mine, I think.',
  'Back from the other side. Hello!',
  'I brought my own mug.',
  'Hood down, sleeves up.',
  'Say the word and I will haunt the code.',
  'Pull up a chair. Not that one.',
  'Quiet in here. I like it.',
  'Do not mind the glow. It is only me.',
  'Spirits high. Tests higher.',
  '{first} reporting for duty.',
] as const;

/** FNV-1a, 32 bit. */
export function hashString(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** A small seeded random number generator that returns numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Builds the character for a session id. Deterministic: the id is the only input. */
export function generateCharacter(sessionId: string): Character {
  const next = mulberry32(hashString(sessionId));
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;

  const firstName = pick(FIRST_NAMES);
  const lastName = pick(LAST_NAMES);
  return {
    firstName,
    lastName,
    skin: pick(SKIN_TONES),
    hairStyle: pick(HAIR_STYLES),
    hairColour: pick(HAIR_COLOURS),
    eyeColour: pick(EYE_COLOURS),
    outfitTop: pick(OUTFIT_TOPS),
    outfitBottom: pick(OUTFIT_BOTTOMS),
    cloak: pick(CLOAKS),
    cloakLining: pick(CLOAK_LININGS),
    accessory: pick(ACCESSORIES),
    accessoryColour: pick(ACCESSORY_COLOURS),
    trinket: pick(TRINKETS),
    intro: pick(INTROS).replace('{first}', firstName),
  };
}

/** Full display name, for example "Ada Candlewick". */
export function fullName(character: Character): string {
  return `${character.firstName} ${character.lastName}`;
}
