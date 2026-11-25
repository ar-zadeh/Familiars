// The user's own to-do list: tasks with subtasks, ticked off like Kiro's tasks.md. Pure functions over
// a list of tasks, so the studio core and the webview share one set of rules. Every function returns
// a new list and leaves its input alone. A function that is given an id that is not in the list, or
// a change that makes no sense, returns undefined.
// Plain TypeScript: no vscode, no DOM, no node: imports.

import { parseTasks } from './specModel';

export type TodoStatus = 'to-do' | 'in-progress' | 'done';

export interface TodoItem {
  id: string;
  title: string;
  status: TodoStatus;
  /** An optional item never blocks its parent from ticking. */
  optional: boolean;
  notes: string;
  /** When the item was last ticked done, in milliseconds since the epoch. Unset while it is open. */
  doneAt?: number;
}

/** A top-level task. Two levels are enough: a task and its subtasks. */
export interface TodoTask extends TodoItem {
  subtasks: TodoItem[];
}

export const TODO_TITLE_MAX = 200;
export const TODO_NOTES_MAX = 1000;
/** Tasks and subtasks together. */
export const TODO_ITEM_MAX = 300;
export const TODO_IMPORT_MAX = 60_000;

const STATUSES: readonly TodoStatus[] = ['to-do', 'in-progress', 'done'];

/** A title is one line: control characters and runs of white space become single spaces. */
export function cleanTitle(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, TODO_TITLE_MAX);
}

/** Notes keep their line breaks. Other control characters go. */
export function cleanNotes(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .trim()
    .slice(0, TODO_NOTES_MAX);
}

function cloneTasks(tasks: readonly TodoTask[]): TodoTask[] {
  return tasks.map((task) => ({ ...task, subtasks: task.subtasks.map((sub) => ({ ...sub })) }));
}

export function itemCount(tasks: readonly TodoTask[]): number {
  return tasks.reduce((sum, task) => sum + 1 + task.subtasks.length, 0);
}

export interface TodoFound {
  /** The task itself, or the parent task of a subtask. */
  task: TodoTask;
  item: TodoItem;
  /** True when `item` is a subtask. */
  isSub: boolean;
}

export function findTodo(tasks: readonly TodoTask[], id: unknown): TodoFound | undefined {
  for (const task of tasks) {
    if (task.id === id) return { task, item: task, isSub: false };
    const sub = task.subtasks.find((candidate) => candidate.id === id);
    if (sub !== undefined) return { task, item: sub, isSub: true };
  }
  return undefined;
}

function markDone(item: TodoItem, now: number): void {
  if (item.status !== 'done' || item.doneAt === undefined) item.doneAt = now;
  item.status = 'done';
}

function setOpen(item: TodoItem, status: Exclude<TodoStatus, 'done'>): void {
  item.status = status;
  delete item.doneAt;
}

/**
 * A parent follows its required subtasks: it ticks itself once all of them are done, and goes back
 * to open when one is reopened. A task with no required subtask is left as the user set it.
 * Changes the task in place, so call it on a copy.
 */
function reconcile(task: TodoTask, now: number): void {
  const required = task.subtasks.filter((sub) => !sub.optional);
  if (required.length === 0) return;
  if (required.every((sub) => sub.status === 'done')) {
    if (task.status !== 'done') markDone(task, now);
  } else if (task.status === 'done') {
    setOpen(task, 'to-do');
  }
}

/** How many subtasks of a task are done, and how many it has. */
export function subProgress(task: TodoTask): { done: number; total: number } {
  return { done: task.subtasks.filter((sub) => sub.status === 'done').length, total: task.subtasks.length };
}

/**
 * The progress the header shows. A task with subtasks counts through its subtasks, and one without
 * counts for itself, so a task and its subtasks are never counted twice.
 */
export function progressOf(tasks: readonly TodoTask[]): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const task of tasks) {
    const leaves: readonly TodoItem[] = task.subtasks.length > 0 ? task.subtasks : [task];
    total += leaves.length;
    done += leaves.filter((leaf) => leaf.status === 'done').length;
  }
  return { done, total };
}

/** Top-level tasks that are not done yet. It is the count on the top bar, and the scroll's candle burns while it is above 0. */
export function openCount(tasks: readonly TodoTask[]): number {
  return tasks.filter((task) => task.status !== 'done').length;
}

/** The items counted by progressOf that were ticked on the same local day as `now`. */
export function doneToday(tasks: readonly TodoTask[], now: number): number {
  const today = new Date(now).toDateString();
  let count = 0;
  for (const task of tasks) {
    const leaves: readonly TodoItem[] = task.subtasks.length > 0 ? task.subtasks : [task];
    for (const leaf of leaves) {
      if (leaf.status === 'done' && leaf.doneAt !== undefined && new Date(leaf.doneAt).toDateString() === today) count += 1;
    }
  }
  return count;
}

