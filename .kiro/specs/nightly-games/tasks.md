# Implementation Plan: Nightly Games (The Night Workshop)

## Overview

The implementation language is TypeScript in strict mode, as in the design. The work goes from the shared pure modules (types, Static_Check, `assembleGame`, policy, driver, frame), through the API doc, the Sample_Game and the Run_Check, to the protocol and the core state. After that come the run orchestrator and the controller, the core wiring, the extension host (store, ACP turn with the Workshop_Policy, host adapter), settings and consent, the webview (frame host, shelf section, consent card, overlay, curtain), the Parcel in the world, the browser preview and Pages demo, the packaging allowlist and the docs. The last tasks are manual preview checks, the build, the test run, the package and the commit.

Per `.kiro/steering/testing.md`, this feature adds no tests. This plan has no test tasks and writes no test file. The Sample_Game is checked by the build through `scripts/validate-game.mjs`, which is a build step and not a test. Tasks 20 to 23 are the manual preview checks and the one build, test, package pass the user asked for at the end; no earlier task runs `npm test` or `npm run typecheck`, because the Agent Stop hook runs both.

One deliberate ordering choice: the Sample_Game and the `night-assets` esbuild plugin come right after the API doc (task 3), so that the extension host and the preview can import `night-assets` as soon as they are written and the build stays whole.

Every task is required except where marked `*`; this plan has no optional tasks.

## Tasks

- [x] 1. Shared pure Night modules in `src/shared/night/`
  - [x] 1.1 Create `types.ts`, `sha256.ts`, `nightIndex.ts` and `schedule.ts`
    - `types.ts`: `NightRole`, `NIGHT_ROLES`, `NightSettings`, `DEFAULT_NIGHT_SETTINGS`, `resolveNightSettings` (out-of-range or wrong-kind values give the default), `LIMITS`, `NIGHT_TAB_ID`, `SAMPLE_TITLE`, `NightSnapshot` and `NightGameInfo`
    - `sha256.ts`: pure SHA-256 of a string's UTF-8 bytes as hex, with no `node:` import
    - `nightIndex.ts`: `NightIndex`, `NightGameRecord`, `NightLedgerEntry`, `hydrateIndex` (field by field, id patterns, at most 40 games, last 14 nights, empty index for bad text), game and failed id patterns, and the id builder `night-<YYYYMMDD>-<slug>` with a `-2` to `-99` suffix
    - `schedule.ts`: `nightKeyOf`, `hourStartMs`, `scheduleDue` with the table of the design
    - No `vscode`, DOM or `node:` imports
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 3.2, 4.3, 4.4, 4.6, 11.10, 11.12, 12.1, 13.1, 13.2, 13.3, 13.4, 13.6, 13.7, 24.5_

  - [x] 1.2 Create `staticCheck.ts`
    - `parseManifest`, `staticCheck`, `formatReport` (at most 4096 bytes, at most 5 hits per code) and `assembleGame` (the function expression with the six timer parameters and the 17 shadowed names)
    - Rules and codes of the design: `NO_CREATE`, `IMPORT`, `EXPORT`, `BANNED_WORD` (the 23 words), `BANNED_TEXT`, `EMBED`, `ESCAPE`; scan the raw text with line numbers; manifest schema and size caps
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7_

  - [x] 1.3 Create `policy.ts`
    - `lexicalTarget`, `isInside`, `isUnderContext` and `decidePermission` as in the design: accept only `fs_write` whose real path is inside the Workbench and outside `context/`; reject UNC, device, drive-relative, ADS, trailing-dot and short-name segments; compare case-insensitively on `win32` only
    - _Requirements: 8.3, 8.4, 8.5, 24.5_

  - [x] 1.4 Create `driverSource.ts` and `frame.ts`
    - `driverSource.ts`: `DRIVER_SOURCE` with `__stub`, the stub timers and virtual clock, `__create`, `__input` (300 inputs from the fixed-seed generator, no Escape), `__pause`, `__resume` and `__finish`; every function returns a primitive
    - `frame.ts`: `FRAME_BOOTSTRAP` (the Game_API, DPR cap at 1920×1080 device pixels, 30 fps loop, virtual-clock timers, input, sound helper, pause and resume, Esc, teardown, error posting), `buildFrameHtml` in nonce and hash modes with the meta CSP, and the `kf: 1` message shape checks for both directions
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 10.3, 10.5, 10.6, 10.7, 10.8, 10.9, 16.1, 16.2, 16.3, 16.5, 16.6, 16.8, 16.9, 16.10, 16.11, 16.12, 18.3, 18.5, 18.6, 22.4, 22.5_

