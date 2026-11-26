# Requirements Document

## Introduction

The Night Workshop is a Kiro crew that, once a night while Kiro is open, designs, builds, validates and ships one new calm lounge game, so that the user finds a wrapped parcel by the game shelf in the morning. It is off by default and the user turns it on after a consent card. It runs code that an agent wrote inside the user's IDE, so safety comes first. Three walls protect the user:

1. **No reach for the crew.** The crew runs over `kiro-cli acp` with the workbench folder as its working directory. A client-side policy accepts only file writes whose real path is inside the workbench and rejects everything else, so the crew has no shell, no network and no read outside the workbench (see "Unattended runs: what can be trusted" in `.kiro/steering/kiro-platform.md`).
2. **A validator the extension runs itself.** The crew never validates its own work. The extension host runs the validator between turns, again before a game reaches the shelf, and again before every play.
3. **A sealed frame.** A game runs in a `sandbox="allow-scripts"` iframe without `allow-same-origin`, which inherits the webview CSP and so has no network, no frames and no workers (see "Running agent-written code in the webview" in the same steering file).

A night game is one `manifest.json` plus one plain-JavaScript `game.js`, stored per user in the extension's global storage folder, never in the user's repository and never under `.kiro/`. The crew is built on the existing crew engine (kiro-crews spec) and shows in the Rookery like any crew. The game shelf gets a "Night Workshop" section for the switch, the schedule, the credit cap and the list of night games. The browser preview and the pages demo fly the crew as a demo and ship one hand-written sample game, which also serves as the reference game for the API.

Tests: `.kiro/steering/testing.md` lists the only tests allowed. The user added one row for the validator: exactly three cases (a good game passes, a game that uses `fetch` fails, a game that throws fails), in the existing `tests/hookBridge.test.ts`. Nothing else in this feature is tested, and its acceptance criteria are not turned into tests.

## Glossary

- **Night_Workshop**: The whole feature: the schedule, the Workshop_Crew, the Validator, the Night_Store and the Night_Section.
- **Studio_Core**: The single state owner in `src/shared/studioCore.ts`, running in the extension host and in the browser preview through adapters.
- **Workshop_Crew**: The crew named "The Night Workshop" with four Crew_Members: Scout (the designer), Builder, Tester and Reviewer. It is built on the Crew model of the kiro-crews spec.
- **Workshop_Run**: One run of the Workshop_Crew, from a scheduled start or from "Run one now", to a shipped game or a note about why none shipped. It appears as one Crew_Session in the Rookery.
- **Workshop_Runner**: The runner that carries out the member turns of a Workshop_Run over `kiro-cli acp`, in place of the chat runner of kiro-crews Requirement 7.1.
- **Workshop_Policy**: The client-side permission policy of the Workshop_Runner.
- **Night**: The period that starts at the chosen hour and lasts until that hour on the next local day. Its Night_Key is the local date, as `YYYY-MM-DD`, of the moment the Night began.
- **Hour_Tick**: A schedule check made while the extension host is running, during the first 10 minutes of the chosen hour.
- **Retry_Window**: The 6 hours that begin at the chosen hour.
- **Credit_Cap**: The most credits that all Workshop_Runs of one Night may use together. Its setting is `kiroFamiliars.nightWorkshop.creditCap`.
- **Consent_Record**: The saved proof that the user accepted the Consent_Card, with the date, the credit cap and the four model ids that the card showed.
- **Consent_Card**: The parchment card that asks the user to turn the Night_Workshop on.
- **Night_Root**: The folder `night-workshop/` inside the extension's `globalStorageUri`.
- **Workbench**: The folder `night-workshop/workbench/`. It is the working directory of every Workshop_Run.
- **Games_Folder**: The folder `night-workshop/games/`, holding one subfolder `games/<id>/` per shipped Night_Game.
- **Failed_Folder**: The folder `night-workshop/failed/`, holding one subfolder per game that did not make it, with the crew's report.
- **Index_File**: The file `night-workshop/index.json`, written only by the extension host. It records each Night_Game's id, status, dates, file hashes and the credits used per Night.
- **Night_Store**: The adapter through which the Studio_Core reads and writes the Night_Root. The extension host backs it with the file system and the browser preview backs it with memory.
- **Night_Game**: A game made by the Workshop_Crew, or the Sample_Game, shown in the Night_Section.
- **Game_Manifest**: The file `manifest.json` of a Night_Game.
- **Game_Module**: The file `game.js` of a Night_Game: plain JavaScript that exports `create(api)`.
- **Game_API**: The object `api` that `create` receives.
- **Game_API_Doc**: The steering file `.kiro/steering/night-game-api.md` that documents the Game_API, the guardrails and the Candlelit Ink colours for the crew.
- **Guardrails**: The rules of a calm lounge game: no timers or countdowns, no streak pressure, no fail state that punishes, save on every action, mouse and keyboard play, and respect for reduced motion.
- **Design_Note**: The one-page design of one new game that the Scout writes, stored as `design.md`.
- **Morning_Note**: The short note for the user that the Reviewer writes, stored as `morning-note.md`.
- **Crew_Report**: The report of the kiro-crews spec: every Hand_Off_Note in member order.
- **Validator**: The code that checks a Night_Game. It has a Static_Check and a Run_Check.
- **Static_Check**: The part of the Validator that checks the manifest, the sizes, the export form and the text of the Game_Module without running it. It is plain TypeScript with no Node and no DOM dependency.
- **Run_Check**: The part of the Validator that loads the Game_Module in `node:vm` with a stub Game_API and drives it with inputs. It runs only in the extension host.
- **Validation_Report**: The plain-text list of failures that the Validator returns, at most 4 KB.
- **Repair_Round**: One pass of "the Validator runs, the Tester fixes".
- **Game_Frame**: The sandboxed iframe in which a Night_Game runs.
- **Frame_Bootstrap**: Our script inside the Game_Frame that builds the Game_API, throttles frames and relays messages.
- **Frame_Builder**: The webview code that builds the `srcdoc` of the Game_Frame from the manifest and the Game_Module text.
- **Game_Overlay**: The existing panel that hosts the open game and passes it `frozen`.
- **Curtain**: The existing freeze curtain over an open game. While it is down, `frozen` is true.
- **Game_Slice**: The saved fields of one game under its id in the minigame state. A Night_Game has the single field `saved`, a JSON string.
- **Patch**: A `minigame:patch` message that carries only the changed fields of one Game_Slice.
- **Night_Section**: The section titled "Night Workshop" on the game shelf of the Game_Overlay.
- **On_Trial**: The status "new" of a Night_Game that the user has not yet kept or discarded.
- **Kept**: The status "kept" of a Night_Game that the user keeps.
- **Parcel**: The small wrapped parcel with a wax seal that stands beside the game shelf in the atrium while an On_Trial Night_Game has not been opened.
- **Parcel_Card**: The calling card "The night crew made you a game: <title>" with Play and Later.
- **Needed_You**: The end of a Workshop_Run because a question or an approval arrived that the Workshop_Policy would not accept.
- **Sample_Game**: The one tiny calm original game, "Moth Meadow", written by us. It is the Reference_Game for the Game_API and the game that the demo ships.
- **Rule_Of_4**: The existing limit of four focus slots, then a queue, with an overdrive escape.
- **Rookery**: The existing garden scene and Crews_Panel where crews work.
- **Demo_Runner**: The existing canned runner used when kiro-cli is not available and in the browser demos.
- **Kiro-crews terms**: Crew, Crew_Member, Crow_Name, Standing_Orders, Persona, Scope, Crew_Session, Stage, Stage_Line, Hand_Off_Note and Crews_Panel keep their meaning from the kiro-crews spec.

