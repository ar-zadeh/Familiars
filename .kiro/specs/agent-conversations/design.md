# Design Document

## Overview

Agent conversations let a launched familiar ask the user a question and wait, stop at each spec phase for approval, and let a hooked Kiro IDE chat say it is waiting. The work has three parts:

1. **Transport.** Every launched run moves from `kiro-cli chat --output-format stream-json` to `kiro-cli acp --agent-engine v3` (JSON-RPC 2.0, one JSON object per line). Only that connection can carry an answer back.
2. **Questions in the core.** `StudioCore` owns a per-session question queue, the new session state `waiting-answer`, the new room status `question`, the calling cards, the gates and the spec phase strip. The webview renders them from snapshots and sends typed messages.
3. **Hooked chats.** A `user_input` PreToolUse and PostToolUse hook pair lets a Hook_Familiar show "waiting for you in Kiro chat". It carries no answer box, only a button that focuses the Kiro chat panel.

The design follows the code that exists today:

- **The host owns the state.** The question queue, gates, auto-answers and phase strip live in `src/shared/studioCore.ts` and run unchanged in the extension host and in the browser preview. The only host-specific parts are the ACP runner (extension) and the demo runner (shared).
- **The webview renders from snapshots.** No new host-to-webview message is needed. The bell reuses `effect:bell`, and the curtain reuses the existing "a new calling card arrived while a game is open" rule in `App.tsx`.
- **Platform facts come from the recordings.** Message shapes are those in `tests/fixtures/kiro-cli/acp-spec.jsonl` and the section "Questions, spec gates and live answers" of `.kiro/steering/kiro-platform.md`.
- **The language is TypeScript in strict mode.** Code samples below are TypeScript.

### Decisions

| # | Decision | Why |
|---|---|---|
| D1 | One `kiro-cli acp` process per turn. When a turn ends (the `session/prompt` result arrives), the process is closed. A follow-up, a typed answer to a Plain_Text_Question, "Run the required tasks" and a revise after the turn ended each start a new process, `session/load` the Kiro session id, ignore the replayed history until the new `session/prompt` is sent, then prompt. A Live_Question keeps the process open until it is answered, cancelled or stopped. | No idle process to leak or track. The recorded `session/load` resume works (`acp-spec.jsonl` notes, `agentCapabilities.loadSession`). The old `--resume-id` path was the same shape: one process per turn. |
| D2 | Two new host files: `acpClient.ts` (JSON-RPC over a child process, no protocol knowledge) and `acpRun.ts` (one run: handshake, config options, turns, events, permission and question replies). `kiroCliRunner.ts` keeps the UI-facing runners and becomes a thin adapter over `AcpRun`. | The note runner and the crew member runner duplicate about 70 lines of stdout buffering today. Both now share one engine. |
| D3 | The core keeps a FIFO of questions per session (`asks`). The snapshot holds only the head (`Session.question`) plus the count behind it (`queued`). | Requirement 3.7 queues a second question. The dossier and the card show one at a time. |
| D4 | One new session state, `waiting-answer`. One new room status, `question`. One new notification kind, `question`, with an `ask` subtype (`question`, `gate`, `chat`) so the card, the curtain and the toast can word themselves. | `status.ts` stays the only place that ranks and colours them. Gates and chat questions are the same state as a plain question: the user is needed. |
| D5 | A gate is an ordinary Live_Question recognised by its exact text and option titles, only for a Spec_Run (`session.specFlow` set). Anything else is an ordinary question. | Only the feature flow was recorded (Requirements scope notes). A bugfix or quick spec gate that does not match shows its own option buttons. |
| D6 | Auto-answers of the two opening questions happen in the core (`onAsk`), not in the runner. | One implementation for the real runner and the demo runner. The runner only forwards the answer to the request. |
| D7 | The PermissionRequest hook is not used for launched runs. Every launched run passes `KIRO_FAMILIARS_SESSION` and `KIRO_FAMILIARS_TRUST_ALL=1` in its environment, whatever the setting, so the bridge steps aside if hooks fire inside an ACP session. The real `trustAllTools` setting is applied by the ACP runner itself. | Approvals now arrive as `session/request_permission` on the connection. If a workspace hook did fire too, the user would see two rose lanterns. For hooked IDE chats nothing changes. |
| D8 | A Plain_Text_Question is detected in the core when a kiro-cli turn finishes, by a pure function in `src/shared/questionText.ts`. For a crew member, `crewRun.ts` calls the same function before the hand-off. | The turn has already ended, so the question is a property of the final text and not of the stream. |
| D9 | "Run the required tasks" is a second `session/prompt` on the same Kiro session, sent with `keepBaseline`, so the baseline of the run is not retaken. | One review (counts, diff, Undo) then covers the spec files and the code the build wrote. |
| D10 | A chat question is `Session.question.kind === 'chat'`. There is no separate `inChat` field. | `kind` already says it. Fewer fields to keep in step. |
| D11 | The demo runner asks and gates through the same hooks and the same core path. It writes fake spec files through a new optional Adapter method that only the browser preview implements. | Requirement 14 asks for the whole flow without kiro-cli. In the extension host a demo agent writes nothing to the workspace. |
| D12 | The gate buttons "Open requirements.md", "Open design.md" and "Open tasks.md" send `spec:open-file` for a real run. For a demo run the webview opens the Grimoire instead. | A demo agent has no file in an editor. This follows Requirement 14.10 in the preview, the pages demo and the extension. |

### Where the requirements and the brief were reconciled

| Point | Decision |
|---|---|
| "Stop here" at the tasks gate | Requirement 11.13 wins: it answers "Not now", a recorded option that ends the turn cleanly. A cancelled `_kiro/userInput` makes the agent go on to the next phase (kiro-platform.md), so `session/cancel` is used only by the Stop button (Requirement 4.8), which ends the run. |
| Requirement 1.9 (follow-up while the connection is open) | Subsumed by D1. After a turn result the process is closed in the same tick, so a follow-up always takes the Requirement 1.10 path. The only open connection is one that waits at a Live_Question, and its answer is the `_kiro/userInput` reply (Requirement 8.1). |
| Plain_Text_Question, "paragraph before a trailing short list" | A list is not a paragraph, so the last paragraph of a text that ends in a short list is the one before the list. This is consistent with Requirement 3.5 and is the only extension. |
| Options carry `recommended` | Requirement 3.1 and 6.3 need it, so `QuestionOption` has `title`, `description?` and `recommended?`. |

## Architecture

```mermaid
flowchart LR
  subgraph Webview
    CC[CallingCards] --> QP[QuestionPanel]
    DS[Dossier] --> QP
    DS --> PS[PhaseStrip]
    TB[TaskBoard: Spec type]
    GO[GameOverlay: curtain]
  end
  QP -- question:answer / gate:choose / question:not-a-question / spec:open-file / chat:focus --> BR[bridge]
  TB -- note:create specType --> BR
  BR --> CORE[StudioCore]
  CORE -- state:snapshot / effect:bell --> BR
  CORE -- hooksFor: ask, specCheckpoint, askApproval, finish, fail --> CORE
  subgraph Extension host
    KR[kiroCliRunner.ts adapters] --> RUN[acpRun.ts AcpRun]
    RUN --> CL[acpClient.ts AcpClient]
    CL -- JSON-RPC lines --> P[kiro-cli acp --agent-engine v3]
    RUN --> SP[streamParser.ts parseRpc]
  end
  CORE -- startRunner / startMemberRun --> KR
  KR -- RunnerHooks / MemberRunHooks --> CORE
  DEMO[demoRunner.ts] -- same hooks --> CORE
  HB[hook bridge: user_input hooks] -- events.jsonl --> CORE
```

### A question round trip

```mermaid
sequenceDiagram
  participant K as kiro-cli acp
  participant C as AcpClient and AcpRun
  participant S as StudioCore
  participant W as Webview
  K->>C: request _kiro/userInput (id 7, question, options)
  C->>S: hooks.ask(RunnerQuestion)
  S->>S: auto-answer? gate? queue it
  S->>S: state waiting-answer, calling card, effect:bell
  S->>W: state:snapshot (Session.question, card)
  W->>S: question:answer {sessionId, text}
  S->>C: handle.answerQuestion(id, text)
  C->>K: response id 7 {action: answered, answer: text}
  S->>S: log "You answered", card gone, state thinking
  S->>W: state:snapshot
  K->>C: session/update (tool_call, text, ...)
```

### Run flow of a spec-driven note

1. The user pins a note with Mode "Spec-driven" and a Spec type. `note:create` carries `specType`.
2. `startNote` creates the session with `specFlow = { specType }` and starts the runner with `mode: 'spec'`.
3. The agent asks the two opening questions. With a Spec type other than "Ask me", the core answers them (`Answered for you: ...`). Otherwise the user sees cards.
4. The agent writes a phase document. `_kiro/spec/phaseCheckpoint` moves the phase strip. The agent then asks the phase gate. The card offers the gate buttons.
5. After "Run the required tasks", the agent ends its turn. The core sends a second prompt on the same session. The strip shows "building" while the agent ticks tasks.md, which the existing file watcher rescans.
6. When the build turn ends the familiar is done, and the review holds the spec files and the code.

## File layout

New files:

```text
src/extension/acpClient.ts        JSON-RPC 2.0 lines over one child process; killTree and the running-process set move here
src/extension/acpRun.ts           one run over ACP: handshake, config options, turns, event mapping, permission and question replies
src/shared/questionText.ts        pure: the Plain_Text_Question rule, option and text clipping
src/shared/specFlow.ts            pure: gate recognition, gate answers, auto-answers, phase transitions, phase strip marks
src/webview/ui/QuestionPanel.tsx  the question body shared by the calling card and the dossier: options, gate buttons, answer box, chat note
src/webview/ui/PhaseStrip.tsx     requirements, design, tasks, building as words with marks
src/webview/styles/questions.css  question card, answer box, gate buttons, phase strip, curtain text
```