- [x] 2. Write the Game_API_Doc `.kiro/steering/night-game-api.md`
  - Front matter `inclusion: manual`
  - Describe the Game_API v1, the manifest, the limits, the banned words and text, the Guardrails, the Candlelit Ink palette, the canvas and DPR rules, timers, input, saving and sound, and the residual-risk notes
  - Say that the Static_Check is a filter and the sealed frame is the second wall
  - _Requirements: 5.1, 5.7, 5.9, 9.7_

- [x] 3. Sample_Game "Moth Meadow" and the `night-assets` module
  - Write `src/shared/night/sample/moth-meadow/manifest.json` and `game.js`: a calm lantern-and-moth sandbox with no goal, score or fail state, original, using the canvas, `save` and `load`, `reducedMotion`, `onPause` and `onResume`, pointer and key input through `on`, and the sound helper; it must pass the Static_Check
  - Add `src/shared/night/assets.d.ts` declaring `night-assets` (`SAMPLE_MANIFEST`, `SAMPLE_SOURCE`, `GAME_API_DOC`)
  - Add the `night-assets` plugin to the extension, webview, preview and pages options in `esbuild.config.mjs` (`onResolve` and `onLoad` reading the sample files and the steering file as strings)
  - _Requirements: 21.5, 21.6, 21.7, 21.8, 5.8, 7.2_

- [x] 4. Run_Check and the validator CLI
  - [x] 4.1 Create `src/extension/night/runCheckChild.ts` and `src/extension/night/runCheck.ts`
    - Child: reads `{ source }` from stdin, runs the three `create` modes, the 300 inputs and the pause and resume calls in `node:vm` with 250 ms per call and 5 s in all, applies the failure rules, writes `{ ok, failures }`, and supports `--cli <folder>`
    - Host: spawn with `ELECTRON_RUN_AS_NODE`, a 128 MB heap, an empty environment, `os.tmpdir()` as cwd, Node's permission flags when available, a 10 s kill through `killTree`, and `RUNCHECK_TIMEOUT` and `RUNCHECK_CRASH` reports
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 22.6, 24.6_

  - [x] 4.2 Create `scripts/validate-game.mjs` and the validator build steps
    - `validate-game.mjs <folder>` runs `node esbuild.config.mjs --validator` and then the child in `--cli` mode, prints the report and exits 1 on any failure
    - In `esbuild.config.mjs` add the `--validator` mode, the `dist/night-runcheck.cjs` bundle to the normal build, and a check of the Sample_Game before the build, preview and pages modes write anything
    - Add the `validate-game` script to `package.json`
    - _Requirements: 10.1, 21.7, 24.6_

- [x] 5. Types, snapshot and protocol
  - Add `Session.night?: true`, `Crew.night?: true` and `Snapshot.night: NightSnapshot` to `src/shared/types.ts`; fix every `Snapshot` literal so it compiles
  - Add `normaliseNight` in `src/shared/snapshot.ts` so an older host gives `state: 'off'` and empty lists
  - Add the nine `night:*` messages to `WebviewToHost` and `WEBVIEW_MESSAGE_TYPES`, and `night:game` and `night:notes` to `HostToWebview`, in `src/shared/protocol.ts`; add the two host types to `HOST_MESSAGE_TYPES` in `src/webview/bridge.ts`
  - Make `hydrateCrew` in `src/shared/crew.ts` keep `night`
  - _Requirements: 6.1, 24.2, 24.3, 24.4, 24.8_

