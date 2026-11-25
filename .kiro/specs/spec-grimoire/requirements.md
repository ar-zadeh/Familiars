# Requirements Document

## Introduction

The Spec Grimoire shows the workspace's Kiro specs (`.kiro/specs/<name>/`) as a book on the lectern in the atrium. It reads each spec's requirements (or bugfix), design and tasks files, works out which acceptance criteria are covered by which tasks, brings the lectern to life, and opens as a large two-page book overlay. The left page shows the requirements or the design outline. The right page shows the tasks as stepping stones along a winding path. Red threads link tasks to the criteria they cover. The Task Board offers unchecked spec tasks, and signing off a spec-linked note ticks its task in tasks.md.

The parsers live in `src/shared/specModel.ts` (pure TypeScript, no `vscode`). The StudioCore owns all state and posts a full `state:snapshot` after every change. The tests are exactly those listed in `testing.md`: `tests/specModel.test.ts` and `tests/checkoff.pbt.test.ts`.

## Glossary

- **Grimoire**: The Spec Grimoire feature as a whole: the lectern, the book overlay, the spec scanner and the check-off.
- **Spec_Scanner**: The host-side component that reads every spec folder under `.kiro/specs/` and produces spec models.
- **Spec_Model**: The parsed data for one spec folder: name, workflow, stage, requirements, design outline, tasks, coverage and stale flag.
- **Spec_Parser**: The pure functions in `src/shared/specModel.ts` that turn file text into Spec_Model parts.
- **Spec_Writer**: The function in `src/shared/specModel.ts` that ticks a task in tasks.md text.
- **StudioCore**: The single state owner in `src/shared/studioCore.ts`.
- **Spec_File**: One of `requirements.md`, `bugfix.md`, `design.md` or `tasks.md` in a spec folder. File names match case-insensitively.
- **Criterion**: One acceptance criterion, identified as `<req>.<n>` (for example `2.3`).
- **Task**: One checkbox line of tasks.md. A Leaf_Task has no sub-tasks. A Parent_Task has at least one sub-task.
- **Required_Task**: A Task whose checkbox line has no `*` optional marker.
- **Task_Ref**: An entry in a `_Requirements: …_` line: a Criterion (`1.1`), a range (`1.1-1.3`) or a whole requirement (`1`).
- **Lamp**: The coverage indicator of one Criterion. Its states are uncovered (rose), done (green), active (amber) and pending (dark).
- **Lectern**: The atrium furniture that holds the book.
- **Book**: The open-book overlay.
- **Quill_Plaque**: The Lectern plaque text and the spectral quill animation shown while Kiro writes a Spec_File.
- **Stale_Flag**: A Spec_Model flag that is true when requirements or design changed after tasks.md.
- **Own_Write_Ledger**: The host-side record of tasks.md contents that the Grimoire wrote itself.
- **Task_Board**: The per-room panel on which notes are pinned.
- **Spec_Link**: The stored reference on a note to a spec task: spec name, line index and task text.
- **Red_Thread**: A curved red line in the Book between a selected task and the Criteria it covers, or the reverse.
- **Esc_Stack**: The ordered list of closable overlays that Esc closes one at a time.
- **Preview_Host**: The browser preview that runs the StudioCore with a demo runner.

## Requirements

### Requirement 1: Scan spec folders

**User Story:** As a vibe coder, I want the Grimoire to read every spec in my workspace, so that I can see all of them in one place.

#### Acceptance Criteria

1. WHEN a scan runs, THE Spec_Scanner SHALL read every folder directly under `.kiro/specs/` of the workspace root and produce one Spec_Model for each.
2. THE Spec_Scanner SHALL match the Spec_File names `requirements.md`, `bugfix.md`, `design.md` and `tasks.md` case-insensitively.
3. IF a Spec_File is larger than 1 MB, THEN THE Spec_Scanner SHALL skip that file and treat it as missing.
4. IF a Spec_File cannot be read, THEN THE Spec_Scanner SHALL treat that file as missing and continue with the remaining files.
5. IF `.kiro/specs/` does not exist, THEN THE Spec_Scanner SHALL produce an empty list of Spec_Models.
6. WHERE a spec folder holds both `requirements.md` and `bugfix.md`, THE Spec_Scanner SHALL use `bugfix.md` as the requirements source.
7. THE Spec_Scanner SHALL derive a readable spec name from the folder name by replacing hyphens and underscores with spaces and capitalising the first letter.
8. THE Spec_Scanner SHALL sort the Spec_Models by folder name.

