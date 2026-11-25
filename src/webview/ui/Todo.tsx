// The To-do scroll: the user's own list of tasks and subtasks, ticked off like Kiro's tasks.md.
// It reads the list from the snapshot and sends typed todo: messages for every change, so the host
// saves each one. What lives here is only what is on screen: the filter, the open menus and the
// text being typed.

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from 'react';
import { playSound } from '../audio/sounds';
import { send } from '../bridge';
import {
  cleanTitle,
  itemCount,
  parseTodoMarkdown,
  progressOf,
  subProgress,
  todoNote,
  todosToMarkdown,
  type TodoItem,
  type TodoStatus,
  type TodoTask,
} from '../../shared/todo';
import type { Room, Snapshot } from '../../shared/types';
import { copyText } from './ErrorBoundary';
import { CloseIcon, DotsIcon } from './glyphs';
import { useFocusTrap } from './hooks';
import type { BoardPrefill } from './TaskBoard';

type Filter = 'all' | 'open' | 'done';

const FILTERS: ReadonlyArray<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open' },
  { id: 'done', label: 'Done' },
];

const STATUS_WORD: Record<TodoStatus, string> = { 'to-do': 'to do', 'in-progress': 'in progress', done: 'done' };
const STATUS_MARK: Record<TodoStatus, string> = { 'to-do': '[ ]', 'in-progress': '[-]', done: '[x]' };

/** Esc closes the thing on top before it reaches the layer stack. Capture phase, so this runs first. */
function useEscape(active: boolean, handler: () => void): void {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      event.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active]);
}

// ---------------------------------------------------------------------------------------------
// Shared context: what every row needs from the panel
// ---------------------------------------------------------------------------------------------

interface DragInfo {
  id: string;
  /** The task that holds the dragged subtask, or undefined for a task. Items move only among their own siblings. */
  parentId: string | undefined;
}

interface DropMark {
  id: string;
  pos: 'before' | 'after';
}

interface PanelContext {
  /** Dragging and Alt+arrows reorder the whole list, so they wait for the filter All. */
  canReorder: boolean;
  rooms: Room[];
  /** Item id -> names of the rooms whose boards hold a note that came from it. */
  onBoards: Map<string, string[]>;
  give(item: TodoItem, owner: TodoTask, roomId: string): void;
  /** Gives focus back to a row after a keyboard move has re-ordered the DOM. */
  focusAfter(id: string): void;
  drag: MutableRefObject<DragInfo | null>;
  dropMark: DropMark | null;
  setDropMark: Dispatch<SetStateAction<DropMark | null>>;
  /** Moves text typed in a subtask line to the main line, as a task. */
  outdentDraft(text: string): void;
}

const Panel = createContext<PanelContext | null>(null);

function usePanel(): PanelContext {
  const value = useContext(Panel);
  if (value === null) throw new Error('Todo rows live inside the To-do panel.');
  return value;
}

// ---------------------------------------------------------------------------------------------
// A small menu that floats over everything, for the status, the row's actions and the room picker
// ---------------------------------------------------------------------------------------------

type MenuEntry =
  | { rule: true }
  | { label: string; hint?: string; checked?: boolean; danger?: boolean; disabled?: boolean; onPick: () => void };

