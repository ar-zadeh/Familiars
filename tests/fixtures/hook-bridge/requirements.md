# Requirements Document

## Introduction

This spec makes Kiro Familiars see real Kiro chats and lets the user answer Kiro's permission prompts from the game. It has two parts.

Part 1 observes chats. A Connect command installs Kiro hooks that run a small Bridge_Script. While Kiro Familiars is open, the Bridge_Script appends one compact line per hook event to a run-time event log. A Watcher in the extension host reads the log, and the studio core turns the events into familiars (sessions), each placed in a room by the paths it touches.

Part 2 is the approval gate. When Kiro would ask permission, the Bridge_Script records an approval request, waits for a decision file, and answers Kiro with allow or deny. The game shows the request as a rose lantern, a rose calling card, a dossier prompt and a VS Code notification.

Payload field names come from the recordings in tests/fixtures/kiro-hooks/ and tests/fixtures/README.md: `session_id`, `cwd`, `hook_event_name`, `tool_name`, `tool_input.path` (relative to `cwd`), `tool_input.command`, `prompt`, and `permission.{capability, resource, command}`. The answer format for PermissionRequest comes from the kiro-platform steering file.

Fixed values come from tech.md, structure.md, product.md, testing.md and kiro-platform.md. The assumptions below cover values the request left open.

**Out of scope:** the Review dossier's diff and Undo (this spec only stores the baselines that Undo needs later), the Build → Review handoff, the Spec Grimoire, games, the canvas drawing of new poses beyond the states named here, and any change to the kiro-cli runner other than passing two environment variables.

**Assumptions:**
- The Bridge_Script, the heartbeat and the event log use only Node built-ins, as tech.md requires.
- A "turn" is one user prompt and the agent work that follows until Stop. The turn number counts up per hook session, starting at 1 on its first event.
- `node` is considered runnable when `node --version` exits with status 0.
- Hook categories are `session`, `prompt`, `task`, `stop`, `read`, `write`, `shell`, `web`, `mcp` and `permission`. The PreToolUse hooks pass the last five tool categories as the first command-line argument; the other triggers pass their own name as the category.
- Target paths are resolved against `cwd` and stored relative to the workspace root, using `/` separators.
- The PreTaskExec and PostTaskExec hooks are installed as the request asks, though no recording of them exists. The bridge records them as events and the core treats them as activity only.
- Approval request ids are the UUID text that the Bridge_Script generates. Decision file names are exactly `<requestId>.json`.
- The kiro-cli runner already exists. The runner passes `KIRO_FAMILIARS_SESSION` (our session id) and `KIRO_FAMILIARS_TRUST_ALL` (`1` or `0`) in the environment of each run it launches.
- A hook session is a Kiro chat identified by its `session_id`. A familiar is the character shown for one session.

Every acceptance criterion except those covered by tests/hookBridge.test.ts is checked by hand, as testing.md requires. This spec adds only that one test file. Every other test task is optional.

## Glossary