### Requirement 2: Parse requirements

**User Story:** As a vibe coder, I want user stories and numbered criteria extracted from requirements.md, so that I can read and cover them.

#### Acceptance Criteria

1. WHEN requirements text is parsed, THE Spec_Parser SHALL produce one requirement entry for each `### Requirement N` heading, holding its number, title and user story.
2. WHEN requirements text is parsed, THE Spec_Parser SHALL produce one Criterion for each numbered item under an `#### Acceptance Criteria` heading, identified as `<req>.<n>` from the requirement number and the item number.
3. THE Spec_Parser SHALL classify the EARS keywords WHEN, IF, WHILE, WHERE, THE and SHALL in each Criterion text so that the Book can render them in small caps.
4. THE Spec_Parser SHALL ignore every line inside a fenced code block.
5. IF the requirements text contains no recognisable requirement heading, THEN THE Spec_Parser SHALL return an empty requirement list.
6. IF the input text is malformed, THEN THE Spec_Parser SHALL return the entries it could recognise and SHALL NOT throw an error.

### Requirement 3: Parse bugfix documents

**User Story:** As a vibe coder, I want bugfix.md grouped into current, expected and unchanged behaviour, so that bugfix specs are readable in the Book.

#### Acceptance Criteria

1. WHEN bugfix text is parsed, THE Spec_Parser SHALL produce three groups named current, expected and unchanged from the headings that name current behaviour, expected behaviour and unchanged behaviour.
2. THE Spec_Parser SHALL identify each numbered item inside a group as a Criterion numbered `<group>.<n>`, where the group numbers are 1 for current, 2 for expected and 3 for unchanged.
3. THE Spec_Parser SHALL ignore every line inside a fenced code block.
4. IF a group heading is missing, THEN THE Spec_Parser SHALL return that group as empty.
5. IF the input text is malformed, THEN THE Spec_Parser SHALL return the entries it could recognise and SHALL NOT throw an error.

### Requirement 4: Parse design outline

**User Story:** As a vibe coder, I want the design's heading outline and diagram count, so that I can see its shape at a glance.

#### Acceptance Criteria

1. WHEN design text is parsed, THE Spec_Parser SHALL produce an outline of the Markdown headings outside code fences, each with its level and title.
2. THE Spec_Parser SHALL count the diagrams in the design text as the number of fenced code blocks whose info string is `mermaid`.
3. THE Spec_Parser SHALL ignore a heading that appears inside a fenced code block.
4. IF the design text is empty, THEN THE Spec_Parser SHALL return an empty outline and a diagram count of 0.

### Requirement 5: Parse tasks

**User Story:** As a vibe coder, I want tasks.md parsed into a nested list with statuses, so that the Book can show progress.

#### Acceptance Criteria

1. WHEN tasks text is parsed, THE Spec_Parser SHALL produce one Task for each line matching a checkbox of the form `- [ ]`, `- [-]` or `- [x]`, with an optional `*` directly after the closing bracket.
2. THE Spec_Parser SHALL map `[ ]` to the status to do, `[-]` to in progress and `[x]` to done.
3. THE Spec_Parser SHALL mark a Task as optional when its checkbox is followed by `*`.
4. THE Spec_Parser SHALL record for each Task its zero-based line index, its title text, its number (`N.` or `N.M`) when present, and its indentation.
5. THE Spec_Parser SHALL nest a Task under another Task when its number has the form `N.M` and the other Task has number `N`.
6. WHERE a Task has no number, THE Spec_Parser SHALL nest it under the nearest preceding Task with a smaller indentation.
7. WHEN a line matching `_Requirements: …_` follows a Task, THE Spec_Parser SHALL attach the listed Task_Refs to that Task.
8. THE Spec_Parser SHALL resolve a range Task_Ref such as `1.1-1.3` to every Criterion between its ends within the same requirement.
9. THE Spec_Parser SHALL resolve a whole-requirement Task_Ref such as `1` to every Criterion of requirement 1.
10. THE Spec_Parser SHALL ignore every line inside a fenced code block.
11. IF a Task_Ref names a Criterion that does not exist, THEN THE Spec_Parser SHALL drop that reference from coverage and keep the other references.
12. IF the input text is malformed, THEN THE Spec_Parser SHALL return the Tasks it could recognise and SHALL NOT throw an error.
13. THE Spec_Parser SHALL treat CRLF and LF line endings as equal when it parses.

