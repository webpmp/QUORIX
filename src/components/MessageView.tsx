import React, { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { QiMarkdown } from './QiMarkdown';
import { NewsResponse } from './NewsResponse';
import { QiNewsPayload } from '../utils/qiNewsUtils';

export interface QILink {
  title?: string;
  publisher?: string;
  domain?: string;
  url: string;
}

export type QIMessageRole = 'user' | 'qi';

export interface QIMessage {
  id: string;
  role: QIMessageRole;
  text: string;
  format?: 'markdown' | 'plain';
  links?: QILink[];
  payload?: unknown;
  provider?: 'gemini' | 'local' | 'fallback';
  grounded?: boolean;
  limitReached?: boolean;
  createdAt: string; // ISO UTC
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function extractDomain(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export function dedupeLinks(links?: QILink[]): Array<{ title: string; url: string; domain: string }> {
  if (!Array.isArray(links) || links.length === 0) return [];
  const seen = new Set<string>();
  const result: Array<{ title: string; url: string; domain: string }> = [];

  for (const link of links) {
    if (!link || !isSafeHttpUrl(link.url)) continue;
    const normalizedUrl = link.url.trim();
    if (seen.has(normalizedUrl)) continue;
    seen.add(normalizedUrl);
    const domain = extractDomain(normalizedUrl);
    result.push({
      title: (link.publisher || link.title || domain || 'Source').trim(),
      url: normalizedUrl,
      domain: link.domain || domain,
    });
  }

  return result;
}

export interface SourcesSectionProps {
  links?: QILink[];
  expanded?: boolean;
  onToggle?: () => void;
  highlightedIndex?: number | null;
  footerText?: string;
}

export const SourcesSection: React.FC<SourcesSectionProps> = ({
  links,
  expanded: controlledExpanded,
  onToggle,
  highlightedIndex = null,
  footerText,
}) => {
  const [internalExpanded, setInternalExpanded] = useState(false);
  const expanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded;
  const handleToggle = onToggle ?? (() => setInternalExpanded((prev) => !prev));
  const safeLinks = useMemo(() => dedupeLinks(links), [links]);

  if (safeLinks.length === 0) return null;

  return (
    <div className="mt-3 border-t border-[#222] pt-2">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={expanded}
        className="text-xs text-zinc-400 hover:text-zinc-200 font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer select-none"
      >
        <span className="text-[#ff9900]">{expanded ? '▾' : '▸'}</span>
        <span>SOURCES ({safeLinks.length})</span>
      </button>

      {expanded && (
        <div className="mt-2 border border-[#222] rounded bg-[#050505] divide-y divide-[#1a1a1a]">
          {safeLinks.map((link, idx) => {
            const num = idx + 1;
            const isHighlighted = highlightedIndex === num;
            return (
              <a
                key={link.url}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`flex items-center justify-between gap-3 px-2.5 py-1.5 text-[13px] transition-colors group ${
                  isHighlighted ? 'bg-[#ff9900]/10' : 'hover:bg-[#0d0d0d]'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className="text-xs text-[#ff9900] font-bold shrink-0">[{num}]</span>
                  <span className="text-[#3498db] group-hover:underline truncate">
                    {link.title}
                  </span>
                </span>
                <span className="text-xs text-zinc-400 shrink-0">
                  {link.domain}
                </span>
              </a>
            );
          })}
          {footerText && (
            <div className="px-2.5 py-1.5 text-xs text-zinc-400 uppercase tracking-wider bg-[#080808]">
              {footerText}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export interface MessageViewProps {
  question?: QIMessage;
  answer?: QIMessage;
  isPending?: boolean;
  onRefreshNews?: (query: string) => Promise<boolean>;
}

export const MessageView: React.FC<MessageViewProps> = ({
  question,
  answer,
  isPending = false,
  onRefreshNews,
}) => {
  const [sourcesExpanded, setSourcesExpanded] = useState(false);
  const [highlightedSource, setHighlightedSource] = useState<number | null>(null);
  const safeLinks = useMemo(() => dedupeLinks(answer?.links), [answer?.links]);

  const handleCitationClick = (index: number) => {
    setSourcesExpanded(true);
    setHighlightedSource(index);
  };

  return (
    <div className="w-full rounded border border-[#333] overflow-hidden text-[13px] font-mono shadow-sm text-left bg-black text-zinc-300">
      {question && (
        <div className="bg-[#222] text-[#ff9900] p-3 border-b border-[#ff9900]/30">
          <span className="text-xs block text-zinc-300 font-bold mb-1 uppercase tracking-wider">
            USER
          </span>
          <div className="whitespace-pre-wrap leading-relaxed select-text font-mono text-[13px]">
            {question.text}
          </div>
        </div>
      )}

      <div className="bg-black text-zinc-300 p-3">
        <span className="text-xs block text-zinc-300 font-bold mb-1 uppercase tracking-wider">
          QI
        </span>
        {isPending ? (
          <div className="text-zinc-300 flex items-center space-x-2 py-1 text-[13px]">
            <RefreshCw className="animate-spin text-[#3498db]" size={12} />
            <span>AI TERMINAL ANALYSING SEC &amp; BOND ARBITRAGE FILINGS...</span>
          </div>
        ) : answer ? (
          (answer.payload as QiNewsPayload | undefined)?.type === 'news' ? (
            <NewsResponse
              payload={answer.payload as QiNewsPayload}
              onRefresh={onRefreshNews}
            />
          ) : (
            <>
              {answer.format === 'markdown' ? (
                <QiMarkdown
                  text={answer.text}
                  sourceCount={safeLinks.length}
                  onCitationClick={handleCitationClick}
                />
              ) : (
                <div className="whitespace-pre-wrap leading-relaxed select-text font-mono text-[13px]">
                  {answer.text}
                </div>
              )}
              <SourcesSection
                links={answer.links}
                expanded={sourcesExpanded}
                onToggle={() => setSourcesExpanded((prev) => !prev)}
                highlightedIndex={highlightedSource}
              />
              {(() => {
                const prov = answer.provider;
                const hasSources = safeLinks.length > 0;
                let label: string | null = null;
                if (answer.limitReached && prov === 'local') {
                  label = 'GEMINI LIMIT REACHED · LOCAL MODEL';
                } else if (answer.limitReached && prov === 'fallback') {
                  label = 'GEMINI LIMIT REACHED';
                } else if (prov === 'local') {
                  label = hasSources ? 'LOCAL MODEL' : 'LOCAL MODEL · NO LIVE WEB SOURCES';
                }
                if (!label) return null;
                return (
                  <div className="mt-2 text-xs text-zinc-400 uppercase tracking-wider">
                    {label}
                  </div>
                );
              })()}
            </>
          )
        ) : null}
      </div>
    </div>
  );
};