Changed files:

```text
src/shared/types.ts          SessionState 'waiting-answer'; RoomStatus 'question'; NotificationKind 'question'; QuestionOption, SessionQuestion, SpecType, SpecPhase, SpecFlow; Session.question, Session.specFlow; Note.specType; Notification.ask; Snapshot.canFocusChat, Snapshot.hooksStale
src/shared/status.ts         waiting-answer is still working; room status question, ranked after approval; colour; plaque text
src/shared/protocol.ts       question:answer, gate:choose, question:not-a-question, spec:open-file, chat:focus; note:create.specType; the WEBVIEW_MESSAGE_TYPES table
src/shared/snapshot.ts       hooksStale and canFocusChat default to false
src/shared/roomText.ts       labels for the question status (roomLine, sessionLabel, rookeryLine)
src/shared/hookEvents.ts     HookLine.q and HookLine.opts; parseEventLine reads them
src/shared/studioCore.ts     RunnerHooks.ask, specCheckpoint, askApproval(command, action); RunnerHandle.answerQuestion and followUp options; Adapter.focusKiroChat, hooksOutdated, writeDemoSpecFile; the question queue, gates, auto-answers, plain-text questions, building, hook events
src/shared/crewRun.ts        MemberRunHooks.ask; MemberRunHandle.answerQuestion; plain-text pause and resume before the hand-off
src/shared/demoRunner.ts     questions, the spec flow with three gates, DemoContext.spec
src/extension/streamParser.ts  question, permission, spec-checkpoint and interaction events; parseRpc; user_input suppression; text message ids
src/extension/kiroCliRunner.ts startKiroCliRunner and startKiroMemberRun rewritten over AcpRun; buildArgs and the two chat spawn paths removed
src/extension/hostAdapter.ts   approvalGate passed to runners; focusKiroChat; hooksOutdated
src/extension/extension.ts     VS Code toast for a question card
src/extension/familiarsView.ts theme colour for the question status
src/extension/hooks/installer.ts  the two user_input hooks; isQuestionHookInstalled
src/bridge/hookBridge.ts     the ask category: question text and option titles in the event line
src/preview/browserHost.ts   writeDemoSpecFile into the in-memory specs
src/webview/ui/App.tsx       book layer takes a spec; onOpenSpec; curtain patch carries the ask subtype
src/webview/ui/CallingCards.tsx  question card
src/webview/ui/Dossier.tsx   question card on top, phase strip, no follow-up form while asking
src/webview/ui/TaskBoard.tsx Spec type control
src/webview/ui/Book.tsx      initialSpec prop
src/webview/ui/GameOverlay.tsx  curtain text and status for question
src/webview/ui/StageLine.tsx asking chip
src/webview/ui/Welcome.tsx, RoomMenu.tsx  "Reconnect hooks to see chat questions"
src/webview/ui/Markdown.tsx  exports InlineMarkdown
src/webview/ui/glyphs.tsx    question seal; Lamp class for the new status
src/webview/engine/placement.ts, characterRenderer.ts, world.ts, crow.ts, rookery.ts  the question lantern
src/webview/engine/dynamic.ts, lighting.ts  door lantern and plaque pulse for question
src/webview/styles/tokens.css, panels.css, games.css, crews.css, main.tsx  seal token, lamp and token selectors, strip, import of questions.css
```

No file under `.kiro/` is written at run time. No setting is added to `package.json`, and `.vscodeignore` does not change.

## Components and Interfaces

### Shared types (`src/shared/types.ts`)

```ts
export type SessionState = /* existing */ | 'waiting-answer';
export type RoomStatus = 'approval' | 'question' | 'ready' | 'error' | 'working' | 'summoning' | 'idle';
export type NotificationKind = 'done' | 'error' | 'approval' | 'question';

export type SpecType = 'ask' | 'feature' | 'bugfix' | 'quick';
/** The phase document names. Also the three gate phases. */
export type SpecPhase = SpecFileKind | 'building' | 'done' | 'stopped';

export interface QuestionOption {
  title: string;
  description?: string;
  recommended?: boolean;
}

export type QuestionKind = 'question' | 'gate' | 'chat';

/** The question a session waits on. Only the head of the session's queue is in the snapshot. */
export interface SessionQuestion {
  id: string;                   // 'q-<n>', made by the core
  kind: QuestionKind;
  text: string;                 // markdown, at most 2000 characters
  options: QuestionOption[];    // at most 8, in the order Kiro gave them
  context: string;              // markdown, the last 4000 characters of the agent's text before the question
  phase?: SpecFileKind;         // gates only
  plain: boolean;               // a Plain_Text_Question: "Not a question" is offered
  queued: number;               // questions waiting behind this one
  at: number;
}

export interface SpecFlow {
  specType: SpecType;
  /** The feature name from the latest phase checkpoint. */
  spec?: string;
  /** Unset until the first checkpoint (Requirement 11.17). */
  phase?: SpecPhase;
}
```

`Session` gains `question?: SessionQuestion` and `specFlow?: SpecFlow`. `Note` gains `specType?: SpecType` (unset means `'ask'`). `Notification` gains `ask?: QuestionKind`. `Snapshot` gains `canFocusChat: boolean` (the host can focus the Kiro chat) and `hooksStale: boolean` (hooks are connected and lack the question hooks). A gate keeps its `options` from Kiro, but the webview does not render them: it renders the gate buttons instead (Requirement 10.7).

### Status rules (`src/shared/status.ts`)

- `isStillWorking`: no change to `NOT_STILL_WORKING`, so `waiting-answer` counts as still working and keeps its slot (Requirement 4.2). A comment names the state. Stop frees the slot, as for any session.
- `ROOM_STATUS_PRIORITY`: `['approval', 'question', 'ready', 'error', 'working', 'summoning', 'idle']`.
- `FIXED_ROOM_STATUS['waiting-answer'] = 'question'`.
- `STATUS_COLOURS.question = '#b9aaff'`. `plaqueText('question') = 'HAS A QUESTION'`.

### Words (`src/shared/roomText.ts`)

`roomLine` and `rookeryLine` give `has a question` for the status. `sessionLabel` gives `Has a question`. The status line a session shows while asking is `Has a question` (Requirement 4.1).

### Protocol (`src/shared/protocol.ts`)

New `WebviewToHost` members, each added to `WEBVIEW_MESSAGE_TYPES`:

```ts
  /** Answers the head question of a session: an option title or typed text. */
  | { type: 'question:answer'; sessionId: string; text: string }
  /** A gate button. `text` is the revision text for 'revise'. */
  | { type: 'gate:choose'; sessionId: string; action: GateAction; text?: string }
  /** "Not a question" on a Plain_Text_Question. */
  | { type: 'question:not-a-question'; sessionId: string }
  /** Opens requirements.md, design.md or tasks.md at the path of the latest phase checkpoint. */
  | { type: 'spec:open-file'; sessionId: string; file: SpecFileKind }
  /** Focuses the Kiro IDE chat input. */
  | { type: 'chat:focus' }
```

`note:create` gains `specType?: SpecType`. There is no new `HostToWebview` member. `GateAction` is `'proceed' | 'run-tasks' | 'pin-tasks' | 'stop-here' | 'revise'`, exported from `specFlow.ts` and imported type-only by `protocol.ts`.

### Question text and spec flow (pure, `src/shared`)

`questionText.ts`:

```ts
export const QUESTION_PARAGRAPH_MAX = 300;
export const QUESTION_TEXT_MAX = 2000;
export const QUESTION_CONTEXT_MAX = 4000;
export const QUESTION_OPTIONS_MAX = 8;
export const OPTION_TITLE_MAX = 200;
export const OPTION_DESCRIPTION_MAX = 300;

/** The Plain_Text_Question at the end of a final text, and the text before it. */
export function plainTextQuestion(finalText: string): { question: string; before: string } | undefined;
export function tail(text: string, max: number): string;                      // the last `max` characters
export function cleanOptions(options: readonly QuestionOption[]): QuestionOption[];  // cut to 8, titles and descriptions clipped, empty titles dropped
```

`plainTextQuestion` works in this order:

1. Split the text into blocks at blank lines, keeping fenced code (` ``` ` or `~~~`) as one block each. A fence that is never closed makes the rest of the text one code block.
2. If the last block is a code block, a heading, a table or a quote of more than one line: `undefined`.
3. If the last block is a list (every line starts with `-`, `*`, `+` or `N.`), has at most 8 items and each item is one line of at most 200 characters, drop it and take the block before it. Any other list: `undefined`.
4. The candidate must be one block with no blank line inside. Its plain text is `stripMarkdown` of each line, joined with a space and trimmed. It must be 300 characters or fewer and end with `?`, optionally followed by `)`, `"` or `'`.
5. Return the candidate as the original markdown block (trimmed) and everything before it as `before`.

`specFlow.ts`:

```ts
export type GateAction = 'proceed' | 'run-tasks' | 'pin-tasks' | 'stop-here' | 'revise';

export const GATE_QUESTION: Record<SpecFileKind, string> = {
  requirements: 'Review the requirements, then:',
  design: 'Review the design, then:',
  tasks: 'Review the tasks, then:',
};
export const GATE_PRIMARY: Record<SpecFileKind, string> = {
  requirements: 'Continue to design phase',
  design: 'Continue to tasks phase',
  tasks: 'Run required tasks',
};
export const NOT_NOW = 'Not now';

/** The phase of a gate, or undefined. Text and option titles must both match, ignoring case and markdown marks. */
export function gateOf(text: string, options: readonly { title: string }[]): SpecFileKind | undefined;

/** The answer a gate button sends. undefined when the action does not exist at that phase (for example 'run-tasks' at the design gate) or 'revise' has no text. */
export function gateAnswer(phase: SpecFileKind, action: GateAction, text?: string): string | undefined;

/** The phase after an answer: requirements -> design, design -> tasks, 'Run required tasks' -> building, 'Not now' -> stopped. Free text leaves it. */
export function phaseAfterAnswer(phase: SpecFileKind, answer: string): SpecPhase;

/** The answer the core gives an opening question for a Spec type, or undefined to show the question. */
export function autoAnswer(specType: SpecType, text: string, options: readonly { title: string }[]): string | undefined;

export type StripMark = 'done' | 'current' | 'waiting' | 'ahead';
export function phaseStrip(flow: SpecFlow | undefined, gateOpen: boolean): Array<{ step: 'requirements' | 'design' | 'tasks' | 'building'; mark: StripMark }>;

export function buildPrompt(spec: string | undefined): string;
```