### Requirement 6: Spec stage and workflow

**User Story:** As a vibe coder, I want each spec's workflow and stage named, so that I know where it stands.

#### Acceptance Criteria

1. WHERE a spec folder holds `bugfix.md`, THE Spec_Scanner SHALL set the workflow of that spec to bugfix.
2. WHERE a spec folder holds a `.config.kiro` file with a `workflowType` of `design-first` or `requirements-first`, THE Spec_Scanner SHALL set the workflow to that value.
3. WHERE a spec folder holds no `.config.kiro` file and no `bugfix.md`, THE Spec_Scanner SHALL set the workflow to design-first when `design.md` exists and `requirements.md` does not, and to requirements-first otherwise.
4. THE Spec_Scanner SHALL set the stage to requirements when only the requirements source exists, to design when `design.md` exists, to tasks when `tasks.md` exists with at least one unfinished Required_Task, and to built when `tasks.md` has at least one Required_Task and all Required_Tasks are done.
5. IF the `.config.kiro` file cannot be parsed as JSON, THEN THE Spec_Scanner SHALL ignore it and apply the rule for a folder without that file.

### Requirement 7: Coverage lamps

**User Story:** As a vibe coder, I want each acceptance criterion to show whether tasks cover it, so that I can spot gaps.

#### Acceptance Criteria

1. THE Grimoire SHALL define the covering tasks of a Criterion as the Tasks whose Task_Refs name that Criterion or its whole requirement.
2. WHEN a Criterion has no covering Task, THE Grimoire SHALL set its Lamp to uncovered, shown in rose.
3. WHEN every covering Task of a Criterion is done, THE Grimoire SHALL set its Lamp to done, shown in green.
4. WHEN at least one covering Task of a Criterion is in progress, or an agent is working on a covering Task, THE Grimoire SHALL set its Lamp to active, shown in amber.
5. WHEN a Criterion has covering Tasks and none of the rules for done or active applies, THE Grimoire SHALL set its Lamp to pending, shown dark.
6. WHILE a spec has no tasks.md, THE Grimoire SHALL set every Lamp of that spec to pending, shown dark.
7. WHEN both the done rule and the active rule would apply, THE Grimoire SHALL apply the active rule.
8. THE Grimoire SHALL show a text label for every Lamp state.
9. WHERE a covering Task is optional, THE Grimoire SHALL count that Task in coverage in the same way as a Required_Task.

### Requirement 8: Rescan triggers

**User Story:** As a vibe coder, I want the Grimoire to stay current, so that I never read an old copy of a spec.

#### Acceptance Criteria

1. WHEN the user presses refresh, THE StudioCore SHALL ask the Spec_Scanner to rescan.
2. WHEN a check-off has written tasks.md, THE StudioCore SHALL ask the Spec_Scanner to rescan.
3. WHEN a file or folder under `.kiro/specs/` is created, changed or deleted, THE Spec_Scanner SHALL rescan after 450 ms without a further change.
4. WHEN a rescan finishes, THE StudioCore SHALL post a full `state:snapshot`.
5. WHEN several changes arrive within 450 ms of each other, THE Spec_Scanner SHALL run one rescan.
6. WHEN the Grimoire is disposed, THE Spec_Scanner SHALL dispose the file watcher and clear the pending debounce timer.

### Requirement 9: Stale spec detection

**User Story:** As a vibe coder, I want a warning when requirements or design changed after the tasks were written, so that I know the tasks may be out of date.

#### Acceptance Criteria

