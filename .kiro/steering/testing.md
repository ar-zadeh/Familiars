---
inclusion: always
---

# Testing budget

Credits are limited. A test exists only where a bug would damage the user's files, or hold Kiro up without showing on screen. The user checks everything else by using the packaged extension.

## The only tests to write
| File | Cases |
|---|---|
| `tests/streamParser.test.ts` | A recorded kiro-cli stream-json run (in `tests/fixtures/`) gives its session id, a tool event with a file path, and a successful finish. A non-JSON line gives `[]`. |
| `tests/hookBridge.test.ts` | Spawn `dist/hook-bridge.cjs` with real stdin in a temp folder. No heartbeat: it exits 0 at once and prints and writes nothing. A fresh heartbeat: it appends exactly one event line and prints nothing. A `write` PreToolUse copies the target file before the tool changes it. A PermissionRequest while the Kiro Familiars panel is closed exits at once with no output. On Windows, `runtimeKey` gives the same key for `C:\Repo` and `c:/repo/`. |
| `tests/hookBridge.test.ts` (night game validator) | Three cases only, run through the real `runCheck` child process (`dist/night-runcheck.cjs`): the sample game `src/shared/night/sample/moth-meadow` passes; a game that calls `fetch` fails; a game that throws when clicked fails. Agent-written code runs inside the user's IDE, so a bug in the validator would let bad code through without showing on screen. |
| `tests/rollback.test.ts` | In a temp folder, modify one file, create one and delete one: Undo restores the modified and deleted files byte for byte, and removes only the created one. A pre-existing file too big to store, which the agent then changes, is neither deleted nor rewritten, and is reported as not undone. A Latin-1 file comes back byte for byte. A case-only rename (`readme.md` to `README.md`, on Windows and macOS) is restored under its original name and never deleted. |
| `tests/specModel.test.ts` | A frozen copy of one finished spec folder from this repo (in `tests/fixtures/`) parses with its real counts. Check-off ticks a task and its finished parent, and keeps CRLF and the `*` markers. A task that's no longer in the file writes nothing. |
| `tests/checkoff.pbt.test.ts` | The one property-based test, with fast-check (`numRuns: 100`, `seed: 1126`). Inputs: tasks.md files made of `- [ ]`, `- [-]`, `- [x]` and `- [ ]*` lines, with `N.`/`N.M` numbering, two-space indents, ASCII titles, and all-LF or all-CRLF line endings. Property: checking off one required leaf task changes only that line and the parents whose required sub-tasks are now all done. |

Also allowed: `tests/abyssal-port.test.ts`, imported unchanged with the Abyssal Garden dive. It runs with `npm test`; do not extend it.

## Rules
1. Write only these tests, with only these cases. Don't turn acceptance criteria, design properties or edge cases you think of into tests. No tests for rendering, canvas, UI, layout, styling, sound, games or the camera.
2. In tasks.md, a test task is required only if it writes one of the tests above. Mark every other test task optional (`- [ ]*`); "Run all Tasks" skips optional tasks. Don't run optional tasks unless the user asks.
3. In design.md, keep the testing strategy to one line that points to this file. Write no correctness properties, except the check-off property above.
4. Use only the inputs named above. Don't invent Unicode, huge, binary, random, concurrent or timing inputs.
5. No mocks of `vscode`, browser harnesses, snapshot tests or new test libraries (fast-check is for the property test only).
6. Don't run `npm test` or `npm run typecheck` after a task. The Agent Stop hook runs both, and speaks up only when something fails. While writing a test, run only that test's file.
7. When a check fails, fix the code once. If it fails again, stop and tell the user what failed, with the first 10 lines of output. Never weaken, skip or delete an assertion to get a pass. If the property test fails on an input outside the shapes above, fix its generator, not the code.
