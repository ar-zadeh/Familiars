# Bugfix Requirements Document

## Introduction

On Windows and macOS, the review and Undo code compares paths case-sensitively against the baseline. When an agent renames `room/readme.md` to `room/README.md` (a case-only change), the review lists `README.md` as "created" and restorable. Undo then deletes `README.md`, and `readme.md` is not restored. The file is lost for good.

Two related defects widen the same risk. A file whose `lstat` failed while the baseline was taken is treated as "did not exist", so Undo may delete it. Undo is also room-wide, but the dossier gives no warning when another session changed files in the same room since the baseline, so Undo can silently revert that other agent's work.

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN an agent renames a file by changing only the case of its name on win32 or darwin (for example `room/readme.md` to `room/README.md`) THEN the system reports `room/README.md` as "created" and restorable, because the baseline lookup `existedAt` compares paths case-sensitively.

1.2 WHEN Undo runs on a file reported as "created" that is really a case-only rename on win32 or darwin THEN the system deletes `room/README.md`, does not restore `room/readme.md`, and the file's contents are lost.

1.3 WHEN `lstat` of a file failed while the baseline was taken THEN the system leaves it out of the baseline paths and treats it as "did not exist", so a later change to it is reported as "created" and Undo may delete it.

1.4 WHEN another session (another agent or a hook chat) also changed files in the same room since this session's baseline, and the user opens the Undo confirm in the dossier THEN the system shows no warning and Undo reverts those other changes without telling the user.

### Expected Behavior (Correct)

2.1 WHEN an agent renames a file by changing only the case of its name on win32 or darwin THEN the system SHALL look the path up in the baseline case-insensitively, SHALL NOT classify it as "created", and SHALL show it as "modified" (or renamed).

2.2 WHEN Undo runs on a case-only rename on win32 or darwin THEN the system SHALL restore the original bytes under the original name if they were stored, and otherwise SHALL leave the file in place and report it as not undoable. A path whose lower-cased form existed at the baseline SHALL never be deleted by Undo.

2.3 WHEN `lstat` of a file failed while the baseline was taken THEN the system SHALL record that path as "unknown", not as "did not exist", so it is never classified "created" and Undo never deletes it.

2.4 WHEN another session also changed files in the same room since this session's baseline, and the user opens the Undo confirm in the dossier THEN the system SHALL show the warning "Another agent also changed files in this room; Undo will revert those too." and SHALL list those files.

### Unchanged Behavior (Regression Prevention)

3.1 WHEN a file did not exist at the baseline (by a case-insensitive check on win32 and darwin, an exact check elsewhere) and the session created it THEN the system SHALL CONTINUE TO report it as "created" and let Undo remove it.

3.2 WHEN Undo has no stored bytes for a file THEN the system SHALL CONTINUE TO leave that file untouched and report it as not undone.

3.3 WHEN a path goes through a link, is outside the workspace root, or is not a plain file THEN the system SHALL CONTINUE TO refuse to undo it and report why.

3.4 WHEN Undo restores a deleted file THEN the system SHALL CONTINUE TO write it with the `wx` flag, so it never overwrites a file that has come back.

3.5 WHEN Undo writes a file THEN the system SHALL CONTINUE TO read it back, compare it with the stored bytes, and report every failure.

3.6 WHEN a session is the only one that changed files in its room THEN the system SHALL CONTINUE TO show the Undo confirm without the other-agent warning.

3.7 WHEN the modified, created, deleted, oversized and Latin-1 cases in `tests/rollback.test.ts` run THEN the system SHALL CONTINUE TO pass them unchanged.