## Assumptions

These choices were made without asking, because the request was to finish the spec in one go. Each can be changed in the design.

- A Night starts at the chosen hour, and the Retry_Window is 6 hours, so "give up by morning" means 6 hours after the chosen hour.
- "Kiro is open at the chosen hour" means the extension host is running during the first 10 minutes of that hour. Opening Kiro later in the hour or after it starts no run.
- Manual runs ("Run one now") do not use up the Night's scheduled run, but their credits count against the Credit_Cap of the Night they fall in.
- A Workshop_Run never uses the overdrive escape of Rule_Of_4.
- A Night_Game has no atrium station. It opens from the Night_Section, from the Parcel_Card, and from the game tab strip.
- Saved game state is per workspace, like every other game slice, while the games themselves are per user.
- At most 3 Night_Games may be On_Trial at once, and at most 10 failed games are kept.
- The save cap is 16 KB of JSON text per game, and a game gets at most 30 animation frames per second.
- Rejecting any permission request that the Workshop_Policy would not accept stops the run as Needed_You, as the request says, even when the agent would have carried on.
- The Workshop_Crew's roles, order and scope are fixed. The user may edit the Crow_Names and the Standing_Orders. The models are set in the settings.
- Without kiro-cli, the extension host refuses "Run one now" instead of running the demo, so that the Sample_Game is never mistaken for the crew's work. The browser preview and the pages demo always run the demo.

## Requirements

### Requirement 1: Off by default, user-scoped settings

**User Story:** As a user, I want the Night Workshop off until I turn it on, so that nothing runs or costs credits without my choice.

#### Acceptance Criteria

1. THE Night_Workshop SHALL define the setting `kiroFamiliars.nightWorkshop.enabled` with the default false.
2. THE Night_Workshop SHALL define the setting `kiroFamiliars.nightWorkshop.hour` as an integer from 0 to 23 with the default 2, read as local time.
3. THE Night_Workshop SHALL define the setting `kiroFamiliars.nightWorkshop.creditCap` as a number from 1 to 50 with the default 3.
4. THE Night_Workshop SHALL define the settings `kiroFamiliars.nightWorkshop.models.scout`, `.tester` and `.reviewer` with the default `claude-haiku-5.5` and `kiroFamiliars.nightWorkshop.models.builder` with the default `claude-sonnet-5.5`.
5. THE Night_Workshop SHALL declare every Night_Workshop setting with the scope `application`, so that a workspace settings file cannot turn the Night_Workshop on or change its limits.
6. IF a setting holds a value outside its range or of the wrong kind, THEN THE Night_Workshop SHALL use the default of that setting.
7. WHILE the Night_Workshop is off, THE Studio_Core SHALL schedule no Workshop_Run, start no timer for one and launch no kiro-cli process for one.
8. WHEN a setting changes, THE Studio_Core SHALL read the new value, apply it to the next schedule check and post a full `state:snapshot`.

### Requirement 2: Consent

**User Story:** As a user, I want to see what the Night Workshop costs and risks before it starts, so that I decide with full knowledge.

#### Acceptance Criteria

1. WHEN the user switches the Night_Workshop on from the Night_Section, THE Studio_Core SHALL show the Consent_Card before it changes the setting.
2. THE Consent_Card SHALL read: "The Night Workshop runs a Kiro crew once a night while Kiro is open. It uses up to N credits a night with these models: …. Games run in a sealed frame with no network.", with N replaced by the current Credit_Cap and the four model ids listed by member.
3. THE Consent_Card SHALL offer the buttons "Turn on" and "Not now".
4. WHEN the user presses "Turn on", THE Studio_Core SHALL write the Consent_Record, set `kiroFamiliars.nightWorkshop.enabled` to true and post a full `state:snapshot`.
5. WHEN the user presses "Not now", THE Studio_Core SHALL leave the Night_Workshop off, or set `kiroFamiliars.nightWorkshop.enabled` back to false when the setting was already true, and write no Consent_Record.
6. IF `kiroFamiliars.nightWorkshop.enabled` is true and no valid Consent_Record exists, THEN THE Studio_Core SHALL treat the Night_Workshop as off, start no Workshop_Run, and show the Consent_Card in the Night_Section and in the next opened panel.
7. IF the Credit_Cap is larger than the cap of the Consent_Record, or any model id differs from the Consent_Record, THEN THE Studio_Core SHALL treat the Consent_Record as not valid.
8. WHEN the user switches the Night_Workshop off, THE Studio_Core SHALL set the setting to false and keep the Consent_Record.
9. THE Consent_Card SHALL be a parchment card in the Candlelit Ink style with a candle-amber primary button.