1. WHEN requirements or design content has changed after tasks.md was last written by anything other than the Grimoire, THE Spec_Scanner SHALL set the Stale_Flag of that spec to true.
2. WHEN the Grimoire ticks a task in tasks.md, THE Spec_Scanner SHALL record the written contents in the Own_Write_Ledger.
3. WHEN tasks.md contents equal an entry in the Own_Write_Ledger, THE Spec_Scanner SHALL NOT count that write as a change to tasks.md.
4. WHEN tasks.md is changed by something other than the Grimoire after requirements and design last changed, THE Spec_Scanner SHALL set the Stale_Flag to false.
5. WHILE a spec has no tasks.md, THE Spec_Scanner SHALL set the Stale_Flag of that spec to false.
6. WHEN a spec's Stale_Flag is true, THE Book SHALL show a stale warning in that spec's header area.

### Requirement 10: Lectern in the atrium

**User Story:** As a vibe coder, I want the lectern to show spec progress in the room, so that the building tells me where my specs stand.

#### Acceptance Criteria

1. THE Lectern SHALL show two candles.
2. THE Lectern SHALL scale the glow of the book with the fraction of done Required_Tasks of the featured spec.
3. THE Lectern SHALL show three ribbons for requirements, design and tasks, and each ribbon SHALL hang at full length once its Spec_File exists in the featured spec.
4. THE Lectern SHALL show a small stack of books for each stage, and each stack SHALL hold one book for every spec at that stage.
5. WHEN any spec has the Stale_Flag set to true, THE Lectern SHALL show a rose wax seal.
6. THE Grimoire SHALL choose the featured spec as the spec with an agent working on one of its tasks, or otherwise the spec at the stage tasks with the most recent change, or otherwise the first spec.
7. WHILE the webview is hidden or a game is open, THE Lectern SHALL draw no animation frames.
8. IF there are no specs, THEN THE Lectern SHALL show a closed book, unlit ribbons and no seal.

### Requirement 11: Kiro writing a spec file

**User Story:** As a vibe coder, I want to see when Kiro is writing a spec, so that I know a document is on its way.

#### Acceptance Criteria

1. WHEN a hook event reports that Kiro wrote a Spec_File, THE Lectern SHALL show a spectral quill writing on the page for 5 seconds.
2. WHEN a hook event reports that Kiro wrote a Spec_File, THE Lectern SHALL show the Quill_Plaque text `KIRO IS WRITING REQUIREMENTS`, `KIRO IS WRITING DESIGN` or `KIRO IS WRITING TASKS`, matching the file written, for 5 seconds.
3. WHEN a Quill_Plaque appears, THE StudioCore SHALL post a toast that names the spec and the file.
4. WHEN a toast for the same Spec_File of the same spec was posted less than 30 seconds earlier, THE StudioCore SHALL post no new toast for that file.
5. IF a write to tasks.md comes from the Grimoire's own check-off, THEN THE StudioCore SHALL NOT show the quill, the Quill_Plaque or a toast.
6. WHEN a Spec_File is written by a bugfix spec's `bugfix.md`, THE Lectern SHALL show the Quill_Plaque text `KIRO IS WRITING REQUIREMENTS`.

### Requirement 12: Open and close the Book

**User Story:** As a vibe coder, I want to open the book with a key or button, so that I can read specs quickly.

#### Acceptance Criteria

1. WHEN the user presses the G key and no text field has focus, THE Book SHALL open.
2. WHEN the user presses the Specs button in the top bar, THE Book SHALL open.
3. WHEN the user presses the E key while the player is at the Lectern, THE Book SHALL open.
4. WHEN the user presses Esc while the Book is open, THE Esc_Stack SHALL close the Book and leave other overlays open.
5. WHILE the Book is open, THE Book SHALL cover the world view as a large two-page overlay.
6. WHEN the Book opens, THE Book SHALL select the featured spec.
7. IF there are no specs, THEN THE Book SHALL show a page that says no specs were found and names the `.kiro/specs/` folder.
8. THE Book SHALL be a controlled component that renders from the latest `state:snapshot` and sends typed messages defined in `src/shared/protocol.ts`.

