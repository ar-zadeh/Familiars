---
inclusion: auto
name: kiro-platform
description: Kiro hook files and payloads, the PermissionRequest answer format, kiro-cli launch flags and stream-json events, and Kiro spec file conventions. Use when building or changing anything that talks to Kiro - the hook bridge or installer, the kiro-cli runner, the approval gate, spec parsing or check-off.
---

# Kiro platform facts (Kiro IDE 1.5, kiro-cli 3.6.1)

Real payloads and streams are in `tests/fixtures/` (see its README). They override anything below that disagrees.

## Hooks
- Files: `.kiro/hooks/<name>.json` with this shape:
  - `{ "version": "v1", "hooks": [...] }`;
  - each hook: `name`, `trigger`, optional `matcher`, `action`, optional `timeout` (seconds; default 60, 0 = none) and optional `enabled`;
  - `action` is `{ "type": "command", "command" }` or `{ "type": "agent", "prompt" }`.
- Triggers: SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PermissionRequest, PreTaskExec, PostTaskExec, Stop, PostFileCreate, PostFileSave, PostFileDelete, PreCompact, PostCompact. The CLI also has SessionEnd.
- `matcher` is a regex on the tool id, a category (`read`, `write`, `shell`, `web`, `spec`), `@mcp` for MCP tools, or `@<server>` for one server. Use one PreToolUse hook per category and pass the category to the bridge as an argument, so the bridge never guesses from tool names.
- Command hooks get JSON on stdin with snake_case fields: `hook_event_name`, `cwd` (absolute workspace root), `session_id` (`sess_<uuid>`, the same id the kiro-cli stream uses), `tool_name`, `tool_input`, and `permission` on PermissionRequest. PostToolUse adds `tool_response` (a string).
- The UserPromptSubmit prompt is `payload.prompt`. The `USER_PROMPT` environment variable was not set.
- Tool ids are the agent's own (`read_file`, `str_replace`, `execute_pwsh`), so classify by hook category. File paths are `tool_input.path`, relative to `cwd`. Shell commands are `tool_input.command`. Other key names (`file_path`, `paths[]`) were not seen; accept them but don't rely on them.
- PreTaskExec and PostTaskExec were never recorded: a plain chat prompt doesn't fire them.
- Exit 0 adds stdout to the agent's context, so the bridge prints nothing. A non-zero exit can block PreToolUse and UserPromptSubmit, so the bridge always exits 0. Command hooks cost no credits; agent hooks do.
- File triggers also fire on the user's own saves, and may carry no session id. Drop events without a session id.

## PermissionRequest (the approval gate)
- It fires when Kiro would show a permission prompt (IDE 1.4.236 or later, CLI 3.4.0 or later), **including under `--trust-all-tools`**: the shell fixture comes from a trust-all run. So the flag doesn't keep a launched run out of the gate. The bridge must skip approval itself for our own runs when trustAllTools is on (the runner passes that in the environment). Verified on kiro-cli 3.6.1: the PermissionRequest hook process inherits KIRO_FAMILIARS_SESSION and KIRO_FAMILIARS_TRUST_ALL from the launching process. As a second guard, the core writes an allow decision for any approval request that names a trusted run of ours, by our session id or by the Kiro session id from the stream. Give the hook `"timeout": 600`.
- Payload: `tool_name`, `tool_input` and `permission`. `permission` is `{capability: "shell", resource: <command>, command: <command>}` or `{capability: "fs_write", resource: <relative path>}`.
- Answer on stdout and exit 0:
  - allow: `{"hookSpecificOutput":{"decision":{"behavior":"allow"}}}`;
  - deny: `{"hookSpecificOutput":{"decision":{"behavior":"deny","message":"Denied from Kiro Familiars"}}}`;
  - no output: Kiro shows its own prompt (the safe fallback);
  - exit 2: deny.
- Answer only while Kiro Familiars is open and listening, shown by a heartbeat file in the run-time folder. The extension refreshes it every 5 s, and it counts as fresh for 15 s. Otherwise exit at once with no output, so a clone of this repo with the hooks committed never stalls Kiro.

