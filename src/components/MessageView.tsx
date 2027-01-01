import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Cpu, Database, ExternalLink, Sparkles, X } from 'lucide-react';
import { QiMarkdown } from './QiMarkdown';
import { NewsResponse } from './NewsResponse';
import { QiMarketSessionBlock, QiMarketSessionPayload } from './QiMarketSessionBlock';
import { QiNewsPayload, deriveQuerySubheader } from '../utils/qiNewsUtils';
import { QiChartBlock, QiChartPayload } from './QiChartBlock';
import { QiFundamentalsBlock, QiFundamentalsPayload } from './QiFundamentalsBlock';
import { QiAnalystBlock, QiAnalystPayload } from './QiAnalystBlock';
import QiTickerOverview, { type QiTickerOverviewData } from './QiTickerOverview';
import { QiTickerBlockHeader } from './QiTickerBlockHeader';
import type { QiChartPeriod, QiFundamentalsPeriod } from '../utils/qiQueryClassifier';
import { QiBadge } from './QiBadge';

export interface QILink {
  title?: string;
  publisher?: string;
  domain?: string;
  url?: string;
}

export type QIMessageRole = 'user' | 'qi';

export function formatResponseTime(ms: number): string {
  if (ms < 100) return '<0.1s';
  return `${(ms / 1000).toFixed(1)}s`;
}

export interface GitHubIssueUrlParams {
  question?: string;
  answer: QIMessage;
  traceSteps?: TraceStep[];
}

const MAX_ISSUE_RESPONSE_CHARS = 2500;
const MAX_ISSUE_TITLE_QUESTION_CHARS = 80;

export function buildGitHubIssueUrl({
  question,
  answer,
  traceSteps = [],
}: GitHubIssueUrlParams): string {
  const url = new URL('https://github.com/webpmp/QUORIX/issues/new');
  url.searchParams.set('labels', 'bug,ask');

  const rawQuestion = (question ?? '').trim();
  const truncatedQuestion =
    rawQuestion.length > MAX_ISSUE_TITLE_QUESTION_CHARS
      ? `${rawQuestion.slice(0, MAX_ISSUE_TITLE_QUESTION_CHARS - 1)}…`
      : rawQuestion || 'No question recorded';
  url.searchParams.set('title', `ASK Bug: ${truncatedQuestion}`);

  const modelLines = [
    `- Provider: ${answer.provider || 'fallback'}`,
    `- Model ID: ${answer.modelId || 'none'}`,
    `- Grounded: ${answer.grounded ? 'yes' : 'no'}`,
  ];
  if (answer.fallbackReason || answer.limitReached || answer.geminiUnavailable) {
    modelLines.push(
      `- Fallback: ${
        answer.fallbackReason ||
        (answer.limitReached ? 'GEMINI LIMIT REACHED' : 'GEMINI UNAVAILABLE')
      }`
    );
  }
  if (answer.elapsedMs !== undefined) {
    modelLines.push(`- Elapsed: ${formatResponseTime(answer.elapsedMs)}`);
  }

  const dataSourcesText =
    answer.dataProviders && answer.dataProviders.length > 0
      ? answer.dataProviders.join(', ')
      : 'None';

  const traceLines =
    traceSteps.length > 0
      ? traceSteps.map((s, idx) => {
          const endAt =
            idx < traceSteps.length - 1
              ? traceSteps[idx + 1].at
              : (answer as any)?.completedAt ??
                (answer?.elapsedMs !== undefined
                  ? traceSteps[0].at + answer.elapsedMs
                  : undefined);
          let dur = 'done';
          if (endAt !== undefined) {
            const durMs = Math.max(0, endAt - s.at);
            dur = durMs < 50 ? '<0.1s' : `${(durMs / 1000).toFixed(1)}s`;
          }
          return `- ✓ ${s.label} (${dur})`;
        })
      : ['No trace data recorded'];

  const rawResponse = answer.text || '';
  const responseText =
    rawResponse.length > MAX_ISSUE_RESPONSE_CHARS
      ? `${rawResponse.slice(0, MAX_ISSUE_RESPONSE_CHARS)}\n\n...[truncated to fit URL length limit]`
      : rawResponse || '(empty response)';

  const body = [
    '### What happened?',
    '<!-- Please add 1-2 sentences describing the issue. -->',
    '',
    '### Question',
    '```text',
    rawQuestion || '(none)',
    '```',
    '',
    '### Model Details',
    ...modelLines,
    '',
    '### Data Sources',
    dataSourcesText,
    '',
    '### Execution Trace',
    ...traceLines,
    '',
    '### Response',
    '```text',
    responseText,
    '```',
  ].join('\n');

  url.searchParams.set('body', body);
  return url.toString();
}

