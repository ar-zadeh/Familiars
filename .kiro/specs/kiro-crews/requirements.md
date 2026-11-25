# Requirements Document

## Introduction

Kiro crews let the user define a named team of one to four crows, each with a role, and send the team a single task. The crew runs as ONE familiar-style session in a new outdoor area, the Rookery. Members run one after another as fresh kiro-cli runs, and each passes a hand-off note to the next. The user reviews the whole run in the existing dossier. This document covers the data model, pure logic, run sequencing, rule of 4, demo behaviour, approvals, the Rookery scene, the crow art and animation, the crews panel, sounds, the browser demos, and the performance and workspace-write constraints. Tests follow `.kiro/steering/testing.md`; this feature adds none.

## Glossary

- **Studio_Core**: The single state owner in `src/shared/studioCore.ts`, running in the extension host and in the browser preview.
- **Crew**: A named, saved team of 1 to 4 Crew_Members with a Scope and last orders.
- **Crew_Member**: One crow in a Crew, with a Crow_Name, a Role, an optional Persona and optional Standing_Orders.
- **Crow_Name**: The display name of a Crew_Member, at most 18 characters.
- **Role**: One of Scout, Builder, Tester, Reviewer, Scribe. Each Role has a collar colour, a blurb, a brief and a working line.
- **Persona**: An optional agent definition from the workspace's `.kiro/agents`, passed to kiro-cli with `--agent`.
- **Standing_Orders**: Optional notes for one Crew_Member, at most 400 characters.
- **Scope**: Either the whole workspace or one assigned room folder. It is the working directory of every member run.
- **Preset**: A predefined member sequence offered in the crew editor.
- **Crew_Logic**: The pure module `src/shared/crew.ts`.
- **Crew_Run**: One sending of a task to a Crew, shown as one session.
- **Crew_Session**: The single familiar-style session that represents a Crew_Run, with the Crew name as its display name.
- **Stage**: One Crew_Member's step in a Crew_Run, with a status of waiting, at work, done, hit a snag or skipped.
- **Hand_Off_Note**: The end of a member's final text, at most about 1200 characters, with blank lines collapsed.
- **Crew_Report**: The report holding every Hand_Off_Note in member order.
- **Stage_Line**: The dossier row of chips such as "Corvin ✓ → Morrow … → Vesper", coloured by Role.
- **Rookery**: The open garden scene outside the house where crews work.
- **Roster_Board**: The slate board on a wooden post in the Rookery that opens the Crews_Panel.
- **Crews_Panel**: The panel titled "The Rookery — Kiro crews".
- **Rookery_Token**: The top-bar token for the Rookery, shown after the four room tokens.
- **Crow_Renderer**: The module `src/webview/engine/crow.ts`.
- **Approval_Gate**: The existing mechanism that raises a rose lantern when Kiro would ask permission.
- **Rule_Of_4**: The existing limit of four focus slots, then a queue, with an overdrive escape.
- **Demo_Runner**: The existing canned runner used when kiro-cli is not available and in the browser demos.
- **Runtime_Folder**: `<os.tmpdir()>/kiro-familiars/<key>`.

## Requirements

### Requirement 1: Roles

**User Story:** As a user, I want each crow to have a clear role, so that I can tell what each crow does at a glance.

#### Acceptance Criteria

1. THE Crew_Logic SHALL define the Roles Scout, Builder, Tester, Reviewer and Scribe.
2. THE Crew_Logic SHALL define the collar colours Scout #8ec8ff, Builder #f2a541, Tester #93e2b6, Reviewer #b9aaff and Scribe #efe4cc.
3. THE Crew_Logic SHALL define the blurbs "reads the code and writes the plan" for Scout, "makes the change" for Builder, "adds tests and runs them" for Tester, "checks the work for bugs" for Reviewer and "writes the docs and the summary" for Scribe.
4. THE Crew_Logic SHALL define the working lines "surveying the code", "building the change", "testing the change", "reviewing the work" and "writing it up" for Scout, Builder, Tester, Reviewer and Scribe respectively.
5. THE Crew_Logic SHALL define the Scout brief as "Survey the code this task touches. Do not edit any files. Write a short plan: the files to change, the order of the work and the risks."
6. THE Crew_Logic SHALL define the Builder brief as "Carry out the task. Follow the scout's plan if there is one, keep the change focused, and make sure it builds."
7. THE Crew_Logic SHALL define the Tester brief as "Add or update focused tests for the crew's change and run them. Fix what fails, or explain why it cannot pass yet."
8. THE Crew_Logic SHALL define the Reviewer brief as "Review the crew's changes for bugs, edge cases and regressions. Fix small problems yourself and report anything bigger."
9. THE Crew_Logic SHALL define the Scribe brief as "Update the documentation the change affects (README, comments, changelog) and write the summary the user will read."

