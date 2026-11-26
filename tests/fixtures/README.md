# Recorded Kiro fixtures

Recorded with kiro-cli 3.6.0 on Windows, 2026-11-25 (clock of the recording machine), by the `capture-kiro-fixtures` skill.
Local paths are replaced with `<workspace>` and `<home>`.

Prompt for both runs: `Read hello.txt, append the line fixture to it, then run: node --version`

## kiro-cli/

| File | Command | Result |
|---|---|---|
| `stream.jsonl` | `kiro-cli chat --v3 --output-format stream-json --trust-workspace --trust-all-tools "<prompt>"` | exit 0, `runFinished` status `success` |
| `stream-denied.jsonl` | same, without `--trust-all-tools` | exit 0, `runFinished` status `success`. Every write or command failed: `tool_call_update` with `status: "failed"` |

Line shape: `{"type": <string>, "data": {...}}`. This is an envelope. Nothing is at the top level except `type` and `data`.

| `type` | `data` |
|---|---|
| `runStarted` | `{payloadSchema, acpProtocolVersion, engine}` |
| `sessionUpdate` | `{sessionId, update: {sessionUpdate, ...}}`. `sessionId` looks like `sess_<uuid>` and is the same id the hooks send as `session_id`. |
| `runFinished` | `{sessionId, status, stopReason, finalText, finalTextTruncated}`. `status` was `success`. |

`update.sessionUpdate` values seen: `config_option_update`, `available_commands_update`, `session_info_update`, `agent_thought_chunk`, `agent_message_chunk`, `tool_call`, `tool_call_update`.

- Tool events: `toolCallId`, `kind` (`read`, `edit`, `execute`), `status` (`pending`, `in_progress`, `completed`, `failed`), `title` (`Read File`, `Replace in File`, `Run Command`), `locations[].path` (absolute), `rawInput` (`path`, or `command` for execute).
  - `kind` is on `tool_call` only. `tool_call_update` doesn't repeat it, so remember it by `toolCallId`.
  - `execute` calls have no `locations`. A file changed through a shell command can't be seen in the stream.
- Text: `content: {type: "text", text}` on `agent_message_chunk` and `agent_thought_chunk`.
- `session_info_update` carries everything else in `_meta.kiro.kind`: `context_usage` (`usagePercentage`, 0 to 100), `focus_update`, `turn_start`, `turn_end`, `turn_completion`, `session_usage`, `hook_update`, `user_message_id_assigned`. One update has `contextUsage.usagePercentage` plus a `breakdown` and no `kind`.
- Permission asks appear as `_meta.kiro.pendingInteraction` (`toolCallId`, `interactionType: "tool_approval"`, `question`, `options`), then `interactionResolved` (`outcome`: `selected` or `cancelled`).

## kiro-hooks/

All are `{trigger, category, userPromptEnv, payload}`, a wrapper written by `log-hook.mjs`. Only `payload` is what Kiro sends on stdin.

| Trigger | File | Session id | Tool name | File path | Command |
|---|---|---|---|---|---|
| SessionStart | `SessionStart.json` | `payload.session_id` | n/a | n/a | n/a |
| UserPromptSubmit | `UserPromptSubmit.json` | `payload.session_id` | n/a | n/a | n/a. The prompt is `payload.prompt`. `USER_PROMPT` was **not** set (`userPromptEnv: null`). |
| PreToolUse (read) | `PreToolUse-read.json` | `payload.session_id` | `payload.tool_name` (`read_file`) | `payload.tool_input.path`, relative to `payload.cwd` | n/a |
| PreToolUse (write) | `PreToolUse-write.json` | same | `str_replace` | `payload.tool_input.path`, relative | n/a |
| PreToolUse (shell) | `PreToolUse-shell.json` | same | `execute_pwsh` | n/a | `payload.tool_input.command` |
| PostToolUse | `PostToolUse-read.json` | same | same | same as Pre | same as Pre. Adds `payload.tool_response` (a string). |
| PermissionRequest | `PermissionRequest-shell.json`, `PermissionRequest-fs_write.json` | same | same | `payload.permission.resource` (the path, `capability: "fs_write"`) | `payload.permission.command` (`capability: "shell"`; `resource` is the command too) |
| Stop | `Stop.json` | same | n/a | n/a | n/a |

Every payload has `session_id`, `hook_event_name` and `cwd` (the workspace root, absolute).

PreTaskExec and PostTaskExec never fired, because a plain chat prompt isn't a spec task run. No payload for them was recorded.

## Questions and spec gates (kiro-cli 3.6.1, 2026-11-25)

Recorded with `claude-haiku-5.5` in a throwaway folder, prompt `create a spec named tiny-greet for a node script that prints hello <name>`, `--mode spec`. Scrubbed as above (`<workspace>`, `<home>`, `<owner>`, `<repo>`, `<provider>`); web-search lines are dropped.

| File | What it is |
|---|---|
| `kiro-cli/stream-spec-questions.jsonl` | The non-interactive stream-json run. Two `user_input` questions are asked and cancelled (`pending_interaction`, then `interaction_resolved` with `outcome: "cancelled"`), and the run ends with the question in `finalText` and no spec file. |
| `kiro-cli/acp-spec.jsonl` | The same prompt over `kiro-cli acp`, as `{"dir": "<<" or ">>", "msg": <JSON-RPC message>}` per line. Long strings are cut at 240 characters, `_kiro/*` housekeeping, thought chunks, context usage and the capability list are dropped. Holds the two opening questions, the three phase gates (`_kiro/userInput`, with the client's `answered` replies), `_kiro/spec/phaseCheckpoint`, tool approvals (`session/request_permission`) and the prompt result. |
| `kiro-hooks/PreToolUse-user_input.json` | The hook payload of a question: `tool_name: "user_input"`, `tool_input: {question, options, reason}`. |

The probe that recorded the ACP run is `.kiro/skills/capture-kiro-fixtures/scripts/acp-probe.mjs`. Details are in `kiro-platform.md`.
