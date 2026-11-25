# Requirements Document

> **Later change: room assignment.** This spec describes the first, automatic room model (Requirement 5 and the Room, Slot and Theme glossary entries). Rooms were changed afterwards: they start as closed wings, and the user assigns any folder, inside or outside the workspace, to a slot. See the commits `a8d9fce` (rooms: assign any folder to a room) and `7dca8c0` (rooms: start empty, closed wing look), and `src/shared/rooms.ts`. The text below is kept as written.

## Introduction

Kiro Familiars keeps all of its state in one core, `src/shared/studioCore.ts`. The same core runs unchanged in the extension host and in a browser preview, through small adapters. The webview renders full snapshots and sends typed messages; it never changes state itself. This spec covers the core, the message protocol, the status rules, rooms, notes, the Rule of 4, the demo runner, persistence, the browser preview, and a simple debug view with a status bar item. The real canvas world is a later spec.

## Glossary

- **Studio_Core**: The module `src/shared/studioCore.ts` that owns all state and handles every webview message.
- **Adapter**: An object passed to the Studio_Core that supplies host abilities: posting messages, persisting data, reading folders, and starting runners.
- **Host**: The environment that creates the Studio_Core with an Adapter: the Extension_Host or the Preview_Host.
- **Extension_Host**: The VS Code extension process (`src/extension/`).
- **Preview_Host**: The browser host in `src/preview/browserHost.ts` that runs the Studio_Core with an in-memory Adapter and the Demo_Runner.
- **Webview**: The React page that renders snapshots and sends messages.
- **Snapshot**: The complete state of the Studio_Core, posted to the Webview as a `state:snapshot` message.
- **Protocol**: The typed message unions in `src/shared/protocol.ts`.
- **Effect_Message**: A one-shot host-to-webview message that is not state, such as playing the bell in a room or showing a toast.
- **Room**: A top-level workspace folder, or the workspace root, pinned to a slot from 0 to 3.
- **Slot**: A position from 0 to 3 that holds at most one Room.
- **Theme**: The label of a Room, one of docs, tests, frontend, backend, or general.
- **Note**: A task pinned to a Room's task board, with a title, a prompt, and a state of queued or started.
- **Session**: One agent run, with an id, a Room or none, a task, a runner, a state, a status line, a log, touched files, and diff stats.
- **Runner**: The source of a Session: `kiro-cli`, `kiro-hook`, or `demo`.
- **Session_State**: One of spawning, hood-reveal, walking-to-board, picking-up-note, walking-to-desk, thinking, reading, editing, running-command, waiting-approval, error-recovery, done, in-review, celebrating, departing.
- **Still_Working**: The predicate that is true for every Session_State except done, in-review, celebrating, and departing.
- **Room_Status**: One of approval, ready, error, working, summoning, idle.
- **Status_Module**: The module `src/shared/status.ts`.
- **Rule_Of_4**: The limit on how many Still_Working Sessions may run at once, given by `maxFocusSlots` (default 4).
- **Overdrive**: A flag on a Note that lets it start past the Rule_Of_4.
- **Demo_Runner**: A fake agent that runs on timers and needs neither kiro-cli nor credits.
- **Approval_Request**: A pause in a Session that asks the user to allow or deny a command.
- **Focus_Stats**: Counters for completed today, completed per Room id, protected wait seconds, return-to-code times, mugs delivered, handoffs, and undos.
- **Game_State**: The saved state of the wait-time games.
- **Preferences**: User settings that persist, currently reduced motion.
- **Debug_View**: A temporary Webview page that lists Rooms, Sessions and buttons so Snapshot changes are visible.
- **Status_Bar_Item**: The VS Code status bar entry owned by the Extension_Host.

## Requirements

### Requirement 1: Single Core Shared by Both Hosts

**User Story:** As a developer, I want one core that runs in the extension and in the browser preview, so that behaviour is identical and never duplicated.

#### Acceptance Criteria

1. THE Studio_Core SHALL own all Rooms, Notes, Sessions, notifications, Game_State, Focus_Stats and config.
2. THE Studio_Core SHALL contain no import of `vscode` and no reference to the DOM.
3. THE Studio_Core SHALL receive posting messages, persisting data, reading folders and starting Runners only through an Adapter.
4. THE Extension_Host and THE Preview_Host SHALL each run the same Studio_Core module without a second copy.
5. WHEN the Studio_Core changes state, THE Studio_Core SHALL post a complete Snapshot through the Adapter before the change finishes.
6. WHEN the Studio_Core needs the Webview to play a one-shot effect, THE Studio_Core SHALL post an Effect_Message separate from the Snapshot.
7. THE Studio_Core SHALL hold config values for the `kiroFamiliars` settings, with `maxFocusSlots` defaulting to 4.

### Requirement 2: Typed Message Protocol

**User Story:** As a developer, I want typed messages between host and webview, so that the webview never changes state itself.

#### Acceptance Criteria