### Requirement 3: Storage location

**User Story:** As a user, I want the games kept out of my repository, so that the Night Workshop never changes my project.

#### Acceptance Criteria

1. THE Night_Store SHALL keep every Night_Workshop file under the Night_Root, inside the extension's `globalStorageUri`.
2. THE Night_Store SHALL hold the Workbench, the Games_Folder, the Failed_Folder and the Index_File as children of the Night_Root.
3. THE Studio_Core SHALL write no Night_Workshop file into the user's workspace and none under `.kiro/`.
4. THE Studio_Core SHALL use globalStorage as a new, explicit place for extension writes. The list of workspace writes in tech.md SHALL stay unchanged, because the Night_Root is not in the workspace.
5. THE Studio_Core SHALL reach the Night_Root only through the Night_Store.
6. THE Night_Store SHALL write the Index_File and the Games_Folder from the extension host only, and the Workshop_Policy SHALL reject every write by the crew outside the Workbench.
7. WHEN a Workshop_Run starts, THE Night_Store SHALL empty the Workbench before it writes the context files of Requirement 7.
8. WHEN the extension host starts and the Index_File records a Workshop_Run as running with no live process, THE Studio_Core SHALL record that run as interrupted, with the note "Kiro closed during the night run. Nothing was shipped.", and start no catch-up run.

### Requirement 4: Game format

**User Story:** As a user, I want every night game to have one small, fixed shape, so that it can be checked and sealed.

#### Acceptance Criteria

1. THE Night_Game SHALL consist of one Game_Manifest and one Game_Module in one folder.
2. THE Game_Manifest SHALL be a JSON object with the string fields `id`, `title`, `blurb`, `created`, `apiVersion` and `designNote`, and no other field.
3. THE Static_Check SHALL require `title` of 1 to 40 characters, `blurb` of 1 to 140 characters, `created` as an ISO date, `apiVersion` equal to 1, `designNote` of 1 to 600 characters, and `id` of lower case letters, digits and dashes with 3 to 48 characters.
4. THE Static_Check SHALL require the Game_Manifest to be at most 4 KB and the Game_Module to be at most 153600 bytes.
5. THE Game_Module SHALL be an ES module of plain JavaScript with no `import` and no `export` other than the single statement `export function create(api)`.
6. WHEN a Night_Game ships, THE Studio_Core SHALL set `id` and `created` in the stored Game_Manifest itself, with an id of the form `night-<YYYYMMDD>-<slug>` made unique among the existing ids.
7. THE Studio_Core SHALL store the Design_Note as `design.md`, the Crew_Report as `crew-report.md` and the Morning_Note as `morning-note.md` beside the Game_Manifest of a shipped Night_Game.
8. THE Studio_Core SHALL limit the displayed size of each stored note to 60 KB.

### Requirement 5: Game API and its documentation

**User Story:** As the crew, I want a small documented API, so that I can build a game that fits the lounge.

#### Acceptance Criteria

1. THE Game_API SHALL give `create` a canvas element, its logical `width` and `height` in pixels (480 by 360), `save(state)`, `load()`, `reducedMotion`, `onPause(fn)`, `onResume(fn)`, `on(type, handler)` for pointer and key events on the canvas, and a sound helper with `tone(frequency, milliseconds)`, `click()` and `chime()`.
2. WHEN a game calls `save(state)`, THE Frame_Bootstrap SHALL serialise `state` as JSON and post it to the webview page.
3. IF the serialised state is larger than 16 KB or cannot be serialised, THEN THE Frame_Bootstrap SHALL drop that save and the Validator SHALL count the over-large save as a failure.
4. WHEN `load()` is called, THE Game_API SHALL return the last saved state parsed from JSON, or null when nothing is saved.
5. WHILE the user's sound setting is muted, THE sound helper SHALL make no sound.
6. THE Frame_Bootstrap SHALL deliver `reducedMotion` from the same preference that the rest of Kiro Familiars uses.
7. THE Game_API_Doc SHALL describe the Game_API, the Game_Manifest, the limits, the banned APIs, the Guardrails and the Candlelit Ink palette, with front matter `inclusion: manual` so that it loads into no other session.
8. WHEN a Workshop_Run starts, THE Studio_Core SHALL copy the Game_API_Doc, bundled inside the extension, into the Workbench as `context/game-api.md`.
9. THE Studio_Core SHALL define the Game_API once, in the design and the Game_API_Doc, with `apiVersion` 1.

### Requirement 6: The Workshop_Crew

**User Story:** As a user, I want the night crew to appear like my other crews, so that I can see who is working and what each one does.

#### Acceptance Criteria

1. WHEN the user turns the Night_Workshop on and no Workshop_Crew exists, THE Studio_Core SHALL create the Workshop_Crew named "The Night Workshop" with four members in this order: Corvin (Scout), Morrow (Builder), Vesper (Tester) and Sable (Reviewer).
2. THE Workshop_Crew SHALL have the Workbench as its Scope.
3. THE Crews_Panel SHALL list the Workshop_Crew with the other crews and show its state as "The Night Workshop at work" while a Workshop_Run is active.
4. THE Crews_Panel SHALL let the user edit the Crow_Names and the Standing_Orders of the Workshop_Crew, and SHALL fix its roles, its order and its Scope.
5. WHILE the Night_Workshop is on, THE Crews_Panel SHALL hide Retire for the Workshop_Crew and the Studio_Core SHALL refuse a message that retires it.
6. WHILE the Night_Workshop is off, THE Studio_Core SHALL allow the user to retire the Workshop_Crew.
7. THE Workshop_Crew SHALL ignore the Persona and the Scope dropdown of the crew editor.
8. WHEN a member turn starts, THE Workshop_Runner SHALL use the model id from the setting of that member and SHALL pass it with `session/set_config_option`.
9. IF a model id is not in the model list of the session, THEN THE Workshop_Runner SHALL let kiro-cli fall back to `auto`.
10. THE Studio_Core SHALL give the Workshop_Crew sessions the Stage statuses, the Stage_Line and the hand-off timing of the kiro-crews spec.
11. THE Studio_Core SHALL offer no diff, Undo, tasks.md check-off or baseline for a Workshop_Run, because its Scope is the Workbench and not the user's workspace.

