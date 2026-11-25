# Implementation Plan: spec-grimoire

## Overview

The work goes in this order: the pure parser and writer in `src/shared/specModel.ts` with its unit test, then the shared types/protocol/studioCore wiring with the check-off property test, then the two hosts' new Adapter members, then the Lectern drawing, then the Book overlay, then the Task Board's spec section.

Per `.kiro/steering/testing.md`, the only required test tasks are 1.5 (`tests/specModel.test.ts`) and 3.3 (`tests/checkoff.pbt.test.ts`, fast-check, `numRuns: 100`, seed `1126`). There are no other tests for this spec: no rendering, canvas, Lectern, Book or Task Board tests. Don't run `npm test` or `npm run typecheck` after a task, because the Agent Stop hook runs both. While writing a test, run only that file.

## Tasks

- [x] 1. Shared spec model
  - [x] 1.1 Create `src/shared/specModel.ts`: types and the requirements/bugfix parsers
    - Add `Workflow`, `Stage`, `LampState`, `SpecFileKind`, `Criterion`, `RequirementEntry`, `BugfixGroup`, `DesignOutline`, `SpecTask`, `SpecModel`, `SpecSourceFiles` from the design.
    - Implement `parseRequirements(text)`: one entry per `### Requirement N` heading with its title and user story, one `Criterion` per numbered item under `#### Acceptance Criteria`, ids as `<req>.<n>`. Ignore fenced code blocks. Malformed or heading-less text returns an empty list, never throws.
    - Implement `parseBugfix(text)`: three groups (current, expected, unchanged) from the matching headings, each criterion numbered `<group>.<n>` (1/2/3). A missing heading gives an empty group. Ignore fenced code blocks. Never throws.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 3.4, 3.5, 20.2, 20.6_

  - [x] 1.2 Add `parseDesignOutline` and `parseTasks` to `src/shared/specModel.ts`
    - `parseDesignOutline(text)`: the Markdown heading outline (level, title) outside code fences, plus the count of fenced blocks with info string `mermaid`. Empty text gives an empty outline and a diagram count of 0.
    - `parseTasks(text)`: one `SpecTask` per `- [ ]`/`- [-]`/`- [x]` line with optional trailing `*`, recording `lineIndex`, `title`, `number`, `indent`, `status` and `optional`. Nest `N.M` under `N`; nest an unnumbered task under the nearest earlier task with smaller indentation. Attach a following `_Requirements: …_` line's refs via `resolveRefs`, resolving ranges and whole-requirement refs and dropping unknown ones. Treat CRLF and LF as equal. Ignore fenced code blocks. Never throws.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 5.12, 5.13, 20.2, 20.6_

  - [x] 1.3 Add `buildSpecModel`, `lampFor`, `readableName` and `featuredSpec` to `src/shared/specModel.ts`
    - `readableName(folder)`: hyphens/underscores to spaces, capitalise the first letter.
    - `buildSpecModel(source, stale)`: picks the requirements source (`bugfix.md` over `requirements.md`), derives `workflow` (bugfix / configured / design-first / requirements-first, ignoring unparsable `.config.kiro`) and `stage` (requirements / design / tasks / built) exactly as in the design, calls the parsers, and computes every `Criterion.lamp` via `lampFor` (uncovered / done / active / pending, active checked before done, all pending with no `tasks.md`).
    - `featuredSpec(specs, activeSpecFolders, mostRecentChangeFolder)`: the spec with an agent working on one of its tasks, else the stage-`tasks` spec with the most recent change, else the first spec.
    - _Requirements: 1.6, 1.7, 1.8, 6.1, 6.2, 6.3, 6.4, 6.5, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 10.6_

  - [x] 1.4 Add `tickTask` to `src/shared/specModel.ts`
    - Locate the task by exact `(lineIndex, title)` match, falling back to the first task anywhere whose title matches. Return `undefined` when nothing matches or the task is already done.
    - Flip only the checkbox character to `[x]`, keeping indentation, the `*` marker, line endings and every other line unchanged. Then tick each ancestor Parent_Task whose Required_Task children are all done, walking up the chain.
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8_

  - [x] 1.5 Write `tests/specModel.test.ts`
    - Use `node:test` and `node:assert/strict`. Cover exactly: parsing a requirements doc with numbered criteria; parsing a bugfix doc's three groups; parsing a design outline with a mermaid count; parsing tasks with nesting, refs and CRLF; malformed input for each parser returning an empty-ish result without throwing; `tickTask` ticking a leaf and its completed parent, preserving `*` and line endings; `tickTask` returning `undefined` for a missing or already-done task.
    - Run only this file while writing it.
    - _Requirements: 20.8_

