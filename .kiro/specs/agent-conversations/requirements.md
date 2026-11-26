# Requirements Document

## Introduction

Today a launched familiar cannot ask the user anything. Non-interactive `kiro-cli chat --output-format stream-json` cancels every question ("questions cannot be answered in non-interactive mode"), and `kiro-cli serve` no longer exists. The recorded fix is `kiro-cli acp` (JSON-RPC 2.0 over stdio): with the client capabilities `userInput` and `specPhaseCheckpoints`, the agent sends `_kiro/userInput` requests and waits for the answer. This feature moves every launched run to that connection and adds three things on top of it:

1. Any familiar can ask a question, stand up holding a spectral-violet lantern with a "?", and wait for the user's answer.
2. Spec-driven familiars stop at a gate after each phase (requirements, design, tasks) and wait for the user's approval, feedback or choice.
3. A familiar that belongs to the user's own Kiro IDE chat shows when that chat waits on the user and offers a button that focuses the Kiro chat panel. Familiars cannot answer inside Kiro's chat.

Platform behaviour in this document comes from the recordings in `tests/fixtures/kiro-cli/acp-spec.jsonl`, `tests/fixtures/kiro-cli/stream-spec-questions.jsonl` and `tests/fixtures/kiro-hooks/PreToolUse-user_input.json`, and from the section "Questions, spec gates and live answers" of `.kiro/steering/kiro-platform.md`. Scope notes:

- Only the feature flow (requirements, design, tasks) was recorded with gates. Gates of a bugfix spec and of a quick spec were not recorded, so a question that does not match a recorded gate is an ordinary question.
- How `_kiro/userInput` expects a sub-option (the "High-Level Design" entries under "Technical Design") was not recorded, so sub-options are not offered as buttons. The user can still type any text.
- A plain-text question in a hooked Kiro IDE chat cannot be detected, because the `Stop` payload holds only `session_id`, `hook_event_name` and `cwd`, plus optional `user_decision` and `running_jobs`, and no text.
- Over ACP, no hook fired in the recorded runs, so approval, baselines and touched files of a launched run come from the connection.

Tests follow `.kiro/steering/testing.md`: this feature adds cases only to `tests/streamParser.test.ts` (Requirement 16).

## Glossary

- **Studio_Core**: The single state owner in `src/shared/studioCore.ts`, running in the extension host and in the browser preview.
- **Kiro_Runner**: The module `src/extension/kiroCliRunner.ts` that launches and talks to kiro-cli for launched runs.
- **Launched_Run**: A run the extension starts itself: a task-board note, a spec-driven note, a follow-up, a reviewer or a crew member.
- **ACP_Connection**: One `kiro-cli acp` process and its JSON-RPC conversation over stdio, as recorded in `acp-spec.jsonl`.
- **Stream_Parser**: The pure module `src/extension/streamParser.ts` that turns kiro-cli output lines into events.
- **Familiar**: An agent session shown as a character in a room.
- **Question**: A request by a Familiar for an answer from the user. It is either a Live_Question or a Plain_Text_Question.
- **Live_Question**: A `_kiro/userInput` request on an ACP_Connection, carrying the question text (markdown), options (`title`, `description`, `recommended`) and an `askId`. The agent waits for the reply, and the recorded runs show no timeout.
- **Plain_Text_Question**: The last paragraph of a Familiar's final text when it is a single paragraph of at most 300 characters after markdown is removed, lies outside any code fence, and ends with a question mark. An example is "should I also update the README?". The turn has already ended when this Question is seen.
- **Answer**: The text the user sends for a Question: an option title, or any typed text.
- **Asking_State**: The new session state `waiting-answer`, in which a Familiar waits for an Answer.
- **Question_Lantern**: The small lantern a Familiar holds in the Asking_State, with spectral-violet glass `#b9aaff` and a "?" mark.
- **Calling_Card**: The existing parchment card that announces that an agent is done, hit a snag or needs the user.
- **Answer_Box**: A text area with a Send button for typing an Answer.
- **Dossier**: The existing panel that shows one agent's review, log and report.
- **Curtain**: The existing curtain over an open game, shown when an agent needs the user.
- **Rule_Of_4**: The existing limit of four focus slots, then a queue, with an overdrive escape.
- **Approval_Gate**: The existing mechanism that raises a rose lantern when Kiro would ask permission.
- **Spec_Run**: A launched run whose note has the mode Spec-driven.
- **Spec_Type**: The choice Ask me, Feature, Bugfix or Quick spec on the task board, shown next to Mode when Spec-driven is picked.
- **Phase_Gate**: A Live_Question of a Spec_Run whose text is "Review the requirements, then:", "Review the design, then:" or "Review the tasks, then:" and whose options hold the recorded titles: "Continue to design phase", "Continue to tasks phase", or "Run required tasks", "Run required and optional tasks" and "Not now".
- **Phase_Checkpoint**: The notification `_kiro/spec/phaseCheckpoint` with `featureName`, `phase` and `artifactPath` (absolute).
- **Phase_Strip**: The small strip in the Dossier that shows requirements → design → tasks → building.
- **Grimoire**: The existing Spec Grimoire, the book of `.kiro/specs` on a lectern.
- **Hook_Familiar**: A Familiar that stands for one of the user's own Kiro IDE or CLI chats, seen through Kiro hooks.
- **Kiro_Chat**: The chat panel of the Kiro IDE.
- **Demo_Runner**: The existing canned runner used when kiro-cli is not available and in the browser demos.
- **Room_Status**: The existing per-room status that picks the lantern colour and the plaque text.