### Requirement 2: Crew data model and limits

**User Story:** As a user, I want crews with sensible limits, so that the Rookery stays readable.

#### Acceptance Criteria

1. THE Crew_Logic SHALL represent a Crew with a name of at most 40 characters, 1 to 4 Crew_Members, a Scope and the last orders sent.
2. THE Crew_Logic SHALL represent a Crew_Member with a Crow_Name of at most 18 characters, a Role, an optional Persona and optional Standing_Orders of at most 400 characters.
3. THE Studio_Core SHALL hold at most 12 Crews.
4. THE Crew_Logic SHALL represent a Scope as either the whole workspace or the path of one assigned room folder.
5. THE Crew_Logic SHALL keep a count of completed runs, "runs", for each Crew.
6. IF a Crew_Member has an empty Crow_Name, THEN THE Crew_Logic SHALL pick a name from Corvin, Morrow, Vesper, Sable, Cinder, Quoth, Hollow, Ebon, Nyx, Rook, Soot, Jet, Bramble, Inkwing, Thistle and Grimsby, seeded from the Crew name and the member position.
7. THE Crew_Logic SHALL give no two Crew_Members of one Crew the same Crow_Name.

### Requirement 3: Presets

**User Story:** As a user, I want presets, so that I can define a common crew in one click.

#### Acceptance Criteria

1. THE Crew_Logic SHALL define the Presets "Scout → Builder → Reviewer", "Builder → Tester", "Scout → Builder → Tester → Scribe" and "Reviewer only".
2. WHEN the user selects a Preset in the editor form, THE Crews_Panel SHALL replace the member rows with one row per Preset Role, with Crow_Names chosen by the Crew_Logic.

### Requirement 4: Persistence and starter crew

**User Story:** As a user, I want my crews to persist, so that I do not redefine them in each session.

#### Acceptance Criteria

1. THE Studio_Core SHALL save Crews per workspace under a versioned key.
2. WHEN saved Crews are loaded, THE Crew_Logic SHALL merge the saved data over the defaults field by field and drop members or Crews that are invalid.
3. WHEN no saved Crews exist, THE Studio_Core SHALL create the starter crew "The Night Shift" with Corvin (Scout), Morrow (Builder) and Vesper (Reviewer) and the whole workspace as Scope.
4. WHEN a Crew is defined, edited or retired, or a run completes, THE Studio_Core SHALL save the Crews and post a full `state:snapshot`.

### Requirement 5: Crew logic module

**User Story:** As a developer, I want the crew rules in one pure module, so that both hosts behave the same.

#### Acceptance Criteria

1. THE Crew_Logic SHALL be a plain TypeScript module at `src/shared/crew.ts` with no `vscode` and no DOM dependency.
2. THE Crew_Logic SHALL provide the Roles, the Presets, Crow_Name selection, draft validation and normalisation, hydration of saved Crews, the member prompt builder, Hand_Off_Note trimming, the run summary and the Crew_Report builder.
3. WHEN a draft is normalised, THE Crew_Logic SHALL trim the Crew name, the Crow_Names and the Standing_Orders and cut them to their maximum lengths.

### Requirement 6: Sending a crew

**User Story:** As a user, I want to send one task to a crew, so that several roles work on it in turn.

#### Acceptance Criteria

1. WHEN the user sends a task to a Crew, THE Studio_Core SHALL create one Crew_Session in the Rookery with the Crew name as display name.
2. THE Studio_Core SHALL count a Crew_Session as one agent for Rule_Of_4, with the same overdrive escape as other agents.
3. WHEN the user sends a task to a Crew, THE Studio_Core SHALL store the task text as the last orders of the Crew.
4. IF kiro-cli is not available, THEN THE Studio_Core SHALL run the Crew_Run with the Demo_Runner and show a warning.
5. WHEN the Crew_Run starts, THE Studio_Core SHALL take the baseline of the Scope folder before the first member starts, so that diff and Undo cover the whole run.
6. IF the Scope folder is not available, THEN THE Studio_Core SHALL refuse to send and show a message naming the Crew.

