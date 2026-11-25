import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MAX_FILE_BYTES, captureBaseline, collectChanges } from '../src/extension/baseline';
import { undoChanges } from '../src/extension/rollback';

const SCOPE = { folder: '', otherFolders: [] };

/** Runs `body` in a fresh temp workspace and removes it afterwards. */
async function inWorkspace(body: (root: string) => Promise<void>): Promise<void> {
  const root = mkdtempSync(path.join(tmpdir(), 'kf-rollback-'));
  try {
    await body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function put(root: string, rel: string, data: Buffer | string): void {
  const file = path.join(root, ...rel.split('/'));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, data);
}

function read(root: string, rel: string): Buffer {
  return readFileSync(path.join(root, ...rel.split('/')));
}

test('undo restores the modified and the deleted file byte for byte and removes only the created file', async () => {
  await inWorkspace(async (root) => {
    const modified = Buffer.from('one\r\ntwo\nthree\n');
    const deleted = Buffer.from([0, 1, 2, 255, 13, 10, 200, 0]);
    put(root, 'src/modified.txt', modified);
    put(root, 'src/deleted.bin', deleted);
    put(root, 'src/untouched.txt', 'stays\n');

    const baseline = await captureBaseline({ root, scope: SCOPE, source: 'memory' });

    // The agent modifies one file, creates one and deletes one.
    put(root, 'src/modified.txt', 'one\ntwo changed\nthree\nfour\n');
    put(root, 'src/created.txt', 'new file\n');
    rmSync(path.join(root, 'src', 'deleted.bin'));

    const collected = await collectChanges(baseline, ['src/modified.txt', 'src/created.txt', 'src/deleted.bin']);
    assert.deepEqual(
      collected.files.map((file) => [file.path, file.kind]),
      [
        ['src/created.txt', 'created'],
        ['src/deleted.bin', 'deleted'],
        ['src/modified.txt', 'modified'],
      ],
    );
    assert.equal(collected.undoable, true);

    const report = await undoChanges(baseline, collected.files);
    assert.deepEqual(report.failed, []);
    assert.deepEqual(report.removed, ['src/created.txt']);
    assert.deepEqual([...report.restored].sort(), ['src/deleted.bin', 'src/modified.txt']);

    assert.ok(read(root, 'src/modified.txt').equals(modified));
    assert.ok(read(root, 'src/deleted.bin').equals(deleted));
    assert.equal(existsSync(path.join(root, 'src', 'created.txt')), false);
    assert.equal(read(root, 'src/untouched.txt').toString(), 'stays\n');
  });
});

test('a file too big to store that the agent changes is not deleted or rewritten, and is reported as not undone', async () => {
  await inWorkspace(async (root) => {
    put(root, 'big.bin', Buffer.alloc(MAX_FILE_BYTES + 1, 7));

    const baseline = await captureBaseline({ root, scope: SCOPE, source: 'memory' });
    const changed = Buffer.alloc(MAX_FILE_BYTES + 10, 9);
    put(root, 'big.bin', changed);

    const collected = await collectChanges(baseline, ['big.bin']);
    assert.equal(collected.files.length, 1);
    assert.equal(collected.files[0].path, 'big.bin');
    assert.equal(collected.files[0].restorable, false);
    assert.equal(collected.undoable, false);

    const report = await undoChanges(baseline, collected.files);
    assert.deepEqual(report.restored, []);
    assert.deepEqual(report.removed, []);
    assert.deepEqual(
      report.failed.map((entry) => entry.path),
      ['big.bin'],
    );
    assert.ok(read(root, 'big.bin').equals(changed));
  });
});

test('a Latin-1 file comes back byte for byte', async () => {
  await inWorkspace(async (root) => {
    // "caf\xe9" and accented letters in Latin-1: not valid UTF-8.
    const latin1 = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a, 0xe0, 0xe8, 0xfc, 0x0d, 0x0a]);
    put(root, 'menu.txt', latin1);

    const baseline = await captureBaseline({ root, scope: SCOPE, source: 'memory' });
    put(root, 'menu.txt', 'caf\u00e9 in UTF-8\n');

    const collected = await collectChanges(baseline, ['menu.txt']);
    const report = await undoChanges(baseline, collected.files);

    assert.deepEqual(report.failed, []);
    assert.deepEqual(report.restored, ['menu.txt']);
    assert.ok(read(root, 'menu.txt').equals(latin1));
  });
});

// On Linux readme.md and README.md are two files, so this only runs where the disk ignores case.
test(
  'a case-only rename is restored under its original name and is never deleted',
  { skip: process.platform !== 'win32' && process.platform !== 'darwin' },
  async () => {
    await inWorkspace(async (root) => {
      const original = Buffer.from('# room\r\nbytes\n');
      put(root, 'room/readme.md', original);

      const baseline = await captureBaseline({ root, scope: SCOPE, source: 'memory' });
      renameSync(path.join(root, 'room', 'readme.md'), path.join(root, 'room', 'README.md'));

      const collected = await collectChanges(baseline, ['room/README.md']);
      assert.deepEqual(
        collected.files.map((file) => [file.path, file.kind, file.renamedFrom]),
        [['room/README.md', 'modified', 'room/readme.md']],
      );

      const report = await undoChanges(baseline, collected.files);
      assert.deepEqual(report.failed, []);
      assert.deepEqual(report.removed, []);
      assert.deepEqual(readdirSync(path.join(root, 'room')), ['readme.md']);
      assert.ok(read(root, 'room/readme.md').equals(original));
    });
  },
);
