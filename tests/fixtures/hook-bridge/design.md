# Design Document: hook-bridge

## Overview

This design adds two things to the existing studio: real Kiro chats as familiars (observation), and an approval gate that lets the user answer Kiro's permission prompts from the studio.

The pieces:

- **Bridge_Script** (`src/bridge/hookBridge.ts` → `dist/hook-bridge.cjs`). Node built-ins only. Kiro runs it for each hook event. It exits at once unless a fresh heartbeat shows Kiro Familiars is open. Otherwise it appends one line to an event log, copies files before a write, and, for PermissionRequest, waits for a decision file.
- **Hook runtime in the extension host** (`src/extension/hooks/`): an installer (Connect and Remove), a heartbeat writer, and an event watcher.
- **Approval gate** (`src/extension/approvalGate.ts`): writes decision files and shows the VS Code notification.
- **Core changes** (`src/shared/studioCore.ts` and helpers): hook events become sessions, rooms follow the paths an agent writes, and approvals become a queue per session.
- **A few UI changes**: the dossier and calling card say what the agent asks to do (not only "run"), and the menus offer Connect and Remove.

Everything the extension and bridge share goes through three small plain-TypeScript files: `runtimeKey.ts`, `hookEvents.ts` and additions to `status.ts` and `rooms.ts`.

## Research Findings

Sources are local, because the field names must match what Kiro really sends.

- **Hook payloads** (`tests/fixtures/kiro-hooks/*.json`, README). Every payload has `session_id` (`sess_<uuid>`, the same id the kiro-cli stream uses), `hook_event_name` and `cwd` (absolute workspace root). Tool events add `tool_name` and `tool_input` (`path` relative to `cwd`, or `command`). UserPromptSubmit has `prompt`; the `USER_PROMPT` variable was not set. PermissionRequest adds `permission: {capability, resource, command?}` (`fs_write` with the path in `resource`, or `shell` with `command`). PreTaskExec and PostTaskExec were never recorded.
- **Answer format** (kiro-platform.md). Allow and deny are JSON on stdout with exit 0. No output makes Kiro show its own prompt, which is the safe fallback. PermissionRequest fires even under `--trust-all-tools`, so the bridge skips our own trusted runs itself.
- **Exit codes** (kiro-platform.md). Exit 0 sends stdout to the agent's context and a non-zero exit can block, so the bridge prints nothing except an approval answer and always exits 0.
- **Existing code.** `kiroCliRunner.ts` already sets `KIRO_FAMILIARS_SESSION` and already has `isApprovalGateInstalled`, which looks for `PermissionRequest` and `hook-bridge` in a hook file; the Approval_Hook_File below satisfies it. `Session.runner` already allows `'kiro-hook'`. `world.ts` draws only sessions whose `roomId` matches a room, so a session with `roomId: null` is undrawn with no change to the canvas. `Dossier.tsx` and `CallingCards.tsx` already show Approve and Deny for `waiting-approval`.
- **Event log writes.** One `appendFileSync` per line, with the line kept under about 1.2 KB, so concurrent hook processes do not interleave lines in practice (the file is opened with `O_APPEND`). The watcher still skips any line that is not valid JSON.
- **File watching.** `fs.watch` on Windows is not reliable for a file that does not exist yet and can miss events. The watcher therefore also polls every 650 ms (Requirement 9.2).
- **VS Code notifications.** The API gives no way to close a notification once shown. The design hides toasts with the built-in `notifications.hideToasts` command and ignores a stale button click (see Approval gate).

## Architecture

```mermaid
flowchart LR
  subgraph Kiro
    K["Kiro IDE / kiro-cli"]
  end
  subgraph Workspace
    HF[".kiro/hooks/kiro-familiars-*.json"]
    IB[".kiro/kiro-familiars/hook-bridge.cjs"]
  end
  subgraph Runtime["tmp/kiro-familiars/KEY (Runtime_Folder)"]
    HB["heartbeat.json"]
    EV["events.jsonl"]
    BL["baselines/SESSION/TURN/"]
    DC["decisions/RID.json"]
  end
  subgraph Host["Extension host"]
    HR["hooks/heartbeat.ts"]
    WT["hooks/watcher.ts"]
    AG["approvalGate.ts"]
    CORE["StudioCore"]
  end
  W["Webview"]
  K -- "runs, stdin = payload" --> IB
  HF -. "tells Kiro what to run" .-> K
  HR -- "every 5 s" --> HB
  IB -- "reads" --> HB
  IB -- "appends" --> EV
  IB -- "copies before write" --> BL
  IB -- "polls while waiting" --> DC
  WT -- "reads new lines" --> EV
  WT -- "adapter.onHookEvent" --> CORE
  CORE -- "state:snapshot" --> W
  W -- "approval:answer" --> CORE
  CORE -- "adapter.writeDecision" --> AG
  AG -- "writes" --> DC
```