- [x] 2. Checkpoint - Spec model in place
  - Ensure `tests/specModel.test.ts` passes, ask the user if questions arise.

- [x] 3. Shared types, protocol and core wiring
  - [x] 3.1 Update `src/shared/types.ts` and `src/shared/protocol.ts`
    - Change `Note.specTask` to `{ spec: string; lineIndex: number; title: string }`.
    - Add `specs: SpecModel[]` and `specsQuill?: { spec: string; file: SpecFileKind; until: number }` to `Snapshot`.
    - Add `specLink?: { spec: string; lineIndex: number; title: string }` to the `note:create` message, add `line?: number` to `file:open`, and add `specs:refresh` to `WebviewToHost`. Register `specs:refresh` in `WEBVIEW_MESSAGE_TYPES`.
    - _Requirements: 16.5, 16.7, 17.6, 18.1, 20.7_

  - [x] 3.2 Add spec scanning to `src/shared/studioCore.ts`
    - Add the optional `listSpecs`, `onSpecsChanged` and `writeTasksFile` Adapter members.
    - Add `specs`, `rawTasksText`, `cancelSpecRescan` private state. Subscribe to `onSpecsChanged` in the constructor and run one immediate rescan. Implement `scheduleRescan` (450 ms debounce via `adapter.setTimer`, restarting on each call) and `rescanSpecs` (calls `listSpecs`, builds and sorts `SpecModel[]` by folder name, updates `rawTasksText`, computes the Stale_Flag by comparing requirements/design content against the last tasks.md write this core knows about). Handle `specs:refresh` by rescanning.
    - Include `specs` and `specsQuill` in `getSnapshot()`.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 9.1, 9.3, 9.4, 9.5, 20.7_

  - [x] 3.3 Write `tests/checkoff.pbt.test.ts` (property-based test)
    - Use fast-check, `numRuns: 100`, seed `1126`. Generate `tasks.md` texts built only from `- [ ]`, `- [-]`, `- [x]` and `- [ ]*` lines with `N.`/`N.M` numbering, two-space indents, ASCII titles, and all-LF or all-CRLF line endings.
    - Property (tag it with **Feature: spec-grimoire, Property 1: checking off one required leaf task changes only that line and the parents whose required sub-tasks are now all done**): for all such texts, call `tickTask` on one chosen required leaf task and assert that the only changed lines are that task's line and the parent lines whose required children are now all done.
    - Run only this file while writing it, and report the result with `update_pbt_status`.
    - _Requirements: 18.11_

  - [x] 3.4 Add check-off and the Own_Write_Ledger to `src/shared/studioCore.ts`
    - Replace `tickSpecTask`'s body: look up the `SpecModel` by `note.specTask.spec`, read its cached `tasks.md` text, call `tickTask`. When it returns text, call `adapter.writeTasksFile`, record the written text in an Own_Write_Ledger keyed by folder (checked by the next rescan so the write is not seen as a foreign change), update `rawTasksText`, then `scheduleRescan()`. On a thrown error, post a toast naming the failure and leave the sign-off as it was. When `tickTask` returns `undefined`, write nothing.
    - In the `note:create` handler, copy `message.specLink` onto the new note's `specTask`.
    - _Requirements: 9.2, 9.3, 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9, 18.10_

  - [x] 3.5 Add the Quill_Plaque to `src/shared/studioCore.ts`
    - In the existing `write`-category branch of `applyHookEvent`, match each path against `.kiro/specs/<folder>/<requirements.md|bugfix.md|design.md|tasks.md>` case-insensitively (`bugfix.md` maps to file kind `requirements`). Skip a `tasks.md` write whose text equals the latest Own_Write_Ledger entry for that folder.
    - On a match, set `specsQuill` for 5 seconds (clearing it and emitting via `adapter.setTimer`), and post a toast naming the spec and file unless one for the same spec and file went out less than 30 seconds ago.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6_