- [x] 6. Night prompts and run orchestrator
  - [x] 6.1 Create `src/shared/night/prompts.ts`
    - The four Workshop briefs, `memberPrompt` for Night members in the structure of kiro-crews Requirement 7.4, the Tester prompt with the Validation_Report, the closing line naming the four files, the context files (`builtin-games.md`, `night-games.md`), and the note and message texts of the design
    - Put nothing from the user's workspace in any prompt or context file
    - _Requirements: 5.8, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 8.7_

  - [x] 6.2 Create `src/shared/night/nightRun.ts`
    - `NightHost`, `NightStore`, `NightTurnRequest` and `NightTurnSink` interfaces, `CreditMeter` and `startNightRun`
    - The orchestrator: empty the Workbench and write the context files, Scout, Builder, the validator loop with at most 3 Repair_Rounds, the copy before the Reviewer, the re-validate, the ship step (rewrite `id` and `created`, validate the exact bytes, host-side write, read-back hash check, record `new` with both hashes), the failure path with the failed-game folder and report, 20-minute turn and 90-minute run timers, the 1.6 s gap between stages, and cancellation with reasons `turned-off` and `stopped`
    - _Requirements: 3.7, 4.6, 4.7, 4.8, 6.8, 6.10, 6.11, 7.9, 8.8, 8.9, 8.10, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 11.12, 12.1, 12.2, 12.4, 12.5, 20.1, 20.2, 20.4, 20.5, 20.6, 23.2_

- [x] 7. Create `src/shared/night/controller.ts`
  - `NightPorts`, `NightController` with `init`, `handle`, `snapshot` and `dispose`
  - `init`: read the Index_File, turn a stale `runInProgress` into the note "Kiro closed during the night run. Nothing was shipped." with no catch-up, read the Consent_Record, subscribe to settings changes, create the Workshop crew when enabled and consented, arm the schedule
  - Handle every `night:*` message as the design's table says; the Consent_Card rules; the schedule timer (one a minute, only while enabled and consented, none when the host has `scheduleEnabled: false`); `tryStart` gates in the design's order with their messages; the credit ledger per Night; the Sample_Game demo-once rule; Play with hash and Validator checks; Keep (12 limit), Discard (second press is in the UI), notes reading cut to 60 KB, Parcel and Parcel_Card state; all index writes through one promise chain
  - _Requirements: 1.7, 1.8, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 3.8, 6.1, 12.3, 12.6, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10, 13.11, 13.12, 15.1, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.8, 19.3, 19.4, 19.7, 20.3, 21.3, 21.10, 22.1, 23.1, 23.2, 23.3, 23.5, 23.6, 24.1, 24.3, 24.8_

- [x] 8. Wire the controller into `src/shared/studioCore.ts`
  - Add `KEYS.nightConsent`, the `loadGlobal`, `saveGlobal` and `night` members of `Adapter`, the `NightController` field built from `nightPorts()`, `night` in `getSnapshot`, the nine dispatch cases, and `dispose`
  - Implement `nightPorts` (`openSession` creating the Rookery Night session with `session.crew` and `session.night`, `endSession` for shipped and failed, `removeGameSlice`, `crews`, slots, toast, emit, run)
  - Add the guards: the `patchGame` rule for `night-` ids (only `saved`, a string of at most 16384 bytes, id in the index), no cards or bell and no review for `session.night`, the Night crew's scope kept out of `markOtherChanged`, and the `saveCrew`, `retireCrew` and `sendCrew` rules for a crew with `night: true`
  - _Requirements: 6.3, 6.4, 6.5, 6.6, 6.7, 6.11, 15.6, 18.9, 19.8, 24.1, 24.2, 24.3, 24.7, 24.9_

- [x] 9. Extension host storage and usage events
  - [x] 9.1 Create `src/extension/night/realPath.ts` and `src/extension/night/nightStore.ts`
    - `realPath`: resolve the deepest existing ancestor with `fs.promises.realpath` and append the rest
    - `nightStore`: the file system `NightStore` under `<globalStorageUri>/night-workshop`, with `prepareWorkbench`, atomic `writeIndex` (tmp and rename), `readWorkbench` and `readGame` that read at most cap + 1 bytes, `writeGame`, `writeFailed`, `removeGame`, `removeFailed`, and id checks against the patterns before any path is built
    - _Requirements: 3.1, 3.2, 3.3, 3.5, 3.6, 3.7, 4.7, 4.8, 24.6_

  - [x] 9.2 Add the `credits` event to `src/extension/streamParser.ts`
    - Map `_meta.kiro.kind === 'session_usage'` with `credits: [{ usage }]` to `{ type: 'credits'; usage }`; existing consumers keep working through their default branch
    - _Requirements: 12.1_

