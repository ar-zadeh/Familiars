// The Book: the Spec Grimoire's two-page overlay. It opens on the featured spec, or on the spec the
// user picks from the spine list. It renders from the snapshot and sends typed messages. Its local
// state is only which spec is open, the selection, each page's scroll offset and the Red_Thread
// overlay that the selection draws.

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { send } from '../bridge';
import {
  featuredSpec,
  type BugfixGroup,
  type Criterion,
  type DesignOutline,
  type LampState,
  type RequirementEntry,
  type SpecModel,
  type SpecTask,
  type Stage,
  taskPrompt,
} from '../../shared/specModel';
import { isStillWorking } from '../../shared/status';
import type { Snapshot } from '../../shared/types';
import { CloseIcon } from './glyphs';
import { useFocusTrap } from './hooks';
import { personaOf } from '../../shared/costumes';
import { Portrait } from './Portrait';
import { InlineText, plainText } from './inlineText';

/** What the user picked on a page: a task stone or a criterion row. */
type Selection = { kind: 'task'; lineIndex: number } | { kind: 'criterion'; id: string };

/** Scroll offset of each page, in CSS pixels. A change redraws the Red_Thread at the new positions. */
interface PageScroll {
  left: number;
  right: number;
}

const NO_SCROLL: PageScroll = { left: 0, right: 0 };

/** A point in CSS pixels, relative to the book's padding box. */
interface Point {
  x: number;
  y: number;
}

/** One thread: its SVG path and the two points where it is pinned. */
interface Thread {
  d: string;
  from: Point;
  to: Point;
}

/** The Red_Thread overlay: its size in CSS pixels and its threads. */
interface ThreadOverlay {
  width: number;
  height: number;
  threads: Thread[];
}

const NO_THREADS: ThreadOverlay = { width: 0, height: 0, threads: [] };
/** The Book chooses the featured spec from the specs alone. No active sessions are passed in. */
const NO_ACTIVE_FOLDERS: ReadonlySet<string> = new Set<string>();

interface BookProps {
  snapshot: Snapshot;
  onClose: () => void;
  toast: (text: string) => void;
  /** The spec folder to open on. A folder that is not there falls back to the featured spec. */
  initialSpec?: string;
}

/** One station of the phase strip. `file` is undefined for a station with no file to open. */
interface Station {
  key: Stage;
  label: string;
  file: string | undefined;
  lit: boolean;
  stateText: string;
}

/** The four stations of a spec. A file station is lit when its file exists. Built is lit when every required task is done. */
function stationsOf(spec: SpecModel): Station[] {
  const fileState = (exists: boolean): string => (exists ? 'file found' : 'no file');
  return [
    {
      key: 'requirements',
      label: 'Requirements',
      file: spec.workflow === 'bugfix' ? 'bugfix.md' : 'requirements.md',
      lit: spec.hasRequirementsSource,
      stateText: fileState(spec.hasRequirementsSource),
    },
    { key: 'design', label: 'Design', file: 'design.md', lit: spec.hasDesign, stateText: fileState(spec.hasDesign) },
    { key: 'tasks', label: 'Tasks', file: 'tasks.md', lit: spec.hasTasks, stateText: fileState(spec.hasTasks) },
    {
      key: 'built',
      label: 'Built',
      file: undefined,
      lit: spec.stage === 'built',
      stateText: spec.stage === 'built' ? 'all tasks done' : 'not yet',
    },
  ];
}

/** A station opens its file only when the file exists. The built station has no file. */
function canOpen(station: Station): boolean {
  return station.file !== undefined && station.lit;
}

/**
 * The EARS keywords, with a capture group so that `split` keeps them. The odd parts of the split
 * are the keywords. THE and THEN are both listed: requirements.md uses THE, and the brief names THEN.
 */
const EARS_SPLIT = /\b(WHEN|IF|THEN|THE|SHALL|WHILE|WHERE)\b/;
const LAMP_LABEL: Record<LampState, string> = {
  uncovered: 'uncovered',
  pending: 'pending',
  active: 'active',
  done: 'done',
};
const GROUP_TITLE: Record<BugfixGroup['kind'], string> = {
  current: 'Current behaviour',
  expected: 'Expected behaviour',
  unchanged: 'Unchanged behaviour',
};

