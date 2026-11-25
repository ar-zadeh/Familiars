# Implementation Plan: core-state

## Overview

Build the shared core and its pure modules first, then the demo runner, then the two hosts, then the debug view. Each step compiles on its own. No test tasks: core-state needs none of the tests in `.kiro/steering/testing.md`.

## Tasks

- [x] 1. Shared types, protocol and status rules
  - [x] 1.1 Create `src/shared/types.ts` with the data models from design.md
    - _Requirements: 1.1, 3.1, 3.5_
  - [x] 1.2 Create `src/shared/status.ts` with `isStillWorking`, `ROOM_STATUS_PRIORITY`, `roomStatus`, `STATUS_COLOURS`, `plaqueText` and `classifyTool`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_
  - [x] 1.3 Create `src/shared/protocol.ts` with both message unions and `isWebviewMessage`
    - _Requirements: 2.1, 2.4_

- [x] 2. Rooms module
  - Create `src/shared/rooms.ts` with `SKIPPED`, `buildRooms`, `themeOf`, `cleanRoomName` and `pinRoom`
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9_

- [x] 3. Studio core
  - [x] 3.1 Create `src/shared/studioCore.ts` with the `Adapter` interface, `StudioCore` class, `emit()` snapshot posting, `handle()` dispatch with error toast, and `onChange` listener
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 1.7, 2.2, 2.3, 2.5_
  - [x] 3.2 Add session handling: creation, state changes, log cap of 60, touched files, diff stats, runner hooks
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.6_
  - [x] 3.3 Add room handling (`init`, `room:pin`, `room:create`) and note handling (`note:create`, `note:start`, `note:delete`, `note:signoff`, queue auto-start)
    - _Requirements: 5.7, 5.8, 5.10, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8_
  - [x] 3.4 Add the Rule of 4 check in `startNote`, with the Overdrive bypass and the queue fallback
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 4.8_
  - [x] 3.5 Add persistence: versioned keys, `mergeDefaults`, `minigame:patch`, day-change reset, focus stat updates, `prefs:set`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_

- [x] 4. Demo runner
  - [x] 4.1 Create `src/shared/demoRunner.ts` with the chained timers, approval pause, approve and deny paths, fake diff counts, and `cancel()`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.9_
  - [x] 4.2 Wire `demo:add` and `approval:answer` in the core, with the demo count and the Rule of 4 bypass
    - _Requirements: 7.5, 8.8_

- [x] 5. Extension host wiring
  - [x] 5.1 Create `src/extension/hostAdapter.ts` from `workspaceState`, workspace folders and the `kiroFamiliars` configuration
    - _Requirements: 1.3, 1.4, 9.1_
  - [x] 5.2 Update `src/extension/panel.ts` to route webview messages into the core and post snapshots
    - _Requirements: 1.5, 2.3_
  - [x] 5.3 Update `src/extension/extension.ts` and `package.json`: create the core, add the command `kiroFamiliars.demoAgent`, add the status bar item ("N ready" or "N/M working") that opens the panel
    - _Requirements: 8.8, 11.7, 11.8, 11.9_

- [x] 6. Webview debug view
  - [x] 6.1 Create `src/webview/bridge.ts` that sends messages and receives host messages in VS Code and in the preview
    - _Requirements: 2.2_
  - [x] 6.2 Create `src/webview/ui/DebugView.tsx` and render it above `PlaceholderPage` in `main.tsx`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6_

- [x] 7. Browser preview
  - [x] 7.1 Create `src/preview/browserHost.ts` with the in-memory adapter and the four sample rooms
    - _Requirements: 10.3, 10.4, 1.4_
  - [x] 7.2 Add a `--preview` mode to `esbuild.config.mjs`, create `scripts/preview-server.mjs`, and set the `preview` script in `package.json`
    - _Requirements: 10.1, 10.2, 10.5_

- [x] 8. Final check
  - [x] 8.1 Run `npm run build` once and confirm it succeeds
    - _Requirements: 1.4_
  - [ ]* 8.2 Optional: open the preview and click through a demo run by hand
    - _Requirements: 8.1, 10.1_

## Notes

- Only sub-task 8.2 is optional. "Run all Tasks" skips it.
- This spec writes no tests, and no task runs `npm test` or `npm run typecheck`. The Agent Stop hook runs them.
- No task writes run-time files under `.kiro/`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["2"] },
    { "id": 3, "tasks": ["3.1"] },
    { "id": 4, "tasks": ["3.2", "6.1"] },
    { "id": 5, "tasks": ["3.3"] },
    { "id": 6, "tasks": ["3.4", "3.5"] },
    { "id": 7, "tasks": ["4.1"] },
    { "id": 8, "tasks": ["4.2"] },
    { "id": 9, "tasks": ["5.1", "6.2", "7.1"] },
    { "id": 10, "tasks": ["5.2", "7.2"] },
    { "id": 11, "tasks": ["5.3"] },
    { "id": 12, "tasks": ["8.1"] },
    { "id": 13, "tasks": ["8.2"] }
  ]
}
```
