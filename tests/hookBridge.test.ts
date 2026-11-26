import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runCheck } from '../src/extension/night/runCheck';
import { staticCheck } from '../src/shared/night/staticCheck';
import { runtimeFolder, runtimeKey } from '../src/shared/runtimeKey';

const bridgePath = path.join(process.cwd(), 'dist', 'hook-bridge.cjs');
const fixturesDir = path.join(process.cwd(), 'tests', 'fixtures', 'kiro-hooks');
/** Kills the bridge after this long, so a hang fails the test with a clear result. */
const BRIDGE_TIMEOUT_MS = 10000;
const TEST_TIMEOUT_MS = 15000;

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** A real kiro-hooks payload from the recordings, with `cwd` set to the temp workspace root. */
function fixturePayload(name: string, cwd: string): Record<string, unknown> {
  const wrapper = JSON.parse(readFileSync(path.join(fixturesDir, name), 'utf8')) as {
    payload: Record<string, unknown>;
  };
  return { ...wrapper.payload, cwd };
}

function runBridge(category: string, payload: unknown, cwd: string): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bridgePath, category], {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: BRIDGE_TIMEOUT_MS,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    // The bridge may exit before it reads all of its input. The exit code and output checks
    // report that, so the stdin error is not handled here.
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(JSON.stringify(payload));
  });
}

function makeRoot(): string {
  const root = path.join(tmpdir(), `kiro-familiars-bridge-test-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  return root;
}

function removeRoot(root: string): void {
  rmSync(root, { recursive: true, force: true });
  rmSync(runtimeFolder(root), { recursive: true, force: true });
}

/** Writes a fresh heartbeat for `root` into its Runtime_Folder. */
function writeHeartbeat(root: string, approvalGate: boolean, panelOpen: boolean): void {
  const folder = runtimeFolder(root);
  mkdirSync(folder, { recursive: true });
  const heartbeat = { at: Date.now(), pid: process.pid, approvalGate, panelOpen };
  writeFileSync(path.join(folder, 'heartbeat.json'), JSON.stringify(heartbeat));
}

test('with no heartbeat the bridge exits 0 and prints and writes nothing', { timeout: TEST_TIMEOUT_MS }, async () => {
  const root = makeRoot();
  try {
    const result = await runBridge('read', fixturePayload('PreToolUse-read.json', root), root);

    assert.equal(result.code, 0);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, '');
    assert.equal(existsSync(runtimeFolder(root)), false);
  } finally {
    removeRoot(root);
  }
});

test('with a fresh heartbeat the bridge appends exactly one event line and prints nothing', { timeout: TEST_TIMEOUT_MS }, async () => {
  const root = makeRoot();
  try {
    writeHeartbeat(root, true, true);
    const payload = fixturePayload('PreToolUse-read.json', root);

    const result = await runBridge('read', payload, root);

    assert.equal(result.code, 0);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, '');
    const text = readFileSync(path.join(runtimeFolder(root), 'events.jsonl'), 'utf8');
    // One line, ending in a line break, so the split gives the line and then an empty string.
    const lines = text.split('\n');
    assert.equal(lines.length, 2);
    assert.equal(lines[1], '');
    const event = JSON.parse(lines[0]) as Record<string, unknown>;
    assert.equal(event.ev, 'hook');
    assert.equal(event.sid, payload.session_id);
  } finally {
    removeRoot(root);
  }
});

test('a write PreToolUse copies the target file before the tool changes it', { timeout: TEST_TIMEOUT_MS }, async () => {
  const root = makeRoot();
  try {
    writeHeartbeat(root, true, true);
    const target = path.join(root, 'hello.txt');
    const original = Buffer.from('hello\n', 'utf8');
    writeFileSync(target, original);
    const payload = fixturePayload('PreToolUse-write.json', root);

    const result = await runBridge('write', payload, root);
    assert.equal(result.code, 0);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, '');

    // The tool changes the file after the hook has returned.
    writeFileSync(target, 'changed by the tool\n');

    const turnDir = path.join(runtimeFolder(root), 'baselines', String(payload.session_id), '1');
    const index = JSON.parse(readFileSync(path.join(turnDir, 'index.json'), 'utf8')) as unknown;
    assert.deepEqual(index, [{ path: 'hello.txt', existed: true, size: original.length }]);

    // The copy is named by the first 16 hex digits of the SHA-256 of the relative path.
    const copyName = createHash('sha256').update('hello.txt').digest('hex').slice(0, 16);
    assert.deepEqual(readFileSync(path.join(turnDir, `${copyName}.bin`)), original);
  } finally {
    removeRoot(root);
  }
});

test('a PermissionRequest with the panel closed exits 0 at once with no output', { timeout: TEST_TIMEOUT_MS }, async () => {
  const root = makeRoot();
  try {
    writeHeartbeat(root, true, false);

    const result = await runBridge('permission', fixturePayload('PermissionRequest-fs_write.json', root), root);

    assert.equal(result.code, 0);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, '');
    assert.equal(existsSync(path.join(runtimeFolder(root), 'events.jsonl')), false);
  } finally {
    removeRoot(root);
  }
});

test('on Windows, runtimeKey gives the same key for C:\\Repo and c:/repo/', { skip: process.platform !== 'win32' }, () => {
  assert.equal(runtimeKey('C:\\Repo'), runtimeKey('c:/repo/'));
});

// ---- The night game validator (the row for it in .kiro/steering/testing.md) ----

const runCheckPath = path.join(process.cwd(), 'dist', 'night-runcheck.cjs');
const sampleDir = path.join(process.cwd(), 'src', 'shared', 'night', 'sample', 'moth-meadow');
const testManifest = '{"id":"test-game","title":"Test","blurb":"A test.","created":"2026-11-25","apiVersion":1,"designNote":"A test."}';

test('night validator: the sample game passes the static check and the run check', { timeout: TEST_TIMEOUT_MS }, async () => {
  const manifest = readFileSync(path.join(sampleDir, 'manifest.json'), 'utf8');
  const source = readFileSync(path.join(sampleDir, 'game.js'), 'utf8');
  assert.deepEqual(staticCheck(manifest, source).failures, []);
  const report = await runCheck(source, { childPath: runCheckPath });
  assert.deepEqual(report.failures, []);
  assert.equal(report.ok, true);
});

test('night validator: a game that uses fetch fails', () => {
  const report = staticCheck(testManifest, 'export function create(api) { fetch("http://example.invalid"); return {}; }');
  assert.equal(report.ok, false);
  assert.ok(report.failures.some((f) => f.code === 'BANNED_WORD' && f.message.includes('fetch')));
});

test('night validator: a game that throws when clicked fails', { timeout: TEST_TIMEOUT_MS }, async () => {
  const source =
    'export function create(api) { api.canvas.getContext("2d").fillRect(0, 0, 1, 1); ' +
    'api.on("pointerdown", () => { throw new Error("boom"); }); return {}; }';
  assert.equal(staticCheck(testManifest, source).ok, true);
  const report = await runCheck(source, { childPath: runCheckPath });
  assert.equal(report.ok, false);
  assert.ok(report.failures.some((f) => f.message.includes('boom')));
});