/** Criterion text, with each EARS keyword in a `.ears` span so that CSS sets it in small caps. */
function EarsText({ text }: { text: string }) {
  return (
    <>
      {text.split(EARS_SPLIT).map((part, index) =>
        index % 2 === 1 ? (
          <span key={index} className="ears">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** A lamp: a small light marker with its state as a text label. Each state has its own look in book.css. */
function LampMark({ state }: { state: LampState }) {
  return (
    <span className={`crit-lamp crit-lamp-${state}`}>
      <span className="lamp-light" aria-hidden="true" />
      <span className="lamp-label">{LAMP_LABEL[state]}</span>
    </span>
  );
}

/** The selection props that criterion rows share with the left page. */
interface PickProps {
  selectedCriterion: string | undefined;
  onPickCriterion: (id: string) => void;
}

/** Runs `action` on Enter or Space, so a stone or a criterion row can be picked from the keyboard. */
function onActivateKey(action: () => void) {
  return (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      action();
    }
  };
}

function CriterionList({
  criteria,
  selectedCriterion,
  onPickCriterion,
}: { criteria: readonly Criterion[] } & PickProps) {
  return (
    <ol className="criteria">
      {criteria.map((criterion, index) => {
        const pick = (): void => onPickCriterion(criterion.id);
        return (
          <li
            key={`${criterion.id}-${index}`}
            className={`criterion${criterion.id === selectedCriterion ? ' is-selected' : ''}`}
            data-criterion-id={criterion.id}
            tabIndex={0}
            onClick={pick}
            onKeyDown={onActivateKey(pick)}
          >
            <span className="criterion-id">{criterion.id}</span>
            <div className="criterion-body">
              <p className="criterion-text">
                <EarsText text={criterion.text} />
              </p>
              <LampMark state={criterion.lamp} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function RequirementsView({
  requirements,
  ...picks
}: { requirements: readonly RequirementEntry[] } & PickProps) {
  if (requirements.length === 0) {
    return <p className="page-note">requirements.md has no Requirement headings yet.</p>;
  }
  return (
    <>
      {requirements.map((entry, index) => (
        <section key={`${entry.number}-${index}`} className="entry">
          <p className="page-kicker">Requirement {entry.number}</p>
          <h3 className="entry-title">{entry.title}</h3>
          {entry.userStory !== '' ? <p className="entry-story">{entry.userStory}</p> : null}
          {entry.criteria.length > 0 ? (
            <CriterionList criteria={entry.criteria} {...picks} />
          ) : (
            <p className="page-note">No acceptance criteria yet.</p>
          )}
        </section>
      ))}
    </>
  );
}

function BugfixView({ groups, ...picks }: { groups: readonly BugfixGroup[] } & PickProps) {
  return (
    <>
      {groups.map((group) => (
        <section key={group.kind} className="entry">
          <h3 className="entry-title">{GROUP_TITLE[group.kind]}</h3>
          {group.criteria.length > 0 ? (
            <CriterionList criteria={group.criteria} {...picks} />
          ) : (
            <p className="page-note">Nothing under this heading yet.</p>
          )}
        </section>
      ))}
    </>
  );
}

/** The design outline: each heading indented by its level, then the diagram count. */
function DesignView({ design }: { design: DesignOutline }) {
  const { headings, diagramCount } = design;
  return (
    <>
      <p className="diagram-count">
        {diagramCount} {diagramCount === 1 ? 'diagram' : 'diagrams'}
      </p>
      {headings.length > 0 ? (
        <ul className="outline" aria-label="Design headings">
          {headings.map((heading, index) => (
            <li key={index} className="outline-item" style={{ paddingLeft: `${(heading.level - 1) * 16}px` }}>
              {heading.title}
            </li>
          ))}
        </ul>
      ) : (
        <p className="page-note">design.md has no headings yet.</p>
      )}
    </>
  );
}

/**
 * The left page. Requirements come first, then bugfix groups, then the design outline. A spec with
 * no requirements source and no design.md gets the note that names the missing file.
 */
function LeftPage({ spec, ...picks }: { spec: SpecModel } & PickProps) {
  if (spec.hasRequirementsSource && spec.workflow === 'bugfix') {
    return (
      <>
        <p className="page-kicker">bugfix.md</p>
        <BugfixView groups={spec.bugfix} {...picks} />
      </>
    );
  }
  if (spec.hasRequirementsSource) {
    return (
      <>
        <p className="page-kicker">requirements.md</p>
        <RequirementsView requirements={spec.requirements} {...picks} />
      </>
    );
  }
  if (spec.design !== undefined) {
    return (
      <>
        <p className="page-kicker">design.md</p>
        <DesignView design={spec.design} />
      </>
    );
  }
  return <p className="page-note">This spec has no requirements.md or bugfix.md yet.</p>;
}

/** The look of a stone. Each look has its own class in book.css and its own text label. */
type StoneLook = 'done' | 'in-progress' | 'to-do' | 'optional';

const STONE_LABEL: Record<StoneLook, string> = {
  done: 'done',
  'in-progress': 'in progress',
  'to-do': 'to do',
  optional: 'optional',
};
/** Widest a top-level stone and a sub-task stone get, in CSS pixels. A narrow page makes them narrower. */
const MILESTONE_MAX = 260;
const SUB_MAX = 230;
/** The least a stone is ever drawn, so a very narrow page still shows readable cards. */
const STONE_MIN = 150;
/** How far a sub-task stone sits to the right of its parent, per nesting level, in CSS pixels. */
const NEST_STEP = 20;
/** Where a top-level stone sits in the free width, from 0 (left) to 1 (right). They alternate. */
const SWAY: readonly number[] = [0.08, 0.92];
/** The extra shove to the right of every second sub-task, in CSS pixels. */
const WOBBLE = 14;
/** The gap between two stones in CSS pixels. The dotted trail crosses it. */
const TRAIL_GAP = 28;
/** The chips a stone shows. Any more are folded into "+N". */
const CHIPS_SHOWN = 4;

/** Where one stone sits on the page, in CSS pixels from the left of the path. */
interface StoneSpan {
  left: number;
  width: number;
  centre: number;
}

/**
 * Where every stone sits on a path `pageWidth` pixels wide. Top-level stones alternate left and
 * right. A sub-task is indented from its parent, and every second sibling sits a little further
 * right. Each stone stays inside the page.
 */
function stoneSpans(tasks: readonly SpecTask[], pageWidth: number): StoneSpan[] {
  const spans: StoneSpan[] = [];
  const siblings = new Map<number | undefined, number>();
  tasks.forEach((task, index) => {
    const depth = depthOf(tasks, index);
    const rank = siblings.get(task.parentIndex) ?? 0;
    siblings.set(task.parentIndex, rank + 1);
    const width = Math.max(Math.min(STONE_MIN, pageWidth), Math.min(depth === 0 ? MILESTONE_MAX : SUB_MAX, pageWidth));
    const room = Math.max(0, pageWidth - width);
    let left: number;
    if (task.parentIndex === undefined) {
      left = room * SWAY[rank % SWAY.length];
    } else {
      const parent = spans[task.parentIndex];
      left = Math.min(room, (parent?.left ?? 0) + NEST_STEP + (rank % 2) * WOBBLE);
    }
    spans.push({ left, width, centre: left + width / 2 });
  });
  return spans;
}

/** The trail from the foot of one stone to the head of the next, in the pixels of its own box. */
function trailPath(from: number, to: number): string {
  return `M ${from} 0 C ${from} ${TRAIL_GAP * 0.65}, ${to} ${TRAIL_GAP * 0.35}, ${to} ${TRAIL_GAP}`;
}

/** Done and in progress keep their status. Otherwise an optional task is optional, and the rest are to do. */
function lookOf(task: SpecTask): StoneLook {
  if (task.status === 'done') return 'done';
  if (task.status === 'in-progress') return 'in-progress';
  return task.optional ? 'optional' : 'to-do';
}

/** Nesting depth, found by walking parentIndex up to a top-level task. A Parent_Task has depth 0. */
function depthOf(tasks: readonly SpecTask[], index: number): number {
  let depth = 0;
  let parent = tasks[index].parentIndex;
  while (parent !== undefined && depth < tasks.length) {
    depth += 1;
    parent = tasks[parent].parentIndex;
  }
  return depth;
}

/**
 * The working sessions on each task of one spec, keyed by the task's lineIndex. A note counts when
 * its specTask names this spec and its session is still working. A lineIndex is only unique within
 * one tasks.md, so the spec folder must match as well.
 */
function workingByLine(snapshot: Snapshot, folder: string): Map<number, string[]> {
  const byLine = new Map<number, string[]>();
  for (const note of snapshot.notes) {
    const link = note.specTask;
    if (link === undefined || link.spec !== folder || note.sessionId === undefined) {
      continue;
    }
    const sessionId = note.sessionId;
    const session = snapshot.sessions.find((candidate) => candidate.id === sessionId);
    if (session === undefined || !isStillWorking(session.state)) {
      continue;
    }
    const sessions = byLine.get(link.lineIndex) ?? [];
    if (!sessions.includes(sessionId)) {
      sessions.push(sessionId);
    }
    byLine.set(link.lineIndex, sessions);
  }
  return byLine;
}

/** The requirement chips of a task on one row: the first few refs, then "+N" for the rest. */
function RefChips({ refs }: { refs: readonly string[] }) {
  const shown = refs.slice(0, CHIPS_SHOWN);
  const hidden = refs.slice(CHIPS_SHOWN);
  return (
    <ul className="ref-chips" aria-label="Requirement refs">
      {shown.map((ref) => (
        <li key={ref} className="ref-chip" title={`Covers criterion ${ref}`}>
          {ref}
        </li>
      ))}
      {hidden.length > 0 ? (
        <li className="ref-chip ref-more" title={`Also covers ${hidden.join(', ')}`}>
          +{hidden.length}
        </li>
      ) : null}
    </ul>
  );
}

/** The width of an element in CSS pixels, kept up to date as it resizes. 0 until it is measured. */
function useWidth(target: RefObject<HTMLElement | null>, present: boolean): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = target.current;
    if (!node) return;
    const measure = (): void => setWidth(Math.round(node.clientWidth));
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [target, present]);
  return width;
}

/**
 * The right page. Each task is a flat stone on a winding path, in file order. A top-level task is
 * a little wider than a sub-task, and nesting shows as an indent. A working agent's Portrait sits
 * as a round badge on the edge of the stone of the task it is on.
 */
function RightPage({
  spec,
  snapshot,
  selectedLine,
  onPickTask,
}: {
  spec: SpecModel;
  snapshot: Snapshot;
  selectedLine: number | undefined;
  onPickTask: (lineIndex: number) => void;
}) {
  const path = useRef<HTMLOListElement>(null);
  const pageWidth = useWidth(path, spec.hasTasks && spec.tasks.length > 0);
  if (!spec.hasTasks) {
    return (
      <>
        <p className="page-kicker">tasks.md</p>
        <p className="page-note">No tasks.md yet, so there is no path to walk.</p>
      </>
    );
  }
  if (spec.tasks.length === 0) {
    return (
      <>
        <p className="page-kicker">tasks.md</p>
        <p className="page-note">tasks.md has no tasks yet.</p>
      </>
    );
  }

  const working = workingByLine(snapshot, spec.folder);
  const spans = stoneSpans(spec.tasks, pageWidth > 0 ? pageWidth : MILESTONE_MAX);
  return (
    <>
      <p className="page-kicker">tasks.md</p>
      <ol className="path" aria-label="Tasks" ref={path}>
        {spec.tasks.map((task, index) => {
          const look = lookOf(task);
          const depth = depthOf(spec.tasks, index);
          const size = depth === 0 ? 'step-milestone' : 'step-sub';
          const portraits = working.get(task.lineIndex) ?? [];
          const pick = (): void => onPickTask(task.lineIndex);
          const span = spans[index];
          const nextSpan = spans[index + 1];
          const full = `${task.number !== undefined ? `${task.number} ` : ''}${plainText(task.title)}`;
          return (
            <li key={task.lineIndex} className={`step step-${look} ${size}`}>
              <div
                className={`stone${task.lineIndex === selectedLine ? ' is-selected' : ''}${portraits.length > 0 ? ' has-agent' : ''}`}
                style={{ marginLeft: `${span.left}px`, width: `${span.width}px` }}
                data-task-line={task.lineIndex}
                role="button"
                tabIndex={0}
                title={`${full} (${STONE_LABEL[look]})`}
                aria-pressed={task.lineIndex === selectedLine}
                onClick={pick}
                onKeyDown={onActivateKey(pick)}
              >
                <div className="stone-top">
                  <span className="stone-number">{task.number ?? ''}</span>
                  <span className="stone-status">
                    <span className="stone-lamp" aria-hidden="true" />
                    <span className="step-label">{STONE_LABEL[look]}</span>
                  </span>
                </div>
                <p className="stone-title">
                  <InlineText text={task.title} />
                </p>
                {task.refs.length > 0 || portraits.length > 0 ? (
                  <div className="stone-foot">{task.refs.length > 0 ? <RefChips refs={task.refs} /> : null}</div>
                ) : null}
                {portraits.length > 0 ? (
                  <div className="stone-portraits">
                    {portraits.map((sessionId) => (
                      <Portrait key={sessionId} sessionId={sessionId} persona={personaOf(snapshot.notes, sessionId).persona} />
                    ))}
                  </div>
                ) : null}
              </div>
              {nextSpan !== undefined ? (
                <svg
                  className="trail"
                  width={pageWidth > 0 ? pageWidth : MILESTONE_MAX}
                  height={TRAIL_GAP}
                  aria-hidden="true"
                >
                  <path d={trailPath(span.centre, nextSpan.centre)} />
                </svg>
              ) : null}
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** The selection, or undefined when the spec no longer has the task or criterion it names. */
function liveSelection(selection: Selection | undefined, spec: SpecModel): Selection | undefined {
  if (selection === undefined) return undefined;
  if (selection.kind === 'task') {
    const { lineIndex } = selection;
    return spec.tasks.some((task) => task.lineIndex === lineIndex) ? selection : undefined;
  }
  const { id } = selection;
  const criteria = [
    ...spec.requirements.flatMap((entry) => entry.criteria),
    ...spec.bugfix.flatMap((group) => group.criteria),
  ];
  return criteria.some((criterion) => criterion.id === id) ? selection : undefined;
}

/** Whether two selections name the same task or the same criterion. */
function sameSelection(a: Selection, b: Selection): boolean {
  if (a.kind === 'task' && b.kind === 'task') return a.lineIndex === b.lineIndex;
  if (a.kind === 'criterion' && b.kind === 'criterion') return a.id === b.id;
  return false;
}

/** The stones of one task, found by their data-task-line attribute. */
function stonesOf(root: HTMLElement, lineIndex: number): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-task-line]')).filter(
    (element) => element.dataset.taskLine === String(lineIndex),
  );
}

/** The criterion rows with this id, found by their data-criterion-id attribute. */
function rowsOf(root: HTMLElement, id: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-criterion-id]')).filter(
    (element) => element.dataset.criterionId === id,
  );
}

function centreX(element: HTMLElement): number {
  const rect = element.getBoundingClientRect();
  return (rect.left + rect.right) / 2;
}

/**
 * Where a thread leaves one element. Horizontally it meets the side that faces the other end.
 * Vertically it sits in the middle of the part of the element that shows on its page. An element
 * with no part on its page ends at the page edge nearest to it, so the thread stays on the page.
 */
function anchorOf(element: HTMLElement, otherCentreX: number, origin: Point): Point {
  const rect = element.getBoundingClientRect();
  const page = element.closest('.page')?.getBoundingClientRect() ?? rect;

  let x = (rect.left + rect.right) / 2;
  if (otherCentreX < rect.left) {
    x = rect.left;
  } else if (otherCentreX > rect.right) {
    x = rect.right;
  }
  x = Math.min(Math.max(x, page.left), page.right);

  const top = Math.max(rect.top, page.top);
  const bottom = Math.min(rect.bottom, page.bottom);
  let y: number;
  if (top <= bottom) {
    y = (top + bottom) / 2;
  } else {
    y = rect.bottom < page.top ? page.top : page.bottom;
  }
  return { x: x - origin.x, y: y - origin.y };
}

/** A thread as a cubic curve that leaves horizontally at both ends. */
function threadPath(from: Point, to: Point): string {
  const middle = (from.x + to.x) / 2;
  return `M ${from.x} ${from.y} C ${middle} ${from.y} ${middle} ${to.y} ${to.x} ${to.y}`;
}

/**
 * One thread per pair of a selected element and an element it is linked to. A selected task links
 * to each criterion it covers. A selected criterion links to each task that covers it.
 */
function threadPaths(root: HTMLElement, selection: Selection, spec: SpecModel): Thread[] {
  const frame = root.getBoundingClientRect();
  const origin: Point = { x: frame.left + root.clientLeft, y: frame.top + root.clientTop };
  const selected: HTMLElement[] = [];
  const partners: HTMLElement[] = [];
  if (selection.kind === 'task') {
    const { lineIndex } = selection;
    selected.push(...stonesOf(root, lineIndex));
    const task = spec.tasks.find((candidate) => candidate.lineIndex === lineIndex);
    for (const id of task?.refs ?? []) {
      partners.push(...rowsOf(root, id));
    }
  } else {
    const { id } = selection;
    selected.push(...rowsOf(root, id));
    for (const task of spec.tasks) {
      if (task.refs.includes(id)) {
        partners.push(...stonesOf(root, task.lineIndex));
      }
    }
  }

  const threads: Thread[] = [];
  for (const start of selected) {
    for (const end of partners) {
      const from = anchorOf(start, centreX(end), origin);
      const to = anchorOf(end, centreX(start), origin);
      threads.push({ d: threadPath(from, to), from, to });
    }
  }
  return threads;
}

/**
 * Scrolls the left page so that the criteria a task points to are on it. When they fit, they are
 * centred. When they do not, the first one goes near the top. Nothing moves if they already show.
 */
function revealCriteria(root: HTMLElement, task: SpecTask): void {
  const page = root.querySelector<HTMLElement>('.page-left');
  if (!page) return;
  const rects = task.refs.flatMap((id) => rowsOf(root, id)).map((row) => row.getBoundingClientRect());
  if (rects.length === 0) return;
  const view = page.getBoundingClientRect();
  const top = Math.min(...rects.map((rect) => rect.top));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));
  const margin = 16;
  if (top >= view.top + margin && bottom <= view.bottom - margin) return;
  const delta =
    bottom - top + margin * 2 <= view.height
      ? (top + bottom) / 2 - (view.top + view.height / 2)
      : top - view.top - margin;
  const still = document.documentElement.dataset.reducedMotion === 'true';
  page.scrollTo({ top: page.scrollTop + delta, behavior: still ? 'auto' : 'smooth' });
}

export function Book({ snapshot, onClose, toast, initialSpec }: BookProps) {
  const box = useRef<HTMLDivElement>(null);
  /** Pins sent but not yet in a snapshot, so a quick second click cannot queue the same task twice. */
  const pinning = useRef(new Set<string>());
  useFocusTrap(box);
  const [pickedFolder, setPickedFolder] = useState<string | undefined>(initialSpec);
  const [selection, setSelection] = useState<Selection | undefined>(undefined);
  const [scroll, setScroll] = useState<PageScroll>(NO_SCROLL);
  const [overlay, setOverlay] = useState<ThreadOverlay>(NO_THREADS);
  /** Bumped on window resize, so the threads are measured again at the new size. */
  const [viewTick, setViewTick] = useState(0);

  // Until a spine is pressed, the featured spec is open. A picked folder that has gone missing falls back to it.
  const spec =
    snapshot.specs.find((candidate) => candidate.folder === pickedFolder) ??
    featuredSpec(snapshot.specs, NO_ACTIVE_FOLDERS, undefined);

  const active = spec !== undefined ? liveSelection(selection, spec) : undefined;
  const selectedLine = active?.kind === 'task' ? active.lineIndex : undefined;
  const selectedCriterion = active?.kind === 'criterion' ? active.id : undefined;
  const selectedTask =
    selectedLine !== undefined ? spec?.tasks.find((task) => task.lineIndex === selectedLine) : undefined;

  useEffect(() => {
    const redraw = (): void => setViewTick((tick) => tick + 1);
    window.addEventListener('resize', redraw);
    return () => window.removeEventListener('resize', redraw);
  }, []);

  // Runs before paint, so the threads never show at the positions of an earlier layout.
  useLayoutEffect(() => {
    const root = box.current;
    if (!root || !spec || !active) {
      setOverlay(NO_THREADS);
      return;
    }
    setOverlay({ width: root.clientWidth, height: root.clientHeight, threads: threadPaths(root, active, spec) });
  }, [active, spec, scroll, snapshot, viewTick]);

  const choose = (folder: string): void => {
    setPickedFolder(folder);
    setSelection(undefined);
    setScroll(NO_SCROLL);
  };

  /** Presses a stone or a criterion: selects it, or clears the selection when it was already selected. */
  const toggle = (next: Selection): void => {
    const clearing = selection !== undefined && sameSelection(selection, next);
    setSelection(clearing ? undefined : next);
    // A picked task brings the criteria it points to into view on the left page.
    if (!clearing && next.kind === 'task' && box.current && spec) {
      const task = spec.tasks.find((candidate) => candidate.lineIndex === next.lineIndex);
      if (task) revealCriteria(box.current, task);
    }
  };

  const onPageScroll = (side: keyof PageScroll, top: number): void =>
    setScroll((previous) => (previous[side] === top ? previous : { ...previous, [side]: top }));

  /** A click on a page clears the selection, unless it landed on a stone or a criterion row. */
  const clearOnEmptyPage = (event: MouseEvent<HTMLElement>): void => {
    const target = event.target;
    if (!(target instanceof Element) || target.closest('.stone, .criterion') === null) {
      setSelection(undefined);
    }
  };

  const pinKey = (roomId: string, lineIndex: number): string => `:${spec?.folder ?? ''}:${lineIndex}`;
  /** True while the task already waits on, or is being worked at, this room's board. */
  const isPinned = (roomId: string, lineIndex: number): boolean =>
    pinning.current.has(pinKey(roomId, lineIndex)) ||
    snapshot.notes.some(
      (note) =>
        note.roomId === roomId &&
        note.state !== 'signed-off' &&
        note.specTask !== undefined &&
        note.specTask.spec === spec?.folder &&
        note.specTask.lineIndex === lineIndex,
    );
  const pin = (roomId: string, roomName: string, target: SpecModel, task: SpecTask): void => {
    if (isPinned(roomId, task.lineIndex)) return;
    const key = pinKey(roomId, task.lineIndex);
    pinning.current.add(key);
    window.setTimeout(() => pinning.current.delete(key), 3000);
    send({
      type: 'note:create',
      roomId,
      title: task.title,
      prompt: taskPrompt(task),
      startNow: false,
      specLink: { spec: target.folder, lineIndex: task.lineIndex, title: task.title },
    });
    toast(`Pinned to ${roomName}`);
  };

  const openStation = (target: SpecModel, station: Station): void => {
    if (station.file === undefined || !station.lit) return;
    send({ type: 'file:open', path: `.kiro/specs/${target.folder}/${station.file}` });
  };

  return (
    <div className="backdrop ui-layer" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="book" role="dialog" aria-modal="true" aria-label="Spec Grimoire" ref={box}>
        <header className="book-head">
          <div className="book-heading">
            <h2 className="book-title">{spec ? spec.name : 'Spec Grimoire'}</h2>
            {spec ? (
              <p className="book-tags">
                <span className="book-tag">{spec.workflow}</span>
                <span className="book-tag">stage: {spec.stage}</span>
              </p>
            ) : null}
            {spec?.stale ? (
              <p className="book-stale" role="status">
                Requirements or design changed after tasks.md &mdash; the plan may be out of date.
              </p>
            ) : null}
          </div>
          <div className="book-tools">
            <button type="button" className="button-outline" onClick={() => send({ type: 'specs:refresh' })}>
              Refresh
            </button>
            <button type="button" className="icon-close" aria-label="Close the Spec Grimoire" onClick={onClose}>
              <CloseIcon />
            </button>
          </div>
        </header>

        {spec ? (
          <>
            <div className="book-body">
              <nav className="spines" aria-label="Specs">
                {snapshot.specs.map((candidate) => {
                  const selected = candidate.folder === spec.folder;
                  return (
                    <button
                      key={candidate.folder}
                      type="button"
                      className={`spine${selected ? ' spine-selected' : ''}`}
                      aria-pressed={selected}
                      onClick={() => choose(candidate.folder)}
                    >
                      <span className="spine-name">{candidate.name}</span>
                      <span className="spine-stage">{candidate.stage}</span>
                    </button>
                  );
                })}
              </nav>
              {/* The pages take the selection clicks and report their scroll, so the threads follow them. */}
              <div className="book-pages">
                <section
                  className="page page-left"
                  aria-label="Left page"
                  onClick={clearOnEmptyPage}
                  onScroll={(event) => onPageScroll('left', event.currentTarget.scrollTop)}
                >
                  <LeftPage
                    spec={spec}
                    selectedCriterion={selectedCriterion}
                    onPickCriterion={(id) => toggle({ kind: 'criterion', id })}
                  />
                </section>
                <section
                  className="page page-right"
                  aria-label="Right page"
                  onClick={clearOnEmptyPage}
                  onScroll={(event) => onPageScroll('right', event.currentTarget.scrollTop)}
                >
                  <RightPage
                    spec={spec}
                    snapshot={snapshot}
                    selectedLine={selectedLine}
                    onPickTask={(lineIndex) => toggle({ kind: 'task', lineIndex })}
                  />
                </section>
              </div>
            </div>

            {selectedTask !== undefined ? (
              <div className="thread-bar" role="group" aria-label="Selected task">
                <p className="thread-title">
                  {selectedTask.number !== undefined ? <span className="thread-number">{selectedTask.number}</span> : null}
                  <InlineText text={selectedTask.title} />
                </p>
                <button
                  type="button"
                  className="button-candle"
                  onClick={() =>
                    send({ type: 'file:open', path: `.kiro/specs/${spec.folder}/tasks.md`, line: selectedTask.lineIndex })
                  }
                >
                  Open in tasks.md
                </button>
                {snapshot.rooms.length === 0 ? <span className="thread-note">No task board yet.</span> : null}
                {snapshot.rooms.map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    className="button-outline"
                    disabled={isPinned(room.id, selectedTask.lineIndex)}
                    onClick={() => pin(room.id, room.name, spec, selectedTask)}
                  >
                    {isPinned(room.id, selectedTask.lineIndex) ? 'Pinned to' : 'Pin to a task board'} <span className="pin-room">{room.name}</span>
                  </button>
                ))}
              </div>
            ) : null}

            <nav className="phase-strip" aria-label="Spec files">
              {stationsOf(spec).map((station) => {
                const current = station.key === spec.stage;
                return (
                  <button
                    key={station.key}
                    type="button"
                    className={`station${station.lit ? ' station-lit' : ' station-unlit'}${current ? ' current' : ''}`}
                    disabled={!canOpen(station)}
                    aria-current={current ? 'step' : undefined}
                    onClick={() => openStation(spec, station)}
                  >
                    <span className="station-lamp" aria-hidden="true" />
                    <span className="station-text">
                      <span className="station-name">{station.label}</span>
                      <span className="station-state">{station.stateText}</span>
                    </span>
                  </button>
                );
              })}
            </nav>
            {overlay.threads.length > 0 ? (
              <svg className="thread-svg" width={overlay.width} height={overlay.height} aria-hidden="true">
                {overlay.threads.map((thread, index) => (
                  <g key={index}>
                    <path d={thread.d} className="thread-shadow" />
                    <path d={thread.d} className="thread" />
                    <path d={thread.d} className="thread-twist" />
                    <circle cx={thread.from.x} cy={thread.from.y} r="4" className="thread-pin" />
                    <circle cx={thread.to.x} cy={thread.to.y} r="4" className="thread-pin" />
                  </g>
                ))}
              </svg>
            ) : null}
          </>
        ) : (
          <div className="book-body book-empty">
            <section className="page page-none">
              <p>No specs were found in .kiro/specs/</p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
