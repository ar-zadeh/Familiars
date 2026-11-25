---
name: capture-kiro-fixtures
description: Record real kiro-cli stream-json output and real Kiro hook payloads into tests/fixtures, so the stream parser and the hook bridge are built against what Kiro actually sends. Use before building or changing the kiro-cli runner, the stream parser or the hook bridge.
---

# Capture Kiro fixtures

This costs about two credits, for two short kiro-cli runs. Work in a throwaway folder, never in this repo.

1. Create a throwaway workspace, `<os temp>/kiro-fixture-<timestamp>/`, containing:
   - `hello.txt` with the text `hello`;
   - `.kiro/hooks/capture.json`, a v1 hook file (see kiro-platform.md) with one command hook per trigger. Each command is `node "<absolute path of this skill>/scripts/log-hook.mjs" <Trigger> <category or -> "<throwaway workspace>/payloads"`. The triggers are:
     - SessionStart, UserPromptSubmit, PostToolUse, PreTaskExec, PostTaskExec and Stop;
     - PreToolUse three times, with matchers `read`, `write` and `shell`, passing the matcher as the category;
     - PermissionRequest.
2. From the throwaway workspace, run:

   `kiro-cli chat --v3 --output-format stream-json --trust-workspace --trust-all-tools "Read hello.txt, append the line fixture to it, then run: node --version"`

   Save its stdout as `tests/fixtures/kiro-cli/stream.jsonl` in this repo.
3. Run the same command again without `--trust-all-tools`, so that Kiro asks for permission and the PermissionRequest hook fires. Save that stdout as `tests/fixtures/kiro-cli/stream-denied.jsonl`.
4. Copy the files from `payloads/` into `tests/fixtures/kiro-hooks/` in this repo. Then scrub every file you are about to commit, the two stream files in `tests/fixtures/kiro-cli/` as well as the payloads:
   - replace the throwaway folder's path with `<workspace>` and the user's home folder with `<home>`;
   - replace the repository owner and name that Kiro adds to tool events (`_meta.kiro.resources[]`, with `"owner"` and `"name"`) with `<owner>` and `<repo>`, and any other repository name, user name or email address you find;
   - search for what is left (the user name, the machine name, `github`, `@`, drive letters) before you commit. Each stream line must still parse as JSON.
5. Write `tests/fixtures/README.md`: the kiro-cli version, the date, and for each trigger, which fields hold the session id, the tool name, the file paths and the command.
6. Delete the throwaway folder and report what you found, especially anything that differs from kiro-platform.md.
