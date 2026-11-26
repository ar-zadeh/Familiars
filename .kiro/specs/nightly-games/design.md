# Design Document

## Overview

The Night Workshop is one more crew, with a fixed shape, that makes one calm lounge game a night. It adds four things to the existing code:

- **A controller inside the core.** `NightController` (`src/shared/night/controller.ts`) is owned by `StudioCore`. It holds all Night Workshop state, runs the schedule, and drives one run at a time. Everything that touches the disk, a process or a VS Code setting goes through one new adapter object, `Adapter.night` (a `NightHost`). The extension host and the browser preview give it different backs, so both run the same controller.
- **A run orchestrator.** `src/shared/night/nightRun.ts` runs the four members (Scout, Builder, Tester, Reviewer) with a validator loop between them. It reports through the existing `CrewHooks` (`src/shared/crewRun.ts`), so the run is one `Session` with `session.crew` and shows in the Rookery, the Crews panel and the dossier like any crew. It is not `startCrewRun`, because a crew run is a fixed sequence and this one loops.
- **A validator that exists once.** `src/shared/night/staticCheck.ts` (Static_Check and the text assembler) and `src/shared/night/driverSource.ts` (the Run_Check driver script) are plain TypeScript. The extension host, the CLI `scripts/validate-game.mjs`, the build and the browser preview all call them. The only extra file is the Run_Check child process, `src/extension/night/runCheckChild.ts`.
- **A sealed frame.** A night game is two text files. The webview builds a `srcdoc` iframe from them (`src/shared/night/frame.ts`) with `sandbox="allow-scripts"`, the page's CSP and the page's nonce. The host re-validates the files every time they are played, and sends their text in a one-off message, never in the snapshot.

The design follows the code that exists today:

- **The host owns the state.** The webview sends typed messages (`night:*` in `src/shared/protocol.ts`), and every change ends in a full `state:snapshot`. The snapshot holds metadata only: no game text and no note text.
- **A night game is a game slice.** It saves through the existing `minigame:patch` message into `snapshot.games[<id>]`, with one field, `saved`, a JSON string. It appears as a tab in `GameOverlay` through a dynamic `GameDef`, and it gets the same `frozen` flag and curtain as every other game.
- **`src/shared/` stays plain TypeScript.** No `vscode`, no DOM and no `node:` import. Hashing is a small pure function (`src/shared/night/sha256.ts`), because Node 18 (VS Code 1.85) has no global Web Crypto.

### Decisions

Where `requirements.md` has an Assumptions section, the design follows it. These are the other choices.

| # | Decision | Why |
|---|---|---|
| D1 | The unattended crew runs over `kiro-cli acp --agent-engine v3`, one fresh process per member turn, with a client-side permission policy. It does not use `--trust-tools`. | Recorded in `kiro-platform.md`: `--trust-tools=fs_write,fs_read` blocked the shell but did not confine writes. A write meant for `/workspace/hello.txt` landed at `C:\workspace\hello.txt`, outside the cwd, and a V2 name such as `fs_write` trusts every path the tool would ask about. Over v3 ACP the client answers each `session/request_permission`, and the recorded test accepted the write inside the folder and rejected the outside write, the shell command and the outside read. |
| D2 | A night game is shown in a `srcdoc` iframe with `sandbox="allow-scripts"`, a nonce on its inline scripts and a `<meta>` CSP. It is not a `frame-src` folder through `asWebviewUri`, and not a `blob:` URL. | A folder frame needs `frame-src` in our CSP and a wider `localResourceRoots`, so the webview could read the games folder. Its module script would be fetched with CORS from an opaque origin, which the webview resource server does not answer. It would also serve the files at play time, after they were checked. A `blob:` frame inherits the same CSP, so it gains nothing over `srcdoc`. The `srcdoc` text is exactly the bytes the host just validated. |
| D3 | One assembler (`assembleGame`) produces the text that runs. The Run_Check, the Frame_Builder and the pages build all call it. | What was validated is then what runs. There is no second copy of the wrapper to drift. |
| D4 | Games get `requestAnimationFrame`, `setTimeout` and `setInterval` from the Frame_Bootstrap, as parameters of the assembled wrapper. The Run_Check passes its own stubs to the same parameters. The Static_Check does not ban these names. | Requirements 10.3 and 16.9 to 16.11 assume games use frames and timers that the bootstrap throttles, holds while paused and delivers after resume. Passing them as parameters is the only way to make that true, because the real ones are shadowed. |
| D5 | The Run_Check driver is a source string that runs inside the `vm` context. The child process calls into it one step at a time. | Per-call time limits (250 ms) need one `vm.runInContext` call per step. Building every stub inside the context means no host object is ever passed in, which is the main route of `vm` escapes. |
| D6 | The Parcel_Card is not a `Notification`. It is `snapshot.night.parcelCard`. | A new `Notification` would drop the freeze curtain (App.tsx watches for new cards), ring the room bell (`addNotification`) and show in the Rookery token. Requirement 19.8 says the Parcel_Card is the only card and nothing rings. |
| D7 | The Night session ends by itself. A shipped run plays `celebrating`, then `departing`, then is removed. A failed run stays in `error-recovery` until the user dismisses it. | There is nothing to sign off: no diff, no Undo, no tasks.md. A leftover green "ready for review" lantern would call the user for nothing. |
| D8 | Credits are counted per turn from `session_usage` and added to the Night's total in the Index_File, written within a second of each update. A turn that ends with no usage report adds a floor of 0.1 credit times the model's rate. | Every turn is a fresh Kiro session, so each report restarts at 0. The floor keeps the cap working if a build of kiro-cli stops reporting usage. |
| D9 | Settings are written through `NightHost.writeSetting`, to the user's global settings. Changes made in the settings UI reach the core through `NightHost.onSettingsChanged`. | All Night settings have `scope: "application"`, which VS Code lets only the user's own settings hold. A workspace file cannot turn the feature on. |
| D10 | The Night session sets `session.night = true`. Four places in the core check it: calling cards, the review read, the Undo scope warning and the dossier controls. | The session is otherwise an ordinary crew session, so the Rookery, status lights and Rule of 4 work unchanged. |

## Architecture

```mermaid
flowchart LR
  subgraph Webview
    NS[NightSection + Consent_Card] -- night:* --> B[bridge]
    PC[ParcelCard] -- night:card-later / night:play --> B
    GO[GameOverlay tab: NightGameHost] -- night:play, minigame:patch --> B
    GO <-- postMessage kf:1 --> FR[[Game_Frame: srcdoc, sandbox allow-scripts]]
    B -- state:snapshot --> W[World: Parcel in the atrium]
  end
  B --> C[StudioCore]
  C -- state:snapshot / night:game / night:notes --> B
  C --> N[NightController]
  N --> R[nightRun.ts orchestrator]
  N --> S[schedule.ts]
  R -- CrewHooks --> C
  N --> H{Adapter.night: NightHost}
  H -- extension --> X[nightStore.ts, nightTurn.ts, runCheck.ts, settings]
  H -- preview/pages --> P[in-memory store, demoNight.ts, static check only]
  X --> A[kiro-cli acp v3, Workbench as cwd]
  X --> V[night-runcheck.cjs child process: vm]
  R & X & P --> SC[staticCheck.ts, assembleGame, policy.ts: shared]
  GO --> SC
```

### Trust model: three walls and why each is where it is

1. **The crew can write one folder.** `nightTurn.ts` answers every permission request itself, using `decidePermission` (`src/shared/night/policy.ts`). It accepts only `fs_write` whose real path is inside the Workbench and outside `context/`. A shell command, a read outside the folder, an MCP tool, web access and any delete are rejected. A rejection or a question ends the run as Needed_You. The Workbench holds no `.kiro/` folder, and the environment gives the crew no workspace path, so it cannot read the user's code.
2. **The extension validates, never the crew.** The Static_Check and the Run_Check run in the host between turns, again on the exact bytes that ship, and again on the exact bytes that play. The crew only gets the report as prompt text.
3. **The game runs sealed.** `sandbox="allow-scripts"` without `allow-same-origin` gives the frame an opaque origin: no parent DOM, no `acquireVsCodeApi`, no storage, no cookies, no popups, no navigation. The inherited CSP (`default-src 'none'`) plus the frame's own `<meta>` CSP leave it no `connect-src`, `frame-src` or `worker-src`, so it cannot fetch, open a socket, nest a frame or start a worker.

The Static_Check is a filter in front of walls 2 and 3. It stops the obvious, and the documentation says so (Requirement 9.7). It is not claimed to stop a determined author.

### Run flow

1. A tick (once a minute while enabled and consented) or "Run one now" calls `NightController.tryStart`.
2. `tryStart` checks the gates in this order: enabled and consented, no active run, credit cap, trial games below 3, Kiro CLI ready (or demo host), a free focus slot.
3. `StudioCore.nightPorts().openSession` creates the Night session (`roomId: ROOKERY_ID`, `session.crew`, `session.night`) and returns the `CrewHooks`.
4. `startNightRun` empties the Workbench, writes the `context/` files, and runs Scout, Builder, the validator loop, Reviewer, and the ship step.
5. The ship step copies the validated bytes into the Games_Folder, writes the Index_File, sets `parcelCard` and ends the session.
6. The webview draws the Parcel and the Parcel_Card from the next snapshot.

### Run state machine