1. THE Protocol SHALL define the webview-to-host message union and the host-to-webview message union in `src/shared/protocol.ts`.
2. THE Webview SHALL change state only by sending a message from the webview-to-host union.
3. WHEN the Webview signals that it is ready, THE Studio_Core SHALL post a Snapshot.
4. IF the Studio_Core receives a message whose type is not in the Protocol, THEN THE Studio_Core SHALL ignore the message and leave state unchanged.
5. WHEN the Studio_Core handles a Webview message that fails, THE Studio_Core SHALL post a toast Effect_Message with a plain-language reason.

### Requirement 3: Sessions and Session States

**User Story:** As a user, I want each agent run tracked with a clear state, so that I can see what every agent is doing.

#### Acceptance Criteria

1. THE Studio_Core SHALL store for each Session an id, a Room id or none, a task, a Runner, a Session_State, a status line, a log, a list of touched files, and diff stats of lines added and lines removed per file.
2. WHEN a log entry is added to a Session, THE Studio_Core SHALL keep only the last 60 entries.
3. WHEN a file is reported as touched, THE Studio_Core SHALL add the file path to the Session's touched files once.
4. WHEN diff stats are reported for a file, THE Studio_Core SHALL replace that file's added and removed counts in the Session.
5. THE Studio_Core SHALL accept only the Runners kiro-cli, kiro-hook and demo.
6. WHEN a Session has no Room, THE Studio_Core SHALL keep the Session with a Room id of none until a Room is assigned.

### Requirement 4: Status Rules in One Place

**User Story:** As a developer, I want the working predicate and room priority defined once, so that every part of the app agrees.

#### Acceptance Criteria

1. THE Status_Module SHALL be the only module that defines the Still_Working predicate.
2. THE Status_Module SHALL be the only module that defines the Room_Status priority: approval, then ready, then error, then working, then summoning, then idle.
3. THE Status_Module SHALL derive the Room_Status of a Room from the Session_State values of the Sessions in that Room.
4. THE Status_Module SHALL define for each Room_Status a lantern glass colour and a plaque text from art-direction.md: NEEDS YOUR NOD, READY FOR REVIEW, HIT A SNAG, N AT WORK, SUMMONING, QUIET.
5. WHEN the Room_Status is working, THE Status_Module SHALL produce a plaque text that replaces N with the count of Still_Working Sessions in the Room.
6. THE Status_Module SHALL provide a function that classifies a tool name or tool kind as reading, editing, running a command, or thinking.
7. WHEN the tool name or kind is not recognised, THE Status_Module SHALL classify it as thinking.
8. THE Studio_Core SHALL count Still_Working Sessions only through the Status_Module predicate.

### Requirement 5: Rooms from Workspace Folders

**User Story:** As a user, I want each top-level folder to become a room, so that my agents are organised by where they work.

#### Acceptance Criteria

1. WHEN the Studio_Core builds Rooms, THE Studio_Core SHALL read the top-level folders of the first workspace folder through the Adapter.
2. THE Studio_Core SHALL skip folders whose name starts with a dot and folders named node_modules, dist, dist-tests, out, build, coverage, .venv or venv.
3. THE Studio_Core SHALL pin at most 4 Rooms, to Slots 0 to 3 in folder order.
4. WHILE fewer than 4 folders remain after skipping, THE Studio_Core SHALL add the workspace root as a Room named "(root)".
5. WHILE no folders remain after skipping, THE Studio_Core SHALL make the workspace root the only Room.
6. THE Studio_Core SHALL assign each Room the first matching Theme among docs, tests, frontend and backend, found as a whole word in the folder name, and general when none matches.
7. WHEN the user pins a Room to a different Slot, THE Studio_Core SHALL move the Room to that Slot and keep every Room in exactly one Slot.
8. WHEN the user creates a Room folder from the panel, THE Studio_Core SHALL remove characters that are not allowed in file names and any leading dots from the name, create the folder through the Adapter, and add the Room.
9. IF the cleaned name of a new Room folder is empty, THEN THE Studio_Core SHALL create no folder and post a toast Effect_Message that asks for a different name.
10. THE Studio_Core SHALL keep Rooms, Notes and Sessions in memory only.

### Requirement 6: Notes and Starting Work

**User Story:** As a user, I want to pin notes to a room and start or queue them, so that agents work on my tasks in order.

#### Acceptance Criteria

1. WHEN the user creates a Note, THE Studio_Core SHALL use the given title, or the first 44 characters of the prompt when no title is given.
2. WHEN the user creates a Note with the start-now option, THE Studio_Core SHALL start the Note at once.
3. WHEN the user creates a Note without the start-now option, THE Studio_Core SHALL queue the Note in its Room.
4. WHEN the user starts a queued Note, THE Studio_Core SHALL start the Note.
5. WHEN the user deletes a queued Note, THE Studio_Core SHALL remove the Note.
6. IF the user deletes a Note that is not queued, THEN THE Studio_Core SHALL leave the Note in place and post a toast Effect_Message.
7. WHEN the current Note of a Room is signed off, THE Studio_Core SHALL start the oldest queued Note of that Room.
8. WHEN a Note starts, THE Studio_Core SHALL create a Session for the Note in the Note's Room.

### Requirement 7: Rule of 4

**User Story:** As a user, I want a gentle limit on parallel agents, so that I can keep track of them.

