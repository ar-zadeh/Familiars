// Persona costumes: a persona from .kiro/agents gives its familiar a fixed set of costume pieces.
// The costume goes on top of the generated character and never changes its face or name.
// Plain TypeScript: no vscode, no DOM.

import { hashString, mulberry32, type Character } from './characterGen';
import type { Note } from './types';

export type CostumePiece =
  | 'monocle'
  | 'wizard-hat'
  | 'crown'
  | 'mortarboard'
  | 'feather'
  | 'bow-tie'
  | 'goggles'
  | 'star-trim'
  | 'raven'
  | 'owl';

/** Where a piece sits. A costume never has two pieces in the same place. */
export type CostumePlace = 'face' | 'head' | 'neck' | 'cloak' | 'shoulder';

const PLACE: Record<CostumePiece, CostumePlace> = {
  monocle: 'face',
  goggles: 'face',
  'wizard-hat': 'head',
  crown: 'head',
  mortarboard: 'head',
  feather: 'head',
  'bow-tie': 'neck',
  'star-trim': 'cloak',
  raven: 'shoulder',
  owl: 'shoulder',
};

const PIECES = Object.keys(PLACE) as CostumePiece[];

/** The persona whose costume always has the monocle. */
export const REVIEWER_PERSONA = 'semantic_reviewer';

export function placeOf(piece: CostumePiece): CostumePlace {
  return PLACE[piece];
}

/** The costume of a persona. Empty for no persona. The same name always gives the same pieces. */
export function costumeFor(persona: string): CostumePiece[] {
  const name = persona.trim();
  if (name === '') return [];
  const next = mulberry32(hashString(`costume:${name}`));
  const pick = (list: readonly CostumePiece[]): CostumePiece => list[Math.floor(next() * list.length)] as CostumePiece;
  const first = name === REVIEWER_PERSONA ? 'monocle' : pick(PIECES);
  const rest = PIECES.filter((piece) => PLACE[piece] !== PLACE[first]);
  // Always drawn, so the random sequence does not depend on the choice.
  const second = pick(rest);
  const wantsSecond = next() < 0.6;
  return wantsSecond ? [first, second] : [first];
}

/**
 * Puts the costume of a persona on a character. Hat or goggles replace a conflicting beanie,
 * headphones or glasses, and a bow tie replaces a scarf. Face, hair and name stay as generated.
 */
export function withCostume(character: Character, persona: string): Character {
  const costume = costumeFor(persona);
  if (costume.length === 0) return character;
  const places = costume.map(placeOf);
  let accessory = character.accessory;
  if (places.includes('head') && (accessory === 'beanie' || accessory === 'headphones')) accessory = 'none';
  if (places.includes('face') && accessory === 'glasses') accessory = 'none';
  if (places.includes('neck') && accessory === 'scarf') accessory = 'none';
  return { ...character, accessory, costume };
}

/** The persona of a session's note, and whether the note is a reviewer's. */
export function personaOf(notes: readonly Note[], sessionId: string): { persona: string; reviewer: boolean } {
  const note = notes.find((candidate) => candidate.sessionId === sessionId);
  return { persona: note?.persona ?? '', reviewer: note?.handoffFrom !== undefined };
}

/** "Name (Rev)" for a reviewer, or the name itself. */
export function tagName(name: string, reviewer: boolean): string {
  return reviewer ? `${name} (Rev)` : name;
}
