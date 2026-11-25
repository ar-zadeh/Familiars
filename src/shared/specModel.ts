// The Spec Grimoire's model: the types for a spec folder and the pure parsers that read its files.
// Plain TypeScript: no vscode, no DOM, no node: imports. Parsers never throw.

export type Workflow = 'requirements-first' | 'design-first' | 'bugfix';
export type Stage = 'requirements' | 'design' | 'tasks' | 'built';
export type LampState = 'uncovered' | 'done' | 'active' | 'pending';
export type SpecFileKind = 'requirements' | 'design' | 'tasks';

export interface Criterion {
  /** `<req>.<n>`, for example "2.3". Bugfix criteria use `<group>.<n>`, with group 1, 2 or 3. */
  id: string;
  /** The criterion text, with EARS keywords left in place. Rendering marks them up. */
  text: string;
  /** The parsers set `pending`. `buildSpecModel` computes the real lamp. */
  lamp: LampState;
}

export interface RequirementEntry {
  number: number;
  title: string;
  userStory: string;
  criteria: Criterion[];
}

export interface BugfixGroup {
  kind: 'current' | 'expected' | 'unchanged';
  criteria: Criterion[];
}

export interface DesignOutline {
  headings: Array<{ level: number; title: string }>;
  diagramCount: number;
}

export interface SpecTask {
  /** Zero-based line index in tasks.md. */
  lineIndex: number;
  title: string;
  status: 'to-do' | 'in-progress' | 'done';
  optional: boolean;
  /** "3" or "3.2", or undefined for a task without a number. */
  number: string | undefined;
  indent: number;
  /** Index into the flat task array. */
  parentIndex: number | undefined;
  /** Resolved Criterion ids, for example ["1.1", "1.2", "2.1"]. */
  refs: string[];
  /** The plain bullet lines under the task, without their markers. */
  details: string[];
}

export interface SpecModel {
  folder: string;
  /** Readable name, for example "Spec grimoire" for the folder "spec-grimoire". */
  name: string;
  workflow: Workflow;
  stage: Stage;
  /** Empty when the source is a bugfix spec. */
  requirements: RequirementEntry[];
  /** Empty when the source is requirements.md. */
  bugfix: BugfixGroup[];
  /** Undefined when design.md is missing. */
  design: DesignOutline | undefined;
  /** Empty when tasks.md is missing. */
  tasks: SpecTask[];
  hasRequirementsSource: boolean;
  hasDesign: boolean;
  hasTasks: boolean;
  stale: boolean;
}

export interface SpecSourceFiles {
  folder: string;
  /** Text of requirements.md, or bugfix.md used in its place. */
  requirements?: string;
  isBugfix: boolean;
  design?: string;
  tasks?: string;
  /** Text of .config.kiro, parsed for workflowType. */
  configText?: string;
  /**
   * Last-modified times of the files, in milliseconds since the epoch, for stale detection. The
   * host fills them in when it can. A file with no time here is dated by the core, at the scan
   * that first sees its text change.
   */
  mtimes?: {
    /** requirements.md, or bugfix.md used in its place. */
    requirements?: number;
    design?: number;
    tasks?: number;
  };
}