#### Acceptance Criteria

1. IF starting a Note would make more than `maxFocusSlots` Sessions Still_Working, THEN THE Studio_Core SHALL refuse to start the Note and post a toast Effect_Message that suggests queueing the Note.
2. WHEN a Note has the Overdrive flag, THE Studio_Core SHALL start the Note without applying the Rule_Of_4.
3. THE Studio_Core SHALL count only Still_Working Sessions toward the Rule_Of_4.
4. WHEN a Note is refused by the Rule_Of_4 and was created with the start-now option, THE Studio_Core SHALL queue the Note in its Room.
5. WHEN the user adds a demo agent with the demo agent command, THE Studio_Core SHALL start the Demo_Runner even when the Rule_Of_4 is exceeded.

### Requirement 8: Demo Runner

**User Story:** As a user, I want a fake agent, so that I can try everything without kiro-cli and without credits.

#### Acceptance Criteria

1. WHEN the Demo_Runner starts, THE Demo_Runner SHALL move its Session through arrival, reading, thinking, editing at least two files, running a command, and done on chained timers over about 30 seconds.
2. WHEN the Demo_Runner reaches done, THE Demo_Runner SHALL report fake added and removed line counts for each touched file.
3. WHEN the Demo_Runner is the second, fourth or any later even-numbered demo started, THE Demo_Runner SHALL raise an Approval_Request to run `npm test` before the command step.
4. WHEN the task prompt contains the word deploy, delete, install or push, THE Demo_Runner SHALL raise an Approval_Request to run `npm test` before the command step.
5. WHILE an Approval_Request is open, THE Demo_Runner SHALL hold its Session in the waiting-approval state and advance no timer.
6. WHEN the user approves an Approval_Request, THE Demo_Runner SHALL run the command step and continue to done.
7. WHEN the user denies an Approval_Request, THE Demo_Runner SHALL skip the command step and continue to done.
8. WHEN the user runs the demo agent command, THE Studio_Core SHALL drop a demo Session into the chosen Room.
9. WHEN a Session ends or is cancelled, THE Demo_Runner SHALL cancel its pending timers.

### Requirement 9: Persistence

**User Story:** As a user, I want my game progress, stats and preferences to survive reloads, so that nothing I care about is lost.

#### Acceptance Criteria

1. THE Studio_Core SHALL persist only Game_State, Focus_Stats and Preferences, through the Adapter, under versioned keys.
2. WHEN the Studio_Core loads saved data, THE Studio_Core SHALL merge the saved values over the defaults field by field.
3. IF saved data is missing or is not an object, THEN THE Studio_Core SHALL use the defaults.
4. WHEN the Studio_Core receives a `minigame:patch` message, THE Studio_Core SHALL shallow-merge the patch into only the slice of the named game and persist the result.
5. WHEN the local day changes, THE Studio_Core SHALL reset the completed-today count in Focus_Stats to 0.
6. THE Studio_Core SHALL record in Focus_Stats the completed-today count, the completed count per Room id, protected wait seconds, return-to-code times, mugs delivered, handoffs and undos.
7. WHEN a Note is signed off, THE Studio_Core SHALL add 1 to the completed-today count and to the completed count of the Note's Room.
8. THE Studio_Core SHALL write no run-time file under `.kiro/`.

### Requirement 10: Browser Preview

**User Story:** As a developer, I want to run the core in a browser, so that I can take screenshots and share a try-it link.

#### Acceptance Criteria

1. WHEN the user runs `npm run preview`, THE preview script SHALL build the project and serve the Webview at http://127.0.0.1:4173.
2. WHERE the environment variable PORT is set, THE preview script SHALL serve on that port.
3. THE Preview_Host SHALL run the Studio_Core and the Demo_Runner in the browser with an in-memory Adapter.
4. THE Preview_Host SHALL provide sample Rooms named docs, frontend, backend and tests.
5. IF the chosen port is in use, THEN THE preview script SHALL print the port and exit with a non-zero code.

### Requirement 11: Debug View and Status Bar

**User Story:** As a developer, I want a simple view and a status bar item, so that I can see Snapshot changes before the real world exists.

#### Acceptance Criteria

1. THE Debug_View SHALL render from the latest Snapshot above the existing placeholder page.
2. THE Debug_View SHALL show each Room with its Room_Status plaque text.
3. THE Debug_View SHALL show each Session with its Session_State and status line.
4. WHEN the user presses the start demo agent button, THE Debug_View SHALL send a demo agent message for the chosen Room.
5. WHILE a Session is in the waiting-approval state, THE Debug_View SHALL show approve and deny buttons for that Session.
6. WHEN the user presses approve or deny, THE Debug_View SHALL send the matching message for that Session.
7. WHILE at least one Session is in the done state, THE Status_Bar_Item SHALL show the count of ready Sessions in the form "N ready".
8. WHILE no Session is in the done state, THE Status_Bar_Item SHALL show the form "N/M working", where N is the count of Still_Working Sessions and M is `maxFocusSlots`.
9. WHEN the user selects the Status_Bar_Item, THE Extension_Host SHALL open the panel.
