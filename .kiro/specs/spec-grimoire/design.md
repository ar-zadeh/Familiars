# Design Document: spec-grimoire

## Overview

The Spec Grimoire adds one shared, pure module (`src/shared/specModel.ts`) that turns the text of a spec folder's files into a `SpecModel`, and one function that ticks a task in `tasks.md` text. Everything that touches the file system (listing `.kiro/specs/`, reading a file, watching for changes, writing a checked-off `tasks.md`) is new `Adapter` methods, so `specModel.ts` stays free of `vscode` and `node:` imports, like every other file in `src/shared/`. `StudioCore` calls the parsers, holds the resulting `SpecModel[]` as part of its state, debounces rescans, tracks the Own_Write_Ledger and the quill timer, and posts everything in the existing `state:snapshot`. The webview adds one new overlay, the Book, built the same way as the Task Board: a controlled component that reads the snapshot and sends typed messages. The Lectern is new drawing code in the existing furniture/lighting layers, keyed off the same snapshot.

This spec adds no process of its own (no bridge, no second host): it is pure parsing plus one more Adapter surface on the two existing hosts (extension, preview).

## Architecture

```text
.kiro/specs/<name>/*.md  --Adapter.listSpecs()-->  StudioCore
                          --Adapter.onSpecsChanged()-->  (raw change ping, 450ms debounce in core)
                                                              |
                                                       src/shared/specModel.ts
                                                       (parseRequirements, parseBugfix,
                                                        parseDesignOutline, parseTasks,
                                                        buildSpecModel, tickTask)
                                                              |
                                                     state.specs: SpecModel[]
                                                     state.specsQuill?: QuillState
                                                              |
                                                       state:snapshot  -->  Webview
                                                                              |
                                                                 Lectern (furnitureLayer, lighting)
                                                                 Book overlay (new webview/ui/Book.tsx)
                                                                 Task_Board "From your specs" section
```

```mermaid
sequenceDiagram
  participant FS as .kiro/specs/ (file system)
  participant AD as Adapter (host)
  participant SC as StudioCore
  participant WV as Webview

  FS->>AD: create/change/delete under .kiro/specs/
  AD->>SC: onSpecsChanged() ping
  SC->>SC: (re)start 450ms timer
  SC->>AD: listSpecs()
  AD->>SC: raw folder + file text (or missing/too-large)
  SC->>SC: buildSpecModel() per folder, sort by folder name
  SC->>WV: state:snapshot {specs, specsQuill}
  WV->>WV: Lectern glow/ribbons/stacks, Book pages
  WV->>SC: note:signoff (note.specTask set)
  SC->>SC: tickTask(tasksText, specTask) -> new text or undefined
  SC->>AD: writeTasksFile(spec, newText)
  SC->>SC: record newText in Own_Write_Ledger
  SC->>AD: listSpecs() (rescan)
```

## Design Decisions