## Requirements

### Requirement 1: Launched runs talk to kiro-cli over ACP

**User Story:** As a user, I want every launched familiar to run on a connection that can carry my answers, so that a question never gets cancelled for me.

#### Acceptance Criteria

1. WHEN a Launched_Run starts, THE Kiro_Runner SHALL start `kiro-cli acp` as one ACP_Connection, with the working directory the Kiro_Runner already uses for that run: the workspace root, or the room folder for a room outside the workspace.
2. WHEN an ACP_Connection starts, THE Kiro_Runner SHALL send `initialize` with `protocolVersion` 1, `fs` read and write set to false, `terminal` set to false, and `_meta.kiro` with `userInput` and `specPhaseCheckpoints` both true.
3. WHEN the `initialize` reply arrives, THE Kiro_Runner SHALL send `session/new` with `cwd` and an empty `mcpServers`, then `session/set_config_option` for each of `mode`, `model` and `effortLevel` that the run chose, and then `session/prompt` with the prompt as one text block.
4. WHERE a note has a persona, THE Kiro_Runner SHALL set the config option `mode` to the persona name.
5. WHERE a note is a Spec_Run, THE Kiro_Runner SHALL set the config option `mode` to `spec`.
6. IF a note is a Spec_Run and also has a persona, THEN THE Kiro_Runner SHALL set `mode` to `spec`, and THE Studio_Core SHALL add the log line "Persona <name> is not used in spec mode" to the session.
7. IF the `mode` value a run asks for is not among the values the `session/new` reply lists, THEN THE Kiro_Runner SHALL fail the run with the message "This agent doesn't offer that mode."
8. WHEN a `session/prompt` result with `stopReason` `end_turn` arrives, THE Kiro_Runner SHALL report the run as finished, with the joined text of the `agent_message_chunk` updates of that turn as the final text.
9. WHEN a follow-up is sent while the ACP_Connection of the run is open, THE Kiro_Runner SHALL send it as the next `session/prompt` of the same session.
10. WHEN a follow-up is sent after the ACP_Connection of the run has closed, THE Kiro_Runner SHALL start a new `kiro-cli acp` process, send `initialize`, send `session/load` with the saved `sessionId`, `cwd` and an empty `mcpServers`, ignore every `session/update` until the follow-up `session/prompt` is sent, and then send that prompt.
11. WHEN the user stops a Launched_Run, THE Kiro_Runner SHALL send `session/cancel` and end the process and every process it started.
12. WHEN the extension shuts down, THE Kiro_Runner SHALL end every ACP_Connection it started.

