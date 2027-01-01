import React, { useLayoutEffect, useRef, useState } from 'react';
import { isSafeHttpUrl } from './MessageView';

const COMMAND_CHIP_CLASS =
  'inline-block bg-black border border-[#3a3a3a] px-1.5 py-0.5 rounded text-xs text-[#ff9900] font-bold text-center shrink-0 hover:border-[#ff9900] transition-colors';

export interface QiMarkdownProps {
  text: string;
  sourceCount?: number;
  onCitationClick?: (index: number) => void;
}

const NUMERIC_CELL_RE =
  /^\s*[-+(]?[$€£¥]?\d[\d,.]*%?\s*\)?(?:\s*(?:[BMKT]|billion|million|trillion|thousand|x|×))?\s*$/i;

export function isNumericCell(value: string): boolean {
  const stripped = value.trim().replace(/^[*_`]+|[*_`]+$/g, '').trim();
  if (!stripped) return false;
  return NUMERIC_CELL_RE.test(stripped);
}

function renderInline(
  text: string,
  sourceCount: number,
  onCitationClick?: (index: number) => void,
  keyPrefix = 'inl'
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches:
  // 1. `code`
  // 2. [label](url)
  // 3. **bold**
  // 4. *italic*
  // 5. [n] citation
  // 6. bare https?://... URL
  const tokenRe =
    /(`[^`\n]+`)|(\[([^\]\n]+)\]\(([^)\s]+)\))|(\*\*([^*\n]+)\*\*)|(\*([^*\n]+)\*)|(\[(\d+)\])|(https?:\/\/[^\s<>()]+)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  // Pre-normalize nested-bracket link constructs like [[1]text](url) -> [text](url),
  // strip $...$ / $$...$$ LaTeX delimiters, and protect backslash-escaped markdown punctuation.
  const escapedChars: string[] = [];
  const normalizedText = text
    .replace(/\[\[(\d+)\]([^\]\n]+)\]\(([^)\s]+)\)/g, '[$2]($3)')
    .replace(/\$\$([^$]+)\$\$/g, '$1')
    .replace(/\$([^$\n]+?)\$(?!\d)/g, '$1')
    .replace(/\\([\\*_`\[\]()#+\-.!|])/g, (_m, ch: string) => {
      const idx = escapedChars.push(ch) - 1;
      return `\uE000${idx}\uE001`;
    });

  const restoreEscapes = (s: string) =>
    escapedChars.length === 0
      ? s
      : s.replace(/\uE000(\d+)\uE001/g, (_m, i: string) => escapedChars[Number(i)] ?? '');

  while ((match = tokenRe.exec(normalizedText)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(restoreEscapes(normalizedText.slice(lastIndex, match.index)));
    }

    const key = `${keyPrefix}-${partIdx++}`;

    if (match[1]) {
      // Inline code
      nodes.push(
        <code
          key={key}
          className="px-1 py-0.5 rounded bg-[#111] border border-[#2a2a2a] text-zinc-200 font-mono text-[13px] break-all"
        >
          {match[1].slice(1, -1)}
        </code>
      );
    } else if (match[2]) {
      // Markdown link [label](url)
      const label = match[3];
      const url = match[4];
      if (url.startsWith('?cmd=')) {
        const isHiloChip = label === 'HILO';
        const gpMatch = /^GP\s+([A-Z0-9.-]+)$/.exec(label);
        if (isHiloChip) {
          nodes.push(
            <a
              key={key}
              href={url}
              className={`${COMMAND_CHIP_CLASS} w-16`}
            >
              {label}
            </a>
          );
        } else if (gpMatch) {
          nodes.push(
            <a
              key={key}
              href={url}
              className="inline-flex items-center gap-1.5 group"
            >
              <span className={COMMAND_CHIP_CLASS}>GP</span>
              <span className="text-[#00ff00] font-bold">{gpMatch[1]}</span>
            </a>
          );
        } else if (/^([A-Z]{2,5})\s+([A-Z0-9.\-]{1,6})$/.test(label)) {
          const cmdPair = label.match(/^([A-Z]{2,5})\s+([A-Z0-9.\-]{1,6})$/)!;
          nodes.push(
            <a
              key={key}
              href={url}
              className="inline-flex items-center gap-1.5 group"
            >
              <span className={COMMAND_CHIP_CLASS}>{cmdPair[1]}</span>
              <span className="text-[#00ff00] font-bold">{cmdPair[2]}</span>
            </a>
          );
        } else {
          nodes.push(
            <a
              key={key}
              href={url}
              className="text-[#3498db] hover:underline"
            >
              {label}
            </a>
          );
        }
      } else if (isSafeHttpUrl(url)) {
        nodes.push(
          <a
            key={key}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#3498db] hover:underline break-all"
          >
            {label}
          </a>
        );
      } else {
        nodes.push(match[0]);
      }
    } else if (match[5]) {
      // **bold**
      nodes.push(
        <strong key={key} className="text-white font-bold">
          {match[6]}
        </strong>
      );
    } else if (match[7]) {
      // *italic*
      nodes.push(
        <em key={key} className="italic text-zinc-200">
          {match[8]}
        </em>
      );
    } else if (match[9]) {
      // [n] citation
      const num = parseInt(match[10], 10);
      if (num >= 1 && num <= sourceCount) {
        nodes.push(
          <button
            key={key}
            type="button"
            onClick={() => onCitationClick?.(num)}
            className="inline-flex items-center px-1 mx-0.5 rounded text-xs font-bold text-[#ff9900] hover:bg-[#ff9900]/15 border border-[#ff9900]/40 cursor-pointer align-baseline"
            title={`Jump to source [${num}]`}
          >
            [{num}]
          </button>
        );
      } else {
        nodes.push(match[0]);
      }
    } else if (match[11]) {
      // Bare http(s) URL
      const url = match[11];
      if (isSafeHttpUrl(url)) {
        nodes.push(
          <a
            key={key}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#3498db] hover:underline break-all"
          >
            {url}
          </a>
        );
      } else {
        nodes.push(url);
      }
    }

    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < normalizedText.length) {
    nodes.push(restoreEscapes(normalizedText.slice(lastIndex)));
  }

  return nodes;
}

