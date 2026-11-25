# Design Document

## Overview

Kiro crews add a named team of one to four crows. The user sends the team one task. The crew runs as ONE session in a new outdoor area, the Rookery, and its members run one after another as fresh `kiro-cli` runs. Each member's final text becomes a hand-off note for the next member.

The design follows the code that exists today:

- **The host owns the state.** All crew state lives in `StudioCore`. The extension host and the browser preview run the same core. The only host-specific part is one new optional Adapter method that starts one member run.
- **A crew run is a `Session`.** It uses the existing session model, Rule of 4 count, calling cards, approval path, baseline, diff, Undo, follow-up and sign-off. It differs by `roomId === ROOKERY_ID` (a reserved id that matches no room) and by a new optional `Session.crew` field.
- **The webview renders from snapshots.** Every Rookery animation is derived from `session.state` and `session.crew` in a snapshot. No new host-to-webview effect is needed, and the webview never changes state.
- **The language is TypeScript in strict mode.** Code samples below are TypeScript.

### Decisions

| # | Decision | Why |
|---|---|---|
| D1 | The crew session's `roomId` is the constant `ROOKERY_ID = 'rookery'`. No `Room` has that id. | `getSnapshot` already drops sessions whose `roomId` is null, so a non-null id is needed. Room-keyed webview code (`sessionsInRoom`, `RoomSlot`, `TaskBoard`) matches by `room.id` and so never sees a crew session. Rule of 4, status priority and calling cards already work on `roomId !== null`. |
| D2 | The orchestrator is a new plain module, `src/shared/crewRun.ts`. It returns a `RunnerHandle`. | It keeps the 107 KB `studioCore.ts` from growing by the sequencing logic, and the core stores it in `handles` like any runner. |
| D3 | Members launch through a `MemberLauncher`: the Adapter's `startMemberRun` for real runs, `startDemoMember` for demo runs. | The orchestrator does not know which engine runs. The browser preview needs no new Adapter code, because it has no `startMemberRun` and so always uses the demo launcher. |
| D4 | `kiroCliRunner.ts` gets a new function, `startKiroMemberRun`. The existing `startKiroCliRunner` is not refactored. | The note runner works. A second function that reuses `buildArgs`, `killTree`, `displayPath`, `createStreamParser`, `isApprovalGateInstalled` and the `running` set avoids regressions. About 70 lines of stdout buffering are duplicated on purpose. |
| D5 | The working directory follows the existing launch rule in `kiro-platform.md`: the workspace root for the whole workspace and for any room inside it, and the room folder itself for a room outside the workspace. The prompt names the Scope. | Requirement 7.1 says "the Scope folder as working directory". kiro-cli treats its cwd as the workspace, and finds agents, steering and hooks there. A room folder as cwd would hide the personas. The Scope is still the folder the crew works in, and the "Work in ..." prompt line and the baseline scope enforce it. |
| D6 | Panels stay webview layers. Opening the Crews panel sends no message. | Existing convention: the task board, Book and Ledger are layers in `App.tsx`, opened through `interactions.ts`. Requirements 11.11 and 13.2 say "Studio_Core" loosely; the Studio_Core still owns everything the panel changes (`crew:save`, `crew:retire`, `crew:send`). |
| D7 | The Rookery scene shows one featured run at a time. | The table has four seats. Other active runs stay visible in the Crews panel, the top-bar token and the lantern colour. See "Featured run". |
| D8 | Sounds come from snapshot differences, except the bell, which uses the existing `effect:bell` message. | `crewSounds.ts` is a pure function of two snapshots. The bell already has a host-sent effect, so the bell animation and its sound start together. |

## Architecture

```mermaid
flowchart LR
  subgraph Webview
    P[CrewsPanel] -- crew:save / crew:retire / crew:send --> B[bridge]
    D[Dossier] -- session:* --> B
    S[Rookery scene in World] <-- state:snapshot --- B
  end
  B --> C[StudioCore]
  C -- state:snapshot / effect:bell --> B
  C --> O[crewRun.ts orchestrator]
  O -- MemberLauncher --> H{engine}
  H -- real --> A[Adapter.startMemberRun -> kiroCliRunner.startKiroMemberRun]
  H -- demo --> M[demoRunner.startDemoMember]
  A --> K[kiro-cli process per member]
  C --> R[review host: baseline, diff, Undo]
  K -. PermissionRequest hook .-> G[hook bridge -> approval queue in core]
```

### Run flow