### Requirement 13: Book header, spines and phase strip

**User Story:** As a vibe coder, I want to switch specs and jump to their files, so that the Book is my way into the specs.

#### Acceptance Criteria

1. THE Book SHALL show a header with the readable spec name, the workflow label (requirements-first, design-first or bugfix) and the stage label.
2. THE Book SHALL show one spine along the side for every spec.
3. WHEN the user presses a spine, THE Book SHALL show that spec.
4. THE Book SHALL show a phase strip with the four stations requirements, design, tasks and built.
5. WHEN the user presses the requirements, design or tasks station and its Spec_File exists, THE StudioCore SHALL ask the host to open that file in the editor.
6. WHILE a station's Spec_File does not exist, THE Book SHALL show that station as unlit and SHALL NOT make it open a file.
7. THE Book SHALL mark the station of the current stage as the current one.

### Requirement 14: Left page

**User Story:** As a vibe coder, I want the left page to show the requirements or the design, so that I can read what the tasks are for.

#### Acceptance Criteria

1. WHERE the spec has a requirements source, THE Book SHALL show on the left page each requirement's user story and its Criteria, each Criterion with its Lamp.
2. THE Book SHALL render the EARS keywords WHEN, IF, WHILE, WHERE, THE and SHALL in small caps in each Criterion text.
3. WHERE the spec has a bugfix source, THE Book SHALL show the current, expected and unchanged groups with their Criteria and Lamps.
4. WHERE the spec has no requirements source and has design.md, THE Book SHALL show the design heading outline and the diagram count on the left page.
5. WHERE the spec has no requirements source and no design.md, THE Book SHALL show a blank left page that says what file is missing.
6. WHEN the left page holds more content than fits, THE Book SHALL scroll the left page.

### Requirement 15: Right page stepping stones

**User Story:** As a vibe coder, I want tasks shown as a path of stones, so that progress is a journey I can see.

#### Acceptance Criteria

1. WHERE tasks.md exists, THE Book SHALL show the Tasks on the right page as stepping stones along a winding path, with each Parent_Task as a milestone and each sub-task as a smaller stone.
2. THE Book SHALL draw done, in progress, to do and optional stones with four different looks, and SHALL show a text label for each status.
3. THE Book SHALL show a requirement chip on each stone for each Task_Ref of that Task.
4. WHILE an agent is working on a Task, THE Book SHALL show that agent's Portrait on that Task's stone.
5. WHERE tasks.md does not exist, THE Book SHALL show an empty path with the text that tasks.md has not been written.
6. WHEN the right page holds more stones than fit, THE Book SHALL scroll the right page.

### Requirement 16: Red thread

**User Story:** As a vibe coder, I want threads between tasks and criteria, so that I can see what covers what.

#### Acceptance Criteria

1. WHEN the user presses a task stone, THE Book SHALL select that Task and draw a curved Red_Thread from it to each Criterion it covers.
2. WHEN the user presses a Criterion, THE Book SHALL select that Criterion and draw a curved Red_Thread from it to each of its covering Tasks.
3. WHEN the user presses the selected item again or presses an empty area of a page, THE Book SHALL clear the selection and remove the Red_Threads.
4. WHEN the user scrolls a page or switches spec, THE Book SHALL redraw the Red_Threads for the new positions or clear them if the selection is gone.
5. WHEN a Task is selected, THE Book SHALL show the button "Open in tasks.md" and, for each room, the button "Pin to a task board".
6. WHEN the user presses "Open in tasks.md", THE StudioCore SHALL ask the host to open tasks.md at the line of the selected Task.
7. WHEN the user presses "Pin to a task board" for a room, THE StudioCore SHALL add a note to that room's Task_Board, with the Task text as its prompt and a Spec_Link to the Task.
8. IF a Criterion covered by the selected Task is not on the visible page, THEN THE Book SHALL draw the Red_Thread to the page edge nearest that Criterion.

### Requirement 17: Task Board spec tasks

**User Story:** As a vibe coder, I want my unchecked spec tasks offered on the task board, so that I can start work from a spec in one click.

#### Acceptance Criteria

