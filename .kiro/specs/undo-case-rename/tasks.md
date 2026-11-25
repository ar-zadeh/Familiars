# Implementation Plan

- [ ]* 1. Write bug condition exploration test
  - **Property 1: Bug Condition** - Case-only rename, failed lstat and shared room
  - Optional: the single required test case is written in task 3.5, after the fix, as testing.md allows only that one new case
  - Bug condition: `isBugCondition(input)` from design (case-only rename on win32 or darwin, or a path in the baseline's unknown set)
  - Expected: nothing that existed at the baseline is deleted
  - _Requirements: 1.1, 1.2, 1.3, 1.4_

- [ ]* 2. Write preservation property tests (BEFORE implementing fix)
  - **Property 2: Preservation** - Created, no-bytes, link and exact-case behavior
  - Optional: the existing cases in `tests/rollback.test.ts` already cover modified, created, deleted, oversized and Latin-1, and the Stop hook runs them
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_

- [x] 3. Fix for case-only renames deleting the original on Undo

  - [x] 3.1 Change `src/extension/baseline.ts` and `src/shared/review.ts` types
    - Add `unknownPaths: Set<string>` to `Baseline` and `Walk`. In `walkWorkspace`, add `rel` to it when `lstat` rejects. A result that is not a file is not unknown. `captureBaseline` copies it over
    - Set `unknownPaths: new Set()` in `failedBaseline` (`src/extension/reviewStore.ts`) and any other `Baseline` literal
    - Add `baselineName(baseline, rel)`: exact match first, then (when `CASE_INSENSITIVE`) a lazily built, cached lower-case map over `paths`, `bytes`, `notStored`, `unknownPaths` and the hook index keys
    - `existedAt`: after the hook-index check, return `undefined` if `rel` or its baseline spelling is in `unknownPaths`, `true` if the name resolves under any spelling, else keep the existing checks
    - `baselineBytes`: look up `bytes` and the hook copy under `baselineName(baseline, rel) ?? rel`
    - `collect`: de-duplicate candidates by lower-cased path when `CASE_INSENSITIVE`, keeping the on-disk spelling
    - `describe`: compute `from = baselineName(baseline, rel)`. When `from !== undefined && from !== rel`, skip the `before.equals(after)` early exit and return `kind: 'modified'` with `renamedFrom: from`. Restorable with line counts when bytes were stored, else `restorable: false`, `reason` from `whyNotRestorable`, `counted: false`
    - In `src/shared/review.ts` add `ChangedFile.renamedFrom?: string` and `ReviewInfo.otherChanged?: string[]`
    - _Bug_Condition: isBugCondition(input) where caseRename OR lstatFailed_
    - _Expected_Behavior: expectedBehavior(result) from design_
    - _Preservation: exact-case and Linux paths, created files and no-bytes handling unchanged_
    - _Requirements: 1.1, 1.3, 2.1, 2.3, 3.1_

  - [x] 3.2 Change `src/extension/rollback.ts`
    - In `undoOne`, for a file with `renamedFrom`, after the link and `lstat` checks: without stored bytes, fail with `file.reason ?? 'no copy of the original was stored'` and leave the file in place
    - Otherwise `fs.rename(absolute, absoluteInside(root, renamedFrom))`, then `fs.readdir` of the parent to confirm the on-disk spelling is `renamedFrom` (fail with a reason if not), then write the stored bytes and run the existing read-back check against the original path
    - Keep the `existedAt(baseline, rel) !== false` guard on the `created` branch as it is
    - _Bug_Condition: isBugCondition(input) where caseRename_
    - _Expected_Behavior: restore the original name and bytes, or leave in place and report not undone_
    - _Preservation: `wx` write for deleted files, read-back compare, link and root refusal unchanged_
    - _Requirements: 1.2, 2.2, 3.2, 3.3, 3.4, 3.5_

  - [x] 3.3 Add `otherChanged` to the snapshot in `src/shared/studioCore.ts`
    - In `getSnapshot()`, fill `review.otherChanged` on the cloned sessions only, never on live state
    - For each session with a settled `review`, take every other session with the same `roomId`, collect its changed paths (`review.files`, or `touched` while it still works), and intersect with this session's `review.files` paths
    - Compare lower-cased on all platforms. The list is only informational, so no platform flag is needed
    - Store the sorted intersection, or leave the field out when empty. Skip sessions whose `runner` is `'demo'`
    - Leave `undoSession` unchanged
    - Confirm `ReviewInfo.otherChanged` from task 3.1 reaches the webview through the existing snapshot type, so `protocol.ts` needs no new message
    - _Bug_Condition: isBugCondition(input) where sharedRoom_
    - _Expected_Behavior: otherChanged lists the overlapping files_
    - _Preservation: a session alone in its room gets no `otherChanged`_
    - _Requirements: 1.4, 2.4, 3.6_

  - [x] 3.4 Add the warning to `UndoButton` in `src/webview/ui/Dossier.tsx`
    - Add a `warning?: string[]` prop, passed from `review?.otherChanged`
    - While armed and the list is non-empty, render under the button `<p className="dossier-small dossier-note">` with "Another agent also changed files in this room; Undo will revert those too." and a `<ul className="files">` of the paths, capped at 5 with "and N more"
    - Keep the 4-second disarm timer. Render nothing when the list is empty or missing. Reuse `dossier-note` and `files`, no new tokens
    - _Bug_Condition: isBugCondition(input) where sharedRoom AND undoConfirmShowsNoWarning_
    - _Expected_Behavior: the confirm shows the warning and the file list_
    - _Preservation: lone-session confirm unchanged_
    - _Requirements: 2.4, 3.6_

  - [x] 3.5 Add the case-only rename case to `tests/rollback.test.ts`
    - Add ONE case: in a temp folder, take a baseline with `readme.md`, rename it to `README.md` (and change nothing else), run Undo, and assert the original name and bytes are back and the file was not deleted
    - Run only `tests/rollback.test.ts`. Do not run `npm test` or `npm run typecheck`
    - Do not add any other test, and do not change the existing cases
    - _Requirements: 2.1, 2.2, 3.7_

  - [x] 3.6 Allow the new case in `.kiro/steering/testing.md`
    - Append one sentence to the `tests/rollback.test.ts` row: "A case-only rename (`readme.md` to `README.md`) is restored under its original name and never deleted."
    - _Requirements: 3.7_

  - [ ]* 3.7 Verify bug condition exploration test now passes
    - **Property 1: Expected Behavior** - Case-only rename, failed lstat and shared room
    - Satisfied by the case from task 3.5
    - _Requirements: 2.1, 2.2, 2.3, 2.4_

  - [ ]* 3.8 Verify preservation tests still pass
    - **Property 2: Preservation** - Created, no-bytes, link and exact-case behavior
    - The existing `tests/rollback.test.ts` cases are the preservation check
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_

- [x] 4. Checkpoint - Build, test and commit
  - [x] 4.1 Run `npm run build` and fix any error once
  - [x] 4.2 Run `npm test` and fix any failure once. If it fails again, stop and report the first 10 lines of output
  - [x] 4.3 Commit with the message "fix(undo): case-only renames never delete the original (bugfix spec)", staging the changed source and test files, `.kiro/steering/testing.md` and the `.kiro/specs/undo-case-rename/` folder by name
