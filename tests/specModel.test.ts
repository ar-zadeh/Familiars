import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildSpecModel, tickTask } from '../src/shared/specModel';

const FIXTURE = path.join(process.cwd(), 'tests', 'fixtures', 'hook-bridge');

function readFixture(name: string): string {
  return readFileSync(path.join(FIXTURE, name), 'utf8');
}

test('a frozen finished spec folder parses with its real counts', () => {
  const model = buildSpecModel(
    {
      folder: 'hook-bridge',
      requirements: readFixture('requirements.md'),
      isBugfix: false,
      design: readFixture('design.md'),
      tasks: readFixture('tasks.md'),
      configText: readFixture('.config.kiro'),
    },
    false,
  );

  assert.equal(model.requirements.length, 16);
  const criteria = model.requirements.reduce((sum, entry) => sum + entry.criteria.length, 0);
  assert.equal(criteria, 122);
  assert.equal(model.tasks.length, 34);
  assert.equal(model.tasks.filter((task) => !task.optional && task.status === 'done').length, 34);
});

// A parent with one unfinished required child. The optional `*` child stays unfinished.
const TASKS_CRLF = [
  '- [ ] 1. Parent task',
  '  - [x] 1.1 Done child',
  '  - [ ] 1.2 Leaf to tick',
  '  - [ ]* 1.3 Optional child',
  '',
].join('\r\n');

test('tickTask ticks a task and its finished parent, keeping CRLF and the * markers', () => {
  const result = tickTask(TASKS_CRLF, { lineIndex: 2, title: 'Leaf to tick' });

  assert.equal(
    result,
    [
      '- [x] 1. Parent task',
      '  - [x] 1.1 Done child',
      '  - [x] 1.2 Leaf to tick',
      '  - [ ]* 1.3 Optional child',
      '',
    ].join('\r\n'),
  );
});

test('tickTask writes nothing for a task that is no longer in the file', () => {
  assert.equal(tickTask(TASKS_CRLF, { lineIndex: 2, title: 'Task removed from the file' }), undefined);
});
