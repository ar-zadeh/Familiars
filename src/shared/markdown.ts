// Simple markdown for an agent's report: a block parser the dossier renders with React elements,
// a function that strips the syntax for one-line summaries, and a word-boundary clip. Plain
// TypeScript: no vscode, no DOM, no node: imports. It reads only what agents write in practice:
// headings, paragraphs, bullet and numbered lists, fenced code, bold, italic and inline code.

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'bold'; children: Inline[] }
  | { kind: 'italic'; children: Inline[] };

export type Block =
  | { kind: 'heading'; level: number; inline: Inline[] }
  | { kind: 'paragraph'; inline: Inline[] }
  | { kind: 'list'; ordered: boolean; start: number; items: Inline[][] }
  | { kind: 'code'; text: string };

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*(\d+)[.)]\s+(.*)$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;

/** Parses the inline marks of one line of text. An unmatched mark stays as plain text. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let plain = '';
  const flush = (): void => {
    if (plain !== '') {
      out.push({ kind: 'text', text: plain });
      plain = '';
    }
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > i + 1) {
        flush();
        out.push({ kind: 'code', text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if ((ch === '*' || ch === '_') && text[i + 1] === ch) {
      const end = text.indexOf(ch + ch, i + 2);
      if (end > i + 2) {
        flush();
        out.push({ kind: 'bold', children: parseInline(text.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if (ch === '*' || (ch === '_' && (i === 0 || /\W/.test(text[i - 1])))) {
      const end = text.indexOf(ch, i + 1);
      if (end > i + 1 && text[i + 1] !== ' ' && (ch === '*' || end + 1 >= text.length || /\W/.test(text[end + 1]))) {
        flush();
        out.push({ kind: 'italic', children: parseInline(text.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (ch === '[') {
      // A link shows its text only: the dossier never navigates.
      const close = text.indexOf('](', i + 1);
      const end = close > i ? text.indexOf(')', close + 2) : -1;
      if (close > i && end > close) {
        plain += text.slice(i + 1, close);
        i = end + 1;
        continue;
      }
    }
    plain += ch;
    i += 1;
  }
  flush();
  return out;
}

/** Parses markdown text into blocks. Never throws. */
export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: Extract<Block, { kind: 'list' }> | undefined;
  const endParagraph = (): void => {
    if (paragraph.length > 0) {
      blocks.push({ kind: 'paragraph', inline: parseInline(paragraph.join(' ')) });
      paragraph = [];
    }
  };
  const endList = (): void => {
    list = undefined;
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (FENCE.test(line)) {
      endParagraph();
      endList();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !FENCE.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      blocks.push({ kind: 'code', text: code.join('\n') });
      continue;
    }
    if (line.trim() === '') {
      endParagraph();
      // A blank line does not end a list: numbered findings are often separated by one.
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      endParagraph();
      endList();
      blocks.push({ kind: 'heading', level: heading[1].length, inline: parseInline(heading[2]) });
      continue;
    }
    if (RULE.test(line)) {
      endParagraph();
      endList();
      continue;
    }
    const numbered = NUMBERED.exec(line);
    const bullet = numbered ? null : BULLET.exec(line);
    if (numbered || bullet) {
      endParagraph();
      const ordered = numbered !== null;
      const itemText = numbered ? numbered[2] : (bullet as RegExpExecArray)[1];
      if (list === undefined || list.ordered !== ordered) {
        list = { kind: 'list', ordered, start: numbered ? Number(numbered[1]) : 1, items: [] };
        blocks.push(list);
      }
      list.items.push(parseInline(itemText));
      continue;
    }
    if (list !== undefined && /^\s+\S/.test(line)) {
      // An indented line continues the item above it.
      list.items[list.items.length - 1].push(...parseInline(` ${line.trim()}`));
      continue;
    }
    endList();
    paragraph.push(line.trim());
  }
  endParagraph();
  return blocks;
}

/** One line of markdown as plain text: no heading marks, list markers, emphasis, backticks or link syntax. */
export function stripMarkdown(line: string): string {
  const flat = (parts: Inline[]): string =>
    parts.map((part) => (part.kind === 'text' || part.kind === 'code' ? part.text : flat(part.children))).join('');
  const body = line
    .replace(/^\s{0,3}#{1,6}\s+/, '')
    .replace(/^\s*>\s?/, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '');
  return flat(parseInline(body)).replace(/\s+/g, ' ').trim();
}

/** Clips text to `max` characters at a word boundary, adding an ellipsis. Text that fits is returned as it is. */
export function clipAtWord(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) {
    return flat;
  }
  const room = flat.slice(0, max - 1);
  const space = room.lastIndexOf(' ');
  // A single very long word is cut where it stands.
  const cut = space >= Math.floor(max / 3) ? room.slice(0, space) : room;
  return `${cut.replace(/[\s,;:.\-\u2013\u2014]+$/, '')}\u2026`;
}