### Requirement 2: Existing run behaviour continues over ACP

**User Story:** As a user, I want review, Undo, approvals and model choice to work as before, so that moving to a live connection costs me nothing.

#### Acceptance Criteria

1. WHEN a Launched_Run or a follow-up is about to send `session/prompt`, THE Studio_Core SHALL first take the baselines it takes today, so that touched files, diffs and Undo keep working.
2. THE Stream_Parser SHALL read the `update` object of a `session/update` notification the same way as the `data.update` object of a stream-json `sessionUpdate` line, so that tool activity, touched files, context percentage and the model report reach the Studio_Core as they do today.
3. WHEN a `session/request_permission` request arrives and trustAllTools is off and the approvalGate setting is on, THE Kiro_Runner SHALL report it through the existing `askApproval` path, with the command or path from `_meta.kiro.consent.resource`, and THE Approval_Gate SHALL raise the rose lantern.
4. WHEN the user answers an approval of a Launched_Run, THE Kiro_Runner SHALL reply `{outcome: {outcome: "selected", optionId: "accept"}}` for allow and `optionId: "reject"` for deny.
5. WHERE trustAllTools is on, THE Kiro_Runner SHALL reply `optionId: "accept"` to every `session/request_permission` request without raising a lantern.
6. IF trustAllTools is off and the approvalGate setting is off, THEN THE Kiro_Runner SHALL reply `optionId: "reject"` to a `session/request_permission` request and add the log line "A tool needed permission and was denied."
7. THE Studio_Core SHALL keep the Rule_Of_4, review with per-file counts and diff, one-click Undo, follow-up prompts, model and effort choice, the Build → Review handoff, sign-off and the tasks.md check-off working for Launched_Runs as they work today.
8. THE Approval_Gate SHALL keep serving Hook_Familiars through the PermissionRequest hook as it does today.

### Requirement 3: Detecting questions

**User Story:** As a user, I want Familiars to notice when an agent asks me something, so that I am called instead of finding the question later.

#### Acceptance Criteria

1. WHEN an ACP_Connection delivers a `_kiro/userInput` request, THE Stream_Parser SHALL produce a question event with the request id, `toolCallId`, question text, options (title, description, recommended) and `askId`.
2. WHEN a `session/update` carries a `tool_call` whose `_meta.kiro.toolId` is `user_input`, THE Stream_Parser SHALL report no tool activity for it.
3. WHEN an ACP_Connection delivers a `_kiro/spec/phaseCheckpoint` notification, THE Stream_Parser SHALL produce a phase-checkpoint event with `featureName`, `phase` and `artifactPath`.
4. WHEN a line is not a JSON object, or is a JSON-RPC message the Stream_Parser does not know, THE Stream_Parser SHALL produce no events.
5. WHEN a turn ends with no Live_Question pending and the final text ends in a Plain_Text_Question, THE Studio_Core SHALL treat that paragraph as a Question of the Familiar.
6. WHEN a Question is raised, THE Studio_Core SHALL keep the agent's text of the current turn up to that point, cut to its last 4000 characters, as the context of the Question.
7. WHILE a Familiar has a Question unanswered and another Live_Question arrives for the same Familiar, THE Studio_Core SHALL queue the new Question and show it after the first is answered.

### Requirement 4: The waiting-for-your-answer state

**User Story:** As a user, I want a Familiar that waits for me to count as needing me, so that I notice it as I notice an approval.

#### Acceptance Criteria

