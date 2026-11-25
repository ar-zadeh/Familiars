# Design Document

## Overview

One framework-free core, `src/shared/studioCore.ts`, owns all state. Hosts give it an `Adapter`. Every state change ends with one full `state:snapshot` post. The webview renders snapshots and sends typed messages. One-shot visuals travel as separate `effect:*` messages. The extension host and the browser preview run the same core. This spec writes no tests. See `.kiro/steering/testing.md`; core-state needs none of the tests listed there.

## Architecture

```text
Webview (React)  --WebviewToHost-->  Host (extension panel | browser preview)
                 <--HostToWebview--         |
                                            v
                                    StudioCore(adapter)
                                     |  status.ts, rooms.ts, demoRunner.ts
                                     v
                                    Adapter: post, load/save, listFolders, createFolder, startRunner
```

- `src/shared/` stays plain TypeScript: no `vscode`, no DOM, no `node:` imports. Timers use `setTimeout` through an adapter-supplied `clock`, so the same code runs in Node and in the browser.
- The core serialises work: each handler mutates state, then calls `emit()` once, which posts the snapshot.

## Components and Interfaces

### `src/shared/types.ts`
Plain data types: `Runner`, `SessionState`, `RoomStatus`, `Theme`, `Room`, `Note`, `Session`, `DiffStat`, `FocusStats`, `GameStateMap`, `Preferences`, `Config`, `Snapshot`.

### `src/shared/status.ts` (the only definition of these rules)
- `isStillWorking(state: SessionState): boolean`: false for `done`, `in-review`, `celebrating`, `departing`.
- `ROOM_STATUS_PRIORITY`: `['approval','ready','error','working','summoning','idle']`.
- `roomStatus(sessions: Session[]): RoomStatus`: maps `waiting-approval` to approval, `done` to ready, `error-recovery` to error, still-working states after `spawning`/`hood-reveal` to working, `spawning`/`hood-reveal` to summoning, none to idle. Returns the highest priority present.
- `STATUS_COLOURS`: approval `#ff8da2`, ready `#86e3b4`, error `#e5533d`, working `#f2a541`, summoning `#b8a9ff`, idle `#2c2631`.
- `plaqueText(status, workingCount)`: NEEDS YOUR NOD, READY FOR REVIEW, HIT A SNAG, `${n} AT WORK`, SUMMONING, QUIET.
- `classifyTool(nameOrKind: string): 'reading' | 'editing' | 'running-command' | 'thinking'`: case-insensitive match. read/grep/glob/search/list/fetch map to reading. write/edit/create/replace/patch/delete map to editing. bash/shell/execute/command/run map to running-command. Anything else maps to thinking.

### `src/shared/protocol.ts`
Discriminated unions on `type`.

WebviewToHost: `ready`, `room:pin {roomId, slot}`, `room:create {name}`, `note:create {roomId, title?, prompt, startNow, overdrive?}`, `note:start {noteId}`, `note:delete {noteId}`, `note:signoff {noteId}`, `demo:add {roomId}`, `approval:answer {sessionId, allow}`, `prefs:set {reducedMotion}`, `minigame:patch {game, patch}`, `panel:open`.

HostToWebview: `state:snapshot {state}`, `effect:bell {roomId}`, `effect:toast {text}`.

`isWebviewMessage(x: unknown)` checks the `type` against the known list so unknown messages are ignored.

### `src/shared/rooms.ts`
- `SKIPPED = ['node_modules','dist','dist-tests','out','build','coverage','.venv','venv']`.
- `buildRooms(rootName, folders)`: filters dot folders and `SKIPPED`, takes up to 4, adds `(root)` when fewer than 4 (or when none), assigns slots in order.
- `themeOf(name)`: splits on non-letters, then checks whole words in the order docs, tests, frontend, backend, else general.
- `cleanRoomName(raw)`: strips `<>:"/\|?*` and control characters, trims, and removes leading dots. Empty result means invalid.
- `pinRoom(rooms, roomId, slot)`: swaps with the occupant of the target slot, so each slot holds one Room.

### `src/shared/studioCore.ts`
```ts
interface Adapter {
  post(msg: HostToWebview): void;
  load(key: string): unknown;               // sync read of workspaceState or memory
  save(key: string, value: unknown): void;
  listFolders(): Promise<{ rootName: string; folders: string[] }>;
  createFolder(name: string): Promise<void>;
  startRunner(session: Session, note: Note, hooks: RunnerHooks): RunnerHandle; // 'demo' only for now
  config(): Config;                         // kiroFamiliars settings
  now(): number;                            // ms
  setTimer(fn: () => void, ms: number): () => void;  // returns cancel
}
class StudioCore { constructor(adapter: Adapter); init(): Promise<void>; handle(msg: unknown): void; getSnapshot(): Snapshot; dispose(): void }
```
- `RunnerHooks` lets a runner call `setState`, `log`, `touch(file)`, `diff(file, added, removed)`, `askApproval(command)` and `finish()`. The core applies each call and emits.
- Persistence keys: `kiroFamiliars.v1.games`, `.v1.stats`, `.v1.prefs`. `load` results pass through `mergeDefaults(defaults, saved)`, which copies only known fields of matching type, recursively for plain objects.
- `note:create`: title = `title?.trim() || prompt.slice(0, 44)`. If `startNow`, it calls `startNote`; if that is refused, the note stays queued.
- `startNote(note, {force})`: counts sessions with `isStillWorking` via `status.ts`. If `!force && !note.overdrive && count + 1 > maxFocusSlots`, it posts a toast ("The studio is full. Queue this note and it will start when a seat frees.") and returns false. Otherwise it creates a Session (`spawning`) and calls `startRunner`.
- `note:signoff`: marks the note done, bumps `completedToday` and `completedByRoom`, removes the session, then starts the room's oldest queued note.
- `completedToday` resets in `emit()`'s day check: a stored `dayKey` (local `YYYY-MM-DD`) that differs from `now()` zeroes the count.
- Session log is capped by `pushLog`, which keeps `slice(-60)`.
- `minigame:patch`: `games[game] = { ...games[game], ...patch }`, then save.
- `approval:answer`: forwards to the runner handle and sets the session back from `waiting-approval`.

