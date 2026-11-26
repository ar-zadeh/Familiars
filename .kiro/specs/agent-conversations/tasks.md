# Implementation Plan: Agent Conversations

## Overview

The plan follows the "Order of Work" in design.md. The visible flow comes first: shared types and status, the question and spec-flow logic in the core, the demo runner and the UI, so the whole flow can be seen in `npm run preview` with no kiro-cli. The ACP runner and the hooked-chat pieces come last, because they are the part that touches real runs. The language is TypeScript in strict mode.

Rules that apply to every task:

- Keep to the files a task names. A task is one focused pass.
- Do not run `npm test` or `npm run typecheck` in a task. The Agent Stop hook runs both and speaks up only when something fails. Use the editor diagnostics (`code` tool, `diagnostics`) on the files you changed. Only the final build task runs the full commands.
- The only test work is task 2.2, which adds cases to `tests/streamParser.test.ts`. It runs only that test file. No other test file, no property test, no mock, no UI or canvas test.
- Never write run-time files under `.kiro/`. Never stage `.kiro/hooks/kiro-familiars-*.json` or `.kiro/kiro-familiars/`.
- If a check fails, fix the code once. If it fails again, stop and report the first 10 lines of output.

## Tasks

- [x] 1. Shared types, status, words and pure logic
  - [x] 1.1 Add the new types to `src/shared/types.ts`
    - Add `'waiting-answer'` to `SessionState`, `'question'` to `RoomStatus` and `NotificationKind`
    - Add `QuestionOption`, `QuestionKind`, `SessionQuestion`, `SpecType`, `SpecPhase` and `SpecFlow` as in design.md
    - Add `Session.question`, `Session.specFlow`, `Note.specType`, `Notification.ask`, `Snapshot.canFocusChat` and `Snapshot.hooksStale`
    - _Requirements: 3.6, 4.1, 4.3, 12.2, 13.11, 15.5_

  - [x] 1.2 Add the question status to `src/shared/status.ts` and `src/shared/roomText.ts`
    - `status.ts`: `ROOM_STATUS_PRIORITY` with `question` right after `approval`; `FIXED_ROOM_STATUS['waiting-answer'] = 'question'`; `STATUS_COLOURS.question = '#b9aaff'`; `plaqueText('question') = 'HAS A QUESTION'`; leave `waiting-answer` out of `NOT_STILL_WORKING` and say so in a comment
    - `roomText.ts`: `roomLine` and `rookeryLine` give `has a question`; `sessionLabel` gives `Has a question`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 5.5, 15.4_

  - [x] 1.3 Create `src/shared/questionText.ts`
    - Export the limits (`QUESTION_PARAGRAPH_MAX` 300, `QUESTION_TEXT_MAX` 2000, `QUESTION_CONTEXT_MAX` 4000, `QUESTION_OPTIONS_MAX` 8, `OPTION_TITLE_MAX` 200, `OPTION_DESCRIPTION_MAX` 300)
    - Implement `plainTextQuestion(finalText)` with the five-step rule of design.md (code fences as one block, a short trailing list is skipped, one paragraph of at most 300 characters ending in `?`)
    - Implement `tail(text, max)` and `cleanOptions(options)` (cut to 8, clip titles and descriptions, drop empty titles)
    - _Requirements: 3.5, 3.6, 15.5_

  - [x] 1.4 Create `src/shared/specFlow.ts`
    - Export `GateAction`, `GATE_QUESTION`, `GATE_PRIMARY`, `NOT_NOW`, `gateOf`, `gateAnswer`, `phaseAfterAnswer`, `autoAnswer`, `phaseStrip` and `buildPrompt` with the tables of design.md
    - `autoAnswer` compares with "contains" after `stripMarkdown`, case-insensitive, and answers only when the required option title is present
    - _Requirements: 10.2, 11.4, 11.5, 11.9, 11.10, 11.12, 11.13, 11.16, 11.17, 11.18, 12.3, 12.4, 12.6, 12.7_

  - [x] 1.5 Add the new messages and event fields to `src/shared/protocol.ts`, `src/shared/snapshot.ts` and `src/shared/hookEvents.ts`
    - `protocol.ts`: `question:answer`, `gate:choose`, `question:not-a-question`, `spec:open-file`, `chat:focus`, `specType` on `note:create`, and every new type in `WEBVIEW_MESSAGE_TYPES`; import `GateAction` type-only
    - `snapshot.ts`: `hooksStale` and `canFocusChat` default to false in `normaliseSnapshot`
    - `hookEvents.ts`: `HookLine.q` and `HookLine.opts`; `parseEventLine` reads them and drops an `opts` that is not a string array
    - _Requirements: 13.2, 15.2, 15.3_

  - [x] 1.6 Close the exhaustive switches the new union members break
    - `src/extension/familiarsView.ts`: `STATUS_THEME_COLOUR.question = 'charts.purple'`
    - `src/webview/engine/placement.ts`: `placeFor('waiting-answer')` gives the `behind-seat` place, facing south, like `waiting-approval` (the lantern carry comes in task 7.1)
    - `src/webview/ui/glyphs.tsx` (`SEAL_MARK`) and `src/webview/ui/GameOverlay.tsx` (`CURTAIN_STATUS`): minimal entries for `question`
    - Use the editor diagnostics to find any other exhaustive switch over `SessionState`, `RoomStatus` or `NotificationKind` and give it a case
    - _Requirements: 4.5, 5.5_