- [x] 4. Checkpoint - Core wired
  - Ensure `tests/specModel.test.ts` and `tests/checkoff.pbt.test.ts` pass, ask the user if questions arise.

- [x] 5. Extension host adapter
  - [x] 5.1 Add spec reading and writing to `src/extension/hostAdapter.ts`
    - Implement `listSpecs()`: read `.kiro/specs/` (empty list when it is missing), and for each folder read `requirements.md`/`bugfix.md`/`design.md`/`tasks.md`/`.config.kiro` case-insensitively, skipping (as missing) any file over 1 MB or that fails to read.
    - Implement `onSpecsChanged(listener)` with `vscode.workspace.createFileSystemWatcher('.kiro/specs/**')`, firing on create, change and delete, and disposing the watcher on unsubscribe.
    - Implement `writeTasksFile(folder, text)` with `vscode.workspace.fs.writeFile`, throwing a `UserError` on failure.
    - Add the `line?` parameter to `openFile`, passed to `showTextDocument` as a selection range.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 8.1, 8.6, 9.2, 13.5, 16.6, 18.10_

- [x] 6. Preview host sample specs
  - [x] 6.1 Add sample specs to `src/preview/browserHost.ts`
    - Add two in-memory `SpecSourceFiles`: one with all three files, one with only a requirements file. Implement `listSpecs` returning a cloned copy and `writeTasksFile` mutating the matching sample's stored text.
    - Export a small `simulateSpecWrite(core, spec, file)` helper (or an exported method on `StudioCore` used only by the preview and by this task) that drives the same `specsQuill` path a real hook write would, for the demo runner to call.
    - _Requirements: 19.1, 19.2, 19.3, 19.4_

- [x] 7. Lectern drawing
  - [x] 7.1 Draw the Lectern in `src/webview/engine/furnitureLayer.ts`
    - At `LECTERN`/`LECTERN_BLOCK`: two candle flames; the book with its glow scaled to the featured spec's fraction of done Required_Tasks; three ribbons at full length or as a stub depending on whether each file exists on the featured spec; one book-stack per stage sized to the count of specs at that stage; a rose wax seal when any spec's Stale_Flag is true. With no specs: closed book, unlit ribbons, no seal.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.8_

  - [x] 7.2 Add the Lectern's light and the quill animation
    - Add a `LightSpot` at `LECTERN` in `src/webview/engine/lightSpots.ts` with intensity equal to the done fraction.
    - Add `drawQuill(ctx, t)` to `src/webview/engine/dynamic.ts` and call it from the Lectern draw routine, and the Quill_Plaque text, only while `snapshot.specsQuill` is set. Draw nothing while the canvas itself draws nothing (the existing hidden/game-open guard already covers this).
    - _Requirements: 10.7, 11.1, 11.2_