The gate answers:

| Gate | Button | `gate:choose` action | Answer sent to the agent | Phase after |
|---|---|---|---|---|
| requirements | Proceed to design | `proceed` | `Continue to design phase` | `design` |
| design | Proceed to tasks | `proceed` | `Continue to tasks phase` | `tasks` |
| tasks | Run the required tasks | `run-tasks` | `Run required tasks` | `building` |
| tasks | Pin tasks to task boards | `pin-tasks` | `Not now` | `stopped` (the webview also opens the Grimoire) |
| tasks | Stop here | `stop-here` | `Not now` | `stopped` |
| any | Revise... then Send | `revise` | the typed text | unchanged (the agent revises and asks the same gate again) |
| any | Open requirements.md, design.md or tasks.md | `spec:open-file` | none | unchanged |
| any | Open in the Grimoire | none (webview only) | none | unchanged |

The option "Run required and optional tasks" is recorded but has no button (Requirement 11.3). If the user types its title in the revise box it is sent as free text and does not start a build.

`autoAnswer` rules, with the text compared after `stripMarkdown`, case-insensitively:

| Question | Spec type | Answer | Condition |
|---|---|---|---|
| contains `new feature or a bugfix` | feature, bugfix, quick | `Build a Feature`, `Fix a Bug`, `Quick Spec` | the option with that title is among the options |
| contains `what do you want to start with` | feature, bugfix, quick | `Requirements` | an option titled `Requirements` is among the options |
| any | ask | none | the question is shown (Requirement 12.7) |

The second rule uses "contains" because the stream-json recording asks "What do you want to start with for tiny-greet?" while ACP asks "What do you want to start with?". If the required title is missing the question is shown as an ordinary Question (Requirement 12.6).

`buildPrompt(spec)` returns `Run the required tasks of the ${spec} spec: implement them one by one and tick each in tasks.md.`, the wording verified in kiro-platform.md. With no known spec name it returns `Run the required tasks of the spec you just wrote: implement them one by one and tick each in tasks.md.`

`phaseStrip` marks the four steps in order. With no phase: all `ahead`. With phase `requirements`, `design`, `tasks` or `building`: earlier steps `done`, that step `current`, later steps `ahead`. `current` becomes `waiting` (label "waiting for you") when `gateOpen` and the phase is the gate's phase. Phase `stopped`: requirements, design and tasks `done`, building `ahead`. Phase `done`: all `done`.

### Stream parser (`src/extension/streamParser.ts`)

New events and one new parser method. The existing `parse(line)` for stream-json envelopes stays, so the recordings in `tests/fixtures/` and `tests/streamParser.test.ts` keep working.

```ts
export type StreamEvent =
  /* existing events, and: */
  | { type: 'text'; text: string; messageId?: string }     // messageId: _meta.kiro.replayId, so the joiner can break paragraphs
  | {
      type: 'question';
      id: string;                    // the JSON-RPC request id, as a string
      toolCallId: string;
      askId?: string;                // _meta.kiro.askId
      text: string;
      options: Array<QuestionOption & { optionId?: string }>;   // optionId only for 'permission-fallback'
      source: 'user-input' | 'permission-fallback';
    }
  | { type: 'permission'; id: string; toolCallId: string; toolId: string; capability: string; resource: string; title: string }
  | { type: 'spec-checkpoint'; spec: string; phase: SpecFileKind; path: string }
  | { type: 'interaction'; stage: 'pending' | 'resolved'; interactionType: string; toolCallId: string; question?: string; options?: string[]; outcome?: string };

export interface StreamParser {
  parse(line: string): StreamEvent[];
  /** One parsed JSON-RPC message from `kiro-cli acp`. Anything else, and any unknown method, gives []. */
  parseRpc(message: unknown): StreamEvent[];
}
```

`parseRpc` maps as follows. A `session/update` is handled exactly like the `data` of a stream-json `sessionUpdate` line (the same internal function), which is the "wrap as `{type: 'sessionUpdate', data: params}`" of the brief without a second JSON round trip.

| JSON-RPC message | Events |
|---|---|
| notification `session/update`, `params: {sessionId, update}` | the events of `sessionUpdate(params)`: session, tool, text, thought, context, models, interaction |
| request `_kiro/userInput`, `params: {toolCallId, question, options[], _meta.kiro.askId}` | `question` with `source: 'user-input'`. `options` keep `title`, `description` and `recommended`. `subOptions` are dropped (Requirements, scope notes). |
| request `session/request_permission` with `_meta.kiro.toolId === 'user_input'` | `question` with `source: 'permission-fallback'`, `text` from `toolCall.title`, one option per `options[].name` with its `optionId`. Declaring the `userInput` capability makes this unreachable in practice, so it is defensive. |
| request `session/request_permission`, any other tool | `permission`: `toolId`, `capability` and `resource` from `_meta.kiro.consent`, `title` from `toolCall.title`. |
| notification `_kiro/spec/phaseCheckpoint`, `phase` of `requirements`, `design` or `tasks` | `spec-checkpoint` with `spec` from `featureName` and `path` from `artifactPath` (absolute, as sent) |
| any other `_kiro/*` message, a response, a non-object, an unknown method | `[]` |

Two changes inside `sessionUpdate`:

- A `tool_call` whose `_meta.kiro.toolId` is `user_input` gives no `tool` event, and its `toolCallId` is remembered, so the later `tool_call_update` for it also gives none (Requirement 3.2). The question arrives as the request.
- `session_info_update` with `_meta.kiro.kind` of `pending_interaction` or `interaction_resolved` gives an `interaction` event. In stream-json this is the only trace of a cancelled question, so it is informational. `AcpRun` ignores `interaction` events, because the request is the source of truth.

An `agent_message_chunk` carries `_meta.kiro.replayId`. Chunks of one message share it. `text` events carry it as `messageId`, so the final text can be joined with a blank line where the message changes. Without that, "Review the requirements, then:" and the next message would run together.

### ACP client (`src/extension/acpClient.ts`)

No `vscode` import. It owns one child process and speaks JSON-RPC 2.0, one JSON object per line. It knows nothing about Kiro's methods.

```ts
export type RpcId = number | string;
export const ACP_ARGS = ['acp', '--agent-engine', 'v3'] as const;

export class AcpError extends Error {
  constructor(readonly code: number, message: string) { super(message); this.name = 'AcpError'; }
}

export interface AcpHandlers {
  /** A notification: no id. */
  notification(method: string, params: unknown): void;
  /** A request from the agent. The handler must answer it with reply or replyError. */
  request(id: RpcId, method: string, params: unknown): void;
  /** The process ended. `stderr` is its last 2000 characters. Called once. */
  close(info: { code: number | null; signal: NodeJS.Signals | null; stderr: string }): void;
}

export class AcpClient {
  /** Spawns `kiro-cli acp --agent-engine v3`. A spawn error reaches `close`, never throws. */
  static start(options: { cliPath: string; cwd: string; env: NodeJS.ProcessEnv }, handlers: AcpHandlers): AcpClient;
  get closed(): boolean;
  /** Sends a request. Rejects with AcpError on a JSON-RPC error, an Error on timeout or close. No timeout when `timeoutMs` is left out. */
  request<T = unknown>(method: string, params: unknown, timeoutMs?: number): Promise<T>;
  notify(method: string, params: unknown): void;
  reply(id: RpcId, result: unknown): void;
  replyError(id: RpcId, code: number, message: string): void;
  /** Ends stdin, then ends the whole process tree after `graceMs` (default 1500) if it is still there. */
  close(graceMs?: number): void;
  /** Ends the whole process tree now. */
  kill(): void;
}

/** Moved from kiroCliRunner.ts. */
export function killTree(child: ChildProcess): void;
export function stopAllKiroProcesses(): void;
```

Rules:

- **Spawn.** `spawn(cliPath, ACP_ARGS, { cwd, env, stdio: ['pipe','pipe','pipe'], windowsHide: true, detached: process.platform !== 'win32' })`. No shell, so nothing from a prompt can reach a command line (prompts travel inside JSON). The child joins the module-level `running` set.
- **Framing.** stdout is decoded as UTF-8 and split at `\n` (a trailing `\r` is dropped). A line that is not a JSON object is ignored. An object with `method` and `id` is a request. With `method` only it is a notification. With `id` and `result` or `error` it settles the pending request with that id. Anything else is ignored.
- **Writes.** One `JSON.stringify(message) + '\n'` per call. An `error` event on stdin (a closed pipe) marks the client closed and is otherwise swallowed.
- **stderr** is read and only its last 2000 characters are kept, so a full pipe never stops the process.
- **Close.** `close` on the process runs `handlers.close` once and rejects every pending request with `new Error('Kiro CLI closed the connection')`.
- **Kill.** `killTree` is the existing code: `taskkill /pid N /T /F` on Windows, `process.kill(-pid, 'SIGTERM')` then `SIGKILL` after 3 s elsewhere. `stopAllKiroProcesses` ends every process in `running`. `kiroCliRunner.ts` keeps exporting `stopAllKiroRunners` as a call to it, so `extension.ts` does not change.

### ACP run (`src/extension/acpRun.ts`)

One run of one familiar. It holds the Kiro session id across turns and starts one process per turn (D1).

