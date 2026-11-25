# Implementation Plan: Kiro Crews

## Overview

The implementation language is TypeScript in strict mode, as in the design. The work goes from the shared types and pure logic, through the protocol and the core, to the run orchestrator and the kiro-cli runner, then the demo path. After that come the Rookery placement and navigation, the crow renderer and scene, status lights, the panels and top bar, camera key 5, sounds, the browser preview and Pages build, and the docs.

Per `.kiro/steering/testing.md`, this feature adds no tests. This plan has no test tasks and no tasks that run `npm test` or `npm run typecheck`; the Agent Stop hook runs both. Every task is required. `structure.md` is not edited, because the design does not call for it.

## Tasks

- [x] 1. Shared types and crew logic
  - [x] 1.1 Add the crew types to `src/shared/types.ts`
    - Add `Role`, `CrewScope`, `CrewMember`, `Crew`, `StageStatus`, `CrewStage` and `CrewRunInfo` as in the design
    - Add `Session.crew?: CrewRunInfo` and `Snapshot.crews: Crew[]`
    - Fix every place that builds a `Snapshot` literal so it compiles (give `crews` an empty array where needed)
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 8.1, 16.7_

  - [x] 1.2 Create `src/shared/crew.ts`
    - Constants: `ROOKERY_ID`, `MAX_CREWS`, `MAX_MEMBERS`, `CREW_NAME_MAX`, `CROW_NAME_MAX`, `STANDING_ORDERS_MAX`, `ORDERS_MAX`, `HANDOFF_MAX`
    - `ROLES`, `ROLE_INFO` (collar colours, blurbs, working lines and briefs, word for word), `PRESETS` (the four presets), `CROW_NAMES` (the sixteen names)
    - `pickCrowName` (seeded with `mulberry32` from `characterGen.ts`), `normaliseDraft` (trim, cut to limits, strip control characters, fill and de-duplicate names), `validateDraft` (the two exact messages), `crewFromDraft`, `presetMembers`, `STARTER_CREW` ("The Night Shift": Corvin scout, Morrow builder, Vesper reviewer, whole workspace) and `hydrateCrews` (field-by-field merge, drop invalid members and crews, at most 12 crews and 4 members)
    - `memberPrompt` (the lines of Requirement 7.4 in order, with the closing line of 7.5 or 7.6), `handOffNote` (collapse blank lines, last 1200 characters, `(no hand-off note)` when empty), `runSummary`, `buildCrewReport`, `taskTitle`
    - No `vscode`, DOM or node imports
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.1, 2.2, 2.3, 2.6, 2.7, 3.1, 4.2, 4.3, 5.1, 5.2, 5.3, 7.4, 7.5, 7.6, 7.7, 13.11, 13.12_

- [x] 2. Protocol and core handlers
  - [x] 2.1 Add the crew messages to `src/shared/protocol.ts`
    - Add `crew:save` (with `CrewDraft`), `crew:retire` and `crew:send` (with optional `engine` and `overdrive`) to `WebviewToHost`
    - Add the three types to `WEBVIEW_MESSAGE_TYPES`
    - _Requirements: 4.4, 6.1, 13.2, 16.7_

  - [x] 2.2 Add crew state and the save and retire handlers to `src/shared/studioCore.ts`
    - Add the `KEYS.crews` constant, `crews`, `crewIdCount` and `crewScopes` fields, `crews` in `getSnapshot`, and a `saveCrews()` method that writes `{ seeded: true, crews }`
    - Add the `crew:save`, `crew:retire` and `crew:send` cases to `dispatch`; `crew:send` calls `sendCrew`, which is completed in task 4.4
    - Implement `isCrewDraft`, `saveCrew` (normalise, validate, keep `id`, `lastOrders` and `runs` on edit, new ids `crew-<n>`) and `retireCrew` (`That crew is gone.` for an unknown id; a running session keeps its own copy)
    - _Requirements: 2.3, 4.1, 4.4, 5.3, 13.7, 13.11, 13.12, 16.7_