```mermaid
stateDiagram-v2
  [*] --> Scheduled
  Scheduled --> WaitingSlot: Hour_Tick, all slots busy
  WaitingSlot --> WaitingSlot: retry every 10 min
  WaitingSlot --> GaveUp: Retry_Window ends
  Scheduled --> Preparing: gates pass
  WaitingSlot --> Preparing: a slot frees
  Preparing --> Scout: Workbench emptied, context written
  Scout --> Builder
  Builder --> Validating
  Validating --> Reviewer: pass (Tester skipped)
  Validating --> Tester: fail, round under 3
  Tester --> Validating
  Validating --> Failed: fail after round 3
  Reviewer --> Revalidating
  Revalidating --> ShipCheck: pass, ship the Workbench files
  Revalidating --> ShipCheck: fail, ship the copy made before the Reviewer
  ShipCheck --> Shipped: validator passes on the bytes written
  ShipCheck --> Failed: it does not
  Shipped --> [*]
  Failed --> [*]
  GaveUp --> [*]
```

Any state from Preparing to ShipCheck can also go to Failed with one of these reasons: `needed-you`, `credit-cap`, `turn-timeout`, `run-timeout`, `kiro-failed`, `turned-off`, `stopped`, and `kiro-closed` (found at the next start). `GaveUp`, a trial limit, a reached cap and a Kiro CLI that is not ready never create a session, only a note.

## File layout

New files:

```text
src/shared/night/
  types.ts          NightSettings, NightRole, NightSnapshot, NightGameInfo, index types, limits
  sha256.ts         pure SHA-256 of a string's UTF-8 bytes, as hex
  staticCheck.ts    manifest schema, size caps, banned words and text, assembleGame, formatReport
  driverSource.ts   DRIVER_SOURCE: the script that runs inside the vm context
  frame.ts          FRAME_BOOTSTRAP, buildFrameHtml, the kf:1 message checks
  policy.ts         decidePermission and path helpers (pure, after real-path resolution)
  schedule.ts       nightKeyOf, hourStartMs, scheduleDue
  nightIndex.ts     Index_File shape, hydrate, prune, game ids
  prompts.ts        briefs, member prompts, context files, notes and messages
  nightRun.ts       the orchestrator (an async state machine over CrewHooks)
  controller.ts     NightController
  demoNight.ts      scripted turns for the browser hosts
  assets.d.ts       declares the virtual module 'night-assets'
  sample/moth-meadow/manifest.json, game.js   the Sample_Game, as written
src/extension/night/
  nightHost.ts      createNightHost: settings, store, validate, startTurn
  nightStore.ts     the file system NightStore
  nightTurn.ts      one ACP turn with the Workshop_Policy
  realPath.ts       real-path resolution of the deepest existing ancestor
  runCheck.ts       spawns the child and enforces the 10 s limit
  runCheckChild.ts  the child: vm driver loop, also a CLI (--cli <folder>)
src/webview/ui/
  NightSection.tsx  the section on the shelf: switch, settings, list, notes
  ConsentCard.tsx   the parchment card
  ParcelCard.tsx    the "The night crew made you a game" card
  nightBus.ts       night:game and night:notes delivery to the open component
src/webview/games/
  NightGameHost.tsx the controlled component that owns the Game_Frame
src/webview/engine/
  parcel.ts         the parcel sprite, its glint and its light
src/webview/styles/night.css
src/preview/nightDemoHost.ts   the preview's NightHost
scripts/validate-game.mjs
.kiro/steering/night-game-api.md   the Game_API_Doc, written by the first task
```

Changed files:

```text
package.json                   the seven nightWorkshop settings; script "validate-game"
esbuild.config.mjs             'night-assets' plugin; night-runcheck bundle; --validator mode; sample check; pages CSP hashes
.vscodeignore, scripts/package-vsix.mjs   ship dist/night-runcheck.cjs
src/shared/types.ts            Session.night, Crew.night, Snapshot.night
src/shared/snapshot.ts         normaliseNight
src/shared/protocol.ts         nine night:* messages in, two out
src/shared/crew.ts             hydrateCrew keeps `night`
src/shared/studioCore.ts       controller, ports, adapter members, guards (see below)
src/extension/hostAdapter.ts   loadGlobal, saveGlobal, night: createNightHost(...)
src/extension/extension.ts     onDidChangeConfiguration for nightWorkshop
src/extension/streamParser.ts  a `credits` event from session_usage
src/preview/browserHost.ts     loadGlobal, saveGlobal, night: createDemoNightHost(...)
src/webview/index.html, src/preview/pages.html   kf-nonce meta; static CSP with frame hashes
src/webview/bridge.ts          night:game and night:notes in the host table; sealed-frame source check
src/webview/games/types.ts, registry.ts   optional station; Night Workshop entry; nightGameDefs
src/webview/ui/GameOverlay.tsx   tabs from nightGameDefs; passes frozen to the host component
src/webview/ui/GameShelf.tsx     an unopened-parcel dot on the Night Workshop button
src/webview/ui/App.tsx           routes night:game and night:notes to nightBus; renders ParcelCard
src/webview/ui/CrewsPanel.tsx, CrewEditor.tsx, Dossier.tsx   the Night crew's locked controls; no review controls for session.night
src/webview/engine/geometry.ts, interactables.ts, world.ts   parcel spots, 'parcel' interaction, drawing and light
src/webview/audio/sounds.ts    'night-open'
.kiro/steering/structure.md    a line for src/shared/night/, src/extension/night/ and scripts/validate-game.mjs
.kiro/steering/tech.md         one line under Architecture rules: the Night_Root is in globalStorage, outside the workspace
```

The tech.md line is not added to its list of workspace writes, which stays as it is (Requirement 3.4): the Night_Root is not in the workspace.

## Components and Interfaces

### Shared types and limits (`src/shared/night/types.ts`)

```ts
export type NightRole = 'scout' | 'builder' | 'tester' | 'reviewer';
export const NIGHT_ROLES: readonly NightRole[] = ['scout', 'builder', 'tester', 'reviewer'];

export interface NightSettings {
  enabled: boolean;                       // default false
  hour: number;                           // 0..23, default 2
  creditCap: number;                      // 1..50, default 3
  models: Record<NightRole, string>;      // haiku-5.5 x3, sonnet-5.5 for the builder
}
export const DEFAULT_NIGHT_SETTINGS: NightSettings;
/** A value outside its range or of the wrong kind gives that setting's default (Requirement 1.6). */
export function resolveNightSettings(raw: Partial<NightSettings> | undefined): NightSettings;

export const LIMITS = {
  manifestBytes: 4096, sourceBytes: 153600, noteBytes: 61440, saveBytes: 16384, reportBytes: 4096,
  title: 40, blurb: 140, designNote: 600, morningNote: 1200,
  repairRounds: 3, trialMax: 3, keptMax: 12, failedMax: 10,
  turnMs: 20 * 60_000, runMs: 90 * 60_000, retryWindowMs: 6 * 3_600_000,
  hourTickMs: 10 * 60_000, retryEveryMs: 10 * 60_000, tickMs: 60_000,
  frameFps: 30, logicalW: 480, logicalH: 360, maxPixels: 1920 * 1080,
} as const;

export const NIGHT_TAB_ID = 'night-workshop';
export const SAMPLE_TITLE = 'Moth Meadow';
```

### Game format and the Static_Check (`src/shared/night/staticCheck.ts`)

```ts
export interface GameManifest {
  id: string; title: string; blurb: string; created: string;
  apiVersion: 1; designNote: string;
}
export interface CheckFailure { code: string; message: string; line?: number }
export interface CheckReport { ok: boolean; failures: CheckFailure[] }

export function parseManifest(text: string): { ok: true; manifest: GameManifest } | { ok: false; failure: CheckFailure };
/** Manifest schema, sizes, export form, banned words and banned text. Never runs the game. */
export function staticCheck(manifestText: string, sourceText: string): CheckReport;
/** One line per failure, `CODE line N: message`, at most 4096 bytes. */
export function formatReport(failures: readonly CheckFailure[]): string;
/** The text that runs, as one function expression. See "One validator, three callers". */
export function assembleGame(sourceText: string): string;
```

**Manifest rules** (Requirement 4): the manifest is a JSON object with exactly the string fields `id`, `title`, `blurb`, `created`, `apiVersion` (the number 1) and `designNote`. An unknown field fails. `id` is `[a-z0-9-]{3,48}`, `title` 1 to 40 characters, `blurb` 1 to 140, `designNote` 1 to 600, `created` an ISO date that `Date.parse` accepts. The manifest is at most 4096 bytes and the module at most 153600 bytes (UTF-8, counted with `TextEncoder`).

**Module rules**, applied to the raw text (comments and strings count, Requirement 9.5):