| # | Topic | Decision | Reason |
|---|---|---|---|
| 1 | Where parsing lives | All parsing and the check-off writer are pure functions in `src/shared/specModel.ts`, taking text in and returning data or text out. | Requirement 20.6; keeps `tests/specModel.test.ts` and the property test free of `vscode`. |
| 2 | Where file I/O lives | Five new `Adapter` members: `listSpecs()`, `onSpecsChanged()`, `writeTasksFile()`, `openSpecFile()`. No new shared file-watching code. | Matches the existing split (`listFolders`, `openFile`, `onHookEvent`): hosts own I/O, the core owns logic. |
| 3 | Debounce ownership | The host pings on every raw file system event; `StudioCore` runs the 450 ms timer with `adapter.setTimer`, the same timer the core already uses elsewhere. | Requirement 8.3, 8.5. One rule for "quiet period", testable without `vscode`. |
| 4 | Detecting "Kiro wrote a file" | Reused: the hook-bridge's existing `write` category events already carry the relative paths Kiro's agent touched (`hookEvents.ts`). The core checks each such path against `.kiro/specs/<folder>/<file>` case-insensitively. No new hook file, no new matcher. | Requirement 11 needs no observation path beyond what `hook-bridge` already gives; a host without hooks (the preview) just never gets quill events from real writes, and uses the demo runner instead (Requirement 19.4). |
| 5 | Spec_Link shape | `Note.specTask` becomes `{ spec: string; lineIndex: number; title: string }`, matching the Spec_Link glossary entry exactly. | One field serves both the Task Board's "Load" and the Book's "Pin to a task board", and gives the Spec_Writer what Requirement 18.2/18.3 needs. |
| 6 | Coverage and stage computed where | `buildSpecModel` computes Lamps, workflow, stage and the Stale_Flag once per scan, stored on the `SpecModel`. The Book and Lectern never recompute them. | One rule (Requirement 7, 6, 9), easy to property-test independent of rendering. |
| 7 | Stale detection without extra state | The scanner compares each file's mtime (given by the Adapter alongside its text) against a `tasksWrittenAt` the core keeps in memory per spec (the Own_Write_Ledger's last-write time plus the mtime seen whenever `tasks.md` changed by anything else). | Avoids a second persisted file; mtimes already exist in `fs.Stats` the host reads for `listSpecs()`. |
| 8 | Scan result size | `listSpecs()` returns at most 1 MB of text per file (Requirement 1.3) and skips unreadable files (1.4), mirroring `baseline.ts`'s `MAX_FILE_BYTES` pattern. | Reuses a known-good limit instead of inventing a second one. |
| 9 | Preview sample specs | `src/preview/browserHost.ts` gets an in-memory `listSpecs()` returning two fixed `SpecModel` sources (full spec, requirements-only spec) and an in-memory `writeTasksFile` that mutates a `Map`. | Requirement 19.1 to 19.3; no disk access in the browser. |

## Components and Interfaces

### Files

