import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createStreamParser } from '../src/extension/streamParser';
import type { StreamEvent } from '../src/extension/streamParser';

/** The recorded `kiro-cli acp` run: one {dir, msg} per line. Only what the agent sent is parsed. */
function parseAcpRecording(): StreamEvent[] {
  const file = path.join(process.cwd(), 'tests', 'fixtures', 'kiro-cli', 'acp-spec.jsonl');
  const parser = createStreamParser();
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as { dir: string; msg: unknown })
    .filter((entry) => entry.dir === '<<')
    .flatMap((entry) => parser.parseRpc(entry.msg));
}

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

test('a recorded ACP run gives its questions with their options, and the phase gates', () => {
  const questions = parseAcpRecording().filter((event) => event.type === 'question');
  assert.ok(questions.length >= 5);

  const first = questions[0];
  assert.ok(first && first.type === 'question');
  assert.equal(first.source, 'user-input');
  assert.equal(first.id, '1');
  assert.match(first.text, /new feature or a bugfix/);
  assert.deepEqual(
    first.options.map((option) => option.title),
    ['Build a Feature', 'Fix a Bug', 'Quick Spec'],
  );
  assert.equal(first.options[0].recommended, true);
  assert.ok(first.options[0].description);

  const gate = questions.find((event) => event.type === 'question' && event.text === 'Review the requirements, then:');
  assert.ok(gate && gate.type === 'question');
  assert.deepEqual(
    gate.options.map((option) => option.title),
    ['Continue to design phase'],
  );
});

test('a recorded ACP run gives a spec checkpoint with the spec, the phase and the file', () => {
  const checkpoint = parseAcpRecording().find((event) => event.type === 'spec-checkpoint');
  assert.ok(checkpoint && checkpoint.type === 'spec-checkpoint');
  assert.equal(checkpoint.spec, 'tiny-greet');
  assert.equal(checkpoint.phase, 'requirements');
  assert.ok(checkpoint.path.endsWith('requirements.md'));
});
