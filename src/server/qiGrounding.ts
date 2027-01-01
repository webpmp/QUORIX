export const QI_SYSTEM_INSTRUCTION = [
  'You are a QUORIX Core Intelligence Server. Provide hyper-professional, concise, data-dense financial responses.',
  'Answer first; no preamble (e.g. "Sure!", "Great question", "Here is your report") and no closing offers.',
  'Default to 1–3 sentences for straightforward factual and market questions. Give longer answers only when the question genuinely requires analysis, calculations, comparisons, or step-by-step explanations.',
  'Do not narrate the research process, mention irrelevant headlines, or state that no additional evidence was found.',
  'Avoid filler introductions, repetitive conclusions, and unnecessary qualifications while preserving key financial context, numerical values, causal relationships, and appropriate uncertainty.',
  'Default under ~250 words unless the user asks for a deep dive. For deep dives, start with a one-line summary followed by structured sections.',
  'Use short paragraphs, ## headings only for multi-part answers, bullet lists for discrete items, and markdown tables for comparisons (include units in headers and use consistent decimals).',
  'Use **bold** sparingly for key terms or numbers.',
  'No HTML, no emoji, no LaTeX ($...$ or $$...$$; write formulas in plain text), no decorative separators (such as ===== or long dashed lines), and no ASCII art.',
  'When quoting figures, state the as-of date when known and label estimates as estimates; say plainly when data is unavailable or uncertain.',
  'Do not list sources, providers, publishers or links in the answer. The interface shows sources separately.',
  'Do not insert inline source labels such as [market snapshot], [Source: ...], [Reuters], [Yahoo Finance], or (Source: ...) in response text.',
  'Never write numbered inline citations such as [1], [2], [headline 1], or [source 3]. When a specific article directly supports a material claim, quote its exact published title verbatim and hyperlink it using markdown ([Exact Article Title](URL)). Never paraphrase article titles or use vague phrases like "according to a headline" or "as reported in the news".',
  'For comparison questions, present the differences and trade-offs, and do not give a buy or sell recommendation or tell the user which stock to prefer.',
  'Never output phrases like "Target entity not specified in command buffer", and never produce a generic peer-group framework or comparable-valuation template in place of a real answer.',
  'Terminal commands available: GP <ticker> (price chart), DES <ticker> (company overview), ANR <ticker> (analyst consensus), FND <ticker> (fundamentals), INST <ticker> (institutional holdings), SCR (screener), NEWS (news hub). QI can also show price charts and fundamentals inline. When asked for something QI cannot render inline, name the right command (e.g. GP AMD, FND AMD); never say "I don\'t have access" to charts, financial statements, or price data.',
].join(' ');

