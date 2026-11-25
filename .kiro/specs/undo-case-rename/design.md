# Undo Case-Rename Bugfix Design

## Overview

Review and Undo compare paths case-sensitively against the baseline. On win32 and darwin a case-only rename (`room/readme.md` to `room/README.md`) therefore looks like "delete `readme.md`, create `README.md`". `README.md` is classed "created", and Undo deletes it without restoring `readme.md`.

Two related defects widen the risk. A file whose `lstat` failed during the baseline walk is left out of `Baseline.paths`, so `existedAt` returns `false` for it. Undo is also room-wide, and the dossier never tells the user when another session changed files in the same room.

The fix has three parts:

- Make baseline lookups case-insensitive on win32 and darwin, and make Undo restore the original name.
- Record a failed `lstat` as "unknown" so it can never be "created".
- Compute, in the core, the files that other sessions of the same room also changed, and show them in the Undo confirm.

## Glossary

- **Bug_Condition (C)**: Input where Undo or review can lose a file or hide a loss: a case-only rename, a path whose baseline `lstat` failed, or a room shared by sessions with overlapping changes.
- **Property (P)**: The desired behaviour for those inputs. Nothing is deleted that existed at the baseline, and the user is warned of other agents' changes.
- **Preservation**: Behaviour of the existing review and Undo paths that must not change (see Expected Behavior).
- **`existedAt`** in `src/extension/baseline.ts`: says whether a path existed at the baseline (`true`, `false`, or `undefined` for unknown). Undo deletes only on `false`.
- **`walkWorkspace`** in `src/extension/baseline.ts`: stats every workspace file for the path baseline.
- **`collect` / `describe`** in `src/extension/baseline.ts`: build the `ChangedFile` list for a finished session.
- **`undoOne`** in `src/extension/rollback.ts`: undoes one `ChangedFile`.
- **`ReviewInfo`** in `src/shared/review.ts`: a session's review, as the dossier shows it.
- **`UndoButton`** in `src/webview/ui/Dossier.tsx`: the two-press Undo button. Its armed state is the "Undo confirm".
- **CASE_INSENSITIVE**: the existing constant in `baseline.ts`, true on win32 and darwin.

## Bug Details

### Bug Condition

The bug shows in three places:

- `existedAt` finds `README.md` neither in `baseline.paths` nor in the hook index, and no skipped or unreadable folder covers it, so it returns `false`. `describe` then returns `kind: 'created'`, and `undoOne` passes its `existedAt(...) !== false` guard and unlinks the file.
- `walkWorkspace` drops a file when `lstat` fails, with no record that it was seen. It looks the same as a file that never existed.
- `ReviewInfo` has nothing about other sessions, so `UndoButton` has nothing to warn with.

**Formal Specification:**
```
FUNCTION isBugCondition(input)
  INPUT: input of type { session, platform, rel, baseline, otherSessions }
  OUTPUT: boolean

  caseRename := platform IN ['win32', 'darwin']
                AND existedAtBaselineIgnoringCase(input.baseline, input.rel)
                AND NOT baseline.paths.has(input.rel)            // different capitals
  lstatFailed := input.rel IN baselineWalkLstatFailures(input.baseline)
  sharedRoom := EXISTS s IN input.otherSessions:
                  s.roomId = input.session.roomId
                  AND s.changedFiles INTERSECT input.session.review.files IS NOT EMPTY

  RETURN (caseRename OR lstatFailed) AND classifiedCreatedOrDeletable(input.rel)
         OR (sharedRoom AND undoConfirmShowsNoWarning(input.session))
END FUNCTION
```

### Examples

- Windows: agent renames `room/readme.md` to `room/README.md`. Now: review lists `README.md` as created, Undo deletes it, `readme.md` is gone. Expected: review lists `README.md` as modified (renamed from `readme.md`), and Undo renames it back and restores the stored bytes.
- Same rename, but `readme.md` was over 1 MB so no bytes were stored. Now: deleted. Expected: left in place, reported as not undone.
- A file `room/a.txt` fails `lstat` during the baseline (locked or permission). The agent edits it. Now: "created", Undo deletes it. Expected: unknown, so not "created" and never deleted.
- Two agents work in room `api` and both edit `api/server.ts`. Now: the second press of Undo silently reverts the other agent's edit. Expected: the confirm shows "Another agent also changed files in this room; Undo will revert those too." and lists `api/server.ts`.
- Linux: `readme.md` to `README.md` is a different file. Expected: unchanged, `README.md` is still "created".

## Expected Behavior

### Preservation Requirements

**Unchanged Behaviors:**
- A file that did not exist at the baseline (case-insensitive on win32 and darwin, exact elsewhere) and was created by the session is "created", and Undo removes it.
- A file with no stored bytes is left untouched and reported as not undone.
- A path through a link, outside the root, or not a plain file is refused with a reason.
- A deleted file is restored with the `wx` flag. Every write is read back and compared.
- A session alone in its room gets the Undo confirm with no other-agent warning.
- The modified, created, deleted, oversized and Latin-1 cases in `tests/rollback.test.ts` pass unchanged.

**Scope:**
Everything outside the three bug conditions is unaffected. This includes:
- Linux paths and every exact-case match.
- Sessions with no overlap with another session's files.
- The hook-index and stored-bytes lookups for paths whose spelling matches.

## Hypothesized Root Cause