## kiro-cli
- Status: `kiro-cli --version` shows it's installed. `kiro-cli whoami` shows it's logged in, unless the output says "not logged in".
- Launch with the workspace root as cwd for a room inside the workspace, and name the room in the prompt. For a room outside the workspace, the cwd is the room folder itself. kiro-cli treats its cwd as the workspace: that's where it finds agents, steering and hooks.

  `kiro-cli chat --v3 --output-format stream-json --trust-workspace [--trust-all-tools] [--mode spec] [--agent <name>] [--model <id>] [--effort <low|medium|high|xhigh|max>] [--resume-id <id>] "<prompt>"`
- Always pass `--v3`. Without it, stream-json falls back to engine v2, which has no spec mode, no `--trust-workspace` and no PermissionRequest. Exit code 4 means the agent doesn't offer the requested mode.
- The prompt goes as one argv entry after `--`, with no shell. Checked on Windows with kiro-cli 3.6.1: double quotes, `&`, `%`, `^`, `$`, backticks, a trailing backslash, newlines, non-Latin text and a last line of `Output:` all reach the model unchanged. Don't add shell quoting, a temp file or stdin. The stream reports `auto` as the model first and the model from `--model` after it, also with `--agent`, so the last report is the one that counts.
- stream-json gives one JSON object per line; ignore lines that aren't JSON:
  - Every line is an envelope `{"type", "data": {...}}`. Nothing but `type` and `data` is at the top level.
  - `runStarted`;
  - `runFinished` with `data: {sessionId, status, stopReason, finalText, finalTextTruncated}`. `status` was `success` even when every write was denied, so don't read it as proof of work;
  - `sessionUpdate` with `data: {sessionId, update: {sessionUpdate, …}}`, where `sessionUpdate` is one of: `agent_message_chunk`, `agent_thought_chunk` (text in `content.text`), `tool_call`, `tool_call_update`, `session_info_update`, `config_option_update`, `available_commands_update`.
  - `tool_call` has `toolCallId`, `kind`, `title` and `rawInput`. `tool_call_update` has `status` (`pending`, `in_progress`, `completed`, `failed`) but no `kind`, so remember `kind` by `toolCallId`. `locations[].path` is absolute. `execute` calls have no `locations`.
  - A denied tool ends as `tool_call_update` with `status: "failed"`. The run carries on.
  - `session_info_update` hides its meaning in `_meta.kiro.kind`: `context_usage` (`usagePercentage`, 0 to 100), `focus_update`, `turn_start`, `turn_end`, `hook_update` and others. A permission ask is `_meta.kiro.pendingInteraction` (`toolCallId`, `interactionType: "tool_approval"`), followed by `focus_update` with `status: "waiting_on_user"`.
- Classify tool activity by the ACP `kind`, or by the hook category:
  - read, search, fetch: reading;
  - edit, delete, move: editing;
  - execute: running a command;
  - think, other: thinking.

  Never classify by the title, because titles contain file paths.
- Custom agents live in `.kiro/agents/<name>.json`. kiro-cli finds them only when it starts in the folder that holds `.kiro/`. The built-in agents are kiro_default, kiro_help and kiro_planner.

## Specs
- Each spec is a folder, `.kiro/specs/<name>/`, holding:
  - `requirements.md`: user stories, and EARS acceptance criteria numbered per requirement;
  - or `bugfix.md` instead: current, expected and unchanged behaviour;
  - `design.md`;
  - `tasks.md`.
- tasks.md syntax:
  - `- [ ]` to do, `- [-]` in progress, `- [x]` done, `- [ ]*` optional;
  - `N.` / `N.M` numbering, with sub-tasks often flush left;
  - detail bullets indented under a task;
  - `_Requirements: 1.1, 2.3_` references, which can also be ranges or whole requirements.
- Kiro publishes no grammar, so parse forgivingly and skip code fences.
- "Run all Tasks" runs only required tasks.