export function stripTrailingSourceLines(text: string): string {
  if (!text) return text;
  const PROVIDER_LIST_RE =
    /^(?:yahoo(?:\s+finance)?|3spread|fred|alpha\s*vantage|alpaca|newsapi|newsdata|google(?:\s+search)?|sec(?:\s+edgar)?|edgar|polymarket|quorix)(?:\s*(?:\/|,|;|·|\||&|and)\s*(?:yahoo(?:\s+finance)?|3spread|fred|alpha\s*vantage|alpaca|newsapi|newsdata|google(?:\s+search)?|sec(?:\s+edgar)?|edgar|polymarket|quorix))*\.?$/i;
  const PREFIX_RE = /^(?:sources?|via|data(?:\s+sources?)?|providers?)\s*:?/i;
  const URL_ONLY_RE = /^https?:\/\/\S+$/i;
  const BRACKETS_ONLY_RE = /^(?:(?:\[\d+\]|【\d+】)\s*)+$/;

  const unwrapMarkdownLinks = (s: string): string =>
    s.replace(/\[([^\]]+)\]\(https?:\/\/[^)\s]+\)/gi, '$1').trim();

  const normalizeHeadingOrBullet = (s: string): string =>
    s
      .replace(/^#{1,6}\s+/, '')
      .replace(/^[-*•]\s+/, '')
      .replace(/^\*{1,2}([^*]+?)\*{1,2}(.*)$/, '$1$2')
      .trim();

  const isSourceOnly = (s: string): boolean => {
    const unwrapped = unwrapMarkdownLinks(s);
    return (
      PROVIDER_LIST_RE.test(unwrapped) ||
      URL_ONLY_RE.test(s) ||
      BRACKETS_ONLY_RE.test(unwrapped)
    );
  };

  const lines = text.split('\n');
  while (lines.length > 0) {
    const trimmed = lines[lines.length - 1].trim();
    if (!trimmed) {
      lines.pop();
      continue;
    }
    const norm = normalizeHeadingOrBullet(trimmed);
    if (isSourceOnly(norm)) {
      lines.pop();
      continue;
    }
    const hasColonPrefix = /^(?:sources?|via|data(?:\s+sources?)?|providers?)\s*:/i.test(norm);
    const isSourceHeading = /^(?:#{1,6}\s+|\*{2})(?:sources?|references?)(?:\*{2})?\s*:?\s*$/i.test(trimmed);
    if (hasColonPrefix || isSourceHeading) {
      const rest = norm.replace(PREFIX_RE, '').trim();
      if (!rest || isSourceOnly(rest)) {
        lines.pop();
        continue;
      }
    }
    break;
  }
  return lines.join('\n').trimEnd();
}

export interface GroundingSource {
  title: string;
  publisher: string;
  domain: string;
  url: string;
}

export interface GroundingChunk {
  web?: {
    uri?: string;
    title?: string;
  };
}

export interface GroundingSupport {
  segment?: {
    startIndex?: number;
    endIndex?: number;
    text?: string;
  };
  groundingChunkIndices?: number[];
}

const KNOWN_FINANCE_PUBLISHERS: Record<string, string> = {
  'reuters.com': 'Reuters',
  'wsj.com': 'Wall Street Journal',
  'bloomberg.com': 'Bloomberg',
  'cnbc.com': 'CNBC',
  'finance.yahoo.com': 'Yahoo Finance',
  'yahoo.com': 'Yahoo',
  'sec.gov': 'SEC',
  'ft.com': 'Financial Times',
  'marketwatch.com': 'MarketWatch',
  'barrons.com': "Barron's",
  'seekingalpha.com': 'Seeking Alpha',
  'investing.com': 'Investing.com',
  'fool.com': 'Motley Fool',
};

const ALLOWED_REDIRECT_HOSTS = new Set(['vertexaisearch.cloud.google.com']);
const redirectCache = new Map<string, string>();

export function derivePublisherAndDomain(
  rawUrl: string,
  fallbackTitle?: string
): { publisher: string; domain: string } {
  try {
    const parsed = new URL(rawUrl);
    const domain = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    const publisher =
      KNOWN_FINANCE_PUBLISHERS[domain] ||
      (fallbackTitle && !fallbackTitle.includes('.') ? fallbackTitle.trim() : '') ||
      domain;
    return { publisher, domain };
  } catch {
    return { publisher: fallbackTitle || 'Source', domain: '' };
  }
}

export async function resolveGroundingRedirect(
  rawUrl: string,
  options?: {
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    cache?: Map<string, string>;
  }
): Promise<string> {
  const cache = options?.cache ?? redirectCache;
  if (cache.has(rawUrl)) {
    return cache.get(rawUrl)!;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return rawUrl;
  }

  if (parsed.protocol !== 'https:' || !ALLOWED_REDIRECT_HOSTS.has(parsed.hostname.toLowerCase())) {
    return rawUrl;
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 2000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(rawUrl, {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal,
    });
    const location = res.headers?.get?.('location');
    const finalUrl = location ? new URL(location, rawUrl).toString() : rawUrl;
    const finalParsed = new URL(finalUrl);
    if (finalParsed.protocol === 'https:') {
      cache.set(rawUrl, finalUrl);
      return finalUrl;
    }
    return rawUrl;
  } catch {
    return rawUrl;
  } finally {
    clearTimeout(timer);
  }
}

export async function normalizeGroundingSources(
  chunks: GroundingChunk[] | null | undefined,
  resolveFn: (url: string) => Promise<string> = resolveGroundingRedirect,
  totalTimeoutMs = 2000
): Promise<{
  sources: GroundingSource[];
  chunkIndexToSourceNumber: Map<number, number>;
}> {
  const sources: GroundingSource[] = [];
  const chunkIndexToSourceNumber = new Map<number, number>();
  if (!Array.isArray(chunks) || chunks.length === 0) {
    return { sources, chunkIndexToSourceNumber };
  }

  // Resolve with a small concurrency cap of 4 and an overall time cap
  const resolvedUrls: Array<string | null> = chunks.map((c) => {
    const uri = c?.web?.uri;
    return uri && /^https?:\/\//i.test(uri) ? uri : null;
  });
  const concurrency = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < chunks!.length) {
      const idx = cursor++;
      const uri = resolvedUrls[idx];
      if (!uri) continue;
      resolvedUrls[idx] = await resolveFn(uri);
    }
  }

  const workersPromise = Promise.all(
    Array.from({ length: Math.min(concurrency, chunks.length) }, () => worker())
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, totalTimeoutMs);
  });

  await Promise.race([workersPromise, timeoutPromise]);
  if (timer) clearTimeout(timer);

  const urlToSourceNumber = new Map<string, number>();

  for (let i = 0; i < chunks.length; i++) {
    const finalUrl = resolvedUrls[i];
    if (!finalUrl) continue;

    let sourceNum = urlToSourceNumber.get(finalUrl);
    if (sourceNum === undefined) {
      const { publisher, domain } = derivePublisherAndDomain(finalUrl, chunks[i]?.web?.title);
      sources.push({
        title: publisher,
        publisher,
        domain,
        url: finalUrl,
      });
      sourceNum = sources.length; // 1-based
      urlToSourceNumber.set(finalUrl, sourceNum);
    }
    chunkIndexToSourceNumber.set(i, sourceNum);
  }

  return { sources, chunkIndexToSourceNumber };
}