1. WHEN a Question is raised for a Familiar, THE Studio_Core SHALL set the Familiar to the Asking_State with the status line "Has a question" and post a full `state:snapshot`.
2. THE `src/shared/status.ts` module SHALL be the only place that defines that the Asking_State counts as still working, so that a Familiar in the Asking_State keeps its focus slot.
3. THE `src/shared/status.ts` module SHALL define the Room_Status `question`, ranked directly after `approval` and above `ready`, so that a Familiar that asks gives its room the same tier as a Familiar that needs approval.
4. WHILE a room holds both a Familiar that needs approval and a Familiar in the Asking_State, THE Room_Status SHALL be `approval`.
5. THE `src/shared/status.ts` module SHALL give the Room_Status `question` the lantern glass `#b9aaff` and the plaque text "HAS A QUESTION".
6. WHEN the Answer for a Question is delivered, THE Studio_Core SHALL set the Familiar to thinking and post a full `state:snapshot`.
7. THE Studio_Core SHALL wait for an Answer with no timeout and no countdown.
8. WHILE a Familiar is in the Asking_State, THE Dossier and the Calling_Card SHALL offer Stop, so that an unanswered Question never holds a focus slot against the user's wish.
9. WHEN the user stops a Familiar in the Asking_State, THE Studio_Core SHALL remove the Question and its Calling_Card.

### Requirement 5: How a question looks and sounds

**User Story:** As a user, I want a question to look different from an approval and from a finished task, so that I know at a glance what the agent needs.

#### Acceptance Criteria

1. WHEN a Familiar enters the Asking_State, THE character renderer SHALL show the Familiar standing beside its seat holding a Question_Lantern, with the "?" mark in the glass.
2. THE Question_Lantern SHALL differ from the rose approval lantern in glass colour (`#b9aaff` against `#ff8da2`) and in the "?" mark.
3. WHEN a Familiar enters the Asking_State, THE Studio_Core SHALL post the existing bell effect for the room of that Familiar.
4. WHILE a Familiar is in the Asking_State and a game is open, THE Curtain SHALL close over the game with the text "<Name> has a question", and THE game SHALL freeze and save its state, as it does for an approval.
5. THE room lantern and the room plaque SHALL show the Room_Status `question` with the text label "HAS A QUESTION", so that the light code has a text label.
6. WHEN the Answer is delivered, THE character renderer SHALL show the Familiar put the Question_Lantern down and sit back in its seat.
7. WHILE reduced motion is requested, THE character renderer SHALL show the Question_Lantern without sway.

### Requirement 6: Calling card with options and a text box

**User Story:** As a user, I want to answer from the calling card, so that I can reply without opening anything.

#### Acceptance Criteria

1. WHEN a Question is raised, THE Studio_Core SHALL add a Calling_Card of the new kind `question` with the text "<Name> asks: <question>", where the question is shown as inline markdown cut to 240 characters.
2. WHERE the Question has options, THE Calling_Card SHALL show one button per option, in the order Kiro gave them, labelled with the option title.
3. WHERE an option is marked recommended, THE Calling_Card SHALL show the word "suggested" beside that button.
4. THE Calling_Card SHALL show an Answer_Box with a Send button, so that the user can type an Answer of their own.
5. WHILE the Answer_Box is empty after trimming, THE Calling_Card SHALL keep the Send button disabled.
6. WHEN the user presses an option button, THE Studio_Core SHALL take the option title as the Answer.
7. WHEN the user presses Send, THE Studio_Core SHALL take the trimmed text of the Answer_Box as the Answer.
8. WHEN the Answer is delivered, THE Studio_Core SHALL remove the Calling_Card in the same snapshot that moves the Familiar out of the Asking_State.
9. WHEN the user dismisses the Calling_Card without answering, THE Studio_Core SHALL keep the Question open in the Dossier.

### Requirement 7: The question in the dossier

**User Story:** As a user, I want to see the whole question with its background in the dossier, so that I can answer with the context in view.

#### Acceptance Criteria

1. WHILE a Familiar is in the Asking_State, THE Dossier SHALL show the Question at the top, above the review, with the full question text rendered as markdown.
2. WHILE a Familiar is in the Asking_State, THE Dossier SHALL show the option buttons, the "suggested" word and the Answer_Box with the same behaviour as the Calling_Card.
3. WHILE a Familiar is in the Asking_State, THE Dossier SHALL show the context of the Question, the agent's text before it, rendered as markdown.
4. WHEN the Answer is delivered, THE Studio_Core SHALL add the log entry "You answered: <answer>" to the session, cut to 240 characters.
5. WHILE a Familiar is in the Asking_State and has changed files, THE Dossier SHALL keep showing the per-file counts and the diff of those changes.