### Requirement 7: Member runs and prompts

**User Story:** As a user, I want each member to start with the context it needs, so that the crew behaves as a team.

#### Acceptance Criteria

1. THE Studio_Core SHALL run the Crew_Members one after another, each as a fresh kiro-cli run with `--v3`, stream-json output and `--trust-workspace`, and with the Scope folder as working directory.
2. WHERE a Crew_Member has a Persona, THE Studio_Core SHALL pass the Persona to kiro-cli with `--agent`.
3. WHERE the trust-all-tools setting is on, THE Studio_Core SHALL pass `--trust-all-tools` to each member run.
4. THE Crew_Logic SHALL build the prompt of member i of n with these lines in order: 'You are <name>, the <role> of the Kiro crew "<crew>" (member i of n).', 'Crew order: Corvin (scout) → Morrow (builder) → …' listing every member, "The crew's task: <orders>", "Your part: <role brief>", "Standing orders for you: <notes>" only when notes exist, "Work in <scope or the whole workspace>.", and "Hand-off notes from the crew so far:" followed by each earlier member's note under "--- <name> (<role>) ---".
5. WHEN a member is not the last, THE Crew_Logic SHALL end the prompt with "When you are done, end with a short hand-off note for <next name>, the <next role>: what you did, what is left and what to watch out for."
6. WHEN a member is the last, THE Crew_Logic SHALL end the prompt with "You are the last member of the crew. When you are done, end with a short summary for the user: what the crew changed and anything they should check."
7. WHEN a member run finishes, THE Crew_Logic SHALL take the Hand_Off_Note as the last 1200 characters of the final text with blank lines collapsed.

### Requirement 8: Stage statuses and sequencing

**User Story:** As a user, I want to see where the crew is, so that I know who is working.

#### Acceptance Criteria

1. THE Studio_Core SHALL give each Stage one of the statuses waiting, at work, done, hit a snag or skipped.
2. WHEN a Crew_Run starts, THE Studio_Core SHALL set the first Stage to at work and the other Stages to waiting.
3. WHEN a member finishes successfully and another member follows, THE Studio_Core SHALL set that Stage to done, wait 1.6 seconds, and then set the next Stage to at work.
4. WHILE a Stage is at work, THE Studio_Core SHALL show the Role working line of that member as the session activity.
5. IF a member run fails, THEN THE Studio_Core SHALL stop the Crew_Run, set that Stage to hit a snag, set the remaining Stages to skipped, and set the Crew_Session to error with the message '<name> (<role>) hit a snag on "<task>"'.
6. WHEN the user stops the Crew_Session, THE Studio_Core SHALL end the current member process, set its Stage to skipped and set the remaining waiting Stages to skipped.
7. WHEN the last member finishes successfully, THE Studio_Core SHALL set the Crew_Session to done and calling the user, with the calling card '<crew> finished "<task>"', and add 1 to the Crew's completed runs.

### Requirement 9: Review of a crew run

**User Story:** As a user, I want to review a crew run like any other session, so that I stay in control of the changes.

#### Acceptance Criteria

1. WHILE a Crew_Session is shown in the dossier, THE Dossier SHALL show the Stage_Line with one chip per member, a status mark and the Role colour.
2. WHEN a Crew_Run has finished, THE Dossier SHALL show the Crew_Report, with every Hand_Off_Note in member order, as the report.
3. THE Studio_Core SHALL offer per-file counts, diff, Undo and sign-off for a Crew_Session, as for any other session.
4. WHEN the user sends a follow-up prompt to a Crew_Session, THE Studio_Core SHALL resume the kiro session of the last member.

### Requirement 10: Demo crews and approvals

**User Story:** As a user without kiro-cli, I want crews to demo, so that I can see the feature.

#### Acceptance Criteria