### Approval sequence

```mermaid
sequenceDiagram
  participant K as Kiro
  participant B as Bridge_Script
  participant R as Runtime_Folder
  participant H as Host (watcher, core)
  participant U as User (webview, notification)
  K->>B: PermissionRequest (stdin)
  B->>R: read heartbeat (fresh, gate on, panel open)
  B->>R: append approval_needed (rid)
  H->>R: read new line
  H->>U: rose lantern, Rose_Card, notification
  U->>H: Approve or Deny
  H->>R: write decisions/rid.json
  B->>R: poll every 250 ms, finds it
  B-->>K: allow or deny JSON on stdout, exit 0
  H->>U: lantern down, card and notification removed
```

## Design Decisions

| # | Topic | Decision | Reason |
|---|---|---|---|
| 1 | Short event keys | Event lines use short keys (`t`, `ev`, `trg`, `cat`, `sid`, `own`, `paths`, `tool`, `cmd`, `prompt`). | Each hook costs a process start; a smaller line and smaller bridge keep it fast. |
| 2 | Bridge size | One file, no classes, bundled by esbuild with tree shaking. Imports only `runtimeKey.ts` and the pure helpers of `hookEvents.ts`. | Requirement 6.8 and "tiny". |
| 3 | Where hook events enter the core | New optional adapter member `onHookEvent(listener)`. The core subscribes in its constructor. | Requirement 10.15: both hosts feed the same core through the adapter. The preview simply does not implement it. |
| 4 | Where decisions leave the core | New optional adapter member `writeDecision(requestId, allow)`. It throws when the write fails, and the core then keeps the request pending. | Requirement 13.13. A failed write never lowers the lantern. |
| 5 | Own sessions | For an Own_Session the runner owns the state machine. Hook events add touched files, log lines and approvals only. | Two writers of `state` would make the character flicker. Requirement 10.11 still holds: one familiar. |
| 6 | Turn number | The bridge derives it from the number of UserPromptSubmit events it has seen for the session (stored in `baselines/<sid>/turn.json`), at least 1. | Requirement 8 needs a turn folder before the core could tell it one. The later Undo spec derives the same number. |
| 7 | Baseline copy name | `<first 16 hex of SHA-256 of the relative path>.bin` in the turn folder. | The index keeps the exact `{path, existed, size}` shape. A copy exists iff the file `<id>.bin` exists. |
| 8 | Root room | A path outside every folder room belongs to the `(root)` room when there is one. | The root room holds files at the top level of the workspace. |
| 9 | Stale notification | A notification button checks the request id against the latest snapshot and does nothing if it is gone. | VS Code cannot close a notification. |
| 10 | Log size | When the extension starts the heartbeat and `events.jsonl` is over 2 MB, it truncates the file first. | The log is a run-time file with no other owner. |

## Components and Interfaces

### Files

| Path | Change | Purpose |
|---|---|---|
| `src/shared/runtimeKey.ts` | new | `runtimeKey`, `runtimeFolder`. Uses `node:crypto`, `node:path`, `node:os`. No `vscode`, no DOM. |
| `src/shared/hookEvents.ts` | new | Event line types, `parseEventLine`, `clip`, `approvalAction`. Pure, no imports. |
| `src/shared/status.ts` | edit | Add `hookToolKind(category)`; move `toolStatusLine` and its helper here from `streamParser.ts`. |
| `src/shared/rooms.ts` | edit | Add `roomForPath(rooms, relPath)`. |
| `src/shared/types.ts` | edit | `PendingApproval` gains `action?` and `requestId?`. |
| `src/shared/protocol.ts` | edit | Two messages (see Protocol). |
| `src/shared/studioCore.ts` | edit | Hook sessions, approval queue, two adapter members (see Core). |
| `src/bridge/hookBridge.ts` | new | The Bridge_Script. |
| `src/extension/hooks/installer.ts` | new | Connect, Remove, approval-file sync. |
| `src/extension/hooks/heartbeat.ts` | new | Heartbeat writer. |
| `src/extension/hooks/watcher.ts` | new | Event log reader. |
| `src/extension/hooks/runtime.ts` | new | Starts and stops heartbeat and watcher together. |
| `src/extension/approvalGate.ts` | new | `writeDecision` and the VS Code notification. |
| `src/extension/extension.ts` | edit | Wire commands, runtime, notifier, settings listener. |
| `src/extension/hostAdapter.ts` | edit | `onHookEvent`, `writeDecision`, `connectHooks`, `removeHooks`. |
| `src/extension/panel.ts` | edit | `isPanelOpen`, `onPanelStateChange`, `focusDossier`. |
| `src/extension/familiarsView.ts` | edit | Rename Connect item; add Remove item. |
| `src/extension/kiroCliRunner.ts` | edit | One env var added. |
| `src/extension/streamParser.ts` | edit | Re-export `toolStatusLine` from `status.ts`. |
| `src/webview/ui/RoomMenu.tsx` | edit | Menu items. |
| `src/webview/ui/Dossier.tsx`, `CallingCards.tsx` | edit | Show `pendingApproval.action`. |
| `src/webview/ui/App.tsx`, `src/webview/bridge.ts` | edit | Handle `effect:open-dossier`. |
| `esbuild.config.mjs` | edit | Real bridge target replaces the placeholder. |
| `package.json` | edit | Activation event, commands, setting text. |
| `tests/hookBridge.test.ts` | new | The only test (testing.md). |