function PopMenu({ anchor, heading, entries, onClose }: { anchor: DOMRect; heading?: string; entries: MenuEntry[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number }>({ left: anchor.left, top: anchor.bottom + 4 });
  useEscape(true, onClose);
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    const { width, height } = node.getBoundingClientRect();
    const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8));
    const below = anchor.bottom + 4;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, anchor.top - height - 4) : below;
    setPlace({ left, top });
    node.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
  }, [anchor]);
  useEffect(() => {
    const onPointer = (event: PointerEvent): void => {
      if (box.current && !box.current.contains(event.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', onPointer, true);
    return () => window.removeEventListener('pointerdown', onPointer, true);
  }, [onClose]);

  const onKey = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)'));
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === 'ArrowDown' ? at + 1 : at - 1;
    items[(next + items.length) % items.length]?.focus();
  };

  return (
    <div className="menu todo-menu" role="menu" ref={box} style={{ left: place.left, top: place.top }} onKeyDown={onKey}>
      {heading ? <p className="section-label menu-label">{heading}</p> : null}
      {entries.map((entry, index) =>
        'rule' in entry ? (
          <hr key={index} className="menu-rule" />
        ) : (
          <button
            key={index}
            type="button"
            role="menuitem"
            className={`menu-item${entry.danger ? ' todo-menu-danger' : ''}`}
            disabled={entry.disabled}
            onClick={() => {
              onClose();
              entry.onPick();
            }}
          >
            <span>
              {entry.checked !== undefined ? <span className="todo-menu-check">{entry.checked ? '\u2713' : ''}</span> : null}
              {entry.label}
            </span>
            {entry.hint ? <span className="menu-item-hint">{entry.hint}</span> : null}
          </button>
        ),
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The line you type on
// ---------------------------------------------------------------------------------------------

interface DraftLineProps {
  placeholder: string;
  text: string;
  setText: (text: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  onSubmit: (title: string) => void;
  /** Tab or Shift+Tab. Returns true when it did something, so the key does not move focus. */
  onTab?: (shift: boolean) => boolean;
  /** Esc with nothing typed. Returns true when it did something, so the key does not close the panel. */
  onEscapeEmpty?: () => boolean;
  /** Backspace with nothing typed. Returns true when it did something. */
  onBackspaceEmpty?: () => boolean;
  onBlurEmpty?: () => void;
  indent: boolean;
  label: string;
}

function DraftLine(props: DraftLineProps) {
  const { text, setText, inputRef } = props;
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      const title = cleanTitle(text);
      if (title !== '') {
        props.onSubmit(title);
        setText('');
      }
    } else if (event.key === 'Tab') {
      if (props.onTab?.(event.shiftKey)) event.preventDefault();
    } else if (event.key === 'Escape') {
      if (text !== '') {
        event.preventDefault();
        event.stopPropagation();
        setText('');
      } else if (props.onEscapeEmpty?.()) {
        event.preventDefault();
        event.stopPropagation();
      }
    } else if (event.key === 'Backspace' && text === '') {
      if (props.onBackspaceEmpty?.()) event.preventDefault();
    }
  };
  return (
    <div className={`todo-draft${props.indent ? ' todo-draft-sub' : ''}`}>
      <span className="todo-draft-plus" aria-hidden="true">
        +
      </span>
      <input
        ref={inputRef}
        className="todo-draft-input"
        type="text"
        maxLength={200}
        value={text}
        placeholder={props.placeholder}
        aria-label={props.label}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => {
          if (text.trim() === '') props.onBlurEmpty?.();
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Inline editing of a title, and the notes line
// ---------------------------------------------------------------------------------------------

function TitleEdit({
  item,
  canIndent,
  canOutdent,
  onDone,
  onRemove,
}: {
  item: TodoItem;
  canIndent: boolean;
  canOutdent: boolean;
  onDone: () => void;
  onRemove: () => void;
}) {
  const [text, setText] = useState(item.title);
  // Enter, Esc and a click elsewhere all end the edit. Only the first one counts.
  const ended = useRef(false);
  const commit = (): void => {
    if (ended.current) return;
    ended.current = true;
    const title = cleanTitle(text);
    if (title !== '' && title !== item.title) send({ type: 'todo:edit', id: item.id, title });
    onDone();
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      ended.current = true;
      onDone();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      if (event.shiftKey ? !canOutdent : !canIndent) return;
      const title = cleanTitle(text);
      ended.current = true;
      if (title !== '' && title !== item.title) send({ type: 'todo:edit', id: item.id, title });
      send({ type: 'todo:indent', id: item.id, indent: !event.shiftKey });
      onDone();
    } else if ((event.key === 'Backspace' || event.key === 'Delete') && event.currentTarget.value === '') {
      event.preventDefault();
      ended.current = true;
      onRemove();
    }
  };
  return (
    <input
      className="todo-title-input"
      type="text"
      maxLength={200}
      autoFocus
      value={text}
      aria-label="Edit the title"
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={onKeyDown}
      onBlur={commit}
    />
  );
}

function NotesLine({ item, adding, onAddingDone }: { item: TodoItem; adding: boolean; onAddingDone: () => void }) {
  const [editing, setEditing] = useState(adding);
  const [text, setText] = useState(item.notes);
  const ended = useRef(false);
  const finish = (save: boolean): void => {
    if (ended.current) return;
    ended.current = true;
    if (save && text.trim() !== item.notes.trim()) send({ type: 'todo:edit', id: item.id, notes: text });
    setEditing(false);
    onAddingDone();
  };
  if (!editing) {
    return (
      <button
        type="button"
        className="todo-note"
        title="Click to edit the note"
        onClick={() => {
          ended.current = false;
          setText(item.notes);
          setEditing(true);
        }}
      >
        {item.notes}
      </button>
    );
  }
  return (
    <textarea
      className="todo-note-input"
      rows={2}
      maxLength={1000}
      autoFocus
      value={text}
      placeholder="A note for this task"
      aria-label="Notes"
      onChange={(event) => setText(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish(false);
        } else if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          finish(true);
        }
      }}
    />
  );
}

// ---------------------------------------------------------------------------------------------
// One row: a task or a subtask
// ---------------------------------------------------------------------------------------------

interface RowProps {
  item: TodoItem;
  /** The task that holds this item. For a task, the task itself. */
  owner: TodoTask;
  isSub: boolean;
  /** Position among all its siblings, filter or not. */
  index: number;
  siblings: readonly TodoItem[];
  number: string;
  /** Only for tasks: the count of subtasks, and the button that opens a line for a new one. */
  onAddSub?: () => void;
  /** True when the task above can take this task as a subtask. */
  canIndent: boolean;
}

type OpenMenu = { kind: 'status' | 'more' | 'give'; anchor: DOMRect };

function TodoRow({ item, owner, isSub, index, siblings, number, onAddSub, canIndent }: RowProps) {
  const panel = usePanel();
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [noting, setNoting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const progress = isSub ? undefined : subProgress(owner);
  const boards = panel.onBoards.get(item.id);

  const setStatus = (status: TodoStatus): void => {
    if (status === item.status) return;
    if (status === 'done') playSound('paper-slide');
    send({ type: 'todo:status', id: item.id, status });
  };
  const askRemove = (): void => {
    setEditing(false);
    if (!isSub && owner.subtasks.length > 0) {
      setConfirming(true);
    } else {
      send({ type: 'todo:remove', id: item.id });
    }
  };
  const open = (kind: OpenMenu['kind'], target: HTMLElement): void => setMenu({ kind, anchor: target.getBoundingClientRect() });

  const statusEntries: MenuEntry[] = (['to-do', 'in-progress', 'done'] as const).map((status) => ({
    label: `${STATUS_MARK[status]}  ${status === 'to-do' ? 'To do' : status === 'in-progress' ? 'In progress' : 'Done'}`,
    checked: item.status === status,
    onPick: () => setStatus(status),
  }));

  let entries: MenuEntry[] = [];
  let heading: string | undefined;
  if (menu?.kind === 'status') {
    entries = statusEntries;
  } else if (menu?.kind === 'more') {
    entries = [
      ...statusEntries,
      { rule: true },
      { label: 'Optional', hint: 'does not block its parent', checked: item.optional, onPick: () => send({ type: 'todo:edit', id: item.id, optional: !item.optional }) },
      { label: item.notes === '' ? 'Add a note' : 'Edit the note', onPick: () => setNoting(true) },
      { rule: true },
      { label: 'Remove', danger: true, onPick: askRemove },
    ];
  } else if (menu?.kind === 'give') {
    heading = 'Give it to which room?';
    entries =
      panel.rooms.length === 0
        ? [{ label: 'No room is open yet', hint: 'assign a folder to a wing first', disabled: true, onPick: () => undefined }]
        : panel.rooms.map((room) => ({ label: `${room.name}/`, onPick: () => panel.give(item, owner, room.id) }));
  }

  const onRowKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || !panel.canReorder || editing) return;
    event.preventDefault();
    const toIndex = Math.max(0, Math.min(siblings.length - 1, index + (event.key === 'ArrowUp' ? -1 : 1)));
    if (toIndex === index) return;
    panel.focusAfter(item.id);
    send({ type: 'todo:move', id: item.id, toIndex });
  };

  const sameLevel = (): boolean => {
    const dragged = panel.drag.current;
    return dragged !== null && panel.canReorder && dragged.id !== item.id && dragged.parentId === (isSub ? owner.id : undefined);
  };
  const halfOf = (event: DragEvent<HTMLElement>): 'before' | 'after' => {
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientY < box.top + box.height / 2 ? 'before' : 'after';
  };
  const onDragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (!sameLevel()) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    const pos = halfOf(event);
    panel.setDropMark((previous) => (previous?.id === item.id && previous.pos === pos ? previous : { id: item.id, pos }));
  };
  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    const dragged = panel.drag.current;
    if (!sameLevel() || dragged === null) return;
    event.preventDefault();
    event.stopPropagation();
    const from = siblings.findIndex((candidate) => candidate.id === dragged.id);
    let to = index + (halfOf(event) === 'after' ? 1 : 0);
    if (from < to) to -= 1;
    panel.drag.current = null;
    panel.setDropMark(null);
    if (from >= 0 && to !== from) send({ type: 'todo:move', id: dragged.id, toIndex: to });
  };

  const mark = panel.dropMark?.id === item.id ? panel.dropMark.pos : undefined;
  const rowClass = ['todo-row', `todo-row-${item.status}`, item.optional ? 'todo-row-optional' : '', mark ? `todo-row-drop-${mark}` : '']
    .filter(Boolean)
    .join(' ');

  return (
    <div className="todo-item" data-row-id={item.id}>
      <div className={rowClass} onKeyDown={onRowKeyDown} onDragOver={onDragOver} onDrop={onDrop}>
        <span
          className="todo-grip"
          draggable={panel.canReorder}
          title={panel.canReorder ? 'Drag to reorder' : 'Show All to reorder'}
          aria-hidden="true"
          onDragStart={(event) => {
            panel.drag.current = { id: item.id, parentId: isSub ? owner.id : undefined };
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', item.id);
            const row = event.currentTarget.closest('.todo-row');
            if (row) event.dataTransfer.setDragImage(row, 12, 12);
          }}
          onDragEnd={() => {
            panel.drag.current = null;
            panel.setDropMark(null);
          }}
        >
          <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true">
            <circle cx="3" cy="3" r="1.1" />
            <circle cx="7" cy="3" r="1.1" />
            <circle cx="3" cy="7" r="1.1" />
            <circle cx="7" cy="7" r="1.1" />
            <circle cx="3" cy="11" r="1.1" />
            <circle cx="7" cy="11" r="1.1" />
          </svg>
        </span>
        <span className="todo-num">{number}</span>
        <button
          type="button"
          className={`todo-box todo-box-${item.status}${item.optional ? ' todo-box-optional' : ''}`}
          role="checkbox"
          aria-checked={item.status === 'done' ? true : item.status === 'in-progress' ? 'mixed' : false}
          aria-label={`${number} ${item.title}, ${STATUS_WORD[item.status]}${item.optional ? ', optional' : ''}`}
          title="Click to tick. Right-click for in progress."
          onClick={() => setStatus(item.status === 'done' ? 'to-do' : 'done')}
          onContextMenu={(event) => {
            event.preventDefault();
            open('status', event.currentTarget);
          }}
        >
          {item.status === 'done' ? (
            <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
              <path d="M3 7.4l2.6 2.6L11 4.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : item.status === 'in-progress' ? (
            <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
              <path d="M3.4 7h7.2" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          ) : null}
        </button>

        <div className="todo-main">
          {editing ? (
            <TitleEdit
              item={item}
              canIndent={!isSub && canIndent && owner.subtasks.length === 0}
              canOutdent={isSub}
              onDone={() => setEditing(false)}
              onRemove={askRemove}
            />
          ) : (
            <button type="button" className="todo-title" title="Click to edit" onClick={() => setEditing(true)}>
              {item.title}
            </button>
          )}
          {progress !== undefined && progress.total > 0 ? (
            <span className="todo-count" title={`${progress.done} of ${progress.total} subtasks done`}>
              {progress.done}/{progress.total}
            </span>
          ) : null}
          {item.status === 'in-progress' ? <span className="todo-tag todo-tag-live">in progress</span> : null}
          {item.optional ? (
            <button
              type="button"
              className="todo-tag todo-tag-optional"
              title="Optional. Click to make it required."
              onClick={() => send({ type: 'todo:edit', id: item.id, optional: false })}
            >
              optional
            </button>
          ) : null}
          {boards !== undefined ? <span className="todo-tag todo-tag-board">on the board of {boards.join(', ')}</span> : null}
        </div>

        <div className="todo-actions">
          {onAddSub ? (
            <button type="button" className="todo-act" onClick={onAddSub}>
              + subtask
            </button>
          ) : null}
          {item.status !== 'done' ? (
            <button type="button" className="todo-act" onClick={(event) => open('give', event.currentTarget)}>
              Give to a familiar&hellip;
            </button>
          ) : null}
          <button type="button" className="todo-act todo-act-icon" aria-label={`More for ${item.title}`} onClick={(event) => open('more', event.currentTarget)}>
            <DotsIcon />
          </button>
        </div>
      </div>

      {item.notes !== '' || noting ? <NotesLine item={item} adding={noting} onAddingDone={() => setNoting(false)} /> : null}

      {confirming ? (
        <p className="todo-confirm" role="alert">
          Remove &ldquo;{item.title}&rdquo; and its {owner.subtasks.length} {owner.subtasks.length === 1 ? 'subtask' : 'subtasks'}?
          <button type="button" className="button-paper button-paper-deny" onClick={() => send({ type: 'todo:remove', id: item.id })}>
            Remove them
          </button>
          <button type="button" className="button-paper" autoFocus onClick={() => setConfirming(false)}>
            Keep
          </button>
        </p>
      ) : null}

      {menu ? <PopMenu anchor={menu.anchor} heading={heading} entries={entries} onClose={() => setMenu(null)} /> : null}
    </div>
  );
}