## Questions, spec gates and live answers (kiro-cli 3.6.1)
Recorded in `tests/fixtures/kiro-cli/`: `stream-spec-questions.jsonl` (non-interactive `--mode spec` run) and `acp-spec.jsonl` (the same prompt over ACP, `{dir, msg}` per line, `<<` from the agent and `>>` from the client, trimmed). `tests/fixtures/kiro-hooks/PreToolUse-user_input.json` is the hook payload of a question.

### Non-interactive runs cannot be answered
- `chat --output-format stream-json` implies `--no-interactive`. A question appears as `tool_call` (`_meta.kiro.toolId: "user_input"`, `title` = the question, markdown), then `session_info_update` with `_meta.kiro.kind: "pending_interaction"` (`interactionType: "user_input"`, `toolCallId`, `question`, `options[]` of `{optionId, name, kind: "allow_once"}`, `_meta.kiro.askId`), then `focus_update` `waiting_on_user`, then `interaction_resolved` with `outcome: "cancelled"` and a `tool_call_update` with `status: "failed"`.
- stderr says `[question] the agent asked: … [options: A | B] — questions cannot be answered in non-interactive mode, so it continues without an answer.` The agent carries on. In the recorded spec run it ended its turn with the question in `finalText`, having written no files. `runFinished.status` is `success`.
- The stream says nothing of a spec phase. Requirements, design and tasks have no gate there.