```ts
export interface AcpRunOptions {
  cliPath: string;
  /** The folder kiro-cli runs in: the workspace root, or the room folder for a room outside the workspace. */
  cwd: string;
  /** Becomes KIRO_FAMILIARS_SESSION. */
  sessionId: string;
  trustAllTools: boolean;
  /** The approvalGate setting. */
  approvalGate: boolean;
}

export interface AcpRunSink {
  /** A tool started, or the agent is thinking or writing. `line` is the status line. */
  activity(kind: ToolKind, line: string): void;
  log(line: string): void;
  /** A file an editing tool finished with, relative to cwd with '/' separators, or absolute outside it. */
  touch(file: string): void;
  context(percent: number): void;
  models?(report: { current: string; models: ModelInfo[] }): void;
  kiroSession(id: string): void;
  question(q: RunnerQuestion): void;
  /** A tool needs permission and the user decides. */
  approval(command: string, action: string): void;
  checkpoint(c: { spec: string; phase: SpecFileKind; path: string }): void;
  /** A turn ended with stopReason end_turn. `text` is the joined agent text of that turn. */
  finished(result: { text: string; kiroSessionId?: string }): void;
  failed(message: string): void;
}

export interface TurnOptions {
  prompt: string;
  /** New session only: 'spec', a persona name, or undefined for the default agent. */
  mode?: string;
  model?: string;       // a model id; 'auto' and '' are not sent
  effort?: string;      // an effort level, or ''
}

export class AcpRun {
  constructor(options: AcpRunOptions, sink: AcpRunSink);
  get kiroSessionId(): string | undefined;
  /** True from start() until the turn result, or a close. */
  get busy(): boolean;
  /** Starts a turn: session/new when there is no Kiro session id yet, otherwise session/load. Throws UserError while busy. */
  start(turn: TurnOptions): void;
  hasQuestion(id: string): boolean;
  answerQuestion(id: string, text: string): void;
  answerApproval(allow: boolean): void;
  /** Sends session/cancel, then ends the process. Reports nothing more. */
  cancel(): void;
  /** Resolves when the last turn's process is gone. */
  whenClosed(): Promise<void>;
}

/** Pure, so it can be reasoned about without a process: what to send as session/set_config_option. */
export function planConfig(
  want: { mode?: string; model?: string; effort?: string },
  listed: { modes?: readonly string[]; models?: readonly string[]; efforts?: readonly string[] },
  isNewSession: boolean,
): { calls: Array<{ configId: 'mode' | 'model' | 'effortLevel'; value: string }>; notes: string[]; modeMissing: boolean };
```

**Handshake and a turn.** All requests below have a 30 s timeout except `session/prompt`, which has none.

| Step | Message | Notes |
|---|---|---|
| 1 | `initialize` `{protocolVersion: 1, clientInfo: {name: 'kiro-familiars', version}, clientCapabilities: {fs: {readTextFile: false, writeTextFile: false}, terminal: false, _meta: {kiro: {userInput: true, specPhaseCheckpoints: true}}}}` | Requirement 1.2, exactly as recorded on line 1 of `acp-spec.jsonl`. |
| 2a | New run: `session/new` `{cwd, mcpServers: []}` | The result gives `sessionId`, `modes.availableModes[].id` and, when present, `configOptions`. |
| 2b | Later turn: `session/load` `{sessionId, cwd, mcpServers: []}` | Every `session/update` and phase checkpoint is ignored until step 4 (`accepting = false`). The mode is kept by Kiro. |
| 3 | `session/set_config_option` `{sessionId, configId, value}` for each call of `planConfig`, in the order `mode`, `model`, `effortLevel` | `mode` only after `session/new`. |
| 4 | `accepting = true`, then `session/prompt` `{sessionId, prompt: [{type: 'text', text}]}` | The result `{stopReason}` ends the turn. |

`planConfig` rules:

- `mode`: `want.mode` when set. If `listed.modes` is known and lacks the value, `modeMissing` is true and the turn fails with `This agent doesn't offer that mode.` (Requirement 1.7). A set_config_option error for `mode` fails the same way.
- `model`: sent when it is a real id (not `''` and not `auto`) and, when `listed.models` is known, it is in the list. Otherwise a note `Model <id> is not offered, so the default is used.` goes to the log and the run goes on.
- `effortLevel`: sent when non-empty and, when `listed.efforts` is known, in the list. Otherwise a note, and the run goes on.
- After `session/load` `mode` is never sent. `model` and `effort` are sent when the run has them, because a follow-up may have changed them.

**Messages during a turn.**

| Arrives | Action |
|---|---|
| notification `session/update` or `_kiro/spec/phaseCheckpoint` while `accepting` | `parser.parseRpc(message)`, then each event goes to the event mapping below |
| request `_kiro/userInput` | `parseRpc` gives a `question` event. The request id is stored in `liveQuestions` before the sink is called, because the core may answer synchronously. |
| request `session/request_permission` | `parseRpc` gives a `permission` event, see "Permission" below |
| any other request (`fs/*`, `terminal/*`, other `_kiro/*`) | `replyError(id, -32601, 'Method not found')`, so the agent never waits on it |
| any other notification | ignored |
| `session/prompt` result `{stopReason: 'end_turn'}` | `sink.finished({text, kiroSessionId})`, then `client.close()` |
| `session/prompt` result with another stop reason (`max_tokens`, `refusal`, ...) | `sink.failed('Kiro CLI stopped: <reason>')` and close |
| `stopReason: 'cancelled'` after `cancel()` | nothing |
| a JSON-RPC error on any request, or the process closing first | `sink.failed(error message or 'Kiro CLI exited with code N: <last stderr line>')` |

**Event mapping** (the same rules the stream-json runner had, applied to `StreamEvent`):

| Event | Action |
|---|---|
| `session` | store `kiroSessionId`; `sink.kiroSession(id)` |
| `text` | append to the turn text, with a blank line first when `messageId` differs from the previous chunk's; `sink.activity('thinking', 'Writing it up')` |
| `thought` | `sink.activity('thinking', toolStatusLine('thinking'))` |
| `context`, `models` | `sink.context`, `sink.models` |
| `tool`, status `pending` or `in_progress` | the first time per id: `sink.log(line)`; always `sink.activity(kind, line)` |
| `tool`, status `completed`, kind `editing` | `sink.touch(displayPath(cwd, file))` once per file. `displayPath` moves into `acpRun.ts`. |
| `tool`, status `failed` | `sink.log('Failed: ' + line)` |
| `question` | `liveQuestions.add(id)`, then `sink.question({ id, toolCallId, text, options, context: turnText, source })` |
| `permission` | see below |
| `spec-checkpoint` | `sink.checkpoint(...)` |
| `error` | `sink.log('Kiro CLI: ' + message)` |
| `interaction`, `run-started`, `finished` | ignored (`finished` is a stream-json event; the prompt result replaces it) |

**Permission.**

```ts
private permission(e: PermissionEvent): void {
  if (this.options.trustAllTools) return this.reply(e.id, 'accept');                 // Requirement 2.5, no lantern
  if (!this.options.approvalGate) {
    this.reply(e.id, 'reject');                                                      // Requirement 2.6
    this.logOnce('A tool needed permission and was denied.');
    return;
  }
  this.permissionQueue.push(e);
  if (this.permissionQueue.length === 1) this.askHead();
}
private askHead(): void {
  const e = this.permissionQueue[0];
  const action = approvalAction(e.toolId, e.capability === 'fs_write' ? [e.resource] : [], e.capability === 'shell' ? e.resource : '');
  this.sink.approval(e.resource, action);                                            // the existing askApproval path
}
answerApproval(allow: boolean): void {
  const e = this.permissionQueue.shift();
  if (e === undefined) return;
  this.reply(e.id, allow ? 'accept' : 'reject');                                     // {outcome: {outcome: 'selected', optionId}}
  if (this.permissionQueue.length > 0) this.askHead();
}
```

`reply` sends `{outcome: {outcome: 'selected', optionId}}`. The options `always-accept` and `always-reject` are never used.

**Questions.**

- `answerQuestion(id, text)` for a `user-input` question replies `{action: 'answered', answer: text}` to the stored request id.
- For a `permission-fallback` question it replies `{outcome: {outcome: 'selected', optionId}}` when `text` equals an option title (case-insensitive) and otherwise `{outcome: {outcome: 'cancelled'}}` with a log line, since that form takes no free text.
- A request left open when `cancel()` or a close happens is not answered: the process is ended.
- `hasQuestion(id)` tells the runner adapters whether an id is a live request or a plain-text question.

**Cancel.** `cancel()` sets `stopped`, sends `session/cancel` `{sessionId}` (a notification), and ends the process tree 250 ms later so the line is flushed. Reporting stops at once (Requirement 1.11).

**Environment.** `{ ...process.env, KIRO_FAMILIARS_SESSION: sessionId, KIRO_FAMILIARS_TRUST_ALL: '1' }` (D7). The flag name is kept because the bridge already stays out for that pair. A comment says it now means "this run is answered on the connection".

### Runners (`src/extension/kiroCliRunner.ts`)

**What stays.** `probeKiroCli`, `listModels` (still `chat --list-models -f json`, which needs no session), `listPersonas`, `isApprovalGateInstalled`, `buildPrompt`, `startKiroCliRunner`, `startKiroMemberRun`, `stopAllKiroRunners`, `KiroRunnerOptions`, `MemberRunOptions`. The signatures used by `hostAdapter.ts` and `extension.ts` are unchanged, except that both option types gain `approvalGate: boolean`.

**What moves or goes.**

- `killTree`, the `running` set and `stopAllKiroRunners` move to `acpClient.ts` (`stopAllKiroRunners` stays exported here as a one-line call).
- `displayPath` moves to `acpRun.ts`.
- `buildArgs`, `LaunchOptions`, both `chat` spawn blocks, the stdout buffer code and `EXIT_NO_MODE` are removed. `acpArgs` is `ACP_ARGS`.
- The "approval gate is not installed" warning is removed: launched runs no longer need the hook.

