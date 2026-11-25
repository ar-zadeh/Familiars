---
inclusion: auto
name: kiro-platform
description: Kiro hook files and payloads, the PermissionRequest answer format, kiro-cli launch flags and stream-json events, and Kiro spec file conventions. Use when building or changing anything that talks to Kiro - the hook bridge or installer, the kiro-cli runner, the approval gate, spec parsing or check-off.
---

# Kiro platform facts (Kiro IDE 1.5, kiro-cli 3.6)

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
