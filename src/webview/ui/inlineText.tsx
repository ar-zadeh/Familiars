// Task titles come from tasks.md and carry a little inline markdown. The Book shows them as plain
// text, with `code` spans in the mono face and no backticks. Everything else is stripped.

import { Fragment, type ReactNode } from 'react';

/** One run of a title: plain text, or the inside of a `code` span. */
export interface InlinePart {
  code: boolean;
  text: string;
}

/** Removes images, links, bold, italic and strike marks from text that has no code spans in it. */
function stripMarks(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(?<![\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])/g, '$1')
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '$1');
}

/** Splits a title into plain and code runs. Empty runs are dropped, and the text is never empty-handed. */
export function inlineParts(source: string): InlinePart[] {
  const parts: InlinePart[] = [];
  source.split(/`([^`]+)`/).forEach((piece, index) => {
    const code = index % 2 === 1;
    const text = code ? piece : stripMarks(piece);
    if (text !== '') parts.push({ code, text });
  });
  return parts;
}

/** The title as one plain string, for a tooltip. */
export function plainText(source: string): string {
  return inlineParts(source)
    .map((part) => part.text)
    .join('');
}

/** A path or a call breaks after these marks, so a long code token wraps at a sensible place. */
const SOFT_BREAK = /(?<=[/._\-:,])/;

/** A title with its `code` spans set as inline code. */
export function InlineText({ text }: { text: string }) {
  const nodes: ReactNode[] = inlineParts(text).map((part, index) =>
    part.code ? (
      <code key={index} className="inline-code">
        {part.text.split(SOFT_BREAK).map((piece, at) => (
          <Fragment key={at}>
            {at > 0 ? <wbr /> : null}
            {piece}
          </Fragment>
        ))}
      </code>
    ) : (
      <Fragment key={index}>{part.text}</Fragment>
    ),
  );
  return <>{nodes}</>;
}
