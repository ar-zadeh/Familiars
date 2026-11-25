import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createStreamParser } from '../src/extension/streamParser';
import type { StreamEvent } from '../src/extension/streamParser';

function parseRecording(name: string): StreamEvent[] {
  const file = path.join(process.cwd(), 'tests', 'fixtures', 'kiro-cli', name);
  const parser = createStreamParser();
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line) => parser.parse(line));
}

test('a recorded run gives its session id, a tool event with a file path and a successful finish', () => {
  const events = parseRecording('stream.jsonl');

  const session = events.find((event) => event.type === 'session');
  assert.ok(session && session.type === 'session');
  assert.match(session.sessionId, /^sess_[0-9a-f-]{36}$/);

  const read = events.find((event) => event.type === 'tool' && event.files.length > 0);
  assert.ok(read && read.type === 'tool');
  assert.equal(read.kind, 'reading');
  assert.ok(read.files[0].endsWith('hello.txt'));

  const finished = events.find((event) => event.type === 'finished');
  assert.ok(finished && finished.type === 'finished');
  assert.equal(finished.success, true);
  assert.equal(finished.sessionId, session.sessionId);
});

test('a line that is not JSON gives no events', () => {
  assert.deepEqual(createStreamParser().parse('Warning: something printed a plain line'), []);
});