- [x] 3. Persistence and starter crew in `src/shared/studioCore.ts`
  - Read `KEYS.crews` in `loadSaved` and pass it through `hydrateCrews`
  - When the value is missing or invalid, create the starter crew "The Night Shift" and save it; a saved `{ seeded: true, crews: [] }` stays empty
  - Start `crewIdCount` after the highest loaded `crew-<n>`
  - _Requirements: 4.1, 4.2, 4.3, 15.3_

- [x] 4. Run orchestrator and kiro-cli runner
  - [x] 4.1 Create `src/shared/crewRun.ts`
    - Export `STAGE_GAP_MS`, `CrewRunScope`, `MemberRunRequest`, `MemberRunHooks`, `MemberRunHandle`, `MemberLauncher`, `CrewHooks`, `CrewRunArgs` and `startCrewRun`
    - Arrival states at 0, 500, 1000, 1500 and 2000 ms; member 0 starts at 2400 ms or when `prepare()` resolves, whichever is later
    - Member sequencing with hand-off notes and the 1.6 s gap, the Role working line as activity, snag handling (later stages skipped, `fail` with the 8.5 message), idempotent `cancel`, and `followUp` (only when not demo; the two `refuse` messages; resumes the last member)
    - On completion write the report, call `completed()` and `finish`; for a demo run call `hooks.diff` first
    - Use type-only imports from `studioCore` so there is no runtime cycle
    - _Requirements: 6.5, 7.1, 7.2, 7.4, 7.5, 7.6, 7.7, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 9.2, 9.4, 10.6_

  - [x] 4.2 Add `startKiroMemberRun` to `src/extension/kiroCliRunner.ts`
    - Export `MemberRunOptions` and `startKiroMemberRun`; leave `startKiroCliRunner` unchanged
    - Spawn with `buildArgs` (`--v3`, stream-json, `--trust-workspace`, optional `--trust-all-tools`, `--agent`, `--resume-id`, then `-- <prompt>`), no shell, env with `KIRO_FAMILIARS_SESSION` and `KIRO_FAMILIARS_TRUST_ALL`, the `running` set, and `killTree`
    - Parse stdout with `createStreamParser`; map events to `activity`, `log`, `touch`, `context`; call exactly one of `finished` or `failed`; kill a lingering process after 10 s; a cancelled run reports nothing more
    - Call `options.notify` once for member 0 when trust-all is off and the approval gate is not installed
    - _Requirements: 7.1, 7.2, 7.3, 8.6, 10.5_

  - [x] 4.3 Add `startMemberRun` to `src/extension/hostAdapter.ts`
    - Call `requireTrust('launch kiro-cli')`, read the config, pick `cwd` (workspace root for the whole workspace and for in-workspace folders, the resolved path for an outside folder), call `startKiroMemberRun`, and post `effect:toast` for `notify`
    - _Requirements: 6.4, 7.1, 7.3, 16.6_

  - [x] 4.4 Implement sending a crew in `src/shared/studioCore.ts`
    - Add the optional `startMemberRun` member to `Adapter`
    - Implement `sendCrew` in the design's order: find crew, validate orders, resolve Scope (whole workspace, in-workspace room, outside room, the unavailable-folder message), Rule of 4 with overdrive, engine choice with the Kiro CLI fallback toast, create the `ROOKERY_ID` session with `crew` info and its `crewScopes` entry, build the launcher, start `startCrewRun` on a `structuredClone` of the crew (remove the session and rethrow if it throws), store `lastOrders`
    - Add `crewHooksFor` (stage, current, report, completed, each through `changeSession`)
    - Make `scopeOf` return the crew scope first and `removeSession` delete it; make calling cards for crew sessions use the working crow's name and the `<crew> finished "<title>"` text; make `startHandoff` refuse crew sessions with `A crew has its own reviewers.`; make `markOtherChanged` treat whole-workspace crew runs as sharing a scope
    - _Requirements: 2.3, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 8.5, 8.7, 9.3, 9.4, 10.5, 10.6, 13.8, 13.13, 16.5, 16.6, 16.7, 16.8_