1. WHILE a Crew_Run uses the Demo_Runner, THE Demo_Runner SHALL let each member work for about 7 seconds.
2. THE Demo_Runner SHALL give a canned Hand_Off_Note per Role: a short plan for Scout, one starting "Built the change following the plan..." for Builder, one starting "Added three focused tests..." for Tester, one starting "Reviewed the diff: no regressions found..." for Reviewer and one starting "Updated the README section..." for Scribe.
3. THE Demo_Runner SHALL report fake diff counts for a demo Crew_Run.
4. IF the task text of a demo Crew_Run contains deploy, delete, install or push, THEN THE Demo_Runner SHALL make the first crow ask for approval, as the demo agent does.
5. WHEN a Crew_Member needs permission, THE Approval_Gate SHALL raise the approval for the Crew_Session and the working crow SHALL hold up a rose lantern.
6. WHEN the user answers an approval for a Crew_Session, THE Approval_Gate SHALL deliver the answer to the member run.

### Requirement 11: Rookery scene

**User Story:** As a user, I want a place where the crows live, so that crews have a spatial home.

#### Acceptance Criteria

1. THE Rookery SHALL be an open garden outside the house, on the lawn beside the front path or behind the graveyard courtyard, overlapping neither the house, the path nor the fence.
2. THE Rookery SHALL be reachable on foot from the rest of the garden.
3. THE Rookery SHALL contain a gnarled dead tree with perch branches, a round stone council table with up to 4 perch-stools, a Roster_Board on a wooden post, a small bell on a post, two lantern poles, a crow nest, feathers and pebbles.
4. THE Rookery SHALL follow the Candlelit Ink art direction.
5. WHILE a Crew_Run is active, THE Rookery SHALL colour its lanterns with the status colour of the run.
6. WHILE no Crew_Run is active, THE Rookery SHALL show one small candle by the Roster_Board.
7. WHEN the user presses key 5, THE camera SHALL jump to the Rookery.
8. THE top bar SHALL show a Rookery_Token after the four room tokens, with a status lamp and a line such as "The Night Shift at work".
9. WHEN the user presses Esc or walks away from the Rookery, THE camera SHALL return to the overview.
10. THE Rookery SHALL exist at all times, without a room slot, and specs and hooks SHALL NOT map to the Rookery.
11. WHEN the user interacts with the Roster_Board with the [E] key, THE Studio_Core SHALL open the Crews_Panel.
12. THE navigation grid SHALL block the player from walking through the council table and the tree.

### Requirement 12: Crows

**User Story:** As a user, I want crows that show what the crew is doing, so that I can read progress without opening a panel.

#### Acceptance Criteria

1. THE Crow_Renderer SHALL draw each crow as a side-view ink figure, blue-black with a violet sheen, ghost-lavender eyes and a collar in the Role colour, with a monocle for the Reviewer and a quill for the Scribe.
2. THE Crow_Renderer SHALL provide the poses idle (head bobs), peck, read, pull and caw, a flying pose with wing beats, a pose with a note in the beak and a pose with a lantern from the beak in green for done, rose for approval and ember for error.
3. WHEN a Crew_Run starts, THE Rookery SHALL show a ghost at the roost edge that folds into one crow per member with sparkles, after which the first crow flies to the Roster_Board, takes the note and lands on the table.
4. WHILE a Stage is at work, THE Rookery SHALL show that crow on the table in front of its stool, in the pose of its Role: Scout reads, Builder pecks, Tester pulls, Reviewer with monocle and Scribe writes with the quill.
5. WHILE a Stage is waiting, THE Rookery SHALL show that crow on a perch.
6. WHEN a hand-off occurs, THE Rookery SHALL show a paper note flying to the next crow, which hops down to the table.
7. WHEN a Crew_Session needs the user, THE Rookery SHALL show a crow fly to the bell and ring it, and the bell SHALL swing.
8. WHEN a Crew_Run is done, THE Rookery SHALL line the crows up on the table with the first holding a green lantern.
9. WHEN the user signs off a Crew_Session, THE Rookery SHALL show the crows caw and fly into the night sky.
10. THE Rookery SHALL show lookout crows on the graveyard tombstones.
11. WHILE reduced motion is requested, THE Crow_Renderer SHALL turn the idle animation of lookout crows off.
12. THE crows SHALL collide with no obstacle.

### Requirement 13: Crews panel

