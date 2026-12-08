import type { ReactNode } from 'react';

type Block =
  | { readonly kind: 'heading'; readonly level: number; readonly text: string }
  | { readonly kind: 'code'; readonly text: string; readonly lang: string }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: readonly string[] }
  | { readonly kind: 'quote'; readonly text: string }
  | { readonly kind: 'paragraph'; readonly text: string };

const FENCE = /^\s*```(.*)$/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const ORDERED = /^\s*\d+[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;

/**
 * Small block parser for agent markdown: headings, lists, fenced code, quotes
 * and paragraphs. Anything else stays text; no raw HTML is ever rendered.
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
          case 'paragraph':
            return <p key={index}>{inline(block.text)}</p>;
        }
      })}
    </>
  );
}
