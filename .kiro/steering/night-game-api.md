---
inclusion: manual
---

# Night game API (apiVersion 1)

This is the contract for a night game, the small lounge game that The Night Workshop makes. The extension copies this file into the crew's workbench as `context/game-api.md` at the start of every run, so the crew reads it there. It is loaded into no other chat (`inclusion: manual`).

A night game is **two plain-text files** in the current folder: `manifest.json` and `game.js`. The crew writes only `design.md`, `game.js`, `manifest.json` and `morning-note.md`. Everything under `context/` is read-only.

## The Static_Check is a filter, not the wall

The extension scans `game.js` for banned words before it runs anything. That scan is a filter that stops the obvious. The real walls are the sealed frame the game plays in (no network, no storage, no parent page) and the permission policy that confines the crew to its own folder. Do not try to get round the scan: a game that tries is dropped.

## manifest.json

A JSON object with exactly these fields and no others:

```json
{
  "id": "my-game",
  "title": "Moth Meadow",
  "blurb": "Place small lanterns on a night field and watch the moths find them.",
  "created": "2026-10-31",
  "apiVersion": 1,
  "designNote": "A sandbox with no goal: lanterns pull nearby moths into slow orbits."
}
```

- `id`: 3 to 48 characters, lower case letters, digits and dashes. The extension replaces it with its own id when the game ships.
- `title`: 1 to 40 characters. `blurb`: 1 to 140 characters, one line. `designNote`: 1 to 600 characters.
- `created`: an ISO date. `apiVersion`: the number `1`.
- The file is at most 4 KB.

## game.js

One ES module of plain JavaScript, at most 150 KB (153600 bytes), with **no `import`** and **exactly one export**, written as a line that starts with `export function create(api) {`. `create` must **return an object** (it may be empty, or have a `destroy()` method that is called when the game closes).

```js
export function create(api) {
  const { canvas, width, height, palette } = api;
  const ctx = canvas.getContext('2d');
  let state = api.load() || { lanterns: [] };
  let paused = false;

  api.onPause(() => { paused = true; });
  api.onResume(() => { paused = false; });
  api.on('pointerdown', (e) => {
    state.lanterns.push({ x: e.x, y: e.y });
    api.save(state);
    api.sound.click();
  });

  function frame(t) {
    ctx.fillStyle = palette.ink;
    ctx.fillRect(0, 0, width, height);
    // ... draw the state ...
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return {};
}
```

## The api object

| Member | What it is |
|---|---|
| `canvas` | A canvas, 480 by 360 logical pixels. Call `canvas.getContext('2d')`. Draw in logical coordinates (0..480, 0..360). Use `ctx.save()` and `ctx.restore()`, and never reset the transform: the frame has already scaled it for the screen. |
| `width`, `height` | 480 and 360. |
| `palette` | The Candlelit Ink colours, below. |
| `reducedMotion` | `true` when the player asked for less motion. Read it when you animate. When it is true, draw a still variant: no drifting, pulsing or shaking. |
| `save(state)` | Saves any JSON-serialisable value. Returns `true` when kept and `false` when dropped. A state over 16384 bytes of JSON is dropped, and the check fails the game for it. Save on every player action, not on every frame. |
| `load()` | The last saved state (parsed), or `null` when nothing is saved. It can also be an object you did not expect, so check its shape. |
| `onPause(fn)`, `onResume(fn)` | Called when the studio freezes the game (an agent needs the player) and when it lets go. Stop any motion you drive yourself when paused. The frame loop and the timers stop by themselves. |
| `on(type, handler)` | `type` is one of `pointerdown`, `pointermove`, `pointerup`, `keydown`, `keyup`. Pointer events are `{ type, x, y, button, buttons }` with `x` and `y` in logical pixels. Key events are `{ type, key, code, repeat }`. The Escape key is kept by the frame and never reaches the game. At most 32 handlers. Any other type throws. |
| `sound.tone(frequency, ms)` | A soft sine tone. 40 to 4000 Hz, 10 to 1500 ms. It is silent when the player has muted sound. |
| `sound.click()`, `sound.chime()` | A short tick and a two-note chime. |

