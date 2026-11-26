// Real-path resolution for the Workshop_Policy: the deepest existing ancestor is resolved through links,
// junctions and (on Windows) 8.3 short names, and the part that does not exist yet is appended unchanged.

import fs from 'node:fs';
import path from 'node:path';

function native(target: string): Promise<string> {
  return new Promise((resolve, reject) => {
    fs.realpath.native(target, (error, resolved) => (error !== null ? reject(error) : resolve(resolved)));
  });
}

/** The real path of `target`, which may not exist yet (a write may create it). */
export async function realPath(target: string): Promise<string> {
  const rest: string[] = [];
  let current = path.resolve(target);
  for (let guard = 0; guard < 64; guard += 1) {
    try {
      const real = await native(current);
      return rest.length === 0 ? real : path.join(real, ...rest.reverse());
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        throw error;
      }
      const parent = path.dirname(current);
      if (parent === current) {
        throw error;
      }
      rest.push(path.basename(current));
      current = parent;
    }
  }
  throw new Error('path too deep');
}