/** A task with its subtasks, and the line for a new subtask while it is open. */
function TaskBlock({ task, index, tasks, filter }: { task: TodoTask; index: number; tasks: readonly TodoTask[]; filter: Filter }) {
  const panel = usePanel();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const showSub = (sub: TodoItem): boolean => filter === 'all' || (filter === 'done' ? sub.status === 'done' : sub.status !== 'done');
  const subs = task.subtasks.filter(showSub);

  return (
    <li className="todo-block">
      <TodoRow
        item={task}
        owner={task}
        isSub={false}
        index={index}
        siblings={tasks}
        number={`${index + 1}.`}
        canIndent={index > 0}
        onAddSub={() => {
          setAdding(true);
          window.requestAnimationFrame(() => input.current?.focus());
        }}
      />
      {subs.length > 0 || adding ? (
        <ol className="todo-subs">
          {subs.map((sub) => {
            const at = task.subtasks.indexOf(sub);
            return (
              <li key={sub.id} className="todo-block">
                <TodoRow item={sub} owner={task} isSub index={at} siblings={task.subtasks} number={`${index + 1}.${at + 1}`} canIndent={false} />
              </li>
            );
          })}
          {adding ? (
            <li>
              <DraftLine
                indent
                label={`Add a subtask to ${task.title}`}
                placeholder="Add a subtask"
                text={text}
                setText={setText}
                inputRef={input}
                onSubmit={(title) => send({ type: 'todo:add', title, parentId: task.id, afterId: task.subtasks[task.subtasks.length - 1]?.id })}
                onTab={(shift) => {
                  if (!shift) return false;
                  setAdding(false);
                  panel.outdentDraft(text);
                  return true;
                }}
                onEscapeEmpty={() => {
                  setAdding(false);
                  return true;
                }}
                onBlurEmpty={() => setAdding(false)}
              />
            </li>
          ) : null}
        </ol>
      ) : null}
    </li>
  );
}