### Requirement 8: Delivering the answer

**User Story:** As a user, I want my answer to reach the agent whether it is still connected or not, so that the familiar continues with it.

#### Acceptance Criteria

1. WHEN the user answers a Live_Question, THE Kiro_Runner SHALL reply to the `_kiro/userInput` request with `{action: "answered", answer: <the Answer>}`.
2. WHEN the user answers a Plain_Text_Question while the ACP_Connection is open, THE Kiro_Runner SHALL send the Answer as the next `session/prompt` of the same session.
3. WHEN the user answers a Plain_Text_Question after the ACP_Connection has closed, THE Kiro_Runner SHALL resume the session with `session/load` as in Requirement 1.10, and then send the Answer as the prompt.
4. IF the ACP_Connection ends while a Live_Question is unanswered, THEN THE Studio_Core SHALL set the Familiar to the error state with the message "<Name> stopped before you answered", remove the Question and its Calling_Card, and keep follow-up available.
5. WHEN the user presses "Not a question" on a Plain_Text_Question, THE Studio_Core SHALL remove the Question and its Calling_Card and set the Familiar back to done, with no message sent to the agent.
6. WHERE a Plain_Text_Question is shown, THE Calling_Card and THE Dossier SHALL offer the "Not a question" button.
7. WHEN an Answer is empty after trimming, THE Studio_Core SHALL ignore the Answer and keep the Question open.
8. WHEN the user answers a Question that no longer exists, THE Studio_Core SHALL ignore the Answer and post a full `state:snapshot`.

### Requirement 9: Questions in a crew run

**User Story:** As a user, I want a crew to wait for me when a crow asks something, so that the next crow does not start on a guess.

#### Acceptance Criteria

1. WHILE a Crew_Member of a crew run is in the Asking_State, THE Studio_Core SHALL start no other member of that run.
2. WHILE a Crew_Member of a crew run is in the Asking_State, THE Studio_Core SHALL keep the stage of that member at work and mark its chip in the Stage_Line with "?".
3. WHEN a Question is raised by a Crew_Member, THE Calling_Card SHALL read "<Crow_Name> asks: <question>".
4. WHEN a Crew_Member's final text ends in a Plain_Text_Question, THE Studio_Core SHALL pause the run before the hand-off to the next member.
5. WHEN the user answers a Plain_Text_Question of a Crew_Member, THE Studio_Core SHALL send the Answer to the same kiro session of that member, and THE hand-off note SHALL be taken from the final text of the last turn.
6. WHEN the Answer is delivered, THE crew run SHALL continue with the same member.
7. WHEN the user stops a crew run in the Asking_State, THE Studio_Core SHALL end the member run and mark the stages as it does for any stop.

### Requirement 10: Spec-driven phases and gates

**User Story:** As a user, I want a spec-driven familiar to go phase by phase and stop for me after each, so that I approve the requirements, the design and the tasks before work builds on them.

#### Acceptance Criteria

1. WHEN a Spec_Run asks a Phase_Gate, THE Studio_Core SHALL treat it as a gate, and the Asking_State, the Question_Lantern, the bell and the Curtain of Requirements 4 and 5 SHALL apply.
2. THE Studio_Core SHALL take the phase of a gate from its question text: "requirements", "design" or "tasks".
3. THE Studio_Core SHALL take the spec name and the file path of a gate from the latest Phase_Checkpoint of the same Familiar.
4. WHEN a Phase_Checkpoint arrives for a Familiar, THE Studio_Core SHALL post a full `state:snapshot`, so that the Grimoire and the Phase_Strip show the new phase.
5. WHEN a question of a Spec_Run does not match a Phase_Gate, THE Studio_Core SHALL treat it as an ordinary Question.
6. WHEN the user types text at a Phase_Gate, THE Studio_Core SHALL send the text as the Answer, and the agent revises the document and asks the same gate again, as recorded.
7. WHEN a Spec_Run is in the Asking_State at a Phase_Gate, THE Calling_Card and THE Dossier SHALL show the gate buttons of Requirement 11 in place of the option buttons.