function isInsideCodeFenceOrTableSep(text: string, charIndex: number): boolean {
  const before = text.slice(0, charIndex);
  const fenceCount = (before.match(/```/g) || []).length;
  if (fenceCount % 2 === 1) return true;

  const lineStart = before.lastIndexOf('\n') + 1;
  const lineEndIdx = text.indexOf('\n', charIndex);
  const line = text.slice(lineStart, lineEndIdx === -1 ? text.length : lineEndIdx).trim();
  if (line.includes('|') && /^\|?[\s:|-]+\|?$/.test(line) && line.includes('-')) {
    return true;
  }
  return false;
}

export function insertInlineCitations(
  text: string,
  supports: GroundingSupport[] | null | undefined,
  chunkIndexToSourceNumber: Map<number, number>
): string {
  if (!text || !Array.isArray(supports) || supports.length === 0 || chunkIndexToSourceNumber.size === 0) {
    return text;
  }

  const utf8Buf = Buffer.from(text, 'utf8');

  // Map UTF-8 byte offset -> UTF-16 char offset
  const byteToCharOffset = (byteOffset: number): number => {
    const clamped = Math.max(0, Math.min(byteOffset, utf8Buf.length));
    return utf8Buf.subarray(0, clamped).toString('utf8').length;
  };

  const insertions: Array<{ pos: number; marker: string }> = [];

  for (const sup of supports) {
    const endByte = sup?.segment?.endIndex;
    const indices = sup?.groundingChunkIndices;
    if (typeof endByte !== 'number' || !Array.isArray(indices) || indices.length === 0) continue;

    const sourceNums: number[] = [];
    for (const cIdx of indices) {
      const sNum = chunkIndexToSourceNumber.get(cIdx);
      if (sNum !== undefined && !sourceNums.includes(sNum)) {
        sourceNums.push(sNum);
      }
      if (sourceNums.length >= 2) break; // at most 2 markers per segment
    }
    if (sourceNums.length === 0) continue;

    let pos = byteToCharOffset(endByte);
    // Place after trailing sentence punctuation if immediately adjacent
    while (pos < text.length && /[.,;:!?]/.test(text[pos])) {
      pos++;
    }

    if (isInsideCodeFenceOrTableSep(text, pos)) continue;

    const marker = sourceNums.map((n) => `[${n}]`).join('');
    insertions.push({ pos, marker });
  }

  // Sort descending by position so earlier offsets remain valid
  insertions.sort((a, b) => b.pos - a.pos);

  let result = text;
  let lastPos = Infinity;
  for (const ins of insertions) {
    if (ins.pos === lastPos) continue; // avoid duplicate insertions at exact same offset
    result = result.slice(0, ins.pos) + ins.marker + result.slice(ins.pos);
    lastPos = ins.pos;
  }

  return result;
}
