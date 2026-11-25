// Rooms: which workspace folders become rooms by default, how many fit around the atrium, their
// themes, how a name is cleaned, how a room moves between slots, and the path helpers that let a
// room be any folder on disk. Plain TypeScript: no vscode, no DOM, no node: imports, so paths are
// handled as text with '/' separators.

import type { Room, Slot, Theme } from './types';

/** Folder names that never become rooms. */
export const SKIPPED = [
  'node_modules',
  'dist',
  'dist-tests',
  'out',
  'build',
  'coverage',
  '.venv',
  'venv',
] as const;

const MAX_ROOMS = 4;
const ROOT_ROOM_NAME = '(root)';
const ROOT_ROOM_ID = 'root';

/** Characters that cannot appear in a folder name on Windows, macOS or Linux. */
const ILLEGAL_NAME_CHARS = /[<>:"/\\|?*]/g;
// Control characters U+0000 to U+001F and U+007F.
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

/** Theme words in the order they are checked. */
const THEME_ORDER: ReadonlyArray<readonly [Theme, string]> = [
  ['docs', 'docs'],
  ['tests', 'tests'],
  ['frontend', 'frontend'],
  ['backend', 'backend'],
];

/**
 * Builds the rooms for a workspace. Folders starting with a dot and the names in SKIPPED are
 * dropped. The first four remaining folders become rooms in slot order. When fewer than four
 * remain, the workspace root is added as a "(root)" room. With no folders left, the root is
 * the only room. With no workspace open (an empty `rootPath`) there are no rooms.
 */
export function buildRooms(rootName: string, rootPath: string, folders: readonly string[]): Room[] {
  if (rootPath === '') {
    return [];
  }
  const kept = folders
    .filter((folder) => !folder.startsWith('.'))
    .filter((folder) => !(SKIPPED as readonly string[]).includes(folder))
    .slice(0, MAX_ROOMS);

  const rooms: Room[] = kept.map((folder, index) => roomFor(rootName, rootPath, joinPath(rootPath, folder), index as Slot));

  if (rooms.length < MAX_ROOMS) {
    rooms.push(roomFor(rootName, rootPath, rootPath, rooms.length as Slot));
  }

  return rooms;
}

// ---- Paths as text ---------------------------------------------------------------------------

/** True for `C:/x`, `C:\x` and `\\server\share` style paths. */
export function isWindowsPath(path: string): boolean {
  return /^[A-Za-z]:([\\/]|$)/.test(path) || /^[\\/]{2}[^\\/]/.test(path);
}

/** True for a path that starts at a drive, a share or `/`. A relative path is not absolute. */
export function isAbsolutePath(path: string): boolean {
  return typeof path === 'string' && !path.includes('\0') && (isWindowsPath(path) || path.startsWith('/'));
}

/** Separators become `/`, repeated separators collapse (a leading `//` stays), and a trailing `/` goes unless the path is a root. */
export function normalizePath(path: string): string {
  const unc = /^[\\/]{2}[^\\/]/.test(path);
  let out = path.replace(/[\\/]+/g, '/');
  if (unc) {
    out = `/${out}`;
  }
  const rootLength = /^[A-Za-z]:\//.test(out) ? 3 : out.startsWith('/') && !unc ? 1 : 0;
  while (out.length > Math.max(rootLength, 1) && out.endsWith('/')) {
    out = out.slice(0, -1);
  }
  return out;
}

/** A key for comparing two paths: normalised, and lower-cased for Windows paths. */
export function pathKey(path: string): string {
  const normal = normalizePath(path);
  return isWindowsPath(path) ? normal.toLowerCase() : normal;
}

/** Joins a folder and one more segment with `/`. */
export function joinPath(folder: string, name: string): string {
  const base = normalizePath(folder);
  return base.endsWith('/') ? `${base}${name}` : `${base}/${name}`;
}

/** The last segment of a path. A drive or filesystem root gives the path itself. */
export function baseName(path: string): string {
  const normal = normalizePath(path);
  const last = normal.slice(normal.lastIndexOf('/') + 1);
  return last === '' ? normal : last;
}

/** The folder that holds `path`, or `path` itself at a root. */
export function parentPath(path: string): string {
  const normal = normalizePath(path);
  const cut = normal.lastIndexOf('/');
  if (cut <= 0) {
    return normal;
  }
  const parent = normal.slice(0, cut);
  return /^[A-Za-z]:$/.test(parent) ? `${parent}/` : parent;
}

/** True when `child` is `parent` or lies below it. */
export function isInsidePath(parent: string, child: string): boolean {
  const base = pathKey(parent);
  const target = pathKey(child);
  return target === base || target.startsWith(base.endsWith('/') ? base : `${base}/`);
}

/** The part of `child` below `parent`, with the spelling of `child`. '' when they are the same folder. */
export function relativePath(parent: string, child: string): string {
  const normal = normalizePath(child);
  const base = normalizePath(parent);
  if (pathKey(child) === pathKey(parent)) {
    return '';
  }
  return normal.slice(base.endsWith('/') ? base.length : base.length + 1);
}

/**
 * Builds the room for an absolute folder. The workspace root is the (root) room, a folder inside
 * the workspace is named by its relative path as before, and any other folder is an outside room.
 */
export function roomFor(rootName: string, rootPath: string, folderPath: string, slot: Slot): Room {
  const path = normalizePath(folderPath);
  if (rootPath !== '' && pathKey(path) === pathKey(rootPath)) {
    return {
      id: ROOT_ROOM_ID,
      name: ROOT_ROOM_NAME,
      folder: rootName,
      path,
      slot,
      theme: themeOf(rootName),
      isRoot: true,
      external: false,
      missing: false,
    };
  }
  const name = baseName(path);
  if (rootPath !== '' && isInsidePath(rootPath, path)) {
    const folder = relativePath(rootPath, path);
    return { id: `folder:${folder}`, name, folder, path, slot, theme: themeOf(name), isRoot: false, external: false, missing: false };
  }
  return { id: `dir:${pathKey(path)}`, name, folder: path, path, slot, theme: themeOf(name), isRoot: false, external: true, missing: false };
}

// ---- Choosing and moving rooms ---------------------------------------------------------------

/**
 * The room that owns an absolute path. A folder room matches when the path is its folder or
 * lies below it, and the longest matching folder wins. With no match, the (root) room is
 * returned, or `undefined` when there is none.
 */
export function roomForAbsolute(rooms: readonly Room[], absolute: string): Room | undefined {
  let best: Room | undefined;
  let bestLength = -1;
  for (const room of rooms) {
    if (room.isRoot || !isInsidePath(room.path, absolute)) {
      continue;
    }
    const length = pathKey(room.path).length;
    if (length > bestLength) {
      best = room;
      bestLength = length;
    }
  }
  return best ?? rooms.find((room) => room.isRoot);
}

/** The room whose folder is exactly `path`, or undefined. */
export function roomAtPath(rooms: readonly Room[], path: string): Room | undefined {
  const key = pathKey(path);
  return rooms.find((room) => pathKey(room.path) === key);
}

/**
 * Moves a room to a slot. The room that held that slot takes the moved room's old slot, so
 * every room keeps exactly one slot. An unknown room id leaves the rooms unchanged. Returns a
 * new array and does not change the input.
 */
export function pinRoom(rooms: readonly Room[], roomId: string, slot: Slot): Room[] {
  const moving = rooms.find((room) => room.id === roomId);
  if (!moving || moving.slot === slot) {
    return rooms.map((room) => ({ ...room }));
  }
  const from = moving.slot;
  return rooms.map((room) => {
    if (room.id === moving.id) {
      return { ...room, slot };
    }
    if (room.slot === slot) {
      return { ...room, slot: from };
    }
    return { ...room };
  });
}

/**
 * The theme of a folder name: the first of docs, tests, frontend and backend found as a whole
 * word, compared case-insensitively. Words are the runs of letters between other characters,
 * so `api-docs` has the word `docs`. Anything else is general.
 */
export function themeOf(name: string): Theme {
  const words = new Set(name.toLowerCase().split(/[^\p{L}]+/u));
  for (const [theme, word] of THEME_ORDER) {
    if (words.has(word)) {
      return theme;
    }
  }
  return 'general';
}

/**
 * Cleans a name typed for a new room folder. Removes illegal file name characters and control
 * characters, trims whitespace, and removes leading dots. An empty result means the name is
 * not usable.
 */
export function cleanRoomName(raw: string): string {
  return raw
    .replace(ILLEGAL_NAME_CHARS, '')
    .replace(CONTROL_CHARS, '')
    .trim()
    .replace(/^\.+/, '')
    .trim();
}