**`startKiroCliRunner`** keeps the intro timers (`INTRO`, `INTRO_LOCK_MS`), the `show` lock that holds stream states until the intro ends, `prepareAndLaunch` and the model and effort that a follow-up may change. Its `AcpRunSink` maps to `RunnerHooks` as the stream handler did: `activity` goes through `show`, `touch` to `hooks.touch`, `finished` to `hooks.finish(summaryOf(text), text)`, `failed` to `hooks.fail`, `question` to `hooks.ask`, `approval` to `hooks.askApproval(command, action)`, `checkpoint` to `hooks.specCheckpoint`. Differences:

- Launch: `run.start({ prompt, mode: note.mode === 'spec' ? 'spec' : note.persona || undefined, model, effort })`. A spec note with a persona runs as `spec` (Requirement 1.5, 1.6). The core adds the log line (see "Core").
- `show` forgets what it showed before it asks a question or an approval (`shown = undefined`), so the first state after the answer is not swallowed by the "same state" check.
- The returned handle:

```ts
return {
  answer: (allow) => { run.answerApproval(allow); shown = undefined; show('thinking', toolStatusLine('thinking')); },
  answerQuestion: (id, text) => {
    if (run.hasQuestion(id)) run.answerQuestion(id, text);          // a live request
    else startTurn(text, { keepBaseline: true });                   // a Plain_Text_Question: the answer is the next prompt
    shown = undefined;
  },
  cancel: () => { stopped = true; endIntro(); run.cancel(); },
  followUp: (text, change) => {                                     // as today, with keepBaseline added
    if (stopped) throw new UserError('That agent was stopped.');
    if (preparing || run.busy) throw new UserError('The agent is still working. Send the follow-up when it is done.');
    if (run.kiroSessionId === undefined) throw new UserError('The agent has no session to resume yet.');
    if (change?.model !== undefined) { model = change.model; effort = change.effort ?? ''; }
    startTurn(text, { keepBaseline: change?.keepBaseline === true });
  },
};
```

`startTurn` waits for `run.whenClosed()` (so two processes never hold one session), then calls `options.prepare()` unless `keepBaseline`, then `run.start(...)`.

**`startKiroMemberRun`** does the same with `MemberRunHooks` and no intro. Its handle gains `answer(allow)` (real crew runs now have approvals on the connection) and `answerQuestion(id, text)`. The crew orchestrator sends a follow-up or an answer by starting a new member run with `resumeId`, as `followUp` does today, so the member runner starts `run.start` with `session/load` when `req.resumeId` is set. `AcpRun` accepts a `kiroSessionId` seed for that.

**PermissionRequest hook flow.** For launched runs (notes, follow-ups, reviewers, crews) it is not used, by D7: approvals are `session/request_permission`. For hooked IDE chats nothing changes: the bridge, `applyHookEvent`, `addApproval`, `writeDecision` and the `ApprovalNotifier` toast are untouched. The `kiroFamiliars.approvalGate` setting now governs both: for a launched run with `trustAllTools` off, off means "deny and log" (Requirement 2.6).

### Core state (`src/shared/studioCore.ts`)

**Runner contract additions.**

```ts
export interface RunnerQuestion {
  /** The runner's handle for the answer: the JSON-RPC request id, or 'plain' for a Plain_Text_Question. */
  id: string;
  toolCallId?: string;
  text: string;
  options: QuestionOption[];
  /** The agent's text of the turn so far. The core keeps the last 4000 characters. */
  context: string;
  source: 'user-input' | 'permission-fallback' | 'plain-text';
}

export interface RunnerHooks {
  /* existing */
  askApproval(command: string, action?: string): void;      // action, such as "edit src/a.ts", is shown on the card
  /** The agent asks the user. The runner registers the request before calling, because the core may answer at once. */
  ask(question: RunnerQuestion): void;
  /** A spec phase document was written or revised (`_kiro/spec/phaseCheckpoint`). */
  specCheckpoint(checkpoint: { spec: string; phase: SpecFileKind; path: string }): void;
}

export interface RunnerHandle {
  /* existing */
  /** Delivers the answer to a question made by `ask`. A live request is replied to; a plain-text question becomes the next prompt. */
  answerQuestion?(id: string, text: string): void;
  followUp?(text: string, options?: { model?: string; effort?: string; keepBaseline?: boolean }): void;
}

export interface Adapter {
  /* existing */
  /** Focuses the Kiro chat input. Rejects with a UserError when the command fails. Hosts without Kiro leave it out. */
  focusKiroChat?(): Promise<void>;
  /** True while hooks are connected but the installed hook file lacks the question hooks. */
  hooksOutdated?(): boolean;
  /** Writes one fake spec file into the host's in-memory specs. Only the browser preview has it. */
  writeDemoSpecFile?(spec: string, file: SpecFileKind, text: string): void;
}
```

`hooksFor` adds `ask: (q) => change((s) => this.onAsk(s, q))`, `specCheckpoint: (c) => change((s) => this.onCheckpoint(s, c))` and `askApproval: (command, action) => ...` sets `pendingApproval = { command, action }` (the existing line adds `action` when given). `getSnapshot` adds `canFocusChat: this.adapter.focusKiroChat !== undefined` and `hooksStale: this.adapter.hooksOutdated?.() === true`.

**Private state.**

```ts
interface AskEntry {
  question: SessionQuestion;
  runnerId: string;          // RunnerQuestion.id; '' for a chat question
  toolCallId?: string;
  priorState: SessionState;  // restored target is always 'thinking', kept for the setState guard
}
private readonly asks = new Map<string, AskEntry[]>();          // session id -> queue, head first
private readonly autoAnswered = new Set<string>();              // `${sessionId}:${toolCallId}`, at most once each (Requirement 12.8)
private readonly checkpoints = new Map<string, Partial<Record<SpecFileKind, string>>>();  // absolute artifactPath, never in the snapshot
private readonly buildPending = new Set<string>();             // sessions to prompt for the build when the turn ends
private questionCount = 0;
```

`removeSession` clears all four entries of a session.

**`onAsk(session, q)`**

1. Clip: `text` to 2000, `context` to its last 4000, `cleanOptions(options)`.
2. Skip a question whose `toolCallId` is already queued for this session.
3. Auto-answer (D6): when `session.specFlow !== undefined`, `autoAnswer(flow.specType, q.text, q.options)` gives an answer, and `(sessionId, toolCallId)` was not answered before: add to `autoAnswered`, `pushLog('Answered for you: <answer>')` (clipped to 240), call `handles.get(session.id)?.answerQuestion?.(q.id, answer)` and return. No card, no bell, no state change (Requirement 12.5).
4. Otherwise `addQuestion(session, entry)` where `kind` is `'gate'` with `phase` when `session.specFlow !== undefined && gateOf(q.text, q.options) !== undefined`, else `'question'`. `plain` is `q.source === 'plain-text'`.

**`addQuestion`.** Push to the queue. If it is the head: `showHead(session)`. Otherwise bump `queued` of the head and nothing else shows (Requirement 3.7).

**`showHead(session)`.**

```ts
const head = queue[0];
session.question = { ...head.question, queued: queue.length - 1 };
this.setState(session, 'waiting-answer', 'Has a question');      // cardsForChange adds the card and rings the bell on the transition
if (/* the state did not change: a second question took over */) {
  this.dropNotifications(session.id, ['question']);
  this.addNotification(session, 'question');
}
if (session.runner === 'kiro-cli' && session.crew === undefined) this.readReview(session);   // counts and diff stay visible (Requirement 7.5)
```

`readReview` is the host-collect half of `settled()` factored out, so `settled()` calls it too. `collect` can run more than once against one baseline.

**`setState` guard.** Like the approval queue, while `asks.get(session.id)` is non-empty a call to `setState` with a working state other than `waiting-answer` only updates `priorState` and returns. A late `thought` or tool event therefore cannot lower the lantern. A non-working state (`done`, `error-recovery`, `in-review`) passes, and `finish`, `fail` and `stopSession` clear the queue first.

**`answerQuestion(sessionId, text)`** (message `question:answer`):

1. The session or its question is gone: return and let `handle()` post a snapshot (Requirement 8.8).
2. `text.trim() === ''`: return, the question stays open (Requirement 8.7). More than 8000 characters: `UserError('That answer is too long.')`.
3. `kind === 'chat'`: `UserError('Answer this one in Kiro chat.')`.
4. Deliver first, so a failure leaves the question open: `handles.get(session.id)?.answerQuestion?.(entry.runnerId, answer)`. A missing handle is a `UserError('That agent cannot take an answer now.')`.
5. Then change state: shift the queue. `pushLog('You answered: <answer>')` (240). If the answered entry was a gate, `flow.phase = phaseAfterAnswer(phase, answer)`, and for the answer `Run required tasks` also `buildPending.add(session.id)`.
6. More entries: `showHead` again (the next question, with a new card). None: delete the queue, clear `session.question`, `dropNotifications(['question'])`, `setState(session, 'thinking', ...)` (Requirement 4.6).

**`gate:choose`** maps `(phase, action, text)` through `gateAnswer`. A missing result is `UserError('That button does not belong to this gate.')`. Then it takes the same path as step 4 to 6. The webview opens the Grimoire for `pin-tasks` itself (Requirement 11.12).

**`question:not-a-question`** (Requirement 8.5): allowed only when `question.plain`. Clear the queue and the card, `setState(session, 'done', previous summary)`. No message goes to the agent. `setState` to `done` runs `settled`, which collects the review and adds the usual done card.

**`finish`** (the `hooksFor` closure) gains, before `setState(session, 'done', ...)`:

```ts
this.clearQuestions(session);                                         // none should be open; this keeps the invariant
if (session.runner === 'kiro-cli' && session.crew === undefined && report !== undefined
    && this.handles.get(session.id)?.answerQuestion !== undefined && this.reviewerNoteOf(session) === undefined) {
  const plain = plainTextQuestion(report);
  if (plain !== undefined) {                                          // Requirement 3.5
    this.outcomes.set(session.id, 'ok');
    this.addQuestion(session, { source: 'plain-text', id: 'plain', text: plain.question, context: plain.before, options: [] });
    return;                                                           // no done card, no settle
  }
}
if (this.buildPending.delete(session.id)) { this.beginBuild(session); return; }
```

