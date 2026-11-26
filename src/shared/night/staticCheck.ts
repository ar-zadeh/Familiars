// The Night Workshop's Static_Check: manifest schema, size caps, the single `export function create`,
// banned words and text, and `assembleGame`, the one function that makes the text that runs.
// It is a filter in front of the sealed frame, not the safety wall itself. Plain TypeScript.

import { LIMITS } from './types';

export interface GameManifest {
  id: string;
  title: string;
  blurb: string;
  /** ISO date. */
  created: string;
  apiVersion: 1;
  designNote: string;
}

export interface CheckFailure {
  code: string;
  message: string;
  line?: number;
}

export interface CheckReport {
  ok: boolean;
  failures: CheckFailure[];
}

const MANIFEST_FIELDS = ['id', 'title', 'blurb', 'created', 'apiVersion', 'designNote'] as const;
const MANIFEST_ID = /^[a-z0-9-]{3,48}$/;

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function fail(code: string, message: string, line?: number): CheckFailure {
  return line === undefined ? { code, message } : { code, message, line };
}

export function parseManifest(
  text: string,
): { ok: true; manifest: GameManifest } | { ok: false; failure: CheckFailure } {
  if (byteLength(text) > LIMITS.manifestBytes) {
    return { ok: false, failure: fail('MANIFEST_SIZE', `manifest.json is over ${LIMITS.manifestBytes} bytes`) };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, failure: fail('MANIFEST_JSON', 'manifest.json is not valid JSON') };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, failure: fail('MANIFEST_FIELD', 'manifest.json must be a JSON object') };
  }
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!(MANIFEST_FIELDS as readonly string[]).includes(key)) {
      return { ok: false, failure: fail('MANIFEST_FIELD', `manifest.json has an unknown field "${key.slice(0, 40)}"`) };
    }
  }
  const text1 = (key: string, min: number, max: number): string | undefined => {
    const v = obj[key];
    return typeof v === 'string' && v.length >= min && v.length <= max ? v : undefined;
  };
  const id = obj.id;
  if (typeof id !== 'string' || !MANIFEST_ID.test(id)) {
    return { ok: false, failure: fail('MANIFEST_FIELD', '"id" must be 3 to 48 lower case letters, digits and dashes') };
  }
  const title = text1('title', 1, LIMITS.title);
  if (title === undefined) {
    return { ok: false, failure: fail('MANIFEST_FIELD', `"title" must be a string of 1 to ${LIMITS.title} characters`) };
  }
  const blurb = text1('blurb', 1, LIMITS.blurb);
  if (blurb === undefined) {
    return { ok: false, failure: fail('MANIFEST_FIELD', `"blurb" must be a string of 1 to ${LIMITS.blurb} characters`) };
  }
  const designNote = text1('designNote', 1, LIMITS.designNote);
  if (designNote === undefined) {
    return {
      ok: false,
      failure: fail('MANIFEST_FIELD', `"designNote" must be a string of 1 to ${LIMITS.designNote} characters`),
    };
  }
  const created = obj.created;
  if (typeof created !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(created) || Number.isNaN(Date.parse(created))) {
    return { ok: false, failure: fail('MANIFEST_FIELD', '"created" must be an ISO date such as 2026-10-31') };
  }
  if (obj.apiVersion !== 1) {
    return { ok: false, failure: fail('MANIFEST_FIELD', '"apiVersion" must be the number 1') };
  }
  return { ok: true, manifest: { id, title, blurb, created, apiVersion: 1, designNote } };
}

/** The 23 whole words of Requirement 9.3. */
export const BANNED_WORDS: readonly string[] = [
  'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'eval', 'Worker', 'SharedWorker',
  'WebAssembly', 'localStorage', 'sessionStorage', 'indexedDB', 'cookie', 'cookies', 'document', 'window', 'self',
  'globalThis', 'parent', 'opener', 'frames', 'postMessage', 'sendBeacon',
];

const WORD_EDGE_BEFORE = '(?<![A-Za-z0-9_$])';
const WORD_EDGE_AFTER = '(?![A-Za-z0-9_$])';

function wordRegex(word: string): RegExp {
  return new RegExp(`${WORD_EDGE_BEFORE}${word}${WORD_EDGE_AFTER}`, 'g');
}