| Path | Change | Purpose |
|---|---|---|
| `src/shared/specModel.ts` | new | Types, parsers, `buildSpecModel`, `tickTask`, `lampFor`. |
| `src/shared/types.ts` | edit | `Note.specTask` shape (Decision 5); `Snapshot` gains `specs` and `specsQuill`. |
| `src/shared/protocol.ts` | edit | `note:create` gains `specLink?`; new `grimoire:refresh` is not needed (reuses `note:create`'s existing round trip); `file:open` gains `line?`. |
| `src/shared/studioCore.ts` | edit | Scan state, debounce, quill timer, Own_Write_Ledger, `tickSpecTaskFile`, Adapter additions. |
| `src/extension/hostAdapter.ts` | edit | `listSpecs`, `onSpecsChanged`, `writeTasksFile`, `openFile` line support. |
| `src/preview/browserHost.ts` | edit | In-memory `listSpecs`, `onSpecsChanged` (no-op), `writeTasksFile`. |
| `src/webview/ui/Book.tsx` | new | The two-page overlay. |
| `src/webview/ui/App.tsx` | edit | `book` layer kind, `G` key, Esc rank. |
| `src/webview/ui/TopBar.tsx` | edit | Specs button opens the Book instead of a toast. |
| `src/webview/ui/TaskBoard.tsx` | edit | Real "From your specs" section. |
| `src/webview/interactions.ts` | edit | `grimoire` interaction opens the Book instead of a toast. |
| `src/webview/engine/geometry.ts` | edit | Already has `LECTERN`, `LECTERN_BLOCK`, `LECTERN_STAND` (reused, no change needed). |
| `src/webview/engine/furnitureLayer.ts` | edit | Draw the closed/open book, ribbons, candles, stacks, seal. |
| `src/webview/engine/lightSpots.ts` | edit | A light spot at `LECTERN` scaled by the glow fraction. |
| `src/webview/engine/dynamic.ts` | edit | `drawQuill` animation, reusing the beat-timer style already in this file. |
| `tests/specModel.test.ts` | new | The only unit test (testing.md). |
| `tests/checkoff.pbt.test.ts` | new | The only property test (testing.md). |

### `src/shared/specModel.ts`

```ts
export type Workflow = 'requirements-first' | 'design-first' | 'bugfix';
export type Stage = 'requirements' | 'design' | 'tasks' | 'built';
export type LampState = 'uncovered' | 'done' | 'active' | 'pending';
export type SpecFileKind = 'requirements' | 'design' | 'tasks';

export interface Criterion {
  id: string;            // "2.3"
  text: string;           // with EARS keywords left in place; rendering marks them up
  lamp: LampState;
}

export interface RequirementEntry {
  number: number;
  title: string;
  userStory: string;
  criteria: Criterion[];
}

export interface BugfixGroup {
  kind: 'current' | 'expected' | 'unchanged';
  criteria: Criterion[];
}

export interface DesignOutline {
  headings: Array<{ level: number; title: string }>;
  diagramCount: number;
}

export interface TaskRef { reqNumber: number; from: number; to: number } // whole-requirement: from===to===0 sentinel handled by resolveRefs

export interface SpecTask {
  lineIndex: number;
  title: string;
  status: 'to-do' | 'in-progress' | 'done';
  optional: boolean;
  number: string | undefined;  // "3" or "3.2"
  indent: number;
  parentIndex: number | undefined; // index into the flat task array
  refs: string[];               // resolved Criterion ids, e.g. ["1.1", "1.2", "2.1"]
}

export interface SpecModel {
  folder: string;
  name: string;                 // readable name
  workflow: Workflow;
  stage: Stage;
  requirements: RequirementEntry[];   // empty when the source is a bugfix spec
  bugfix: BugfixGroup[];              // empty when the source is requirements.md
  design: DesignOutline | undefined;  // undefined when design.md is missing
  tasks: SpecTask[];                  // empty when tasks.md is missing
  hasRequirementsSource: boolean;
  hasDesign: boolean;
  hasTasks: boolean;
  stale: boolean;
}

export interface SpecSourceFiles {
  folder: string;
  requirements?: string;   // text of requirements.md, or bugfix.md used in its place
  isBugfix: boolean;
  design?: string;
  tasks?: string;
  configText?: string;     // .config.kiro text, parsed for workflowType
}

export function parseRequirements(text: string): RequirementEntry[];
export function parseBugfix(text: string): BugfixGroup[];
export function parseDesignOutline(text: string): DesignOutline;
export function parseTasks(text: string): SpecTask[];

/** Pure build: no file access. Coverage, workflow and stage all come from this one function. */
export function buildSpecModel(source: SpecSourceFiles, stale: boolean): SpecModel;

/** Resolves a `_Requirements: 1.1, 2.3-2.4, 3_` line against known criteria. Unknown refs are dropped. */
export function resolveRefs(raw: string, requirements: RequirementEntry[]): string[];

export function lampFor(criterionId: string, tasks: readonly SpecTask[], activeTaskLines: ReadonlySet<number>): LampState;

/**
 * Ticks the Required_Task or optional Task that `link` names in `text`, then ticks any
 * Parent_Task whose required sub-tasks are now all done, repeating up the chain.
 * Returns the new text, or undefined when nothing changed (no match, or already done).
 */
export function tickTask(text: string, link: { lineIndex: number; title: string }): string | undefined;

/** Readable name: folder "spec-grimoire" -> "Spec grimoire". */
export function readableName(folder: string): string;
```

`parseTasks` ignores fenced code blocks and normalises CRLF/LF by splitting on `/\r\n|\n/` and re-joining with the original line's trailing `\r` kept so `tickTask` can preserve it (Requirement 5.13, 18.5). Nesting: a numbered task `N.M` nests under the nearest earlier task numbered `N` at any index; a numbered task `N` is top level; an unnumbered task nests under the nearest earlier task with strictly smaller indentation (Requirement 5.5, 5.6). `resolveRefs` expands `1.1-1.3` to every criterion id between those two numbers inclusive within requirement 1, and `1` to every criterion of requirement 1; a ref naming a requirement or criterion that was not parsed is dropped, the rest kept (5.8, 5.9, 5.11).

`tickTask` locates the task first by exact `(lineIndex, title)` match; if the title at that line has moved, it falls back to the first task anywhere in the file whose title matches (18.2, 18.3). It changes the checkbox character only (`[ ]`/`[-]` to `[x]`), never the `*` marker, indentation, or any other line (18.5). After ticking a `Required_Task`, it walks each ancestor collected in a single top-to-bottom pass (building a parent map as it scans) and ticks each Parent_Task whose Required_Task children are now all `[x]` (18.6, 18.7). An optional sub-task is required to tick its parent only insofar as parent-completion counts the Required_Tasks of that parent; an optional Parent_Task is ticked by the same rule as any other Parent_Task once its own Required_Task children are done — the design does not special-case it, because "required" governs child counting, not the parent's own marker. `buildSpecModel` never throws: every parser returns what it could recognise on malformed input (2.6, 3.5, 5.12, 20.2).

Workflow (6.1-6.3): `bugfix.md` present -> `bugfix`. Else a parsed `.config.kiro` names `design-first` or `requirements-first` -> that. Else -> `design-first` when `design.md` exists and no requirements source, otherwise `requirements-first`. A `.config.kiro` that fails `JSON.parse` is treated as absent (6.5).

Stage (6.4): `requirements` when only the requirements source exists; `design` once `design.md` exists; `tasks` once `tasks.md` exists with at least one unfinished Required_Task; `built` once `tasks.md` has at least one Required_Task and all are done.

Lamps (Requirement 7): a criterion's covering tasks are every `SpecTask` whose `refs` contains that id. No covering task -> `uncovered`. Every covering task done -> `done`. Any covering task in-progress, **or** its `lineIndex` is in `activeTaskLines` (tasks a working session's note links to) -> `active`, checked before done so the two rules can never both apply silently (7.7). Otherwise, having at least one covering task -> `pending`. No `tasks.md` at all -> every lamp `pending` (7.6), computed by `buildSpecModel` short-circuiting before calling `lampFor`.