`.vscodeignore` needs no change: it already ships `dist/hook-bridge.cjs`.

### runtimeKey.ts

```ts
export function runtimeKey(workspacePath: string): string;
export function runtimeFolder(workspaceRoot: string): string; // join(tmpdir(), 'kiro-familiars', runtimeKey(root))
```

`runtimeKey` does `p = path.resolve(workspacePath)`, strips trailing separators (not from a drive or filesystem root), and on `process.platform === 'win32'` converts `\` to `/` and lower-cases. The key is the first 16 hex digits of `sha256(p)`. So `C:\Repo` and `c:/repo/` both reduce to `c:/repo`. Only the extension and the bridge import this file; `studioCore.ts` does not, so the browser preview bundle stays free of `node:` modules.

### hookEvents.ts

```ts
export interface HookLine {
  v: 1; t: number; ev: 'hook';
  trg: string;      // payload.hook_event_name
  cat: string;      // argv[2]: session | prompt | task | stop | read | write | shell | web | mcp
  sid: string;      // payload.session_id
  own: string;      // env KIRO_FAMILIARS_SESSION, '' when unset
  paths: string[];  // relative to the workspace root, '/' separators
  tool: string;     // payload.tool_name or ''
  cmd: string;      // tool_input.command, cut to 200
  prompt: string;   // payload.prompt, whitespace collapsed, cut to 240
}
export interface ApprovalNeededLine {
  v: 1; t: number; ev: 'approval_needed'; trg: 'PermissionRequest'; cat: 'permission';
  sid: string; own: string; rid: string; tool: string; paths: string[]; cmd: string;
  summary: string;  // approvalAction(...)
}
export interface ApprovalExpiredLine { v: 1; t: number; ev: 'approval_expired'; sid: string; rid: string }
export type BridgeEvent = HookLine | ApprovalNeededLine | ApprovalExpiredLine;

export function parseEventLine(line: string): BridgeEvent | undefined; // JSON.parse, checks v, ev, types of each field, non-empty sid
export function clip(text: string, max: number): string;               // collapse whitespace, trim, cut with an ellipsis
export function approvalAction(tool: string, paths: string[], cmd: string): string;
```

`approvalAction` gives `edit <path>` when there is a path, ``run `<cmd>` `` when there is a command (cut to 60 characters), and `use <tool>` otherwise, always on one line. The bridge writes it as `summary`; the core calls the same function. `raw payload`, `tool_response` and file contents never enter a line (Requirement 7.7).

### status.ts and rooms.ts additions

```ts
// status.ts
export function hookToolKind(category: string): ToolKind;
// read, web -> 'reading'; write -> 'editing'; shell -> 'running-command'; anything else -> 'thinking'
// rooms.ts
export function roomForPath(rooms: readonly Room[], relPath: string): Room | undefined;
```

`hookToolKind` follows the kiro-platform rule: classify by hook category, never by tool name or title. `roomForPath` matches a non-root room when `relPath` equals the room's folder or starts with `folder + '/'` (compared in lower case) and returns the longest match. When no folder room matches it returns the root room, or `undefined` if there is none.

### Bridge_Script control flow

`src/bridge/hookBridge.ts`, run as `node hook-bridge.cjs <category>`.

```text
main()
  safety = setTimeout(() => process.exit(0), 2500)           // Safety_Timer (Req 6.7)
  raw = read all of stdin (chunks, 'end')                    // never readFileSync(0): fails on Windows pipes
  payload = JSON.parse(raw)  -- throws -> exit 0              // Req 6.4
  cwd = payload.cwd (string) else exit 0
  for dir in [resolve(cwd), parent, parent, ...]:            // Req 6.2
      hb = readJson(runtimeFolder(dir)/heartbeat.json)
      if hb and now - hb.at < 15000: root = dir; folder = runtimeFolder(dir); break
  no root -> exit 0                                          // Req 6.3: prints and writes nothing
  sid = payload.session_id (non-empty string) else exit 0    // Req 7.8
  if payload.hook_event_name == 'PermissionRequest': return permission(...)
  paths = targetPaths(payload.tool_input, cwd, root)         // path | file_path | paths[], relative, inside root
  if category == 'write': baseline(folder, root, sid, cwd, tool_input)
  appendFileSync(folder/events.jsonl, JSON.stringify(line) + '\n')
  exit 0
