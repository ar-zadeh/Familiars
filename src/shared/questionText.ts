// Pure rules for questions: finding a plain-text question at the end of an answer, and keeping
// question text and options to a size the cards can show. Plain TypeScript: no vscode, no DOM.

import { stripMarkdown } from './markdown';
import type { QuestionOption } from './types';

/** A plain-text question is one paragraph of at most this many characters. */
export const QUESTION_PARAGRAPH_MAX = 300;
/** The question text kept in the snapshot. */
export const QUESTION_TEXT_MAX = 2000;
/** The agent's text before the question, kept for the dossier. */
export const QUESTION_CONTEXT_MAX = 4000;
export const QUESTION_OPTIONS_MAX = 8;
export const OPTION_TITLE_MAX = 200;
export const OPTION_DESCRIPTION_MAX = 300;

const LIST_ITEMS_MAX = 8;
const LIST_ITEM_MAX = 200;

interface Block {
  /** The original lines, joined with newlines. */
  text: string;
  kind: 'code' | 'text';
}

/** Splits text at blank lines. A fenced code block is one block, and an unclosed fence runs to the end. */
function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  let current: string[] = [];
  let fence: string | undefined;
  const flush = (kind: Block['kind']): void => {
    if (current.length > 0) {
      blocks.push({ text: current.join('\n'), kind });
      current = [];
    }
  };
  for (const line of text.split(/\r?\n/)) {
    if (fence !== undefined) {
      current.push(line);
      if (line.trim().startsWith(fence)) {
        fence = undefined;
        flush('code');
      }
      continue;
    }
    const open = /^\s*(```|~~~)/.exec(line);
    if (open) {
      flush('text');
      fence = open[1];
      current.push(line);
      continue;
    }
    if (line.trim() === '') {
      flush('text');
    } else {
      current.push(line);
    }
  }
  flush(fence !== undefined ? 'code' : 'text');
  return blocks;
}

const LIST_LINE = /^\s*(?:[-*+]|\d+[.)])\s+\S/;

function isList(block: Block): boolean {
  return block.kind === 'text' && block.text.split('\n').every((line) => LIST_LINE.test(line));
}

function isShortList(block: Block): boolean {
  const lines = block.text.split('\n');
  return isList(block) && lines.length <= LIST_ITEMS_MAX && lines.every((line) => line.trim().length <= LIST_ITEM_MAX);
}

/** A block that can never be a question: a heading, a table, or a quote of more than one line. */
function isStructure(block: Block): boolean {
  if (block.kind === 'code') return true;
  const lines = block.text.split('\n');
  const first = lines[0].trim();
  if (/^#{1,6}\s/.test(first)) return true;
  if (lines.some((line) => /^\s*\|.*\|\s*$/.test(line))) return true;
  if (lines.length > 1 && lines.every((line) => /^\s*>/.test(line))) return true;
  return false;
}

/**
 * The plain-text question at the end of a final answer, and the text before it. The question is
 * the last paragraph, or the paragraph before a trailing short list. It must be one paragraph of
 * at most 300 characters that ends in "?" (a closing bracket or quote may follow).
 */
export function plainTextQuestion(finalText: string): { question: string; before: string } | undefined {
  const blocks = blocksOf(finalText);
  let index = blocks.length - 1;
  if (index < 0) return undefined;
  if (isStructure(blocks[index])) return undefined;
  if (isList(blocks[index])) {
    if (!isShortList(blocks[index])) return undefined;
    index -= 1;
    if (index < 0) return undefined;
  }
  const candidate = blocks[index];
  if (isStructure(candidate) || isList(candidate)) return undefined;
  const flat = candidate.text
    .split('\n')
    .map((line) => stripMarkdown(line))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (flat === '' || flat.length > QUESTION_PARAGRAPH_MAX || !/\?[)"'\u201d\u2019*_]*$/.test(flat)) return undefined;
  const before = blocks
    .slice(0, index)
    .map((block) => block.text)
    .join('\n\n')
    .trim();
  return { question: candidate.text.trim(), before };
}

/** The last `max` characters of a text, cut at a line start when one is near. */
export function tail(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(text.length - max);
  const newline = cut.indexOf('\n');
  return newline >= 0 && newline < 200 ? cut.slice(newline + 1) : cut;
}

function clipText(text: string, max: number): string {
  const flat = text.trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}\u2026` : flat;
}

/** At most 8 options, each with a clipped title and description. Options with an empty title are dropped. */
export function cleanOptions(options: readonly QuestionOption[]): QuestionOption[] {
  const out: QuestionOption[] = [];
  for (const option of options) {
    const title = clipText(typeof option.title === 'string' ? option.title : '', OPTION_TITLE_MAX);
    if (title === '') continue;
    const clean: QuestionOption = { title };
    if (typeof option.description === 'string' && option.description.trim() !== '') {
      clean.description = clipText(option.description, OPTION_DESCRIPTION_MAX);
    }
    if (option.recommended === true) clean.recommended = true;
    out.push(clean);
    if (out.length === QUESTION_OPTIONS_MAX) break;
  }
  return out;
}

/** The question text as the snapshot holds it. */
export function cleanQuestionText(text: string): string {
  return clipText(text, QUESTION_TEXT_MAX);
}
