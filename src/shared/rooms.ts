// Rooms come from the top-level folders of the workspace: which folders count, how many fit
// around the atrium, their themes, how a name is cleaned, and how a room moves between slots.
// Plain TypeScript: no vscode, no DOM, no node: imports.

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
 * the only room.
 */
export function buildRooms(rootName: string, folders: readonly string[]): Room[] {
  const kept = folders
    .filter((folder) => !folder.startsWith('.'))
    .filter((folder) => !(SKIPPED as readonly string[]).includes(folder))
    .slice(0, MAX_ROOMS);

  const rooms: Room[] = kept.map((folder, index) => ({
    id: `folder:${folder}`,
    name: folder,
    folder,
    slot: index as Slot,
    theme: themeOf(folder),
    isRoot: false,
  }));

  if (rooms.length < MAX_ROOMS) {
    rooms.push({
      id: ROOT_ROOM_ID,
      name: ROOT_ROOM_NAME,
      folder: rootName,
      slot: rooms.length as Slot,
      theme: themeOf(rootName),
      isRoot: true,
    });
  }

  return rooms;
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
 * The room that owns a workspace-relative path with `/` separators. A folder room matches when
 * the path equals its folder or starts with `folder/`, compared case-insensitively. The longest
 * matching folder wins. With no folder match, the (root) room is returned, or `undefined` when
 * there is none.
 */
export function roomForPath(rooms: readonly Room[], relPath: string): Room | undefined {
  const target = relPath.toLowerCase();
  let best: Room | undefined;
  let bestLength = -1;
  for (const room of rooms) {
    if (room.isRoot) {
      continue;
    }
    const folder = room.folder.toLowerCase();
    if (target !== folder && !target.startsWith(`${folder}/`)) {
      continue;
    }
    if (folder.length > bestLength) {
      best = room;
      bestLength = folder.length;
    }
  }
  return best ?? rooms.find((room) => room.isRoot);
}