- [x] 10. Create `src/extension/night/nightTurn.ts`
  - `startNightTurn`: a fresh `kiro-cli acp --agent-engine v3` with the Workbench as cwd, no `--trust-all-tools` or `--trust-tools`, no `KIRO_FAMILIARS_*` variable, `initialize` with `_meta.kiro.userInput: true`, `session/new`, the model through `planConfig` (unlisted model falls back to `auto`)
  - Answer every `session/request_permission` itself with `realPath` and `decidePermission`; a rejection sends `session/cancel` and calls `neededYou`; `_kiro/userInput` answers `cancelled`, sends `session/cancel` and calls `neededYou`; raise no card and no lantern
  - Map events to `activity`, `log`, `touch`, `credits`, `finished` and `failed`; `cancel()` with a 250 ms kill of the tree
  - _Requirements: 6.8, 6.9, 8.1, 8.2, 8.3, 8.6, 8.8, 8.9, 8.10, 8.11, 12.1_

- [x] 11. Create the host composition and connect it to `src/extension/hostAdapter.ts`
  - `src/extension/night/nightHost.ts`: `createNightHost` with `settings()`, `writeSetting` (global target), `onSettingsChanged`, the store, `startTurn`, `validate(files, 'full' | 'static')` and the kiro-cli readiness check
  - In `hostAdapter.ts` add `loadGlobal` and `saveGlobal` over `globalState` and the `night` member
  - _Requirements: 6.8, 13.9, 13.12, 17.3, 24.6, 24.7_

- [x] 12. Settings and consent wiring
  - Add the seven `kiroFamiliars.nightWorkshop.*` settings to `package.json`, each with `scope: "application"`, the defaults, ranges and a description
  - In `src/extension/extension.ts` pass what `createNightHost` needs, and make sure a settings change reaches the core through `onSettingsChanged`
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2.4, 2.8, 3.1_

- [x] 13. Webview game hosting
  - [x] 13.1 Frame message plumbing
    - Create `src/webview/ui/nightBus.ts` (delivers `night:game` and `night:notes` to the open component) and add `registerSealedWindow` and the source check to `src/webview/bridge.ts`, so a frame's message is never read as a host message
    - Add `<meta name="kf-nonce" content="{{NONCE}}">` to `src/webview/index.html` and the `'night-open'` sound to `src/webview/audio/sounds.ts`
    - _Requirements: 16.4, 16.5, 16.6, 18.1_

  - [x] 13.2 Create `src/webview/games/NightGameHost.tsx` and the dynamic registry
    - The controlled component with the phases of the design: send `night:play`, "Checking the seal…", webview-side Static_Check, imperative `iframe` with `sandbox="allow-scripts"` and `srcdoc`, a 3 s `ready` timeout, `init`, throttled `saved` patches with a trailing send, `frozen`, `pointer-events: none` and focus handling, `document.hidden`, `error`, `escape` and unmount cleanup
    - Make `GameDef.station` optional in `src/webview/games/types.ts`, add `nightGameDefs` and the shared night icon to `src/webview/games/registry.ts`, and let `GameOverlay.tsx` list the Night tabs and pass `frozen`
    - _Requirements: 16.1, 16.2, 16.3, 16.5, 16.6, 16.7, 16.8, 16.10, 16.12, 17.5, 17.7, 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.10, 22.2, 22.3_

- [x] 14. Night section, consent card and shelf
  - Create `src/webview/ui/NightSection.tsx` (state line and lamp, switch, hour, credit cap, four model fields, "Run one now", "Used tonight: X of N credits", Stage_Line, latest note, game rows with Play, Keep, two-press Discard and "Read the crew's notes" rendered through `Markdown`)
  - Create `src/webview/ui/ConsentCard.tsx` (parchment card with "Turn on" and "Not now")
  - Add the Night Workshop entry (no station) to `src/webview/games/registry.ts`, the unopened-parcel dot to `src/webview/ui/GameShelf.tsx`, and `src/webview/styles/night.css` imported in `main.tsx`, using only the Candlelit Ink tokens and bundled fonts
  - Disable controls while `frozen`; add no timer
  - _Requirements: 2.1, 2.2, 2.3, 2.6, 2.9, 12.6, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 15.1, 15.2, 15.3, 15.5, 15.6, 17.7, 23.4, 23.5_