- [x] 2. Stream parser for questions and its test
  - [x] 2.1 Extend `src/extension/streamParser.ts`
    - Add the events `question`, `permission`, `spec-checkpoint` and `interaction`, and `messageId` on `text`
    - Add `parseRpc(message)` with the mapping table of design.md; route `session/update` through the same internal function the stream-json path uses; any other message gives `[]`
    - A `tool_call` with `_meta.kiro.toolId === 'user_input'` gives no `tool` event, nor does its later update; keep `parse(line)` unchanged for stream-json
    - _Requirements: 2.2, 3.1, 3.2, 3.3, 3.4_

  - [x] 2.2 Add the new cases to `tests/streamParser.test.ts`
    - A question event from the recorded `_kiro/userInput` request in `tests/fixtures/kiro-cli/acp-spec.jsonl`, with its request id, question text and options (title, description, recommended)
    - A spec-checkpoint event from the recorded `_kiro/spec/phaseCheckpoint` notification in the same fixture, with `spec`, `phase` and `path`
    - A line that is not JSON gives `[]`
    - If a line is needed that `acp-spec.jsonl` lacks, take it from `tests/fixtures/kiro-cli/stream-spec-questions.jsonl`; add no other case, no new fixture and no new test file
    - Run only this file: `node esbuild.config.mjs --tests && node --test dist-tests/streamParser.test.cjs`
    - _Requirements: 16.1, 16.2_