all of it inside try/catch -> exit 0                         // Req 6.5
```

`targetPaths` resolves each path against `cwd`, converts it with `path.relative(root, abs)` and `/` separators, and drops any path that is outside the root (leading `..` or absolute). The folder and `events.jsonl` are created (`mkdirSync` recursive) only after a fresh heartbeat is found (Req 7.9). The bridge reads `payload.prompt` and never `USER_PROMPT`.

**Baselines (PreToolUse, category `write`).** The folder is `baselines/<sid>/<turn>/`, with `<sid>` cleaned to `[A-Za-z0-9_-]`, at most 80 characters.

```text
turn  = max(1, prompts), where prompts is read from baselines/<sid>/turn.json {"prompts": n}
        and UserPromptSubmit rewrites it with n+1 (temp file, then rename)
index = readJson(index.json) or []
for each target (inside root only; outside is skipped and not indexed):
    skip when index already has this path                     // Req 8.6: keep the earlier copy
    st = statSync(abs) -> missing: push {path, existed:false, size:0}
    else if st is a file:
        push {path, existed:true, size:st.size}
        if st.size <= 1048576 and basename does not start with '.env':
            copyFileSync(abs, <turn folder>/<sha256(path).slice(0,16)>.bin)   // bytes unchanged
write index.json (temp file, then rename)
```

`index.json` is a list of `{ "path": "src/app.ts", "existed": true, "size": 120 }`. `copyFileSync` copies bytes, so a Latin-1 file is restored byte for byte (Req 8.8). The copy happens before the event line is appended, so a line seen by the core implies the baseline exists.

**Permission (`permission(...)`).**

```text
hb = the fresh heartbeat found above
if !(hb.approvalGate === true && hb.panelOpen === true) -> exit 0, no output, no write     // Req 12.2
if env.KIRO_FAMILIARS_SESSION and env.KIRO_FAMILIARS_TRUST_ALL === '1' -> exit 0             // Req 12.3
clearTimeout(safety)                                                                         // Req 12.12
rid   = crypto.randomUUID()
perm  = payload.permission
paths = perm.capability == 'fs_write' ? [relative(perm.resource)] : []                       // Req 12.5
cmd   = perm.capability == 'shell' ? perm.command : ''
append approval_needed line {rid, tool, paths, cmd, summary}
start = now
every 250 ms:
    d = readJson(decisions/<rid>.json)                       // invalid JSON or other value: ignore, keep waiting (Req 12.13)
    if d.decision is 'allow' or 'deny':
        unlink the file; write the JSON answer (below); exit 0 after the write callback
    if now - start >= 585000: expire()
    every 4th tick (1 s): hb2 = readJson(heartbeat); if stale or panelOpen !== true: expire()
