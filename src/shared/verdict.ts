// The verdict a reviewer ends its report with: "Verdict: Approve" or "Verdict: Changes needed",
// then a numbered list of findings. Plain TypeScript: no vscode, no DOM, no node: imports.

import { clipAtWord, stripMarkdown } from './markdown';

export interface Finding {
  /** The first line of the finding as plain text, for the tick list. */
  title: string;
  /** The file it names, with a line when it gave one. '' when none was found. */
  file: string;
  /** The whole finding, as the reviewer wrote it, without its number. */
  text: string;
}

export interface Verdict {
  verdict: 'approve' | 'changes';
  findings: Finding[];
}

/** A line that carries the verdict. Markdown marks around it are allowed. */
const VERDICT_LINE = /^[\s>*_#`-]*verdict\s*[:\u2014-]\s*[*_`\s]*(approved?|changes?\s+needed|needs?\s+changes?|request(?:ed)?\s+changes?)\b/i;
const NUMBERED = /^\s{0,3}(\d+)[.)]\s+(.*)$/;
/** A file name with an extension, with an optional line or line range. */
const FILE = /([A-Za-z0-9_@.\-/\\]+\.[A-Za-z0-9]{1,8})(?::(\d+(?:-\d+)?))?/;

function fileOf(text: string): string {
  // A name in code marks or bold comes first, as reviewers write it there.
  const marked = /[`*]+([^`*\n]+)[`*]+/.exec(text);
  for (const candidate of [marked?.[1] ?? '', text]) {
    const found = FILE.exec(candidate);
    if (found) {
      return found[2] ? `${found[1]}:${found[2]}` : found[1];
    }
  }
  return '';
}

function itemsOf(lines: readonly string[]): Finding[] {
  const raw: string[][] = [];
  for (const line of lines) {
    const numbered = NUMBERED.exec(line);
    if (numbered) {
      raw.push([numbered[2]]);
    } else if (raw.length > 0 && line.trim() !== '') {
      raw[raw.length - 1].push(line.trim());
    }
  }
  return raw.map((parts) => {
    const text = parts.join('\n').trim();
    return { title: clipAtWord(stripMarkdown(parts[0]), 140), file: fileOf(parts[0]) || fileOf(text), text };
  });
}

/**
 * The verdict of a reviewer's report, or undefined when the report names none. The last verdict
 * line counts. Findings are the numbered items after it, or else those before it.
 */
export function parseVerdict(report: string): Verdict | undefined {
  const lines = report.replace(/\r\n?/g, '\n').split('\n');
  let at = -1;
  let word = '';
  lines.forEach((line, index) => {
    const found = VERDICT_LINE.exec(line);
    if (found) {
      at = index;
      word = found[1].toLowerCase();
    }
  });
  if (at < 0) {
    return undefined;
  }
  const verdict: Verdict['verdict'] = word.startsWith('approve') ? 'approve' : 'changes';
  if (verdict === 'approve') {
    return { verdict, findings: [] };
  }
  let findings = itemsOf(lines.slice(at + 1));
  if (findings.length === 0) {
    findings = itemsOf(lines.slice(0, at));
  }
  return { verdict, findings };
}
