---
inclusion: auto
name: kiro-platform
description: Kiro hook files and payloads, the PermissionRequest answer format, kiro-cli launch flags and stream-json events, and Kiro spec file conventions. Use when building or changing anything that talks to Kiro - the hook bridge or installer, the kiro-cli runner, the approval gate, spec parsing or check-off.
---

# Kiro platform facts (Kiro IDE 1.5, kiro-cli 3.5)

Before relying on field names, record real payloads and streams with the `capture-kiro-fixtures` skill.

## Hooks
- Files: `.kiro/hooks/<name>.json` with this shape:
  - `{ "version": "v1", "hooks": [...] }`;
  - each hook: `name`, `trigger`, optional `matcher`, `action`, optional `timeout` (seconds; default 60, 0 = none) and optional `enabled`;
  - `action` is `{ "type": "command", "command" }` or `{ "type": "agent", "prompt" }`.
- Triggers: SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PermissionRequest, PreTaskExec, PostTaskExec, Stop, PostFileCreate, PostFileSave, PostFileDelete, PreCompact, PostCompact. The CLI also has SessionEnd.
- `matcher` is a regex on the tool id, a category (`read`, `write`, `shell`, `web`, `spec`), `@mcp` for MCP tools, or `@<server>` for one server. Use one PreToolUse hook per category and pass the category to the bridge as an argument, so the bridge never guesses from tool names.
- Command hooks run in the project root and get JSON on stdin, with snake_case fields: `hook_event_name`, `cwd`, `session_id`, `tool_name`, `tool_input`, and `permission` on PermissionRequest. The UserPromptSubmit prompt is in the `USER_PROMPT` environment variable. The file path inside `tool_input` varies: `path`, `file_path`, `filePath`, `target_path` or `paths[]`.
- Exit 0 adds stdout to the agent's context, so the bridge prints nothing. A non-zero exit can block PreToolUse and UserPromptSubmit, so the bridge always exits 0. Command hooks cost no credits; agent hooks do.
- File triggers also fire on the user's own saves, and may carry no session id. Drop events without a session id.

## PermissionRequest (the approval gate)
- It fires only when Kiro would really show a permission prompt (IDE 1.4.236 or later, CLI 3.4.0 or later). Give the hook `"timeout": 600`.
- Answer on stdout and exit 0:
  - allow: `{"hookSpecificOutput":{"decision":{"behavior":"allow"}}}`;
  - deny: `{"hookSpecificOutput":{"decision":{"behavior":"deny","message":"Denied from Kiro Familiars"}}}`;
  - no output: Kiro shows its own prompt (the safe fallback);
  - exit 2: deny.
- Answer only while Kiro Familiars is open and listening, shown by a heartbeat file in the run-time folder. The extension refreshes it every 5 s, and it counts as fresh for 15 s. Otherwise exit at once with no output, so a clone of this repo with the hooks committed never stalls Kiro.

## kiro-cli
- Status: `kiro-cli --version` shows it's installed. `kiro-cli whoami` shows it's logged in, unless the output says "not logged in".
- Launch with the workspace root as cwd, and name the room in the prompt. kiro-cli treats its cwd as the workspace: that's where it finds agents, steering and hooks.

  `kiro-cli chat --v3 --output-format stream-json --trust-workspace [--trust-all-tools] [--mode spec] [--agent <name>] [--resume-id <id>] "<prompt>"`
- Always pass `--v3`. Without it, stream-json falls back to engine v2, which has no spec mode, no `--trust-workspace` and no PermissionRequest. Exit code 4 means the agent doesn't offer the requested mode.
- stream-json gives one JSON object per line; ignore lines that aren't JSON:
  - `runStarted`;
  - `runFinished` with `{sessionId, status, finalText, error}`;
  - `error` with `{message}`;
  - `sessionUpdate` with `{sessionId, update: {sessionUpdate, …}}`, where `sessionUpdate` is one of:
    - `agent_message_chunk`;
    - `agent_thought_chunk`;
    - `plan`;
    - `tool_call` or `tool_call_update`, with `kind`, `status`, `title`, `locations[].path` and `rawInput`;
    - `session_info_update`, which carries context usage when `_meta.kiro.kind === 'context_usage'` (`usagePercentage`);
    - `turn_start`.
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
