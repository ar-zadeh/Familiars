// What the review and undo feature shares between the studio core and the hosts: the shape of a
// changed file, of a session's review, and the host side that reads files. Plain TypeScript:
// no vscode, no DOM, no node: imports.

export type ChangeKind = 'created' | 'modified' | 'deleted';

/** One file a session changed, as the dossier shows it. */
export interface ChangedFile {
  /** Relative to the workspace root, with '/' separators. */
  path: string;
  kind: ChangeKind;
  added: number;
  removed: number;
  /** True when the counts are real. A modified file with no stored original has none. */
  counted: boolean;
  /** Binary files count no lines. */
  binary: boolean;
  /** True when Undo can put this file back: its bytes are stored, or the session created it. */
  restorable: boolean;
  /** Set after Undo: true when the file was put back or removed. */
  undone?: boolean;
  /** Set after Undo for a file that stayed as it was: why. */
  reason?: string;
  /** For a case-only rename: the name the file had at the baseline. Undo renames it back. */
  renamedFrom?: string;
}

/** A session's changes, as collected when it finished. */
export interface ReviewInfo {
  /** True while the host reads the files. */
  collecting: boolean;
  files: ChangedFile[];
  /** True when Undo has something it may do. */
  undoable: boolean;
  /** Why Undo is limited or missing. Empty when nothing needs saying. */
  undoNote: string;
  undone: boolean;
  /** Files of this session that another session of the same room also changed. Set in snapshots. */
  otherChanged?: string[];
}

/** What a host reports for one finished session. */
export interface ReviewCollected {
  files: ChangedFile[];
  undoable: boolean;
  undoNote: string;
}

/** What Undo did. Every path of the files it was given is in exactly one list. */
export interface UndoReport {
  restored: string[];
  removed: string[];
  failed: Array<{ path: string; reason: string }>;
}

/** Where a session works, so the host can tell which files are in its room. */
export interface ReviewScope {
  /**
   * The folder that paths are relative to, for a room outside the workspace. Left out for a room
   * in the workspace, whose paths are relative to the workspace root.
   */
  root?: string;
  /** The room's folder inside \oot\ or the workspace. Empty for the (root) room and for an outside room. */
  folder: string;
  /** For the (root) room: the folder names of the other rooms, which are not in its scope. */
  otherFolders: string[];
}

export interface ReviewBegin {
  sessionId: string;
  scope: ReviewScope;
  /** 'memory' keeps the room's bytes (kiro-cli runs). 'hook' reads the copies the hook bridge saves. */
  source: 'memory' | 'hook';
  /** The hook session id. Set when source is 'hook'. */
  hookSessionId?: string;
}

/** The part of a host that reads and writes real files for review. Never rejects from begin or collect. */
export interface ReviewHost {
  /** Takes the baselines of a session. Resolves when they are taken, also when they could not be. */
  begin(request: ReviewBegin): Promise<void>;
  /**
   * Compares the workspace with the baselines. `touched` are the files the agent reported.
   * `scope` is the room the session ended in, which for a hook session may differ from where it began.
   */
  collect(sessionId: string, touched: string[], scope: ReviewScope): Promise<ReviewCollected>;

  /**
   * Opens the diff of `path`, or of the first file, in the editor column beside the panel. With
   * no files it opens a short summary instead. Returns a line to show in a toast, or ''.
   */
  openDiff(sessionId: string, files: ChangedFile[], path?: string): Promise<string>;
  /** Puts the files back. Never deletes a path that existed at the baseline. */
  undo(sessionId: string, files: ChangedFile[]): Promise<UndoReport>;
  /** Frees what a session holds. */
  release(sessionId: string): void;
}