const QiListBlock: React.FC<{
  items: Array<{ indent: number; marker: string; content: string }>;
  isOrdered: boolean;
  sourceCount: number;
  onCitationClick?: (index: number) => void;
  blockKey: number;
}> = ({ items, isOrdered, sourceCount, onCitationClick, blockKey }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [multilineSet, setMultilineSet] = useState<Set<number>>(() => new Set());

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const next = new Set<number>();
      const rows = el.querySelectorAll<HTMLElement>('[data-qi-li]');
      rows.forEach((row, idx) => {
        const style = window.getComputedStyle(row);
        const lh = parseFloat(style.lineHeight) || 20;
        if (row.getBoundingClientRect().height > lh * 1.45) {
          next.add(idx);
        }
      });
      setMultilineSet((prev) => {
        if (prev.size === next.size && Array.from<number>(prev).every((v) => next.has(v))) {
          return prev;
        }
        return next;
      });
    };

    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [items]);

  return (
    <div ref={containerRef} className="my-2 space-y-1 text-[13px]">
      {items.map((item, idx) => (
        <div
          key={idx}
          data-qi-li={idx}
          className={`flex items-start gap-2 ${item.indent ? 'pl-5' : ''} ${
            multilineSet.has(idx) ? 'qi-li-multiline' : ''
          }`}
        >
          <span className="text-zinc-400 select-none shrink-0 font-mono">
            {isOrdered && !item.indent ? item.marker : '•'}
          </span>
          <span className="flex-1 min-w-0 break-words">
            {renderInline(item.content, sourceCount, onCitationClick, `li-${blockKey}-${idx}`)}
          </span>
        </div>
      ))}
    </div>
  );
};

function parseTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  const cells = parseTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export const QiMarkdown: React.FC<QiMarkdownProps> = ({
  text,
  sourceCount = 0,
  onCitationClick,
}) => {
  const lines = (text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Blank line
    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block (closed or unclosed)
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) {
        i++;
      }
      blocks.push(
        <pre
          key={`b-${blockKey++}`}
          className="my-2 p-2.5 rounded bg-[#111] border border-[#2a2a2a] overflow-x-auto text-[13px] font-mono text-zinc-200 whitespace-pre"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`b-${blockKey++}`} className="my-2.5 border-t border-[#2a2a2a]" />);
      i++;
      continue;
    }

    // Heading (#, ##, ###)
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <div
          key={`b-${blockKey++}`}
          className="mt-5 first:mt-0 mb-2 text-sm font-bold uppercase tracking-wider text-[#ff9900]"
        >
          {renderInline(headingMatch[2], sourceCount, onCitationClick, `h-${blockKey}`)}
        </div>
      );
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote
          key={`b-${blockKey++}`}
          className="my-2 pl-3 border-l-2 border-[#3a3a3a] text-zinc-400 text-[13px] space-y-1"
        >
          {quoteLines.map((ql, idx) => (
            <div key={idx}>
              {renderInline(ql, sourceCount, onCitationClick, `q-${blockKey}-${idx}`)}
            </div>
          ))}
        </blockquote>
      );
      continue;
    }

    // Table (header + separator + optional rows)
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = parseTableRow(line);
      i += 2; // skip header & separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(parseTableRow(lines[i]));
        i++;
      }

      blocks.push(
        <div
          key={`b-${blockKey++}`}
          className="mt-1.5 mb-3 first:mt-0 overflow-x-auto border border-[#333] rounded bg-[#050505]"
        >
          <table className="w-full border-collapse text-left font-mono">
            <thead>
              <tr className="border-b border-[#333] bg-[#0d0d0d] text-xs text-zinc-300 uppercase tracking-wider">
                {headers.map((h, hIdx) => {
                  const numCount = rows.filter((r) => isNumericCell(r[hIdx] ?? '')).length;
                  const isNumericCol = rows.length > 0 && numCount > rows.length / 2;
                  return (
                    <th
                      key={hIdx}
                      className={`px-2.5 py-1.5 font-bold whitespace-nowrap ${
                        isNumericCol ? 'text-right' : 'text-left'
                      }`}
                    >
                      {renderInline(h, sourceCount, onCitationClick, `th-${blockKey}-${hIdx}`)}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1f1f1f] text-[13px] text-zinc-300">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-[#0d0d0d]">
                  {headers.map((_, cIdx) => {
                    const cell = row[cIdx] ?? '';
                    const numCount = rows.filter((r) => isNumericCell(r[cIdx] ?? '')).length;
                    const isNumericCol = rows.length > 0 && numCount > rows.length / 2;
                    return (
                      <td
                        key={cIdx}
                        className={`px-2.5 py-1.5 align-top ${
                          isNumericCol ? 'text-right tabular-nums whitespace-nowrap' : 'text-left break-words'
                        }`}
                      >
                        {renderInline(cell, sourceCount, onCitationClick, `td-${blockKey}-${rIdx}-${cIdx}`)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Bullet or numbered list (supports 1 nested level)
    const listMatch = line.match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
    if (listMatch) {
      const isOrdered = /^\d+\.$/.test(listMatch[2]);
      const items: Array<{ indent: number; marker: string; content: string }> = [];
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
        if (!m) break;
        items.push({
          indent: m[1].length >= 2 ? 1 : 0,
          marker: m[2],
          content: m[3],
        });
        i++;
      }

      blocks.push(
        <QiListBlock
          key={`b-${blockKey++}`}
          items={items}
          isOrdered={isOrdered}
          sourceCount={sourceCount}
          onCitationClick={onCitationClick}
          blockKey={blockKey}
        />
      );
      continue;
    }

    // Paragraph (preserve single line breaks inside paragraph)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('>') &&
      !/^(#{1,3})\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !/^(\s*)([-*]|\d+\.)\s+/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i++;
    }

    if (paraLines.length === 1 && paraLines[0].trim() === '-') {
      continue;
    }

    const standaloneBoldMatch =
      paraLines.length === 1
        ? paraLines[0].trim().match(/^\*\*([^*]+)\*\*:?\s*$/)
        : null;

    if (standaloneBoldMatch) {
      blocks.push(
        <h3
          key={`b-${blockKey++}`}
          className="mt-5 first:mt-0 mb-2 text-sm font-bold uppercase tracking-wider text-[#ff9900]"
        >
          {standaloneBoldMatch[1].trim()}
        </h3>
      );
    } else {
      blocks.push(
        <p
          key={`b-${blockKey++}`}
          className="my-2 first:mt-0 leading-relaxed text-[13px] break-words"
        >
          {paraLines.map((pl, idx) => (
            <React.Fragment key={idx}>
              {idx > 0 && <br />}
              {renderInline(pl, sourceCount, onCitationClick, `p-${blockKey}-${idx}`)}
            </React.Fragment>
          ))}
        </p>
      );
    }
  }

  return <div className="space-y-1 select-text font-mono text-[13px]">{blocks}</div>;
};