### `src/shared/demoRunner.ts`
`startDemo(session, hooks, ctx)` chains `setTimer` calls: spawning (0 s), hood-reveal (2 s), walking-to-board (4 s), picking-up-note (6 s), walking-to-desk (8 s), reading (10 s), thinking (14 s), editing two files (18 s, 22 s), running-command (26 s), done (30 s). A pause before running-command happens when `ctx.demoIndex % 2 === 0` or `/\b(deploy|delete|install|push)\b/i` matches the prompt. The pause calls `askApproval('npm test')`, holds all timers, and resumes on `answer(true)` (run the command step) or `answer(false)` (skip it). At done it reports fixed fake `+/-` counts per file. `cancel()` cancels every pending timer. The core counts demos in `demoCount`, which resets on reload.

### `src/preview/browserHost.ts` and `scripts/preview-server.mjs`
- `browserHost.ts` creates the `StudioCore` with an in-memory adapter (a `Map`), sample folders `docs`, `frontend`, `backend`, `tests`, `window.setTimeout` timers, and a message bridge. The webview's `bridge.ts` posts to the core directly when no VS Code API exists.
- `preview` script becomes `node scripts/preview-server.mjs`. It runs `node esbuild.config.mjs --preview`, which adds a preview entry (`src/preview/browserHost.ts` plus the webview) into `dist/preview/`, then serves static files from there with `node:http` on `process.env.PORT ?? 4173`, host `127.0.0.1`. On `EADDRINUSE` it prints the port and exits 1.

### Extension host
- `src/extension/hostAdapter.ts`: builds the `Adapter` from `vscode.workspace.workspaceFolders[0]` (folder listing with `workspace.fs.readDirectory`, folder creation with `workspace.fs.createDirectory`), `ExtensionContext.workspaceState`, and `workspace.getConfiguration('kiroFamiliars')`.
- `panel.ts` connects `webview.onDidReceiveMessage` to `core.handle` and sets the adapter's `post` to `webview.postMessage`. A snapshot is posted again when the panel opens.
- `extension.ts` creates one core on activation, adds the command `kiroFamiliars.demoAgent` (title "Kiro Familiars: Add Demo Agent", also in `package.json`), and owns the status bar item. It subscribes to snapshots through a core `onChange` listener and renders: `N ready` when any session is `done`, else `N/maxFocusSlots working`. Selecting it runs `kiroFamiliars.open`.

### Webview
- `src/webview/bridge.ts`: `send(msg)` posts through `acquireVsCodeApi()` or the preview core; `onMessage(cb)` subscribes to host messages.
- `src/webview/ui/DebugView.tsx`: holds the last snapshot in React state, renders rooms with `plaqueText` and `STATUS_COLOURS` (imported from `status.ts`), sessions with state and status line, a "Start demo agent" button per room, and Approve/Deny buttons for sessions in `waiting-approval`. `main.tsx` renders `DebugView` above `PlaceholderPage`.

## Data Models

```ts
type Runner = 'kiro-cli' | 'kiro-hook' | 'demo';
type SessionState = 'spawning'|'hood-reveal'|'walking-to-board'|'picking-up-note'|'walking-to-desk'
  |'thinking'|'reading'|'editing'|'running-command'|'waiting-approval'|'error-recovery'
  |'done'|'in-review'|'celebrating'|'departing';
interface Room { id: string; name: string; folder: string; slot: 0|1|2|3; theme: Theme; isRoot: boolean }
interface Note { id: string; roomId: string; title: string; prompt: string; state: 'queued'|'started'|'signed-off'; overdrive: boolean; createdAt: number; sessionId?: string }
interface Session { id: string; roomId: string | null; task: string; runner: Runner; state: SessionState; statusLine: string; log: string[]; touched: string[]; diff: Record<string, {added:number; removed:number}>; pendingApproval?: {command: string} }
interface FocusStats { dayKey: string; completedToday: number; completedByRoom: Record<string, number>; protectedWaitSeconds: number; returnToCodeMs: number[]; mugs: number; handoffs: number; undos: number }
```
`Snapshot` holds `rooms`, `notes`, `sessions`, `notifications`, `games`, `stats`, `prefs`, `config`. Persisted: `games`, `stats`, `prefs`. All other fields are rebuilt at start.

## Error Handling

- Unknown or malformed messages are ignored by `isWebviewMessage`.
- A handler that throws is caught in `handle`; the core posts a toast with a plain message, then still emits a snapshot.
- Rule of 4 refusals and invalid room names post a toast and change no state.
- Corrupt saved data falls back to defaults field by field.
- A missing workspace folder gives an empty room list; the debug view shows "No workspace folder".
- Preview port in use: exit 1 with a message.

## Testing Strategy

No tests are written for this spec; see `.kiro/steering/testing.md`.
