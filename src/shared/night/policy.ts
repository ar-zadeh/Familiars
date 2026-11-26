// The Workshop_Policy: which permission requests an unattended night crew may be given. Pure: the host
// resolves real paths (links, junctions, 8.3 names) and passes them in. Plain TypeScript, no node: imports.

export type Platform = 'win32' | 'posix';
export type Decision = { accept: true } | { accept: false; reason: string };

function slashes(path: string): string {
  return path.replace(/\\/g, '/');
}

function trimEnd(path: string): string {
  let out = path;
  while (out.length > 1 && out.endsWith('/') && !/^[A-Za-z]:\/$/.test(out)) {
    out = out.slice(0, -1);
  }
  return out;
}

function fold(path: string, platform: Platform): string {
  return platform === 'win32' ? path.toLowerCase() : path;
}

function badSegment(segment: string, platform: Platform): boolean {
  if (segment === '.' || segment === '..' || segment === '') {
    return false;
  }
  if (segment.includes(':')) {
    return true; // alternate data stream or stray drive
  }
  if (/[. ]$/.test(segment)) {
    return true; // Windows drops trailing dots and spaces: `context./x` would mean `context/x`
  }
  if (/~\d/.test(segment)) {
    return true; // an 8.3 short name
  }
  if (platform === 'win32' && /[<>"|?*]/.test(segment)) {
    return true;
  }
  return false;
}

/**
 * Step 1, pure. A normalised absolute path with '/' separators, or undefined when the text cannot name a file
 * in the Workbench. The result may still lie outside it: that is decided on the real path.
 */
export function lexicalTarget(resource: string, workbench: string, platform: Platform): string | undefined {
  if (resource === '' || resource.length > 1024 || resource.includes('\0')) {
    return undefined;
  }
  const raw = slashes(resource);
  if (raw.startsWith('//')) {
    return undefined; // UNC, device and extended paths
  }
  const root = trimEnd(slashes(workbench));
  const driveMatch = /^([A-Za-z]):(.?)/.exec(raw);
  let absolute: boolean;
  let prefix = '';
  let rest: string;
  if (driveMatch !== null && platform === 'win32') {
    if (driveMatch[2] !== '/') {
      return undefined; // drive-relative: C:foo
    }
    absolute = true;
    prefix = `${(driveMatch[1] as string).toUpperCase()}:`;
    rest = raw.slice(3);
  } else if (raw.startsWith('/')) {
    if (platform === 'win32') {
      return undefined; // a rooted path without a drive depends on the current drive
    }
    absolute = true;
    rest = raw.slice(1);
  } else {
    absolute = false;
    rest = raw;
  }

  // Which segments belong to the agent? For an absolute path inside the Workbench, only those after it.
  const rootFolded = fold(root, platform);
  const fullFolded = fold(absolute ? `${prefix}/${rest}` : '', platform);
  const insideLexically = absolute && (fullFolded === rootFolded || fullFolded.startsWith(`${rootFolded}/`));
  const rootSegmentCount = insideLexically ? root.replace(/^[A-Za-z]:/, '').split('/').filter(Boolean).length : 0;

  const segments = rest.split('/');
  const checked = segments.filter((s) => s !== '');
  for (let i = 0; i < checked.length; i += 1) {
    if (absolute && !insideLexically) continue;
    if (i < rootSegmentCount) continue;
    if (badSegment(checked[i] as string, platform)) {
      return undefined;
    }
  }
  if (!absolute && root === '') {
    return undefined;
  }

  const base = absolute ? [] : trimEnd(root).replace(/^[A-Za-z]:/, '').split('/').filter(Boolean);
  const basePrefix = absolute ? prefix : (/^([A-Za-z]:)/.exec(root)?.[1] ?? '').toUpperCase();
  const stack = [...base];
  for (const segment of segments) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (stack.length === 0) return undefined;
      stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return `${basePrefix}/${stack.join('/')}`;
}

/** Step 3, pure. True when `real` is the Workbench or below it, case-insensitive on win32 only. */
export function isInside(root: string, real: string, platform: Platform): boolean {
  const r = fold(trimEnd(slashes(root)), platform);
  const t = fold(trimEnd(slashes(real)), platform);
  return t === r || t.startsWith(`${r}/`);
}

export function isUnderContext(root: string, real: string, platform: Platform): boolean {
  return isInside(`${trimEnd(slashes(root))}/context`, real, platform);
}

/**
 * Steps 1 to 3 together. `targetReal` is the host's real-path result for `lexicalTarget(...)`, or undefined when
 * that was undefined. Accepts only `fs_write` inside the Workbench and outside `context/`.
 */
export function decidePermission(a: {
  capability: string;
  targetReal: string | undefined;
  workbenchReal: string;
  platform: Platform;
}): Decision {
  if (a.capability !== 'fs_write') {
    return { accept: false, reason: `${a.capability || 'that tool'} is not allowed for the night crew` };
  }
  if (a.targetReal === undefined) {
    return { accept: false, reason: 'that path cannot name a file in the workbench' };
  }
  if (!isInside(a.workbenchReal, a.targetReal, a.platform)) {
    return { accept: false, reason: 'that path is outside the workbench' };
  }
  if (isUnderContext(a.workbenchReal, a.targetReal, a.platform)) {
    return { accept: false, reason: 'context/ is read-only' };
  }
  return { accept: true };
}