- [x] 3. Core: the question queue and answers
  - [x] 3.1 Add the contracts and snapshot fields to `src/shared/studioCore.ts`
    - `RunnerQuestion`; `RunnerHooks.ask`, `specCheckpoint` and `askApproval(command, action?)`; `RunnerHandle.answerQuestion` and `followUp` options with `keepBaseline`
    - `Adapter.focusKiroChat`, `hooksOutdated` and `writeDemoSpecFile` as optional methods
    - `hooksFor` wires `ask`, `specCheckpoint` and the `action` of `askApproval` to core methods (stubs are fine until 3.2 and 4.3); `getSnapshot` posts `canFocusChat` and `hooksStale`
    - _Requirements: 2.3, 13.6, 15.1, 15.3_

  - [x] 3.2 Implement the question queue in `src/shared/studioCore.ts`
    - Private `asks`, `autoAnswered` and `questionCount`; `onAsk` (clip, skip a duplicate `toolCallId`, auto-answer through `autoAnswer`, else queue as `question` or as `gate` when `gateOf` matches a Spec_Run); `addQuestion`; `showHead`; `clearQuestions`
    - Factor `readReview` out of `settled()` so `showHead` can keep counts and diff visible
    - The `setState` guard: while a queue is non-empty a working state other than `waiting-answer` only updates the prior state
    - `cardsForChange` adds and drops `question` cards; `addNotification` words the three cards (`question`, `gate`, `chat`) and keeps `ask`; the bell is the existing `effect:bell`; no timer, no new sound
    - _Requirements: 3.7, 4.1, 4.4, 4.7, 5.3, 6.1, 7.5, 10.1, 10.5, 11.1, 11.2, 11.3, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 15.8, 15.9_

  - [x] 3.3 Implement answering in `src/shared/studioCore.ts`
    - `question:answer` (ignore empty after trim, `UserError` over 8000 characters or for a chat question, deliver to the handle first, log `You answered: <answer>`, shift the queue, show the next head or go back to thinking in the same snapshot)
    - `gate:choose` through `gateAnswer` and `phaseAfterAnswer`; `question:not-a-question` for a plain question only (no message to the agent, state `done`)
    - Register every handler in `handle()` so an answer to a missing question just posts a snapshot
    - `stopSession`, `removeSession` and `fail` clear the queue; `fail` with an open question says `<Name> stopped before you answered` and keeps follow-up
    - _Requirements: 4.6, 4.8, 4.9, 6.6, 6.7, 6.8, 6.9, 7.4, 8.1, 8.4, 8.5, 8.6, 8.7, 8.8, 11.4, 11.5, 11.6, 11.9, 11.12, 11.13, 11.15_

- [x] 4. Core: crews, finish, spec flow and hooked chats
  - [x] 4.1 Add questions to the crew run in `src/shared/crewRun.ts`
    - `MemberRunHooks.ask` and `MemberRunHandle.answerQuestion`; a member's question goes to the core's `ask`, and the stage stays working
    - A member's final text that ends in a plain-text question pauses the run before the hand-off; the answer restarts the same member with `resumeId` and `keepBaseline`; `memberHooks` takes the mode `'normal' | 'answer' | 'followup'`
    - No other member starts while a member asks; stopping a crew in the asking state ends the member run
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7_

  - [x] 4.2 Handle the end of a turn in `src/shared/studioCore.ts`
    - In `finish`: clear the queue, raise a plain-text question for a `kiro-cli` session that can take answers (not a crew member, not a reviewer note) and return without a done card, and start the build turn when `buildPending` holds the session
    - `beginBuild` sends `buildPrompt(spec)` with `keepBaseline`, sets `flow.phase = 'building'` and the state thinking; the next finish sets `flow.phase = 'done'`
    - A `Not now` answer ends in the normal done path with the spec files in the review
    - _Requirements: 3.5, 8.2, 8.3, 11.10, 11.11, 11.14_

  - [x] 4.3 Add the spec flow to `src/shared/studioCore.ts`
    - `createNote` stores `specType` (one of the four values, else `ask`, only for mode `spec`); `startNote` sets `session.specFlow` and logs `Persona <name> is not used in spec mode` when both are set
    - `onCheckpoint` updates `flow.spec` and `flow.phase` (never backwards), keeps the absolute path in `checkpoints` (never in the snapshot), logs once per phase and shows the quill
    - `spec:open-file` opens the checkpoint path through `openPathOf` and `adapter.openFile`, with the two `UserError` texts of design.md; a spec-file touch of a `kiro-cli` session shows the quill
    - _Requirements: 1.6, 10.3, 10.4, 11.7, 11.16, 11.17, 11.18, 12.2_

  - [x] 4.4 Handle hooked chats in `src/shared/studioCore.ts`
    - `applyHookEvent`: for a `kiro-hook` session a PreToolUse with category `ask` raises a `chat` question (no runner id, no options as buttons) and sets `waiting-answer`; a PostToolUse `ask`, UserPromptSubmit, Stop or any other PreToolUse clears it; for a launched session the event is dropped
    - `chat:focus` runs `adapter.focusKiroChat` through `runAsync`, or posts the toast `Open the Kiro chat panel to answer.` when the adapter lacks it
    - Never apply the plain-text rule to a hooked session
    - _Requirements: 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10, 13.12_