### `src/shared/types.ts` changes

```ts
export interface Note {
  // ...unchanged fields...
  /** The spec task this note came from, so sign-off can tick it. Set by the Book or the Task Board. */
  specTask?: { spec: string; lineIndex: number; title: string };
}
```

```ts
export interface Snapshot {
  // ...unchanged fields...
  specs: SpecModel[];
  /** Set while the quill animates on the Lectern. */
  specsQuill?: { spec: string; file: SpecFileKind; until: number };
}
```

### `src/shared/protocol.ts` additions

```ts
// WebviewToHost
| { type: 'note:create'; /* ...existing fields...*/ specLink?: { spec: string; lineIndex: number; title: string } }
| { type: 'file:open'; path: string; line?: number }   // `line` added to the existing message
```

No other new message types: refresh is `engines:refresh`'s sibling handled implicitly (Requirement 8.1 "the user presses refresh" is a Book button that calls the same `file:open`-style fire-and-forget by sending `{ type: 'ready' }`'s sibling — concretely a new minimal message is needed since nothing existing asks for a rescan):

```ts
| { type: 'specs:refresh' }
```

Both are added to `WEBVIEW_MESSAGE_TYPES` and the matching webview-side `HOST_MESSAGE_TYPES` table stays unchanged (no new `HostToWebview` member; the Book renders from `state:snapshot` like every other panel).

### `src/shared/studioCore.ts` additions

```ts
interface Adapter {
  // ...existing members...
  /** Reads every spec folder directly under `.kiro/specs/`. Missing folder -> empty list. */
  listSpecs?(): Promise<SpecSourceFiles[]>;
  /**
   * Fires once for any create/change/delete under `.kiro/specs/`, with no payload: the core
   * always rescans everything. Hosts without a workspace (the preview) leave it out.
   */
  onSpecsChanged?(listener: () => void): () => void;
  /** Writes new text to one spec's tasks.md. Throws a UserError when the write fails. */
  writeTasksFile?(folder: string, text: string): Promise<void>;
}
```

`openFile` gains an optional second parameter, `line?: number`, used by every existing caller with `undefined`.

New private state:

```ts
private specs: SpecModel[] = [];
private rawTasksText = new Map<string, string>();      // folder -> last-read tasks.md text, for tickTask
/** Folder -> text this core itself wrote, so the next scan does not count it as a foreign change. */
private readonly ownTasksWrites = new Map<string, string>();
private cancelSpecRescan: (() => void) | undefined;     // the pending 450ms timer
private specsQuill: Snapshot['specsQuill'];
private readonly quillToastAt = new Map<string, number>(); // `${spec}:${file}` -> last toast time
```

