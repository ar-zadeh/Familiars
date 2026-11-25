# Implementation Plan: hook-bridge

## Overview

The work goes in this order: shared helpers and the runtime key, then the Bridge_Script and its one test (the test needs `dist/hook-bridge.cjs`), then the hook runtime (installer, heartbeat, watcher), the core's session and approval handling, the approval gate in the extension host, the UI changes, and the final wiring.

Per `.kiro/steering/testing.md`, the only required test task is 2.5, which writes `tests/hookBridge.test.ts`. There are no property-based tests and no other test tasks. Don't run `npm test` or `npm run typecheck` after a task, because the Agent Stop hook runs both. While writing the test in 2.5, run only that file.

## Tasks

- [x] 1. Shared foundations
  - [x] 1.1 Create `src/shared/runtimeKey.ts`
    - Export `runtimeKey(workspacePath)` and `runtimeFolder(workspaceRoot)` as in the design.
    - Resolve the path, strip trailing separators (not from a drive or filesystem root), and on win32 convert `\` to `/` and lower-case. The key is the first 16 hex digits of the SHA-256.
    - Use only `node:crypto`, `node:path` and `node:os`. Don't import it from `studioCore.ts`.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5_

  - [x] 1.2 Create `src/shared/hookEvents.ts`
    - Define `HookLine`, `ApprovalNeededLine`, `ApprovalExpiredLine` and `BridgeEvent`.
    - Implement `parseEventLine`, `clip` and `approvalAction` as pure functions with no imports.
    - _Requirements: 7.2, 7.4, 7.7, 9.5, 13.3_

  - [x] 1.3 Add `hookToolKind` to `src/shared/status.ts` and move `toolStatusLine`
    - `hookToolKind(category)`: read and web give `reading`, write gives `editing`, shell gives `running-command`, anything else gives `thinking`.
    - Move `toolStatusLine` and its helper from `src/extension/streamParser.ts` into `status.ts`, and re-export it from `streamParser.ts`.
    - Leave `isStillWorking` and the room status priority unchanged.
    - _Requirements: 10.10, 10.14_

  - [x] 1.4 Add `roomForPath` to `src/shared/rooms.ts` and extend `PendingApproval` in `src/shared/types.ts`
    - `roomForPath(rooms, relPath)`: longest case-insensitive folder match, else the root room, else `undefined`.
    - `PendingApproval` gains optional `action` and `requestId`.
    - _Requirements: 10.3, 10.4, 13.3_

- [x] 2. Bridge script and its test
  - [x] 2.1 Create `src/bridge/hookBridge.ts`: main flow and event lines
    - Start the 2.5 s Safety_Timer. Read stdin in chunks until `end`. Parse JSON. Find a Fresh_Heartbeat for `cwd` and then each parent.
    - Exit 0 and write nothing when there is no heartbeat, no valid JSON, no `cwd` or no `session_id`.
    - Compute `targetPaths` (relative to the root, `/` separators, outside paths dropped).
    - Create the Runtime_Folder only after a fresh heartbeat. Append exactly one line to `events.jsonl` with the fields in the design. Read `payload.prompt`, not `USER_PROMPT`.
    - Wrap everything in try/catch so every path exits 0. Print nothing except approval answers. Use Node built-ins only and make no network request.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 15.2, 15.4_

  - [x] 2.2 Add baselines to `src/bridge/hookBridge.ts`
    - On PreToolUse with category `write`, before appending the event line, write `baselines/<sid>/<turn>/index.json` and the `<sha256(path).slice(0,16)>.bin` copies with `copyFileSync`.
    - Skip the copy for files over 1 MB and for names starting with `.env`, but still index them. Skip and don't index paths outside the root. Record a missing file with `existed: false`. Keep the earlier entry when a path repeats.
    - Keep the turn number in `baselines/<sid>/turn.json` and bump it on UserPromptSubmit. Write both files through a temp file and rename.
    - Copy nothing for other categories.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9_

  - [x] 2.3 Add the permission flow to `src/bridge/hookBridge.ts`
    - For PermissionRequest: exit 0 with no output and no write unless the heartbeat is fresh and `approvalGate` and `panelOpen` are both true. Exit 0 at once when `KIRO_FAMILIARS_SESSION` is set and `KIRO_FAMILIARS_TRUST_ALL` is `1`.
    - Disarm the Safety_Timer. Append `approval_needed` with a `crypto.randomUUID()` request id, the path from `permission.resource` for `fs_write` and the command for `shell`.
    - Poll `decisions/<rid>.json` every 250 ms. Ignore invalid content. Print the exact allow or deny JSON, delete the file and exit 0.
    - Re-read the heartbeat every second. On expiry after 585 s, or a stale heartbeat or closed panel, append `approval_expired`, print nothing and exit 0.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 12.13, 14.3, 14.4_

  - [x] 2.4 Update `esbuild.config.mjs` to build the real bridge
    - Add `bridgeOptions` (`src/bridge/hookBridge.ts` to `dist/hook-bridge.cjs`, CJS, node18, bundled). Build mode minifies it, and watch mode adds a context.
    - Remove `writeHookBridgePlaceholder` and its calls.
    - Make tests mode also build the bridge to `dist/hook-bridge.cjs` without clearing `dist/`.
    - _Requirements: 6.8_

  - [x] 2.5 Write `tests/hookBridge.test.ts`
    - Use `node:test` and `node:assert/strict`. Spawn `dist/hook-bridge.cjs` with real stdin in a temp folder. Use the payloads in `tests/fixtures/kiro-hooks/` where they fit.
    - Cover exactly these five cases and no others:
      - No heartbeat: exits 0 at once, prints nothing, writes nothing.
      - Fresh heartbeat: appends exactly one event line and prints nothing.
      - A `write` PreToolUse copies the target file before the tool changes it.
      - A PermissionRequest with the panel closed exits at once with no output.
      - On Windows, `runtimeKey` gives the same key for `C:\Repo` and `c:/repo/` (skipped on other platforms).
    - Run only this file while writing it. Don't run the full suite.
    - _Requirements: 16.1, 16.2, 4.2, 6.3, 7.1, 8.1, 12.2_

- [x] 3. Checkpoint - Bridge in place
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. Hook runtime in the extension host
  - [x] 4.1 Create `src/extension/hooks/heartbeat.ts`
    - `Heartbeat` class with `start`, `refresh` and `stop`. It writes `{ at, pid, approvalGate, panelOpen }` every 5 s through a temp file and rename, and deletes the file on `stop`.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_

  - [x] 4.2 Create `src/extension/hooks/watcher.ts`
    - `EventWatcher` with `pos` and `rest`. It starts at the current end of the file (0 when missing), uses `fs.watch` in a try/catch plus a 650 ms poll, resets to 0 on truncation, waits for incomplete lines, skips bad lines with `parseEventLine`, and stops both the watch and the timer on `stop`.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7_

  - [x] 4.3 Create `src/extension/hooks/runtime.ts`
    - `HookRuntime` builds the folder with `runtimeFolder`, truncates `events.jsonl` when over 2 MB, then starts the heartbeat and watcher. It does nothing when it is already running or there is no workspace folder. It exposes `start`, `stop`, `refresh` and `running`.
    - _Requirements: 3.2, 3.3, 3.4, 5.1, 9.7, 15.2_

  - [x] 4.4 Create `src/extension/hooks/installer.ts`
    - `connectHooks`: check for a folder, then trust, then `node --version`. Copy the bridge to `.kiro/kiro-familiars/hook-bridge.cjs`. Write `kiro-familiars-bridge.json` with the 10 hooks (5 triggers plus 5 PreToolUse matchers, timeout 5, relative `node` command). Write or delete `kiro-familiars-approval.json` according to the approval setting (timeout 600). Show a message listing the files written.
    - `removeHooks`: delete the three files that exist, `rmdir` the folder only when empty, and show a message when nothing is installed.
    - `syncApprovalHook` and `isInstalled`. Write nothing else, and add no `.gitignore` entry.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 2.1, 2.2, 2.3, 2.5, 11.1, 11.2, 11.3, 15.1, 15.3_

- [x] 5. Core: protocol, sessions and approvals
  - [x] 5.1 Add the protocol messages and adapter members
    - In `src/shared/protocol.ts` add `hooks:remove` (webview to host) and `effect:open-dossier` (host to webview), and register them in `WEBVIEW_MESSAGE_TYPES` and in `HOST_MESSAGE_TYPES` in `src/webview/bridge.ts`.
    - In the `studioCore.ts` Adapter add the optional `onHookEvent`, `writeDecision`, `connectHooks` and `removeHooks`. Subscribe to `onHookEvent` in the constructor. Handle `hooks:connect` and `hooks:remove` with a toast fallback when the host lacks them.
    - _Requirements: 1.12, 2.6, 10.15, 13.13_

  - [x] 5.2 Implement hook sessions in `src/shared/studioCore.ts`
    - Add `hookLinks` and `sessionFor(event)`: reuse a link, else link an Own_Session by `own`, else create a `kiro-hook` session with no room that starts at once in `thinking`. Drop events with no `sid`. Clean up links in `removeSession`.
    - Assign rooms with `roomForPath`: take the first room found, and move on `write` only.
    - Apply the event table from the design: `UserPromptSubmit` starts a new turn when the session is done and logs `You: <prompt>`. `PreToolUse` uses `hookToolKind` and `toolStatusLine`, and `write` calls `touchFile`. `PreTaskExec` and `PostTaskExec` log only. `Stop` is the only event that finishes a turn. For an Own_Session, only touch files and log.
    - Extract a shared `changeSession` helper so `cardsForChange` and `emit()` run for every event.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 10.12, 10.13, 10.14_

  - [x] 5.3 Implement approvals in `src/shared/studioCore.ts`
    - Add the `approvals` queue and `PendingRequest`. On `approval_needed`, ignore a duplicate `rid`, queue the request, and when it is first, set `pendingApproval` with `action` and `requestId` and move to `waiting-approval` with the status line `Waiting for your nod`. Make the notification text use `pendingApproval.action ?? 'run ' + command`.
    - On `approval_expired`, remove the request and settle. On `approval:answer` with a queued request, call `adapter.writeDecision` and keep the request if it throws. Settle by showing the next request or returning to `priorState`.
    - Add `denyAll`, called on `Stop`, `stopSession`, `removeSession` and runner finish or fail. In `setState`, store the new state in the head request's `priorState` while approvals are pending.
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.7, 13.8, 13.9, 13.10, 13.11, 13.12, 13.13, 13.14_

- [x] 6. Approval gate and host pieces in the extension
  - [x] 6.1 Create `src/extension/approvalGate.ts`
    - `writeDecision(root, requestId, allow)`: check that the id matches `/^[0-9a-f-]{36}$/`, create `decisions/`, write `<id>.tmp`, then rename it to `<id>.json` with `{ v: 1, requestId, decision }`.
    - `ApprovalNotifier.update(snapshot)`: show each new request once with Approve, Deny and Open. Check the request id against the latest snapshot before acting on a click. Run `notifications.hideToasts` when a shown request disappears.
    - _Requirements: 13.5, 13.6, 13.7, 13.8, 13.9_

  - [x] 6.2 Add panel helpers to `src/extension/panel.ts`
    - Add `isPanelOpen`, `onPanelStateChange` (fires on open and dispose) and `focusDossier`, which reveals the Panel, queues `effect:focus-room` and posts `effect:open-dossier` after the webview is ready.
    - _Requirements: 5.3, 5.4, 13.6_

  - [x] 6.3 Update `src/extension/hostAdapter.ts`
    - Keep a listener set and expose `emitHookEvent`. Implement `onHookEvent`. Implement `writeDecision` over `approvalGate.writeDecision`, wrapping a failure in `UserError('Could not send your answer to Kiro. Try again.')`.
    - Implement `connectHooks` and `removeHooks` over the installer, and start or stop the `HookRuntime` on success.
    - _Requirements: 3.4, 10.15, 13.7, 13.13_

  - [x] 6.4 Pass the trust variable in `src/extension/kiroCliRunner.ts`
    - Add `KIRO_FAMILIARS_TRUST_ALL` (`1` or `0`, from the trust setting already read by `startRunner`) next to `KIRO_FAMILIARS_SESSION`. Leave runner `answer()` as a no-op.
    - _Requirements: 14.1, 14.2, 14.3, 14.4_

- [x] 7. UI changes
  - [x] 7.1 Show the request text in `Dossier.tsx` and `CallingCards.tsx`
    - Show `pendingApproval.action` (falling back to `run <command>`) on the Rose_Card and in the dossier, keeping the Approve and Deny buttons and the text label next to the light.
    - _Requirements: 13.2, 13.4, 13.14_

  - [x] 7.2 Add menu items and the dossier effect
    - `RoomMenu.tsx`: rename the item to "Connect Kiro hooks" and add "Remove Kiro hooks" (`hooks:remove`).
    - `App.tsx`: handle `effect:open-dossier` by calling the existing `openDossier(message.sessionId)`.
    - _Requirements: 1.12, 2.6, 13.6_

  - [x] 7.3 Update `src/extension/familiarsView.ts`
    - Rename the Connect entry and add a Remove entry that runs the matching commands.
    - _Requirements: 1.12, 2.6_

- [x] 8. Final wiring
  - [x] 8.1 Wire `src/extension/extension.ts`
    - Build the `HookRuntime` with the root, a state function (approval setting and `isPanelOpen`) and `emitHookEvent`. Start it on activation when the Bridge_Hook_File exists, and stop it on deactivate.
    - Register `kiroFamiliars.connectHooks` and `kiroFamiliars.removeHooks`. Refresh the heartbeat on `onPanelStateChange` and on a change to `kiroFamiliars.approvalGate`, and call `syncApprovalHook` when hooks are installed. Create the `ApprovalNotifier` and feed it from `core.onChange`, with `answer` and `open` wired to the core and `focusDossier`.
    - _Requirements: 3.2, 3.3, 3.4, 5.4, 5.5, 11.3, 13.5, 13.6_

  - [x] 8.2 Update `package.json`
    - Add the activation event `workspaceContains:.kiro/hooks/kiro-familiars-bridge.json`. Retitle `kiroFamiliars.connectHooks` to "Kiro Familiars: Connect Kiro hooks" and add `kiroFamiliars.removeHooks` titled "Kiro Familiars: Remove Kiro hooks", both in the command palette. Remove "A later feature reads this setting." from the `approvalGate` description.
    - _Requirements: 1.12, 2.6, 3.1_

- [x] 9. Final checkpoint - Everything wired
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Task 2.5 is the only required test task. No other test tasks exist in this plan, and there are no property-based tests.
- Don't run `npm test` or `npm run typecheck` after a task. The Agent Stop hook runs both and reports only failures.
- Each task lists the requirements it covers, for traceability.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2"] },
    { "id": 3, "tasks": ["2.3", "2.4"] },
    { "id": 4, "tasks": ["2.5"] },
    { "id": 5, "tasks": ["3"] },
    { "id": 6, "tasks": ["4.1", "4.2", "5.1"] },
    { "id": 7, "tasks": ["4.3", "5.2"] },
    { "id": 8, "tasks": ["4.4", "5.3"] },
    { "id": 9, "tasks": ["6.1", "6.2", "6.4"] },
    { "id": 10, "tasks": ["6.3"] },
    { "id": 11, "tasks": ["7.1", "7.2", "7.3"] },
    { "id": 12, "tasks": ["8.1", "8.2"] },
    { "id": 13, "tasks": ["9"] }
  ]
}
```