- [x] 5. Demo runner and browser preview
  - [x] 5.1 Add demo questions to `src/shared/demoRunner.ts`
    - After the first working states, a prompt with `?` or `decide` (any case) raises one question with the recorded text and the options `Keep it small` and `Refactor too`; it comes before any risky-word approval
    - Register the pending question before calling `hooks.ask`; `answerQuestion` logs `Going with: <text>`, accepts typed text and finishes the run
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.11_

  - [x] 5.2 Add `writeDemoSpecFile` to `src/preview/browserHost.ts`
    - Find the spec entry by folder (or push a new one) and set the file text, so the next `listSpecs` shows it in the Grimoire
    - Leave `focusKiroChat` and `hooksOutdated` undefined so no Open Kiro chat button shows in the preview and the pages demo
    - _Requirements: 13.12, 14.6, 14.11_

  - [x] 5.3 Add the demo spec flow to `src/shared/demoRunner.ts` and `src/shared/studioCore.ts`
    - `DemoContext.spec` (type, kebab name from the first three words, `write`); `launchDemo` in the core sets it for a session with `specFlow`
    - Flow: the two opening questions, then for each phase write the fake file, raise the checkpoint, ask the gate with the recorded text and options; feedback appends a `Revised:` line and asks the same gate again
    - `Run required tasks` finishes, then the demo `followUp(buildPrompt(name))` ticks the fake tasks every 1.5 s and finishes within 10 s; `Not now` finishes as done
    - _Requirements: 14.5, 14.6, 14.7, 14.8, 14.9, 14.11_