- Constructor: `adapter.onSpecsChanged?.(() => this.scheduleRescan())`, then one immediate `this.runAsync(() => this.rescanSpecs())` so the first snapshot already has specs.
- `scheduleRescan()`: cancels a pending timer and starts a new 450 ms one (8.3, 8.5); on fire, `rescanSpecs()` then `emit()` (8.4).
- `rescanSpecs()`: calls `adapter.listSpecs?.()`; for each `SpecSourceFiles`, decides `stale` by comparing against the previous scan's record of "tasks text at last non-own write" versus whether requirements/design text changed since, then calls `buildSpecModel`. Builds `this.specs` sorted by folder name (1.8) and updates `rawTasksText`.
- `specs:refresh` dispatch case: `runAsync(() => this.rescanSpecs())` (8.1).
- Hook-driven quill (extends `applyHookEvent`'s existing `write`-category branch): for each path in the event, if it matches `.kiro/specs/<folder>/<requirements.md|bugfix.md|design.md|tasks.md>` case-insensitively, and the write is **not** a `tasks.md` text equal to the latest entry in `ownTasksWrites.get(folder)` (11.5), set `specsQuill = { spec: folder, file, until: adapter.now() + 5000 }`, schedule a clear via `adapter.setTimer(() => { this.specsQuill = undefined; this.emit(); }, 5000)`, and post a toast unless `quillToastAt.get(key)` is under 30 s old (11.3, 11.4). `bugfix.md` always maps to `file: 'requirements'` for the plaque text (11.6).
- `tickSpecTaskFile(note)` replaces the body of the existing `tickSpecTask` (called from the same two sites, `signOffNote` and `completeSession`): finds the `SpecModel` for `note.specTask.spec`, reads `rawTasksText.get(spec)`, calls `tickTask(text, note.specTask)`. Undefined result -> write nothing (18.4, 18.8). Otherwise `await adapter.writeTasksFile?.(spec, newText)`; on success, store `newText` in `ownTasksWrites` keyed by folder (9.2, 18.9) **before** calling `scheduleRescan()` (18.9 ordering), and update `rawTasksText` in place so a second sign-off before the rescan finishes still sees the right text. On a thrown error, post a toast naming the failure (18.10) and leave everything else unchanged.
- `createNote` (existing `note:create` handler) copies `message.specLink` onto `note.specTask` when present.
- Task Board pin / Book pin both become `note:create` sends from the webview with `specLink` set and `startNow: false`; no new core code beyond the one field already copied above.

### `src/extension/hostAdapter.ts` additions

```ts
async listSpecs(): Promise<SpecSourceFiles[]> {
  const root = firstWorkspaceFolder();
  const specsDir = vscode.Uri.joinPath(root.uri, '.kiro', 'specs');
  let entries: [string, vscode.FileType][];
  try { entries = await vscode.workspace.fs.readDirectory(specsDir); } catch { return []; }   // 1.5
  const folders = entries.filter(([, t]) => (t & vscode.FileType.Directory) !== 0).map(([n]) => n);
  return Promise.all(folders.map((folder) => readOneSpec(specsDir, folder)));
},
onSpecsChanged(listener) {
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(root.uri, '.kiro/specs/**'));
  const fire = () => listener();
  watcher.onDidCreate(fire); watcher.onDidChange(fire); watcher.onDidDelete(fire);
  return () => watcher.dispose();
},
async writeTasksFile(folder, text) {
  const uri = vscode.Uri.joinPath(root.uri, '.kiro', 'specs', folder, 'tasks.md');
  try { await vscode.workspace.fs.writeFile(uri, Buffer.from(text, 'utf8')); }
  catch { throw new UserError(`Could not write tasks.md for ${folder}.`); }
},
```

`readOneSpec` reads `requirements.md`/`bugfix.md`/`design.md`/`tasks.md`/`.config.kiro` case-insensitively via one `readDirectory` of the spec folder plus `vscode.workspace.fs.stat`/`readFile`, skipping (treating as missing) any file over 1 MB (1.3) or that fails to read (1.4), mirroring `MAX_FILE_BYTES` from `baseline.ts`. `openFile` gets the `line` parameter and, when given, passes `{ selection: new vscode.Range(line, 0, line, 0) }` to `showTextDocument`.

### `src/preview/browserHost.ts` additions

Two sample `SpecSourceFiles` (Requirement 19.1): one with all three files and a few tasks already ticked, one with only a requirements file. `listSpecs` returns `structuredClone` of an in-memory array; `writeTasksFile` finds the sample by folder name, calls `tickTask` is not needed here (the core already calls it) — the preview's `writeTasksFile` just stores the given text back into the sample array, so the next `listSpecs()` reflects it (19.3). `onSpecsChanged` is left out, matching `review` being left out today. The demo runner gains one more beat for Requirement 19.4: a fixed timer in `startDemo` posts nothing new (the preview simulates the quill by the host directly calling the same `specsQuill` path the real hook write would, through a small helper exported from `studioCore.ts` for tests/preview use, e.g. `simulateSpecWrite(spec, file)`).

### Webview: Book (`src/webview/ui/Book.tsx`)

Props: `{ snapshot: Snapshot; onClose: () => void }`, matching `TaskBoard`'s shape. Local state only: `selectedSpecFolder`, `selection: {kind:'task', lineIndex} | {kind:'criterion', id} | undefined`, scroll offsets for each page. On mount, if `selectedSpecFolder` is unset, it picks the featured spec (same rule as the Lectern, Decision-shared helper `featuredSpec(specs, sessions, notes)` exported from `specModel.ts` so both the Lectern and the Book use one function) (12.6).

- Header: readable name, workflow label, stage label (13.1).
- Spine list: one button per `SpecModel`, selects it (13.2, 13.3).
- Phase strip: four stations; a station for a file that exists calls `send({ type: 'file:open', path: '<folder>/<file>', line: stationLineOrUndefined })`; one that does not exist renders unlit and `disabled` (13.5, 13.6). The current stage's station gets a `current` class (13.7).
- Left page: requirements view (criteria with Lamps and EARS keywords rendered in `<span class="ears">`), or bugfix groups, or the design outline + diagram count, or the "file missing" message, chosen by `hasRequirementsSource`/`hasDesign` (14.1-14.5). `overflow-y: auto` handles 14.6.
- Right page: stepping-stone path built from the flat `SpecTask[]` by walking `parentIndex` to size each stone (milestone vs small stone), four CSS classes for done/in-progress/to-do/optional with a text label each (15.2); a requirement chip per `ref`; a `Portrait` (reusing the existing component) when a working session's note's `specTask.lineIndex` equals the stone's (15.4); empty-state text when there is no `tasks.md` (15.5); `overflow-y: auto` for 15.6.
- Selection and Red_Thread: clicking a stone sets `selection`, clicking a criterion row sets the reverse selection, clicking the same thing again or the page background clears it (16.1-16.3). Threads are drawn with an absolutely-positioned SVG overlay sized to the book, recomputed from each endpoint's `getBoundingClientRect()` on selection change, on scroll (16.4) and on spec switch (which clears the selection, since indices no longer line up). A criterion not currently scrolled into view draws its end of the curve to the nearest page edge instead of off-screen (16.8).
- Buttons shown with a selected task: "Open in tasks.md" sends `file:open` with that task's line (16.6); one "Pin to a task board" button per `Room`, sending `note:create` with `roomId`, `prompt: task.title`, `startNow: false`, `specLink: { spec, lineIndex: task.lineIndex, title: task.title }` (16.7, 16.5).
- No specs: a page with the "no specs were found" text naming `.kiro/specs/` (12.7).
- Refresh button sends `{ type: 'specs:refresh' }` (8.1).
- `specsQuill` matching the open spec draws the Quill_Plaque text and a small animated quill over the relevant page, independent of the Lectern's own copy of the same animation.

### Webview: wiring

- `App.tsx`: add `{ kind: 'book' }` to `Layer`, rank it above `board` (so opening it closes the board, matching the existing "board covers the table" pattern) and below `dossier`; `G` key (ignored with a text field focused, same guard already used for the backtick key) and the existing `onInteract` dispatch for `{kind: 'grimoire'}` both call `openLayer({ kind: 'book' })`; Esc closes it like every other layer, no new code needed beyond the `LAYER_RANK` entry (12.4 falls out of the existing stack mechanics).
- `TopBar.tsx`: `onSpecs` prop (already present, currently wired to a toast in `App.tsx`) is rewired to `() => openLayer({ kind: 'book' })` (12.2).
- `interactions.ts`: the `grimoire` case calls `ctx.openBook()` instead of `ctx.toast(...)`; `App.tsx` passes a new `openBook` into `openInteraction`'s context object, following the exact shape `openBoard`/`openDossier` already use.
- `E` at the Lectern (12.3) is already routed through `nearestInRange`/`hitTest` in `interactables.ts`, which already returns `{ kind: 'grimoire' }` for the Lectern; no change needed there.
- `TaskBoard.tsx`: the existing stub `CorkSection` for "From your specs" gets real content: up to 6 unchecked, non-optional Leaf_Tasks (`status !== 'done'` and `!optional`), from `snapshot.specs`, sorted so specs whose readable name matches the room's name come first (17.1-17.3); each row has a "Load" button that calls a new `onLoadSpecTask` callback (prop, lifted into `NoteForm`'s local state) which sets `prompt`/`title` and remembers the `specLink` to send on create (17.4); the section is omitted when the list is empty (17.5).