- [x] 15. Routing, Parcel card and Night crew controls
  - [x] 15.1 Route messages and show the Parcel_Card
    - Create `src/webview/ui/ParcelCard.tsx` ("The night crew made you a game: <title>", "Play", "Later")
    - In `src/webview/ui/App.tsx` route `night:game` and `night:notes` to `nightBus`, render `ParcelCard` where calling cards sit, open the overlay on the game when "Play" is pressed, and send `night:card-later`
    - _Requirements: 17.5, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8_

  - [x] 15.2 Lock the Night crew in `CrewsPanel.tsx`, `CrewEditor.tsx` and `Dossier.tsx`
    - For a crew with `night: true`: disable role, persona, scope, add and remove controls, hide the orders form and, while enabled, Retire, and point to the shelf
    - For `session.night`: hide "Hand to reviewer", Undo, the diff list, follow-up and sign-off; keep Stop and Dismiss
    - _Requirements: 6.3, 6.4, 6.5, 6.6, 6.7, 6.11, 14.8_

- [x] 16. Parcel in the atrium
  - Create `src/webview/engine/parcel.ts` (`drawParcel` with kraft box, brass twine, wax seal and a candle-amber glint that is still under reduced motion)
  - Add `PARCEL_SPOTS` to `src/webview/engine/geometry.ts`, a `{ kind: 'parcel' }` interaction to `src/webview/engine/interactables.ts`, and in `src/webview/engine/world.ts` copy `night.parcels` in `setSnapshot`, add one drawable per parcel to the depth list and one amber light per parcel through the shared `LightPool`
  - Hook the interaction to open the game overlay on the Night Workshop tab through `src/webview/interactions.ts` and `src/webview/ui/App.tsx`
  - Use no extra canvas, GL context or listener
  - _Requirements: 19.1, 19.2, 19.9, 19.10, 22.7_

- [x] 17. Browser preview and Pages demo
  - [x] 17.1 Create `src/shared/night/demoNight.ts`, `src/preview/nightDemoHost.ts` and connect `src/preview/browserHost.ts`
    - Scripted demo turns of about 7 s each (the Builder writes the Sample_Game into the in-memory Workbench), an in-memory `NightStore`, in-memory settings with `onSettingsChanged`, `validate(…, 'static')`, `scheduleEnabled` false in the Pages build, and `loadGlobal` and `saveGlobal` in the preview adapter
    - The demo run ships through the same ship step as a real game and ends with the "nothing new" note when the sample is already on the shelf
    - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.10, 24.7_

  - [x] 17.2 Pages page and CSP hashes
    - In `esbuild.config.mjs` (`--pages` mode) bundle `frame.ts` in memory, call `buildFrameHtml` in hash mode for the Sample_Game, and put the two hashes into `{{FRAME_HASHES}}` in the `script-src` of `src/preview/pages.html`; add the `kf-nonce` handling the page needs
    - Keep the Pages build free of network requests and the debug view off
    - _Requirements: 16.2, 16.3, 21.2, 21.9, 21.10_

- [x] 18. Packaging allowlist
  - Add `dist/night-runcheck.cjs` to the re-included files in `.vscodeignore` and to the file list and checks in `scripts/package-vsix.mjs`; make sure no `.kiro/` file and no sample source ships outside the bundles
  - _Requirements: 3.3, 10.1, 21.8_

- [x] 19. Docs and steering lines
  - Add a short Night Workshop section to `README.md`: what it is, off by default, the consent card, the three walls, the credit cap, the game shelf section, and the browser demo
  - Add the line for `src/shared/night/`, `src/extension/night/` and `scripts/validate-game.mjs` to `.kiro/steering/structure.md`, and one line under Architecture rules in `.kiro/steering/tech.md` that the Night_Root is in globalStorage, outside the workspace, without changing its list of workspace writes
  - Check `THIRD_PARTY_NOTICES.md`: Moth Meadow is original, so add a notice only if something third-party was used
  - _Requirements: 3.3, 3.4, 5.7, 21.5_