1. **Case-sensitive baseline lookup**: `existedAt` uses `Map.has(rel)` on `baseline.paths`, and `baselineBytes` uses `baseline.bytes.get(rel)`. Both miss a differently capitalised name. `collect` already canonicalises touched paths with a `spelling` map. That map prefers the current spelling, so it hides the baseline spelling and never stops `describe` seeing "no baseline entry".
2. **Lost lstat failures**: `walkWorkspace` skips a file silently when `lstat` rejects or the result is not a file. No unknown set exists, so `existedAt` falls through to `return false`.
3. **Equal bytes hide the rename**: `describe` returns `undefined` when `before.equals(after)`. A pure rename with the same bytes would drop out of the list even after fix 1, so the rename needs its own marker.
4. **No cross-session view**: `studioCore.ts` keeps each session's `review` separately, and nothing relates sessions of one room.

## Fix Implementation

### Changes Required

**File**: `src/extension/baseline.ts`

1. **Unknown paths**: add `unknownPaths: Set<string>` to `Baseline` and to `Walk`. In `walkWorkspace`, when `lstat` rejects, add `rel` to it. A result that is not a file is not unknown. `captureBaseline` copies it over. `failedBaseline` in `src/extension/reviewStore.ts` and any other `Baseline` literal sets it to `new Set()`.
2. **Case-insensitive lookup**: add `baselineName(baseline, rel): string | undefined`. It returns the baseline's own spelling of `rel`:
   - exact match first;
   - then, when `CASE_INSENSITIVE`, a lazily built `Map<lowercase, spelling>` over `paths`, `bytes`, `notStored`, `unknownPaths` and the hook index keys.
   The lazily built map is cached on the baseline, so a big workspace is walked once.
3. **`existedAt`**: after the hook-index check, resolve `baselineName`. If `rel` or its baseline spelling is in `unknownPaths`, return `undefined`. If the name resolves (any spelling), return `true`. Otherwise keep today's `tooMany`, `failed`, skipped and unreadable checks. The "lower-cased form existed" rule of 2.2 follows from this.
4. **`baselineBytes`**: look up `bytes` and the hook copy under `baselineName(baseline, rel) ?? rel`. The copy file name is hashed from the spelling the bridge saw, so the baseline spelling is the one to hash.
5. **`collect`**: de-duplicate candidates by lower-cased path when `CASE_INSENSITIVE`. Keep the on-disk spelling (the `current` walk wins). The baseline-only candidate `readme.md` therefore folds into `README.md` instead of becoming a second "deleted" row.
6. **`describe`**: compute `from = baselineName(baseline, rel)`. When `from !== undefined && from !== rel` (a case-only rename), skip the `before.equals(after)` early exit and return `kind: 'modified'` with `renamedFrom: from`.
   - If bytes were stored, `restorable: true` and the counts come from `countLines`.
   - If not, `restorable: false`, `reason` from `whyNotRestorable`, and `counted: false`.
   - A path in `unknownPaths` with no stored bytes is `modified` and not restorable, as the "no stored original" branch already does. It is never `created`, because `existedAt` is `undefined`.

**File**: `src/shared/review.ts`

7. **`ChangedFile.renamedFrom?: string`**: the baseline spelling of a case-only rename.
8. **`ReviewInfo.otherChanged?: string[]`**: relative paths in this session's `files` that another session of the same room also changed, computed in the core (below). Plain data, so the snapshot stays JSON-clean.

**File**: `src/extension/rollback.ts`

9. **`undoOne`** for a file with `renamedFrom`, after the link and `lstat` checks:
   - Without stored bytes, fail with `file.reason ?? 'no copy of the original was stored'` and leave the file in place.
   - Otherwise `fs.rename(absolute, absoluteInside(root, renamedFrom))`. This is a case-only rename on a case-insensitive file system, so it is atomic and overwrites nothing.
   - Then `fs.readdir` of the parent confirms the exact on-disk spelling is `renamedFrom`. If not, fail with a reason.
   - Then write the stored bytes (as the `modified` branch does) and run the existing read-back check against the original path. Any failure is reported with the path.
10. **`created` guard**: unchanged in form. `existedAt(baseline, rel) !== false` already refuses, and it now sees case-insensitive and unknown paths.

**File**: `src/shared/studioCore.ts`

11. **Other-session list** in `getSnapshot()`. Sessions are structured-cloned there, so it fills `review.otherChanged` on the clone (the `state.sessions` copy), never on live state. For each session with a settled `review`:
    - take every other session with the same `roomId`;
    - collect its changed paths, from `review.files` when set and from `touched` while it still works, because that is what Undo's room-wide revert would hit;
    - intersect with this session's `review.files` paths (case-insensitive when `process.platform` is win32 or darwin, using a small helper in `src/shared/` with no node import, passed in via the adapter or a `caseInsensitive` flag already on the config if one exists, otherwise compared lower-cased on all platforms for display only);
    - store the sorted intersection in `otherChanged`, or leave it out when empty.
    The list is computed per snapshot, so it is fresh when the user presses Undo and also when another agent finishes while the dossier is open. `undoSession` stays unchanged: the warning is advice, not a block.
12. **Sessions with a demo runner** skip the list (`session.runner === 'demo'`), since their files are fake.

**File**: `src/webview/ui/Dossier.tsx`

13. **`UndoButton`** gets a `warning?: string[]` prop, passed as `review?.otherChanged`. While `armed`, and when the list is non-empty, it renders under the button a `<p className="dossier-small dossier-note">` with the text "Another agent also changed files in this room; Undo will revert those too." followed by a `<ul className="files">` of the paths, capped at 5 with "and N more". The 4-second disarm timer stays. Nothing renders when the list is empty or missing, so a lone session's confirm is unchanged.
14. Styling reuses `dossier-note` and `files` classes, so no new tokens are needed.

## Testing Strategy

Tests follow `.kiro/steering/testing.md`: add one case to `tests/rollback.test.ts` (a case-only rename is restored byte for byte under its original name, and not deleted), and write no other new tests.