### Frames and timers

Use `requestAnimationFrame(cb)` to animate. It runs at most 30 times a second and not at all while the game is paused or hidden. `cancelAnimationFrame` works as usual. `setTimeout` and `setInterval` also work, on a clock that stops while paused (at most 64 at once, shortest 16 ms). A calm game has no use for a countdown: do not use timers to pressure the player.

### Text

Use generic font stacks: `Georgia, serif` for display text and `ui-monospace, monospace` for numbers. The bundled fonts are not available inside the frame.

## Banned in game.js

The scan reads the raw text, so a banned word fails the check **even in a comment or a string**. These whole words are banned:

`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `importScripts`, `eval`, `Worker`, `SharedWorker`, `WebAssembly`, `localStorage`, `sessionStorage`, `indexedDB`, `cookie`, `cookies`, `document`, `window`, `self`, `globalThis`, `parent`, `opener`, `frames`, `postMessage`, `sendBeacon`, `import`, and `export` (except the one `export function create(` line).

These strings are banned too: `import(`, `new Function`, `Function(`, `.constructor`, `<script`, `</script`, `<iframe`, `<!--`, and the word `top` followed by a dot.

Also banned: a `\u` or `\x` escape sequence anywhere (write accented or special characters directly), and any identifier called `top`.

So: do not write the word "document" in a comment (write "describe" or "explain"), and name a variable `upper` instead of `top`. To read input, use `api.on`. To draw, use `api.canvas`.

## Guardrails

A night game is calm. Every game must:

1. Have **no timers or countdowns** that pressure the player, and no streaks.
2. Have **no fail state that punishes**: no game over, no lives, no lost progress. A mistake can be undone or simply does nothing.
3. **Save on every action** with `api.save`, and restore with `api.load` when it opens.
4. Work with **mouse and keyboard**: every action has a pointer path and a key path.
5. **Respect `reducedMotion`**: still when it is true.
6. Be **original**. Do not copy or imitate an existing commercial game, its name or its look.
7. Use the **Candlelit Ink** palette. Dark ink background, candle-amber for what matters, bone for text.

## Candlelit Ink palette (`api.palette`)

| Name | Colour | Use |
|---|---|---|
| `ink` | `#0e0a0f` | background |
| `ink2` | `#151017` | panels |
| `ink3` | `#1e1621` | hover |
| `outline` | `#150f13` | dark outlines, about 2 px |
| `bone` | `#efe4cc` | text |
| `bone2` | `#cbbda4` | secondary text |
| `muted` | `#968a99` | tertiary text |
| `brass` | `#d6b26e` | rules and borders |
| `candle` | `#f2b45a` | the one bright action colour |
| `done` | `#93e2b6` | success, additions |
| `rose` | `#ff8da2` | care, warnings (use sparingly) |
| `spectral` | `#b9aaff` | ghosts, magic |

## How the check runs

After the Builder writes the files, the **extension** (not the crew) checks them. The crew has no shell and cannot run anything. The check:

1. Parses `manifest.json` against the schema above and checks the size caps.
2. Scans `game.js` for the banned words and text.
3. Loads the game in a stub environment, calls `create` three times (with `load()` giving `null`, `{}` and a string), sends 300 pointer, key and frame inputs and a pause and resume, and fails the game if anything throws, if a save is over 16384 bytes, if the game registers no input handler and draws nothing, or if it loops for more than a quarter of a second in one call.

If the check fails, the Tester receives the report as text, fixes the files and the extension checks again, up to three times. If it still fails, the game is not shipped.

The stub canvas supports the whole 2D context API, so any real canvas call works. Do not rely on `canvas.toDataURL`, images or `OffscreenCanvas`: a game has no way to load a file.