- [x] 6. Webview: cards, dossier, task board and styles
  - [x] 6.1 Add the shared UI pieces in `src/webview/ui/Markdown.tsx`, `src/webview/ui/glyphs.tsx` and `src/webview/styles/tokens.css`
    - Export `InlineMarkdown` from `Markdown.tsx`; give `glyphs.tsx` the question seal and the `Lamp` class `lamp-question`; add the seal token to `tokens.css`
    - Use only Candlelit Ink tokens and give every light a text label
    - _Requirements: 6.1, 15.6_

  - [x] 6.2 Create `src/webview/ui/QuestionPanel.tsx` and `src/webview/styles/questions.css`, and import the CSS in `src/webview/main.tsx`
    - The three kinds of design.md: `question` (option buttons in Kiro's order, `suggested`, Answer_Box with Send disabled while empty, `Not a question` when plain), `gate` (gate buttons from `gateAnswer`, `What should change?` box, buttons disabled until `question.id` changes) and `chat` (text, Open Kiro chat when `canFocusChat`, text-only variant in the dossier)
    - Send `question:answer`, `gate:choose`, `question:not-a-question` and `spec:open-file`; for a demo session the Open buttons call `onOpenSpec`; show `+N more` when `queued > 0`
    - _Requirements: 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 7.2, 8.6, 10.7, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.12, 11.13, 11.15, 13.4, 13.5, 14.10, 15.2, 15.6_

  - [x] 6.3 Create `src/webview/ui/PhaseStrip.tsx` and add its styles to `src/webview/styles/questions.css`
    - Render `phaseStrip(session.specFlow, gateOpen)` as four words with a mark and a text for each state (`waiting for you` on the open gate)
    - _Requirements: 11.16, 11.17, 11.18, 15.6_

  - [x] 6.4 Show the question in `src/webview/ui/Dossier.tsx` and `src/webview/ui/StageLine.tsx`
    - `Dossier`: a question section first (full text as `Markdown`, `QuestionPanel` in the dossier variant, the agent's earlier words as `Markdown`), the `PhaseStrip` for a spec session, no follow-up form while asking, Stop kept; review counts and diff stay; accept an `onOpenSpec` prop
    - `StageLine`: `asking` prop marks the chip with `?`, the class `stage-chip--asking` and the title `has a question`
    - _Requirements: 4.8, 7.1, 7.2, 7.3, 7.5, 9.2, 11.16, 13.5_

  - [x] 6.5 Show the question card in `src/webview/ui/CallingCards.tsx`, `src/webview/ui/Book.tsx` and `src/webview/ui/App.tsx`
    - `CallingCards`: a `card-question` with seal, kicker, `<Name> asks: <inline markdown, 240 chars>`, `QuestionPanel`, and the actions Visit the table, Stop and Later; gate and chat wording from `card.ask`
    - `Book`: `initialSpec` prop; `App`: the `book` layer carries a spec, `openBook(spec?)`, `onOpenSpec` passed to cards and dossier, and the curtain `paused` patch carries `chat` when `card.ask === 'chat'`
    - _Requirements: 4.8, 5.4, 6.1, 6.8, 6.9, 9.3, 11.1, 11.2, 11.3, 11.8, 11.12, 13.4, 14.10_

  - [x] 6.6 Add the question curtain text in `src/webview/ui/GameOverlay.tsx`
    - `readCurtain` accepts `kind === 'question'` and the saved `chat` flag; `curtainTitle` gives `<Name> has a question` or `<Name> is waiting for you in Kiro chat`
    - _Requirements: 5.4, 13.3_

  - [x] 6.7 Add the Spec type control to `src/webview/ui/TaskBoard.tsx`
    - While Mode is Spec-driven show the fieldset `Spec type` (Ask me, Feature, Bugfix, Quick spec; Ask me by default) and send `specType` in `note:create`; the note line reads `spec-driven · feature` when a type is chosen
    - _Requirements: 12.1, 12.2_

  - [x] 6.8 Add the reconnect line to `src/webview/ui/Welcome.tsx` and `src/webview/ui/RoomMenu.tsx`
    - When `snapshot.hooksStale`, the hooks step and the `Connect Kiro hooks` item add `Reconnect hooks to see chat questions`
    - _Requirements: 13.11_

  - [x] 6.9 Add the question status styles in `src/webview/styles/panels.css`, `src/webview/styles/games.css` and `src/webview/styles/crews.css`
    - `.lamp-question` in the pulse list, `.room-token-question` in the token tint and line colour lists, `.strip-question`, and `.stage-chip--asking` in `--spectral`; reduced motion removes the pulse
    - _Requirements: 5.5, 5.7, 9.2, 15.6_

- [x] 7. Character and lights
  - [x] 7.1 Draw the question lantern in `src/webview/engine/placement.ts` and `src/webview/engine/characterRenderer.ts`
    - `Carry` gains `'lantern-violet'` and `carryFor('waiting-answer')` returns it; `placement.ts` header comment gets the new row
    - `drawArms` treats it like the other lanterns; `drawCarry` draws glass `#b9aaff` with a `?` made of one arc and one dot; the sway is on only when `s.bob` is true
    - _Requirements: 5.1, 5.2, 5.6, 5.7, 15.7_

  - [x] 7.2 Light the question lantern in `src/webview/engine/world.ts`, `src/webview/engine/dynamic.ts` and `src/webview/engine/lighting.ts`
    - `world.ts`: a `lanternGlass(carry)` helper replaces the two lantern branches; violet pulses `0.8 + 0.2 sin(2.4 t)` and is constant under reduced motion
    - `dynamic.ts` and `lighting.ts`: `question` joins `approval` in the door lantern and plaque pulse test
    - _Requirements: 5.1, 5.5, 5.7, 15.7_

  - [x] 7.3 Add the violet carry for crews in `src/webview/engine/crow.ts` and `src/webview/engine/rookery.ts`
    - `CrowCarry` gains `'lantern-violet'` with glass `#b9aaff` in `LANTERN_GLASS` and `LANTERN_COLOURS`; `rookery.ts` gives `waiting-answer` that carry and rank 3 in `pickFeatured`
    - _Requirements: 5.1, 5.2, 9.2_

- [x] 8. Checkpoint - the shared flow and the UI are in place
  - Ensure all tests pass, ask the user if questions arise. Do not run `npm test` or `npm run typecheck`: the Agent Stop hook runs both and reports failures. Check the editor diagnostics of the files changed so far.

- [x] 9. ACP transport
  - [x] 9.1 Create `src/extension/acpClient.ts` and move the process helpers from `src/extension/kiroCliRunner.ts`
    - `AcpClient` with `start`, `request`, `notify`, `reply`, `replyError`, `close`, `kill`, `AcpError`, `ACP_ARGS`; line framing, stderr tail of 2000 characters, close once, pending requests rejected on close; no `vscode` import, no shell
    - Move `killTree`, the `running` set and `stopAllKiroProcesses` here; `kiroCliRunner.ts` keeps `stopAllKiroRunners` as a one-line call so `extension.ts` does not change
    - _Requirements: 1.1, 1.11, 1.12_

  - [x] 9.2 Create `src/extension/acpRun.ts`: handshake, turns and events
    - `AcpRun`, `AcpRunOptions`, `AcpRunSink`, `TurnOptions` and `planConfig`; `initialize` with the capabilities of Requirement 1.2, `session/new` or `session/load` (history ignored until the prompt is sent), `session/set_config_option` in the order mode, model, effort, then `session/prompt`
    - Map `StreamEvent`s to sink calls as in the table of design.md (text joined with a blank line per message id, touched files through `displayPath`, tool lines, context, models); finish on `end_turn`, fail on another stop reason, an error or an early close; unknown agent requests get `-32601`
    - 30 s timeouts on everything except `session/prompt`; `This agent doesn't offer that mode.` when the mode is not listed
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.7, 1.8, 1.9, 1.10, 2.2_

  - [x] 9.3 Complete `src/extension/acpRun.ts`: permissions, questions and cancel
    - Permission: accept all when `trustAllTools`, reject with one log line when the gate is off, else queue and call `sink.approval(command, action)`; `answerApproval` replies `accept` or `reject` as `{outcome: {outcome: 'selected', optionId}}`
    - `question` events register the request id before `sink.question`; `answerQuestion` replies `{action: 'answered', answer}` (or the option form for a permission-fallback question); `hasQuestion`; `cancel` sends `session/cancel` then ends the process tree after 250 ms and reports nothing more; `whenClosed`
    - Environment `KIRO_FAMILIARS_SESSION` and `KIRO_FAMILIARS_TRUST_ALL=1`, with the comment from design.md
    - _Requirements: 1.11, 2.3, 2.4, 2.5, 2.6, 8.1_

  - [x] 9.4 Rewrite `startKiroCliRunner` over `AcpRun` in `src/extension/kiroCliRunner.ts` and pass `approvalGate` in `src/extension/hostAdapter.ts`
    - Keep the intro timers and the `show` lock; map the sink to `RunnerHooks`; `mode` is `spec` for a spec note, else the persona; the handle gets `answer`, `answerQuestion` (live request, or the next prompt for a plain question), `cancel` and `followUp` with `keepBaseline`
    - `startTurn` waits for `run.whenClosed()`, then runs `prepare()` unless `keepBaseline`; remove `buildArgs`, both `chat` spawn paths, `EXIT_NO_MODE` and the hook-not-installed warning; keep `listModels`, `listPersonas`, `probeKiroCli`
    - `hostAdapter.ts`: `startRunner` and `startMemberRun` pass `approvalGate: config.approvalGate ?? true`
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 1.9, 1.10, 2.1, 2.3, 2.4, 2.7, 8.2, 8.3_

  - [x] 9.5 Rewrite `startKiroMemberRun` over `AcpRun` in `src/extension/kiroCliRunner.ts`
    - Same engine, `MemberRunHooks` and no intro; the handle gains `answer(allow)` and `answerQuestion(id, text)`; a request with `resumeId` seeds the Kiro session id so its first step is `session/load`
    - _Requirements: 1.10, 2.7, 9.5, 9.6, 9.7_

- [x] 10. Hooked chats
  - [x] 10.1 Add the question category to `src/bridge/hookBridge.ts`
    - For `cat === 'ask'` the event line carries `q` (question text, 240 characters) and `opts` (up to 8 option titles, 240 characters each; a string entry is its own title); print nothing; leave the heartbeat rules, the Safety_Timer and the exit code as they are
    - _Requirements: 13.2_

  - [x] 10.2 Install the question hooks and wire the host in `src/extension/hooks/installer.ts`, `src/extension/hostAdapter.ts` and `src/extension/extension.ts`
    - `installer.ts`: the two `user_input` hooks (PreToolUse and PostToolUse, category `ask`) in `bridgeHookFile()`, and `isQuestionHookInstalled()`
    - `hostAdapter.ts`: `focusKiroChat` runs `kiroAgent.focusChatInput` and turns a failure into `UserError('Open the Kiro chat panel to answer.')`; `hooksOutdated` is true when hooks run and the file lacks the question hooks
    - `extension.ts`: the card toast loop also toasts a `question` card when the panel is not active, with the same Jump to room button
    - _Requirements: 13.1, 13.6, 13.7, 13.11, 4.1_

- [x] 11. Checkpoint - the real runner and hooked chats are wired
  - Ensure all tests pass, ask the user if questions arise. Do not run `npm test` or `npm run typecheck`: the Agent Stop hook runs both and reports failures. Check the editor diagnostics of the files changed since the last checkpoint.

- [x] 12. Real-run check with kiro-cli (manual, reported, no test file)
  - Create a throwaway folder under `os.tmpdir()` and a throwaway script outside the repo that bundles `src/extension/acpRun.ts` with esbuild and drives `AcpRun` against `kiro-cli` with the model `claude-haiku-5.5`, mode `spec`, and the prompt `create a spec named tiny-greet for a node script that prints hello <name>`. If `acpRun.ts` pulls in `vscode`, build the extension and drive the same steps from the installed `.vsix` instead. Do not add the script to the repo.
  - Perform and report each step: answer an opening question with an option title; pass the requirements gate with `Continue to design phase`; at the design gate send revision text once and confirm the same gate is asked again; continue to the tasks gate and answer `Not now`; confirm the turn ends and no `kiro-cli` process is left running
  - Also report: the order of events seen, whether `session/load` resumed a follow-up, whether a stop while a question is open ends the process, and anything that differs from `acp-spec.jsonl`. Fix a defect once; if it fails again, stop and report the first 10 lines of output
  - Delete the throwaway folder and script afterwards
  - _Requirements: 1.2, 1.3, 1.5, 1.8, 1.10, 1.11, 8.1, 10.6, 11.4, 11.6, 11.13_

- [x] 13. Check the flow in the browser preview with Playwright
  - Start `npm run preview` in the background (http://127.0.0.1:4173), load the Playwright tools, and stop the server afterwards
  - With demo agents check: a default note whose prompt has `?` shows the question card with two buttons and an answer box, the violet lantern and `HAS A QUESTION` plaque; an option answer and a typed answer both continue the run; Send is disabled while the box is empty; the card goes away in the same snapshot as the answer; with a game open, the curtain reads `<Name> has a question`
  - Check a Spec-driven note with Spec type Feature: the opening questions are answered for you (log line `Answered for you`), then the three gates show the right card text and buttons; the phase strip follows (`waiting for you` on the open gate); Revise sends text and the same gate returns with a `Revised:` line in the Grimoire; Open requirements.md opens the Grimoire; at the tasks gate check `Run the required tasks` (tasks ticked, done within 10 s), `Pin tasks to task boards` and `Stop here`
  - Check Spec type Ask me shows both opening questions as ordinary questions, and that no Open Kiro chat button shows
  - Fix any defect found. Take screenshots only into a temporary folder and delete them when the check is done
  - _Requirements: 4.1, 4.6, 5.4, 5.5, 6.1, 6.2, 6.4, 6.5, 6.8, 7.1, 11.1, 11.2, 11.3, 11.6, 11.8, 11.11, 11.12, 11.13, 11.16, 11.18, 12.5, 12.7, 13.12, 14.1, 14.5, 14.7, 14.8, 14.9, 14.10_

- [x] 14. Update the steering files and the README
  - `.kiro/steering/art-direction.md`: add the row `question | #b9aaff | HAS A QUESTION` to the Status = light table (lantern glass violet with a `?`)
  - `.kiro/steering/structure.md`: add the new files (`acpClient.ts`, `acpRun.ts`, `questionText.ts`, `specFlow.ts`, `QuestionPanel.tsx`, `PhaseStrip.tsx`, `questions.css`) to the tree
  - `.kiro/steering/tech.md`: the status priority becomes approval > question > ready > error > working > summoning > idle; `.kiro/steering/product.md`: add the question lantern to the spooky elements; `.kiro/steering/kiro-platform.md`: change only a line that is now stale (launched runs use `kiro-cli acp --agent-engine v3`)
  - `README.md`: a short section on questions and spec gates (a familiar can ask and wait, the answer card, the three spec gates and Spec type, hooked chats show `waiting for you in Kiro chat`, reconnect hooks to get that), and the note that real agents need a `kiro-cli` that supports `acp`
  - _Requirements: 4.3, 4.5, 5.5, 13.4, 13.11_

- [x] 15. Build, test and package
  - Run `npm run build`, `npm test` and `npm run package`; confirm the `.vsix` ships only the allowlisted files (`.vscodeignore` is unchanged) and that no file under `.kiro/` was written at run time
  - If a command fails, fix the code once; if it fails again, stop and report the first 10 lines of output. Never weaken an assertion
  - _Requirements: 15.10, 15.11, 16.2_

- [x] 16. Commit and push
  - Run `git status`, then stage by name only: `src/`, `tests/`, `.kiro/specs/agent-conversations/`, the steering files changed in task 14, `README.md`, and any other file this feature changed. Do not stage `.kiro/hooks/kiro-familiars-*.json`, `.kiro/kiro-familiars/`, `dist/`, `dist-tests/`, screenshots or the `.vsix`
  - Commit with the message `agent-conversations: familiars can ask, spec gates`, then `git push` (no force)
  - _Requirements: 15.10, 15.11_

## Notes

- No task other than 2.2 writes a test, so no task is marked optional. Do not add property tests, new test files, mocks or UI tests (testing.md).
- Tasks 12 and 13 are manual checks the implementer performs and reports. They are required.
- Each task references the granular acceptance criteria it serves.
- Several tasks edit `src/shared/studioCore.ts`; the dependency graph keeps them in separate waves.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "1.4"] },
    { "id": 2, "tasks": ["1.5", "1.6", "2.1"] },
    { "id": 3, "tasks": ["2.2", "3.1", "6.1", "7.1"] },
    { "id": 4, "tasks": ["3.2", "4.1", "5.1", "5.2", "6.2", "6.7", "6.8", "6.9", "7.2", "7.3"] },
    { "id": 5, "tasks": ["3.3", "6.3", "6.6"] },
    { "id": 6, "tasks": ["4.2", "6.4"] },
    { "id": 7, "tasks": ["4.3", "6.5"] },
    { "id": 8, "tasks": ["4.4"] },
    { "id": 9, "tasks": ["5.3"] },
    { "id": 10, "tasks": ["8"] },
    { "id": 11, "tasks": ["9.1", "10.1"] },
    { "id": 12, "tasks": ["9.2"] },
    { "id": 13, "tasks": ["9.3"] },
    { "id": 14, "tasks": ["9.4"] },
    { "id": 15, "tasks": ["9.5", "10.2"] },
    { "id": 16, "tasks": ["11"] },
    { "id": 17, "tasks": ["12"] },
    { "id": 18, "tasks": ["13"] },
    { "id": 19, "tasks": ["14"] },
    { "id": 20, "tasks": ["15"] },
    { "id": 21, "tasks": ["16"] }
  ]
}
```