### Lectern drawing

`furnitureLayer.ts` draws, at `LECTERN`/`LECTERN_BLOCK`: two candle flames (10.1, reusing the existing candle-drawing helper already used elsewhere in this file); a book whose glow (a radial fill alpha) scales with `doneFraction = doneRequiredTasks / totalRequiredTasks` of the featured spec, -0 when there are no specs (10.2, 10.8); three ribbon marks, each drawn at full length when its file exists on the featured spec and as a short stub otherwise (10.3); one small stack of books per stage (`requirements`/`design`/`tasks`/`built`), stack height equal to the count of specs at that stage (10.4); a rose wax seal drawn when any `SpecModel.stale` is true (10.5, 9.6 is the Book's own header warning, this is the Lectern's). `lightSpots.ts` adds one `LightSpot` at `LECTERN` whose intensity is `doneFraction`, consumed by the existing lighting pass so no new lighting code is needed. All of this short-circuits to "closed book, unlit ribbons, no seal" when `specs.length === 0` (10.8), and draws nothing while the canvas itself draws nothing (10.7, already guaranteed by the existing hidden/game-open guard in `world.ts` that this spec does not change).

`dynamic.ts` adds `drawQuill(ctx, t)`, a small feather tracing a short stroke, called by the Lectern's draw routine only while `snapshot.specsQuill !== undefined`, alongside the existing plaque-text drawing pattern this file already uses for other labels.

