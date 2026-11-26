// The file system NightStore: everything under <globalStorage>/night-workshop. The extension host writes here;
// the night crew can write only inside workbench/ (and not context/), by the Workshop_Policy.

import fs from 'node:fs/promises';
import path from 'node:path';
import { isFailedId, isGameId } from '../../shared/night/nightIndex';
import type { NightFile, NightStore } from '../../shared/night/nightRun';

const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const RELATIVE = /^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/)*[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** Reads at most `max` bytes of a regular file. Missing or not a regular file gives undefined. */
async function readCapped(file: string, max: number): Promise<NightFile | undefined> {
  let handle: fs.FileHandle | undefined;
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile()) {
      return undefined;
    }
    if (stat.size > max) {
      return { text: '', oversize: true };
    }
    handle = await fs.open(file, 'r');
    const buffer = Buffer.alloc(max + 1);
    const { bytesRead } = await handle.read(buffer, 0, max + 1, 0);
    if (bytesRead > max) {
      return { text: '', oversize: true };
    }
    return { text: buffer.subarray(0, bytesRead).toString('utf8'), oversize: false };
  } catch {
    return undefined;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

export function createNightStore(root: string): NightStore {
  const workbench = path.join(root, 'workbench');
  const folderOf = (kind: 'game' | 'failed', id: string): string => {
    const ok = kind === 'game' ? isGameId(id) : isFailedId(id);
    if (!ok) {
      throw new Error('that id is not a night game id');
    }
    return path.join(root, kind === 'game' ? 'games' : 'failed', id);
  };
  const writeFiles = async (dir: string, files: Record<string, string>): Promise<void> => {
    for (const [name, text] of Object.entries(files)) {
      if (!RELATIVE.test(name)) {
        throw new Error(`bad file name: ${name.slice(0, 40)}`);
      }
      const file = path.join(dir, ...name.split('/'));
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, text, 'utf8');
    }
  };

  return {
    async readIndex() {
      try {
        return await fs.readFile(path.join(root, 'index.json'), 'utf8');
      } catch {
        return undefined;
      }
    },
    async writeIndex(text) {
      await fs.mkdir(root, { recursive: true });
      const tmp = path.join(root, 'index.json.tmp');
      await fs.writeFile(tmp, text, 'utf8');
      await fs.rename(tmp, path.join(root, 'index.json'));
    },
    async prepareWorkbench(files) {
      await fs.rm(workbench, { recursive: true, force: true });
      await fs.mkdir(workbench, { recursive: true });
      await writeFiles(workbench, files);
    },
    async readWorkbenchFile(name, maxBytes) {
      if (!FILE_NAME.test(name)) {
        return undefined;
      }
      return readCapped(path.join(workbench, name), maxBytes);
    },
    async readGameFile(kind, id, name, maxBytes) {
      if (!FILE_NAME.test(name)) {
        return undefined;
      }
      return readCapped(path.join(folderOf(kind, id), name), maxBytes);
    },
    async writeFolder(kind, id, files) {
      const target = folderOf(kind, id);
      const tmp = `${target}.tmp`;
      await fs.rm(tmp, { recursive: true, force: true });
      await fs.mkdir(tmp, { recursive: true });
      await writeFiles(tmp, files);
      await fs.rm(target, { recursive: true, force: true });
      await fs.rename(tmp, target);
    },
    async removeFolder(kind, id) {
      await fs.rm(folderOf(kind, id), { recursive: true, force: true });
    },
  };
}