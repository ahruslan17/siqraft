import type { ReactNode } from 'react';

export type TableAlign = 'left' | 'center' | 'right';

type Block =
  | { readonly kind: 'heading'; readonly level: number; readonly text: string }
  | { readonly kind: 'code'; readonly text: string; readonly lang: string }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: readonly string[] }
  | { readonly kind: 'quote'; readonly text: string }
  | {
      readonly kind: 'table';
      readonly header: readonly string[];
      readonly align: readonly TableAlign[];
      readonly rows: readonly (readonly string[])[];
    }
  | { readonly kind: 'paragraph'; readonly text: string };

const FENCE = /^\s*```(.*)$/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const ORDERED = /^\s*\d+[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const DELIMITER = /^:?-+:?$/;

/**
 * Splits a GFM table row on unescaped `|`. A leading and a trailing pipe are
 * optional; `\|` inside a cell is a literal pipe.
 */
function splitRow(line: string): string[] | null {
  const text = line.trim();
  let current = '';
  const cells: string[] = [];
  let hasPipe = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '\\' && text[index + 1] === '|') {
      current += '|';
      index += 1;
      continue;
    }
    if (char === '|') {
      hasPipe = true;
      cells.push(current);
      current = '';
      continue;
    }
    current += char;
  }

  if (!hasPipe) {
    return null;
  }
  cells.push(current);

  const first = cells[0] ?? '';
  if (first === '' && text.startsWith('|')) {
    cells.shift();
  }
  const last = cells[cells.length - 1] ?? '';
  if (last === '' && text.endsWith('|') && !text.endsWith('\\|')) {
    cells.pop();
  }
  return cells.map((cell) => cell.trim());
}

function alignment(cell: string): TableAlign | null {
  if (!DELIMITER.test(cell)) {
    return null;
  }
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  if (left && right) {
    return 'center';
  }
  return right ? 'right' : 'left';
}

/** Parses a table starting at `index`, or returns null when `index` is not one. */
function parseTable(
  lines: readonly string[],
  index: number,
): { block: Extract<Block, { kind: 'table' }>; next: number } | null {
  const header = splitRow(lines[index] ?? '');
  const delimiter = splitRow(lines[index + 1] ?? '');
  if (header === null || delimiter === null || header.length !== delimiter.length) {
    return null;
  }

  const align: TableAlign[] = [];
  for (const cell of delimiter) {
    const value = alignment(cell);
    if (value === null) {
      return null;
    }
    align.push(value);
  }

  const rows: string[][] = [];
  let cursor = index + 2;
  while (cursor < lines.length) {
    const cells = splitRow(lines[cursor] ?? '');
    if (cells === null) {
      break;
    }
    rows.push(header.map((_, column) => cells[column] ?? ''));
    cursor += 1;
  }

  return { block: { kind: 'table', header, align, rows }, next: cursor - 1 };
}

/**
 * Small block parser for agent markdown: headings, lists, fenced code, quotes,
 * GFM tables and paragraphs. Anything else stays text; no raw HTML is ever
 * rendered.
 */
export function parseBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = source.split(/\r?\n/);
  let paragraph: string[] = [];

  const flush = (): void => {
    if (paragraph.length === 0) {
      return;
    }
    blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';

    const fence = FENCE.exec(line);
    if (fence !== null) {
      flush();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && FENCE.exec(lines[index] ?? '') === null) {
        code.push(lines[index] ?? '');
        index += 1;
      }
      blocks.push({ kind: 'code', text: code.join('\n'), lang: fence[1]?.trim() ?? '' });
      continue;
    }

    if (line.trim() === '') {
      flush();
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading !== null) {
      flush();
      blocks.push({
        kind: 'heading',
        level: heading[1]?.length ?? 1,
        text: heading[2] ?? '',
      });
      continue;
    }

    const quote = QUOTE.exec(line);
    if (quote !== null) {
      flush();
      blocks.push({ kind: 'quote', text: quote[1] ?? '' });
      continue;
    }

    const bullet = BULLET.exec(line);
    const ordered = bullet === null ? ORDERED.exec(line) : null;
    if (bullet !== null || ordered !== null) {
      flush();
      const isOrdered = ordered !== null;
      const items: string[] = [];
      while (index < lines.length) {
        const candidate = lines[index] ?? '';
        const match = isOrdered ? ORDERED.exec(candidate) : BULLET.exec(candidate);
        if (match === null) {
          break;
        }
        items.push(match[1] ?? '');
        index += 1;
      }
      index -= 1;
      blocks.push({ kind: 'list', ordered: isOrdered, items });
      continue;
    }

    const table = parseTable(lines, index);
    if (table !== null) {
      flush();
      blocks.push(table.block);
      index = table.next;
      continue;
    }

    paragraph.push(line.trim());
  }

  flush();
  return blocks;
}

const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g;
const LINK = /^\[([^\]]+)\]\(([^)\s]+)\)$/;

function inline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) {
      nodes.push(text.slice(last, index));
    }
    const token = match[0];
    const code = /^`([^`]+)`$/.exec(token);
    const bold = /^\*\*([^*]+)\*\*$/.exec(token);
    const link = LINK.exec(token);
    if (code !== null) {
      nodes.push(<code key={index}>{code[1]}</code>);
    } else if (bold !== null) {
      nodes.push(<strong key={index}>{bold[1]}</strong>);
    } else if (link !== null) {
      const [, label, href] = link;
      nodes.push(
        href !== undefined && /^https?:\/\//.test(href) ? (
          <a key={index} href={href} target="_blank" rel="noreferrer">
            {label}
          </a>
        ) : (
          label
        ),
      );
    } else {
      nodes.push(token);
    }
    last = index + token.length;
  }
  if (last < text.length) {
    nodes.push(text.slice(last));
  }
  return nodes;
}

export interface MarkdownProps {
  readonly text: string;
}

/** Renders agent text without `dangerouslySetInnerHTML`. */
export function Markdown({ text }: MarkdownProps) {
  return (
    <>
      {parseBlocks(text).map((block, index) => {
        switch (block.kind) {
          case 'heading': {
            const Tag = `h${Math.min(block.level, 6)}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
            return <Tag key={index}>{inline(block.text)}</Tag>;
          }
          case 'code':
            return (
              <pre key={index}>
                <code>{block.text}</code>
              </pre>
            );
          case 'list': {
            const Tag = block.ordered ? 'ol' : 'ul';
            return (
              <Tag key={index}>
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{inline(item)}</li>
                ))}
              </Tag>
            );
          }
          case 'quote':
            return <blockquote key={index}>{inline(block.text)}</blockquote>;
          case 'table':
            return (
              <table key={index}>
                <thead>
                  <tr>
                    {block.header.map((cell, column) => (
                      <th key={column} style={{ textAlign: block.align[column] }}>
                        {inline(cell)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, column) => (
                        <td key={column} style={{ textAlign: block.align[column] }}>
                          {inline(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          case 'paragraph':
            return <p key={index}>{inline(block.text)}</p>;
        }
      })}
    </>
  );
}