- [x] 8. Book overlay
  - [x] 8.1 Create `src/webview/ui/Book.tsx`: header, spines and phase strip
    - Controlled component reading `snapshot`, with local state for the selected spec folder (defaulting to `featuredSpec`), the selection and each page's scroll offset.
    - Header with readable name, workflow label and stage label. One spine button per spec. A four-station phase strip that opens a file (`file:open`, with a line when relevant) when its file exists, else renders unlit and disabled; the current stage's station is marked current.
    - No specs: a page naming `.kiro/specs/`.
    - _Requirements: 12.6, 12.7, 12.8, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7_

  - [x] 8.2 Add the left page to `Book.tsx`
    - Requirements view (user stories, criteria with Lamps and EARS keywords in small caps) or bugfix groups, or the design outline and diagram count, or a message naming the missing file. Scrolls when content overflows.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6_

  - [x] 8.3 Add the right page to `Book.tsx`
    - Stepping-stone path from the flat task list: milestones for Parent_Tasks, smaller stones for sub-tasks, four distinct looks (done/in-progress/to-do/optional) each with a text label, a requirement chip per ref, and a working agent's Portrait on its task's stone. Empty-path message when there is no `tasks.md`. Scrolls when content overflows.
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6_

  - [x] 8.4 Add Red_Thread selection, pin and open buttons to `Book.tsx`
    - Clicking a stone or a criterion sets the selection and draws curved threads (an absolutely positioned SVG overlay) to the matching items; clicking the same item again or an empty area clears it; threads redraw on scroll and clear on spec switch; a covered criterion off the visible page draws its end to the nearest page edge.
    - With a task selected, show "Open in tasks.md" (`file:open` with the task's line) and one "Pin to a task board" button per room (`note:create` with `specLink` set, `startNow: false`).
    - Add a refresh button sending `specs:refresh`.
    - _Requirements: 8.1, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.8_

  - [x] 8.5 Wire the Book into the rest of the webview
    - `App.tsx`: add a `book` layer kind ranked above `board` and below `dossier`; the `G` key (ignored with a text field focused, same guard as the backtick key) opens it; pass an `openBook` callback into `openInteraction`'s context.
    - `TopBar.tsx`: the Specs button opens the Book instead of posting a toast.
    - `src/webview/interactions.ts`: the `grimoire` case opens the Book instead of posting a toast.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5_

- [x] 9. Task Board spec tasks section
  - [x] 9.1 Replace the stub "From your specs" section in `src/webview/ui/TaskBoard.tsx`
    - List up to 6 unchecked, non-optional Leaf_Tasks from `snapshot.specs`, specs whose readable name matches the room's name first. Each row has a Load button that fills `NoteForm`'s prompt/title and remembers a `specLink` to send with `note:create`. Hide the section when the list is empty.
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6_

- [x] 10. Final checkpoint - Everything wired
  - Ensure `tests/specModel.test.ts` and `tests/checkoff.pbt.test.ts` pass, ask the user if questions arise.

## Notes

- Tasks 1.5 and 3.3 are the only required test tasks; every other test-shaped task is optional (`- [ ]*`) because it writes no test from `testing.md`'s list. "Run all Tasks" skips optional tasks.
- Don't run `npm test` or `npm run typecheck` after a task. The Agent Stop hook runs both and reports only failures.
- Each task lists the requirements it covers, for traceability.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["1.4"] },
    { "id": 4, "tasks": ["1.5"] },
    { "id": 5, "tasks": ["2"] },
    { "id": 6, "tasks": ["3.1"] },
    { "id": 7, "tasks": ["3.2"] },
    { "id": 8, "tasks": ["3.3"] },
    { "id": 9, "tasks": ["3.4"] },
    { "id": 10, "tasks": ["3.5"] },
    { "id": 11, "tasks": ["4"] },
    { "id": 12, "tasks": ["5.1", "6.1", "7.1", "9.1"] },
    { "id": 13, "tasks": ["7.2", "8.1"] },
    { "id": 14, "tasks": ["8.2"] },
    { "id": 15, "tasks": ["8.3"] },
    { "id": 16, "tasks": ["8.4"] },
    { "id": 17, "tasks": ["8.5"] },
    { "id": 18, "tasks": ["10"] }
  ]
}
```