/** "1" for the first task and "1.2" for its second subtask. */
export function todoNumber(tasks: readonly TodoTask[], id: string): string | undefined {
  for (let i = 0; i < tasks.length; i += 1) {
    if (tasks[i].id === id) return String(i + 1);
    const j = tasks[i].subtasks.findIndex((sub) => sub.id === id);
    if (j >= 0) return `${i + 1}.${j + 1}`;
  }
  return undefined;
}

/** The item's own fields, without the subtasks a task carries. */
function plain(item: TodoItem): TodoItem {
  const out: TodoItem = { id: item.id, title: item.title, status: item.status, optional: item.optional, notes: item.notes };
  if (item.doneAt !== undefined) out.doneAt = item.doneAt;
  return out;
}

function blank(id: string, title: string): TodoItem {
  return { id, title, status: 'to-do', optional: false, notes: '' };
}

/**
 * Adds an item. With `parentId` it becomes a subtask of that task, and without it a task. It goes
 * after the sibling `afterId` when that is given, and at the end otherwise. An empty title adds nothing.
 */
export function addTodo(
  tasks: readonly TodoTask[],
  newId: () => string,
  request: { title: unknown; parentId?: unknown; afterId?: unknown },
  now: number,
): TodoTask[] | undefined {
  const title = cleanTitle(request.title);
  if (title === '' || itemCount(tasks) >= TODO_ITEM_MAX) return undefined;
  const next = cloneTasks(tasks);
  if (typeof request.parentId === 'string') {
    const parent = next.find((task) => task.id === request.parentId);
    if (parent === undefined) return undefined;
    const at = parent.subtasks.findIndex((sub) => sub.id === request.afterId);
    parent.subtasks.splice(at >= 0 ? at + 1 : parent.subtasks.length, 0, blank(newId(), title));
    reconcile(parent, now);
    return next;
  }
  const at = next.findIndex((task) => task.id === request.afterId);
  next.splice(at >= 0 ? at + 1 : next.length, 0, { ...blank(newId(), title), subtasks: [] });
  return next;
}

export interface TodoPatch {
  title?: unknown;
  notes?: unknown;
  optional?: unknown;
}

/** Changes the title, the notes or the optional flag of one item. An empty title is refused. */
export function editTodo(tasks: readonly TodoTask[], id: unknown, patch: TodoPatch, now: number): TodoTask[] | undefined {
  const next = cloneTasks(tasks);
  const found = findTodo(next, id);
  if (found === undefined) return undefined;
  if (patch.title !== undefined) {
    const title = cleanTitle(patch.title);
    if (title === '') return undefined;
    found.item.title = title;
  }
  if (patch.notes !== undefined) found.item.notes = cleanNotes(patch.notes);
  if (typeof patch.optional === 'boolean') found.item.optional = patch.optional;
  if (found.isSub) reconcile(found.task, now);
  return next;
}

/**
 * Sets the status of one item. Ticking a task ticks its required subtasks, and reopening a done
 * task reopens them. Changing a subtask lets its parent tick or reopen by itself.
 */
export function setTodoStatus(tasks: readonly TodoTask[], id: unknown, status: unknown, now: number): TodoTask[] | undefined {
  if (!STATUSES.includes(status as TodoStatus)) return undefined;
  const next = cloneTasks(tasks);
  const found = findTodo(next, id);
  if (found === undefined) return undefined;
  const { task, item } = found;
  const was = item.status;
  if (status === 'done') {
    markDone(item, now);
  } else {
    setOpen(item, status as Exclude<TodoStatus, 'done'>);
  }
  if (found.isSub) {
    reconcile(task, now);
  } else if (status === 'done') {
    for (const sub of task.subtasks) {
      if (!sub.optional && sub.status !== 'done') markDone(sub, now);
    }
  } else if (was === 'done') {
    for (const sub of task.subtasks) {
      if (!sub.optional && sub.status === 'done') setOpen(sub, 'to-do');
    }
  }
  return next;
}

/** Removes an item. A task takes its subtasks with it. */
export function removeTodo(tasks: readonly TodoTask[], id: unknown, now: number): TodoTask[] | undefined {
  const next = cloneTasks(tasks);
  const found = findTodo(next, id);
  if (found === undefined) return undefined;
  if (found.isSub) {
    found.task.subtasks = found.task.subtasks.filter((sub) => sub.id !== id);
    reconcile(found.task, now);
    return next;
  }
  return next.filter((task) => task.id !== id);
}