1. THE Task_Board SHALL show a section "From your specs" that lists up to 6 unchecked Leaf_Tasks.
2. THE Task_Board SHALL list the Leaf_Tasks of specs whose name matches the room's name before the Leaf_Tasks of other specs.
3. THE Task_Board SHALL list only Leaf_Tasks whose status is to do or in progress and exclude Leaf_Tasks marked optional.
4. WHEN the user presses the Load button of a listed Task, THE Task_Board SHALL fill the note form with the Task text and set the Spec_Link of the note to that Task.
5. WHERE there are no unchecked Leaf_Tasks, THE Task_Board SHALL hide the section "From your specs".
6. THE Spec_Link SHALL store the spec name, the zero-based line index and the title text of the Task.

### Requirement 18: Check-off on sign-off

**User Story:** As a vibe coder, I want signing off a note to tick its task in tasks.md, so that the spec stays truthful without manual edits.

#### Acceptance Criteria

1. WHEN a note with a Spec_Link is signed off, THE Spec_Writer SHALL tick the linked Task in tasks.md by changing its checkbox to `[x]`.
2. WHEN the line at the stored line index still holds the same title text, THE Spec_Writer SHALL tick the Task at that line index.
3. IF the line at the stored line index no longer holds the same title text, THEN THE Spec_Writer SHALL tick the first Task whose title text matches.
4. IF no Task in tasks.md matches the Spec_Link, THEN THE Spec_Writer SHALL write nothing to tasks.md.
5. THE Spec_Writer SHALL keep the indentation, the `*` optional marker, the line endings and every other line of tasks.md unchanged.
6. WHEN every Required_Task that is a sub-task of a Parent_Task is done after a tick, THE Spec_Writer SHALL tick that Parent_Task.
7. WHEN a Parent_Task is ticked, THE Spec_Writer SHALL apply rule 6 to the Parent_Task's own parent.
8. IF the linked Task is already done, THEN THE Spec_Writer SHALL write nothing to tasks.md.
9. WHEN tasks.md has been written, THE StudioCore SHALL record the written contents in the Own_Write_Ledger before it requests a rescan.
10. IF tasks.md cannot be written, THEN THE StudioCore SHALL post a toast that names the failure and leave the sign-off in place.
11. FOR ALL tasks.md files built from `- [ ]`, `- [-]`, `- [x]` and `- [ ]*` lines, ticking one required Leaf_Task SHALL change only that line and the Parent_Tasks whose required sub-tasks are all done (check-off property).

### Requirement 19: Browser preview

**User Story:** As a judge, I want the Grimoire to work in the browser preview, so that I can try it without installing the extension.

#### Acceptance Criteria

1. THE Preview_Host SHALL provide at least two sample specs, one with all three Spec_Files and one with only a requirements file.
2. THE Preview_Host SHALL run the same Spec_Parser and the same StudioCore message handling as the extension host.
3. WHEN a note linked to a sample spec Task is signed off in the Preview_Host, THE Preview_Host SHALL tick that Task in the in-memory copy of the sample tasks.md.
4. THE Preview_Host SHALL show the Quill_Plaque and quill for a simulated spec write in the demo runner.

### Requirement 20: Safe operation and performance

**User Story:** As a user, I want the Grimoire to be safe and light, so that it never damages my files or slows Kiro.

#### Acceptance Criteria

1. THE Grimoire SHALL write to the workspace only to tick tasks in tasks.md.
2. THE Spec_Parser SHALL return a result for any input text without throwing an error.
3. THE Spec_Scanner SHALL read Spec_Files with a size check before reading them, and SHALL read no file larger than 1 MB.
4. WHILE the Book is closed, THE Book SHALL render no frames and hold no canvas or listener.
5. WHEN the Book closes, THE Book SHALL free its canvases and event listeners.
6. THE Spec_Parser SHALL live in `src/shared/specModel.ts` and import neither `vscode` nor any DOM type.
7. THE Grimoire SHALL include a `specs` field in the `state:snapshot` and SHALL NOT save parsed specs to `workspaceState`.
8. THE Grimoire SHALL use only the tests in `tests/specModel.test.ts` and `tests/checkoff.pbt.test.ts` that `testing.md` lists.