`beginBuild`:

```ts
const flow = session.specFlow as SpecFlow;
this.pushLog(session, 'Building the required tasks.');
try {
  this.handles.get(session.id)?.followUp?.(buildPrompt(flow.spec), { keepBaseline: true });
} catch (error) { this.pushLog(session, reasonFor(error)); this.fail... ; return; }
flow.phase = 'building';
this.setState(session, 'thinking', 'Building the required tasks');
```

At the end of that build turn `finish` runs again with no `buildPending`, and `flow.phase = 'done'` is set next to the `done` state. After an answer of `Not now`, `flow.phase` is `stopped` and the normal `done` path runs, so the review holds the spec files (Requirement 11.14).

**`fail`** gains `clearQuestions` first. When a question was open the message becomes `<agentName> stopped before you answered` (Requirement 8.4). The state is `error-recovery`, and the handle keeps its `followUp`, so follow-up stays available.

**`stopSession`** calls `clearQuestions(session)` before `handles.get().cancel()`, which removes the card (Requirement 4.9). `removeSession` does the same.

**`clearQuestions(session)`**: delete the queue, `delete session.question`, `dropNotifications(session.id, ['question'])`.

**`cardsForChange`**: `before === 'waiting-answer'` drops `question` cards. `after === 'waiting-answer'` calls `addNotification(session, 'question')`.

**`addNotification`** for `question`:

| `ask` | Card text | Agent name |
|---|---|---|
| `question` | `<name> asks: <question as plain inline text, cut to 240>` | `agentName(session)`, so a crew gives the crow's name (Requirement 9.3) |
| `gate`, phase P, spec S | `<name> finished the <P> for <S>` (the ` for <S>` is left out when no checkpoint named a spec) | |
| `chat` | `<name> is waiting for you in Kiro chat` | |

The card keeps `ask`. The existing `effect:bell` post follows (Requirement 5.3). No sound is added.

**Hook events** (`applyHookEvent`), for a session with `runner === 'kiro-hook'` only (Requirement 13.9 and 13.10):

- `PreToolUse` with `cat === 'ask'`: `session.question = { kind: 'chat', text: hook.q, options: hook.opts.map(title), plain: false, ... }`, an `AskEntry` with `runnerId: ''`, `setState(session, 'waiting-answer', 'Has a question')`. For an own (launched) session the event is dropped.
- `PostToolUse` with `cat === 'ask'`, `UserPromptSubmit`, `Stop`, and any other `PreToolUse`: `clearQuestions`, then thinking (or `done` for `Stop`). The existing `Stop` branch already sets `done`.
- `chat:focus`: `adapter.focusKiroChat` is awaited through `runAsync`. Without it the core posts the toast `Open the Kiro chat panel to answer.`.

**Quill and touched files.** `hooksFor.touch` calls `specWriteOf(file)` for a `kiro-cli` session and `showQuill` when the file is a spec file, because ACP runs fire no hook that would do it. `onCheckpoint` also calls `showQuill(spec, phase)`.

**`onCheckpoint(session, c)`**: `flow.spec = c.spec`; `flow.phase = c.phase` unless the flow is already further along (order `requirements < design < tasks < building < done`); `checkpoints.get(id)[c.phase] = c.path`; one log line `Kiro wrote <phase> for <spec>.` the first time per phase. The surrounding `change` posts the snapshot (Requirement 10.4).

**`spec:open-file`**: needs `checkpoints` for the session and file, else `UserError('Kiro has not written that file yet.')`. The absolute path goes through `openPathOf(normalizePath(path), sessionId)` and `adapter.openFile`, which accepts an absolute path inside the workspace or an assigned room. A demo session throws `UserError('A demo agent has no files to open.')`; the webview opens the Grimoire for demo runs instead.

**Starting a spec note** (`startNote`): `session.specFlow = { specType: note.specType ?? 'ask' }` when `note.mode === 'spec'`, for real and demo runs. When `note.mode === 'spec' && note.persona !== ''` the core adds the log line `Persona <name> is not used in spec mode.` (Requirement 1.6). `createNote` stores `specType` after checking it is one of the four values, else `'ask'`, and only for `mode === 'spec'`.

**Rule of 4.** Nothing changes in `startNote` or `sendCrew`: they already count `isStillWorking`. `waiting-answer` is still working, so the slot is kept (Requirement 4.2).

### Crew (`src/shared/crewRun.ts`)

```ts
export interface MemberRunHooks { /* existing */ ask(question: RunnerQuestion): void; }
export interface MemberRunHandle { /* existing */ answerQuestion?(id: string, text: string): void; }
```