- [x] 5. Demo path in `src/shared/demoRunner.ts`
  - Export `RISKY_PROMPT`; leave `startDemo` unchanged
  - Add `DEMO_NOTES` (the five openings of Requirement 10.2), `DEMO_DIFFS`, `demoDiffs` (sum repeated paths; `docs/notes.md +7 −0` when empty) and `startDemoMember` with the 7 s timeline, the role tool kinds, touch calls and log lines, and the first-crow approval for risky orders
  - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6, 15.1, 15.2_

- [x] 6. Rookery placement and navigation
  - [x] 6.1 Create `src/webview/engine/rookeryGeometry.ts`
    - Export `ROOKERY_FLOOR`, `ROOKERY_LANE`, `ROOKERY_BLOCKERS`, `ROOKERY_AREA`, `ROOKERY_VIEW`, and the prop, perch, seat, stool, bell, pole, board, candle, ghost-roost and lookout coordinates from the design table
    - Plain data, no DOM
    - _Requirements: 11.1, 11.3, 11.10, 11.12, 12.10_

  - [x] 6.2 Add the Rookery walkable rects and blockers to `buildNavWorld` in `src/webview/engine/geometry.ts`
    - Add `ROOKERY_FLOOR` and `ROOKERY_LANE` as walkable rects and `ROOKERY_BLOCKERS` as blockers, so the player cannot walk through the table or the tree and can reach the Rookery from the foreyard
    - _Requirements: 11.2, 11.12_

  - [x] 6.3 Paint the Rookery ground and prop sprites
    - Create `src/webview/engine/rookeryLayer.ts` with the ground painting (lawn patch, council ring, flagstone lane, feathers and pebbles with seed 1131, nest ground) and prop sprites made once at `LAYER_SCALE`: tree, table with stools, bell post, two poles, Roster_Board with its candle slot
    - Export `drawDeadTree` from `src/webview/engine/gardenLayer.ts` and call `drawRookeryGround` from `drawGarden`
    - Follow the Candlelit Ink palette and keep the ground in the pre-rendered garden layer
    - _Requirements: 11.1, 11.3, 11.4, 11.10, 16.3_

  - [x] 6.4 Add the Roster_Board interaction in `src/webview/engine/interactables.ts`
    - Add `{ kind: 'roster-board' }` with label `Roster board`, `at` (440, 654), `stand` (440, 690), `anchor` (440, 634) and `hit` `{x:418, y:638, w:44, h:40}`
    - Add `openCrews` to the interaction context and call it from `openInteraction`
    - _Requirements: 11.3, 11.11, 13.2_

- [x] 7. Crow renderer and scene choreography
  - [x] 7.1 Create `src/webview/engine/crow.ts`
    - Export `CrowPose`, `CrowCarry`, `CrowLook`, `CrowState`, `drawCrow`, `drawPaperNote`, `drawGhostCrowSparkle`
    - Draw the ink side-view crow (blue-black body, violet sheen, lavender eye, Role collar, monocle for reviewer, quill for scribe) and the poses idle, peck, read, pull, write, caw, fly, note and lantern (green, rose, ember) as pure functions of `CrowState`; `still` turns off bobs and wing beats
    - Own no canvas; reuse `drawGlow` for lantern glow
    - _Requirements: 12.1, 12.2, 12.11, 16.4_

  - [x] 7.2 Create `src/webview/engine/rookery.ts`
    - Implement `RookeryScene` with `sync`, `update`, `drawables`, `gatherLights`, `ringBell`, `interactables` and `dispose`
    - `pickFeatured`, crow actors with flights and hops (no nav grid, no collision), `target` mapping for every session state, hand-off note flight, bell-ringer and bell swing, lookouts on the tombstones, reduced-motion behaviour, no replay of arrivals on the first snapshot
    - Lights: pole lights in the status colour (pulse for approval), carried lanterns, and the idle candle light; use `LightPool.add` without per-frame allocation
    - Draw props from sprites made once; skip drawing when `ROOKERY_AREA` is outside the camera view; add the dynamic table interactable for the featured run
    - Set sprite canvases to 0 × 0 in `dispose`
    - _Requirements: 11.5, 11.6, 11.8, 11.11, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 16.1, 16.2, 16.3, 16.4_

  - [x] 7.3 Connect the scene to `src/webview/engine/world.ts`
    - Create the scene, call `sync` from `setSnapshot`, `update` from the update loop, `drawables` from the depth-list builders, `gatherLights`, the bell effect, `allInteractables` and `dispose`
    - Keep crows out of `collectBodies`
    - _Requirements: 11.5, 11.6, 11.10, 12.12, 16.1, 16.2, 16.4_