### Requirement 11: Gate cards, buttons and the phase strip

**User Story:** As a user, I want clear buttons at each gate and a strip that shows where the spec stands, so that I can move the spec forward or send it back.

#### Acceptance Criteria

1. WHEN a gate for the requirements opens, THE Calling_Card SHALL read "<Name> finished the requirements for <spec>" and show the buttons [Proceed to design], [Revise…], [Open requirements.md] and [Open in the Grimoire].
2. WHEN a gate for the design opens, THE Calling_Card SHALL read "<Name> finished the design for <spec>" and show the buttons [Proceed to tasks], [Revise…], [Open design.md] and [Open in the Grimoire].
3. WHEN a gate for the tasks opens, THE Calling_Card SHALL read "<Name> finished the tasks for <spec>" and show the buttons [Run the required tasks], [Pin tasks to task boards], [Stop here], [Revise…] and [Open tasks.md].
4. WHEN the user presses [Proceed to design], THE Studio_Core SHALL answer "Continue to design phase".
5. WHEN the user presses [Proceed to tasks], THE Studio_Core SHALL answer "Continue to tasks phase".
6. WHEN the user presses [Revise…], THE Calling_Card or THE Dossier SHALL show an Answer_Box labelled "What should change?", and WHEN the user presses Send, THE Studio_Core SHALL send the text as the Answer.
7. WHEN the user presses [Open requirements.md], [Open design.md] or [Open tasks.md], THE host SHALL open the file at the `artifactPath` of the latest Phase_Checkpoint in the editor, and THE gate SHALL stay open.
8. WHEN the user presses [Open in the Grimoire], THE webview SHALL open the Grimoire on that spec, and THE gate SHALL stay open.
9. WHEN the user presses [Run the required tasks], THE Studio_Core SHALL answer "Run required tasks".
10. WHEN the turn ends after the answer "Run required tasks", THE Studio_Core SHALL send a new `session/prompt` on the same session that begins "Run the required tasks of the <spec> spec" and asks for the tasks to be implemented one by one with each ticked in tasks.md, as Kiro IDE's run all tasks does.
11. WHILE the required tasks are being built, THE Familiar SHALL show the working states of tool activity, the Phase_Strip SHALL mark "building", and THE Grimoire SHALL show tasks.md as the agent ticks the tasks.
12. WHEN the user presses [Pin tasks to task boards], THE Studio_Core SHALL answer "Not now" and THE webview SHALL open the Grimoire on that spec.
13. WHEN the user presses [Stop here], THE Studio_Core SHALL answer "Not now".
14. WHEN the turn ends after the answer "Not now", THE Studio_Core SHALL set the Familiar to done with the spec files in its review.
15. WHILE a gate answer is being delivered, THE Calling_Card and THE Dossier SHALL disable the gate buttons.
16. WHILE a Spec_Run is shown in the Dossier, THE Dossier SHALL show the Phase_Strip with the steps requirements, design, tasks and building as words, each marked done, current or not yet reached.
17. WHILE a Spec_Run has received no Phase_Checkpoint, THE Phase_Strip SHALL mark no step as current.
18. WHILE a gate is open, THE Phase_Strip SHALL mark the phase of the gate as current, with the label "waiting for you".

### Requirement 12: Spec type on the task board and automatic answers

**User Story:** As a user, I want to pick the kind of spec on the task board, so that the opening questions Kiro asks are answered for me.

#### Acceptance Criteria