- [x] 20. Manual preview checks with Playwright
  - This task writes no test file and no assertion code. Start the preview server in the background with `npm run preview` (http://127.0.0.1:4173), drive it with the Playwright tools, and stop the server afterwards
  - Check the game shelf shows the Night Workshop section with the switch off; the Consent_Card appears when the switch is pressed and "Not now" leaves it off; "Turn on" turns it on; "Run one now" runs the demo crew (Rookery shows "The Night Workshop at work") and ships Moth Meadow; the Parcel and the Parcel_Card appear; "Play" opens the sample game and it responds to clicks; Keep and Discard (with the second press) work; "Read the crew's notes" shows the notes
  - Take screenshots into a temporary folder and delete them when the checks are done; fix any defect found once, then tell the user if it persists
  - _Requirements: 2.1, 2.3, 2.4, 14.1, 14.2, 15.1, 15.2, 15.4, 15.6, 16.1, 17.5, 19.1, 19.3, 19.5, 21.1, 21.2, 21.9_

- [x] 21. Run `npm run build`
  - Run the build once; the build must also pass the Sample_Game through the validator step
  - If it fails, fix the code once and run it again; if it fails a second time, stop and report the first 10 lines of output
  - _Requirements: 21.7, 24.10_

- [x] 22. Run `npm test`
  - Run the existing tests once, with the three validator cases of `.kiro/steering/testing.md` in `tests/hookBridge.test.ts`
  - If a test fails, fix the code once; never weaken, skip or delete an assertion; if it fails again, stop and report the first 10 lines of output
  - _Requirements: 24.10_

- [x] 23. Run `npm run package`
  - Load and follow the package-vsix skill: build and package the `.vsix`, check that it ships only the allowlisted files and holds `dist/night-runcheck.cjs`, and report how to install it
  - _Requirements: 3.3, 10.1_

- [x] 24. Commit and push
  - Stage the changed files by name, including the whole `.kiro/specs/nightly-games/` folder and `.kiro/steering/night-game-api.md`; do not stage the `.vsix`, `dist/`, `dist-tests/` or screenshots
  - Commit with the message "night workshop: a crew that makes a new game each night (off by default)" and push the current branch
  - _Requirements: 24.10_

## Notes

- This feature adds no tests, as `.kiro/steering/testing.md` requires. Tasks 20 to 23 are manual checks and one build, test and package pass; no earlier task runs `npm test` or `npm run typecheck`, because the Agent Stop hook does.
- Between waves the project may not typecheck. For example, task 5 adds `Snapshot.night` before task 8 fills it. The Stop hook checks the whole result after the last wave.
- Tasks that write the same file are in different waves: `esbuild.config.mjs` (3, 4.2, 17.2), `bridge.ts` (5, 13.1), `registry.ts` (13.2, 14), `App.tsx` (15.1, 16), `hostAdapter.ts` (11 only), `package.json` (4.2, 12) and `studioCore.ts` (8 only).
- Not verified without a real Kiro webview: a nested `srcdoc` frame under Kiro's CSP. The 3 s `ready` timeout is the fallback, and the user checks it with the packaged extension.
- Each task lists the requirement clauses it covers.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2", "9.2"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["1.4", "3", "5"] },
    { "id": 3, "tasks": ["4.1", "6.1", "13.1"] },
    { "id": 4, "tasks": ["4.2", "6.2", "13.2"] },
    { "id": 5, "tasks": ["7", "14"] },
    { "id": 6, "tasks": ["8", "9.1", "15.1", "15.2"] },
    { "id": 7, "tasks": ["10", "16", "17.1"] },
    { "id": 8, "tasks": ["11", "17.2"] },
    { "id": 9, "tasks": ["12", "18"] },
    { "id": 10, "tasks": ["19"] },
    { "id": 11, "tasks": ["20"] },
    { "id": 12, "tasks": ["21"] },
    { "id": 13, "tasks": ["22"] },
    { "id": 14, "tasks": ["23"] },
    { "id": 15, "tasks": ["24"] }
  ]
}
```