// ---------------------------------------------------------------------------------------------
// Import from markdown
// ---------------------------------------------------------------------------------------------

function ImportDialog({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('');
  const [replace, setReplace] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
  useEscape(true, onClose);
  // The same parser the real import uses, so the count here is the count that gets added.
  const found = useMemo(() => {
    let counter = 0;
    return parseTodoMarkdown(text, () => `x-${(counter += 1)}`, 0);
  }, [text]);
  const subs = found.reduce((sum, task) => sum + task.subtasks.length, 0);

  return (
    <div className="todo-overlay" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="dialog todo-import" role="dialog" aria-modal="true" aria-label="Import from markdown" ref={box}>
        <button type="button" className="icon-close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
        <h3 className="dialog-title">Import from markdown</h3>
        <p className="dialog-hint">Paste a tasks.md. Lines such as &ldquo;- [ ] 1. Title&rdquo; and &ldquo;- [x] 1.1 Subtask&rdquo; become to-dos.</p>
        <textarea
          className="input input-mono input-area todo-import-text"
          value={text}
          autoFocus
          spellCheck={false}
          placeholder={'- [ ] 1. Record the demo video\n  - [x] 1.1 Write a script\n- [ ]* 2. Try a crew run'}
          aria-label="tasks.md text"
          onChange={(event) => setText(event.target.value)}
        />
        <p className="todo-import-found" role="status">
          {text.trim() === ''
            ? 'Nothing pasted yet.'
            : found.length === 0
              ? 'No tasks found in that text.'
              : `Found ${found.length} ${found.length === 1 ? 'task' : 'tasks'} and ${subs} ${subs === 1 ? 'subtask' : 'subtasks'}.`}
        </p>
        <label className="todo-import-replace">
          <input type="checkbox" checked={replace} onChange={(event) => setReplace(event.target.checked)} /> Replace my current list
        </label>
        <div className="dialog-actions">
          <button type="button" className="button-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="button-candle"
            disabled={found.length === 0}
            onClick={() => {
              send({ type: 'todo:import', text, replace });
              onClose();
            }}
          >
            {replace ? 'Replace the list' : 'Add to the list'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The panel
// ---------------------------------------------------------------------------------------------

interface TodoProps {
  snapshot: Snapshot;
  onClose: () => void;
  onGive: (roomId: string, prefill: BoardPrefill) => void;
  toast: (text: string) => void;
}

export function Todo({ snapshot, onClose, onGive, toast }: TodoProps) {
  const tasks = snapshot.todos;
  const [filter, setFilter] = useState<Filter>('all');
  const [text, setText] = useState('');
  const [level, setLevel] = useState<0 | 1>(0);
  const [importing, setImporting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [dropMark, setDropMark] = useState<DropMark | null>(null);
  const drag = useRef<DragInfo | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const mainInput = useRef<HTMLInputElement>(null);
  const pendingFocus = useRef<string | null>(null);
  useFocusTrap(box);

  const { done, total } = progressOf(tasks);
  const doneTasks = tasks.filter((task) => task.status === 'done').length;
  const rooms = useMemo(() => snapshot.rooms.filter((room) => !room.missing).sort((a, b) => a.slot - b.slot), [snapshot.rooms]);

  // Which boards hold a note that came from which item. A signed-off note is finished, so it does not count.
  const onBoards = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const note of snapshot.notes) {
      if (note.todoLink === undefined || note.state === 'signed-off') continue;
      const room = snapshot.rooms.find((candidate) => candidate.id === note.roomId);
      if (room === undefined) continue;
      const names = map.get(note.todoLink.id) ?? [];
      if (!names.includes(`${room.name}/`)) names.push(`${room.name}/`);
      map.set(note.todoLink.id, names);
    }
    return map;
  }, [snapshot.notes, snapshot.rooms]);

  // After a keyboard move React re-orders the rows, which can drop focus. Put it back on the moved row.
  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (id === null) return;
    pendingFocus.current = null;
    const row = Array.from(box.current?.querySelectorAll<HTMLElement>('[data-row-id]') ?? []).find((node) => node.dataset.rowId === id);
    row?.querySelector<HTMLElement>('.todo-box')?.focus();
  }, [tasks]);

  // A new line scrolls into view, so the next one can be typed straight away.
  const count = itemCount(tasks);
  const lastCount = useRef(count);
  useEffect(() => {
    if (count > lastCount.current) mainInput.current?.scrollIntoView({ block: 'nearest' });
    lastCount.current = count;
  }, [count]);

  const context = useMemo<PanelContext>(
    () => ({
      canReorder: filter === 'all',
      rooms,
      onBoards,
      give: (item, owner, roomId) => {
        const note = item === owner ? todoNote(item, owner.subtasks) : todoNote(item);
        onGive(roomId, { title: note.title, prompt: note.prompt, todoLink: { id: item.id } });
      },
      focusAfter: (id) => {
        pendingFocus.current = id;
      },
      drag,
      dropMark,
      setDropMark,
      outdentDraft: (draft) => {
        setText(draft);
        setLevel(0);
        window.requestAnimationFrame(() => mainInput.current?.focus());
      },
    }),
    [filter, rooms, onBoards, onGive, dropMark],
  );

  const visible = tasks.filter((task) => {
    if (filter === 'all') return true;
    if (filter === 'open') return task.status !== 'done';
    return task.status === 'done' || task.subtasks.some((sub) => sub.status === 'done');
  });

  const last = tasks[tasks.length - 1];
  // The line adds a subtask only while there is a task above it to hold it.
  const effectiveLevel = level === 1 && last !== undefined ? 1 : 0;

  const exportMarkdown = (): void => {
    void copyText(todosToMarkdown(tasks)).then((ok) => toast(ok ? 'Copied your to-do list as markdown.' : 'Could not copy. Select the text yourself.'));
  };

  return (
    <div className="backdrop ui-layer" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="book todo" role="dialog" aria-modal="true" aria-label="To-do list" ref={box}>
        <header className="book-head">
          <div className="book-heading">
            <h2 className="book-title">To-do</h2>
            <p className="todo-progress" aria-live="polite">
              {total === 0 ? (
                'Nothing on the scroll yet'
              ) : (
                <>
                  <b>{done}</b> of <b>{total}</b> done
                </>
              )}
            </p>
            {total > 0 ? (
              <span className="todo-meter" aria-hidden="true">
                <span className="todo-meter-fill" style={{ width: `${Math.round((done / total) * 100)}%` }} />
              </span>
            ) : null}
          </div>
          <div className="book-tools">
            <div className="segments" role="group" aria-label="Show">
              {FILTERS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`segment${filter === entry.id ? ' segment-on' : ''}`}
                  aria-pressed={filter === entry.id}
                  onClick={() => setFilter(entry.id)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <button type="button" className="icon-close" aria-label="Close the to-do list" onClick={onClose}>
              <CloseIcon />
            </button>
          </div>
        </header>

        <div className="todo-bar">
          <button type="button" className="button-outline" onClick={exportMarkdown} disabled={tasks.length === 0}>
            Export as markdown
          </button>
          <button type="button" className="button-outline" onClick={() => setImporting(true)}>
            Import from markdown
          </button>
          {clearing ? (
            <span className="todo-clear-confirm" role="alert">
              Remove {doneTasks} finished {doneTasks === 1 ? 'task' : 'tasks'}?
              <button
                type="button"
                className="button-outline button-rose"
                onClick={() => {
                  send({ type: 'todo:clear-done' });
                  setClearing(false);
                }}
              >
                Clear them
              </button>
              <button type="button" className="button-ghost" autoFocus onClick={() => setClearing(false)}>
                Keep
              </button>
            </span>
          ) : (
            <button type="button" className="button-outline" disabled={doneTasks === 0} onClick={() => setClearing(true)}>
              Clear done
            </button>
          )}
        </div>

        <Panel.Provider value={context}>
          <section className="page todo-page" aria-label="Your tasks">
            <p className="page-kicker">Tasks</p>
            {tasks.length === 0 ? (
              <p className="page-note todo-empty">Nothing here yet. Type a task below and press Enter. Tab makes the next line a subtask.</p>
            ) : visible.length === 0 ? (
              <p className="page-note todo-empty">{filter === 'open' ? 'Everything is done.' : 'Nothing is done yet.'}</p>
            ) : (
              <ol className="todo-list">
                {visible.map((task) => (
                  <TaskBlock key={task.id} task={task} index={tasks.indexOf(task)} tasks={tasks} filter={filter} />
                ))}
              </ol>
            )}

            <DraftLine
              indent={effectiveLevel === 1}
              label="Add a task"
              placeholder={effectiveLevel === 1 && last ? `Add a subtask to ${tasks.length}. ${last.title}` : 'Add a task'}
              text={text}
              setText={setText}
              inputRef={mainInput}
              onSubmit={(title) => {
                if (filter === 'done') setFilter('all');
                if (effectiveLevel === 1 && last) {
                  send({ type: 'todo:add', title, parentId: last.id, afterId: last.subtasks[last.subtasks.length - 1]?.id });
                } else {
                  send({ type: 'todo:add', title });
                }
              }}
              onTab={(shift) => {
                if (shift && level === 1) {
                  setLevel(0);
                  return true;
                }
                if (!shift && level === 0 && last !== undefined) {
                  setLevel(1);
                  return true;
                }
                return false;
              }}
              onBackspaceEmpty={() => {
                if (level !== 1) return false;
                setLevel(0);
                return true;
              }}
            />
          </section>
        </Panel.Provider>

        <footer className="todo-foot">
          <span>
            <kbd className="key-chip">Enter</kbd> adds
          </span>
          <span>
            <kbd className="key-chip">Tab</kbd> subtask
          </span>
          <span>
            <kbd className="key-chip">Shift+Tab</kbd> back up
          </span>
          <span>
            <kbd className="key-chip">Alt+&uarr;&darr;</kbd> reorder
          </span>
          <span>Right-click a box for in progress</span>
        </footer>

        {importing ? <ImportDialog onClose={() => setImporting(false)} /> : null}
      </div>
    </div>
  );
}