export interface QIMessage {
  id: string;
  role: QIMessageRole;
  text: string;
  format?: 'markdown' | 'plain';
  links?: QILink[];
  payload?: unknown;
  analyst?: QiAnalystPayload;
  overview?: QiTickerOverviewData;
  provider?: 'gemini' | 'local' | 'fallback';
  modelId?: string;
  dataProviders?: string[];
  grounded?: boolean;
  limitReached?: boolean;
  geminiUnavailable?: boolean;
  noModelAvailable?: boolean;
  elapsedMs?: number;
  fallbackReason?: string;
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

export function dedupeLinks(links?: QILink[]): Array<{ title: string; url?: string; domain: string }> {
  if (!Array.isArray(links) || links.length === 0) return [];
  const seen = new Set<string>();
  const result: Array<{ title: string; url?: string; domain: string }> = [];

  for (const link of links) {
    if (!link) continue;
    if (link.url && !isSafeHttpUrl(link.url)) continue;
    const normalizedUrl = link.url ? link.url.trim() : '';
    const dedupeKey = normalizedUrl || `nolink:${(link.publisher || link.title || '').trim()}`;
    if (!dedupeKey || seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const domain = normalizedUrl ? extractDomain(normalizedUrl) : '';
    result.push({
      title: (link.publisher || link.title || domain || 'Source').trim(),
      ...(normalizedUrl ? { url: normalizedUrl } : {}),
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
  dataProviders?: string[];
  modelId?: string;
}

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  FRED: 'FRED (Federal Reserve Economic Data)',
  YAHOO: 'Yahoo Finance',
  '3SPREAD': '3spread',
  ALPACA: 'Alpaca',
  POLYMARKET: 'Polymarket',
};

export const SourcesSection: React.FC<SourcesSectionProps> = ({
  links,
  expanded: controlledExpanded,
  onToggle,
  highlightedIndex = null,
  footerText,
  dataProviders,
  modelId,
}) => {
  const [internalExpanded, setInternalExpanded] = useState(false);
  const expanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded;
  const handleToggle = onToggle ?? (() => setInternalExpanded((prev) => !prev));
  const safeLinks = useMemo(() => dedupeLinks(links), [links]);

  const displayLinks = useMemo(() => {
    if (safeLinks.length > 0) return safeLinks;
    if (dataProviders && dataProviders.length > 0) {
      return dataProviders.map((p) => {
        const key = p.trim().toUpperCase();
        const label = PROVIDER_DISPLAY_NAMES[key] || p;
        return { title: label, publisher: label, domain: '', url: '' };
      });
    }
    return [
      {
        title: `Model: ${modelId || 'local'} (no external data sources)`,
        publisher: 'Model',
        domain: '',
        url: '',
      },
    ];
  }, [safeLinks, dataProviders, modelId]);

  return (
    <div className="mt-3 border-t border-[#222] pt-2">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={expanded}
        className="text-xs text-zinc-400 hover:text-zinc-200 font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer select-none"
      >
        <span className="text-[#ff9900]">{expanded ? '▾' : '▸'}</span>
        <span>SOURCES</span>
      </button>

      {expanded && (
        <div className="mt-2 border border-[#222] rounded bg-[#050505] divide-y divide-[#1a1a1a]">
          {displayLinks.map((link, idx) => {
            const num = idx + 1;
            const isHighlighted = highlightedIndex === num;
            const rowClass = `flex items-center justify-between gap-3 px-2.5 py-1.5 text-[13px] transition-colors group ${
              isHighlighted ? 'bg-[#ff9900]/10' : 'hover:bg-[#0d0d0d]'
            }`;
            const inner = (
              <>
                <span className="flex items-center gap-2 min-w-0">
                  <span className="text-xs text-[#ff9900] font-bold shrink-0">[{num}]</span>
                  <span className={`${link.url ? 'text-[#3498db] group-hover:underline' : 'text-zinc-300'} truncate`}>
                    {link.title}
                  </span>
                </span>
                {link.domain && (
                  <span className="text-xs text-zinc-400 shrink-0">
                    {link.domain}
                  </span>
                )}
              </>
            );
            return link.url ? (
              <a
                key={link.url}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className={rowClass}
              >
                {inner}
              </a>
            ) : (
              <div key={`row-${num}`} className={rowClass}>
                {inner}
              </div>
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

export interface TraceStep {
  label: string;
  at: number;
}

export interface MessageViewProps {
  question?: QIMessage;
  answer?: QIMessage;
  isPending?: boolean;
  pendingStatus?: string;
  traceSteps?: TraceStep[];
  onRefreshNews?: (query: string) => Promise<boolean>;
  onRefreshMarketSession?: () => Promise<void>;
  onChangeChartPeriod: (ticker: string, period: QiChartPeriod) => Promise<void>;
  onOpenInGp: (ticker: string) => void;
  onChangeFundamentalsPeriod: (ticker: string, periodType: QiFundamentalsPeriod) => Promise<void>;
  onOpenInFnd: (ticker: string) => void;
  onOpenInAnr?: (ticker: string) => void;
  onOpenCommand?: (cmd: string) => void;
}

const QiSkeleton: React.FC<{ shape: 'generic' | 'table' | 'news' | 'chart' | 'fundamentals' }> = ({ shape }) => (
  <div aria-hidden="true" className="space-y-3 py-1 max-h-[380px] overflow-hidden">
    <div className="h-3.5 w-48 rounded qi-skeleton-bar" />
    {shape === 'table' ? (
      <>
        <div className="border border-[#222] rounded overflow-hidden">
          <div className="grid grid-cols-3 gap-2 p-2 bg-[#0d0d0d] border-b border-[#222]">
            <div className="h-3 rounded qi-skeleton-bar" />
            <div className="h-3 rounded qi-skeleton-bar" />
            <div className="h-3 rounded qi-skeleton-bar" />
          </div>
          {Array.from({ length: 6 }).map((_, r) => (
            <div key={r} className="grid grid-cols-3 gap-2 p-2 border-b border-[#1a1a1a] last:border-b-0">
              <div className="h-3 rounded qi-skeleton-bar" />
              <div className="h-3 rounded qi-skeleton-bar" />
              <div className="h-3 rounded qi-skeleton-bar" />
            </div>
          ))}
        </div>
        <div className="space-y-2 pt-1">
          <div className="h-3 w-full rounded qi-skeleton-bar" />
          <div className="h-3 w-4/5 rounded qi-skeleton-bar" />
        </div>
      </>
    ) : shape === 'fundamentals' ? (
      <div className="space-y-3">
        <div className="rounded border border-[#222] bg-[#050505] p-3 space-y-2">
          <div className="h-3 w-40 rounded qi-skeleton-bar" />
          <div className="h-[140px] flex items-end gap-3 pt-4 border-b border-[#1a1a1a] pb-2">
            {[45, 70, 55, 85, 95].map((h, i) => (
              <div key={i} className="flex-1 flex items-end gap-1 h-full">
                <div className="flex-1 rounded-t qi-skeleton-bar" style={{ height: `${h}%` }} />
                <div className="flex-1 rounded-t qi-skeleton-bar" style={{ height: `${Math.max(20, h - 25)}%` }} />
              </div>
            ))}
          </div>
          <div className="h-3 w-3/4 rounded qi-skeleton-bar" />
        </div>
      </div>
    ) : shape === 'news' ? (
      <div className="space-y-2.5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="space-y-1.5 pb-2 border-b border-[#1a1a1a] last:border-b-0">
            <div className="h-3.5 w-11/12 rounded qi-skeleton-bar" />
            <div className="h-2.5 w-36 rounded qi-skeleton-bar" />
          </div>
        ))}
      </div>
    ) : (
      <div className="space-y-2">
        <div className="h-3 w-full rounded qi-skeleton-bar" />
        <div className="h-3 w-11/12 rounded qi-skeleton-bar" />
        <div className="h-3 w-4/5 rounded qi-skeleton-bar" />
        <div className="h-3 w-2/3 rounded qi-skeleton-bar" />
      </div>
    )}
  </div>
);

const KNOWN_SOURCE_LABEL_PATTERN =
  '(?:market\\s+snapshot|yahoo(?:\\s+finance)?|reuters|bloomberg|cnbc|wsj|wall\\s+street\\s+journal|ft|financial\\s+times|marketwatch|barron\'?s|sec(?:\\s+edgar)?|edgar|fred|alpaca|newsapi|newsdata|3spread|google(?:\\s+search)?|polymarket|quorix|seeking\\s+alpha|associated\\s+press|ap\\s+news|investopedia|motley\\s+fool|benzinga|zacks|tipranks|morningstar)';

export function stripInlineCitations(text: string): string {
  if (!text) return '';
  return (
    text
      // Numeric bracketed markers: [1], [12], 【4】, [headline 1], [source 3]
      .replace(/ ?(?:(?:\[(?:(?:headline|source|ref(?:erence)?)\s+)?\d{1,3}\])|(?:【\d{1,3}】))+/gi, '')
      // Explicit source labels in brackets: [Source: ...], [Sources: ...], [Via: ...]
      .replace(/ ?\[(?:sources?|via|ref(?:erence)?)\s*:[^\]]*\]/gi, '')
      // Known publisher / snapshot labels in brackets: [market snapshot], [Reuters], [Yahoo Finance], etc.
      .replace(new RegExp(` ?\\[${KNOWN_SOURCE_LABEL_PATTERN}\\]`, 'gi'), '')
      // Explicit source labels in parentheses: (Source: ...), (Sources: ...), (via Reuters)
      .replace(/ ?\((?:sources?|ref(?:erence)?)\s*:[^)]*\)/gi, '')
      .replace(new RegExp(` ?\\(via\\s+${KNOWN_SOURCE_LABEL_PATTERN}[^)]*\\)`, 'gi'), '')
      .replace(new RegExp(` ?\\(${KNOWN_SOURCE_LABEL_PATTERN}\\)`, 'gi'), '')
      // Clean up any double spaces before punctuation left by removals
      .replace(/[ \t]+([.,;:!?])/g, '$1')
  );
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractArticleTitle(rawTitle: string): string {
  const trimmed = rawTitle.trim();
  // Strip leading "Publisher: " prefix (e.g. "Biztoc: US closes lower as Fed favors more rate hikes")
  const colonIdx = trimmed.indexOf(': ');
  if (colonIdx > 0 && colonIdx <= 40) {
    return trimmed.slice(colonIdx + 2).trim();
  }
  return trimmed;
}

const UNLINKABLE_AGGREGATOR_HOSTS = new Set(['biztoc.com', 'www.biztoc.com', 'alltoc.com', 'www.alltoc.com']);

export function isLinkableArticleUrl(url: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (UNLINKABLE_AGGREGATOR_HOSTS.has(host)) return false;
    return true;
  } catch {
    return false;
  }
}

export function linkReferencedArticleTitles(
  text: string,
  links: Array<{ title: string; url: string }>
): string {
  if (!text) return text;
  // Unwrap any nested markdown link URLs like [Title]([https://...](https://...)) -> [Title](https://...)
  const normalizedText = text.replace(
    /\[([^\]]+)\]\(\[\s*(https?:\/\/[^\s\]]+)\s*\]\(\s*(?:https?:\/\/[^\s)]+)\s*\)\)/gi,
    '[$1]($2)'
  );
  if (!links || links.length === 0) return normalizedText;

  // Map normalized title -> unique URL (drop ambiguous titles with conflicting URLs)
  const titleToUrl = new Map<string, string | null>();
  const candidates: Array<{ title: string; norm: string; url: string }> = [];

  for (const link of links) {
    if (!link?.url || !link?.title || !isLinkableArticleUrl(link.url)) continue;
    const title = extractArticleTitle(link.title);
    if (title.length < 12) continue;
    const norm = title.toLowerCase();
    const existing = titleToUrl.get(norm);
    if (existing === undefined) {
      titleToUrl.set(norm, link.url);
      candidates.push({ title, norm, url: link.url });
    } else if (existing !== link.url) {
      titleToUrl.set(norm, null); // ambiguous
    }
  }

  // Sort longest titles first so shorter substrings never shadow full titles
  const unique = candidates
    .filter((c) => titleToUrl.get(c.norm) === c.url)
    .sort((a, b) => b.title.length - a.title.length);

  if (unique.length === 0) return normalizedText;

  // Single-pass replacement on plain-text segments only (never inside existing markdown links)
  const lookup = new Map(unique.map((c) => [c.norm, c.url]));
  const combinedRe = new RegExp(
    unique.map((c) => escapeRegExp(c.title)).join('|'),
    'gi'
  );

  const parts = normalizedText.split(/(\[[^\]]*\]\([^)]*\))/g);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i].replace(combinedRe, (match) => {
      const url = lookup.get(match.toLowerCase());
      return url ? `[${match}](${url})` : match;
    });
  }

  return parts.join('');
}

const COMPARE_STOP_WORDS = new Set([
  'COMPARE', 'AND', 'WITH', 'VS', 'VERSUS', 'TO', 'OR', 'METRICS', 'METRIC',
  'STOCK', 'STOCKS', 'FOR', 'IN', 'OF', 'THE', 'ON', 'AT', 'BY', 'IS', 'ARE',
  'HOW', 'WHAT', 'WHICH', 'BETTER', 'BUY', 'NOW', 'TODAY', 'LATEST', 'NEWS',
]);

function extractCompareTickers(questionText?: string): string[] {
  if (!questionText || !/\b(compare|vs\.?|versus)\b/i.test(questionText)) {
    return [];
  }
  const matches = questionText.match(/\b[A-Z]{1,5}\b/g) || [];
  return Array.from(new Set(matches.filter((t) => !COMPARE_STOP_WORDS.has(t))));
}

export const MessageView: React.FC<MessageViewProps> = ({
  question,
  answer,
  isPending = false,
  pendingStatus,
  traceSteps = [],
  onRefreshNews,
  onRefreshMarketSession,
  onChangeChartPeriod,
  onOpenInGp,
  onChangeFundamentalsPeriod,
  onOpenInFnd,
  onOpenInAnr,
  onOpenCommand,
}) => {
  const [sourcesExpanded, setSourcesExpanded] = useState(false);
  const [traceExpanded, setTraceExpanded] = useState(false);
  const [highlightedSource, setHighlightedSource] = useState<number | null>(null);
  const [detailsModalSection, setDetailsModalSection] = useState<'model' | 'data' | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const targetStatus = pendingStatus || 'CONNECTING TO MODEL';
  const [typedStatus, setTypedStatus] = useState(targetStatus);
  const [erasingText, setErasingText] = useState<string | null>(null);
  const lastStatusRef = useRef<string>('');
  const prevPendingRef = useRef<boolean>(isPending);
  const pendingStartRef = useRef<number | null>(isPending ? Date.now() : null);
  const safeLinks = useMemo(() => dedupeLinks(answer?.links), [answer?.links]);

  const hideAnswerForErase = isPending || erasingText !== null;

  useEffect(() => {
    if (isPending) {
      if (pendingStartRef.current === null) {
        pendingStartRef.current = Date.now();
      }
      if (targetStatus) {
        lastStatusRef.current = targetStatus;
      }
    }
  }, [isPending, targetStatus]);

  useLayoutEffect(() => {
    const wasPending = prevPendingRef.current;
    prevPendingRef.current = isPending;
    if (!wasPending || isPending) return;

    const elapsedMs =
      answer?.elapsedMs !== undefined
        ? answer.elapsedMs
        : pendingStartRef.current !== null
          ? Date.now() - pendingStartRef.current
          : 0;
    pendingStartRef.current = null;

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const textToErase = lastStatusRef.current || '';
    if (prefersReduced || !textToErase || elapsedMs < 1500) {
      setErasingText(null);
      return;
    }

    let remaining = textToErase;
    setErasingText(remaining);
    const totalMs = 650;
    const tickMs = Math.max(16, Math.floor(totalMs / Math.max(1, textToErase.length)));
    const charsPerTick = textToErase.length > 40 ? Math.ceil(textToErase.length / (totalMs / tickMs)) : 1;
    let pauseTimer: ReturnType<typeof setTimeout> | null = null;

    const timer = setInterval(() => {
      remaining = remaining.slice(0, Math.max(0, remaining.length - charsPerTick));
      if (remaining.length === 0) {
        clearInterval(timer);
        setErasingText('');
        pauseTimer = setTimeout(() => {
          setErasingText(null);
        }, 250);
      } else {
        setErasingText(remaining);
      }
    }, tickMs);

    return () => {
      clearInterval(timer);
      if (pauseTimer) clearTimeout(pauseTimer);
    };
  }, [isPending]);

  useEffect(() => {
    if (!detailsModalSection) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailsModalSection(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [detailsModalSection]);

  useEffect(() => {
    if (!isPending) {
      setTypedStatus(targetStatus);
      return;
    }
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setTypedStatus(targetStatus);
      return;
    }
    setTypedStatus('');
    let idx = 0;
    const stepMs = Math.max(10, Math.min(25, Math.floor(700 / Math.max(1, targetStatus.length))));
    const timer = setInterval(() => {
      idx++;
      setTypedStatus(targetStatus.slice(0, idx));
      if (idx >= targetStatus.length) {
        clearInterval(timer);
      }
    }, stepMs);
    return () => clearInterval(timer);
  }, [isPending, targetStatus]);

  useEffect(() => {
    if (!isPending) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [isPending]);

  const handleCitationClick = (index: number) => {
    setSourcesExpanded(true);
    setHighlightedSource(index);
  };

  const skeletonShape: 'generic' | 'table' | 'news' | 'chart' | 'fundamentals' = useMemo(() => {
    const allLabels = [targetStatus, ...traceSteps.map((s) => s.label)].join(' ');
    if (/\bFUNDAMENTALS\b/.test(allLabels)) return 'fundamentals';
    if (/\bCHART\b/.test(allLabels)) return 'chart';
    if (/\b(QUOTE|OVERVIEW|EARNINGS)\b/.test(allLabels)) return 'table';
    if (/\bNEWS\b/.test(allLabels)) return 'news';
    return 'generic';
  }, [targetStatus, traceSteps]);

  return (
    <div
      aria-busy={isPending ? 'true' : undefined}
      className="w-full rounded border border-[#333] overflow-hidden text-[13px] font-mono shadow-sm text-left bg-black text-zinc-300"
    >
      {question && (
        <div className="bg-[#222] text-[#ff9900] p-3 border-b border-[#ff9900]/30 flex items-start justify-between gap-3">
          <span className="sr-only">User query:</span>
          <div className="whitespace-pre-wrap leading-relaxed select-text font-mono text-[13px] flex gap-2 min-w-0 flex-1">
            <span className="opacity-70 select-none" aria-hidden="true">&gt;</span>
            <span>{question.text}</span>
          </div>
          {isPending ? (
            <span className="shrink-0 text-xs font-mono text-zinc-400 tabular-nums pt-0.5" title="Response time">
              {elapsedSec}s
            </span>
          ) : (
            answer?.elapsedMs !== undefined && (
              <span className="shrink-0 text-xs font-mono text-zinc-400 tabular-nums pt-0.5" title="Response time">
                {formatResponseTime(answer.elapsedMs)}
              </span>
            )
          )}
        </div>
      )}

      <div className="bg-black text-zinc-300 pt-4 px-3 pb-3">
        {hideAnswerForErase && (
          <div className="flex items-center justify-between gap-2 mb-2 h-6">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span
                role="img"
                aria-label="QUORIX Intelligence"
                title="QUORIX Intelligence"
                className="inline-flex shrink-0"
              >
                <QiBadge />
              </span>
              <span
                aria-live="polite"
                className="flex items-center gap-1 text-xs font-mono text-zinc-300 min-w-0 truncate"
              >
                <span className="text-zinc-400">·</span>
                <span className="truncate">{erasingText !== null ? erasingText : typedStatus}</span>
                <span
                  aria-hidden="true"
                  className="qi-cursor-blink shrink-0 inline-block w-px h-[1.2em] align-text-bottom bg-[#3498db]"
                />
              </span>
            </div>
            {!question && isPending && (
              <span className="shrink-0 text-xs font-mono text-zinc-400 tabular-nums" title="Response time">
                {elapsedSec}s
              </span>
            )}
          </div>
        )}

        {hideAnswerForErase ? null : answer ? (
          (answer.payload as QiNewsPayload | undefined)?.type === 'news' ? (
            <>
              <NewsResponse
                payload={answer.payload as QiNewsPayload}
                onRefresh={onRefreshNews}
                onOpenCommand={onOpenCommand}
                query={question?.text}
              />
              <div className="relative mt-2.5 pt-2 border-t border-zinc-800/70">
                <div className="min-w-0 min-h-[18px] [&>div]:mt-0 [&>div]:pt-0 [&>div]:border-t-0">
                  <SourcesSection
                    links={answer.links}
                    expanded={sourcesExpanded}
                    onToggle={() => setSourcesExpanded((prev) => !prev)}
                    highlightedIndex={highlightedSource}
                    dataProviders={answer.dataProviders}
                    modelId={answer.modelId}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setDetailsModalSection('model')}
                  aria-label={`Model & data details: ${answer.modelId || 'DETERMINISTIC (NO LLM)'}${answer.dataProviders?.length ? ` · DATA: ${answer.dataProviders.join(', ')}` : ''}`}
                  title={`${answer.modelId || 'DETERMINISTIC (NO LLM)'}${answer.dataProviders?.length ? ` · DATA: ${answer.dataProviders.join(', ')}` : ''}`}
                  className="absolute right-0 top-[7px] shrink-0 inline-flex items-center justify-center gap-1.5 px-1.5 py-0.5 rounded border border-[#222] bg-[#0a0a0a] text-zinc-400 hover:text-white hover:border-[#444] text-xs cursor-pointer"
                >
                  <Cpu size={12} />
                </button>
              </div>
              {detailsModalSection && (
                <div
                  role="dialog"
                  aria-modal="true"
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
                  onClick={() => setDetailsModalSection(null)}
                >
                  <div
                    className="w-full max-w-md rounded border border-[#333] bg-black p-4 space-y-3 text-[13px] font-mono shadow-xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between border-b border-[#222] pb-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#ff9900]">
                        MODEL DETAILS
                      </span>
                      <button
                        type="button"
                        onClick={() => setDetailsModalSection(null)}
                        aria-label="Close details modal"
                        className="text-zinc-400 hover:text-white cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <div className="space-y-1 text-xs text-zinc-300">
                      <div className="text-[#ff9900] font-bold uppercase tracking-wider">MODEL</div>
                      <div>Provider: {answer.provider || 'fallback'}</div>
                      <div>Model ID: {answer.modelId || 'none'}</div>
                      <div>Grounded: {answer.grounded ? 'yes' : 'no'}</div>
                      {answer.elapsedMs !== undefined && (
                        <div>Elapsed: {formatResponseTime(answer.elapsedMs)}</div>
                      )}
                    </div>
                    <div className="space-y-1 text-xs text-zinc-300 border-t border-[#222] pt-2">
                      <div className="text-[#ff9900] font-bold uppercase tracking-wider">DATA SOURCES</div>
                      {answer.dataProviders && answer.dataProviders.length > 0 ? (
                        <div>{answer.dataProviders.join(' · ')}</div>
                      ) : (
                        <div className="text-zinc-400">NO LIVE DATA USED</div>
                      )}
                    </div>
                    <div className="space-y-1 text-xs text-zinc-300 border-t border-[#222] pt-2">
                      <div className="text-[#ff9900] font-bold uppercase tracking-wider">EXECUTION TRACE</div>
                      {traceSteps.length > 0 ? (
                        <div className="max-h-48 overflow-y-auto space-y-1 pr-1 text-xs text-zinc-400">
                          {traceSteps.map((s, idx) => (
                            <div key={`${s.at}-${idx}`} className="flex items-center justify-between gap-2">
                              <span className="truncate">✓ {s.label}</span>
                              <span className="tabular-nums shrink-0 text-zinc-400">
                                {(() => {
                                  const endAt =
                                    idx < traceSteps.length - 1
                                      ? traceSteps[idx + 1].at
                                      : (answer as any)?.completedAt ??
                                        (answer?.elapsedMs !== undefined ? traceSteps[0].at + answer.elapsedMs : undefined);
                                  if (endAt === undefined) return 'done';
                                  const durMs = Math.max(0, endAt - s.at);
                                  return durMs < 50 ? '<0.1s' : `${(durMs / 1000).toFixed(1)}s`;
                                })()}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-zinc-400 text-xs">NO TRACE DATA RECORDED</div>
                      )}
                    </div>
                    <div className="border-t border-[#222] pt-3 flex items-center justify-end gap-2">
                      <a
                        href={buildGitHubIssueUrl({
                          question: question?.text,
                          answer,
                          traceSteps,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Submit issue on GitHub with this message's details"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#ff9900]/50 bg-[#ff9900]/10 text-[#ff9900] hover:bg-[#ff9900] hover:text-black text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                      >
                        <ExternalLink size={12} />
                        <span>SUBMIT ISSUE</span>
                      </a>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (answer.payload as QiMarketSessionPayload | undefined)?.kind === 'market_session' ? (
            <>
              {(answer.payload as QiMarketSessionPayload).narrative ? (
                <div className="mb-3 text-[13px] leading-relaxed text-zinc-200">
                  <QiMarkdown
                    text={linkReferencedArticleTitles(
                      stripInlineCitations((answer.payload as QiMarketSessionPayload).narrative || ''),
                      safeLinks
                    )}
                    sourceCount={safeLinks.length}
                    onCitationClick={handleCitationClick}
                  />
                </div>
              ) : null}
              <QiMarketSessionBlock
                payload={answer.payload as QiMarketSessionPayload}
                onRefresh={onRefreshMarketSession}
                onOpenCommand={onOpenCommand}
              />
              <div className="relative mt-2.5 pt-2 border-t border-zinc-800/70">
                <div className="min-w-0 min-h-[18px] [&>div]:mt-0 [&>div]:pt-0 [&>div]:border-t-0">
                  <SourcesSection
                    links={answer.links}
                    expanded={sourcesExpanded}
                    onToggle={() => setSourcesExpanded((prev) => !prev)}
                    highlightedIndex={highlightedSource}
                    dataProviders={answer.dataProviders}
                    modelId={answer.modelId}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setDetailsModalSection('model')}
                  aria-label={`Model & data details: ${answer.modelId || 'DETERMINISTIC (NO LLM)'}${answer.dataProviders?.length ? ` · DATA: ${answer.dataProviders.join(', ')}` : ''}`}
                  title={`${answer.modelId || 'DETERMINISTIC (NO LLM)'}${answer.dataProviders?.length ? ` · DATA: ${answer.dataProviders.join(', ')}` : ''}`}
                  className="absolute right-0 top-[7px] shrink-0 inline-flex items-center justify-center gap-1.5 px-1.5 py-0.5 rounded border border-[#222] bg-[#0a0a0a] text-zinc-400 hover:text-white hover:border-[#444] text-xs cursor-pointer"
                >
                  <Cpu size={12} />
                </button>
              </div>
              {detailsModalSection && (
                <div
                  role="dialog"
                  aria-modal="true"
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
                  onClick={() => setDetailsModalSection(null)}
                >
                  <div
                    className="w-full max-w-md rounded border border-[#333] bg-black p-4 space-y-3 text-[13px] font-mono shadow-xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between border-b border-[#222] pb-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#ff9900]">
                        MODEL DETAILS
                      </span>
                      <button
                        type="button"
                        onClick={() => setDetailsModalSection(null)}
                        aria-label="Close details modal"
                        className="text-zinc-400 hover:text-white cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <div className="space-y-1 text-xs text-zinc-300">
                      <div className="text-[#ff9900] font-bold uppercase tracking-wider">MODEL</div>
                      <div>Execution: {answer.modelId || 'DETERMINISTIC (NO LLM)'}</div>
                    </div>
                    {answer.dataProviders && answer.dataProviders.length > 0 && (
                      <div className="space-y-1 text-xs text-zinc-300 border-t border-[#222] pt-2">
                        <div className="text-[#ff9900] font-bold uppercase tracking-wider">DATA SOURCES</div>
                        <div>{answer.dataProviders.join(', ')}</div>
                      </div>
                    )}
                    {answer.traceSteps && answer.traceSteps.length > 0 && (
                      <div className="space-y-1 text-xs text-zinc-300 border-t border-[#222] pt-2">
                        <div className="text-[#ff9900] font-bold uppercase tracking-wider">EXECUTION TRACE</div>
                        {answer.traceSteps.map((s, i) => (
                          <div key={i}>{s.label}</div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : (answer.payload as QiAnalystPayload | undefined)?.type === 'analyst' ? (
            <>
              <QiAnalystBlock
                payload={answer.payload as QiAnalystPayload}
                onOpenInAnr={(t) => (onOpenInAnr ? onOpenInAnr(t) : onOpenInFnd(t))}
                onOpenCommand={onOpenCommand}
              />
              <SourcesSection
                links={answer.links}
                expanded={sourcesExpanded}
                onToggle={() => setSourcesExpanded((prev) => !prev)}
                highlightedIndex={highlightedSource}
              />
            </>
          ) : (answer.payload as QiFundamentalsPayload | undefined)?.type === 'fundamentals' ? (
            <>
              <QiFundamentalsBlock
                payload={answer.payload as QiFundamentalsPayload}
                onChangePeriodType={onChangeFundamentalsPeriod}
                onOpenInFnd={onOpenInFnd}
                onOpenCommand={onOpenCommand}
              />
              <SourcesSection
                links={answer.links}
                expanded={sourcesExpanded}
                onToggle={() => setSourcesExpanded((prev) => !prev)}
                highlightedIndex={highlightedSource}
              />
            </>
          ) : (answer.payload as QiChartPayload | undefined)?.type === 'chart' ? (
            <>
              <QiChartBlock
                payload={answer.payload as QiChartPayload}
                onChangePeriod={onChangeChartPeriod}
                onOpenInGp={onOpenInGp}
                onOpenCommand={onOpenCommand}
              />
              <SourcesSection
                links={answer.links}
                expanded={sourcesExpanded}
                onToggle={() => setSourcesExpanded((prev) => !prev)}
                highlightedIndex={highlightedSource}
              />
            </>
          ) : (answer.payload as QiAnalystPayload | undefined)?.type === 'analyst' ? (
            <>
              <QiAnalystBlock
                payload={answer.payload as QiAnalystPayload}
                onOpenInAnr={(t) => (onOpenInAnr ? onOpenInAnr(t) : onOpenInFnd(t))}
                onOpenCommand={onOpenCommand}
              />
              <SourcesSection
                links={answer.links}
                expanded={sourcesExpanded}
                onToggle={() => setSourcesExpanded((prev) => !prev)}
                highlightedIndex={highlightedSource}
              />
            </>
          ) : (answer.payload as QiFundamentalsPayload | undefined)?.type === 'fundamentals' ? (
            <>
              <QiFundamentalsBlock
                payload={answer.payload as QiFundamentalsPayload}
                onChangePeriodType={onChangeFundamentalsPeriod}
                onOpenInFnd={onOpenInFnd}
                onOpenCommand={onOpenCommand}
              />
              <SourcesSection
                links={answer.links}
                expanded={sourcesExpanded}
                onToggle={() => setSourcesExpanded((prev) => !prev)}
                highlightedIndex={highlightedSource}
              />
            </>
          ) : (
            <>
              {answer.analyst && answer.analyst.items?.length > 0 && (
                <div className="mb-3">
                  <QiAnalystBlock
                    payload={answer.analyst}
                    onOpenInAnr={(t) => (onOpenInAnr ? onOpenInAnr(t) : onOpenInFnd(t))}
                    onOpenCommand={onOpenCommand}
                  />
                </div>
              )}
              {(() => {
                if (answer.analyst && answer.analyst.items?.length > 0 && answer.overview) {
                  return null;
                }
                if (answer.analyst && answer.analyst.items?.length >= 2) {
                  return null;
                }
                const compareTickers = extractCompareTickers(question?.text);
                if (compareTickers.length >= 2) {
                  return (
                    <QiTickerBlockHeader
                      tickers={compareTickers}
                      onOpenCommand={onOpenCommand}
                    />
                  );
                }
                const hasLeadingHeading = /^\s*#{1,3}\s+/.test(answer.text || '');
                const hasAnalyst = Boolean(answer.analyst && answer.analyst.items?.length > 0);
                if (!hasAnalyst && !hasLeadingHeading && answer.format === 'markdown' && question?.text) {
                  const subheader = deriveQuerySubheader(question.text);
                  if (subheader) {
                    return (
                      <h3 className="mb-2 text-sm font-bold uppercase tracking-wider text-[#ff9900]">
                        {subheader}
                      </h3>
                    );
                  }
                }
                return null;
              })()}
              {answer.analyst && answer.analyst.items?.length > 0 && answer.overview ? (
                <QiTickerOverview data={answer.overview} />
              ) : answer.format === 'markdown' ? (
                <div
                  onClick={(e) => {
                    const anchor = (e.target as HTMLElement | null)?.closest?.('a');
                    const href = anchor?.getAttribute('href');
                    if (href && href.startsWith('?cmd=') && onOpenCommand) {
                      const cmd = new URLSearchParams(href.slice(1)).get('cmd');
                      if (cmd) {
                        e.preventDefault();
                        onOpenCommand(cmd);
                      }
                    }
                  }}
                >
                  <QiMarkdown
                    text={
                      answer.text.replace(/^\s*#{1,3}\s+[^\n]*\s*$/gm, '').trim().length === 0 &&
                      /^\s*#{1,3}\s+news\b/i.test(answer.text || '')
                        ? 'No matching live headlines found for this topic. Try switching to Gemini for web-grounded search.'
                        : linkReferencedArticleTitles(stripInlineCitations(answer.text), safeLinks)
                    }
                    sourceCount={safeLinks.length}
                    onCitationClick={handleCitationClick}
                  />
                </div>
              ) : (answer.payload as QiAnalystPayload | undefined)?.type === 'analyst' ? (
            <QiAnalystBlock
              payload={answer.payload as QiAnalystPayload}
              onOpenInAnr={(t) => (onOpenInAnr ? onOpenInAnr(t) : onOpenInFnd(t))}
              onOpenCommand={onOpenCommand}
            />
          ) : (answer.payload as QiFundamentalsPayload | undefined)?.type === 'fundamentals' ? (
            <QiFundamentalsBlock
              payload={answer.payload as QiFundamentalsPayload}
              onChangePeriodType={onChangeFundamentalsPeriod}
              onOpenInFnd={onOpenInFnd}
              onOpenCommand={onOpenCommand}
            />
          ) : (
                <div className="whitespace-pre-wrap leading-relaxed select-text font-mono text-[13px]">
                  {answer.text}
                </div>
              )}
              <div className="relative mt-2.5 pt-2 border-t border-zinc-800/70">
                <div className="min-w-0 min-h-[18px] [&>div]:mt-0 [&>div]:pt-0 [&>div]:border-t-0">
                  <SourcesSection
                    links={answer.links}
                    expanded={sourcesExpanded}
                    onToggle={() => setSourcesExpanded((prev) => !prev)}
                    highlightedIndex={highlightedSource}
                    dataProviders={answer.dataProviders}
                    modelId={answer.modelId}
                  />
                </div>
                {(answer.provider === 'gemini' || answer.provider === 'local' || (answer.dataProviders && answer.dataProviders.length > 0)) && (
                  <button
                    type="button"
                    onClick={() => setDetailsModalSection(answer.provider === 'gemini' || answer.provider === 'local' ? 'model' : 'data')}
                    aria-label={`Model & data details: ${(answer.provider || 'data').toUpperCase()}${answer.modelId ? ` ${answer.modelId}` : ''}${answer.dataProviders?.length ? ` · DATA: ${answer.dataProviders.join(', ')}` : ''}`}
                    title={`${(answer.provider || 'data').toUpperCase()}${answer.modelId ? ` · ${answer.modelId}` : ''}${answer.dataProviders?.length ? ` · DATA: ${answer.dataProviders.join(', ')}` : ''}`}
                    className="absolute right-0 top-[7px] shrink-0 inline-flex items-center justify-center gap-1.5 px-1.5 py-0.5 rounded border border-[#222] bg-[#0a0a0a] text-zinc-400 hover:text-white hover:border-[#444] text-xs cursor-pointer"
                  >
                    {answer.provider === 'gemini' ? (
                      <Sparkles size={12} />
                    ) : answer.provider === 'local' ? (
                      <Cpu size={12} />
                    ) : (
                      <Database size={12} />
                    )}
                  </button>
                )}
              </div>
              {detailsModalSection && (
                <div
                  role="dialog"
                  aria-modal="true"
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
                  onClick={() => setDetailsModalSection(null)}
                >
                  <div
                    className="w-full max-w-md rounded border border-[#333] bg-black p-4 space-y-3 text-[13px] font-mono shadow-xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between border-b border-[#222] pb-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#ff9900]">
                        {detailsModalSection === 'model' ? 'MODEL DETAILS' : 'DATA SOURCES'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setDetailsModalSection(null)}
                        aria-label="Close details modal"
                        className="text-zinc-400 hover:text-white cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <div className="space-y-1 text-xs text-zinc-300">
                      <div className="text-[#ff9900] font-bold uppercase tracking-wider">MODEL</div>
                      <div>Provider: {answer.provider || 'fallback'}</div>
                      <div>Model ID: {answer.modelId || 'none'}</div>
                      <div>Grounded: {answer.grounded ? 'yes' : 'no'}</div>
                      {(answer.fallbackReason || answer.limitReached || answer.geminiUnavailable) && (
                        <div>
                          Fallback: {answer.fallbackReason || (answer.limitReached ? 'GEMINI LIMIT REACHED' : 'GEMINI UNAVAILABLE')}
                        </div>
                      )}
                      {answer.elapsedMs !== undefined && (
                        <div>
                          Elapsed: {formatResponseTime(answer.elapsedMs)}
                        </div>
                      )}
                    </div>
                    <div className="space-y-1 text-xs text-zinc-300 border-t border-[#222] pt-2">
                      <div className="text-[#ff9900] font-bold uppercase tracking-wider">DATA SOURCES</div>
                      {answer.dataProviders && answer.dataProviders.length > 0 ? (
                        <div>{answer.dataProviders.join(' · ')}</div>
                      ) : (answer.payload as QiAnalystPayload | undefined)?.type === 'analyst' ? (
            <QiAnalystBlock
              payload={answer.payload as QiAnalystPayload}
              onOpenInAnr={(t) => (onOpenInAnr ? onOpenInAnr(t) : onOpenInFnd(t))}
              onOpenCommand={onOpenCommand}
            />
          ) : (answer.payload as QiFundamentalsPayload | undefined)?.type === 'fundamentals' ? (
            <QiFundamentalsBlock
              payload={answer.payload as QiFundamentalsPayload}
              onChangePeriodType={onChangeFundamentalsPeriod}
              onOpenInFnd={onOpenInFnd}
              onOpenCommand={onOpenCommand}
            />
          ) : (
                        <div className="text-zinc-400">NO LIVE DATA USED</div>
                      )}
                    </div>
                    <div className="space-y-1 text-xs text-zinc-300 border-t border-[#222] pt-2">
                      <div className="text-[#ff9900] font-bold uppercase tracking-wider">EXECUTION TRACE</div>
                      {traceSteps.length > 0 ? (
                        <div className="max-h-48 overflow-y-auto space-y-1 pr-1 text-xs text-zinc-400">
                          {traceSteps.map((s, idx) => (
                            <div key={`${s.at}-${idx}`} className="flex items-center justify-between gap-2">
                              <span className="truncate">✓ {s.label}</span>
                              <span className="tabular-nums shrink-0 text-zinc-400">
                                {(() => {
                                  const endAt =
                                    idx < traceSteps.length - 1
                                      ? traceSteps[idx + 1].at
                                      : (answer as any)?.completedAt ??
                                        (answer?.elapsedMs !== undefined ? traceSteps[0].at + answer.elapsedMs : undefined);
                                  if (endAt === undefined) return 'done';
                                  const durMs = Math.max(0, endAt - s.at);
                                  return durMs < 50 ? '<0.1s' : `${(durMs / 1000).toFixed(1)}s`;
                                })()}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-zinc-400 text-xs">NO TRACE DATA RECORDED</div>
                      )}
                    </div>
                    <div className="border-t border-[#222] pt-3 flex items-center justify-end gap-2">
                      <a
                        href={buildGitHubIssueUrl({
                          question: question?.text,
                          answer,
                          traceSteps,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Submit issue on GitHub with this message's details"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#ff9900]/50 bg-[#ff9900]/10 text-[#ff9900] hover:bg-[#ff9900] hover:text-black text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                      >
                        <ExternalLink size={12} />
                        <span>SUBMIT ISSUE</span>
                      </a>
                    </div>
                  </div>
                </div>
              )}
            </>
          )
        ) : null}
      </div>
    </div>
  );
};