- [x] 8. Status lights and agent names in `src/shared/roomText.ts`
  - Add `agentName(session)` (the working crow for a crew, else `nameOf(id)`) and `rookeryLine(snapshot)` (status and token line, computed with `roomStatus` over the Rookery sessions); leave `status.ts` unchanged
  - Use `agentName(session)` in `src/extension/approvalGate.ts` for the notification text
  - _Requirements: 11.5, 11.8, 16.8_

- [x] 9. UI panel and top bar
  - [x] 9.1 Create `src/webview/ui/crowGlyph.tsx` and `src/webview/ui/StageLine.tsx`
    - `CrowBadge`: a small inline SVG crow in a Role colour
    - `StageLine`: one chip per stage with a status mark, the Crow_Name, a Role-colour dot, and the status text in `title` and `aria-label`
    - _Requirements: 9.1, 13.4, 13.6_

  - [x] 9.2 Create `src/webview/ui/CrewsPanel.tsx` and `src/webview/ui/CrewEditor.tsx`
    - `CrewsPanel`: title "The Rookery — Kiro crews", "Crews at work" rows (lamp, task title, `StageLine`, state label) that open the dossier on click, crew cards (member chips, `runs: N`, Edit, two-press Retire), "Define a crew", and the orders form with the label `What should <crew> do?`, engine choice, Rule of 4 warning with overdrive, the empty-orders message and "Send the crew" posting `crew:send`
    - `CrewEditor`: name, Scope select, Preset chips, member rows (order number, Crow_Name with placeholder from `pickCrowName`, Role, Persona, remove, Standing_Orders limited to 400 characters), "+ Add a crow" while fewer than 4, Save with inline `validateDraft` messages, Cancel
    - Use `useFocusTrap`, the existing button and input classes and the Candlelit Ink tokens; remove listeners in effect cleanups
    - _Requirements: 3.2, 13.1, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10, 13.11, 13.12, 13.13, 13.14, 16.4_

  - [x] 9.3 Add the Rookery token and the Crews menu item
    - Create `src/webview/ui/RookeryToken.tsx` (same classes as `RoomSlot`'s token, key chip `5`, line from `rookeryLine`)
    - Render it after the four slots in `src/webview/ui/TopBar.tsx`
    - Add a "Crews" item to `src/webview/ui/RoomMenu.tsx` that calls `onCrews`
    - _Requirements: 11.8, 13.2_

  - [x] 9.4 Show crew runs in `src/webview/ui/Dossier.tsx` and `src/webview/ui/CallingCards.tsx`
    - Dossier: crew name, `Crew · <scopeLabel> · <runner label>` role line, badge row, `StageLine`, the Crew_Report as pre-wrapped text, no "Hand to reviewer" button, and `agentName` for names
    - Calling cards: the `the Rookery/` kicker for `roomId === ROOKERY_ID` and `card.name` in the approval text
    - _Requirements: 8.7, 9.1, 9.2, 9.3, 10.5_

  - [x] 9.5 Add `src/webview/styles/crews.css` and import it in `src/webview/main.tsx`
    - Styles for the panel, editor, token and stage line, using only the Candlelit Ink tokens and the bundled fonts
    - _Requirements: 13.14_

  - [x] 9.6 Wire the panel into `src/webview/ui/App.tsx` and `src/webview/interactions.ts`
    - Add the `{ kind: 'crews' }` layer with rank 3 in `LAYER_RANK`, include it in `modalOpen`, close the board and dossier when it opens, close it on Esc in the existing order
    - Add `openCrews` to `interactions.ts`; open the panel from the Roster_Board, the token and the menu; `onSent` closes the panel and frames the Rookery; an entry in "Crews at work" closes the panel and opens the dossier
    - _Requirements: 11.11, 13.2, 13.3, 13.5_

- [x] 10. Camera and key 5
  - [x] 10.1 Add the `'rookery'` mode to `src/webview/engine/camera.ts`
    - Add `CameraMode` `'rookery'` and `Camera.focusRookery()`; fit `ROOKERY_VIEW` with `ROOM_PADDING`
    - _Requirements: 11.7_

  - [x] 10.2 Add key 5, back and leave detection to `src/webview/engine/world.ts` and `src/webview/ui/WorldView.tsx`
    - Key `5` calls `focusRookery()`; `back()` and `isFocused()` handle `'rookery'`; `endFocusWhenPlayerLeaves` returns to the overview once the player has been inside `ROOKERY_AREA` and leaves it
    - Add `focusRookery()`, `toggleRookery()` and `rookeryBell()` to `WorldHandle`; make `visit(sessionId)` frame the Rookery and walk to the table stand for a crew session; change the hint to "1-5 rooms"
    - _Requirements: 11.7, 11.9, 12.7_

- [x] 11. Sounds
  - [x] 11.1 Add the caw and the Rookery bell pitch
    - In `src/webview/audio/sounds.ts` add `'caw'` (two gliding triangle tones and a band-passed rasp, using `tone` and `hiss`), a fifth `BELL_HZ` pitch of 523.25 Hz and the exported `ROOKERY_BELL_SLOT = 4`
    - Create `src/webview/ui/crewSounds.ts` with `crewCues(prev, next)`: one `'caw'` for a new crew session, one for each stage that goes from `waiting` to `working` in a known session, none on the first snapshot
    - _Requirements: 14.1, 14.2, 14.3, 14.4_

  - [x] 11.2 Play the crew sounds from `src/webview/ui/App.tsx`
    - Call `crewCues` on each snapshot change, with the same effect pattern as the hood shimmer
    - On `effect:bell` with `roomId === ROOKERY_ID`, call `playBell(ROOKERY_BELL_SLOT)` and `world.current?.rookeryBell()`
    - _Requirements: 14.1, 14.2, 14.3_

- [x] 12. Browser preview and Pages build
  - Confirm `src/preview/browserHost.ts` needs no change (no `startMemberRun`, so every crew run is a demo run); make only the edits needed so the preview and the Pages demo run crews with the Demo_Runner, include `crews.css` in the bundle, and show "The Night Shift" in the starter state
  - Keep the Pages build free of network requests and the debug view off
  - _Requirements: 15.1, 15.2, 15.3, 16.5_

- [x] 13. Docs
  - Add a short Kiro crews section to `README.md`: what a crew is, the Rookery, key 5, the Crews panel and the demo fallback
  - Do not edit `.kiro/steering/structure.md`
  - _Requirements: 15.1, 15.2_

## Notes

- Every task is required. This feature adds no tests, and no task runs `npm test` or `npm run typecheck`; the Agent Stop hook does.
- Between waves the project may not typecheck. For example, task 2.2 calls `sendCrew` before task 4.4 adds it. The Stop hook checks the whole result after the last wave.
- Tasks that write the same file are in different waves: `studioCore.ts` (2.2, 3, 4.4), `world.ts` (7.3, 10.2), `WorldView.tsx` (10.2 only) and `App.tsx` (9.6, 11.2).
- Each task lists the requirement clauses it covers.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "6.1", "7.1"] },
    { "id": 2, "tasks": ["2.1", "4.1", "6.2", "6.3", "6.4", "8", "9.1", "9.5", "11.1"] },
    { "id": 3, "tasks": ["2.2", "4.2", "5", "7.2", "9.2", "9.3", "9.4", "10.1"] },
    { "id": 4, "tasks": ["3", "4.3", "7.3"] },
    { "id": 5, "tasks": ["4.4", "10.2"] },
    { "id": 6, "tasks": ["9.6", "12"] },
    { "id": 7, "tasks": ["11.2", "13"] }
  ]
}
```