- A Live_Question of a member goes `member hooks.ask -> CrewHooks.ask` (it extends `RunnerHooks`, so it is the core's `onAsk`). The core's `agentName(session)` is `crew.stages[crew.current].name`, so the card reads `<Crow_Name> asks: ...`. The stage stays `working`, and no other member starts because members already run one after another (Requirement 9.1, 9.2).
- A member's `finished(result)` first calls `plainTextQuestion(result.finalText)`. If it finds one, the orchestrator does not hand off: it records `paused = { index, id: 'plain' }`, keeps the stage `working`, and calls `hooks.ask({ id: 'plain', source: 'plain-text', text, context, options: [] })`.
- The orchestrator's `answerQuestion(id, text)`: when `paused` matches, it clears `paused` and calls `startMember(index, { resumeId: lastKiroId, prompt: text, keepBaseline: true }, 'answer')`; otherwise it forwards to `member?.answerQuestion?.(id, text)`.
- `memberHooks` takes a mode: `'normal' | 'answer' | 'followup'`. `finished` hands off to the next member for `normal` and `answer` (the note is taken from the final text of the last turn, Requirement 9.5) and completes the run for `followup`. Today a boolean `followUp` does that; it becomes this mode.
- The request for a resumed member carries `resumeId`, and `startKiroMemberRun` starts `AcpRun` with that Kiro session id, so the first step is `session/load`.
- `cancel()` already skips working and waiting stages and cancels the member, which sends `session/cancel` (Requirement 9.7).
- The stage chip of the asking member shows `?` (see Panels).

### Hook bridge and installer

`src/shared/hookEvents.ts`: `HookLine` gains `q?: string` (the question) and `opts?: string[]` (option titles). `parseEventLine` accepts both when present and of the right type, and drops an `opts` that is not a string array.

`src/bridge/hookBridge.ts`: when `cat === 'ask'`, the event line carries `q: clip(textOf(toolInput.question), 240)` and `opts`, the `title` of each entry of `toolInput.options` (a string entry is taken as its own title), at most 8, each `clip(..., 240)`. Nothing is printed. The heartbeat rules, the Safety_Timer and the exit code are untouched. There is no new bridge test (testing.md).

`src/extension/hooks/installer.ts`: `bridgeHookFile()` adds

```ts
commandHook('Kiro Familiars: question', 'PreToolUse', 'ask', 'user_input'),
commandHook('Kiro Familiars: answered', 'PostToolUse', 'ask', 'user_input'),
```

`isQuestionHookInstalled()` reads `.kiro/hooks/kiro-familiars-bridge.json` and checks that it contains `user_input`. `hostAdapter.hooksOutdated()` is `hookRuntime?.running === true && !installer.isQuestionHookInstalled()`. The bridge script refreshes itself on activation as before, but the hook file is only rewritten when the user presses Connect (workspace writes follow user actions), so an old install shows `Reconnect hooks to see chat questions` in the Welcome step and the room menu. Connect already overwrites the file.

### Host (`src/extension`)

- `hostAdapter.ts`: `startRunner` and `startMemberRun` pass `approvalGate: config.approvalGate ?? true`. `focusKiroChat` runs `vscode.commands.executeCommand('kiroAgent.focusChatInput')` and turns a failure into `UserError('Open the Kiro chat panel to answer.')`. `hooksOutdated` as above.
- `extension.ts`: the card toast loop sends a toast for `card.kind === 'question'` as well as `done` when the panel is not active, with the same "Jump to room" button.
- `familiarsView.ts`: `STATUS_THEME_COLOUR.question = 'charts.purple'`.

### Demo runner (`src/shared/demoRunner.ts`)

`DemoContext` gains `spec?: { type: SpecType; name: string; write(file: SpecFileKind, text: string): void }`, set by `launchDemo` for a session with `specFlow`. `name` is a kebab slug of the first three words of the prompt (`demo-spec` when empty), with `-demo` added if it equals a sample spec folder. `write` calls `adapter.writeDemoSpecFile?.(name, file, text)` and then schedules a spec rescan. In the extension host there is no such method, so a demo spec run writes nothing.

**Questions in a default-mode demo (Requirement 14.1 to 14.4).** When `/\?|\bdecide\b/i.test(session.task)`, a beat after the first working states (after `Thinking it through`) calls `hooks.ask` with the text `Should I keep the change small or refactor the surrounding code too?` and the options `Keep it small` and `Refactor too`. The chain of beats pauses. The handle's `answerQuestion(id, text)` logs `Going with: <text>` and goes on. Typed text is accepted as it is. The risky-word approval stays at the command step, so the question always comes first (Requirement 14.2). The pending question is registered before `hooks.ask`, because the core may answer at once.

**The spec flow (Requirement 14.5 to 14.9).** For a demo session with `ctx.spec`, after the arrival beats:

| Step | Demo action |
|---|---|
| Q1, Q2 | `ask` the two opening questions with the recorded texts and options. The core auto-answers them for a Spec type other than Ask me. |
| each phase | `thinking` 2 s, then `editing` while `write(file, fakeText(phase))`, `hooks.specCheckpoint({ spec, phase, path: '.kiro/specs/<name>/<file>.md' })`, then `ask` the gate with the recorded text and options |
| gate answered with the primary title | go to the next phase |
| gate answered with other text | append the line `Revised: <text>` to the fake file, `write`, checkpoint again, ask the same gate again (Requirement 14.7) |
| tasks gate `Run required tasks` | `hooks.finish('The <name> spec is ready to implement.')`. The core then calls `followUp(buildPrompt(name))`. The demo `followUp` ticks the fake tasks one by one, every 1.5 s, writing `tasks.md` each time with `- [x]`, and finishes (at most 8 s with five tasks). |
| tasks gate `Not now` | `hooks.finish(...)`, no build (Requirement 14.9) |

Fake texts are short markdown with the shape of a real spec (a requirements file with one numbered requirement and two acceptance criteria, a design with one heading and one mermaid block, a tasks file with `- [ ] 1.` to `- [ ] 5.` lines). The demo `followUp` is the one the demo runner already has (`over` flag), extended with the build.

### Browser preview (`src/preview/browserHost.ts`)

`writeDemoSpecFile(spec, file, text)` finds the entry of `specs` with that folder or pushes `{ folder: spec, isBugfix: false }`, and sets the file text. The next `listSpecs` returns it, so the Grimoire shows it. The Pages demo gets the same behaviour. `focusKiroChat` and `hooksOutdated` are not defined, so `canFocusChat` is false and no [Open Kiro chat] button shows (Requirement 13.12).

### Panels (webview)

**`QuestionPanel.tsx`** (props: `session`, `snapshot`, `variant: 'card' | 'dossier'`, `onOpenSpec(spec)`) renders the body of `session.question` and is the only place that knows the three kinds.

| Kind | Body |
|---|---|
| `question` | one button per option in Kiro's order, labelled with the title, with the word `suggested` beside a recommended one (Requirement 6.2, 6.3); the Answer_Box with Send, disabled while its trimmed text is empty (6.4, 6.5); `Not a question` when `plain` (8.6) |
| `gate` | the gate buttons of the table above in place of the options (10.7), the Answer_Box labelled `What should change?` shown after `Revise...` (11.6); buttons disabled from the click until the snapshot brings a different `question.id` (11.15) |
| `chat` | the text `<Name> is waiting for you in Kiro chat`, then [Open Kiro chat] when `snapshot.canFocusChat`; the dossier variant shows the question and the option titles as text under `Answer in Kiro chat`, with no buttons and no box (13.4, 13.5) |

An option button sends `question:answer { text: title }`. Send sends the trimmed box text. `Not a question` sends `question:not-a-question`. A gate button sends `gate:choose`. The Open buttons send `spec:open-file`, except for `session.runner === 'demo'`, where they call `onOpenSpec(spec)` (D12). `Open in the Grimoire` always calls `onOpenSpec(spec)`. `Pin tasks to task boards` sends `gate:choose` and then calls `onOpenSpec`. A `+N more` note shows when `queued > 0`.

**Calling card (`CallingCards.tsx`).** A card with `kind === 'question'` is `card card-question`. It shows the seal, the kicker (`<room>/ · <ago>`), the text, then `QuestionPanel variant="card"`, and the actions `Visit the table` (existing), `Stop` (`session:stop`, Requirement 4.8) and `Later` (`notification:dismiss`; the question stays open in the dossier, Requirement 6.9). The text is `${card.name} asks: ` followed by `InlineMarkdown` of the question cut to 240 characters. `Markdown.tsx` exports `InlineMarkdown`, the existing `inline()` helper wrapped as a component. The card list still shows at most two cards.

**Dossier (`Dossier.tsx`).** While `session.question` is set, a `dossier-question` section sits first in `dossier-body`: the full question as `Markdown`, `QuestionPanel variant="dossier"`, then `The agent's words before it` with `question.context` as `Markdown` (Requirement 7.1 to 7.3). The review, counts and diff sections below are unchanged (7.5). While asking, the follow-up form is hidden (a follow-up would be refused) and the footer shows `Stop agent`, because `isStillWorking` is true. For a session with `specFlow`, `PhaseStrip` sits under the pill row of the header or in the first section.

**`PhaseStrip.tsx`** renders `phaseStrip(session.specFlow, session.question?.kind === 'gate')` as an ordered list of four words: `requirements`, `design`, `tasks`, `building`. A `done` step has a tick and `--done`. The `current` step has the candle mark and `--candle`. A `waiting` step has the violet mark, `--spectral` and the label `waiting for you`. An `ahead` step is `--muted`. Every mark has its text.

**Task board (`TaskBoard.tsx`).** When `mode === 'spec'`, a `Spec type` fieldset with four segments (`Ask me`, `Feature`, `Bugfix`, `Quick spec`) follows `Mode`, `Ask me` selected, and `specType` goes out in `note:create`. The note list line says `spec-driven · feature` when a type is chosen.

**Room status.** `Lamp` gets the class `lamp-question`. `panels.css` adds `.lamp-question` to the pulse list and `.room-token-question` to the token tint and line colour lists. `games.css` adds `.strip-question`. `familiarsView` has its theme colour. The plaque, the door lantern and the room lights take their colour from `STATUS_COLOURS`, so they follow. `dynamic.ts` and `lighting.ts` add `question` to the pulse test next to `approval`, so the lantern breathes in the same way.

**Curtain (`GameOverlay.tsx`, `App.tsx`).** `readCurtain` accepts `kind === 'question'` and a saved `chat` flag. `CURTAIN_STATUS.question = 'question'`. `curtainTitle`: `<Name> has a question`, or `<Name> is waiting for you in Kiro chat` when the flag is set. The `paused` patch in `App.tsx` adds `chat: card.ask === 'chat'` when true. Nothing else changes: a new card arriving while a game is open already freezes the game and saves its state.

**Grimoire from a card (`Book.tsx`, `App.tsx`).** The `book` layer becomes `{ kind: 'book'; spec?: string }`, and `openBook(spec?)` carries it. `<Book key={layer.spec ?? ''} initialSpec={layer.spec} />` starts with that spec picked (`pickedFolder`). A spec that does not exist (a demo spec in the extension host) falls back to the first spec as today. `CallingCards` and `Dossier` take `onOpenSpec`.

**Stage line (`StageLine.tsx`).** The prop `asking?: number` marks the chip of that stage with a `?` in `--spectral`, the class `stage-chip--asking` and the text `has a question` in its title and aria label (Requirement 9.2). The Dossier passes `session.state === 'waiting-answer' ? crew.current : undefined`. The snag chip keeps its mark; the colours differ and each chip names its state in text.

**Welcome and menu.** When `snapshot.hooksStale`, the hooks step of `Welcome.tsx` and the `Connect Kiro hooks` item of `RoomMenu.tsx` add the line `Reconnect hooks to see chat questions` (Requirement 13.11).

### Character and lights (`src/webview/engine`)

The state-to-position mapping has one new row, and the renderer one new carry.

| File | Change |
|---|---|
| `placement.ts` | `placeFor('waiting-answer')` is the `behind-seat` place with `facing: 'south'`, the same spot as `waiting-approval` and `done`: the familiar stands up and walks to the point behind its chair and faces the room. With no seat it uses standby. `poseFor` gives `idle` (the default). `Carry` gains `'lantern-violet'`, and `carryFor('waiting-answer')` returns it. A header comment gets the new row. |
| `characterRenderer.ts` | `drawArms` treats `lantern-violet` like the other two lanterns (the free hand holds it out). `drawCarry` draws the same lantern body with glass `#b9aaff` and a `?` in ink inside the glass: one 0.9 px arc and one dot, drawn with the existing `line` and `ctx.arc` helpers, no text or font. The lantern sways by 0.7 px at 2 rad/s only when `s.bob` is true, so reduced motion has no sway (Requirement 5.7). |
| `world.ts` | A small helper `lanternGlass(carry)` replaces the two `carry === 'lantern-green' \|\| 'lantern-rose'` branches (the light pool entry and the glow). Violet gets a glow of `#b9aaff`, pulsing slowly (`0.8 + 0.2 sin(2.4 t)`), constant under reduced motion. |
| `crow.ts`, `rookery.ts` | `CrowCarry` gains `'lantern-violet'` with glass `#b9aaff` in `LANTERN_GLASS` and `LANTERN_COLOURS`. `rookery.ts` gives `waiting-answer` the carry `lantern-violet` (next to the rose line) and rank 3 in `pickFeatured` (next to `waiting-approval`), so a crew that asks is the featured run. |

A familiar that stops asking goes back to the `seat` place and the carry becomes `none`, so the existing walker takes it back to its chair and the lantern is put down (Requirement 5.6).

### Sounds

None are added. The bell is the existing `effect:bell` that `addNotification` posts (Requirement 15.9).

## Data Models

### Snapshot additions

| Field | Type | Meaning |
|---|---|---|
| `Session.question` | `SessionQuestion \| undefined` | the head question; at most 2000 characters of text, 4000 of context, 8 options (Requirement 15.5) |
| `Session.specFlow` | `SpecFlow \| undefined` | set for a Spec_Run: spec type, spec name, phase |
| `Note.specType` | `SpecType \| undefined` | set from the task board; unset is `ask` |
| `Notification.ask` | `QuestionKind \| undefined` | only on a `question` card |
| `Snapshot.canFocusChat` | `boolean` | the host can run `kiroAgent.focusChatInput` |
| `Snapshot.hooksStale` | `boolean` | hooks are connected and lack the question hooks |

`normaliseSnapshot` reads `hooksStale` and `canFocusChat` with `flag(..., false)`. `session()` already spreads the raw session, so `question` and `specFlow` pass through. The absolute `artifactPath` of a checkpoint is not in the snapshot. Nothing new is persisted.

### Session states

```mermaid
stateDiagram-v2
  thinking --> waiting_answer: ask (live) or plain-text question at turn end
  editing --> waiting_answer: ask
  reading --> waiting_answer: ask
  running_command --> waiting_answer: ask
  waiting_answer --> waiting_answer: another queued question takes over
  waiting_answer --> thinking: answer delivered, queue empty
  waiting_answer --> done: Not a question
  waiting_answer --> error_recovery: process ended before the answer
  waiting_answer --> done: Stop (runner cancelled)
```

`waiting_answer` stands for `waiting-answer` and `running_command` for `running-command`; mermaid state names cannot contain a hyphen here.

### Spec phase transitions

| Event | `specFlow.phase` |
|---|---|
| no checkpoint yet | unset: no step is current |
| `spec-checkpoint` for P | P, unless the flow is further along |
| answer `Continue to design phase` | `design` |
| answer `Continue to tasks phase` | `tasks` |
| answer `Run required tasks` | `building` (the build prompt is sent when the turn ends) |
| build turn finishes | `done` |
| answer `Not now` | `stopped` |
| a checkpoint with a phase other than `requirements`, `design`, `tasks` (a bugfix flow) | ignored by the parser, so the strip stays unset |

### Question lifecycle

| Step | State |
|---|---|
| raised | queue entry, `Session.question` (head), `waiting-answer`, status line `Has a question`, card, bell |
| second question | `queued` count on the head; shown after the first is answered, with a new card |
| answered | `You answered: ...` in the log, entry shifted, card removed in the same snapshot, `thinking` or next head |
| card dismissed | the card goes, the question stays in the dossier |
| stopped | queue, question and card removed; runner cancelled |
| process ends first | queue, question and card removed; `error-recovery`, `<Name> stopped before you answered` |
| `Not a question` (plain only) | queue, question and card removed; `done` |

## Error Handling

| Situation | Behaviour |
|---|---|
| `kiro-cli acp` cannot start or exits during the handshake | `failed('Could not start kiro-cli: ...')`, or the last stderr line; session `error-recovery` |
| `initialize`, `session/new` or `session/load` gets no reply in 30 s | `failed('Kiro CLI did not answer. Check that it is logged in.')`, process ended |
| `session/load` is refused (the session id is unknown) | `failed` with the JSON-RPC message; follow-up is refused until the user starts a new note |
| `mode` is not offered | `failed("This agent doesn't offer that mode.")` (Requirement 1.7) |
| model or effort is not offered | a log line, the run goes on with the default |
| a tool asks permission, `trustAllTools` off, `approvalGate` off | `reject` and one log line per run (Requirement 2.6) |
| `session/request_permission` while the user has not answered and the agent stops | the process ends, the run fails like any exit |
| user stops the run while asking | `session/cancel`, process tree ended, question and card removed, session `done` with `Stopped by you` |
| an answer is empty after trimming | ignored, the question stays open |
| an answer to a question that is gone | ignored, a snapshot is posted |
| a gate button that does not fit the gate | `UserError('That button does not belong to this gate.')` |
| the runner cannot take a plain-text answer (no Kiro session id, or still busy) | `UserError` from `followUp`, the question stays open |
| the build prompt cannot be sent | log line, session `error-recovery` with the reason |
| `spec:open-file` before any checkpoint | `UserError('Kiro has not written that file yet.')` |
| `kiroAgent.focusChatInput` fails | `UserError('Open the Kiro chat panel to answer.')`, shown as a toast |
| a hook event for a question names a launched run | dropped (Requirement 13.9) |
| a Plain_Text_Question that is not a question | `Not a question` returns the familiar to `done` |
| webview reload while asking | the snapshot rebuilds the card, the dossier and the lantern from `Session.question`; no message is replayed |

Security notes: prompts, answers and spec names reach kiro-cli only inside JSON-RPC strings, never as arguments or through a shell. The one launch argument list is fixed (`acp --agent-engine v3`). Question text and answers are rendered by React as text or through the existing markdown renderer, never as HTML strings. The workspace is written only by the agents the user launched, Undo, the tasks.md check-off, and the hook files on Connect.

## Risks

The move to ACP is the largest change. What could regress, and how the design covers it:

| Risk | Cover |
|---|---|
| Touched files, counts and diff come from `tool` events (`locations`, `rawInput.path`) | The parser is the same code path for both transports, and the fixture shows `Write File` with `rawInput.path` and no `locations`, which `toolEvent` already reads. Shell-made changes were invisible before too. |
| Baselines | `prepare()` still runs before the first turn and before a follow-up, and is skipped only for `keepBaseline` (typed answer, build). `collect` is re-run when a question is raised and again at settle. |
| Approvals | Now `session/request_permission`. The existing `askApproval`, rose lantern, card, `approval:answer` and Approve and Deny buttons are reused. The hook path is kept for IDE chats. With `trustAllTools` on, every request is accepted by the client and no lantern shows. |
| Both approval paths at once | D7: the bridge steps aside for launched runs. |
| Follow-ups | Always `session/load`. `strictSessionLoad` is true in the recorded server, so an unknown id fails loudly with a message. The replayed history is dropped by `accepting = false`. |
| Two processes on one session | `startTurn` waits for `run.whenClosed()` before it starts the next. |
| Crews | The member runner uses the same `AcpRun`. A resume or an answer starts a new member run with `resumeId`. The orchestrator change is the mode of `memberHooks`. |
| Windows process kill | `killTree` is unchanged. `close()` ends stdin, then kills the tree after 1.5 s. `cancel()` kills after 250 ms. A leaked process after `session/prompt` ends is bounded by that grace. |
| `--resume-id` and `chat` flags | Removed from launches. `listModels` still uses `chat --list-models`, which needs no session. |
| The `trust-workspace` flag | Not an ACP flag. The recorded ACP run asked `session/request_permission` for writes with `askType: implicit` and no separate workspace trust prompt, so nothing replaces it. If a future Kiro asks, it arrives as a permission request. |
| The stream-json `finalText` | Replaced by the joined `text` events with paragraph breaks per message id. A run that streams no text gives an empty report, as a failed `finalText` did. |
| Plain-text false positives | Strict rule (one paragraph, 300 characters, `?`, outside code) and the `Not a question` button. Reviewers and crews' notes are excluded from the core rule. |
| Gates not recorded (bugfix, quick) | They never match `gateOf`, so they show their own option buttons. Unknown checkpoint phases are ignored. |
| Questions during replay | `accepting` is false until the new prompt is sent, so replayed `user_input` tool calls do nothing. |
| The Kiro chat command name | `kiroAgent.focusChatInput` is from the kiro-agent extension's `package.json`. A failure becomes the toast. |
| Old hook installs | `hooksStale` and a status line; the bridge stays compatible because `q` and `opts` are optional. |

## Performance Budget

- **Frame loop.** No new loop, timer or canvas element. The question lantern is drawn inside the existing figure draw and adds one `LightPool` entry per asking familiar. The world still caps at 30 fps, caps the pixel count at 1920 x 1080 by lowering the pixel ratio, and draws nothing while the webview is hidden or a game is open.
- **Panels.** The question card, the dossier section and the phase strip are plain React elements with no animation loop. The only motion is the existing CSS lamp pulse. Reduced motion removes the lantern sway and the glow pulse.
- **Host.** One extra process exists only while a turn runs or a Live_Question waits. The line reader does one `JSON.parse` per line. A `session/load` replay is parsed and dropped.
- **Release.** `AcpRun` and `AcpClient` hold no timer or listener after the process closes. `stopAllKiroProcesses` runs on shutdown as before. The webview adds no `window` listener.
- **Sound.** None added.

## Order of Work

1. **Shared pure code and the parser.** `types.ts`, `status.ts`, `roomText.ts`, `questionText.ts`, `specFlow.ts`, `streamParser.ts` (events, `parseRpc`, suppression of `user_input` tool calls, message ids) and the three new cases in `tests/streamParser.test.ts`. Exhaustive `switch` statements over `SessionState`, `RoomStatus` and `NotificationKind` fail to compile until each new case is added: `placeFor`, `restoredStatus` (default branch is fine), `roomLine`, `sessionLabel`, `rookeryLine`, `plaqueText`, `STATUS_COLOURS`, `STATUS_THEME_COLOUR`, `SEAL_MARK`, `CURTAIN_STATUS`. Use the compiler as the checklist.
2. **Core.** `protocol.ts`, `snapshot.ts`, `studioCore.ts` (hooks, queue, gates, auto-answers, plain-text questions, building, `setState` guard, cards, stop and fail), `crewRun.ts`.
3. **Demo and preview.** `demoRunner.ts` questions and spec flow, `writeDemoSpecFile`, `browserHost.ts`. From here the whole flow runs in `npm run preview` with no kiro-cli.
4. **Webview.** `QuestionPanel`, `PhaseStrip`, calling card, dossier, task board, Book `initialSpec`, curtain, stage line, `questions.css`, status styles.
5. **Character and lights.** `placement.ts`, `characterRenderer.ts`, `world.ts`, `crow.ts`, `rookery.ts`, `dynamic.ts`, `lighting.ts`.
6. **ACP.** `acpClient.ts`, `acpRun.ts`, then `kiroCliRunner.ts` and `hostAdapter.ts`. This is the step that touches real runs, so it comes after the flow is visible in the preview.
7. **Hooked chats.** `hookEvents.ts`, `hookBridge.ts`, `installer.ts`, `hostAdapter.focusKiroChat` and `hooksOutdated`, Welcome and menu text.
8. **Check by use.** Package the extension and run one default note, one note that asks, one spec note with each Spec type, a crew, a follow-up, a stop while asking, and a hooked IDE chat that asks.

## Testing Strategy

Testing follows `.kiro/steering/testing.md`. The only addition is new cases in `tests/streamParser.test.ts`, taken from `tests/fixtures/kiro-cli/acp-spec.jsonl`: a `question` event from the recorded `_kiro/userInput` request with its options, a `spec-checkpoint` event from the recorded `_kiro/spec/phaseCheckpoint` notification, and no events for a line that is not JSON.