### Requirement 7: Roles and prompts of a night

**User Story:** As a user, I want each crow to do one clear job, so that the game is original, small and calm.

#### Acceptance Criteria

1. WHEN a Workshop_Run starts, THE Studio_Core SHALL write into the Workbench `context/builtin-games.md`, listing the title and tab label of each built-in game, and `context/night-games.md`, listing the title and blurb of each Night_Game and each failed game.
2. WHEN a Workshop_Run starts, THE Studio_Core SHALL copy the Sample_Game into the Workbench as `context/reference/manifest.json` and `context/reference/game.js`.
3. THE Studio_Core SHALL put no file content, path, name or setting of the user's workspace into the Workbench and none into a member prompt.
4. THE Workshop_Runner SHALL build each member prompt in the structure of kiro-crews Requirement 7.4, with these Workshop briefs in place of the standard role briefs.
5. THE Scout brief SHALL tell the Scout to read the files in `context/`, to write `design.md` for ONE new game that is original, to copy no existing commercial game, name or look, to meet every Guardrail, to use the Candlelit Ink colours, and to fit the Game_API.
6. THE Builder brief SHALL tell the Builder to implement `game.js` and `manifest.json` in the Workbench against the Game_API, following `design.md`.
7. THE Tester brief SHALL tell the Tester that the extension ran the Validator, to read the Validation_Report given in the prompt, to fix the files in the Workbench, and to report what changed.
8. THE Reviewer brief SHALL tell the Reviewer to check the game against `design.md` and the Guardrails, to fix small problems only, and to write `morning-note.md` of at most 1200 characters that says what the game is, how to play it and what the crew is unsure about.
9. WHEN the Workshop_Crew has hand-off notes, THE Workshop_Runner SHALL pass them to the next member as kiro-crews Requirement 7.4 describes.
10. THE Workshop_Runner SHALL name no other file for the crew to write than `design.md`, `game.js`, `manifest.json` and `morning-note.md`.

### Requirement 8: Unattended trust policy

**User Story:** As a user, I want the unattended crew confined to its own folder, so that a mistake or a bad instruction cannot touch my files or the network.

#### Acceptance Criteria

1. THE Workshop_Runner SHALL run each member turn as a fresh `kiro-cli acp --agent-engine v3` session with the Workbench as `cwd`.
2. THE Workshop_Runner SHALL pass neither `--trust-all-tools` nor `--trust-tools`, and the trust-all-tools setting of Kiro Familiars SHALL NOT apply to a Workshop_Run.
3. WHEN a `session/request_permission` request arrives, THE Workshop_Policy SHALL accept it only when its capability is `fs_write` and the resolved real path of its resource lies inside the Workbench and outside `context/`.
4. THE Workshop_Policy SHALL resolve a resource against the Workbench, follow links, and compare paths case-insensitively on Windows, so that `..` segments, absolute paths, links and junctions cannot leave the Workbench.
5. THE Workshop_Policy SHALL reject every other request, including shell commands, reads outside the Workbench, MCP tools, web access and deletes outside the Workbench.
6. THE Workshop_Runner SHALL answer `accept` or `reject` itself and SHALL raise no rose lantern and no Approval_Gate card for a Workshop_Run.
7. THE Workshop_Runner SHALL read no file, hook or setting of the user's workspace, and the Workbench SHALL hold no `.kiro/hooks` folder.
8. IF a `session/request_permission` request is rejected by the Workshop_Policy, THEN THE Workshop_Runner SHALL send `session/cancel`, end the Workshop_Run as Needed_You, and record the capability and the resource of the request.
9. WHEN a `_kiro/userInput` request arrives, THE Workshop_Runner SHALL answer `{action: "cancelled"}`, send `session/cancel`, end the Workshop_Run as Needed_You, and record the question text and its options.
10. WHEN a Workshop_Run ends as Needed_You, THE Studio_Core SHALL set the Stage to hit a snag with the message 'The Night Workshop needed you: "<what it asked>"', ship no game, and write what was asked into the failed-game note.
11. THE Workshop_Runner SHALL send the capability `_meta.kiro.userInput: true` in `initialize`, so that questions arrive as `_kiro/userInput`.

### Requirement 9: Validator, static check

**User Story:** As a user, I want a first filter that rejects games that could reach the network or leave their sandbox, so that unsafe code never runs.

#### Acceptance Criteria