| Code | Rule |
|---|---|
| `NO_CREATE` | The text must hold exactly one match of `^[ \t]*export[ \t]+function[ \t]+create[ \t]*\(` (multiline). |
| `IMPORT` | The whole word `import` anywhere. |
| `EXPORT` | The whole word `export` anywhere other than in that one match. |
| `BANNED_WORD` | Any of the 23 whole words of Requirement 9.3: `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `importScripts`, `eval`, `Worker`, `SharedWorker`, `WebAssembly`, `localStorage`, `sessionStorage`, `indexedDB`, `cookie`, `cookies`, `document`, `window`, `self`, `globalThis`, `parent`, `opener`, `frames`, `postMessage`, `sendBeacon`. |
| `BANNED_TEXT` | Any of `import(`, `new Function`, `Function(`, `.constructor`, `<script`, `<iframe`, and the word `top` followed by optional spaces and a dot. |
| `EMBED` | `</script` (any case) and `<!--`. Needed so the text can sit in an inline `<script>` of the `srcdoc`, which `<script` alone does not cover. |
| `ESCAPE` | A `\u` or `\x` escape. An escaped identifier (`\u0066etch`) would slip past every word rule. Games write accented characters directly. |

`EMBED` and `ESCAPE` go beyond Requirement 9.4. They are stricter, and each closes a hole the listed rules leave: the first lets the text sit safely in an inline script, the second stops an escaped identifier from hiding a banned word.

Each failure carries its line number. The scan reports at most 5 hits per code, so the report stays under 4 KB.

The words `setTimeout`, `setInterval` and `requestAnimationFrame` are not banned (D4). `eval` stays on the list because it cannot be shadowed (strict mode forbids binding it as a parameter name).

### One validator, three callers

```mermaid
flowchart TB
  SC[staticCheck.ts: staticCheck, assembleGame] --> HX[extension host: validate 'full']
  SC --> PV[preview host: validate 'static']
  SC --> FB[frame.ts: buildFrameHtml in the webview]
  SC --> CH[runCheckChild.ts]
  DS[driverSource.ts: DRIVER_SOURCE] --> CH
  CH --> HX
  CH --> CLI[scripts/validate-game.mjs --cli]
  CLI --> BLD[esbuild.config.mjs: sample check before every build]
```

**`assembleGame(source)`** returns a function expression, never a call:

```js
(function (requestAnimationFrame, cancelAnimationFrame, setTimeout, clearTimeout, setInterval, clearInterval,
           window, self, top, parent, frames, opener, globalThis, document, Function, Worker, fetch,
           XMLHttpRequest, WebSocket, localStorage, sessionStorage, indexedDB, postMessage) {
"use strict";
function create(api) { ... }          // the game text, with `export ` removed from the one statement
;return create;
})
```

The caller invokes it with six arguments (the three timer pairs). The 17 shadowed names are parameters that nobody passes, so they are `undefined` inside the game. Because the wrapper is strict, nested functions are strict and `this` is `undefined` in them. This is defence in depth: a computed property access such as `this['fe'+'tch']` is not stopped by the text scan, and it finds nothing to call. The Frame_Builder and the Run_Check child call this same function, and the pages build hashes its result (D3).

**`DRIVER_SOURCE`** is a string of plain JavaScript that the child runs in the context with `vm.runInContext`. It defines, inside the context:

- `__stub(mode)`: builds a fresh stub `api` (a recording 2D context, a canvas with `width`, `height`, `getContext`, `getBoundingClientRect`, a `load()` that returns `null`, `{}` or the string `"x"` for the three modes, `save()` that measures `JSON.stringify(state).length` and records an over-16-KB or unserialisable state as a failure, `onPause`, `onResume`, `on`, `sound`, `palette`, `reducedMotion`).
- Stub timers: `raf`, `caf`, `st`, `ct`, `si`, `ci`, which only record callbacks. `__tick(ms)` advances a virtual clock by 33.3 ms steps and calls what is due.
- `__create(assembledSource, mode)`: evaluates the assembled expression, calls it with the stub timers, calls `create(stub)` and checks the result is an object.
- `__input(i)`: the i-th of 300 inputs, from a linear congruential generator with a fixed seed (`s = (Math.imul(1664525, s) + 1013904223) >>> 0`, the same recurrence as `lcgShuffle`). Each input is a pointer down, move or up at a point from -20 to 500 by -20 to 380, a key down or up from a fixed list of 14 keys (`Enter`, space, the four arrows, `a` to `d`, `1`, `2`, `+`, `-`), or a tick of 1 to 5 frames. `Escape` is never sent, because the bootstrap keeps it.
- `__pause()` and `__resume()`: call the registered callbacks. The child calls them at inputs 100 and 120. No input is sent between them, as the bootstrap withholds input while paused.
- `__finish()`: calls `destroy()` if present, and returns a JSON string `{ handlers, draws, saves, failures }`.

Every function returns a primitive. The game's own exceptions are caught inside the context and returned as `ERR:<first 200 characters>`. The context object is created empty, so a context's `Math`, `JSON` and `Date` are its own intrinsics and no host object is reachable from it.

**`runCheckChild.ts`** (bundled to `dist/night-runcheck.cjs`, Node built-ins only):

1. Reads `{ source }` from stdin, or in `--cli <folder>` mode reads `manifest.json` and `game.js` and runs `staticCheck` first.
2. Creates the context, runs `DRIVER_SOURCE`, then three `__create` calls (modes `null`, `{}`, string), each in its own context and each with a 250 ms `timeout`.
3. Runs the 300 inputs, one `vm.runInContext('__input(i)', ctx, { timeout: 250, microtaskMode: 'afterEvaluate' })` per step, stopping at 5 s of wall time.
4. Fails when `create` throws or returns a non-object, when any step throws, when a save is over 16 KB or not serialisable, or when the game registered no input handler **and** made no draw call (Requirement 10.9 as written: a game that does only one of them passes this check, and the Reviewer's brief covers the rest).
5. Writes `{ ok, failures }` to stdout and exits 0. Every failure path inside the child still exits 0 with a report. A crash or a heap limit gives a non-zero exit, which the parent reports as `RUNCHECK_CRASH`.

**`runCheck.ts`** (host side) spawns the child:

```ts
spawn(process.execPath, [...flags, childPath], {
  env: { ELECTRON_RUN_AS_NODE: '1', ...(win32 ? { SystemRoot } : {}) },   // nothing else
  cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
});
// flags: --max-old-space-size=128, and --permission --allow-fs-read=<childPath> when
// process.allowedNodeEnvironmentFlags.has('--permission')
```

A 10 s timer kills the process tree (`killTree` from `acpClient.ts`) and returns `RUNCHECK_TIMEOUT`. The parent also ends the child as soon as it has read the report. The child takes its input on stdin and writes no file, so there is nothing to clean up (Requirement 22.6). The child's environment holds no token, no path to the user's workspace and no VS Code variable. `node:vm` is not a security boundary (the Node documentation says so, and escapes through error objects after deep recursion have been published). So the child process, not the vm, is the container, and the residual risk is listed below.

**`scripts/validate-game.mjs <folder>`** runs `node esbuild.config.mjs --validator` (builds only `dist/night-runcheck.cjs`), then `node dist/night-runcheck.cjs --cli <folder>`, prints the report and exits 1 on any failure. `esbuild.config.mjs` calls it on `src/shared/night/sample/moth-meadow` before the build, preview and pages modes write anything, and fails the build when the sample does not pass. This is how the browser preview's Sample_Game is "pre-validated".

### Game API v1

`create(api)` receives:

```ts
interface GameApi {
  canvas: HTMLCanvasElement;   // 480 x 360 logical px
  width: 480; height: 360;
  palette: Readonly<{ ink: '#0e0a0f'; ink2: '#151017'; ink3: '#1e1621'; outline: '#150f13'; bone: '#efe4cc';
    bone2: '#cbbda4'; muted: '#968a99'; brass: '#d6b26e'; candle: '#f2b45a'; done: '#93e2b6';
    rose: '#ff8da2'; spectral: '#b9aaff' }>;
  reducedMotion: boolean;
  save(state: unknown): boolean;                 // true when kept; false when dropped
  load(): unknown | null;                        // last saved state, parsed; null when none or unreadable
  onPause(fn: () => void): void;
  onResume(fn: () => void): void;
  on(type: 'pointerdown' | 'pointermove' | 'pointerup' | 'keydown' | 'keyup',
     handler: (e: PointerEv | KeyEv) => void): void;
  sound: { tone(frequency: number, milliseconds: number): void; click(): void; chime(): void };
}
interface PointerEv { type: string; x: number; y: number; button: number; buttons: number }   // x, y in logical px
interface KeyEv { type: string; key: string; code: string; repeat: boolean }
```

Rules the Game_API_Doc states and the bootstrap enforces:

- **Canvas and DPR.** The canvas has `width` and `height` of 480 and 360 logical pixels. The bootstrap sets the backing store to `logical x s` pixels, where `s = min(3, max(1, devicePixelRatio x cssScale))`, so a frame never exceeds 1920 x 1080 device pixels. It calls `getContext('2d')` once and applies `setTransform(s, 0, 0, s, 0, 0)`. The game draws in logical coordinates, uses `save()`/`restore()` and never resets the transform. Text uses generic font stacks (`Georgia, serif`, `ui-monospace, monospace`), because the bundled fonts are not reachable from an opaque origin.
- **Frames.** The bootstrap's `requestAnimationFrame(cb)` calls `cb(timestamp)` at most 30 times a second, and never while paused. `cancelAnimationFrame` works as usual. Games need no other clock.
- **Timers.** `setTimeout` and `setInterval` run on a virtual clock that stops while paused: a timer due during a pause is delivered after resume. At most 64 timers live at once, the shortest delay is 16 ms, and extra ones are ignored.
- **Input.** Handlers get coordinates in logical pixels. Keys reach the game only while the frame has focus. Input is withheld while paused. Esc never reaches the game: the bootstrap posts `escape`. At most 32 handlers register; an unknown type throws a `TypeError`.
- **Return value.** `create` returns an object, which may be empty. If it has `destroy()`, the bootstrap calls it on teardown.
- **Saving.** `save` serialises with `JSON.stringify`. A state over 16384 bytes of UTF-8, or one that cannot be serialised, is dropped and `save` returns false. The game should save on every action, not every frame. At most 10 saves a second reach the host (the webview coalesces).
- **Sound.** `tone(f, ms)` clamps `f` to 40 to 4000 Hz and `ms` to 10 to 1500, plays a sine at gain 0.05 with a 10 ms attack and release, and allows 6 voices at once. `click()` is `tone(220, 40)`. `chime()` is `tone(659, 120)` then `tone(988, 200)` 100 ms later. The audio context starts on the first pointer or key in the frame, is silent while muted or paused, and is closed on teardown.
- **Reduced motion.** `reducedMotion` is true when the studio's resolved preference is on. Games that animate must have a still variant.
- **Guardrails** (the doc, the Scout brief and the Reviewer brief all list them): no timers or countdowns that pressure the player, no streak pressure, no fail state that punishes, saves on every action, play with mouse and keyboard, and respect for reduced motion.

### Frame Builder and Frame Bootstrap (`src/shared/night/frame.ts`)

```ts
export type FrameAuth = { kind: 'nonce'; nonce: string } | { kind: 'hash' };
export function buildFrameHtml(a: { title: string; source: string; auth: FrameAuth }): { html: string; scriptHashes: string[] };
export const FRAME_BOOTSTRAP: string;     // plain JavaScript, no imports
```

The document has this shape (the script attributes are `nonce="…"` in nonce mode and absent in hash mode):

```html
<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy"
      content="default-src 'none'; script-src 'nonce-N'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<style>html,body{margin:0;background:#0e0a0f}canvas{display:block;width:100%;height:100%;outline:none}</style></head>
<body><canvas id="c" tabindex="0" width="480" height="360"></canvas>
<script nonce="N">/* FRAME_BOOTSTRAP */</script>
<script nonce="N">__kf.load(/* assembleGame(source) */);</script></body></html>
```

Two scripts, so a game that throws while loading is caught by the `error` handler that the first one installed. The meta CSP only adds restrictions to the page's inherited one (`kiro-platform.md`). In hash mode (the pages demo) `script-src` lists `'sha256-…'` for both scripts, and `buildFrameHtml` returns the two base64 hashes.

`</script`, `<!--` and `<script` cannot occur in the text (the Static_Check rejects them), and the webview sets `iframe.srcdoc` as a property, so no attribute escaping is involved.

**Messages between the webview and the frame.** Every message is an object with `kf: 1` and a `type`.

| Direction | Type | Fields | Limit |
|---|---|---|---|
| frame to webview | `ready` | none | once |
| frame to webview | `save` | `json: string` | 16384 bytes of UTF-8 |
| frame to webview | `escape` | none | |
| frame to webview | `error` | `text: string` | 200 characters |
| webview to frame | `init` | `saved: string`, `reducedMotion: boolean`, `muted: boolean` | `saved` at most 16384 bytes |
| webview to frame | `prefs` | `reducedMotion: boolean`, `muted: boolean` | |
| webview to frame | `pause`, `resume`, `teardown` | none | |

The webview accepts a message only when `event.source === frame.contentWindow`, `data.kf === 1`, `data.type` is one of the four above and every field has the right kind and size. Anything else is dropped without an answer. The frame accepts only messages whose `event.source` is `window.parent`, with the same checks. The frame posts with target `'*'`, because an opaque origin has no other.

**Bootstrap behaviour**, in order:

1. Installs `window.onerror` and `unhandledrejection` handlers that post one `error` (200 characters) and then stop the loop.
2. Builds the canvas, the context and the DPR transform, the frame loop, the virtual-clock timers, input listeners on the canvas and key listeners on the frame window, and the sound helper.
3. Defines `__kf.load(factory)`: waits for `init`, then calls `factory(raf, caf, st, ct, si, ci)` and `create(api)`. It posts `ready` first, so the webview can send `init`.
4. `pause`: sets the flag, calls the `onPause` callbacks (each in `try`), stops the loop, drops input, suspends audio. `resume`: calls the `onResume` callbacks, restarts the loop. `prefs` updates `reducedMotion` for the next read and `muted` at once.
5. Esc keydown posts `escape` and goes no further.
6. `teardown` and `pagehide`: call `destroy()`, cancel the loop and timers, close the audio context.

### The webview

**`NightGameHost.tsx`** is the controlled component for one night game. `nightGameDefs(entries)` in `registry.ts` makes one `GameDef` per entry, with `id` the game id, `tab` the manifest title, `icon` the shared `NightIcon`, `station` left out, `sound: 'night-open'`, `defaults: { saved: '' }` and a cached wrapper component that closes over the id. `GameOverlay` lists `[...GAMES, ...nightGameDefs(snapshot.night.games.filter(g => g.status !== 'failed'))]`, so no module-level state changes during render.

The component's life:

| Phase | What happens |
|---|---|
| mount | Sends `night:play { id }`. Shows "Checking the seal…" while the id is in `snapshot.night.checking`. |
| `night:game` arrives (through `nightBus`) | Runs `staticCheck` again (the same code, so a host that sent bad text is caught here too). On failure it shows "This game stumbled in the dark." and builds no frame. Otherwise it creates the iframe imperatively: `createElement('iframe')`, `setAttribute('sandbox', 'allow-scripts')`, `title`, `referrerPolicy="no-referrer"`, then `srcdoc = buildFrameHtml(...).html`, then appends it. Nonce mode when `<meta name="kf-nonce">` exists, hash mode otherwise. |
| no `ready` in 3 s | Shows "This game could not start here." Removes the frame. The shelf entry stays (this is also the answer to a webview that refuses the nested frame; see the residual risks). |
| `ready` | Sends `init` with `state.saved`, `snapshot.prefs.reducedMotion` and `!snapshot.prefs.soundEnabled`. Calls `frame.focus()`. |
| `save` | Keeps the latest JSON; sends `patch({ saved })` at most every 100 ms, with a trailing send after a burst. |
| `frozen` changes | `pause` when true (the frame also gets `pointer-events: none`), `resume` and focus when false. |
| `document.hidden` changes | `pause` when hidden, `resume` when visible and not frozen (Requirement 22.2). |
| `error` | Closes the frame and shows "This game stumbled in the dark. It stays on the shelf." |
| `escape` | Calls the overlay's close. |
| unmount | Sends `teardown`, removes the frame, removes the `message` listener, clears the timers. |

**`bridge.ts`** gains one rule. `onMessage` keeps its type table, and now also ignores an event whose `source` is the open Game_Frame's `contentWindow`. `NightGameHost` registers and clears that window through `registerSealedWindow(win | null)`. Without it, a game that posts `{ type: 'state:snapshot', … }` to its parent would reach the webview's host-message listener, because outside the preview that listener does not check the source. The listener cannot require `event.source === window`, because VS Code delivers host messages from the outer page.

**`NightSection.tsx`** is the content of the "Night Workshop" tab, which is a `GameDef` in `GAMES` with no station (`GameDef.station` becomes optional, and `setStations` skips entries without one). It shows, top to bottom: the section rule "NIGHT WORKSHOP" in the 11 px brass style, the state line with a `Lamp` and its text, the switch, the hour select (00:00 to 23:00), the credit cap field, four `ModelSelect` controls (builder first), "Run one now", "Used tonight: X of N credits", the `StageLine` of the active run, the latest note with its date, and the list of games.

| Snapshot `night.state` | Text | Lamp |
|---|---|---|
| `off` | Off | `idle` |
| `needs-consent` | Waiting for your nod | `approval` |
| `asleep` | Asleep until HH:00 | `idle` |
| `at-work` | At work | `working` |
| `stopped` | Stopped: <reason> | `error` |

Each game row shows its title, blurb, date and a label: New, Kept, Didn't make it, or "Changed since it was checked". Buttons: New has Play, Keep, Discard. Kept has Play, Discard. Failed has Discard. Every row has "Read the crew's notes". Discard asks twice, with the same two-press pattern as `RetireButton` in `CrewsPanel.tsx`. Notes arrive as `night:notes` and render through the existing `Markdown` component, which builds React elements only and has no HTML, image or link support, so Requirement 15.3 needs no new code. Controls are disabled while `frozen` is true. The Night section never starts a timer.

**`ConsentCard.tsx`** is parchment (gradient `#f5ead2 → #e8d7b2`, text `#2b1d14`) with a candle button. It renders when `snapshot.night.consentOpen` is true, or inline when `night.state` is `needs-consent`. Its text is built from `snapshot.night.settings`: "The Night Workshop runs a Kiro crew once a night while Kiro is open. It uses up to N credits a night with these models: Scout …, Builder …, Tester …, Reviewer …. Games run in a sealed frame with no network." Buttons: "Turn on" (`night:consent { accept: true }`) and "Not now" (`accept: false`).

**`ParcelCard.tsx`** renders `snapshot.night.parcelCard` with the text "The night crew made you a game: <title>" and "Play" and "Later". "Play" opens the overlay on that game. "Later" sends `night:card-later`. It sits where the calling cards sit and uses the same parchment style, but it is a separate component fed by its own snapshot field (D6).

**`GameShelf.tsx`** needs no code change for the Night button: the Night Workshop `GameDef` is in `GAMES`, so the shelf lists it. It gets an optional `unopened` count that draws a small candle dot on that button.

**`App.tsx`** routes `night:game` and `night:notes` to `nightBus`, and renders `ParcelCard`. Both host messages are added to `HOST_MESSAGE_TYPES` in `bridge.ts`.

### Protocol (`src/shared/protocol.ts`)

New `WebviewToHost` members (also in `WEBVIEW_MESSAGE_TYPES`, which the `Record` forces):

```ts
| { type: 'night:switch'; on: boolean }
| { type: 'night:settings'; hour?: number; creditCap?: number; models?: Partial<Record<NightRole, string>> }
| { type: 'night:consent'; accept: boolean }
| { type: 'night:run-now' }
| { type: 'night:play'; id: string }
| { type: 'night:keep'; id: string }
| { type: 'night:discard'; id: string }
| { type: 'night:notes'; id: string }
| { type: 'night:card-later'; id: string }
```

New `HostToWebview` members (also in `HOST_MESSAGE_TYPES` in `bridge.ts`):

```ts
/** The text of one game, sent only in answer to night:play, after the checks. Never in the snapshot. */
| { type: 'night:game'; id: string; manifest: string; source: string }
| { type: 'night:notes'; id: string; morning: string; design: string; report: string; validation: string }
```

The game's save patch is the existing `minigame:patch`. `patchGame` in the core gets one rule: for an id that starts with `night-`, only the field `saved` is kept, it must be a string of at most 16384 bytes, and the id must be in the Index_File.

### Studio core changes (`src/shared/studioCore.ts`)

`StudioCore` owns `private night: NightController`, built in the constructor from `nightPorts()`. It calls `runAsync(() => this.night.init())` there. The changes are:

| Place | Change |
|---|---|
| `KEYS` | `nightConsent: 'kiroFamiliars.v1.nightConsent'`. Saved through `Adapter.saveGlobal`, because the consent is the user's, not the workspace's. |
| `Adapter` | `loadGlobal?(key)`, `saveGlobal?(key, value)`, `night?: NightHost`. |
| `getSnapshot` | `night: this.night.snapshot()`. |
| `dispatch` | Nine cases, `this.night.handle(message)`. |
| `patchGame` | The night rule above. |
| `cardsForChange` | Returns after dropping old cards when `session.night === true`: no card, no bell. |
| `settled` | Returns at once for `session.night`: no baseline, no review read, no Undo. |
| `markOtherChanged` | The Night crew's `scopeRoomId` is the string `'night-workbench'`, which matches no room, so it never counts as a whole-workspace run. |
| `saveCrew`, `retireCrew`, `sendCrew` | A crew with `night: true` keeps its roles, order, persona and scope on edit (only Crow_Names and Standing_Orders change). It cannot be retired while `settings.enabled` (the refusal text is "Turn the Night Workshop off first."). It cannot be sent from the Crews panel ("The Night Workshop runs from the game shelf."). |
| `stopSession` | Works as today: it cancels the handle, and the controller records the reason `stopped`. |
| `dispose` | `this.night.dispose()`: cancels timers and the run, so the child processes end. |

`nightPorts()` gives the controller what it needs and nothing else:

```ts
interface NightPorts {
  adapter: Adapter;                                    // night, loadGlobal, saveGlobal, now, setTimer
  maxSlots(): number;                                  // config().maxFocusSlots
  workingCount(): number;                              // sessions with roomId !== null and isStillWorking
  kiro(): EngineInfo;                                  // this.kiroCli
  models(): ModelInfo[];
  crews: { all(): Crew[]; set(next: Crew[]): void };   // saves through saveCrews
  openSession(a: { task: string; demo: boolean; crew: Crew; models: Record<NightRole, string> }):
    { sessionId: string; hooks: CrewHooks };           // createSession + session.crew + session.night + crewHooksFor
  endSession(sessionId: string, how: 'shipped' | 'failed', line: string): void;
  removeGameSlice(id: string): void;                   // deletes this.games[id] and saves
  toast(text: string): void;
  emit(): void;
  run(work: () => Promise<void>): void;                // runAsync
}
```

`openSession` builds `session.crew` the way `sendCrew` does, with `scopeLabel: 'the Night Workshop workbench'`, `scopeRoomId: 'night-workbench'`, four `waiting` stages and `session.task = 'The Night Workshop at work'`, so the Crews panel and the Rookery token read "The Night Workshop at work" (Requirement 6.3). It sets no `crewScopes` entry and calls no `prepareReview`. `endSession('shipped')` calls `hooks.finish(line)` and then runs the leaving timers of `completeSession` (`CELEBRATE_MS`, `DEPART_MS`) without its stats. `endSession('failed')` calls `hooks.fail(line)`, so the session sits in `error-recovery` until the user dismisses it with the existing `session:dismiss`.

`Dossier.tsx` hides "Hand to reviewer", Undo, the diff list, follow-up and sign-off when `session.night` is true. It keeps Stop while the run works and Dismiss after a failure. `CrewsPanel.tsx` and `CrewEditor.tsx` disable the role, persona, scope, add and remove controls for a crew with `night: true`, hide its orders form and Retire while enabled, and show a line that points to the shelf.

### The NightController (`src/shared/night/controller.ts`)

```ts
export class NightController {
  constructor(ports: NightPorts);
  init(): Promise<void>;
  handle(message: NightMessage): void;
  snapshot(): NightSnapshot;
  dispose(): void;
}
```

`init()` runs once: reads the Index_File through `store.readIndex()` and `hydrateIndex`; if `runInProgress` is set, there is no live process (a new core has none), so it records the note "Kiro closed during the night run. Nothing was shipped." and clears the marker, with no catch-up run (Requirement 3.8); reads the consent from `loadGlobal`; subscribes to `night.onSettingsChanged`; creates the Workshop crew when enabled and consented; arms the schedule. All index writes go through one promise chain, so they happen in order. The controller never touches `vscode`, a file or a process.

| Message | Behaviour |
|---|---|
| `night:switch { on: true }` | Sets `consentOpen = true` and changes nothing else (Requirements 2.1, 23.5: the card is the only way on). |
| `night:switch { on: false }` | Writes `enabled = false`, cancels the timers, cancels an active run with reason `turned-off`, keeps games, index and consent. |
| `night:consent { accept: true }` | Writes the Consent_Record (date, cap, four model ids), writes `enabled = true`, creates the Workshop crew if missing, arms the schedule, clears `consentOpen`. |
| `night:consent { accept: false }` | Clears `consentOpen`, writes `enabled = false` if it was true, writes no record. |
| `night:settings` | Validates each field against its range (`resolveNightSettings`), writes the settings, and when the cap went up or a model changed while enabled, sets `consentOpen = true` because the old record no longer covers it (Requirement 2.7). |
| `night:run-now` | `tryStart('manual')`. A refusal throws a `UserError` with the matching text (see Error Handling). |
| `night:play` | See "Playing a game". |
| `night:keep` | Needs status `new`; refuses at 12 kept with "The shelf holds 12 kept games. Discard one first."; clears the parcel and card. |
| `night:discard` | Deletes the game folder (or failed folder) through the store, removes its record, calls `removeGameSlice`, clears parcel and card. Leaves the Night_Root and index in place when it was the last game. |
| `night:notes` | Reads `manifest`, `design.md`, `crew-report.md`, `morning-note.md` and the validation report through the store, each cut to 60 KB, and posts `night:notes`. |
| `night:card-later` | Sets `cardPending = false` on that record. The parcel stays. |

**Playing a game.** The host reads the two files once and uses those bytes to the end:

1. Add the id to `checking`, emit. Ignore a second play of the same id while it is there.
2. `store.readGame(id)`. A file over its cap, or a missing file, refuses.
3. Compare `sha256(manifest)` and `sha256(source)` with the record. A difference refuses.
4. `host.validate({ manifest, source }, 'full')` (the Static_Check and the Run_Check in the extension host; the Static_Check only in the browser hosts).
5. On any refusal: set `refusal` on the record (shown as "Changed since it was checked"), send nothing to the webview, toast the first failure line.
6. On success: post `night:game` with the validated strings, set `opened = true` and `cardPending = false` (the parcel goes away), clear `refusal`.
7. In every case remove the id from `checking`, write the index, emit.

### The scheduler (`src/shared/night/schedule.ts`)

```ts
/** The local date, as YYYY-MM-DD, of the last `hour`:00 at or before `now`. */
export function nightKeyOf(now: number, hour: number): string;
/** The local time of `hour`:00 on that date, as a timestamp. */
export function hourStartMs(key: string, hour: number): number;
export type ScheduleDue = 'no' | 'first' | 'retry' | 'expired';
export function scheduleDue(a: { now: number; hour: number; entry: NightLedgerEntry | undefined }): ScheduleDue;
```

`scheduleDue` for `key = nightKeyOf(now, hour)`, `start = hourStartMs(key, hour)`, `end = start + 6 h`:

| Condition | Result |
|---|---|
| `entry.started` or `entry.settled` | `no` |
| `now >= end` and the entry has attempts | `expired` |
| `now >= end` | `no` |
| no attempts yet and `now < start + 10 min` | `first` |
| no attempts yet | `no` (Kiro was not running during the Hour_Tick; no catch-up) |
| attempts and `now - entry.lastAttemptAt >= 10 min` | `retry` |
| otherwise | `no` |

The controller arms a timer with `adapter.setTimer(tick, 60_000)` and re-arms it after each tick, only while enabled and consented, so an off Workshop holds no timer (Requirement 22.1). On `first` or `retry` it records the attempt (`attempts + 1`, `lastAttemptAt`) and calls `tryStart('scheduled')`. The gate results map like this:

| Gate fails | Effect |
|---|---|
| a run is active | nothing (the next tick asks again) |
| credit cap reached | entry `settled`, note "Tonight's credit cap is reached." |
| three games On_Trial | entry `settled`, note "Judge your trial games first." |
| Kiro CLI not ready | entry `settled`, note "Kiro CLI is not ready. Nothing ran tonight." |
| all focus slots busy | entry stays open; retried every 10 minutes |
| `expired` | entry `settled`, note "All focus slots were busy. Nothing ran tonight." |

A started scheduled run sets `entry.started`, so a Night has at most one. A manual run never sets it (Requirement 13.11), but its credits count against the Night it falls in. A host with `scheduleEnabled === false` (the pages demo) never arms the timer (Requirement 21.10).

### The Workshop crew

`Crew` gets one optional field, `night?: true`, which `hydrateCrew` in `crew.ts` keeps. The controller creates the crew when it is first enabled and consented: name "The Night Workshop", members Corvin (scout), Morrow (builder), Vesper (tester) and Sable (reviewer), `scope: { kind: 'workspace' }` (unused: the run's scope label names the Workbench), `lastOrders: ''`. It goes through `ports.crews.set`, so it is saved under `KEYS.crews` with the others and counts toward the 12-crew limit. The model of each member is not stored: `startNightRun` reads it from the settings at the start of each turn (Requirement 6.8). The Tester and the Reviewer have no persona.

### Run orchestration (`src/shared/night/nightRun.ts`)

```ts
export interface NightRunArgs {
  host: NightHost;                       // store, validate, startTurn
  hooks: CrewHooks;                      // stage, current, setState, log, report, stageModel, completed
  crew: Crew;                            // a copy taken at the start
  settings: () => NightSettings;         // read at each turn, so a lowered cap applies at once (12.4)
  credits: CreditMeter;                  // see below
  now(): number;
  setTimer: Adapter['setTimer'];
  contextFiles: Record<string, string>;  // context/…
  demo: boolean;
}
export type NightOutcome =
  | { kind: 'shipped'; id: string }
  | { kind: 'failed'; reason: NightFailReason; detail: string; kept: boolean };   // kept: a failed game was stored
export function startNightRun(args: NightRunArgs): { cancel(reason: 'turned-off' | 'stopped'): void; done: Promise<NightOutcome> };
```

The orchestrator is one `async` function with a `cancelled` flag that every `await` checks. Its steps:

1. `store.prepareWorkbench(contextFiles)` empties the Workbench, then writes `context/game-api.md`, `context/builtin-games.md`, `context/night-games.md`, `context/reference/manifest.json` and `context/reference/game.js` (Requirements 3.7, 5.8, 7.1, 7.2). Nothing from the user's workspace goes in (7.3).
2. **Scout turn.** `design.md`. Its note goes to the Builder.
3. **Builder turn.** `game.js` and `manifest.json`.
4. **Validator loop.** `rep = validate(files)`; `round = 0`. While `!rep.ok && round < 3`: `round += 1`, run a Tester turn whose prompt holds `formatReport(rep.failures)` as text, re-read the Workbench, `rep = validate(files)`. If `!rep.ok`, fail with `validator`, store the failed game and skip the Reviewer. If `round === 0`, set the Tester stage `skipped` with the note "the validator passed the first time"; otherwise `done`.
5. **Copy.** Keep `stash = { manifest, source }` (strings) in memory before the Reviewer starts (Requirement 11.6). Nothing the Reviewer does can change it.
6. **Reviewer turn.** `morning-note.md` (at most 1200 characters; the run cuts it).
7. **Re-validate.** Read the Workbench again. If the game files pass, ship them. If not, ship `stash` and add "The reviewer's last edits failed the validator and were dropped." to the Morning_Note (11.8).
8. **Ship.** Choose the id (below), rewrite the manifest's `id` and `created` with `JSON.stringify(obj, null, 2)`, run the Validator once more on those exact strings in `'full'` mode (11.9), call `store.writeGame(id, files)` (the host writes; the crew never does, 11.11), read the game back and compare hashes with the validated strings, then record `status: 'new'` with both hashes (11.10), set `cardPending`, and call `hooks.completed()` so the crew's run count goes up.

**The id** is `night-<YYYYMMDD>-<slug>`, where the slug is the manifest title lower-cased, non-alphanumerics replaced by `-`, collapsed, trimmed, cut to 22 characters. That makes the id at most 37 characters, and at most 40 with a `-2` to `-99` suffix, which is added when the id exists. 40 is the longest id that the core's game-id pattern (`GAME_ID` in `studioCore.ts`) accepts, and the id is the key of the game's slice.

**Member turns.** Each turn is `host.startTurn(request, sink)` wrapped in a promise. `request.model` is `settings().models[role]`. The sink maps to `CrewHooks`:

| Sink call | Effect |
|---|---|
| `activity(kind, line)` | `hooks.setState(kind, '<Name>: <working line>')`, and `hooks.log` once per distinct line |
| `touch(file)` | `hooks.log('<Name> wrote <file>')` (no `hooks.touch`: the Night session has no review) |
| `credits(total)` | `credits.report(total)`; when the cap is reached, cancel the turn and end the run with `credit-cap` |
| `finished({ finalText })` | `hooks.stage(i, 'done', handOffNote(finalText))` |
| `failed(message)` | `kiro-failed`, stage `snag` |
| `neededYou(what)` | `needed-you`, stage `snag`, the question or the resource goes into the failure detail |

A 20-minute `setTimer` per turn and a 90-minute one for the run end the turn or the run with `turn-timeout` or `run-timeout`. Between turns the orchestrator waits `STAGE_GAP_MS` (1600 ms, from `crewRun.ts`) so the Rookery's hand-off animation plays as for any crew.

**Member prompts** (`prompts.ts`) follow the structure of `memberPrompt` in `crew.ts` (Requirement 7.4): the identity line, the crew order, the task ("Make one new calm lounge game for tonight."), "Your part:" with the Workshop brief, the member's Standing_Orders, "Work in the Night Workshop workbench, which is your current folder.", the hand-off notes, and the closing line. `memberPrompt` itself is not reused, because it reads `ROLE_INFO[role].brief`.

| Role | Brief (Requirements 7.5 to 7.8) |
|---|---|
| Scout | Read `context/`. Write `design.md` for ONE new game that is original, copies no existing commercial game, name or look, meets every guardrail, uses the Candlelit Ink colours and fits the Game_API. |
| Builder | Write `game.js` and `manifest.json` in the current folder against the Game_API, following `design.md`. |
| Tester | The extension ran the validator. Read the report below, fix the files, and report what changed. |
| Reviewer | Check the game against `design.md` and the guardrails, fix small problems only, and write `morning-note.md` of at most 1200 characters: what the game is, how to play it, what you are unsure about. |

Every prompt ends "Write only these files: design.md, game.js, manifest.json, morning-note.md." (Requirement 7.10).

**Credits.** `CreditMeter` holds `base` (the Night's total at the start of the run), `turnTotal` and `used`. `report(total)` adds `max(0, total - turnTotal)` to `used` and sets `turnTotal = total`; a new turn resets `turnTotal` to 0. It asks the controller to write the Index_File at most once a second. After a turn that reported nothing it adds `0.1 x rate` (from `NightPorts.models()`, 1 when unknown). `capReached()` reads `settings().creditCap` each time.

**Failure handling.** `fail(reason, detail)` builds the Crew_Report (`buildCrewReport` plus the last Validation_Report and the Needed_You text, Requirement 20.5), sets the stage `snag` and later stages `skipped`, and ends the session through `endSession('failed', line)`. When the Builder had already written `game.js` or `manifest.json`, it also calls `store.writeFailed('failed-<YYYYMMDD>-<HHMM>', files)` and records a `failed` game (20.4). The oldest failed game is removed when an eleventh arrives (11.12). The note for the Night_Section is one of:

| Reason | Note text |
|---|---|
| `validator` | The validator never passed. |
| `credit-cap` | Stopped at the credit cap of N credits. |
| `needed-you` | The Night Workshop needed you: "<what it asked>". |
| `turn-timeout` | A crow ran out of time (20 minutes). |
| `run-timeout` | The night ran out of time (90 minutes). |
| `kiro-closed` | Kiro closed during the night run. Nothing was shipped. |
| `kiro-failed` | kiro-cli failed. |
| `slots-busy` | All focus slots were busy. Nothing ran tonight. |
| `turned-off` | Turned off. |
| `stopped` | Stopped by you. |

### The Workshop_Policy (`src/shared/night/policy.ts`)

`decidePermission` is pure. It takes strings already produced by the host and answers accept or reject. The host does the file system step.

```ts
export type Platform = 'win32' | 'posix';
export type Decision = { accept: true } | { accept: false; reason: string };

/** Step 1, pure. A normalised absolute path with '/' separators, or undefined when the text cannot name a file in the Workbench. */
export function lexicalTarget(resource: string, workbench: string, platform: Platform): string | undefined;
/** Step 3, pure. True when `real` is the Workbench or below it, comparing case-insensitively on win32 only. */
export function isInside(root: string, real: string, platform: Platform): boolean;
export function isUnderContext(root: string, real: string, platform: Platform): boolean;
/** Steps 1 to 3 together. `targetReal` is the host's real-path result for `lexicalTarget(...)`, or undefined when that was undefined. */
export function decidePermission(a: {
  capability: string;
  targetReal: string | undefined;
  workbenchReal: string;            // realpath of the Workbench folder
  platform: Platform;
}): Decision;
```

The host's `realPath.ts` resolves the deepest existing ancestor of the lexical target with `fs.promises.realpath` (the native form on Windows, which expands 8.3 short names) and appends the remaining segments, because a write may create a file. `nightTurn.ts` computes the lexical target, awaits the real path, then calls `decidePermission`.

`lexicalTarget` rejects (returns `undefined`) a resource that:

- is empty, over 1024 characters, or holds a NUL byte;
- is a UNC path (`//server/share`, `\\server\share`), a device or extended path (`//?/…`, `//./…`) or a drive-relative path (`C:foo`);
- has a segment ending in a dot or a space (Windows drops them, so `context./x` would mean `context/x`), a segment with `:` outside the drive prefix (alternate data streams), or a `~<digit>` segment that is not an existing name;

and otherwise joins a relative path to the Workbench, turns `\` into `/`, and resolves `.` and `..`. The result may still lie outside the Workbench; that is decided on the real path.

`decidePermission` accepts only when `capability === 'fs_write'`, `lexicalTarget` is defined, the real path of that target `isInside` the real Workbench, and it is not `isUnderContext`. The comparison is case-insensitive on `win32` only. It is case-sensitive on other platforms, so on a case-insensitive macOS volume a path with different case is rejected, which is the safe error. Every other capability (`shell`, `fs_read`, MCP, web, deletes) is rejected with a reason that names the capability.

### The extension host

**`nightTurn.ts`** runs one member turn. It reuses `AcpClient` (`acpClient.ts`), `createStreamParser` (`streamParser.ts`) and `planConfig` (`acpRun.ts`). It does not reuse `AcpRun`, which is built for sessions that load, resume, ask the user and honour `trustAllTools`; this turn has none of that, and `AcpRun` stays unchanged. About 40 lines of the handshake are repeated on purpose.

```ts
startNightTurn(req: NightTurnRequest, sink: NightTurnSink, o: { cliPath: string; workbench: string; platform: Platform }): NightTurnHandle
```

1. `AcpClient.start({ cliPath, cwd: workbench, env })` with `env = process.env` and **no** `KIRO_FAMILIARS_*` variable. The trust-all setting is never read (Requirement 8.2). The process is a fresh `kiro-cli acp --agent-engine v3`.
2. `initialize` with `clientCapabilities._meta.kiro.userInput: true` (8.11), then `session/new { cwd: workbench }`, then `session/set_config_option` for `model` through `planConfig`. A model the session does not list is dropped, and Kiro uses `auto` (6.9). No `mode` is set: the default agent runs.
3. `session/prompt` with the member prompt.
4. A `permission` event goes to `decidePermission` after `realPath`. Accept replies `{ outcome: { outcome: 'selected', optionId: 'accept' } }` and raises no card and no rose lantern (8.6). Reject replies `reject`, sends `session/cancel`, calls `sink.neededYou({ kind: 'permission', capability, resource })` and ends the turn (8.8).
5. A `question` event (a `_kiro/userInput` request) replies `{ action: 'cancelled' }`, sends `session/cancel`, calls `sink.neededYou({ kind: 'question', text, options })` and ends the turn (8.9).
6. `text`, `thought`, `tool`, `context` events become `sink.activity` and `sink.log` as in `AcpRun`. A new `credits` event (below) becomes `sink.credits`.
7. The prompt result `end_turn` calls `sink.finished({ finalText })` once, and closes the client. A close without a result calls `sink.failed`. `cancel()` sends `session/cancel` and kills the tree after 250 ms.

**`streamParser.ts`** gets one case. In `session_info_update`, `_meta.kiro.kind === 'session_usage'` with `credits: [{ usage }]` gives `{ type: 'credits'; usage: number }`. `AcpRun` ignores the new event type (its `switch` has a default), so no existing behaviour changes.

**`nightStore.ts`** is the file system `NightStore`. Its root is `path.join(context.globalStorageUri.fsPath, 'night-workshop')`. It creates `workbench/`, `games/` and `failed/` on demand. `prepareWorkbench` removes the Workbench folder with `fs.rm({ recursive: true, force: true })` and rewrites it. `writeIndex` writes `index.json.tmp` and renames it. `readWorkbench` and `readGame` read at most cap + 1 bytes and name an oversize file in `oversize`, so a huge file is never loaded. A game id is checked against `^night-[0-9]{8}-[a-z0-9-]{1,22}(-\d+)?$` and a failed id against `^failed-[0-9]{8}-[0-9]{4}(-\d+)?$` before any path is built, so an id cannot leave its folder.

**`nightHost.ts`** composes the store, `startNightTurn`, `runCheck` and the settings. `settings()` reads the seven `kiroFamiliars.nightWorkshop.*` keys with `getConfiguration('kiroFamiliars').get(...)`. `writeSetting` calls `update(key, value, vscode.ConfigurationTarget.Global)`. `onSettingsChanged` wraps `vscode.workspace.onDidChangeConfiguration` filtered on `affectsConfiguration('kiroFamiliars.nightWorkshop')`. `validate(files, 'full')` runs `staticCheck`, and if it passes `runCheck`; `'static'` skips the second step. `hostAdapter.ts` calls `createNightHost(context, ...)`, and `loadGlobal` and `saveGlobal` use `context.globalState`.

**`package.json`** gets seven settings, all with `"scope": "application"`:

```json
"kiroFamiliars.nightWorkshop.enabled":         { "type": "boolean", "default": false },
"kiroFamiliars.nightWorkshop.hour":            { "type": "integer", "default": 2, "minimum": 0, "maximum": 23 },
"kiroFamiliars.nightWorkshop.creditCap":       { "type": "number", "default": 3, "minimum": 1, "maximum": 50 },
"kiroFamiliars.nightWorkshop.models.scout":    { "type": "string", "default": "claude-haiku-5.5" },
"kiroFamiliars.nightWorkshop.models.builder":  { "type": "string", "default": "claude-sonnet-5.5" },
"kiroFamiliars.nightWorkshop.models.tester":   { "type": "string", "default": "claude-haiku-5.5" },
"kiroFamiliars.nightWorkshop.models.reviewer": { "type": "string", "default": "claude-haiku-5.5" }
```

(Each also has a `description` and the `scope`.)

### Browser preview and pages demo

`src/preview/nightDemoHost.ts` gives `createPreviewAdapter` its `night` member:

- `store`: an in-memory map of strings with the same interface as the file store. The Index_File lives there too.
- `settings()` and `writeSetting()`: an in-memory object. `onSettingsChanged` calls its listeners after a write.
- `scheduleEnabled: false` in the pages build (`__PAGES_DEMO__`), so no timer arms. The local preview leaves it true, so the schedule can be seen working.
- `validate(files, 'static')`: the Static_Check only. The Run_Check is skipped because there is no `node:vm`.
- `startTurn`: `demoNight.ts` plays a scripted turn of about 7 seconds with `activity` and `log` calls. The Scout writes a canned `design.md`. The Builder writes the Sample_Game's two files into the in-memory Workbench. The Tester is never needed. The Reviewer writes a canned `morning-note.md`. The run ships through the same `ship` step as a real game.
- If a game titled "Moth Meadow" is already on the shelf, the controller ends the demo run at once with "The crew has nothing new to show tonight. Discard the sample to see the flow again." (Requirement 21.3).

The Sample_Game reaches the preview bundle, the pages bundle and the extension bundle through a virtual esbuild module, `night-assets`, declared in `src/shared/night/assets.d.ts`:

```ts
declare module 'night-assets' {
  export const SAMPLE_MANIFEST: string;
  export const SAMPLE_SOURCE: string;
  export const GAME_API_DOC: string;   // .kiro/steering/night-game-api.md, so there is one copy
}
```

`esbuild.config.mjs` adds a small plugin (`onResolve` for `^night-assets$`, `onLoad` that reads the three files and exports them as strings) to the extension, webview, preview and pages options. The steering file is committed under `.kiro/`, as the Kiroween rules need, and the packaged extension carries its text inside the bundle.

For the pages build, `runPages` also computes the CSP hashes: it bundles `src/shared/night/frame.ts` in memory, calls `buildFrameHtml({ auth: { kind: 'hash' }, source: SAMPLE_SOURCE })`, and puts the two returned hashes into `pages.html` in place of a `{{FRAME_HASHES}}` token inside `script-src`. The pages demo can therefore run the Sample_Game and nothing else, which is all it ships.

`src/webview/index.html` gains `<meta name="kf-nonce" content="{{NONCE}}">`. The extension's `renderPanelHtml` and the preview server already replace every `{{NONCE}}`.

### The Parcel in the house

`snapshot.night.parcels` is a list of at most 3 ids (the newest games with `status: 'new'`, `opened: false`). `World.setSnapshot` copies it, as it does for `todoLit`.

| Part | Where |
|---|---|
| Spots | `PARCEL_SPOTS` in `geometry.ts`: three floor points in the south-west corner of the atrium, west of the Evening Focus Ledger lectern and clear of every `STATION_SLOTS` blocker: (546, 446), (562, 462), (538, 466). The implementer checks them against the wall art in `shellLayer.ts`. |
| Drawing | `engine/parcel.ts` exports `drawParcel(ctx, at, t, still)`: a kraft-paper box (about 18 by 12 units) with the ink outline `#150f13` at 2 px, twine in `--brass`, a wax seal in a dark rose, and a slow candle-amber glint on the seal. `still` draws the glint at a fixed strength. |
| Depth | One `Drawable` per parcel, pushed in `World.addMovingDrawables` with `y` at the parcel's foot, so it sorts with the actors. No extra canvas, GL context or listener. |
| Light | `gatherLights` adds one amber light of radius 40 per parcel through the shared `LightPool`. |
| Interaction | `Interaction` gains `{ kind: 'parcel' }`. `staticInteractables` adds one per spot while a parcel exists, with the label "Parcel from the night crew". `openInteraction` opens the game overlay on the Night Workshop tab. |

## Data Models

### Game on disk (Games_Folder)

```text
<globalStorage>/night-workshop/
  index.json                      the Index_File, written by the host only
  workbench/                      emptied at the start of every run
    context/                      written by the host; the crew may not write here
    design.md  game.js  manifest.json  morning-note.md      written by the crew
  games/<id>/
    manifest.json  game.js  design.md  crew-report.md  morning-note.md
  failed/<failed-id>/
    whatever the Workbench held, crew-report.md, validation-report.txt, failure.txt
```

### Manifest

```json
{
  "id": "night-20261031-moth-meadow",
  "title": "Moth Meadow",
  "blurb": "Place small lanterns on a night field and watch the moths find them.",
  "created": "2026-10-31",
  "apiVersion": 1,
  "designNote": "A sandbox with no goal: lanterns pull nearby moths into slow orbits."
}
```

### Index_File (`src/shared/night/nightIndex.ts`)

```ts
export interface NightIndex {
  version: 1;
  games: NightGameRecord[];
  /** Keyed by Night_Key. The last 14 nights are kept. */
  nights: Record<string, NightLedgerEntry>;
  runInProgress: { startedAt: number; manual: boolean } | null;
  /** The most recent note, for the Night_Section. */
  note: { at: number; text: string } | null;
}
export interface NightGameRecord {
  id: string; title: string; blurb: string; created: string;     // created: ISO date
  status: 'new' | 'kept' | 'failed';
  opened: boolean;                // true after the first play; hides the parcel
  cardPending: boolean;           // true until Play, Later, Keep or Discard
  manifestHash: string; sourceHash: string;      // hex SHA-256; '' for a failed game
  refusal?: string;               // set when a play was refused
  failReason?: string;            // for status 'failed'
}
export interface NightLedgerEntry {
  credits: number;                // used in that Night, scheduled and manual runs together
  attempts: number; lastAttemptAt: number;
  started: boolean;               // a scheduled run started
  settled: boolean;               // nothing more will be tried tonight
}
export function hydrateIndex(text: string | undefined): NightIndex;     // field by field; bad data gives the empty index
```

`hydrateIndex` keeps only fields of the right kind, drops records whose id does not match the id patterns, caps `games` at 40 records, and returns the empty index for text that is missing or not JSON. The schema is versioned by `version`.

### Consent_Record (user-level `globalState`, key `kiroFamiliars.v1.nightConsent`)

```ts
interface ConsentRecord { version: 1; at: number; cap: number; models: Record<NightRole, string> }
```

It is valid when it exists, the current `creditCap` is at most `cap`, and every model id equals the setting. Lowering the cap keeps it valid.

### Snapshot addition (`Snapshot.night`)

```ts
export interface NightSnapshot {
  settings: NightSettings;
  consent: 'valid' | 'missing' | 'stale';
  consentOpen: boolean;
  state: 'off' | 'needs-consent' | 'asleep' | 'at-work' | 'stopped';
  stoppedReason: string;                       // '' unless state is 'stopped'
  hourLabel: string;                           // "02:00", for "Asleep until 02:00"
  usedCredits: number;                         // this Night
  note: { at: number; text: string } | null;
  games: NightGameInfo[];                      // id, title, blurb, created, status, changed (refusal set)
  checking: string[];                          // ids whose seal is being checked
  parcels: string[];                           // at most 3 game ids
  parcelCard: { id: string; title: string } | null;
  demo: boolean;                               // the host is a browser host
}
```

`normaliseNight` in `snapshot.ts` fills every field, so an older host (no `night`) gives `state: 'off'` and empty lists, and no panel reads `undefined`. `Session` gains `night?: true` and `Crew` gains `night?: true` in `types.ts`.

### Game slice

`snapshot.games['night-20261031-moth-meadow'] = { saved: '<json string, at most 16384 bytes>' }`. The registry's `gameState` merge keeps `saved` only when it is a string. `removeGameSlice` deletes the key on Discard.

### Settings

The seven keys listed above, read once per tick and once per turn. `resolveNightSettings` gives each its default when the value is out of range or of the wrong kind.

## Error Handling

| Situation | Behaviour |
|---|---|
| Setting out of range or wrong kind | The default is used (1.6). |
| Enabled with no valid consent | Treated as off; `state: 'needs-consent'`; the Consent_Card shows in the Night section (2.6). |
| Switch on, then "Not now" | Setting stays or returns to false; no record. |
| Run one now: off | "Turn the Night Workshop on first." |
| Run one now: consent not valid | "Accept the consent card first." |
| Run one now: a run is active | "The night crew is already at work." |
| Run one now: cap reached | "Tonight's credit cap is reached." |
| Run one now: 3 games On_Trial | "Judge your trial games first." |
| Run one now: no free slot | "The studio is full. Wait for a seat to free." (no overdrive, Requirement 13.5) |
| Run one now: no kiro-cli in the extension host | "Kiro CLI is needed to run the Night Workshop." (13.12) |
| Keep at 12 kept | "The shelf holds 12 kept games. Discard one first." |
| Play: file missing, oversize, hash differs, or validator fails | Nothing is sent to the webview. The game is marked "Changed since it was checked". Toast with the first failure line. |
| `night:game` text fails the webview's own Static_Check | "This game stumbled in the dark." No frame is built. |
| Frame never sends `ready` (3 s) | "This game could not start here." The frame is removed. The panel does not crash. |
| A game throws while loading or running | One `error` message; the frame closes; "This game stumbled in the dark. It stays on the shelf." |
| A `save` over 16 KB | Dropped by the bootstrap; ignored again by the webview. |
| A frame message that fails a check | Dropped without an answer. |
| The crew asks a question or a permission the policy rejects | `session/cancel`, run ends as `needed-you`, what it asked goes into the note and the failed-game record. |
| The crew writes outside the Workbench through `..`, a link, a junction, a drive path or a short name | Rejected after real-path resolution. |
| kiro-cli exits with an error during a turn | Run ends, stage `snag`, reason `kiro-failed`. |
| Turn over 20 minutes, run over 90 minutes | Cancel, reason `turn-timeout` or `run-timeout`. |
| Credit cap reached during a turn | `session/cancel`, nothing ships, reason `credit-cap`. |
| Validator fails after the third repair round | Failed game stored, reason `validator`. |
| Run_Check child exceeds 10 s or crashes | `RUNCHECK_TIMEOUT` or `RUNCHECK_CRASH`, counted as a validator failure. |
| Workbench write or Games_Folder write fails | The run fails with `kiro-failed`-style text "The night crew could not save its work."; nothing is shipped; the index is not changed. |
| Index_File unreadable or not JSON | The empty index is used, and the note "The night workshop's list was unreadable, so it started a new one." is shown once. Game folders stay on disk. |
| Hash read-back after the ship write differs | The folder is removed and the run fails. |
| Extension closed during a run | `runInProgress` is found at the next start and turned into a note. No catch-up. |
| Switched off during a run | `session/cancel`, process ended, remaining stages `skipped`, reason `turned-off`. |
| Two plays of one game at once | The second is ignored while the first is checking. |
| The user lowers the cap mid-run | The next `credits` update compares against the new cap. |
| A failed run: calling cards | None, no bell, no parcel (Requirement 20.3). The session stays in `error-recovery` until dismissed. |

## Residual risks

These are the limits of what the design can promise. Each one is also a line in the Game_API_Doc or the README where a reader needs it.

1. **A sealed frame can still post to `window.top`.** The sandbox gives no access to the parent's DOM or storage, but `postMessage` is allowed. The text scan bans `top.`, `parent` and `postMessage`, and the wrapper shadows them, but a computed access can still reach `window` through a path the scan cannot see. What Kiro's outer webview page does with a stray message is not verified. The page-side defence is the sealed-window check in `bridge.ts`, which stops a frame's message from being read as a host message.
2. **Not verified in a real Kiro webview:** that a nested `srcdoc` frame with `sandbox="allow-scripts"` and a nonce'd inline script runs under Kiro's CSP (`default-src 'none'`, so no `frame-src`). `about:srcdoc` is expected to be exempt from `frame-src`, and the policy inherits into the frame, but the `ready` timeout is the fallback if the host refuses. It must be checked by hand in the packaged extension.
3. **`node:vm` is not a security boundary.** The Run_Check runs agent-written code that passed the Static_Check. A vm escape would run with the user's rights inside the child. The child holds an empty environment, a temp working folder, a 128 MB heap, a 10 s kill, and Node's permission model where it exists. No host object is passed in. The only route to such code is the crew's own output, because the crew reads only files that the extension wrote.
4. **The Static_Check is a filter.** Raw-text rules cannot see `this['fe'+'tch']`. The frame and the child process are the walls.
5. **A game can hang its frame.** A `while (true)` that the 300 test inputs do not reach would freeze the webview until the panel is closed. The Run_Check bounds each driven call to 250 ms, not every state.
6. **Credit counting depends on `session_usage`.** The floor of 0.1 credit per silent turn keeps the cap working, but it is an estimate.
7. **`fs_write` is the only write capability seen.** A later Kiro build that names writes differently would be rejected, so a run would fail as Needed_You. That fails safe.
8. **Real-path checks are not atomic.** The agent has no tool that makes links (only `fs_write`), and the Workbench is emptied at each run, so there is no moment to race.

## Testing Strategy

See `.kiro/steering/testing.md`: the validator has one row with three cases, in `tests/hookBridge.test.ts`. Nothing else here is tested.