const CREATE_LINE = /^[ \t]*export[ \t]+function[ \t]+create[ \t]*\(/gm;

const BANNED_TEXT: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: 'import(', re: /(?<![A-Za-z0-9_$])import\s*\(/g },
  { label: 'new Function', re: /(?<![A-Za-z0-9_$])new\s+Function(?![A-Za-z0-9_$])/g },
  { label: 'Function(', re: /(?<![A-Za-z0-9_$])Function\s*\(/g },
  { label: '.constructor', re: /\.\s*constructor(?![A-Za-z0-9_$])/g },
  { label: '<script', re: /<script/gi },
  { label: '<iframe', re: /<iframe/gi },
  { label: 'top.', re: /(?<![A-Za-z0-9_$.])top\s*\./g },
];

function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

const MAX_PER_CODE = 5;

/** Manifest schema, sizes, export form, banned words and banned text. Never runs the game. */
export function staticCheck(manifestText: string, sourceText: string): CheckReport {
  const failures: CheckFailure[] = [];
  const counts = new Map<string, number>();
  const add = (f: CheckFailure): void => {
    const n = counts.get(f.code) ?? 0;
    counts.set(f.code, n + 1);
    if (n < MAX_PER_CODE) {
      failures.push(f);
    }
  };

  const manifest = parseManifest(manifestText);
  if (!manifest.ok) {
    add(manifest.failure);
  }
  if (byteLength(sourceText) > LIMITS.sourceBytes) {
    add(fail('SOURCE_SIZE', `game.js is over ${LIMITS.sourceBytes} bytes`));
  }

  const creates = [...sourceText.matchAll(CREATE_LINE)];
  if (creates.length !== 1) {
    add(
      fail(
        'NO_CREATE',
        creates.length === 0
          ? 'game.js needs exactly one line "export function create(api) {"'
          : 'game.js has more than one "export function create("',
      ),
    );
  }
  const createStart = creates.length === 1 ? (creates[0] as RegExpMatchArray).index ?? -1 : -1;

  for (const m of sourceText.matchAll(wordRegex('import'))) {
    add(fail('IMPORT', 'import is not allowed', lineOf(sourceText, m.index ?? 0)));
  }
  for (const m of sourceText.matchAll(wordRegex('export'))) {
    const at = m.index ?? 0;
    const insideCreate = createStart >= 0 && at >= createStart && at < createStart + 40 &&
      sourceText.slice(createStart, at).trim() === '';
    if (!insideCreate) {
      add(fail('EXPORT', 'export is only allowed in "export function create("', lineOf(sourceText, at)));
    }
  }
  for (const word of BANNED_WORDS) {
    for (const m of sourceText.matchAll(wordRegex(word))) {
      add(fail('BANNED_WORD', `"${word}" is not allowed`, lineOf(sourceText, m.index ?? 0)));
    }
  }
  for (const { label, re } of BANNED_TEXT) {
    for (const m of sourceText.matchAll(re)) {
      add(fail('BANNED_TEXT', `"${label}" is not allowed`, lineOf(sourceText, m.index ?? 0)));
    }
  }
  for (const m of sourceText.matchAll(/<\/script|<!--/gi)) {
    add(fail('EMBED', `"${m[0]}" cannot sit in an inline script`, lineOf(sourceText, m.index ?? 0)));
  }
  for (const m of sourceText.matchAll(/\\[ux]/g)) {
    add(fail('ESCAPE', 'a \\u or \\x escape is not allowed; write the character itself', lineOf(sourceText, m.index ?? 0)));
  }
  return { ok: failures.length === 0, failures };
}

/** One line per failure, `CODE line N: message`, at most 4096 bytes. */
export function formatReport(failures: readonly CheckFailure[]): string {
  let out = '';
  for (const f of failures) {
    const line = `${f.code}${f.line === undefined ? '' : ` line ${f.line}`}: ${f.message}\n`;
    if (byteLength(out + line) > LIMITS.reportBytes) {
      out += '... (more failures not shown)\n';
      break;
    }
    out += line;
  }
  return out;
}

/** The names the wrapper passes as arguments. The game sees the bootstrap's (or the Run_Check's) versions. */
export const TIMER_PARAMS = [
  'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
] as const;

/** Names the wrapper shadows with `undefined`: nobody passes them. */
export const SHADOWED_PARAMS = [
  'window', 'self', 'top', 'parent', 'frames', 'opener', 'globalThis', 'document', 'Function', 'Worker', 'fetch',
  'XMLHttpRequest', 'WebSocket', 'localStorage', 'sessionStorage', 'indexedDB', 'postMessage',
] as const;

/**
 * The text that runs, as one function expression (never a call): the game text with `export ` removed from the
 * one statement, inside a strict function whose parameters shadow the escape APIs. The caller invokes it with the
 * six timer functions and gets `create` back. The Run_Check, the Frame_Builder and the pages build all use it.
 */
export function assembleGame(sourceText: string): string {
  const body = sourceText.replace(/^([ \t]*)export[ \t]+(function[ \t]+create[ \t]*\()/m, '$1$2');
  const params = [...TIMER_PARAMS, ...SHADOWED_PARAMS].join(', ');
  return `(function (${params}) {\n"use strict";\n${body}\n;return create;\n})`;
}