interface SourceLine {
  text: string;
  /** True for a fence line and every line inside a fenced code block. */
  code: boolean;
  /** On an opening fence line only: the info string after the fence marker, trimmed. */
  fenceInfo?: string;
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*$/;
const REQUIREMENT_HEADING = /^ {0,3}###\s+Requirement\s+(\d+)\b\s*:?\s*(.*?)\s*$/i;
const USER_STORY = /^\*\*user story:?\*\*:?\s*(.*?)\s*$/i;
const ACCEPTANCE_HEADING = /^acceptance criteria$/i;
const NUMBERED_ITEM = /^\s*(\d+)\.\s+(.*\S)\s*$/;
const BUGFIX_HEADING = /^ {0,3}#{2,4}\s+(current|expected|unchanged)\s+behaviou?r\b/i;
/** `1.`, `1.1` or `1` followed by the criterion text. The last number is the item number. */
const BUGFIX_ITEM = /^\s*(\d+)(?:\.(\d+))?\.?\s+(.*\S)\s*$/;
const BUGFIX_KINDS: readonly BugfixGroup['kind'][] = ['current', 'expected', 'unchanged'];

/** Splits text into lines and marks the lines that belong to fenced code blocks. */
function sourceLines(text: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let openFence: string | undefined;
  for (const line of text.split(/\r\n|\n/)) {
    if (openFence !== undefined) {
      const close = FENCE_CLOSE.exec(line);
      if (close && close[1][0] === openFence[0] && close[1].length >= openFence.length) {
        openFence = undefined;
      }
      lines.push({ text: line, code: true });
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    if (open) {
      openFence = open[1];
      lines.push({ text: line, code: true, fenceInfo: line.slice(open[0].length).trim() });
      continue;
    }
    lines.push({ text: line, code: false });
  }
  return lines;
}

/**
 * Reads the `### Requirement N` entries of requirements.md, with each entry's user story and
 * the numbered items under its `#### Acceptance Criteria` heading. Indented lines after an item
 * continue it. Malformed or heading-less text gives an empty list.
 */
export function parseRequirements(text: string): RequirementEntry[] {
  const entries: RequirementEntry[] = [];
  let current: RequirementEntry | undefined;
  let inCriteria = false;
  let last: Criterion | undefined;

  for (const line of sourceLines(text)) {
    if (line.code) {
      last = undefined;
      continue;
    }
    const raw = line.text;

    const requirement = REQUIREMENT_HEADING.exec(raw);
    if (requirement) {
      current = {
        number: parseInt(requirement[1], 10),
        title: requirement[2],
        userStory: '',
        criteria: [],
      };
      entries.push(current);
      inCriteria = false;
      last = undefined;
      continue;
    }

    const heading = HEADING.exec(raw);
    if (heading) {
      const level = heading[1].length;
      if (level <= 3) {
        current = undefined;
      }
      inCriteria = current !== undefined && level === 4 && ACCEPTANCE_HEADING.test(heading[2]);
      last = undefined;
      continue;
    }

    if (raw.trim() === '') {
      last = undefined;
      continue;
    }
    if (!current) {
      continue;
    }

    const story = USER_STORY.exec(raw);
    if (story) {
      current.userStory = story[1];
      last = undefined;
      continue;
    }
    if (!inCriteria) {
      continue;
    }

    const item = NUMBERED_ITEM.exec(raw);
    if (item) {
      last = {
        id: `${current.number}.${parseInt(item[1], 10)}`,
        text: item[2],
        lamp: 'pending',
      };
      current.criteria.push(last);
      continue;
    }
    if (last && /^\s/.test(raw)) {
      last.text = `${last.text} ${raw.trim()}`;
    } else {
      last = undefined;
    }
  }
  return entries;
}

/**
 * Reads the current, expected and unchanged groups of bugfix.md, always returning all three in
 * that order. A group whose heading is missing stays empty. Each item becomes a criterion
 * numbered `<group>.<n>`, with group 1, 2 or 3 and n the item's own number.
 */
export function parseBugfix(text: string): BugfixGroup[] {
  const groups: BugfixGroup[] = BUGFIX_KINDS.map((kind) => ({ kind, criteria: [] }));
  let open: number | undefined;
  let last: Criterion | undefined;

  for (const line of sourceLines(text)) {
    if (line.code) {
      last = undefined;
      continue;
    }
    const raw = line.text;

    const heading = BUGFIX_HEADING.exec(raw);
    if (heading) {
      const word = heading[1].toLowerCase();
      open = BUGFIX_KINDS.findIndex((kind) => kind === word);
      last = undefined;
      continue;
    }
    if (HEADING.test(raw)) {
      open = undefined;
      last = undefined;
      continue;
    }

    if (raw.trim() === '') {
      last = undefined;
      continue;
    }
    if (open === undefined) {
      continue;
    }

    const item = BUGFIX_ITEM.exec(raw);
    if (item) {
      const n = parseInt(item[2] ?? item[1], 10);
      last = {
        id: `${open + 1}.${n}`,
        text: item[3],
        lamp: 'pending',
      };
      groups[open].criteria.push(last);
      continue;
    }
    if (last && /^\s/.test(raw)) {
      last.text = `${last.text} ${raw.trim()}`;
    } else {
      last = undefined;
    }
  }
  return groups;
}
const TASK = /^(\s*)-\s+\[([ \-x~])\](\*?)(?:\s+(.*?))?\s*$/;
/** Any list item that starts with a checkbox. Used to end a task's `_Requirements_` scope. */
/** A plain bullet under a task: a detail of that task. */
const BULLET = /^\s*[-*]\s+(?!\[)(\S.*?)\s*$/;
const MAX_DETAILS = 12;
const CHECKBOX_ITEM = /^\s*-\s+\[[^\]]*\]/;
/** `N.` or `N.M` at the start of a task title. Group 2 is the M part, when present. */
const TASK_NUMBER = /^(\d+)\.(\d+)?\.?(?:\s+(.*)|$)/;
const REQUIREMENTS_LINE = /^\s*(?:-\s+)?_requirements:.*_\s*$/i;
const REQUIREMENTS_PREFIX = /^\s*(?:-\s+)?_?requirements:\s*/i;
const REQUIREMENTS_SUFFIX = /_\s*$/;
const RANGE_REF = /^(\d+)\.(\d+)\s*-\s*(\d+)\.(\d+)$/;
const CRITERION_REF = /^(\d+)\.(\d+)$/;
const WHOLE_REF = /^(\d+)$/;
/** `~` is a queued task, as the task tool writes it. It reads as to-do, like `[ ]`. */
const STATUS_OF: Record<string, SpecTask['status']> = {
  ' ': 'to-do',
  '~': 'to-do',
  '-': 'in-progress',
  x: 'done',
};

/**
 * Reads the Markdown headings of design.md outside code fences, and counts the fenced blocks
 * whose info string starts with `mermaid`. Never throws.
 */
export function parseDesignOutline(text: string): DesignOutline {
  const headings: DesignOutline['headings'] = [];
  let diagramCount = 0;
  for (const line of sourceLines(text)) {
    if (line.fenceInfo !== undefined) {
      if (line.fenceInfo.split(/\s+/)[0] === 'mermaid') {
        diagramCount++;
      }
      continue;
    }
    if (line.code) {
      continue;
    }
    const heading = HEADING.exec(line.text);
    if (heading) {
      headings.push({ level: heading[1].length, title: heading[2] });
    }
  }
  return { headings, diagramCount };
}

/**
 * Reads the checkbox lines of tasks.md into a flat list, in file order. `N.M` tasks nest under
 * the nearest earlier task numbered `N`. Other tasks nest under the nearest earlier task with a
 * smaller indentation. A `_Requirements: …_` line attaches its refs to the task before it, and
 * the refs are resolved against `requirements`. Fenced code is ignored. Never throws.
 */
export function parseTasks(text: string, requirements: RequirementEntry[]): SpecTask[] {
  const tasks: SpecTask[] = [];
  /** The nearest earlier task for each number, so an `N.M` task can find its `N`. */
  const byNumber = new Map<string, number>();
  /** The task that a `_Requirements_` line would attach to. Reset by headings and other checkboxes. */
  let open: number | undefined;

  const lines = sourceLines(text);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    if (line.code) {
      continue;
    }
    const raw = line.text;

    const task = TASK.exec(raw);
    if (task) {
      const indent = task[1].length;
      const rest = task[4] ?? '';
      const numbered = TASK_NUMBER.exec(rest);
      const number = numbered
        ? numbered[2] !== undefined
          ? `${numbered[1]}.${numbered[2]}`
          : numbered[1]
        : undefined;
      const title = numbered ? (numbered[3] ?? '') : rest;

      let parentIndex: number | undefined;
      if (number === undefined || number.includes('.')) {
        const head = number?.split('.')[0];
        parentIndex = head !== undefined ? byNumber.get(head) : undefined;
        if (parentIndex === undefined) {
          parentIndex = nearestShallower(tasks, indent);
        }
      }

      tasks.push({
        lineIndex,
        title,
        status: STATUS_OF[task[2]],
        optional: task[3] === '*',
        number,
        indent,
        parentIndex,
        refs: [],
        details: [],
      });
      if (number !== undefined) {
        byNumber.set(number, tasks.length - 1);
      }
      open = tasks.length - 1;
      continue;
    }

    if (HEADING.test(raw) || CHECKBOX_ITEM.test(raw)) {
      open = undefined;
      continue;
    }

    const owner = open === undefined ? undefined : tasks[open];
    const bullet = BULLET.exec(raw);
    if (owner && bullet && !REQUIREMENTS_LINE.test(raw) && owner.details.length < MAX_DETAILS) {
      owner.details.push(bullet[1]);
    }
    if (owner && REQUIREMENTS_LINE.test(raw)) {
      for (const id of resolveRefs(raw, requirements)) {
        if (!owner.refs.includes(id)) {
          owner.refs.push(id);
        }
      }
    }
  }
  return tasks;
}

/** The text a note gets for a spec task: its title, its detail bullets and the requirement refs it covers. */
export function taskPrompt(task: SpecTask): string {
  const lines = [task.title, ...task.details.map((detail) => `- ${detail}`)];
  if (task.refs.length > 0) {
    lines.push(`Requirements: ${task.refs.join(', ')}`);
  }
  return lines.join('\n');
}

/**
 * Resolves the refs in a `_Requirements: …_` line, or in its list of refs alone, such as
 * `1.1, 2.3-2.4, 3`. A range must stay inside one requirement. A whole-requirement ref gives
 * every criterion of that requirement. Refs that name nothing parsed are dropped. Returns ids
 * in first-seen order, without duplicates.
 */
export function resolveRefs(raw: string, requirements: RequirementEntry[]): string[] {
  const ids: string[] = [];
  const body = raw.replace(REQUIREMENTS_PREFIX, '').replace(REQUIREMENTS_SUFFIX, '');
  for (const token of body.split(',')) {
    for (const id of resolveRef(token.trim(), requirements)) {
      if (!ids.includes(id)) {
        ids.push(id);
      }
    }
  }
  return ids;
}

function resolveRef(ref: string, requirements: RequirementEntry[]): string[] {
  const range = RANGE_REF.exec(ref);
  if (range) {
    const requirement = Number(range[1]);
    if (requirement !== Number(range[3])) {
      return [];
    }
    const low = Number(range[2]);
    const high = Number(range[4]);
    return criteriaOf(requirement, requirements).filter((id) => {
      const n = Number(id.split('.')[1]);
      return n >= low && n <= high;
    });
  }

  const criterion = CRITERION_REF.exec(ref);
  if (criterion) {
    const requirement = Number(criterion[1]);
    const id = `${requirement}.${Number(criterion[2])}`;
    return criteriaOf(requirement, requirements).filter((known) => known === id);
  }

  const whole = WHOLE_REF.exec(ref);
  if (whole) {
    return criteriaOf(Number(whole[1]), requirements);
  }
  return [];
}

/** Every criterion id under the requirement with this number. */
function criteriaOf(number: number, requirements: RequirementEntry[]): string[] {
  const ids: string[] = [];
  for (const entry of requirements) {
    if (entry.number === number) {
      for (const criterion of entry.criteria) {
        ids.push(criterion.id);
      }
    }
  }
  return ids;
}

/** Index of the nearest earlier task whose indentation is smaller than `indent`. */
function nearestShallower(tasks: readonly SpecTask[], indent: number): number | undefined {
  for (let i = tasks.length - 1; i >= 0; i--) {
    if (tasks[i].indent < indent) {
      return i;
    }
  }
  return undefined;
}
/** Readable spec name from a folder name: "spec-grimoire" -> "Spec grimoire". */
export function readableName(folder: string): string {
  const spaced = folder.replace(/[-_]+/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * The lamp of one criterion. Its covering tasks are the tasks whose refs include it. The active
 * rule is checked before the done rule, so a criterion can never be both.
 */
export function lampFor(
  criterionId: string,
  tasks: readonly SpecTask[],
  activeTaskLines: ReadonlySet<number>,
): LampState {
  const covering = tasks.filter((task) => task.refs.includes(criterionId));
  if (covering.length === 0) {
    return 'uncovered';
  }
  if (covering.some((task) => task.status === 'in-progress' || activeTaskLines.has(task.lineIndex))) {
    return 'active';
  }
  if (covering.every((task) => task.status === 'done')) {
    return 'done';
  }
  return 'pending';
}

/** The checkbox of a task line. Only its status character changes when a task is ticked. */
const CHECKBOX_CHAR = /^(\s*-\s+\[)[ \-x~](\])/;

/**
 * Ticks the task that `link` names in tasks.md text, then ticks each Parent_Task whose Required_Task
 * children are all done, walking up the ancestor chain. The task is found by exact (lineIndex,
 * title) match, or else by the first task in the file with that title. Only checkbox characters
 * change. Each line keeps its own ending (CRLF, LF, or none on a last line without a newline).
 * Returns the new text, or undefined when no task matches or the matched task is already done.
 * Pure, and never throws.
 */
export function tickTask(text: string, link: { lineIndex: number; title: string }): string | undefined {
  const tasks = parseTasks(text, []);
  const target = findTaskToTick(tasks, link);
  if (target === undefined || tasks[target].status === 'done') {
    return undefined;
  }

  // Working copy of each task's status, so a parent sees the ticks made earlier in this walk.
  const status = tasks.map((task) => task.status);
  /** Required_Task children of each task, from the same parent map parseTasks built. */
  const requiredChildren: number[][] = tasks.map(() => []);
  for (let index = 0; index < tasks.length; index++) {
    const parent = tasks[index].parentIndex;
    if (parent !== undefined && !tasks[index].optional) {
      requiredChildren[parent].push(index);
    }
  }

  const flipped: number[] = [target];
  status[target] = 'done';
  // A parent is ticked only when it has at least one Required_Task child and all of them are done.
  let ancestor = tasks[target].parentIndex;
  while (ancestor !== undefined) {
    const children = requiredChildren[ancestor];
    if (
      status[ancestor] !== 'done' &&
      children.length > 0 &&
      children.every((child) => status[child] === 'done')
    ) {
      status[ancestor] = 'done';
      flipped.push(ancestor);
    }
    ancestor = tasks[ancestor].parentIndex;
  }

  // Split on the same breaks as parseTasks, keeping each break, so every line keeps its ending.
  const pieces = text.split(/(\r\n|\n)/);
  const lines: string[] = [];
  const endings: string[] = [];
  for (let i = 0; i < pieces.length; i += 2) {
    lines.push(pieces[i]);
    endings.push(pieces[i + 1] ?? '');
  }
  for (const index of flipped) {
    const line = tasks[index].lineIndex;
    lines[line] = lines[line].replace(CHECKBOX_CHAR, '$1x$2');
  }
  return lines.map((line, i) => line + endings[i]).join('');
}

/** The task a link names: exact (lineIndex, title) match first, else the first task with that title. */
function findTaskToTick(tasks: readonly SpecTask[], link: { lineIndex: number; title: string }): number | undefined {
  const exact = tasks.findIndex((task) => task.lineIndex === link.lineIndex && task.title === link.title);
  if (exact !== -1) {
    return exact;
  }
  const byTitle = tasks.findIndex((task) => task.title === link.title);
  return byTitle === -1 ? undefined : byTitle;
}

/**
 * Builds one spec's model from the texts of its files. Pure: it reads no file and never throws.
 * `stale` is decided by the caller. It is forced to false when there is no tasks.md.
 * `activeTaskLines` holds the zero-based line indexes of tasks that a working agent is on. Their
 * covering criteria get the active lamp.
 */
export function buildSpecModel(
  source: SpecSourceFiles,
  stale: boolean,
  activeTaskLines: ReadonlySet<number> = new Set<number>(),
): SpecModel {
  const hasRequirementsSource = source.requirements !== undefined;
  const hasDesign = source.design !== undefined;
  const hasTasks = source.tasks !== undefined;

  const requirements =
    source.requirements !== undefined && !source.isBugfix ? parseRequirements(source.requirements) : [];
  const bugfix = source.requirements !== undefined && source.isBugfix ? parseBugfix(source.requirements) : [];

  // A bugfix spec's criteria are `<group>.<n>`, so its Task_Refs resolve against the three groups.
  const criteriaSource: RequirementEntry[] = source.isBugfix
    ? bugfix.map((group, index) => ({
        number: index + 1,
        title: group.kind,
        userStory: '',
        criteria: group.criteria,
      }))
    : requirements;

  const tasks = source.tasks !== undefined ? parseTasks(source.tasks, criteriaSource) : [];

  for (const entry of criteriaSource) {
    for (const criterion of entry.criteria) {
      criterion.lamp = hasTasks ? lampFor(criterion.id, tasks, activeTaskLines) : 'pending';
    }
  }

  return {
    folder: source.folder,
    name: readableName(source.folder),
    workflow: workflowOf(source, hasRequirementsSource, hasDesign),
    stage: stageOf(tasks, hasDesign),
    requirements,
    bugfix,
    design: source.design !== undefined ? parseDesignOutline(source.design) : undefined,
    tasks,
    hasRequirementsSource,
    hasDesign,
    hasTasks,
    stale: hasTasks && stale,
  };
}

/**
 * Workflow: bugfix when bugfix.md is the source, else the workflow named in .config.kiro, else
 * design-first when design.md exists without a requirements source, else requirements-first.
 */
function workflowOf(source: SpecSourceFiles, hasRequirementsSource: boolean, hasDesign: boolean): Workflow {
  if (source.isBugfix) {
    return 'bugfix';
  }
  const configured = configuredWorkflow(source.configText);
  if (configured !== undefined) {
    return configured;
  }
  return hasDesign && !hasRequirementsSource ? 'design-first' : 'requirements-first';
}

/** The `workflowType` of a .config.kiro, when it names a known workflow. Unparsable text gives undefined. */
function configuredWorkflow(configText: string | undefined): Workflow | undefined {
  if (configText === undefined) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(configText);
    if (typeof parsed === 'object' && parsed !== null) {
      const value = (parsed as { workflowType?: unknown }).workflowType;
      if (value === 'design-first' || value === 'requirements-first') {
        return value;
      }
    }
  } catch {
    // An unparsable .config.kiro is treated as absent.
  }
  return undefined;
}

/**
 * Stage: built when every Required_Task is done, tasks while a Required_Task is unfinished,
 * design when design.md exists, otherwise requirements.
 */
function stageOf(tasks: readonly SpecTask[], hasDesign: boolean): Stage {
  const required = tasks.filter((task) => !task.optional);
  if (required.length > 0 && required.every((task) => task.status === 'done')) {
    return 'built';
  }
  if (required.some((task) => task.status !== 'done')) {
    return 'tasks';
  }
  return hasDesign ? 'design' : 'requirements';
}

/**
 * The spec to feature on the Lectern: the first spec with an agent working on one of its tasks,
 * else a tasks-stage spec (the one that changed most recently when it is among them, otherwise
 * the first), else the first spec. Undefined when there are no specs.
 */
export function featuredSpec(
  specs: readonly SpecModel[],
  activeSpecFolders: ReadonlySet<string>,
  mostRecentChangeFolder: string | undefined,
): SpecModel | undefined {
  if (specs.length === 0) {
    return undefined;
  }
  const working = specs.find((spec) => activeSpecFolders.has(spec.folder));
  if (working !== undefined) {
    return working;
  }
  const atTasks = specs.filter((spec) => spec.stage === 'tasks');
  const recent = atTasks.find((spec) => spec.folder === mostRecentChangeFolder);
  return recent ?? atTasks[0] ?? specs[0];
}