1. WHILE the Mode of a note on the task board is Spec-driven, THE task board SHALL show the choice Spec_Type next to Mode, with the values Ask me, Feature, Bugfix and Quick spec, and with Ask me selected by default.
2. THE Studio_Core SHALL store the Spec_Type on the note and carry it through `note:create`.
3. WHEN a Spec_Run asks a question whose text contains "new feature or a bugfix" and whose options hold the recorded titles, and the Spec_Type is not Ask me, THE Studio_Core SHALL answer "Build a Feature" for Feature, "Fix a Bug" for Bugfix and "Quick Spec" for Quick spec.
4. WHEN a Spec_Run asks the question "What do you want to start with?" with an option titled "Requirements", and the Spec_Type is not Ask me, THE Studio_Core SHALL answer "Requirements".
5. WHEN the Studio_Core answers a question itself, THE Studio_Core SHALL add the log entry "Answered for you: <answer>", raise no Calling_Card and ring no bell.
6. IF the option title that the Spec_Type calls for is not among the options of the question, THEN THE Studio_Core SHALL show the question as an ordinary Question.
7. WHERE the Spec_Type is Ask me, THE Studio_Core SHALL show both opening questions as ordinary Questions.
8. THE Studio_Core SHALL answer a question automatically at most once for each `toolCallId`.

### Requirement 13: Hook familiars waiting in the Kiro chat

**User Story:** As a user of the Kiro IDE chat, I want my familiar to tell me when my chat waits for me, so that I do not leave it standing.

#### Acceptance Criteria

1. WHEN the user connects the hooks, THE hook installer SHALL add one PreToolUse hook and one PostToolUse hook with the matcher `user_input`, each running the bridge script with a category for questions, in the same `.kiro/hooks/kiro-familiars-*.json` files as the other hooks.
2. WHEN the bridge script receives a `user_input` PreToolUse payload, THE bridge script SHALL append one event line that carries the session id, the question text and the option titles, each cut to 240 characters, and print nothing.
3. WHEN the Studio_Core reads that event for a Hook_Familiar, THE Studio_Core SHALL set the Familiar to the Asking_State, and the lantern, plaque, bell and Curtain of Requirements 4 and 5 SHALL apply, with the Curtain text "<Name> is waiting for you in Kiro chat".
4. WHILE a Hook_Familiar is in the Asking_State, THE Calling_Card SHALL read "<Name> is waiting for you in Kiro chat" and show the button [Open Kiro chat].
5. WHILE a Hook_Familiar is in the Asking_State, THE Dossier SHALL show the question text and the option titles as text under the label "Answer in Kiro chat", with no option buttons and no Answer_Box.
6. WHEN the user presses [Open Kiro chat], THE extension host SHALL run the command `kiroAgent.focusChatInput`.
7. IF the command `kiroAgent.focusChatInput` fails, THEN THE extension host SHALL post the toast "Open the Kiro chat panel to answer."
8. WHEN a `user_input` PostToolUse event, a UserPromptSubmit event or a Stop event arrives for a Hook_Familiar in the Asking_State, THE Studio_Core SHALL remove the Question and its Calling_Card and set the Familiar to thinking, or to done on Stop.
9. WHEN a hook event for a question names a session that belongs to a Launched_Run, THE Studio_Core SHALL ignore the event, because the Launched_Run is answered over its ACP_Connection.
10. THE Studio_Core SHALL NOT apply the Plain_Text_Question rule to a Hook_Familiar, because the Stop payload holds no text.
11. WHILE the hooks are connected from an earlier version and lack the question hooks, THE hook status text SHALL read "Reconnect hooks to see chat questions".
12. THE browser preview and the pages demo SHALL show no [Open Kiro chat] button.

### Requirement 14: Demo agents ask and gate

**User Story:** As a visitor to the browser demo, I want demo agents that ask and gate, so that I can see the whole flow without Kiro.

#### Acceptance Criteria