### Live answers: `kiro-cli acp` (JSON-RPC 2.0 over stdio, one JSON object per line)
- `kiro-cli serve` is gone ("Run `kiro-cli acp`"). `acp --agent-engine v3` is the v3 engine. Its `--agent`, `--model`, `--effort` and `--trust-all-tools` flags are v2 only: set model, effort and mode with `session/set_config_option` instead, and answer tool approvals yourself.
- Handshake: `initialize` `{protocolVersion: 1, clientInfo, clientCapabilities: {fs: {readTextFile: false, writeTextFile: false}, terminal: false, _meta: {kiro: {userInput: true, specPhaseCheckpoints: true}}}}`, then `session/new` `{cwd, mcpServers: []}` (result `sessionId`), then `session/set_config_option` `{sessionId, configId, value}`, then `session/prompt` `{sessionId, prompt: [{type: "text", text}]}`. The prompt result is `{stopReason: "end_turn"}` when the turn ends. `session/cancel` (a notification) stops a turn.
- Config ids: `mode` (`vibe`, `spec`, `quick-spec`, `bug-fix`, `plan`, `autonomous`, and each agent of the cwd's `.kiro/agents/` under its name, such as `semantic_reviewer`, with `_meta.kiro.source: "workspace"`; checked in this repo). So --agent <name> becomes `mode` = that name, and --mode spec becomes `mode` = `spec`. A new session starts in `vibe`, `model`, `effortLevel` (`low` … `max`), `thinking`. The reply lists every option with its values, and the models' `_meta.kiro` carries `rateMultiplier`, `hasEffort` and `effortLevels`.
- `session/update` notifications carry `{sessionId, update}`, the same object as `data` of a stream-json `sessionUpdate` line, so the stream parser reads both. The prompt result stands in for `runFinished`; the final text is the joined `agent_message_chunk` text.
- `session/load` `{sessionId, cwd, mcpServers: []}` in a new process resumes a finished session. The mode is kept. The history is replayed as `session/update` (`user_message_chunk`, `agent_message_chunk`, …), so ignore updates until the next `session/prompt` is sent. `agentCapabilities.loadSession` is true.
- Tool approvals arrive as `session/request_permission` requests: `options` are `accept`, `always-accept`, `reject`, `always-reject`; `_meta.kiro.consent` holds `{capability, resource}` and `_meta.kiro.toolId` the tool. Answer `{outcome: {outcome: "selected", optionId: "accept"}}`, or `{outcome: {outcome: "cancelled"}}`. A run with trustAllTools on answers `accept` itself. No hook fired in the recorded ACP runs, so approval, baselines and touched files all come from the connection.
- A question arrives, with the `userInput` capability, as the request `_kiro/userInput` `{sessionId, toolCallId, question, options: [{title, description, recommended, subOptionsLabel?, subOptions?: [{title}]}], _meta.kiro.askId}`. The reply is `{action: "answered", answer: "<an option title, or any text the user typed>"}` or `{action: "cancelled"}`. A cancelled gate makes the agent go on to the next phase, so "stop here" is a `session/cancel`. Without the capability the engine asks with `session/request_permission` and option ids only, with no free text.
- The agent waits on the request for as long as it takes. No timeout was seen.
- `_kiro/*` notifications (`sessions/changed`, `memory/syncStatus`, `tools/didChange`, …) can be ignored, except `_kiro/spec/phaseCheckpoint` and `_kiro/spec/taskStatusChanged`.

### Spec mode
- Only `--mode spec` has the `user_input` tool. In default mode, over stream-json or ACP, the agent says it has no such tool and asks in plain text: the question is the last paragraph of the final answer, and the turn ends. The answer is the next prompt of the same session (`--resume-id`, or the next `session/prompt`).
- Opening questions: "Is this a new feature or a bugfix?" with `Build a Feature`, `Fix a Bug`, `Quick Spec`; then "What do you want to start with?" with `Requirements` and `Technical Design` (sub-options `High-Level Design`, `Low-Level Design`). Answering with an option's title works.
- With `specPhaseCheckpoints: true` the agent asks after each phase document, with these option titles: `Continue to design phase` after the requirements; `Continue to tasks phase` after the design; `Run required tasks`, `Run required and optional tasks` and `Not now` after the tasks. The option titles are fixed by Kiro's prompt. The question line is not: it was `Review the requirements, then:`, `Review the design, then:` and `Review the tasks, then:` in the recording, and `Review the task list, then:` in a later run. Recognise a gate by its option titles. Free text is feedback: the agent edits the document and asks the same question again (verified). On `Run …` or `Not now` it says the spec is ready and ends the turn, and the client starts the work with a new prompt (checked: a new `session/prompt` on the loaded session, "Run the required tasks of the tiny-greet spec …", implemented a task and ticked it).
- `_kiro/spec/phaseCheckpoint` `{sessionId, featureName, phase: "requirements" | "design" | "tasks", artifactPath}` fires while a phase document is written and revised, several times per phase. `_kiro/spec/taskStatusChanged` fires while tasks run. `artifactPath` is absolute.
- Quick Spec and Verify First have no per-phase gates.

### Hooks and the Kiro IDE chat
- A `user_input` question fires `PreToolUse` (match it with the regex `user_input`) with `tool_name: "user_input"` and `tool_input: {question, options[], reason}`, and `PostToolUse` with a `tool_response` text when it is answered. That is the only hook sign of a chat waiting for an answer. The `Stop` payload is just `session_id`, `hook_event_name` and `cwd`, plus optional `user_decision` and `running_jobs`. It holds no text, so a plain-text question in a hooked chat cannot be seen.
- The command that focuses the Kiro IDE chat input is `kiroAgent.focusChatInput` (from the kiro-agent extension's package.json). `kiroAgent.openChatSession` also exists.

## Unattended runs: what can be trusted (kiro-cli 3.6.1, checked on Windows)
An unattended run (the Night Workshop) must be able to read and write files in its own folder and nothing else. Two ways were tried.

### `chat --trust-tools=<list>`: narrow by tool, not by path
- `--trust-tools` exists on `chat` ("trust no tools" is `--trust-tools=`). Entries are tool names, `@server`, `@server/tool`, `@builtin` or `*`/`?` patterns. On v3 a V2 name such as `fs_write` trusts every tool of that permission capability, deletes included. The help says it trusts a tool "on any path it would ask about, outside the workspace too".
- Run with `--v3 --output-format stream-json --trust-workspace --trust-tools=fs_write,fs_read`: the file write ran and `run_command` ended as `tool_call_update` `failed`, with stderr `[denied] tool permission approval is not supported in non-interactive mode. Use --trust-tools=run_command …`. The run carried on, and `runFinished.status` was `success`.
- The write did not stay in the run's folder. The agent wrote `/workspace/hello.txt` and it landed at `C:\workspace\hello.txt`, outside the cwd. So `--trust-tools` blocks the shell but does not confine writes. Do not use it for the Night Workshop.
- `kiro-cli acp --trust-tools` and `--trust-all-tools` are "v2 engine only", so they do not apply to the v3 ACP run we use.

### `kiro-cli acp --agent-engine v3`: the client decides every permission, by path (use this)
- Without `--trust-*`, every tool that needs permission arrives as a `session/request_permission` request, and the client answers `accept` or `reject` (see above). `_meta.kiro.consent` is `{capability, resource}`:
  - `fs_write`: `resource` is the path as the agent wrote it. It was relative (`inside.txt`) for a file in the cwd and absolute with forward slashes (`C:/Users/…/outside.txt`) elsewhere. Resolve it against the cwd yourself;
  - `fs_read`: reading a file inside the cwd asked for nothing. Reading a file outside the cwd asked, `resource` absolute;
  - `shell` (`run_command`): `resource` is the command. Listing a folder outside the cwd also went through `run_command`.
- Recorded policy test (cwd = a throwaway scope folder; accept `fs_write` inside it, reject the rest): the inside write was accepted and the file exists; the outside write, the shell command, the read outside and the shell listing were rejected and nothing was created or read. Each denial ended that tool call as failed; the agent carried on and explained. `session/prompt` still ended `end_turn`.
- So the safest unattended setup is: v3 ACP, cwd = the scope folder, a client policy that accepts only `fs_write` whose resolved real path is inside the scope folder, and rejects everything else (shell, reads outside, MCP, web, deletes outside). The agent has no shell, so it cannot run the validator: the extension runs it between turns and gives the agent the report as text.
- Any `_kiro/userInput` question and any approval that policy would not accept stops an unattended run as "needed you". It is never auto-answered.

### Credits
- `session_info_update` with `_meta.kiro.kind: "session_usage"` carries `credits: [{usage, unit: "credit", unitPlural: "credits"}]`. `usage` is the running total of the session (a short haiku turn: 0.03 to 0.13). `kind: "turn_completion"` has `promptTurnSummaries[].usage` for the turn. It arrives over ACP as a `session/update` like any other. A crew's total is the sum of its members' sessions.
- Model ids as in `models.ts` (`claude-haiku-5.5`, `claude-sonnet-5.5`). An id that is not in the model list of the session falls back to `auto`.

## Running agent-written code in the webview
- Our CSP is `default-src 'none'; img-src ${cspSource} data:; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-…'; font-src ${cspSource};`. It has no `connect-src`, no `frame-src` and no `worker-src`, so with `default-src 'none'` the page cannot fetch, open a socket or nest a frame.
- A `srcdoc` (or `blob:`/`data:`) frame inherits the CSP of the page that made it, and a `<meta>` CSP inside it can only add restrictions. So an inherited `script-src 'nonce-…'` applies: the game's script runs only as an inline `<script nonce="…">` that carries the page's nonce, and the frame can still make no network request.
- `<iframe sandbox="allow-scripts">` without `allow-same-origin` gives the frame an opaque origin: no access to the parent DOM, `acquireVsCodeApi`, storage or cookies, no popups, no top navigation, no forms. Messages go through `postMessage`: the page posts with target `'*'` (an opaque origin has no other) and accepts only events whose `source` is that frame's `contentWindow`.
- Not chosen: a frame whose `src` is a games folder through `asWebviewUri` needs `frame-src` and a wider `localResourceRoots` (the webview could then read that folder), and a module script in an opaque-origin frame is fetched with CORS, which the webview resource server does not answer. It would also serve the files at play time, after they were checked. A `blob:` URL inherits the same CSP, so it gains nothing over `srcdoc`.
- Not verified in a real Kiro webview (the preview runs in Chromium): that a nested `srcdoc` sandboxed frame with a nonce script runs there, and what Kiro's outer host page does with a message posted to `window.top` from a frame of opaque origin.