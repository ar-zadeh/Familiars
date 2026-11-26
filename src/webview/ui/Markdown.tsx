// An agent's report as simple markdown: headings, paragraphs, bullet and numbered lists, code
// blocks, bold, italic and inline code. Built from React elements, never from HTML strings.

import { Fragment, useMemo, type ReactNode } from 'react';
import { parseInline, parseMarkdown } from '../../shared/markdown';
import type { Inline } from '../../shared/markdown';

function inline(parts: readonly Inline[]): ReactNode {
  return parts.map((part, index) => {
    switch (part.kind) {
      case 'text':
        return <Fragment key={index}>{part.text}</Fragment>;
      case 'code':
        return <code key={index}>{part.text}</code>;
      case 'bold':
        return <strong key={index}>{inline(part.children)}</strong>;
      case 'italic':
        return <em key={index}>{inline(part.children)}</em>;
    }
  });
}

/** One line of markdown as inline marks only: bold, italic and code. */
export function InlineMarkdown({ text }: { text: string }) {
  return <>{inline(parseInline(text))}</>;
}

export function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className="md">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case 'heading':
            // The report sits under an h3 section label, so its own headings start at h4.
            return (
              <p key={index} className={`md-h md-h${Math.min(block.level, 3)}`} role="heading" aria-level={Math.min(block.level + 3, 6)}>
                {inline(block.inline)}
              </p>
            );
          case 'paragraph':
            return <p key={index}>{inline(block.inline)}</p>;
          case 'code':
            return (
              <pre key={index} className="md-code">
                <code>{block.text}</code>
              </pre>
            );
          case 'list': {
            const items = block.items.map((item, at) => <li key={at}>{inline(item)}</li>);
            return block.ordered ? (
              <ol key={index} start={block.start}>
                {items}
              </ol>
            ) : (
              <ul key={index}>{items}</ul>
            );
          }
        }
      })}
    </div>
  );
}
