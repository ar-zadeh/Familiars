---
inclusion: always
---

# Art direction: Candlelit Ink

Never use stock dashboard styling: no slate panels, no teal accents, no Tailwind default palette, no tiny uppercase sans-serif labels.

## Principles
1. **Light is the interface.**
   - The house is dark, and light marks what needs you.
   - Working rooms are candlelit, a finished agent holds a green lantern, and an arriving spirit glows violet.
   - Idle rooms sleep in the dark, with only a side candle and moonlight.
   - Every light-coded status also has a text label.
2. **Ink and paper.**
   - Dark ink outlines (`#150f13`, about 2 px).
   - Consistent moonlight from the north windows, with local candlelight.
   - Contact shadows and real materials: wood grain, parquet, checker tile, flagstone, bordered rugs.
   - A light paper grain over everything.
3. **One building.** An H-shaped house in a night garden: two wings of two rooms each, and a central atrium. No boxes floating on a void.
4. **Restraint in the UI.**
   - Dark ink surfaces, brass hairlines and serif display type.
   - Parchment only for things that need attention.
   - One bright action colour: candle amber.
5. **Spooky with a job.** Every spooky element encodes state (see product.md).

## UI tokens (CSS custom properties)
| Token | Value | Use |
|---|---|---|
| `--ink` | `#0e0a0f` | background |
| `--ink-2` | `#151017` | panels |
| `--ink-3` | `#1e1621` | hover, inputs |
| `--ink-4` | `#2a2030` | pressed |
| `--hair` | `rgba(214,178,110,.20)` | hairlines |
| `--hair-strong` | `rgba(214,178,110,.48)` | emphasised borders |
| `--bone` | `#efe4cc` | text |
| `--bone-2` | `#cbbda4` | secondary text |
| `--muted` | `#968a99` | tertiary text |
| `--brass` | `#d6b26e` | rules, crest, small-caps headings |
| `--candle` | `#f2b45a` | working, primary action |
| `--done` | `#93e2b6` | ready, additions |
| `--rose` | `#ff8da2` | approval, deletions, destructive |
| `--spectral` | `#b9aaff` | ghosts, summoning |

- Parchment: gradient `#f5ead2 → #e8d7b2`, text `#2b1d14`, kicker `#8a6440`.
- Candle button: gradient `#f7c977 → #e09b3d`, text `#24160c`.
- Done seal: radial `#6fcf9c → #2f7a55 → #1d5038`.
- Canvas clear colour: `#07060a`. Table wood: `#5b2f22`. Brass: `#c9a04a`.
- Ghost sheet: gradient `#f6f2ff → #c4b6f2`, outline `#2a2140`.

## Type
All three families are under the SIL Open Font License; bundle them as woff2.
- **Cormorant Garamond** 500–700: titles, names, plaques and numerals.
- **Alegreya Sans** 400, 500 and 700: body text, buttons and labels.
- **JetBrains Mono** 400–500: paths, logs and key hints.
- Section rules: 11 px, weight 700, uppercase, letter-spacing .2em, in brass.

## Status = light
| Status | Lantern glass | Room label |
|---|---|---|
| approval | `#ff8da2` | NEEDS YOUR NOD |
| question | `#b9aaff` | HAS A QUESTION |
| ready | `#86e3b4` | READY FOR REVIEW |
| error | `#e5533d` | HIT A SNAG |
| working | `#f2a541` | N AT WORK |
| summoning | `#b8a9ff` | SUMMONING |
| idle | unlit, `#2c2631` | QUIET |