/** Moves an item to a place among its own siblings. The index is clamped to the list. */
export function moveTodo(tasks: readonly TodoTask[], id: unknown, toIndex: unknown): TodoTask[] | undefined {
  if (typeof toIndex !== 'number' || !Number.isFinite(toIndex)) return undefined;
  const next = cloneTasks(tasks);
  const found = findTodo(next, id);
  if (found === undefined) return undefined;
  const list: TodoItem[] = found.isSub ? found.task.subtasks : next;
  const from = list.findIndex((candidate) => candidate.id === id);
  const [moved] = list.splice(from, 1);
  list.splice(Math.max(0, Math.min(list.length, Math.trunc(toIndex))), 0, moved);
  return next;
}

/**
 * Tab and Shift+Tab. Indenting turns a task that has no subtasks into the last subtask of the task
 * above it. Outdenting turns a subtask into a task right after its parent.
 */
export function indentTodo(tasks: readonly TodoTask[], id: unknown, indent: boolean, now: number): TodoTask[] | undefined {
  const next = cloneTasks(tasks);
  const found = findTodo(next, id);
  if (found === undefined) return undefined;
  if (indent) {
    const index = next.findIndex((task) => task.id === id);
    if (found.isSub || index <= 0 || next[index].subtasks.length > 0) return undefined;
    const [moved] = next.splice(index, 1);
    next[index - 1].subtasks.push(plain(moved));
    reconcile(next[index - 1], now);
    return next;
  }
  if (!found.isSub) return undefined;
  const parent = found.task;
  const sub = parent.subtasks.find((candidate) => candidate.id === id) as TodoItem;
  parent.subtasks = parent.subtasks.filter((candidate) => candidate.id !== id);
  reconcile(parent, now);
  next.splice(next.indexOf(parent) + 1, 0, { ...plain(sub), subtasks: [] });
  return next;
}

/** Removes the done top-level tasks, with their subtasks. */
export function clearDoneTodos(tasks: readonly TodoTask[]): TodoTask[] {
  return cloneTasks(tasks.filter((task) => task.status !== 'done'));
}

// ---------------------------------------------------------------------------------------------
// Markdown, in the format of Kiro's tasks.md
// ---------------------------------------------------------------------------------------------

const MARK: Record<TodoStatus, string> = { 'to-do': ' ', 'in-progress': '-', done: 'x' };

function markdownLine(item: TodoItem, number: string, indent: string): string[] {
  const lines = [`${indent}- [${MARK[item.status]}]${item.optional ? '*' : ''} ${number} ${item.title}`];
  for (const note of item.notes.split('\n')) {
    if (note.trim() !== '') lines.push(`${indent}  - ${note.trim()}`);
  }
  return lines;
}

/** The list as a tasks.md: `- [ ]`, `- [-]`, `- [x]` and `- [ ]*`, numbered `N.` and `N.M`. */
export function todosToMarkdown(tasks: readonly TodoTask[]): string {
  const out = ['# Implementation Plan', ''];
  tasks.forEach((task, i) => {
    out.push(...markdownLine(task, `${i + 1}.`, ''));
    task.subtasks.forEach((sub, j) => out.push(...markdownLine(sub, `${i + 1}.${j + 1}`, '  ')));
    out.push('');
  });
  return out.join('\n').replace(/\n+$/, '') + '\n';
}

/**
 * Reads a tasks.md with the parser that reads the specs, so it is as forgiving: any numbering or
 * none, `~` for a queued task, fenced code ignored. A task nested deeper than a subtask joins the
 * subtasks of its top-level ancestor. Items beyond the size limit are dropped.
 */
export function parseTodoMarkdown(text: string, newId: () => string, now: number): TodoTask[] {
  const parsed = parseTasks(text.slice(0, TODO_IMPORT_MAX), []);
  const result: TodoTask[] = [];
  const taskOf = new Map<number, TodoTask>();
  let count = 0;
  parsed.forEach((entry, index) => {
    const title = cleanTitle(entry.title);
    if (title === '' || count >= TODO_ITEM_MAX) return;
    const item: TodoItem = { id: newId(), title, status: entry.status, optional: entry.optional, notes: cleanNotes(entry.details.join('\n')) };
    if (item.status === 'done') item.doneAt = now;
    let root = index;
    while (parsed[root].parentIndex !== undefined) root = parsed[root].parentIndex as number;
    const rootTask = taskOf.get(root);
    if (root === index || rootTask === undefined) {
      const task: TodoTask = { ...item, subtasks: [] };
      result.push(task);
      taskOf.set(index, task);
    } else {
      rootTask.subtasks.push(item);
    }
    count += 1;
  });
  for (const task of result) reconcile(task, now);
  return result;
}