- **Extension**: The Kiro Familiars extension host code.
- **Studio_Core**: The state logic in src/shared/studioCore.ts, which owns all state and posts a full `state:snapshot` after each change.
- **Bridge_Script**: The hook command built from src/bridge/hookBridge.ts to dist/hook-bridge.cjs, which Kiro runs for each hook event.
- **Installed_Bridge**: The copy of the Bridge_Script at .kiro/kiro-familiars/hook-bridge.cjs in the workspace.
- **Bridge_Hook_File**: The file .kiro/hooks/kiro-familiars-bridge.json.
- **Approval_Hook_File**: The file .kiro/hooks/kiro-familiars-approval.json.
- **Connect_Command**: The command titled "Kiro Familiars: Connect Kiro hooks", also offered as a menu item in the ⋯ menu and as an entry in the Activity Bar view.
- **Remove_Command**: The command titled "Kiro Familiars: Remove Kiro hooks", offered in the same three places as the Connect_Command.
- **Runtime_Folder**: The folder `<os.tmpdir()>/kiro-familiars/<key>`, where `<key>` is the first 16 hex digits of the SHA-256 of the workspace root as computed by Runtime_Key.
- **Runtime_Key**: The function `runtimeKey(workspacePath)` in src/shared/runtimeKey.ts. It resolves the path, removes trailing separators, converts `\` to `/` and lower-cases the path on Windows, and returns the key.
- **Heartbeat**: The file heartbeat.json in the Runtime_Folder, holding `{ at, pid, approvalGate, panelOpen }`.
- **Fresh_Heartbeat**: A Heartbeat whose `at` time is less than 15 seconds before the current time.
- **Event_Log**: The file events.jsonl in the Runtime_Folder, with one JSON object per line.
- **Baselines_Folder**: The folder baselines/<session>/<turn>/ in the Runtime_Folder, holding copies of files and an index.json.
- **Decisions_Folder**: The folder decisions/ in the Runtime_Folder, holding one `<requestId>.json` file per answered approval request.
- **Watcher**: The Extension component that reads new lines from the Event_Log.
- **Hook_Session**: A Kiro chat identified by the `session_id` in hook payloads.
- **Own_Session**: A run that Kiro Familiars launched through the kiro-cli runner. Its hook events carry our session id in `KIRO_FAMILIARS_SESSION`.
- **Familiar**: The character shown for one session in the studio.
- **Room**: A top-level workspace folder shown in the studio. The existing room model in src/shared/rooms.ts defines which folders are rooms.
- **Approval_Gate_Setting**: The setting kiroFamiliars.approvalGate.
- **Trust_All_Setting**: The setting kiroFamiliars.trustAllTools.
- **Approval_Request**: One PermissionRequest hook event that the Bridge_Script has recorded and is waiting to answer.
- **Rose_Card**: The rose calling card "<Name> asks to <action>" with Approve and Deny buttons.
- **Safety_Timer**: The 2.5-second timer after which the Bridge_Script exits with status 0 when it is not waiting for an approval decision.
- **Panel**: The Kiro Familiars webview panel from the extension-shell spec.

## Requirements

### Requirement 1: Connect Kiro hooks

**User Story:** As a vibe coder, I want one command that installs the Kiro hooks, so that my Kiro chats appear as familiars.

#### Acceptance Criteria

1. WHEN the user runs the Connect_Command, THE Extension SHALL run `node --version` before writing any file.
2. IF `node --version` does not exit with status 0, THEN THE Extension SHALL write no file, show a message that names Node.js as missing and says that no hooks were installed, and leave existing files unchanged.
3. WHEN `node --version` exits with status 0, THE Extension SHALL copy dist/hook-bridge.cjs to .kiro/kiro-familiars/hook-bridge.cjs in the workspace root.
4. WHEN `node --version` exits with status 0, THE Extension SHALL write the Bridge_Hook_File with version "v1" and one command hook for each of SessionStart, UserPromptSubmit, PreTaskExec, PostTaskExec and Stop.
5. WHEN `node --version` exits with status 0, THE Extension SHALL write into the Bridge_Hook_File five PreToolUse command hooks whose matchers are `read`, `write`, `shell`, `web` and `@mcp`.
6. THE Extension SHALL write each hook command so that it runs the Installed_Bridge with `node` and passes the hook category as the first argument.
7. THE Extension SHALL write each Bridge_Hook_File hook with a timeout of 5 seconds.
8. WHEN the Connect_Command succeeds, THE Extension SHALL show a message that lists the files it wrote.
9. WHEN the Connect_Command runs and the Bridge_Hook_File and the Installed_Bridge already exist, THE Extension SHALL replace both with the current versions and write nothing else.
10. WHILE the workspace is in Restricted Mode, THE Extension SHALL leave the Connect_Command's files unwritten and show a message that the workspace must be trusted first.
11. WHILE no workspace folder is open, THE Extension SHALL leave the Connect_Command's files unwritten and show a message that a workspace folder is required.
12. THE Extension SHALL offer the Connect_Command in the command palette, in the ⋯ menu and in the Activity Bar view.

### Requirement 2: Remove Kiro hooks

**User Story:** As a vibe coder, I want to remove exactly what Kiro Familiars installed, so that my workspace returns to its earlier state.

#### Acceptance Criteria

1. WHEN the user runs the Remove_Command, THE Extension SHALL delete the Bridge_Hook_File, the Approval_Hook_File and the Installed_Bridge, for each of these that exists.
2. WHEN the Remove_Command deletes the Installed_Bridge, THE Extension SHALL delete the folder .kiro/kiro-familiars only if the folder is empty afterwards.
3. THE Extension SHALL leave every other file under .kiro/ unchanged during the Remove_Command.
4. WHEN the Remove_Command finishes, THE Extension SHALL stop writing the Heartbeat and delete the Heartbeat.
5. IF none of the three files exists, THEN THE Extension SHALL show a message that no Kiro Familiars hooks are installed and change nothing.
6. THE Extension SHALL offer the Remove_Command in the command palette, in the ⋯ menu and in the Activity Bar view.

### Requirement 3: Activation when hooks exist

**User Story:** As a vibe coder, I want the extension to start itself in a workspace where I connected the hooks, so that my familiars appear without opening the panel first.

#### Acceptance Criteria

1. THE Extension SHALL declare an activation event for a workspace that contains .kiro/hooks/kiro-familiars-bridge.json.
2. WHEN the Extension activates and the Bridge_Hook_File exists, THE Extension SHALL start the Heartbeat and the Watcher.
3. WHEN the Extension activates and the Bridge_Hook_File does not exist, THE Extension SHALL leave the Heartbeat and the Watcher stopped.
4. WHEN the Connect_Command succeeds, THE Extension SHALL start the Heartbeat and the Watcher without a window reload.

### Requirement 4: Runtime key

**User Story:** As a developer, I want the extension and the Bridge_Script to compute the same Runtime_Folder, so that they find each other on every platform.

#### Acceptance Criteria

1. THE Runtime_Key SHALL return the first 16 hexadecimal digits of the SHA-256 of the resolved workspace path with trailing separators removed.
2. WHILE the platform is Windows, THE Runtime_Key SHALL convert `\` to `/` and lower-case the path before hashing, so that `C:\Repo` and `c:/repo/` give the same key.
3. THE Runtime_Key SHALL live in src/shared/runtimeKey.ts and use no `vscode` module and no DOM.
4. THE Extension and the Bridge_Script SHALL both compute the Runtime_Folder as `<os.tmpdir()>/kiro-familiars/<key>`.
5. THE Extension SHALL write no run-time file under .kiro/.

### Requirement 5: Heartbeat

**User Story:** As a vibe coder, I want Kiro to ignore the hooks when Kiro Familiars is closed, so that a cloned repo with these hooks never slows Kiro down.

#### Acceptance Criteria

1. WHILE the Bridge_Hook_File exists and the Extension is active, THE Extension SHALL write the Heartbeat every 5 seconds with the fields `at`, `pid`, `approvalGate` and `panelOpen`.
2. THE Extension SHALL set `approvalGate` in the Heartbeat to the current value of the Approval_Gate_Setting.
3. THE Extension SHALL set `panelOpen` in the Heartbeat to true while the Panel is open and to false otherwise.
4. WHEN the value of the Approval_Gate_Setting changes, or the Panel opens or closes, THE Extension SHALL write the Heartbeat at once.
5. WHEN the Extension deactivates, THE Extension SHALL delete the Heartbeat.
6. THE Extension SHALL write the Heartbeat to a temporary file and rename it into place, so that a reader never sees a partial file.

### Requirement 6: Bridge script exits early when Kiro Familiars is closed

**User Story:** As a vibe coder, I want the Bridge_Script to do nothing unless Kiro Familiars is open, so that Kiro stays fast and no stray files appear.

#### Acceptance Criteria

1. WHEN Kiro runs the Bridge_Script, THE Bridge_Script SHALL read the JSON payload from stdin.
2. WHEN the payload has a `cwd`, THE Bridge_Script SHALL look for a Runtime_Folder with a Fresh_Heartbeat for `cwd`, then for each parent folder of `cwd` in turn.
3. IF no Fresh_Heartbeat is found, THEN THE Bridge_Script SHALL exit with status 0, print nothing and write nothing.
4. IF the stdin content is not valid JSON, THEN THE Bridge_Script SHALL exit with status 0, print nothing and write nothing.
5. THE Bridge_Script SHALL exit with status 0 on every path, including after an unexpected error.
6. THE Bridge_Script SHALL print nothing to stdout or stderr except an approval answer under Requirement 12.
7. WHEN the Safety_Timer expires and the Bridge_Script is not waiting for an approval decision, THE Bridge_Script SHALL exit with status 0.
8. THE Bridge_Script SHALL use only Node built-in modules.

### Requirement 7: Event log lines

**User Story:** As a developer, I want each hook event recorded as one small line, so that the extension can follow Kiro chats without reading private content.

#### Acceptance Criteria

1. WHEN a Fresh_Heartbeat is found and the trigger is not PermissionRequest, THE Bridge_Script SHALL append exactly one JSON line to the Event_Log.
2. THE Bridge_Script SHALL write in each Event_Log line only these fields: time, event type, trigger, category, session id, our session id, target paths, tool name, command, prompt summary.
3. THE Bridge_Script SHALL take our session id from the environment variable KIRO_FAMILIARS_SESSION, and leave the field empty when the variable is unset.
4. THE Bridge_Script SHALL cut the command to 200 characters and the prompt summary to 240 characters.
5. WHEN a payload carries `tool_input.path`, THE Bridge_Script SHALL resolve it against `cwd` and store it relative to the workspace root.
6. WHEN the trigger is UserPromptSubmit, THE Bridge_Script SHALL build the prompt summary from `payload.prompt` and ignore the USER_PROMPT environment variable.
7. THE Bridge_Script SHALL leave the raw payload, `tool_response` and file contents out of the Event_Log.
8. IF the payload has no `session_id`, THEN THE Bridge_Script SHALL write no Event_Log line.
9. THE Bridge_Script SHALL create the Runtime_Folder and the Event_Log when they do not exist, only after a Fresh_Heartbeat is found.

### Requirement 8: Baselines before a write

**User Story:** As a vibe coder, I want the original of each file saved before an agent changes it, so that Undo can restore it later.

#### Acceptance Criteria

1. WHEN the trigger is PreToolUse with the category `write`, THE Bridge_Script SHALL copy each target file that lies inside the workspace into the Baselines_Folder before the tool runs.
2. WHEN a target file is larger than 1 MB, THE Bridge_Script SHALL skip the copy and record its `existed` and `size` in the index.
3. WHEN a target file name starts with `.env`, THE Bridge_Script SHALL skip the copy and record its `existed` and `size` in the index.
4. WHEN a target file lies outside the workspace, THE Bridge_Script SHALL skip the copy and leave it out of the index.
5. WHEN a target file does not exist, THE Bridge_Script SHALL record it in the index with `existed` false.
6. WHEN a baseline for the same path already exists in the same Baselines_Folder, THE Bridge_Script SHALL keep the earlier copy.
7. THE Bridge_Script SHALL write index.json in the Baselines_Folder as a list of `{ path, existed, size }` entries.
8. THE Bridge_Script SHALL copy the file bytes unchanged, so that a file in any encoding is restored byte for byte.
9. WHEN the trigger is PreToolUse with a category other than `write`, THE Bridge_Script SHALL copy no file.

### Requirement 9: Event watcher

**User Story:** As a vibe coder, I want new events to reach the studio quickly, so that the familiars move while the agent works.

#### Acceptance Criteria

1. WHEN the Watcher starts, THE Watcher SHALL begin reading at the current end of the Event_Log.
2. WHILE the Watcher runs, THE Watcher SHALL read new complete lines when the Event_Log changes, and also every 650 milliseconds.
3. WHEN the Event_Log becomes shorter than the position the Watcher has read, THE Watcher SHALL restart reading from the start of the file.
4. WHEN the Event_Log does not exist, THE Watcher SHALL keep running and start reading when the file appears.
5. WHEN a line is not valid JSON, THE Watcher SHALL skip the line and continue.
6. WHEN the last line in the file has no line break yet, THE Watcher SHALL wait for the rest of the line before reading it.
7. WHEN the Extension deactivates or the Remove_Command runs, THE Watcher SHALL stop its file watch and its timer.

### Requirement 10: Sessions from hook events

**User Story:** As a vibe coder, I want each Kiro chat to become one familiar in the right room, so that I can tell what each agent is doing.

#### Acceptance Criteria

1. IF an event has no session id, THEN THE Studio_Core SHALL drop the event.
2. WHEN an event carries a Hook_Session id that the Studio_Core has not seen, THE Studio_Core SHALL create a Familiar for that session with no Room.
3. WHEN an event carries a target path inside a Room and the Familiar has no Room, THE Studio_Core SHALL assign the Familiar to the Room with the longest matching folder path.
4. WHEN a write event carries a target path inside a Room other than the Familiar's Room, THE Studio_Core SHALL move the Familiar to that Room.
5. WHEN a read, web, shell or other non-write event carries a target path inside a Room other than the Familiar's Room, THE Studio_Core SHALL keep the Familiar in its Room.
6. WHILE a Familiar has no Room, THE Studio_Core SHALL leave it undrawn at any table.
7. WHEN a UserPromptSubmit event arrives for a session that is finished, THE Studio_Core SHALL start a new turn for that session.
8. WHEN a Stop event arrives, THE Studio_Core SHALL finish the current turn of that session.
9. THE Studio_Core SHALL finish a turn only on a Stop event.
10. WHEN a read event arrives, THE Studio_Core SHALL show the Familiar reading, WHEN a write event arrives, editing, and WHEN a shell event arrives, running a command, as status.ts and the character states define them.
11. WHEN an event carries our session id and the id belongs to an Own_Session, THE Studio_Core SHALL update that Own_Session and create no second Familiar.
12. WHEN an Own_Session's hook session id first appears, THE Studio_Core SHALL link it to that Own_Session, so that later events with the same hook session id update the same Familiar.
13. THE Studio_Core SHALL post a full `state:snapshot` after each event it applies.
14. THE Studio_Core SHALL decide whether an agent is working only through the one definition in src/shared/status.ts.
15. THE Studio_Core SHALL run unchanged in the extension host and in the browser preview, and THE Extension SHALL deliver events to it through the host adapter.

### Requirement 11: Approval hook installation

**User Story:** As a vibe coder, I want the approval hook installed only when I want the gate, so that Kiro behaves normally otherwise.

#### Acceptance Criteria

1. WHILE the Approval_Gate_Setting is on, WHEN the Connect_Command succeeds, THE Extension SHALL write the Approval_Hook_File with one PermissionRequest command hook that runs the Installed_Bridge with the category `permission` and has a timeout of 600 seconds.
2. WHILE the Approval_Gate_Setting is off, WHEN the Connect_Command succeeds, THE Extension SHALL write no Approval_Hook_File and delete an Approval_Hook_File that it wrote earlier.
3. WHEN the Approval_Gate_Setting changes while the Bridge_Hook_File exists, THE Extension SHALL write or delete the Approval_Hook_File to match the new value.

### Requirement 12: Bridge answers permission requests

**User Story:** As a vibe coder, I want Kiro to wait for my answer from the game, so that I approve each risky action from one place.

#### Acceptance Criteria

1. WHEN the trigger is PermissionRequest, THE Bridge_Script SHALL answer only while the Heartbeat is fresh, `approvalGate` is true and `panelOpen` is true.
2. IF the Heartbeat is stale, `approvalGate` is false or `panelOpen` is false, THEN THE Bridge_Script SHALL exit with status 0, print nothing and write nothing.
3. IF the environment variable KIRO_FAMILIARS_SESSION is set and KIRO_FAMILIARS_TRUST_ALL is `1`, THEN THE Bridge_Script SHALL exit with status 0, print nothing and write no approval event.
4. WHEN the Bridge_Script answers, THE Bridge_Script SHALL append an `approval_needed` line to the Event_Log with a request id, the tool name, the target paths, the command and a one-line summary.
5. THE Bridge_Script SHALL take the target path from `permission.resource` when `permission.capability` is `fs_write`, and the command from `permission.command` when `permission.capability` is `shell`.
6. WHILE the Bridge_Script waits, THE Bridge_Script SHALL check for Decisions_Folder/<requestId>.json every 250 milliseconds.
7. WHILE the Bridge_Script waits, THE Bridge_Script SHALL re-read the Heartbeat every second.
8. WHEN the decision file says allow, THE Bridge_Script SHALL print `{"hookSpecificOutput":{"decision":{"behavior":"allow"}}}`, delete the decision file and exit with status 0.
9. WHEN the decision file says deny, THE Bridge_Script SHALL print `{"hookSpecificOutput":{"decision":{"behavior":"deny","message":"Denied from Kiro Familiars"}}}`, delete the decision file and exit with status 0.
10. WHEN 585 seconds have passed without a decision, THE Bridge_Script SHALL append an `approval_expired` line, print nothing and exit with status 0.
11. IF the Heartbeat becomes stale or `panelOpen` becomes false while the Bridge_Script waits, THEN THE Bridge_Script SHALL append an `approval_expired` line, print nothing and exit with status 0.
12. THE Bridge_Script SHALL leave the Safety_Timer disarmed while it waits for a decision.
13. IF the decision file is not valid JSON or has no valid answer, THEN THE Bridge_Script SHALL treat it as no decision and keep waiting.

### Requirement 13: Approval in the game

**User Story:** As a vibe coder, I want to see and answer permission prompts in the studio, so that I need not switch back to Kiro.

#### Acceptance Criteria

1. WHEN an `approval_needed` event arrives for a Familiar, THE Studio_Core SHALL set that Familiar to waiting for approval, and THE room status SHALL follow the priority in status.ts, with the plaque text NEEDS YOUR NOD and a rose lantern.
2. WHEN an `approval_needed` event arrives, THE Panel SHALL show a Rose_Card reading "<Name> asks to <action>" with an Approve button and a Deny button.
3. THE Studio_Core SHALL derive `<action>` from the tool and its target, for example "edit src/app.ts" or "run `npm test`", and cut it to one line.
4. WHEN an `approval_needed` event arrives, THE Panel SHALL show the same Approve and Deny buttons in that Familiar's dossier.
5. WHEN an `approval_needed` event arrives, THE Extension SHALL show a VS Code notification with Approve, Deny and Open buttons.
6. WHEN the user presses Open in the notification, THE Extension SHALL open or reveal the Panel with the Familiar's dossier showing.
7. WHEN the user presses Approve or Deny on the Rose_Card, in the dossier or in the notification, THE Extension SHALL write Decisions_Folder/<requestId>.json with the decision allow or deny.
8. WHEN the decision file is written, THE Studio_Core SHALL lower the rose lantern, remove the Rose_Card and the notification, and set the Familiar back to working.
9. WHEN an `approval_expired` event arrives, THE Studio_Core SHALL lower the rose lantern, remove the Rose_Card and the notification, and set the Familiar back to working.
10. IF two Approval_Requests are pending for one Familiar, THEN THE Studio_Core SHALL keep both and show the earliest first.
11. WHEN a Stop event arrives for a session that has a pending Approval_Request, THE Studio_Core SHALL deny the request and clear its Rose_Card.
12. WHEN the user cancels or finishes a session that has a pending Approval_Request, THE Studio_Core SHALL deny the request through the decision file.
13. THE Studio_Core SHALL write the decision files through the host adapter, so that both hosts handle approvals through the same core.
14. THE Panel SHALL keep each Approval_Request's text label alongside its light, so that status is not shown by colour alone.

### Requirement 14: Own runs and the approval gate

**User Story:** As a vibe coder, I want runs that I launch from the game to follow my trust setting, so that trusting all tools does not ask me twice.

#### Acceptance Criteria

1. WHEN the kiro-cli runner launches a run, THE Extension SHALL set KIRO_FAMILIARS_SESSION in the environment of that run to the Own_Session id.
2. WHEN the kiro-cli runner launches a run, THE Extension SHALL set KIRO_FAMILIARS_TRUST_ALL to `1` while the Trust_All_Setting is on and to `0` otherwise.
3. WHILE the Trust_All_Setting is off and the Approval_Gate_Setting is on, THE Extension SHALL let an Own_Session reach the approval gate.
4. WHILE the Trust_All_Setting is on, THE Extension SHALL leave an Own_Session out of the approval gate.

### Requirement 15: Workspace and run-time file rules

**User Story:** As a maintainer, I want the extension to write only what it announces, so that the workspace stays clean and Kiroween rules hold.

#### Acceptance Criteria

1. THE Extension SHALL write the Installed_Bridge, the Bridge_Hook_File and the Approval_Hook_File only when the Connect_Command runs, or when the Approval_Gate_Setting changes while hooks are installed.
2. THE Extension SHALL keep the Heartbeat, the Event_Log, the Baselines_Folder and the Decisions_Folder in the Runtime_Folder and write none of them under .kiro/.
3. THE Extension SHALL leave .kiro/ out of every .gitignore entry that it or the Bridge_Script writes.
4. THE Extension SHALL keep the Bridge_Script free of any network request.

### Requirement 16: Tests for the bridge

**User Story:** As a maintainer, I want the bridge behaviours that could harm files or stall Kiro covered by one test file, so that I can change the bridge safely.

#### Acceptance Criteria

1. THE Toolchain SHALL provide tests/hookBridge.test.ts as the only test file for this spec.
2. THE test file SHALL spawn dist/hook-bridge.cjs with real stdin in a temporary folder and cover exactly these cases: with no Heartbeat the process exits 0 at once and prints and writes nothing; with a Fresh_Heartbeat the process appends exactly one Event_Log line and prints nothing; a `write` PreToolUse copies the target file before the tool changes it; a PermissionRequest while the panel is closed exits at once with no output; on Windows, Runtime_Key gives the same key for `C:\Repo` and `c:/repo/`.
3. THE Toolchain SHALL mark every other test task of this spec as optional.