1. WHEN the Static_Check runs, THE Static_Check SHALL parse the Game_Manifest and apply the schema and the size caps of Requirement 4.
2. THE Static_Check SHALL fail a Game_Module that contains an `import` statement, an `export` other than `export function create(`, or no `export function create(`.
3. THE Static_Check SHALL fail a Game_Module whose text contains any of these whole words: `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `importScripts`, `eval`, `Worker`, `SharedWorker`, `WebAssembly`, `localStorage`, `sessionStorage`, `indexedDB`, `cookie`, `cookies`, `document`, `window`, `self`, `globalThis`, `parent`, `opener`, `frames`, `postMessage`, `sendBeacon`.
4. THE Static_Check SHALL fail a Game_Module whose text contains any of these strings: `import(`, `new Function`, `Function(`, `.constructor`, `<script`, `<iframe`, or the whole word `top` followed by a dot.
5. THE Static_Check SHALL scan the raw text, so that a banned word or string fails the check wherever it appears, including in a comment or a quoted string.
6. THE Static_Check SHALL list each failure in the Validation_Report with a code, a message and the line number where known.
7. THE Game_API_Doc SHALL describe the Static_Check as a filter and not as the safety wall, so that the Game_Frame remains the second wall.

### Requirement 10: Validator, run check

**User Story:** As a user, I want a game to be driven with many inputs before it ships, so that a game that crashes or loops forever never reaches the shelf.

#### Acceptance Criteria

1. THE Run_Check SHALL run in a separate child process of the extension host, started with a heap limit of 128 MB, so that a game cannot freeze or exhaust the extension host.
2. THE Run_Check SHALL end the child process after 10 seconds of wall time and report a failure.
3. THE Run_Check SHALL load the Game_Module in `node:vm` in a context that holds no `require`, no `process`, no network object and no timer, and holds only a stub Game_API, a stub canvas with a recording 2D context, `Math`, `JSON`, `Date` and stubs of `requestAnimationFrame`, `setTimeout` and `setInterval` that the Run_Check drives itself.
4. THE Run_Check SHALL limit each call into the game to 250 milliseconds and the whole check to 5 seconds, and SHALL report a failure when a limit is exceeded.
5. THE Run_Check SHALL call `create(api)` once with `load()` returning null, once with an empty object and once with a string, and SHALL report a failure when `create` throws or returns nothing usable.
6. THE Run_Check SHALL send 300 pointer, key and animation-frame inputs from a fixed seed, and SHALL report a failure when the game throws.
7. THE Run_Check SHALL call the registered pause callbacks and the registered resume callbacks, in turn, in the middle of the inputs, and SHALL report a failure when the game throws.
8. THE Run_Check SHALL report a failure when a `save(state)` call is larger than 16 KB or cannot be serialised.
9. THE Run_Check SHALL report a failure when the game registers no input handler and makes no draw call on the stub canvas.
10. THE Run_Check SHALL return the Validation_Report to the Studio_Core as text and give the game no way to read it.

### Requirement 11: Repair rounds and shipping

**User Story:** As a user, I want a game to reach the shelf only after the extension itself has checked it, so that I never rely on the crew's word.

#### Acceptance Criteria

1. WHEN the Builder finishes, THE Studio_Core SHALL run the Validator on the Workbench files.
2. IF the Validator passes after the Builder, THEN THE Studio_Core SHALL set the Tester Stage to skipped with the line "the validator passed the first time" and continue with the Reviewer.
3. IF the Validator fails, THEN THE Studio_Core SHALL start a Tester turn whose prompt holds the Validation_Report as text, and run the Validator again when the turn ends.
4. THE Studio_Core SHALL run at most 3 Repair_Rounds.
5. IF the Validator still fails after the third Repair_Round, THEN THE Studio_Core SHALL ship no game, set the Stage of the Tester to hit a snag, skip the Reviewer, and store the files and the final Validation_Report in the Failed_Folder with the Crew_Report.
6. WHEN the Validator passes, THE Studio_Core SHALL copy the Game_Manifest and the Game_Module to a private location before the Reviewer turn starts.
7. WHEN the Reviewer turn ends, THE Studio_Core SHALL run the Validator again on the Workbench files.
8. IF the Validator fails after the Reviewer turn, THEN THE Studio_Core SHALL ship the copy made before the Reviewer turn and add the line "The reviewer's last edits failed the validator and were dropped." to the Morning_Note.
9. WHEN a game is about to ship, THE Studio_Core SHALL run the Validator on the exact bytes it copies into the Games_Folder, so that a file changed after the last check cannot ship.
10. WHEN a game ships, THE Studio_Core SHALL write the SHA-256 hash of the Game_Manifest and of the Game_Module to the Index_File with the status On_Trial.
11. THE Studio_Core SHALL ship a game only by copying files in the extension host, and never by a write of the crew into the Games_Folder.
12. WHEN a Workshop_Run ends without a shipped game, THE Studio_Core SHALL keep at most 10 failed games and remove the oldest when an eleventh arrives.

### Requirement 12: Credit cap and time limits

**User Story:** As a user, I want the night to stop at the credit cap I accepted, so that it never costs more than I agreed.

#### Acceptance Criteria

1. THE Workshop_Runner SHALL read the credits from `session_usage` updates, and THE Studio_Core SHALL add the usage of every member session of every Workshop_Run in the Night to the credits used in the Index_File.
2. WHEN the credits used in a Night reach the Credit_Cap, THE Workshop_Runner SHALL send `session/cancel`, end the Workshop_Run, ship no game, and note "Stopped at the credit cap of N credits." in the failed-game note.
3. IF the credits used in a Night have already reached the Credit_Cap, THEN THE Studio_Core SHALL start no Workshop_Run for that Night and show the message "Tonight's credit cap is reached."
4. WHEN the user lowers the Credit_Cap during a Workshop_Run, THE Studio_Core SHALL apply the new value at the next `session_usage` update.
5. THE Workshop_Runner SHALL end a member turn that lasts longer than 20 minutes and a Workshop_Run that lasts longer than 90 minutes, and note the reason in the failed-game note.
6. THE Night_Section SHALL show "Used tonight: X of N credits" with the credits used in the current Night.

### Requirement 13: Schedule and focus slots

**User Story:** As a user, I want the crew to work at night without disturbing my agents, so that it never takes a focus slot I need.

#### Acceptance Criteria

1. WHILE the Night_Workshop is on with a valid Consent_Record, THE Studio_Core SHALL check the schedule once a minute.
2. WHEN an Hour_Tick occurs and no scheduled Workshop_Run has started in the current Night, THE Studio_Core SHALL try to start a Workshop_Run.
3. THE Studio_Core SHALL start at most one scheduled Workshop_Run per Night.
4. IF the extension host was not running during the Hour_Tick, THEN THE Studio_Core SHALL start no Workshop_Run and SHALL NOT catch up later.
5. THE Studio_Core SHALL count a Workshop_Run as one agent for Rule_Of_4 and SHALL start it without the overdrive escape.
6. IF all focus slots are in use when a scheduled start is tried, THEN THE Studio_Core SHALL try again every 10 minutes until the Retry_Window ends.
7. WHEN the Retry_Window ends with no start, THE Studio_Core SHALL give up for that Night and add the note "All focus slots were busy. Nothing ran tonight." to the Night_Section.
8. IF 3 Night_Games are On_Trial, THEN THE Studio_Core SHALL start no scheduled Workshop_Run and SHALL note "Judge your trial games first."
9. IF kiro-cli is not installed or not logged in when a scheduled start is tried, THEN THE Studio_Core SHALL start no Workshop_Run and SHALL note "Kiro CLI is not ready. Nothing ran tonight."
10. WHEN the user presses "Run one now" in the extension host, THE Studio_Core SHALL start a Workshop_Run at once, unless the Night_Workshop is off, Consent is not valid, another Workshop_Run is active, the credit cap is reached, 3 Night_Games are On_Trial or all focus slots are in use, and SHALL then show the matching message.
11. THE Studio_Core SHALL NOT let a manual Workshop_Run use up the scheduled run of a Night.
12. IF kiro-cli is not available when the user presses "Run one now" in the extension host, THEN THE Studio_Core SHALL start no Workshop_Run and SHALL show "Kiro CLI is needed to run the Night Workshop."

### Requirement 14: The Night section

**User Story:** As a user, I want all Night Workshop controls in one place on the game shelf, so that I find the switch, the limits and the games together.

#### Acceptance Criteria

1. THE Game_Overlay SHALL show the Night_Section on the game shelf with the title "Night Workshop" in the brass section-rule style.
2. THE Night_Section SHALL hold the on/off switch, the hour control, the credit cap control, the four model fields, "Run one now", the line "Used tonight: X of N credits" and the list of Night_Games.
3. WHEN the user changes the switch, the hour, the credit cap or a model, THE Studio_Core SHALL write the matching setting, and the Consent_Card rules of Requirement 2 SHALL apply to the switch.
4. THE Night_Section SHALL show the state of the Night_Workshop as text with a status lamp: "Off", "Waiting for your nod", "Asleep until HH:00", "At work" or "Stopped: <reason>".
5. THE Night_Section SHALL show the most recent note of a Workshop_Run that shipped nothing, with the reason and the date.
6. THE Night_Section SHALL list each Night_Game with its title, blurb, date and a status label: "New" (On_Trial), "Kept", or "Didn't make it".
7. THE Night_Section SHALL use the Candlelit Ink tokens and the three bundled font families.
8. WHILE a Workshop_Run is active, THE Night_Section SHALL show the Stage_Line of the Workshop_Crew.

### Requirement 15: Actions on night games

**User Story:** As a user, I want to try a new game and then keep or discard it, so that the shelf stays mine.

#### Acceptance Criteria

1. THE Night_Section SHALL offer "Play", "Keep" and "Discard" for each On_Trial Night_Game, "Play" and "Discard" for each Kept Night_Game, and "Discard" for each failed game.
2. THE Night_Section SHALL offer "Read the crew's notes" for each Night_Game and each failed game.
3. WHEN the user presses "Read the crew's notes", THE Studio_Core SHALL read the Morning_Note, the Design_Note and the Crew_Report from the Night_Store and send them as text, and THE Night_Section SHALL show them as markdown with no raw HTML, no images and no links that open anything.
4. WHEN the user presses "Keep" on an On_Trial Night_Game, THE Studio_Core SHALL set its status to Kept.
5. IF 12 Night_Games are Kept, THEN THE Studio_Core SHALL refuse "Keep" and show "The shelf holds 12 kept games. Discard one first."
6. WHEN the user presses "Discard", THE Night_Section SHALL ask for a second confirmation, and then THE Studio_Core SHALL delete the folder of that game from the Night_Store, remove its entry from the Index_File and remove its Game_Slice.
7. WHEN a game is discarded or kept, THE Studio_Core SHALL remove its Parcel and its Parcel_Card.
8. THE Studio_Core SHALL leave every Night_Game in place until the user discards it, whether the Night_Workshop is on or off.

### Requirement 16: The sealed frame

**User Story:** As a user, I want a game to run in a sealed frame with no network, so that agent-written code cannot reach beyond its own canvas.

#### Acceptance Criteria

1. THE Frame_Builder SHALL build the Game_Frame as an iframe with `srcdoc` and `sandbox="allow-scripts"`, and without `allow-same-origin`, `allow-top-navigation`, `allow-popups` or `allow-forms`.
2. THE Frame_Builder SHALL add a `<meta>` Content-Security-Policy to the `srcdoc` that further limits the policy inherited from the webview page.
3. THE Frame_Builder SHALL carry the page's nonce on the Frame_Bootstrap script and on the Game_Module script, and SHALL place the Game_Module text in an inline script, with the single `export` keyword removed from `export function create`.
4. THE Frame_Builder SHALL leave `localResourceRoots` of the webview unchanged, and the webview SHALL read no file of the Games_Folder.
5. THE webview page SHALL accept a message only when its `source` is the `contentWindow` of the open Game_Frame.
6. THE webview page SHALL accept only the message types `ready`, `save`, `escape` and `error` from a Game_Frame, SHALL check the shape of each, and SHALL ignore every other message.
7. WHEN the page receives a `save` message, THE webview SHALL send a Patch with the field `saved` only, at most 10 times a second, and SHALL send the latest state after a coalesced burst.
8. IF a `save` message holds more than 16 KB, THEN THE webview SHALL ignore the message.
9. THE Frame_Bootstrap SHALL deliver animation frames to the game at most 30 times a second and SHALL deliver none while the game is paused.
10. IF a Game_Module throws while loading or while running, THEN THE Frame_Bootstrap SHALL post one `error` message with a text of at most 200 characters, and THE Game_Overlay SHALL close the Game_Frame and show "This game stumbled in the dark. It stays on the shelf." without crashing the panel.
11. THE Frame_Bootstrap SHALL hold timer callbacks while the game is paused and deliver them after resume.
12. WHEN the user presses Esc inside the Game_Frame, THE Frame_Bootstrap SHALL post `escape`, and THE Game_Overlay SHALL close the game.

### Requirement 17: Play-time re-validation

**User Story:** As a user, I want a game checked again every time I play it, so that a file changed on disk never reaches the frame.

#### Acceptance Criteria

1. WHEN the user presses "Play" in the Night_Section or on the Parcel_Card, THE Studio_Core SHALL read the Game_Manifest and the Game_Module from the Night_Store in the extension host.
2. THE Studio_Core SHALL compare the SHA-256 hashes of both files with the hashes in the Index_File.
3. THE Studio_Core SHALL run the full Validator on both files, with the Static_Check and the Run_Check, before it sends them to the webview.
4. IF a hash differs or the Validator fails, THEN THE Studio_Core SHALL refuse to play, send no game text to the webview, mark the game "Changed since it was checked", and show the failure in the Night_Section.
5. WHEN the checks pass, THE Studio_Core SHALL send the Game_Manifest and the Game_Module to the webview as text in one `night:game` message.
6. THE Studio_Core SHALL send a Night_Game as text only in answer to a play request and SHALL keep game text out of the `state:snapshot`.
7. WHILE the Validator runs for a play request, THE Night_Section SHALL show "Checking the seal…" on that game.
8. WHEN a Night_Game is played for the first time, THE Studio_Core SHALL record that it was opened, and the Parcel of that game SHALL disappear.

### Requirement 18: Overlay, curtain and saving

**User Story:** As a user, I want night games to behave like the other lounge games, so that they stop when an agent needs me and remember where I left them.

#### Acceptance Criteria

1. THE Game_Overlay SHALL open a Night_Game with the title of its Game_Manifest as the tab label and one shared shelf icon for every Night_Game.
2. THE Game_Overlay SHALL register a Night_Game as a dynamic entry of the game registry for as long as the Night_Game exists, with default state `{saved: ""}`.
3. WHEN the Curtain drops, THE Game_Overlay SHALL send `pause` to the Game_Frame, set the frame to ignore pointer and key input, and hold the frame until the Curtain lifts.
4. WHEN the Curtain lifts, THE Game_Overlay SHALL send `resume` to the Game_Frame and give the frame focus.
5. WHEN `pause` arrives, THE Frame_Bootstrap SHALL call the registered pause callbacks, withhold animation frames, timers and input events, and silence the sound helper.
6. WHEN `resume` arrives, THE Frame_Bootstrap SHALL call the registered resume callbacks and deliver animation frames again.
7. WHEN the user opens a Night_Game, THE Game_Overlay SHALL send the saved Game_Slice to the Game_Frame in the `init` message, merged over the default field by field, with a non-string `saved` replaced by the default.
8. WHEN the user presses Esc or closes the Game_Overlay, THE Game_Overlay SHALL remove the Game_Frame at once and free its listeners.
9. WHEN a Night_Game is discarded, THE Studio_Core SHALL remove its Game_Slice.
10. THE Game_Overlay SHALL add no timer, countdown or score of its own around a Night_Game.

### Requirement 19: Parcel and calling card

**User Story:** As a user, I want a small gift waiting in the house, so that the morning starts with a new game.

#### Acceptance Criteria

1. WHEN a Night_Game ships and has not been opened, THE House SHALL show the Parcel beside the game shelf in the atrium: a wrapped parcel with a wax seal.
2. WHILE the Parcel exists, THE House SHALL show a soft candle-amber glint on the wax seal, and WHILE reduced motion is requested, THE House SHALL show the glint without movement.
3. WHEN a Night_Game ships and the Kiro Familiars panel is visible, THE Studio_Core SHALL raise the Parcel_Card.
4. WHEN a Night_Game has shipped while the panel was not visible and the panel becomes visible, THE Studio_Core SHALL raise the Parcel_Card once.
5. THE Parcel_Card SHALL read "The night crew made you a game: <title>" with the buttons "Play" and "Later".
6. WHEN the user presses "Play" on the Parcel_Card, THE Game_Overlay SHALL open that game after the checks of Requirement 17.
7. WHEN the user presses "Later" on the Parcel_Card, THE Studio_Core SHALL remove the card and keep the Parcel.
8. THE Workshop_Run SHALL ring no bell and show no calling card of its own, so that the Parcel_Card is the only card.
9. THE Parcel SHALL follow the Candlelit Ink art direction and add no canvas of its own.
10. WHEN more than one Night_Game is On_Trial and unopened, THE House SHALL show one Parcel for each, up to 3.

### Requirement 20: Failed nights

**User Story:** As a user, I want a failed night to leave a quiet note, so that I know what happened without being called.

#### Acceptance Criteria

1. WHEN a Workshop_Run ends without a shipped game, THE Studio_Core SHALL add a note to the Night_Section with the date and the reason.
2. THE Studio_Core SHALL accept these reasons: the validator never passed, the credit cap was reached, the crew needed the user, a member turn timed out, the run timed out, Kiro closed, kiro-cli failed, the focus slots were busy.
3. WHEN a Workshop_Run ends without a shipped game, THE Studio_Core SHALL raise no Parcel_Card, ring no bell and show no Parcel.
4. WHEN a Workshop_Run fails after the Builder wrote files, THE Studio_Core SHALL list the game in the Night_Section with the status "Didn't make it" and offer "Read the crew's notes" and "Discard".
5. THE Crew_Report of a failed game SHALL include the last Validation_Report, the question or approval of a Needed_You, and each Hand_Off_Note that exists.
6. IF kiro-cli exits with an error during a member turn, THEN THE Workshop_Runner SHALL end the Workshop_Run, set that Stage to hit a snag and record the reason "kiro-cli failed".

### Requirement 21: Browser preview and pages demo

**User Story:** As a visitor to the browser demo, I want to see the whole night flow, so that I can judge the feature without Kiro.

#### Acceptance Criteria

1. THE browser preview and the pages demo SHALL run "Run one now" as a demo Workshop_Run with the Demo_Runner, with each member working for about 7 seconds.
2. WHEN the demo Workshop_Run ends, THE Studio_Core SHALL ship the Sample_Game through the same shipping path as a real game, with the Static_Check run in the browser host and the Run_Check skipped.
3. THE Studio_Core SHALL ship the Sample_Game as a demo game at most once. IF the Sample_Game is already on the shelf, THEN THE Studio_Core SHALL end the demo run with the note "The crew has nothing new to show tonight. Discard the sample to see the flow again."
4. THE Night_Store of the browser host SHALL keep the games in memory.
5. THE Sample_Game SHALL be "Moth Meadow": a calm sandbox in which the player places and removes small lanterns on a night field, moths drift toward the nearest lantern, and no goal, score or fail state exists. It is original and written by us.
6. THE Sample_Game SHALL use every part of the Game_API: the canvas, `save` and `load`, `reducedMotion`, the pause and resume callbacks, pointer and key input through `on`, and the sound helper.
7. THE Sample_Game SHALL pass the Static_Check and, in the extension host, the Run_Check.
8. THE Sample_Game SHALL be bundled as text in the extension, the browser preview and the pages build, and the Studio_Core SHALL copy it into the Workbench as the reference of Requirement 7.2.
9. THE pages demo SHALL show the consent card, the Night_Section, the Rookery crew at work, the Parcel and the Parcel_Card.
10. THE pages demo SHALL start no schedule, and THE Studio_Core SHALL run the Night_Workshop there only from "Run one now".

### Requirement 22: Performance and resource freeing

**User Story:** As a user, I want the Night Workshop to cost nothing while it is idle, so that Kiro stays light.

#### Acceptance Criteria

1. WHILE the Night_Workshop is off, THE Studio_Core SHALL hold no schedule timer, no child process and no open file of the Night_Root.
2. WHILE the webview is hidden, THE Game_Overlay SHALL send `pause` to an open Game_Frame and draw nothing for it, and SHALL send `resume` when the webview becomes visible and the Curtain is up no longer.
3. WHEN the Game_Overlay closes or the webview is disposed, THE Game_Overlay SHALL remove the Game_Frame, its message listener and any pending timeout.
4. THE Frame_Bootstrap SHALL limit the canvas to at most 1920×1080 device pixels by lowering the effective device pixel ratio.
5. THE Frame_Bootstrap SHALL close the audio context it created when the Game_Frame is removed.
6. WHEN a Run_Check finishes, THE Studio_Core SHALL end its child process and free its temporary files.
7. THE Parcel SHALL be drawn in an existing layer and SHALL need no extra canvas, GL context or listener.

### Requirement 23: Turning off and removal

**User Story:** As a user, I want to switch the Night Workshop off and keep what it made, so that I stay in control.

#### Acceptance Criteria

1. WHEN the user switches the Night_Workshop off, THE Studio_Core SHALL cancel the schedule and the pending retry timers.
2. WHEN the user switches the Night_Workshop off during a Workshop_Run, THE Studio_Core SHALL send `session/cancel`, end the process, set the remaining Stages to skipped and record the reason "turned off".
3. WHEN the user switches the Night_Workshop off, THE Studio_Core SHALL keep every Night_Game, the Index_File and the Consent_Record.
4. WHILE the Night_Workshop is off, THE Night_Section SHALL still list the Night_Games and offer Play, Keep, Discard and the notes.
5. WHEN the user switches the Night_Workshop on again from the Night_Section, THE Studio_Core SHALL show the Consent_Card again, so that the card is the only way to turn it on from the Night_Section.
6. WHEN the user discards the last Night_Game, THE Studio_Core SHALL leave the Night_Root and the Index_File in place.

### Requirement 24: Protocol, state and hosts

**User Story:** As a developer, I want the feature to follow the repo's architecture, so that both hosts behave the same.

#### Acceptance Criteria

1. THE Studio_Core SHALL own all Night_Workshop state, and the webview SHALL send typed messages only.
2. THE protocol SHALL define the messages for: switch, settings change, consent answer, run now, play, game text, keep, discard, read notes and notes text, dismiss Parcel_Card, and the game save Patch, in `src/shared/protocol.ts`, and `src/shared/studioCore.ts` SHALL handle them.
3. THE Studio_Core SHALL post a full `state:snapshot` after every Night_Workshop state change.
4. THE `state:snapshot` SHALL hold the settings, the consent state, the run state, the Stage_Line, the credits used and, for each Night_Game, its id, title, blurb, date and status, and SHALL hold no game text and no note text.
5. THE Night_Workshop logic that does not need Node (the schedule decisions, the Static_Check, the Workshop_Policy path rules after real-path resolution, the Index_File shape) SHALL live in `src/shared/` with no `vscode` and no DOM.
6. THE Run_Check, the real-path resolution and the file system Night_Store SHALL live in `src/extension/`.
7. THE Studio_Core SHALL reach the clock, the Night_Store, the Run_Check and the Workshop_Runner through adapters, so that the browser preview runs the same core with a demo adapter.
8. THE Studio_Core SHALL save the Consent_Record in the extension's global state under a versioned key and merge saved data over the defaults field by field.
9. THE status priority in `src/shared/status.ts` SHALL treat the Workshop_Run session like any other session.
10. THE Night_Workshop SHALL add no test file and only the three validator cases that `.kiro/steering/testing.md` lists, in the existing `tests/hookBridge.test.ts`.