// ---------------------------------------------------------------------------------------------
// Giving a task to a familiar
// ---------------------------------------------------------------------------------------------

/** The title and the instructions a note gets for a task: the title, and its open subtasks as bullets. */
export function todoNote(task: TodoItem, subtasks: readonly TodoItem[] = []): { title: string; prompt: string } {
  const lines = [task.title];
  if (task.notes.trim() !== '') lines.push('', task.notes.trim());
  const open = subtasks.filter((sub) => sub.status !== 'done');
  if (open.length > 0) lines.push('', ...open.map((sub) => `- ${sub.title}${sub.optional ? ' (optional)' : ''}`));
  return { title: task.title.slice(0, 80), prompt: lines.join('\n') };
}

// ---------------------------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One saved item merged over the defaults, field by field. A bad field takes its default. */
function hydrateItem(raw: unknown, newId: () => string, used: Set<string>): TodoItem | undefined {
  if (!isRecord(raw)) return undefined;
  const title = cleanTitle(raw.title);
  if (title === '') return undefined;
  const saved = typeof raw.id === 'string' && SAVED_ID.test(raw.id) && !used.has(raw.id) ? raw.id : undefined;
  const id = saved ?? newId();
  used.add(id);
  const item: TodoItem = {
    id,
    title,
    status: STATUSES.includes(raw.status as TodoStatus) ? (raw.status as TodoStatus) : 'to-do',
    optional: raw.optional === true,
    notes: cleanNotes(raw.notes),
  };
  if (item.status === 'done') item.doneAt = typeof raw.doneAt === 'number' && Number.isFinite(raw.doneAt) ? raw.doneAt : 0;
  return item;
}

const SAVED_ID = /^todo-\d{1,9}$/;

/**
 * Reads the saved list. Undefined when nothing usable was saved, so the caller can start a
 * new list. `nextId` is the number the next new item gets.
 */
export function hydrateTodos(raw: unknown): { tasks: TodoTask[]; nextId: number } | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.tasks)) return undefined;
  let counter = typeof raw.nextId === 'number' && Number.isInteger(raw.nextId) && raw.nextId > 0 ? raw.nextId : 1;
  // Every saved id counts, so a new id never takes the number of one that a later item holds.
  const savedIds = new Set<string>();
  for (const entry of raw.tasks) {
    const subs = isRecord(entry) && Array.isArray(entry.subtasks) ? entry.subtasks : [];
    for (const one of [entry, ...subs]) {
      if (isRecord(one) && typeof one.id === 'string' && SAVED_ID.test(one.id)) {
        savedIds.add(one.id);
        counter = Math.max(counter, Number(one.id.slice(5)) + 1);
      }
    }
  }
  const used = new Set<string>();
  const newId = (): string => {
    while (used.has(`todo-${counter}`) || savedIds.has(`todo-${counter}`)) counter += 1;
    const id = `todo-${counter}`;
    counter += 1;
    return id;
  };
  const tasks: TodoTask[] = [];
  let count = 0;
  for (const entry of raw.tasks) {
    if (count >= TODO_ITEM_MAX) break;
    const item = hydrateItem(entry, newId, used);
    if (item === undefined) continue;
    count += 1;
    const subtasks: TodoItem[] = [];
    const rawSubs = isRecord(entry) && Array.isArray(entry.subtasks) ? entry.subtasks : [];
    for (const rawSub of rawSubs) {
      if (count >= TODO_ITEM_MAX) break;
      const sub = hydrateItem(rawSub, newId, used);
      if (sub !== undefined) {
        subtasks.push(sub);
        count += 1;
      }
    }
    tasks.push({ ...item, subtasks });
  }
  return { tasks, nextId: counter };
}
/** The short list the browser preview and the pages demo start with. */
export function sampleTodos(newId: () => string, now: number): TodoTask[] {
  const item = (title: string, status: TodoStatus, optional = false, notes = ''): TodoItem => {
    const made: TodoItem = { id: newId(), title, status, optional, notes };
    if (status === 'done') made.doneAt = now;
    return made;
  };
  return [
    {
      ...item('Record the demo video', 'to-do', false, 'Keep it under three minutes.'),
      subtasks: [
        item('Write a short script', 'done'),
        item('Capture the walk through the house', 'in-progress'),
        item('Add the closing card', 'to-do'),
      ],
    },
    { ...item('Write the README', 'done'), subtasks: [] },
    { ...item('Try a crew run', 'to-do', true), subtasks: [] },
  ];
}