1. The user opens the Crews panel, picks a crew, types orders, and presses "Send the crew". The panel sends `crew:send`.
2. `StudioCore.sendCrew` validates the request, resolves the Scope, applies Rule of 4, picks the engine, creates the session (`roomId: ROOKERY_ID`, `crew: CrewRunInfo`) and starts `startCrewRun`.
3. `startCrewRun` plays the arrival states on timers, calls `prepare()` (the core's `prepareReview`, which takes the baseline), and then starts member 0.
4. Each member run reports through `MemberRunHooks`. The orchestrator turns that into `CrewHooks` calls (stage status, session state, log, touched files).
5. When a member finishes, its hand-off note is stored, the stage becomes done, and 1.6 s later the next member starts with the notes in its prompt.
6. When the last member finishes, the orchestrator writes the Crew_Report and calls `hooks.finish`. The core runs its normal `settled` path (review collection, calling card). The user reviews in the dossier and signs off.

## File layout

New files:

```text
src/shared/crew.ts              pure crew logic: roles, presets, names, drafts, hydration, prompts, notes, report
src/shared/crewRun.ts           the run orchestrator and the member-run types
src/webview/engine/rookeryGeometry.ts   Rookery coordinates, walkable rects, blockers (plain data, no DOM)
src/webview/engine/rookeryLayer.ts      ground painting (into the garden layer) and prop sprites
src/webview/engine/rookery.ts           the scene: featured run, crow actors, choreography, lights
src/webview/engine/crow.ts              the Crow_Renderer
src/webview/ui/CrewsPanel.tsx           the panel (home view, orders form)
src/webview/ui/CrewEditor.tsx           the editor form
src/webview/ui/StageLine.tsx            the Stage_Line chips (panel and dossier)
src/webview/ui/RookeryToken.tsx         the top-bar token
src/webview/ui/crowGlyph.tsx            CrowBadge: a small inline SVG crow in a role colour
src/webview/ui/crewSounds.ts            pure: which cues to play between two snapshots
src/webview/styles/crews.css            panel, token and stage-line styles
```

Changed files:

```text
src/shared/types.ts          Role, Crew, CrewScope, CrewStage, CrewRunInfo; Session.crew; Snapshot.crews
src/shared/protocol.ts       crew:save, crew:retire, crew:send; the WEBVIEW_MESSAGE_TYPES table
src/shared/studioCore.ts     state, persistence, handlers, scope, cards, handoff refusal
src/shared/demoRunner.ts     startDemoMember, DEMO_DIFFS, RISKY_PROMPT exported
src/shared/roomText.ts       agentName(session), rookeryLine(snapshot)
src/extension/kiroCliRunner.ts   startKiroMemberRun
src/extension/hostAdapter.ts     startMemberRun
src/extension/approvalGate.ts    use agentName(session) in the notification text
src/webview/engine/geometry.ts   buildNavWorld adds the Rookery walkable rects and blockers
src/webview/engine/gardenLayer.ts   export drawDeadTree; call drawRookeryGround
src/webview/engine/camera.ts     'rookery' mode
src/webview/engine/interactables.ts   'roster-board' interaction, table interactable hook
src/webview/engine/world.ts      scene hooks: update, depth list, lights, key 5, leave detection
src/webview/interactions.ts      openCrews
src/webview/ui/App.tsx           'crews' layer, bell, sounds
src/webview/ui/WorldView.tsx     handle.focusRookery / toggleRookery / rookeryBell
src/webview/ui/TopBar.tsx        RookeryToken after the four slots
src/webview/ui/RoomMenu.tsx      "Crews" item
src/webview/ui/Dossier.tsx       crew header, Stage_Line, Crew_Report, no reviewer handoff
src/webview/ui/CallingCards.tsx  Rookery kicker, card.name for approvals
src/webview/audio/sounds.ts      'caw', a fifth bell pitch
src/webview/main.tsx             import './styles/crews.css'
```

No file under `.kiro/` is written at run time, no setting is added to `package.json`, and `.vscodeignore` does not change.

## Components and Interfaces

### Shared types (`src/shared/types.ts`)

```ts
export type Role = 'scout' | 'builder' | 'tester' | 'reviewer' | 'scribe';

export type CrewScope = { kind: 'workspace' } | { kind: 'room'; path: string };

export interface CrewMember {
  name: string;          // Crow_Name, at most 18 characters, unique in the crew
  role: Role;
  persona: string;       // '' for the default agent; passed with --agent otherwise
  orders: string;        // Standing_Orders, at most 400 characters
}

export interface Crew {
  id: string;            // 'crew-<n>'
  name: string;          // at most 40 characters
  members: CrewMember[]; // 1 to 4
  scope: CrewScope;
  lastOrders: string;
  runs: number;          // completed runs
}

export type StageStatus = 'waiting' | 'working' | 'done' | 'snag' | 'skipped';

export interface CrewStage {
  name: string;
  role: Role;
  status: StageStatus;
  note: string;          // the Hand_Off_Note; '' until the member finishes
}

/** Set on the one Session that stands for a crew run. */
export interface CrewRunInfo {
  crewId: string;
  crewName: string;
  /** "the whole workspace", "docs/", or the absolute folder of an outside room. */
  scopeLabel: string;
  /** The id of the room the Scope names, or null for the whole workspace. Used by the Undo warning. */
  scopeRoomId: string | null;
  stages: CrewStage[];
  /** Index of the stage at work, or -1 while none is. */
  current: number;
  /** The Crew_Report. '' until the run finishes. */
  report: string;
  startedAt: number;
}
```

`Session` gains `crew?: CrewRunInfo`. `Snapshot` gains `crews: Crew[]`. `Session.runner` is `'kiro-cli'` for a real run (so `sessionFor` in the core maps the hook bridge's `own` id to it) and `'demo'` for a demo run.

### Crew logic (`src/shared/crew.ts`)

Plain TypeScript, no `vscode`, no DOM, no node imports.

```ts
export const ROOKERY_ID = 'rookery';
export const MAX_CREWS = 12;
export const MAX_MEMBERS = 4;
export const CREW_NAME_MAX = 40;
export const CROW_NAME_MAX = 18;
export const STANDING_ORDERS_MAX = 400;
export const ORDERS_MAX = 4000;        // keeps the prompt well under the Windows command-line limit
export const HANDOFF_MAX = 1200;

export const ROLES: readonly Role[] = ['scout', 'builder', 'tester', 'reviewer', 'scribe'];

export interface RoleInfo { label: string; colour: string; blurb: string; working: string; brief: string }
export const ROLE_INFO: Record<Role, RoleInfo>;        // colours, blurbs, working lines and briefs of Requirement 1, word for word

export interface Preset { id: string; label: string; roles: readonly Role[] }
export const PRESETS: readonly Preset[];               // the four of Requirement 3.1

export const CROW_NAMES: readonly string[];            // the sixteen of Requirement 2.6

export interface CrewDraft {
  id?: string;                                          // set when editing
  name: string;
  scope: CrewScope;
  members: Array<{ name: string; role: Role; persona: string; orders: string }>;
}

export function pickCrowName(crewName: string, position: number, taken: ReadonlySet<string>): string;
export function normaliseDraft(draft: CrewDraft): CrewDraft;
export function validateDraft(draft: CrewDraft, ctx: { crewCount: number; isNew: boolean }): string | undefined;
export function crewFromDraft(draft: CrewDraft, id: string, previous?: Crew): Crew;
export function presetMembers(preset: Preset, crewName: string): CrewDraft['members'];
export const STARTER_CREW: Omit<Crew, 'id'>;           // "The Night Shift"
export function hydrateCrews(saved: unknown): Crew[] | undefined;

export function memberPrompt(a: {
  crew: Crew; index: number; orders: string; scopeText: string; notes: readonly string[];
}): string;
export function handOffNote(finalText: string): string;
export function runSummary(stages: readonly CrewStage[], crewName: string): string;
export function buildCrewReport(stages: readonly CrewStage[]): string;
export function taskTitle(orders: string): string;     // one line, at most 60 characters, for cards and messages
```

Behaviour:

- **Names.** `pickCrowName` seeds a small LCG from the crew name and the position (using `mulberry32` from `characterGen.ts`), and walks the sixteen names from that start until one is not in `taken`. A crew has at most four members, so a free name always exists. `normaliseDraft` fills empty names in member order and renames duplicates the same way.
- **Normalise.** Trims the crew name, each Crow_Name and each Standing_Orders and cuts them to their limits. It also strips control characters from names and personas, because both go into a prompt or an argument.
- **Validate.** Returns `"A crew needs a name and at least one member."` when the trimmed name is empty or there is no member. Returns `"The Rookery holds 12 crews. Retire one before defining another."` when `isNew` and `crewCount >= 12`. The panel calls it to show the message inline. The core calls it again and throws a `UserError` with the same text.
- **Hydrate.** For each saved crew, keep only the fields named in the defaults and use a saved value only when it has the default's kind (the same rule as `mergeDefaults` in the core). Drop a member with an unknown role. Drop a crew with no valid member, an empty name or a repeated id. Accept at most 12 crews and 4 members each. A scope that is not `{kind:'workspace'}` or `{kind:'room', path}` with an absolute path becomes the whole workspace. `runs` must be a whole number from 0.
- **Prompt.** `memberPrompt` builds the lines of Requirement 7.4 in order, as blocks separated by a blank line: the identity line, the crew order line, the task, the part (the role brief), the standing orders (only when non-empty), the `Work in <scopeText>.` line, the hand-off notes (only when `index > 0`, each under `--- <name> (<role>) ---`), and the closing line of 7.5 or 7.6. Role names in prompt text are lower case. Names are single-line.
- **Hand-off note.** `handOffNote` collapses runs of blank lines to one, trims, and keeps the last 1200 characters. An empty result becomes `"(no hand-off note)"`.
- **Report.** `buildCrewReport` writes, for each stage in member order, `## <name> (<role>)` and the note, or `(skipped)`, `(hit a snag)` or `(waiting)` when it has none.
- **Summary.** `runSummary` returns `"<crew> finished: N of M crows done."`.

### Orchestrator (`src/shared/crewRun.ts`)

```ts
import type { RunnerHandle, RunnerHooks } from './studioCore';   // type-only: no runtime cycle
import type { ToolKind } from './status';

export const STAGE_GAP_MS = 1600;

export type CrewRunScope =
  | { kind: 'workspace' }
  | { kind: 'folder'; path: string; inWorkspace: boolean };

export interface MemberRunRequest {
  sessionId: string;            // becomes KIRO_FAMILIARS_SESSION, so approval hooks reach the crew session
  scope: CrewRunScope;
  prompt: string;
  persona: string;
  resumeId?: string;            // set only for a follow-up
  member: { name: string; role: Role; index: number; of: number };
  orders: string;               // the demo launcher reads the risky words from it
}

export interface MemberRunHooks {
  activity(kind: ToolKind, line: string): void;
  log(line: string): void;
  touch(file: string): void;
  context(percent: number): void;
  askApproval(command: string): void;                // demo runs only; real runs use the hook bridge
  finished(result: { finalText: string; kiroSessionId?: string }): void;
  failed(message: string): void;
}

export interface MemberRunHandle { answer?(allow: boolean): void; cancel(): void }
export type MemberLauncher = (req: MemberRunRequest, hooks: MemberRunHooks) => MemberRunHandle;

/** RunnerHooks plus the crew parts. The core builds it from hooksFor and changeSession. */
export interface CrewHooks extends RunnerHooks {
  stage(index: number, status: StageStatus, note?: string): void;
  current(index: number): void;
  report(text: string): void;
  completed(): void;                                 // the core adds 1 to the crew's runs and saves
}

export interface CrewRunArgs {
  sessionId: string;
  crew: Crew;                                        // a copy taken at send time, so Retire cannot change the run
  orders: string;
  scope: CrewRunScope;
  scopeText: string;
  demo: boolean;
  hooks: CrewHooks;
  launch: MemberLauncher;
  prepare: () => Promise<void>;                      // the core's prepareReview: takes the baseline
  setTimer: Adapter['setTimer'];
  refuse: (message: string) => never;                // throws the core's UserError; avoids a runtime import cycle
}

export function startCrewRun(args: CrewRunArgs): RunnerHandle;
```

`startCrewRun` keeps these locals: `index`, `notes: string[]`, `member: MemberRunHandle | undefined`, `lastKiroId`, `ended`, `running`, and one `cancelTimer`.

**Arrival.** It plays the same five states as `kiroCliRunner.ts`: `spawning` at 0 ms, `hood-reveal` at 500, `walking-to-board` at 1000, `picking-up-note` at 1500 and `walking-to-desk` at 2000. These are the states the Rookery scene maps to the ghost, the fold into crows, the flight to the board, the note pick-up and the landing on the table. Stage 0 starts at 2400 ms or when `prepare()` resolves, whichever is later.

**Start of member i.**

```ts
function startMember(i: number): void {
  index = i;
  running = true;
  hooks.current(i);
  hooks.stage(i, 'working');
  hooks.setState('thinking', activityLine(i));            // "<name>: surveying the code"
  hooks.log(`${name(i)} (${role(i)}) starts.`);
  member = launch(requestFor(i), memberHooks(i));
}
```

`activityLine(i)` is `${name}: ${ROLE_INFO[role].working}`. While the stage works, `activity(kind, line)` calls `hooks.setState(kind, activityLine(i))` so the session state follows the tool kind and the status line stays the Role's working line (8.4). The tool line goes to the log as `${name}: ${line}`, once per distinct line.

**Member finished (not last).** Store `notes[i] = handOffNote(finalText)` and `lastKiroId`. Call `hooks.stage(i, 'done', note)` and `hooks.setState('thinking', "<name> hands the note to <next>")`. Then `cancelTimer = setTimer(() => startMember(i + 1), STAGE_GAP_MS)`. The session never leaves a still-working state in the gap, so Rule of 4 does not free the seat and no queued note takes it.

**Last member finished.** `ended = true`, `hooks.report(buildCrewReport(stages))`, `hooks.completed()`. For a demo run, `hooks.diff` is called for each entry of `demoDiffs(roles)` first. Then `hooks.finish(runSummary(...))`.

**Member failed.** `ended = true`. Log the message. `hooks.stage(i, 'snag')`, then `hooks.stage(j, 'skipped')` for every later stage. Then `hooks.fail('<name> (<role>) hit a snag on "<taskTitle(orders)>"')`.

**Handle.**

- `answer(allow)` forwards to `member?.answer?.(allow)`. Only demo runs have it. Real approvals go through the core's approval queue.
- `cancel()` is idempotent. If `ended`, it does nothing. Otherwise it sets `ended`, clears the timer, calls `member?.cancel()`, sets the current stage to skipped when it is still working, and sets every waiting stage to skipped.
- `followUp(text)` exists only when `!demo`. It throws through `refuse` when a member is running or the run has not ended (`"The crew is still working. Send the follow-up when it is done."`), or when `lastKiroId` is undefined (`"The crew has no session to resume yet."`). Otherwise it calls `prepare()` (a new baseline, as for any follow-up), then starts the last member again with `resumeId: lastKiroId`, that member's persona and `prompt: text`. The last stage goes back to `working`. On success it returns to `done` with the new note and calls `hooks.finish` again. On failure it becomes `snag` and `hooks.fail` runs.

### Demo members (`src/shared/demoRunner.ts`)

`startDemo` is not changed, except that `RISKY_PROMPT` is exported.

```ts
export const DEMO_NOTES: Record<Role, string>;       // the five openings of Requirement 10.2, each a short paragraph
export const DEMO_DIFFS: Record<Role, readonly DemoFile[]>;
export function demoDiffs(roles: readonly Role[]): DemoFile[];
export function startDemoMember(req: MemberRunRequest, hooks: MemberRunHooks, ctx: { setTimer: Adapter['setTimer'] }): MemberRunHandle;
```

- **Timeline of one member (7 s).** At 0 s: `activity('thinking', ...)`. At 1.5 s: the role's tool kind (scout `reading`, builder `editing`, tester `running-command`, reviewer `reading`, scribe `editing`). At 3.5 s: the role's `touch` calls and a log line. At 5 s: a second log line. At 7 s: `finished({ finalText: DEMO_NOTES[role] })`, with no `kiroSessionId`.
- **Approval.** When `req.member.index === 0` and `RISKY_PROMPT.test(req.orders)`, the 3.5 s beat calls `hooks.askApproval('npm test')` and waits. `answer(true)` runs the rest of the timeline. `answer(false)` logs `Skipped npm test` and runs it too, as the existing demo does.
- **Diffs.** Scout has none (its brief says not to edit). Builder `src/lantern.ts +18 −4`. Tester `tests/lantern.test.ts +31 −0`. Reviewer `src/lantern.ts +3 −1`. Scribe `README.md +9 −2`. `demoDiffs` sums the counts of a repeated path. When the sum is empty (a scout-only crew), it returns `docs/notes.md +7 −0` so a demo run always reports a change.

### Protocol (`src/shared/protocol.ts`)

New `WebviewToHost` members:

```ts
  /** Defines a crew, or edits the one named by draft.id. The core normalises and validates the draft. */
  | { type: 'crew:save'; draft: CrewDraft }
  /** Removes a crew. A run in progress finishes. */
  | { type: 'crew:retire'; crewId: string }
  /** Sends one task to a crew. */
  | { type: 'crew:send'; crewId: string; orders: string; engine?: Engine; overdrive?: boolean }
```

The three types are added to `WEBVIEW_MESSAGE_TYPES`, which the `Record` forces. There is no new `HostToWebview` member. Existing messages cover the rest: `session:stop` (stop), `session:followup` (resume the last member), `session:signoff`, `review:diff`, `review:undo`, `approval:answer`, `notification:dismiss`, and `effect:bell` with `roomId: 'rookery'`.

### Core changes (`src/shared/studioCore.ts`)

**State and persistence.**

```ts
KEYS.crews = 'kiroFamiliars.v1.crews';
private crews: Crew[] = [];
private crewIdCount = 0;
/** Session id -> the ReviewScope of a crew run, so scopeOf and the host see the Scope, not a room. */
private readonly crewScopes = new Map<string, ReviewScope>();
```

`loadSaved` reads `KEYS.crews`. The saved shape is `{ seeded: true, crews: Crew[] }`. When the value is missing or `hydrateCrews` returns `undefined`, the core creates the starter crew "The Night Shift" (Corvin scout, Morrow builder, Vesper reviewer, whole workspace) and saves it. A saved empty list with `seeded: true` stays empty, so retiring every crew does not bring the starter back. `crewIdCount` starts after the highest `crew-<n>` in the loaded list. `getSnapshot` adds `crews: this.crews`. `saveCrews()` writes `{ seeded: true, crews }`.

**Handlers (in `dispatch`).**

```ts
case 'crew:save':   this.saveCrew(message.draft); return;
case 'crew:retire': this.retireCrew(message.crewId); return;
case 'crew:send':   this.sendCrew(message); return;
```

- `saveCrew(draft)`: check `isCrewDraft` (shape, kinds, array length), run `normaliseDraft`, then `validateDraft` with `{ crewCount: this.crews.length, isNew: draft.id === undefined }`. An edit replaces the crew with that id and keeps `id`, `lastOrders` and `runs`. A new crew gets `crew-<n>`. Then `saveCrews()`. The handler returns, and `handle()` posts the snapshot (4.4).
- `retireCrew(id)`: throws `UserError('That crew is gone.')` for an unknown id, otherwise removes it and saves. A running session holds its own copy, so it finishes (13.7).
- `sendCrew(m)`: see the next section.

**`sendCrew`.** In order, each step throwing a `UserError` before any state changes:

1. Find the crew, or `That crew is gone.`.
2. `orders = m.orders.trim()`. Empty gives `Tell <crew> what to do first.` More than `ORDERS_MAX` characters gives a message that names the limit.
3. Resolve the Scope.
   - Whole workspace needs `this.rootPath !== ''`. Its `CrewRunScope` is `{kind:'workspace'}`, its `ReviewScope` is `{ folder: '', otherFolders: [] }`, `scopeLabel` is `the whole workspace` and `scopeRoomId` is null.
   - A room scope is resolved with `roomAtPath(this.rooms, path)`. The room must exist and not be `missing`. The (root) room counts as the whole workspace. A room inside the workspace gives `{kind:'folder', path, inWorkspace:true}`, `ReviewScope { folder: room.folder, otherFolders: [] }` and `scopeLabel` `<room.folder>/`. An outside room gives `inWorkspace:false`, `ReviewScope { root: room.path, folder: '', otherFolders: [] }` and `scopeLabel` the absolute path.
   - A Scope that cannot be resolved throws `The folder for <crew> is not available. Edit the crew and pick another Scope.` (6.6).
4. Rule of 4, with the same count as `startNote`: sessions with `roomId !== null` that are still working. If `working + 1 > maxFocusSlots` and `m.overdrive !== true`, throw `The studio is full. Send again with overdrive to start this crew now.` There is no queue for crews; the panel offers the overdrive option (13.8).
5. Engine. `m.engine === 'demo'`, or `kiro-cli` requested while `!this.kiroCli.available` or the Adapter has no `startMemberRun`, gives a demo run. In the second case the core toasts `Kiro CLI is not ready (<note>), so <crew> runs as a demo.` (6.4).
6. Create the session: `createSession(ROOKERY_ID, orders, demo ? 'demo' : 'kiro-cli')`, then set `session.crew` with every stage `waiting`, `current: -1`, the label and `startedAt: now`. Store the `ReviewScope` in `crewScopes`.
7. Build `startCrewRun` arguments with a copy of the crew (`structuredClone`) and `launch`:

```ts
const launch: MemberLauncher = demo
  ? (req, h) => startDemoMember(req, h, { setTimer: (fn, ms) => this.adapter.setTimer(fn, ms) })
  : (req, h) => this.adapter.startMemberRun!(req, h);
```

   If `startCrewRun` throws, remove the session and its `crewScopes` entry and rethrow.
8. `this.handles.set(session.id, handle)`. Set `crew.lastOrders = orders` and `saveCrews()` (6.3). A crew run does not touch `demoCount`.

**`crewHooksFor(sessionId)`** spreads `this.hooksFor(sessionId)` and adds:

```ts
stage:   (i, status, note) => change((s) => { const st = s.crew?.stages[i]; if (st) { st.status = status; if (note !== undefined) st.note = note; } }),
current: (i) => change((s) => { if (s.crew) s.crew.current = i; }),
report:  (text) => change((s) => { if (s.crew) s.crew.report = text; }),
completed: () => { const crew = this.crews.find((c) => c.id === crewId); if (crew) { crew.runs += 1; this.saveCrews(); } },
```

`change` is `changeSession`, so each call posts a snapshot (16.7).

**Other changes in the core.**

- `scopeOf(session)` returns `this.crewScopes.get(session.id)` first. `removeSession` deletes that entry.
- `addNotification` for a session with `crew`: `name` is the working crow's name (`stages[current]?.name`, else the crew name). The done text is `<crew> finished "<title>"`, the error text is `<name> (<role>) hit a snag on "<title>"` (the same text the orchestrator passes to `fail`), and the approval text keeps `<name> asks to <action>`. `title` is `taskTitle(session.task)`. `generateCharacter` is not used for crew sessions.
- `startHandoff(session)` refuses a crew session (`A crew has its own reviewers.`), with no change for other sessions.
- `markOtherChanged` treats two sessions as sharing a scope when their `roomId` matches or either is a whole-workspace crew run (`crew.scopeRoomId === null`). The Undo warning then covers a crew's workspace-wide baseline.
- Sign-off needs no change. `signOffSession` finds no note and calls `completeSession(session, undefined)`, which records the return-to-code time, `recordCompleted(ROOKERY_ID)` (counts toward today), plays the `celebrating` and `departing` states, and removes the session.
- `status.ts` is not changed. A crew session in `waiting-approval`, `done`, `error-recovery`, `spawning` or a working state gives the same room status as any session (16.8).

### Host (`src/extension`)

**`kiroCliRunner.ts` adds `startKiroMemberRun`.**

```ts
export interface MemberRunOptions {
  cliPath: string;
  cwd: string;
  trustAllTools: boolean;
  notify(text: string): void;
}
export function startKiroMemberRun(req: MemberRunRequest, hooks: MemberRunHooks, options: MemberRunOptions): MemberRunHandle;
```

It spawns `kiro-cli` with `buildArgs({ trustAllTools, mode: 'default', persona: req.persona, resumeId: req.resumeId, prompt: req.prompt })`. That is `chat --v3 --output-format stream-json --trust-workspace [--trust-all-tools] [--agent <name>] [--resume-id <id>] -- <prompt>` (7.1, 7.2, 7.3). The prompt is one argument after `--`, with no shell, so orders text cannot become a flag or a command.

- Environment: `process.env` plus `KIRO_FAMILIARS_SESSION: req.sessionId` and `KIRO_FAMILIARS_TRUST_ALL`, as the note runner does. The PermissionRequest hook then finds the crew session through `own`, and the core's approval queue raises the rose lantern (10.5, 10.6).
- Spawn options: `stdio: ['ignore','pipe','pipe']`, `windowsHide: true`, `detached` on non-Windows. The process joins the existing `running` set, so `stopAllKiroRunners` ends it.
- stdout lines go through `createStreamParser`. `session` stores the kiro session id. `text` accumulates the answer. `tool` maps to `hooks.activity(kind, toolStatusLine(...))` and `hooks.log`, and a completed editing tool calls `hooks.touch(displayPath(cwd, file))`. `context` calls `hooks.context`. `error` logs `Kiro CLI: <message>`.
- `finished` with success calls `hooks.finished({ finalText: event.finalText || answer, kiroSessionId })`. A failed finish, a spawn error, or a non-zero exit with no finish calls `hooks.failed(message)` with the same messages as the note runner. Exactly one of the two is called per process. A process that lingers after the end is killed after 10 s with `killTree`.
- `cancel()` marks the run stopped and calls `killTree`. A stopped run reports nothing more.
- When `req.member.index === 0` and `!trustAllTools` and the approval gate is not installed, it calls `options.notify` once with the existing warning text.

**`hostAdapter.ts` adds `startMemberRun(req, hooks)`.** It calls `requireTrust('launch kiro-cli')`, reads `readConfig()`, picks `cwd` (the workspace root for `{kind:'workspace'}` and `inWorkspace` folders, `path.resolve(path)` for an outside folder), and calls `startKiroMemberRun`. `notify` posts an `effect:toast` through `panelPost`.

**Adapter (`studioCore.ts`).** One optional member:

```ts
/** Starts one kiro-cli run for a crew member. Hosts without kiro-cli leave it out, and crews then run as demos. */
startMemberRun?(req: MemberRunRequest, hooks: MemberRunHooks): MemberRunHandle;
```

**Browser preview and Pages.** `browserHost.ts` does not change. It has no `startMemberRun` and no `review` host, so every crew run is a demo run with the pretend review. The starter crew comes from the core's load path, so the Pages demo has "The Night Shift" (15.1 to 15.3).

### Rookery geometry and navigation (`src/webview/engine/rookeryGeometry.ts`)

All numbers are world units in the 1400 × 860 world. The Rookery is on the west lawn, between the front hedge row and the bottom hedge row, west of the path hedges. The lawn there is free in `gardenLayer.ts`: nothing but grass is drawn in it.

**What the Rookery must avoid, from the existing code.**

| Existing thing | Extent | Rookery clearance |
|---|---|---|
| House and wings (`HOUSE_RECT`) | y up to 590 | Floor starts at y 632 (42) |
| Front hedge row (bushes at y 604, r 15, x 96 to 470, drawn to about y 620 and x 491) | y 589 to 620 | Floor starts at y 632 (12). The lane enters at x 520 to 580, east of x 491 |
| Path hedge column (x 596 ± 15, y 620 to 790) | x from 581 | Floor and lane end at x 580 |
| Gravel path (x 640 to 760) and pumpkins (x 636, 764) | x from 636 | 56 or more |
| Bottom hedge row (y 770, r 17, drawn from about y 750) | y from 750 | Floor ends at y 740 (10) |
| Lamp posts at (140, 801) and (380, 801), head top at y 747 | x 134 to 146 | Floor starts at x 150, ends at y 740 |
| Fence (y 815, rails from y 793) | y from 793 | 53 or more |
| Left pines (x 32 to 44, radius about 28) | x up to 72 | Floor starts at x 150 |

**Nav rects (added to `buildNavWorld`).**

```ts
export const ROOKERY_FLOOR: Rect = { x: 150, y: 632, w: 430, h: 108 };   // x 150..580, y 632..740
export const ROOKERY_LANE:  Rect = { x: 520, y: 560, w: 60,  h: 86  };   // x 520..580, y 560..646
```

`ROOKERY_LANE` overlaps the existing foreyard walkable rect (`{x:560,y:500,w:280,h:90}`) in x 560 to 580, y 560 to 590, and overlaps `ROOKERY_FLOOR` in y 632 to 646. A walker therefore goes from the atrium through the front door strip (`{640,470,120,40}`), across the foreyard rect, down the lane (a worn flagstone strip painted from the foreyard's south-west corner to the lawn) and onto the lawn. The lane is 60 wide, so at least four 8-unit nav cells (with the 4-unit clearance and the 7 × 4 foot box) stay open across it.

**Props.** Each prop has a position, a blocker where the requirements ask for one (11.12) or where it is a solid post, and a sprite sort `y`.

| Prop | Position (world) | Blocker rect | Sort y |
|---|---|---|---|
| Gnarled dead tree, scale 1.15 (the existing `drawDeadTree`) | base (190, 724) | `{x:182, y:712, w:16, h:14}` | 724 |
| Perch branches P0 to P3 (crow feet) | (156,657) (168,643) (211,641) (229,664) | none | crow y |
| Crow nest, in the fork at the trunk's upper limb | (195, 658), radius 9 | none | with tree |
| Round stone council table, top ellipse rx 32 ry 13, drum to y 709 | centre (330, 688) | `{x:298, y:675, w:64, h:34}` | 680 |
| Four perch-stools (drawn with the table, not blockers) | (300,708) (318,714) (342,714) (360,708), radius 6 | none | with table |
| Table seats T0 to T3 (crow feet on the table top) | (302,689) (319,694) (341,694) (358,689) | none | crow y |
| Bell on a post | post base (262, 708), bell hangs at (266, 678), cap perch (262, 668) | `{x:258, y:701, w:8, h:7}` | 708 |
| Lantern pole A, glass centre 44 above the base | base (236, 712) | `{x:232, y:706, w:8, h:7}` | 712 |
| Lantern pole B | base (400, 712) | `{x:396, y:706, w:8, h:7}` | 712 |
| Roster_Board (slate plate 40 × 28 on a wooden post) | plate `{x:420, y:640, w:40, h:28}`, post base (440, 676) | `{x:435, y:670, w:10, h:8}` | 676 |
| Idle candle by the board | (466, 676) | none | with board |
| Council ring (flagstones, ground only) | centre (330, 694), rx 74, ry 30 | none | ground |
| Feathers and pebbles (ground decals, seed 1131, rejected inside any blocker) | about 7 and 12 | none | ground |
| Ghost roost point G | (164, 704) | none | ghost y |
| Lookout crows on tombstones | (566,80) arch, (706,78) slab, (760,94) arch | none | their y |

`ROOKERY_BLOCKERS` is the list of the blocker rects above. `ROOKERY_AREA = { x:130, y:556, w:470, h:196 }` is used to detect the player leaving. `ROOKERY_VIEW = { x:136, y:572, w:458, h:180 }` is what the camera frames; it adds sky above the tree and the lane's lower part.

**Reachability.** The walkable lanes on the lawn after the blockers are:

- North lane, y 632 to 675 above the table (cells at y 644, 652 and 660 are open between the lawn edge and the tree, board post and bell post).
- Middle band, y 675 to 709, east of the table (x 362 to 580), including the Roster_Board stand at (440, 690).
- South lane, y 709 to 740 (cells at y 724), from x 205 to 580. It passes the table's south side, where the table stand at (330, 724) is.
- West pocket, x 150 to 175, reachable by the north lane.

Every interactable stand point (board stand (440, 690), table stand (330, 724)) lies on one of those lanes, and the lanes join the lane at x 520 to 580. The tree blocker closes the south lane at x 175 to 205 and nothing else; the west pocket stays reachable from the north lane. No requirement needs a walk through the stools, the bell or the poles. `NavGrid` is built once from `buildNavWorld()`, so the new rects need no other change in `nav.ts`.

**Interactables (`interactables.ts`).**

```ts
| { kind: 'roster-board' }
```

`staticInteractables` adds the Roster_Board: label `Roster board`, `at` (440, 654), `stand` (440, 690), `anchor` (440, 634), `hit` `{x:418, y:638, w:44, h:40}`. The scene adds a second, dynamic interactable while a featured run exists: the table, with `target: { kind: 'agent', sessionId, name: crewName }`, `stand` (330, 724), so a click or [E] opens that crew's dossier. `openInteraction` handles `roster-board` by calling `ctx.openCrews()` (11.11).

**Camera, keys and Esc.**

- `CameraMode` gains `'rookery'`. `Camera.focusRookery()` sets it. `update` fits `ROOKERY_VIEW` with `ROOM_PADDING`.
- `World.onKeyDown`: key `5` calls `camera.focusRookery()` (11.7). The hint line in `WorldView` becomes "1-5 rooms".
- `World.back()` also leaves `'rookery'` for the overview, so Esc with no layer open returns to the overview (11.9). `isFocused()` includes it.
- `endFocusWhenPlayerLeaves` gets a second branch for `'rookery'`. Once the player has stood inside `ROOKERY_AREA`, leaving it calls `camera.overview()` (11.9, "walks away").
- `WorldHandle` adds `focusRookery()`, `toggleRookery()` and `rookeryBell()`. `visit(sessionId)` also handles a crew session: it frames the Rookery and walks to the table stand.

### Crow renderer (`src/webview/engine/crow.ts`)

The renderer is procedural: it draws with the given `ctx` and keeps no canvas. The only offscreen canvas it touches is the shared glow sprite from `drawGlow`, which `disposeDynamic()` already frees.

```ts
export type CrowPose = 'idle' | 'peck' | 'read' | 'pull' | 'write' | 'caw' | 'fly' | 'note' | 'lantern';
export type CrowCarry = 'none' | 'note' | 'lantern-green' | 'lantern-rose' | 'lantern-ember';

export interface CrowLook {
  collar: string;            // the Role colour; '#8ec8ff' etc.
  monocle: boolean;          // reviewer
  quill: boolean;            // scribe
  sheen: number;             // 0..1, from a hash of the crow's name, so crows differ a little
}

export interface CrowState {
  facing: 'east' | 'west';
  pose: CrowPose;
  carry: CrowCarry;
  time: number;              // seconds; drives bobs and wing beats
  blink: boolean;
  still: boolean;            // reduced motion: no bob, no wing beat
}

/** Feet at (0, 0), facing east. West flips the context. About 14 wide and 14 tall. */
export function drawCrow(ctx: Ctx, look: CrowLook, s: CrowState): void;
export function drawPaperNote(ctx: Ctx, from: Vec, to: Vec, p: number): void;
export function drawGhostCrowSparkle(ctx: Ctx, at: Vec, t: number): void;   // optional: a sparkle ring for the fold
```

**Look (12.1).** Ink outline `#150f13` at 1.3 px. Body: an ellipse (rx 5.5, ry 4) filled blue-black `#1b1830`, with a violet sheen arc `#4a3f78` on the back whose alpha follows `sheen`. Head: a circle r 3.2 at (5, -12). Beak: a small triangle `#2a2140` with an ink edge. Eye: ghost lavender `#d9ccff`, r 1, with a dark pupil, shut for the blink. Tail: a short wedge. Legs: two ink lines to the feet. Collar: a 2.2 px band across the neck in `look.collar`. Monocle: a brass ring (`#c9a04a`) around the eye with a short chain. Quill: a pale feather tucked behind the head, the tip a second colour.

**Poses (12.2).** All motion is driven by `time` and is a pure function of `CrowState`.

| Pose | Motion |
|---|---|
| `idle` | Head bob (1.4 Hz, ±1 px); a blink every few seconds. |
| `peck` | The head dips to the table and rises, about 3 Hz, with the beak touching a small block on the table (Builder). |
| `read` | The head lowers over a small unrolled scroll under the feet, with a slow side-to-side scan (Scout, Reviewer). |
| `pull` | The crow leans back with the beak on a cord tied to a small brass lever on the table, and the lever tilts (Tester). |
| `write` | The quill in the beak drags in a short line across a parchment strip (Scribe). |
| `caw` | The beak opens, the head tips back, the chest swells. Used at sign-off. |
| `fly` | The wings open and beat at 9 Hz (folded under `still`), the legs tuck, the body tilts along the flight direction. |
| `note` | The crow holds a folded paper in the beak (`carry: 'note'` draws it). |
| `lantern` | The crow holds a small lantern from the beak, the glass in `#86e3b4` (done), `#ff8da2` (approval) or `#e5533d` (error ember). The glow comes from `drawGlow` with the pulse used by the familiars' lanterns. |

`ROLE_POSE` maps Scout and Reviewer to `read`, Builder to `peck`, Tester to `pull` and Scribe to `write`.

### Rookery scene (`src/webview/engine/rookery.ts`)

`RookeryScene` is owned by `World`. It is plain TypeScript apart from the draw calls. `World` calls:

```ts
rookery.sync(snapshot: Snapshot, reduced: boolean): void      // from setSnapshot
rookery.update(dt: number, particles: Particles): void        // from update()
rookery.drawables(list: Drawable[]): void                     // from addMovingDrawables / buildStaticDrawables
rookery.gatherLights(pool: LightPool, still: boolean): void   // from gatherLights
rookery.ringBell(): void                                      // from the effect:bell handler
rookery.interactables(): Interactable[]                       // from allInteractables
rookery.dispose(): void                                       // from dispose
```

**Featured run.** Several crew sessions can be active. The scene picks one with `pickFeatured(sessions)`: the crew session in `waiting-approval` if any, else the newest still-working one, else the newest `done` or `error-recovery` one. `startedAt` orders them, with the session id as the tie-break. When the pick changes, the old run's crows fly off (0.6 s fade) and the new run's crows are built from the new run's current phase, with no replayed arrival. Other runs stay in the panel, the token and the lantern colour (status priority, which counts every Rookery session).

**Crow actors.**

```ts
interface CrowActor {
  index: number;                 // member index; also the seat and perch index
  name: string; role: Role;
  look: CrowLook;
  pos: Vec;
  place: 'roost' | 'perch' | 'board' | 'table' | 'bell' | 'sky' | 'hidden';
  flight: { from: Vec; to: Vec; t: number; dur: number; arc: number; then: () => void } | null;
  pose: CrowPose; carry: CrowCarry;
  facing: 'east' | 'west';
  clock: number; fade: number;
}
```

A move is a flight when the distance is above 40 units (duration `max(0.5, distance / 120)` seconds, an arc 14 to 26 units high, an eased progress, pose `fly`) and a hop otherwise (0.35 s, a 6 unit arc). Landing sets the final pose. A crow touches no nav grid and is in no collision list (12.12): `World.collectBodies` does not include crows.

**Targets.** The scene computes each crow's target from the snapshot and moves the crow when its target differs from its current place. `target(stage, state)` is a pure function:

| Session state | Crow 0 | Crows 1 and up |
|---|---|---|
| `spawning` | hidden; a ghost sheet at G | hidden |
| `hood-reveal` | appears at G with sparkles, hops to P0 | appear at G, hop to P1 to P3 |
| `walking-to-board` | flies P0 to the board top (440, 637) | on perch, idle |
| `picking-up-note` | on the board, `note` carried | on perch, idle |
| `walking-to-desk` | flies to T0, lands, the note drops | on perch, idle |
| working states and `waiting-approval` | stage `done`: on table seat, idle. Stage `working`: on table seat in its `ROLE_POSE`. Stage `waiting`: on perch, idle. In `waiting-approval` the working crow also holds `lantern-rose`. | same rule per crow |
| `done`, `in-review` | all on table seats, idle; crow 0 holds `lantern-green` | |
| `error-recovery` | the crow of the `snag` stage holds `lantern-ember` on its seat; done crows idle on seats; `skipped` crows idle on perches | |
| `celebrating` | all on table seats in `caw`, for the 1.6 s the core allows | |
| `departing`, session removed | all fly to the sky point (120, 540) and fade over 1.2 s, then are freed | |

The first snapshot a scene sees places crows at their targets with no flight, so reloading the webview does not replay arrivals.

**Hand-off (12.6).** When the scene sees stage i change to `done` and stage i + 1 exist and be `waiting`, it starts a paper note flight from crow i's seat to crow i + 1's perch (1.2 s, `drawPaperNote`, a sparkle trail). When stage i + 1 later becomes `working` (1.6 s after, by the orchestrator's gap), crow i + 1 hops down to its seat. The two events are separated by the gap, so the note has landed before the hop.

**Bell (12.7).** `ringBell()` is called by `App` on `effect:bell` with `roomId === ROOKERY_ID` (a done, error or approval card, or a later approval in the queue). The bell-ringer is the first crow that is not the working crow (a done crow on a seat, else a waiting crow), or the working crow itself when the crew has one member. It flies to the post cap (262, 668), holds `caw` for 2.4 s while the bell swings (angle `0.5 · e^(-1.4t) · sin(9t)`, a still bell under reduced motion), and flies back. A second ring while one runs restarts the swing and does not start a second flight.

**Lookouts (12.10, 12.11).** Three static crows stand at the lookout points. Their idle is a slow head turn and a blink. Under reduced motion they are drawn still. They need no state.

**Reduced motion.** Flights become a 0.2 s fade to the new place, with no arc and no wing beat. Sparkles and the bell swing are skipped. Idle bobs stop. Lookouts are still.

**Lights.** `gatherLights` adds, for a lit status, a 90-unit light at the glass of each of poles A and B in the status colour (with the approval pulse used for plaques), and a 60-unit light for each carried lantern in its own colour. With no active run it adds a 50-unit amber light at the candle. It uses `LightPool.add` with the pool's reuse, so nothing is allocated per frame.

**Drawing.** The scene pushes onto the shared depth list: the tree (sort 724), the table with its stools (680), the bell post and bell (708), the two poles with their glass (712), the Roster_Board with its candle (676), each crow (its feet y, or 745 while flying so it passes over the props), the ghost at G while `spawning`, and the lookouts. Props are drawn from sprites made once; the bell, the pole glass, the candle flame and the crows are drawn each frame.

### Status lights (`roomText.ts`, `status.ts`)

`status.ts` is not changed. `roomStatus(sessions)` already gives the status of a set of sessions, and the Rookery uses it on `sessions.filter((s) => s.roomId === ROOKERY_ID)`. The mapping, from that single definition:

| Status (priority order) | Rookery lanterns | Token line |
|---|---|---|
| approval | `#ff8da2`, pulsing | `needs your nod` |
| ready | `#86e3b4` | `<crew> is ready` |
| error | `#e5533d` | `hit a snag` |
| working | `#f2a541` | `<crew> at work` (or `<n> crews at work`) |
| summoning | `#b8a9ff` | `summoning…` |
| idle | unlit `#2c2631`, one amber candle by the board | `quiet` |

`roomText.ts` gains:

```ts
export function agentName(snapshotSession: Session): string;        // the working crow for a crew, else nameOf(id)
export function rookeryLine(snapshot: Snapshot): { status: RoomStatus; line: string };
```

`agentName` replaces `nameOf(session.id)` in `Dossier`, `CallingCards` (approval text uses `card.name`) and `ApprovalNotifier`, so an approval on a crew says `Corvin asks to edit src/app.ts`.

### Panels

**Layer.** `App.tsx` adds `{ kind: 'crews' }` to `Layer`, with rank 3 in `LAYER_RANK` (the same as the Ledger, so Esc closes it in the same order as the other full panels). Opening it closes the board and the dossier, as the Book and Ledger do. `modalOpen` includes it. Clicking an entry in "Crews at work" closes the panel and calls `openDossier(sessionId)` (13.5).

**`CrewsPanel.tsx`.** Props `{ snapshot, onClose, onOpenDossier, onSent }`. It uses `useFocusTrap` as `TaskBoard` does, the `ui-layer` class, the section rule style (`section-label`) and the existing `button-candle`, `button-outline`, `input` and `icon-close` classes. The title is "The Rookery — Kiro crews" in Cormorant Garamond. View state is local: `selectedId`, and `editing: { crewId?: string } | null`.

- **Crews at work.** One row per session with `crew`: a `Lamp` (from `roomStatus([session])`), `taskTitle(task)`, a `StageLine` and the state label (`sessionLabel(status)`).
- **Crew cards.** One per `snapshot.crews`: name, member chips (`CrowBadge` in the Role colour, the Crow_Name, the Role label), `runs: N`, and Edit and Retire. Retire asks twice, with the same two-press pattern as `UndoButton`. A "Define a crew" button opens the editor.
- **Orders form** (for the selected crew): a textarea labelled `What should <crew> do?` (prefilled with `lastOrders`), an engine control from `snapshot.engines` (Kiro CLI preselected when available, else Demo, with the engine's `note` beside it), a Rule of 4 warning shown when `workingCount(snapshot) >= snapshot.config.maxFocusSlots` with an overdrive checkbox, and "Send the crew". Empty orders show `Tell <crew> what to do first.` inline and send nothing. Sending posts `crew:send` and calls `onSent`, which closes the panel and frames the Rookery.

**`CrewEditor.tsx`.** A draft in `useState`, started from the crew being edited or from an empty draft with the "Scout → Builder → Reviewer" preset. It has a name field, a Scope select (the whole workspace, then `snapshot.rooms` that are not missing, valued by `room.path`), four Preset chips, and one row per member (an order number, Crow_Name field with placeholder from `pickCrowName`, Role select, Persona select with "(default agent)" plus `snapshot.personas` and the member's saved persona, a remove control, and a Standing_Orders field with a 400-character limit). Choosing a Preset replaces the rows with `presetMembers(preset, name)` (3.2). "+ Add a crow" shows while there are fewer than four rows. Save runs `validateDraft` with `{ crewCount: snapshot.crews.length, isNew }`, shows its message inline when it returns one (13.11, 13.12), and otherwise posts `crew:save` and returns to the home view. Cancel returns without sending.

**`StageLine.tsx`.** Takes `stages`. Renders one chip per stage, `Corvin ✓ → Morrow … → Vesper`: a status mark (`✓` done, `…` working, `✕` snag, `–` skipped, none when waiting), the Crow_Name, a left border or dot in the Role colour, and a text label for the status in its `title` and `aria-label`, so status is never colour alone. It is used in the panel's "Crews at work" rows and in the Dossier.

**`RookeryToken.tsx`.** Same classes as `RoomSlot`'s token (`room-token`, `room-token-<status>`, `Lamp`, `key-chip` showing `5`). Name "The Rookery", line from `rookeryLine`. A click calls `onOpen`, which frames the Rookery and opens the Crews panel (13.2). `TopBar` renders it after the four slots inside `<nav className="topbar-rooms">`.

**`RoomMenu.tsx`.** A "Crews" `menu-item` in the main view that calls `onCrews`.

**`Dossier.tsx`** when `session.crew` is set:

- The name is `crew.crewName`. The role line reads `Crew · <scopeLabel> · <runner label>`. The portrait is replaced by a row of `CrowBadge` for the stages.
- A `StageLine` sits under the header (9.1).
- "The agent's report" shows `crew.report` when it is not empty, else the existing last log line (9.2). The report is rendered as pre-wrapped text so the `## <name> (<role>)` headings stay readable.
- The "Hand to reviewer" button is not shown. Diff, Undo, follow-up, Stop and sign-off are the existing controls and work as they do (9.3, 9.4).

**`CallingCards.tsx`.** The kicker shows `the Rookery/` for `roomId === ROOKERY_ID`. Approval text uses `card.name`.

### Sounds (`src/webview/audio/sounds.ts`)

- `SoundName` gains `'caw'`. Its voice, in `voice()`: a triangle tone gliding 520 to 330 Hz over 0.14 s (gain 0.02), a second after 0.1 s gliding 470 to 290 Hz (gain 0.016), and a short band-passed noise rasp (`hiss`, bandpass 1800 Hz, 0.12 s, gain 0.012). Everything is synthesised with the existing `tone` and `hiss` helpers.
- `BELL_HZ` gets a fifth pitch, 523.25 Hz (C5), for the Rookery. `ROOKERY_BELL_SLOT = 4` is exported. `playBell(slot)` already clamps to the table, so no other change.
- `ui/crewSounds.ts` exports `crewCues(prev: Snapshot | null, next: Snapshot): Array<'caw'>`. It returns one `'caw'` for a crew session that is new (14.1) and one for each stage that changed from `waiting` to `working` in a crew session that was already known (14.2). The first snapshot returns none, so a reload plays nothing. `App.tsx` calls it in the same effect pattern as the hood-shimmer.
- On `effect:bell` with `roomId === ROOKERY_ID`, `App.tsx` calls `playBell(ROOKERY_BELL_SLOT)` and `world.current?.rookeryBell()` (14.3).

## Data Models

### Snapshot additions

```ts
interface Snapshot { /* existing fields */ crews: Crew[] }
interface Session  { /* existing fields */ crew?: CrewRunInfo }
```

Crew-run state during a run, in a `Session`:

| Field | Value during a run |
|---|---|
| `roomId` | `'rookery'` |
| `task` | the orders |
| `runner` | `'kiro-cli'` or `'demo'` |
| `state` | the arrival states, then the tool kinds, `waiting-approval`, `done`, `error-recovery`, `celebrating`, `departing` |
| `statusLine` | `<name>: <working line>` while a stage works |
| `crew.stages[i].status` | `waiting`, `working`, `done`, `snag`, `skipped` |
| `crew.current` | the working stage index, or -1 |
| `crew.report` | set when the run finishes |

### Stage transitions

```mermaid
stateDiagram-v2
  [*] --> waiting
  waiting --> working: previous member done, after 1.6 s (or run start for member 0)
  working --> done: member finished
  working --> snag: member failed
  working --> skipped: user stopped
  waiting --> skipped: an earlier member failed, or user stopped
  done --> working: follow-up (last member only)
```

### Scene phases

```mermaid
stateDiagram-v2
  [*] --> Ghost: spawning
  Ghost --> Reveal: hood-reveal
  Reveal --> Fetch: walking-to-board, picking-up-note
  Fetch --> Settle: walking-to-desk
  Settle --> Work: first working state
  Work --> Work: stage done, note flies, next crow hops down
  Work --> Calling: waiting-approval (rose lantern, bell)
  Calling --> Work: answered
  Work --> Ready: done (green lantern, bell)
  Work --> Snag: error-recovery (ember lantern, bell)
  Ready --> Farewell: celebrating, then departing
  Snag --> Farewell: dismissed
  Farewell --> [*]: session removed
```

### Persistence

| Key | Value | Saved when |
|---|---|---|
| `kiroFamiliars.v1.crews` | `{ seeded: true, crews: Crew[] }` | a crew is defined, edited or retired, a run's orders are sent (`lastOrders`), and a run completes (`runs`) |

Only crews are saved. Runs, stages and hand-off notes live in sessions, which are not persisted. Saved data is merged over defaults field by field by `hydrateCrews`, and invalid members or crews are dropped (4.2). `workspaceState` is the store in the host, as for the other keys, and the in-memory map in the browser preview.

## Error Handling

| Situation | Behaviour |
|---|---|
| Orders empty or longer than 4000 characters | `UserError`, toast; the panel also shows `Tell <crew> what to do first.` before sending |
| Crew unknown (retired in another view) | `UserError('That crew is gone.')` |
| Scope room missing or unassigned | `UserError` naming the crew; nothing is created (6.6) |
| Studio full without overdrive | `UserError` with the overdrive hint; no session is created |
| Kiro CLI not ready, or no host runner | Demo run and a toast (6.4) |
| Workspace not trusted (host) | `requireTrust` throws a `UserError`; `startCrewRun` is wrapped, so the session is removed before the error shows |
| Baseline fails | `prepare()` never rejects (`prepareReview` catches), the run starts, and the dossier shows the existing "Undo is off" note |
| A member run fails or exits non-zero | Stage `snag`, later stages `skipped`, session `error-recovery` with the message of 8.5, an error calling card (ember lantern in the Rookery), Dismiss and follow-up available |
| User stops the run | Current member process killed with `killTree`, stages `skipped`, session `done` with `Stopped by you`, as for any session |
| Approval write fails | Existing path: the request stays pending and the core toasts |
| Follow-up while a member runs, or before a kiro session id exists | `UserError` from the handle (`refuse`) |
| Retire during a run | Crew removed, run finishes on its own copy, `completed()` finds no crew and does nothing |
| Saved crews invalid | Dropped by `hydrateCrews`; with none left, the starter crew is created |
| Webview reload mid-run | Snapshot rebuilds the scene at the current targets with no replayed arrival |
| Persona not found by kiro-cli | The member run fails, so the stage shows a snag with kiro-cli's message in the log |

Security notes: orders, names and standing orders reach kiro-cli only as one argv element after `--`, with no shell. Names and personas are stripped of control characters and limited in length. The only run-time files a crew run causes are the existing approval decision files in the Runtime_Folder; nothing is written under `.kiro/`. The workspace is written only by the agents the user launched, Undo, and the existing tasks.md check-off, all started by user action.

## Performance Budget

- **Frame loop.** The Rookery draws inside the existing `World` loop, which already caps at 30 fps, caps the pixel count at 1920 × 1080 by lowering the pixel ratio, and draws nothing while the webview is hidden or a game is open (`syncLoop`). No second loop, timer or canvas element is added.
- **Static layers.** The ground (lawn patch, council ring, lane, feathers, pebbles, nest ground) is painted into the garden layer once, in `drawGarden`, so it costs nothing per frame. The tree, table with stools, bell post, two poles and Roster_Board are each rendered once into a small offscreen sprite at `LAYER_SCALE` (1.5), about 0.25 megapixels in all.
- **Per frame.** At most 4 crows of the featured run, 3 lookouts, 1 paper note, the bell, 2 pole glasses and 1 candle. Each crow is about 25 path operations. The scene skips drawing when `ROOKERY_AREA` is outside the camera's view, and skips its crow updates beyond the state check. Lights add at most 6 entries to the existing `LightPool`. Particles use the shared 160-entry pool.
- **Allocation.** Crow actors are created when a run is first featured and reused. Flights mutate a field in place. Depth-list entries are small closures, as for the familiars.
- **Release.** `RookeryScene.dispose()` sets each sprite canvas to 0 × 0 and clears the crow list. `World.dispose()` calls it, and `disposeDynamic()` frees the glow sprites as now. The crow renderer owns no canvas and the panel components own no listener that outlives them: every `window` or `document` listener added in an effect is removed in its cleanup.
- **Sound.** Everything is synthesised with Web Audio. No file, worker or network request.

## Testing Strategy

Testing follows `.kiro/steering/testing.md`; this feature adds no tests.