1. WHEN the prompt of a demo note contains "?" or the word "decide" in any letter case, THE Demo_Runner SHALL raise one Live_Question after its first working states, with the text "Should I keep the change small or refactor the surrounding code too?" and the two options "Keep it small" and "Refactor too".
2. WHEN a demo prompt also contains a word that makes the Demo_Runner ask for approval, THE Demo_Runner SHALL raise the question first.
3. WHEN the Answer to a demo question is delivered, THE Demo_Runner SHALL continue and finish, and the log SHALL name the Answer.
4. WHEN the user types an Answer to a demo question, THE Demo_Runner SHALL accept the text.
5. WHEN a demo note is a Spec_Run, THE Demo_Runner SHALL raise the two opening questions unless the Spec_Type answers them, and then go through the gates for requirements, design and tasks.
6. WHEN a demo Spec_Run reaches a phase, THE Demo_Runner SHALL add the fake spec file for that phase (`requirements.md`, `design.md`, `tasks.md`) to the in-memory specs of the preview, raise the matching Phase_Checkpoint and ask the gate.
7. WHEN the user sends feedback at a demo gate, THE Demo_Runner SHALL add a "Revised:" line with that feedback to the fake file and ask the same gate again.
8. WHEN the user presses [Run the required tasks] at a demo gate, THE Demo_Runner SHALL tick the tasks of the fake `tasks.md` one by one and finish within 10 seconds.
9. WHEN the user presses [Pin tasks to task boards] or [Stop here] at a demo gate, THE Demo_Runner SHALL finish the run as done.
10. WHILE the preview or the pages demo runs, THE [Open requirements.md], [Open design.md] and [Open tasks.md] buttons SHALL open the Grimoire on that spec, because no editor exists there.
11. THE Demo_Runner SHALL run these flows in the browser preview and in the pages demo without kiro-cli.

### Requirement 15: Architecture, performance, art direction and writes

**User Story:** As a maintainer, I want the feature to follow the repository rules, so that both hosts behave the same and the studio stays light.

#### Acceptance Criteria

1. THE Studio_Core SHALL own all Question, gate and Phase_Strip state, and SHALL post a full `state:snapshot` after every change of it.
2. THE webview SHALL render Questions and gates from snapshots and SHALL send typed messages for answering a Question, choosing a gate action, dismissing a Plain_Text_Question as not a question and focusing the Kiro chat.
3. THE `src/shared/protocol.ts` module SHALL define each new message and the new `specType` field of `note:create`, and THE Studio_Core SHALL handle each of them, so that the extension host and the browser preview behave the same.
4. THE `src/shared/status.ts` module SHALL be the only place that defines whether the Asking_State counts as still working and where the Room_Status `question` ranks.
5. THE snapshot SHALL hold for each Question at most 2000 characters of question text, at most 4000 characters of context and at most 8 options.
6. THE Question_Lantern, the Curtain text, the Calling_Card and the Phase_Strip SHALL use the Candlelit Ink tokens `--spectral`, `--brass`, `--bone` and the three bundled font families, and SHALL give every light code a text label.
7. THE Question_Lantern SHALL stay within the existing budget of at most 30 frames per second and at most 1920×1080 pixels per frame, and THE character renderer SHALL draw nothing while the webview is hidden or a game is open.
8. THE Studio_Core SHALL add no timer, streak or countdown for a Question or a gate.
9. THE Studio_Core SHALL use the existing bell sound for a Question and add no new sound.
10. THE Kiro_Runner SHALL write no run-time file under `.kiro/`.
11. THE Studio_Core SHALL write to the workspace only through the paths already allowed: baselines, Undo, tasks.md check-off on sign-off, hook files on connect, and the files the agents write themselves.

### Requirement 16: Testing

**User Story:** As a maintainer, I want the test budget kept, so that tests exist only where a bug would hurt files or stall Kiro.

#### Acceptance Criteria

1. THE project SHALL add cases to `tests/streamParser.test.ts` only, taken from `tests/fixtures/kiro-cli/acp-spec.jsonl`: a question event from a recorded `_kiro/userInput` request with its options, a phase-checkpoint event from a recorded `_kiro/spec/phaseCheckpoint` notification, and no events for a line that is not JSON.
2. THE project SHALL add no other test file and no property-based test for this feature.
3. WHEN a task of `tasks.md` does not write the cases of acceptance criterion 1, THE tasks.md SHALL mark it optional with `- [ ]*`.