## Data Models

| Name | Location | Shape |
|---|---|---|
| SpecModel, SpecTask, Criterion, RequirementEntry, BugfixGroup, DesignOutline | `src/shared/specModel.ts` | See Components above. |
| Note.specTask (Spec_Link) | `src/shared/types.ts` | `{ spec: string; lineIndex: number; title: string }` |
| Snapshot.specs | `src/shared/types.ts` | `SpecModel[]` |
| Snapshot.specsQuill | `src/shared/types.ts` | `{ spec: string; file: 'requirements' \| 'design' \| 'tasks'; until: number } \| undefined` |
| SpecSourceFiles | `src/shared/specModel.ts` | `{ folder, requirements?, isBugfix, design?, tasks?, configText? }` (raw text, read by the Adapter) |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Check-off touches only the ticked line and its now-complete parents

For all `tasks.md` texts built from `- [ ]`, `- [-]`, `- [x]` and `- [ ]*` lines, checking off one required leaf task changes only that line and the parent tasks whose required sub-tasks are now all done.

**Validates: Requirements 18.1, 18.2, 18.5, 18.6, 18.7, 18.11**

## Error Handling

| Condition | Behaviour | Requirement |
|---|---|---|
| `.kiro/specs/` does not exist | Empty `specs` list. | 1.5 |
| A spec file is over 1 MB | Treated as missing. | 1.3 |
| A spec file cannot be read | Treated as missing, other files still read. | 1.4 |
| `.config.kiro` is not valid JSON | Ignored, workflow falls back to the no-config rule. | 6.5 |
| Malformed requirements/bugfix/design/tasks text | Parser returns what it recognised, never throws. | 2.6, 3.5, 5.12, 20.2 |
| A `_Requirements:` ref names an unknown criterion | That ref is dropped, the rest kept. | 5.11 |
| `tickTask` finds no matching task | Nothing written. | 18.4 |
| The linked task is already done | Nothing written. | 18.8 |
| `writeTasksFile` fails | Toast naming the failure; sign-off itself stands. | 18.10 |
| `openSpecFile`/`file:open` target missing or unreachable | Existing `openFile` failure path (toast), unchanged. | (reuses core-state's existing handling) |

## Testing Strategy

See `.kiro/steering/testing.md`: this spec adds `tests/specModel.test.ts` and the one property test in `tests/checkoff.pbt.test.ts` (fast-check, `numRuns: 100`, seed `1126`), and nothing else.