expire(): append approval_expired {sid, rid}; exit 0 with no output                           // Req 12.10, 12.11
```

Answers (exact strings from kiro-platform.md):

- allow: `{"hookSpecificOutput":{"decision":{"behavior":"allow"}}}`
- deny: `{"hookSpecificOutput":{"decision":{"behavior":"deny","message":"Denied from Kiro Familiars"}}}`

The approval hook has a 600 second timeout, so Kiro's own timeout is later than the 585 second expiry.

### Heartbeat, watcher, runtime

```ts
// hooks/heartbeat.ts
export class Heartbeat {
  constructor(folder: string, state: () => { approvalGate: boolean; panelOpen: boolean });
  start(): void;   // mkdir folder, write now, then setInterval 5000
  refresh(): void; // write now (setting change, panel open or close)
  stop(): void;    // clear timer, unlink heartbeat.json (Req 2.4, 5.5)
}
// hooks/watcher.ts
export class EventWatcher {
  constructor(file: string, onEvent: (e: BridgeEvent) => void);
  start(): void;
  stop(): void;    // closes fs.watch and clears the 650 ms timer (Req 9.7)
}
// hooks/runtime.ts
export class HookRuntime {
  constructor(deps: { root: () => string | undefined; state: () => {approvalGate: boolean; panelOpen: boolean}; deliver: (e: BridgeEvent) => void });
  start(): void;   // no-op when already running or no workspace folder
  stop(): void;
  refresh(): void;
  readonly running: boolean;
}
```

**Heartbeat** writes `heartbeat.json.tmp` and renames it to `heartbeat.json`, so a reader never sees half a file (Req 5.6). Schema:

```json
{ "at": 1767225600000, "pid": 12345, "approvalGate": true, "panelOpen": false }
```

**Watcher** state is `pos` (bytes read) and `rest` (bytes after the last line break). `start()` sets `pos` to the file size when it exists and 0 when it does not (Req 9.1, 9.4), then calls `fs.watch(dir)` (wrapped in try/catch) and `setInterval(poll, 650)`. `poll()` runs one at a time:

```text
st = statSync(file)  -- missing: return
if st.size < pos: pos = 0, rest = empty                      // truncated (Req 9.3)
read bytes pos..st.size, pos = st.size
buffer = rest + bytes; split on 0x0A; rest = the last piece  // incomplete last line waits (Req 9.6)
for each complete piece: e = parseEventLine(text); if e: onEvent(e)   // bad JSON skipped (Req 9.5)
```

**Runtime** builds the folder with `runtimeFolder(root())`, truncates `events.jsonl` first when over 2 MB, then starts `Heartbeat` and `EventWatcher` (`deliver` is `host.emitHookEvent`). The extension starts it on activation when `.kiro/hooks/kiro-familiars-bridge.json` exists and after a successful Connect (Req 3.2 to 3.4), and stops it on Remove and on deactivate.

### Installer (hooks/installer.ts)

```ts
export async function connectHooks(extensionUri: vscode.Uri): Promise<boolean>; // true when files were written
export async function removeHooks(): Promise<boolean>;
export function syncApprovalHook(): void;   // called when kiroFamiliars.approvalGate changes and hooks are installed
export function isInstalled(): boolean;     // Bridge_Hook_File exists
```

`connectHooks` order (Requirement 1):

1. No workspace folder: message "Open a folder first, then connect Kiro hooks." Return false. Writes nothing (1.11).
2. `!vscode.workspace.isTrusted`: message that the workspace must be trusted first. Return false (1.10).
3. `execFile('node', ['--version'])`. A non-zero exit or a start failure: message "Node.js was not found, so no hooks were installed." Return false, nothing written (1.1, 1.2).
4. Copy `<extension>/dist/hook-bridge.cjs` to `.kiro/kiro-familiars/hook-bridge.cjs` (1.3, 1.9: replaces an existing copy).
5. Write `.kiro/hooks/kiro-familiars-bridge.json` (below).
6. When `approvalGate` is on, write `.kiro/hooks/kiro-familiars-approval.json`; when off, delete it if it exists (11.1, 11.2).
7. Message listing the files written (1.8). The caller starts the runtime.

**Bridge_Hook_File**, with each command `node ".kiro/kiro-familiars/hook-bridge.cjs" <category>`:

```json
{
  "version": "v1",
  "hooks": [
    { "name": "Kiro Familiars: session start", "trigger": "SessionStart",
      "action": { "type": "command", "command": "node \".kiro/kiro-familiars/hook-bridge.cjs\" session" }, "timeout": 5 },
    { "name": "Kiro Familiars: prompt", "trigger": "UserPromptSubmit", "action": { "type": "command", "command": "... prompt" }, "timeout": 5 },
    { "name": "Kiro Familiars: task start", "trigger": "PreTaskExec", "action": { "type": "command", "command": "... task" }, "timeout": 5 },
    { "name": "Kiro Familiars: task end", "trigger": "PostTaskExec", "action": { "type": "command", "command": "... task" }, "timeout": 5 },
    { "name": "Kiro Familiars: stop", "trigger": "Stop", "action": { "type": "command", "command": "... stop" }, "timeout": 5 },
    { "name": "Kiro Familiars: read", "trigger": "PreToolUse", "matcher": "read", "action": { "type": "command", "command": "... read" }, "timeout": 5 },
    { "name": "Kiro Familiars: write", "trigger": "PreToolUse", "matcher": "write", "action": { "type": "command", "command": "... write" }, "timeout": 5 },
    { "name": "Kiro Familiars: shell", "trigger": "PreToolUse", "matcher": "shell", "action": { "type": "command", "command": "... shell" }, "timeout": 5 },
    { "name": "Kiro Familiars: web", "trigger": "PreToolUse", "matcher": "web", "action": { "type": "command", "command": "... web" }, "timeout": 5 },
    { "name": "Kiro Familiars: mcp", "trigger": "PreToolUse", "matcher": "@mcp", "action": { "type": "command", "command": "... mcp" }, "timeout": 5 }
  ]
}
```

(`...` stands for the full `node ".kiro/kiro-familiars/hook-bridge.cjs"` prefix; the file has the full text in every command.) The path is relative because Kiro runs hooks with the workspace root as `cwd`, which every recorded payload confirms.

**Approval_Hook_File** has one hook: `name` "Kiro Familiars: approval", `trigger` `PermissionRequest`, command `... permission`, `timeout` 600.

`removeHooks` deletes the three files that exist, then calls `rmdirSync` on `.kiro/kiro-familiars` inside a try/catch, so it goes only when empty (2.1, 2.2). It touches nothing else under `.kiro/` (2.3). With none of the three present it shows "No Kiro Familiars hooks are installed." and changes nothing (2.5). The caller stops the runtime, which deletes the heartbeat (2.4).

`syncApprovalHook` runs on `onDidChangeConfiguration('kiroFamiliars.approvalGate')` when `isInstalled()`: it writes or deletes the Approval_Hook_File to match, and the runtime refreshes the heartbeat (11.3, 5.4). The installer writes only the three files named here (15.1), and no `.gitignore` entry (15.3).

### Approval gate (approvalGate.ts)

```ts
export function writeDecision(root: string, requestId: string, allow: boolean): void;
export class ApprovalNotifier {
  constructor(answer: (sessionId: string, allow: boolean) => void, open: (sessionId: string) => void);
  update(snapshot: Snapshot): void;   // called from core.onChange
}
```

**Decision file** `decisions/<requestId>.json`:

```json
{ "v": 1, "requestId": "6f1c0a52-8c0e-4a1e-9d0a-0b7a6a3f2f10", "decision": "allow" }
```

`decision` is `"allow"` or `"deny"`. `writeDecision` first checks that `requestId` matches `/^[0-9a-f-]{36}$/` (the id comes from the event log, so it is not trusted as a file name), creates `decisions/`, writes `<requestId>.tmp`, then renames it to `<requestId>.json`. The bridge ignores `.tmp` files.

**Notification.** `update` finds each session whose `pendingApproval.requestId` has not been shown yet and calls `showWarningMessage("<Name> asks to <action>", "Approve", "Deny", "Open")`. Approve and Deny call `answer(sessionId, ...)` after checking that the latest snapshot still holds that request id for that session; otherwise the click does nothing. Open calls `open(sessionId)`, which runs `panel.focusDossier`. When a shown request id disappears from the snapshot (answered, expired, session stopped), `update` runs `notifications.hideToasts` once. A notification already moved to the notification center stays there, and its buttons do nothing.

### Panel additions

```ts
// panel.ts
export function isPanelOpen(): boolean;
export function onPanelStateChange(listener: () => void): vscode.Disposable;  // fires on open and on dispose
export function focusDossier(extensionUri, core, host, roomId: string | null, sessionId: string): void;
```

`focusDossier` opens or reveals the Panel, queues `effect:focus-room` when the room is known, and posts `effect:open-dossier` once the webview has sent `ready`, using the same pending-flush path that `focusRoom` already has.

### Host adapter additions

```ts
// shared/studioCore.ts, Adapter
onHookEvent?(listener: (event: BridgeEvent) => void): () => void;
writeDecision?(requestId: string, allow: boolean): void;   // throws UserError when it cannot write
connectHooks?(): Promise<void>;
removeHooks?(): Promise<void>;
```

`hostAdapter.ts` keeps a `Set` of listeners and exposes `emitHookEvent(event)` for the runtime. `writeDecision` calls `approvalGate.writeDecision` with the first workspace folder and wraps a failure in `UserError('Could not send your answer to Kiro. Try again.')`. `connectHooks` and `removeHooks` call the installer and, on success, start or stop the `HookRuntime` (the extension hands the adapter these two functions after it builds the runtime). The preview adapter implements none of them.

### Runner environment

`kiroCliRunner.ts` already passes `KIRO_FAMILIARS_SESSION: session.id`. The spawn call becomes:

```ts
env: {
  ...process.env,
  KIRO_FAMILIARS_SESSION: session.id,
  KIRO_FAMILIARS_TRUST_ALL: options.trustAllTools ? '1' : '0',
},
```

`options.trustAllTools` is the value `hostAdapter.startRunner` already reads from the setting. With trust off and the gate on, the bridge lets the run through to the gate; with trust on it exits at once (Requirements 14.1 to 14.4). `answer()` on the runner stays a no-op, because approvals now travel by decision file.

### Core changes (`studioCore.ts`)

New private state:

```ts
/** hook session id -> core session id. */
private readonly hookLinks = new Map<string, string>();
/** core session id -> pending approval requests, earliest first. */
private readonly approvals = new Map<string, PendingRequest[]>();
interface PendingRequest { requestId: string; command: string; action: string; priorState: SessionState }
```

The constructor calls `adapter.onHookEvent?.((event) => this.applyHookEvent(event))`.

**Resolving the familiar** (`sessionFor(event)`):

1. `hookLinks.get(event.sid)` if that session still exists.
2. Else, if `event.own` names an existing session with runner `kiro-cli`: link `sid → own` and use it (10.11, 10.12).
3. Else create one with `createSession(null, event.prompt || 'Kiro chat', 'kiro-hook')`, set it to `thinking` at once (no arrival walk), link it, and continue (10.2).

An event with an empty `sid` is dropped (10.1). `removeSession` also deletes links to the removed session.

**Rooms.** For each path in the event, `roomForPath(this.rooms, path)` gives a room. A session with `roomId === null` takes the first room found, from any event (10.3). A `write` event moves the session to the room of its first path when that differs (10.4). Other categories never move it (10.5). A session without a room is not drawn, because `world.ts` only draws sessions in a room (10.6).

**Applying a `hook` event** to an external session (`runner === 'kiro-hook'`):

| Trigger / category | Effect |
|---|---|
| `SessionStart` | Nothing beyond creating the session. |
| `UserPromptSubmit` | If the session is `done`: start a new turn, set `thinking`, drop its `done` and `error` cards. Always: set `task` to the prompt when the task is still `Kiro chat`, and push log line `You: <prompt>` (10.7). |
| `PreToolUse` (read, write, shell, web, mcp) | Unless the session is `done`: `hookToolKind(cat)` gives the state and `toolStatusLine` the status line. `write` also calls `touchFile` for each path. Push one log line. |
| `PreTaskExec`, `PostTaskExec` | Push one log line only. |
| `Stop` | Deny every pending approval (13.11), then `setState('done', 'Finished')`. This is the only event that finishes a turn (10.8, 10.9). |

For an Own_Session the same events only touch files, push log lines and handle approvals; the runner keeps the state (decision 5). While approvals are pending, a state change only updates `priorState` of the head request.

**Status.** `isStillWorking` stays the only definition (10.14). `waiting-approval` gives room status `approval` through `roomStatus`, so the plaque reads NEEDS YOUR NOD and the rose lantern shows, with no change to `status.ts` rules (13.1). The hook change goes through a shared `changeSession(sessionId, apply)` helper, extracted from the body of `hooksFor`'s local `change`, so `cardsForChange` and `emit()` run for every event (10.13).

**Approvals.**

- `approval_needed`: ignore a duplicate `rid`. Push a `PendingRequest` with `action = approvalAction(tool, paths, cmd)` and `priorState = session.state`. If it is the only one, set `session.pendingApproval = { command: cmd || action, action, requestId }`, set `waiting-approval` with status line `Waiting for your nod`. `cardsForChange` then adds the Rose_Card and rings the bell. The card text is `<Name> asks to <action>`; `addNotification` uses `session.pendingApproval.action ?? 'run ' + command` so demo approvals keep their wording (13.2, 13.3).
- `approval_expired`: remove the request from the queue and settle (below) (13.9).
- `approval:answer` (existing message): if the session has a queued request, call `adapter.writeDecision(requestId, allow)`. If it throws, the request stays. Otherwise remove the request and settle (13.7). With no queued request the existing runner-handle path runs unchanged, so demo approvals still work.
- **Settle.** If more requests are queued, the next becomes `pendingApproval` and gets a new card (13.10). Otherwise the session returns to the head request's `priorState` and `pendingApproval` is cleared. `cardsForChange` drops the approval card on leaving `waiting-approval` (13.8).
- `stopSession`, `removeSession`, and any runner `finish` or `fail` first call `denyAll(sessionId)`: write a deny decision for each queued request (ignoring a failed write), then clear the queue (13.11, 13.12).

`private setState` changes in one place: when the session has queued approvals and the new state is still working, it stores the state in the head's `priorState` and returns. This stops a runner update from dropping the lantern.

**Connect and Remove messages.** `hooks:connect` becomes `runAsync(() => adapter.connectHooks?.() ?? this.toast(...))`, and `hooks:remove` does the same with `removeHooks`. A host without them shows the toast "Kiro hooks need the VS Code extension."

## Protocol

```ts
// WebviewToHost, added
| { type: 'hooks:remove' }
// HostToWebview, added
| { type: 'effect:open-dossier'; sessionId: string }
```

Both go into `WEBVIEW_MESSAGE_TYPES` in `protocol.ts` and into `HOST_MESSAGE_TYPES` in `webview/bridge.ts`. `App.tsx` handles `effect:open-dossier` by calling its existing `openDossier(message.sessionId)`. `hooks:connect` already exists.

## Data Models

| Name | Location | Shape |
|---|---|---|
| Runtime_Folder | `<os.tmpdir()>/kiro-familiars/<key>/` | `heartbeat.json`, `events.jsonl`, `baselines/`, `decisions/` |
| Heartbeat | `heartbeat.json` | `{ at, pid, approvalGate, panelOpen }` |
| Event line | `events.jsonl`, one per line | `HookLine`, `ApprovalNeededLine`, `ApprovalExpiredLine` |
| Baselines | `baselines/<sid>/<turn>/` | `index.json` (`[{path, existed, size}]`), `<id>.bin` copies; `baselines/<sid>/turn.json` is `{ "prompts": n }` |
| Decision | `decisions/<rid>.json` | `{ v: 1, requestId, decision: 'allow' \| 'deny' }` |
| PendingApproval | `types.ts` | `{ command: string; action?: string; requestId?: string }` |

Example event lines:

```json
{"v":1,"t":1767225600000,"ev":"hook","trg":"PreToolUse","cat":"write","sid":"sess_04b114af-3dc8-493b-9ffb-b14c5fd15a6f","own":"","paths":["hello.txt"],"tool":"str_replace","cmd":"","prompt":""}
{"v":1,"t":1767225601000,"ev":"approval_needed","trg":"PermissionRequest","cat":"permission","sid":"sess_04b1...","own":"","rid":"6f1c0a52-8c0e-4a1e-9d0a-0b7a6a3f2f10","tool":"str_replace","paths":["hello.txt"],"cmd":"","summary":"edit hello.txt"}
```

## Build and package changes

- `esbuild.config.mjs`: add `bridgeOptions` (`entryPoints: ['src/bridge/hookBridge.ts']`, `outfile: 'dist/hook-bridge.cjs'`, `bundle`, `format: 'cjs'`, `platform: 'node'`, `target: 'node18'`). Build mode builds it minified; watch mode adds one more context. `writeHookBridgePlaceholder` and its two calls are removed. The notices step still reads only the extension and webview metafiles, because the bridge bundles no package.
- Tests mode also builds the bridge to `dist/hook-bridge.cjs` (no clearing of `dist/`), so `tests/hookBridge.test.ts` always spawns a current bridge.
- `package.json`: add activation event `workspaceContains:.kiro/hooks/kiro-familiars-bridge.json`. Retitle `kiroFamiliars.connectHooks` to "Kiro Familiars: Connect Kiro hooks" and add `kiroFamiliars.removeHooks` titled "Kiro Familiars: Remove Kiro hooks". Both appear in the command palette. Drop "A later feature reads this setting." from the `approvalGate` description. No new setting.
- UI entry points (1.12, 2.6): `RoomMenu.tsx` gets "Connect Kiro hooks" (existing item, renamed) and "Remove Kiro hooks" (`hooks:remove`); `familiarsView.ts` gets the same two actions.

## Error Handling

| Condition | Behaviour | Requirement |
|---|---|---|
| Node missing at Connect | Message names Node.js, nothing written. | 1.2 |
| Restricted Mode or no folder at Connect | Message, nothing written. | 1.10, 1.11 |
| Stdin is not JSON, no `cwd`, no fresh heartbeat, no `session_id` | Exit 0, no output, no write. | 6.3, 6.4, 7.8 |
| Any unexpected bridge error | Caught at top level, exit 0, no output. | 6.5 |
| Bridge cannot copy a file | That file has no `.bin`; Undo (later spec) reports it as not undone. The tool is never blocked. | 8 |
| Decision file is not valid or has no valid answer | Ignored; the bridge keeps waiting. | 12.13 |
| Heartbeat stale or panel closed while waiting | `approval_expired`, no output; Kiro shows its own prompt. | 12.11 |
| No decision in 585 seconds | `approval_expired`, no output. | 12.10 |
| `writeDecision` fails | Toast with the reason; request stays pending. | 13.7 |
| `requestId` not a UUID-shaped string | `writeDecision` refuses to write. | 13.7 |
| Event line is bad JSON or the wrong shape | Skipped by the watcher. | 9.5 |
| Event log shrinks | Watcher restarts at 0. | 9.3 |
| Event for a session that is gone | A new familiar is created (a hook session that was signed off and then speaks again). | 10.2 |

## Testing Strategy

Tests follow `.kiro/steering/testing.md`: this spec adds only `tests/hookBridge.test.ts` with the cases listed in Requirement 16.2, and everything else is checked by hand.
