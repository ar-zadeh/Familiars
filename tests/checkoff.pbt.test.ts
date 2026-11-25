// Property-based test for the Spec Grimoire check-off. Feature: spec-grimoire, Property 1.
// **Validates: Requirements 18.11**
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import { tickTask } from '../src/shared/specModel';

type Mark = ' ' | '-' | 'x';

interface Item {
  optional: boolean;
  mark: Mark;
  title: string;
}

/** A top-level task and its sub-tasks. A group with no sub-tasks is a leaf. */
interface Group {
  parent: Item;
  subs: Item[];
}

/** One line of the rendered tasks.md. `sub` is undefined for a top-level task. */
interface Row {
  group: number;
  sub: number | undefined;
  lineIndex: number;
}

const MARKS: readonly Mark[] = [' ', '-', 'x'];
const LINE_ENDINGS: readonly string[] = ['\n', '\r\n'];

const title = fc
  .array(fc.stringMatching(/^[A-Za-z0-9]{1,8}$/), { minLength: 1, maxLength: 3 })
  .map((words) => words.join(' '));

const item = fc.record({
  optional: fc.boolean(),
  mark: fc.constantFrom(...MARKS),
  title,
});

const specArbitrary = fc
  .record({
    groups: fc.array(
      fc.record({ parent: item, subs: fc.array(item, { minLength: 0, maxLength: 3 }) }),
      { minLength: 1, maxLength: 4 },
    ),
    eol: fc.constantFrom(...LINE_ENDINGS),
    trailingEol: fc.boolean(),
  })
  // Every generated text has at least one required leaf that is not done.
  .filter((spec) => openRequiredLeaves(spec.groups).length > 0);

/** The line of every top-level task and sub-task, in file order. */
function layout(groups: readonly Group[]): Row[] {
  const rows: Row[] = [];
  let lineIndex = 0;
  groups.forEach((group, g) => {
    rows.push({ group: g, sub: undefined, lineIndex: lineIndex++ });
    group.subs.forEach((_, s) => rows.push({ group: g, sub: s, lineIndex: lineIndex++ }));
  });
  return rows;
}

function itemAt(groups: readonly Group[], row: Row): Item {
  const group = groups[row.group];
  return row.sub === undefined ? group.parent : group.subs[row.sub];
}

/** Required leaf tasks that are not done: no `*`, not `[x]`, and no sub-tasks. */
function openRequiredLeaves(groups: readonly Group[]): Row[] {
  return layout(groups).filter((row) => {
    const isLeaf = row.sub !== undefined || groups[row.group].subs.length === 0;
    const task = itemAt(groups, row);
    return isLeaf && !task.optional && task.mark !== 'x';
  });
}

/** The tasks.md text for these groups, with every line ended by `eol`. */
function render(groups: readonly Group[], eol: string, trailingEol: boolean): string {
  const lines = layout(groups).map((row) => {
    const task = itemAt(groups, row);
    const box = `[${task.mark}]${task.optional ? '*' : ''}`;
    const number = row.group + 1;
    return row.sub === undefined
      ? `- ${box} ${number}. ${task.title}`
      : `  - ${box} ${number}.${row.sub + 1} ${task.title}`;
  });
  return lines.join(eol) + (trailingEol ? eol : '');
}

/** Zero-based indexes of the lines that differ between two texts, comparing each line with its ending. */
function changedLines(before: string, after: string): number[] {
  const a = before.split(/(?<=\n)/);
  const b = after.split(/(?<=\n)/);
  assert.equal(b.length, a.length, 'the number of lines changed');
  const changed: number[] = [];
  a.forEach((line, i) => {
    if (line !== b[i]) {
      changed.push(i);
    }
  });
  return changed;
}

/**
 * The lines that should change when `leaf` is checked off, worked out from the groups alone:
 * the leaf's line, plus its parent's line when the parent is not yet done and every required
 * sub-task is done after the tick. A top-level leaf has no parent.
 */
function expectedChangedLines(groups: readonly Group[], leaf: Row): number[] {
  const rows = layout(groups);
  const expected = [leaf.lineIndex];
  if (leaf.sub !== undefined) {
    const parent = groups[leaf.group];
    const required = parent.subs
      .map((sub, s) => ({ sub, s }))
      .filter(({ sub }) => !sub.optional);
    const allDone = required.every(({ sub, s }) => s === leaf.sub || sub.mark === 'x');
    if (required.length > 0 && allDone && parent.parent.mark !== 'x') {
      const parentRow = rows.find((row) => row.group === leaf.group && row.sub === undefined);
      assert.ok(parentRow !== undefined);
      expected.push(parentRow.lineIndex);
    }
  }
  return expected.sort((a, b) => a - b);
}

test('Feature: spec-grimoire, Property 1: checking off one required leaf task changes only that line and the parents whose required sub-tasks are now all done', () => {
  fc.assert(
    fc.property(specArbitrary, fc.integer({ min: 0, max: 1000 }), (spec, pick) => {
      const text = render(spec.groups, spec.eol, spec.trailingEol);
      const leaves = openRequiredLeaves(spec.groups);
      const leaf = leaves[pick % leaves.length];

      const out = tickTask(text, { lineIndex: leaf.lineIndex, title: itemAt(spec.groups, leaf).title });
      assert.ok(out !== undefined, 'tickTask returned undefined for a required leaf that is not done');

      assert.deepEqual(changedLines(text, out), expectedChangedLines(spec.groups, leaf));
    }),
    { numRuns: 100, seed: 1126 },
  );
});