**User Story:** As a user, I want one panel to define, send and watch crews, so that I manage them in one place.

#### Acceptance Criteria

1. THE Crews_Panel SHALL be titled "The Rookery — Kiro crews".
2. WHEN the user activates the Roster_Board, the Rookery_Token or the "Crews" item in the ⋯ menu, THE Studio_Core SHALL open the Crews_Panel.
3. WHEN the user presses Esc, THE Crews_Panel SHALL close in the same order as the existing panels in the Esc stack.
4. THE Crews_Panel SHALL list "Crews at work" with a status lamp, the task title, the Stage chips and the state of each active Crew_Session.
5. WHEN the user clicks an entry in "Crews at work", THE Studio_Core SHALL open the dossier of that Crew_Session.
6. THE Crews_Panel SHALL show one card per Crew with the name, member chips with a crow badge, Crow_Name and Role colour, "runs: N", and the actions Edit and Retire.
7. WHEN the user retires a Crew with a Crew_Run in progress, THE Studio_Core SHALL remove the Crew and let the current run finish.
8. WHEN the user selects a Crew, THE Crews_Panel SHALL show the orders form with a textarea labelled "What should <crew> do?", an engine choice of Kiro CLI or Demo, a Rule_Of_4 warning with the overdrive option when the four slots are in use, and a "Send the crew" button.
9. WHEN the user chooses "Define a crew" or Edit, THE Crews_Panel SHALL show the editor form with a name field, a Scope dropdown listing the whole workspace and the assigned room folders, Preset chips, and member rows, each with an order number, a Crow_Name field, a Role select, a Persona select, a remove control and a Standing_Orders field.
10. THE editor form SHALL offer "+ Add a crow" while the Crew has fewer than 4 members, and Save and Cancel.
11. IF the user saves a draft with no name or no member, THEN THE Crews_Panel SHALL show "A crew needs a name and at least one member."
12. IF the user saves a new Crew while 12 Crews exist, THEN THE Crews_Panel SHALL show "The Rookery holds 12 crews. Retire one before defining another."
13. IF the user sends a Crew with empty orders, THEN THE Crews_Panel SHALL show "Tell <crew> what to do first."
14. THE Crews_Panel SHALL use the Candlelit Ink tokens and the three bundled font families.

### Requirement 14: Sounds

**User Story:** As a user, I want soft sounds for crew events, so that I notice progress without looking.

#### Acceptance Criteria

1. WHEN the user sends a Crew, THE sound module SHALL play a soft caw.
2. WHEN a hand-off occurs, THE sound module SHALL play a soft caw.
3. WHEN a crow rings the bell, THE sound module SHALL play the bell.
4. THE sound module SHALL synthesise these sounds with the existing Web Audio procedural sound module.

### Requirement 15: Preview and pages demo

**User Story:** As a visitor to the browser demo, I want to try crews, so that I can see the feature without Kiro.

#### Acceptance Criteria

1. THE browser preview SHALL run Crew_Runs with the Demo_Runner.
2. THE pages demo SHALL run Crew_Runs with the Demo_Runner.
3. THE pages demo SHALL contain the starter crew "The Night Shift".

### Requirement 16: Performance and workspace writes

**User Story:** As a user, I want crews to stay light and keep my workspace clean, so that they do not slow Kiro or add files.

#### Acceptance Criteria

1. THE Rookery SHALL draw at most 30 frames per second and at most 1920×1080 pixels per frame.
2. WHILE the webview is hidden or a game is open, THE Rookery SHALL draw nothing.
3. THE Rookery SHALL pre-render its static layers once.
4. WHEN the Rookery scene or the Crews_Panel closes, THE Crow_Renderer SHALL free the canvases and listeners it created.
5. THE Studio_Core SHALL keep all Crew run-time files in the Runtime_Folder and write none under `.kiro/`.
6. THE Studio_Core SHALL write to the workspace for a Crew_Run only through the baseline, Undo and tasks.md check-off paths already allowed, each started by a user action.
7. THE Studio_Core SHALL post a full `state:snapshot` after every Crew state change, and every new message SHALL be defined in `src/shared/protocol.ts` and handled in `src/shared/studioCore.ts`.
8. THE status priority in `src/shared/status.ts` SHALL treat a Crew_Session like any other session.
