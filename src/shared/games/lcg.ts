/**
 * LCG_Shuffle from the Glossary of more-lounge-games/requirements.md.
 *
 * Returns a new array. The input is left unchanged. Fisher-Yates runs from the
 * last index down; each step advances a 32-bit linear congruential generator
 * and swaps element i with element j = s % (i + 1).
 */
export function lcgShuffle<T>(items: readonly T[], seed: number): T[] {
  const out = items.slice();
  let s = (seed >>> 0) || 12345;
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}
