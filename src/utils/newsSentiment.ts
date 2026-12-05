import type { NewsItem } from '../types';

export type MarketSentimentLabel = 'BULLISH' | 'NEUTRAL' | 'BEARISH' | 'UNAVAILABLE';
export type HeadlineSentiment = 'positive' | 'negative' | 'neutral';

export interface SectorPullQuote {
  text: string;
  isHeadlineOnly: boolean;
  source: string;
  time: string;
  publishedAt?: string;
  url?: string;
}

export type SentimentConfidence = 'HIGH' | 'LIMITED' | 'INSUFFICIENT';

export interface SectorSentimentIndicator {
  name: string;
  sentiment: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
  score: number; // 0-100
  articleCount: number;
  timeframeLabel: string;
  headlinePoints: HeadlineSentimentPoint[];
  positiveCount: number;
  negativeCount: number;
  neutralCount: number;
  confidence: SentimentConfidence;
  pullQuote: SectorPullQuote | null;
}

export interface HeadlineSentimentPoint {
  id: string;
  title: string;
  sentiment: HeadlineSentiment;
  rawScore: number;
}

export interface DailyMarketSentimentResult {
  overall: MarketSentimentLabel;
  score: number; // 0-100 (50 = neutral)
  narrativeHeadline: string;
  explanation: string;
  timeframeLabel: string;
  sectors: SectorSentimentIndicator[];
  headlinePoints: HeadlineSentimentPoint[];
  analyzedCount: number;
  uniqueClusterCount: number;
  positiveCount: number;
  negativeCount: number;
  neutralCount: number;
  isInsufficientData: boolean;
}

const POSITIVE_TERMS: ReadonlyMap<string, number> = new Map([
  ['surge', 2.0], ['surges', 2.0], ['surged', 2.0],
  ['rally', 1.8], ['rallies', 1.8], ['rallied', 1.8],
  ['soar', 2.0], ['soars', 2.0], ['soared', 2.0],
  ['jump', 1.6], ['jumps', 1.6], ['jumped', 1.6],
  ['gain', 1.4], ['gains', 1.4], ['gained', 1.4],
  ['beat', 1.8], ['beats', 1.8], ['beating', 1.6],
  ['outperform', 1.7], ['outperforms', 1.7], ['outperformed', 1.7],
  ['upgrade', 1.8], ['upgrades', 1.8], ['upgraded', 1.8],
  ['record', 1.4], ['breakthrough', 1.7], ['boom', 1.7],
  ['bullish', 1.9], ['optimism', 1.5], ['optimistic', 1.5],
  ['growth', 1.3], ['expand', 1.3], ['expansion', 1.4],
  ['profit', 1.4], ['profits', 1.4], ['profitable', 1.4],
  ['strong', 1.3], ['stronger', 1.4], ['strength', 1.3],
  ['boost', 1.5], ['boosts', 1.5], ['boosted', 1.5],
  ['rebound', 1.6], ['rebounds', 1.6], ['recovery', 1.5],
  ['approve', 1.6], ['approved', 1.6], ['approval', 1.6],
  ['raise', 1.3], ['raises', 1.3], ['raised', 1.3],
  ['upside', 1.5], ['accelerat', 1.4], ['momentum', 1.2],
  ['easing', 1.3], ['dovish', 1.4], ['stimulus', 1.4],
]);

const NEGATIVE_TERMS: ReadonlyMap<string, number> = new Map([
  ['plunge', 2.1], ['plunges', 2.1], ['plunged', 2.1],
  ['crash', 2.2], ['crashes', 2.2], ['crashed', 2.2],
  ['tumble', 1.9], ['tumbles', 1.9], ['tumbled', 1.9],
  ['slump', 1.8], ['slumps', 1.8], ['slumped', 1.8],
  ['drop', 1.5], ['drops', 1.5], ['dropped', 1.5],
  ['fall', 1.4], ['falls', 1.4], ['fell', 1.4],
  ['decline', 1.5], ['declines', 1.5], ['declined', 1.5],
  ['miss', 1.8], ['misses', 1.8], ['missed', 1.8],
  ['downgrade', 1.9], ['downgrades', 1.9], ['downgraded', 1.9],
  ['bearish', 1.9], ['selloff', 2.0], ['sell-off', 2.0],
  ['loss', 1.6], ['losses', 1.6], ['losing', 1.5],
  ['weak', 1.5], ['weaker', 1.5], ['weakness', 1.5],
  ['layoff', 1.8], ['layoffs', 1.8], ['cuts', 1.3],
  ['recession', 2.0], ['default', 2.1], ['bankruptcy', 2.3],
  ['probe', 1.5], ['investigation', 1.5], ['lawsuit', 1.5],
  ['penalty', 1.6], ['fine', 1.4], ['fined', 1.6],
  ['warning', 1.6], ['warns', 1.6], ['warned', 1.6],
  ['risk', 1.1], ['risks', 1.1], ['fear', 1.5], ['fears', 1.5],
  ['inflation', 1.2], ['hawkish', 1.4], ['tariff', 1.4], ['tariffs', 1.4],
  ['downside', 1.5], ['slowdown', 1.6], ['contraction', 1.8],
  ['halt', 1.6], ['halted', 1.6], ['suspend', 1.6], ['suspended', 1.6],
]);

const NEGATION_WORDS = new Set([
  'not', 'no', 'never', 'neither', 'nor', 'without', 'hardly', 'barely',
  "don't", "doesn't", "didn't", "won't", "wouldn't", "can't", "couldn't",
  'despite', 'avoids', 'avoided',
]);

const MARKET_IMPACT_PATTERNS = [
  /\b(earnings|revenue|eps|guidance|outlook|forecast|quarterly|q[1-4])\b/i,
  /\b(fed|federal reserve|fomc|ecb|boj|rate cut|rate hike|interest rate|cpi|ppi|gdp|payroll|jobs report|inflation)\b/i,
  /\b(merger|acquisition|acquire|buyout|ipo|sec|antitrust|tariff|sanction)\b/i,
  /\b(upgrade|downgrade|price target|dividend|buyback|repurchase)\b/i,
];

const OPINION_PATTERNS = [
  /\b(opinion|editorial|commentary|podcast|newsletter|why i|should you|top \d+ stocks|best stocks|stocks to buy|motley fool)\b/i,
  /\?\s*$/,
];

const ADMINISTRATIVE_PATTERNS = [
  /\b(declares? (?:quarterly|monthly|regular|special) (?:dividend|distribution)|coupon payment|form 8-k|shareholder alert|class action|reminds investors|deadline alert)\b/i,
  /\b(prices?\s+as\s+of|data\s+as\s+of|market\s+update\s+as\s+of|stocks?\s+at|market\s+snapshot)\b.*\b(\d{1,2}:\d{2}(\s*(?:am|pm))?(\s*(?:et|est|edt|utc|gmt))?|the\s+close)\b/i,
  /^(?:prices?|stocks?|market\s+data)\s+(?:as\s+of|at)\s+(?:\d{1,2}:\d{2}|the\s+close)\b/i,
];

const LOW_VALUE_OBSERVATION_RE =
  /\b(\d+\s+(?:popular|top|best|worst|hot|cheap|undervalued|growth|dividend|ai|tech|cloud)\s+stocks?|stocks?\s+to\s+(?:buy|watch|sell|avoid|own|hold)|best\s+stocks?\s+for\s+\d{4}|price\s+target|motley\s+fool|how\s+to\s+invest|should\s+you\s+buy|why\s+i\s+|potential\s+upside|one\s+analyst\s+says|this\s+stock\s+rose)\b|\?\s*$/i;

const SECTOR_RULES: Array<{ name: string; pattern: RegExp }> = [
  {
    name: 'AI',
    pattern: /\b(ai|artificial intelligence|openai|anthropic|llm|generative ai|machine learning)\b/i,
  },
  {
    name: 'SEMICONDUCTORS',
    pattern: /\b(semiconductor|chip|chips|gpu|nvidia|amd|intel|tsmc|broadcom|micron|qualcomm|asml)\b/i,
  },
  {
    name: 'TECHNOLOGY',
    pattern: /\b(cloud|software|saas|cybersecurity|apple|microsoft|google|alphabet|meta|amazon|tech|big tech)\b/i,
  },
  {
    name: 'MACRO & RATES',
    pattern: /\b(fed|federal reserve|fomc|inflation|cpi|ppi|gdp|treasury|yield|bond|bonds|rate|rates|jobs|payroll|unemployment|central bank|ecb|boj)\b/i,
  },
  {
    name: 'FINANCIALS',
    pattern: /\b(bank|banks|banking|jpmorgan|goldman|morgan stanley|citigroup|wells fargo|credit|lending|fintech|insurance|wall street)\b/i,
  },
  {
    name: 'ENERGY',
    pattern: /\b(oil|crude|brent|wti|opec|natural gas|energy|solar|wind|nuclear|exxon|chevron)\b/i,
  },
  {
    name: 'COMMODITIES',
    pattern: /\b(gold|silver|copper|lithium|mining|iron ore|wheat|corn|commodities)\b/i,
  },
  {
    name: 'HEALTHCARE',
    pattern: /\b(fda|pharma|biotech|drug|drugs|clinical|trial|healthcare|medical|vaccine|eli lilly|pfizer|unitedhealth)\b/i,
  },
  {
    name: 'CONSUMER & RETAIL',
    pattern: /\b(retail|consumer|walmart|target|costco|e-commerce|auto|ev|tesla|airline|travel|housing)\b/i,
  },
  {
    name: 'INDUSTRIALS',
    pattern: /\b(manufacturing|industrial|aerospace|defense|boeing|caterpillar|logistics|shipping|freight)\b/i,
  },
  {
    name: 'CRYPTO & DIGITAL ASSETS',
    pattern: /\b(bitcoin|btc|ethereum|eth|crypto|cryptocurrency|blockchain|solana|stablecoin)\b/i,
  },
  {
    name: 'GOVERNMENT & POLICY',
    pattern: /\b(congress|senate|white house|tariff|tariffs|sanction|sanctions|sec|antitrust|regulation|regulatory|policy)\b/i,
  },
  {
    name: 'INTERNATIONAL MARKETS',
    pattern: /\b(china|europe|eurozone|uk|britain|japan|nikkei|ftse|dax|emerging markets|asia|global)\b/i,
  },
];

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'this', 'that', 'it', 'its', 'after', 'before', 'amid', 'over', 'under', 'says',
  'report', 'reports', 'new', 'more', 'most', 'will', 'may', 'can', 'could',
]);

function tokenizeForDedup(title: string): Set<string> {
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function classifyHeadline(item: Pick<NewsItem, 'title' | 'content'>): {
  sentiment: HeadlineSentiment;
  rawScore: number;
  importanceWeight: number;
} {
  const titleText = (item.title || '').trim();
  const bodyText = (item.content || '').trim();
  const combined = `${titleText} ${bodyText}`.trim();

  if (!combined) {
    return { sentiment: 'neutral', rawScore: 0, importanceWeight: 1 };
  }

  const scoreSegment = (text: string, weight: number): number => {
    const tokens = text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
    let segScore = 0;
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const prev1 = i > 0 ? tokens[i - 1] : '';
      const prev2 = i > 1 ? tokens[i - 2] : '';
      const negated = NEGATION_WORDS.has(prev1) || NEGATION_WORDS.has(prev2);
      const sign = negated ? -0.75 : 1;

      const pos = POSITIVE_TERMS.get(tok);
      if (pos !== undefined) {
        segScore += pos * sign * weight;
      }
      const neg = NEGATIVE_TERMS.get(tok);
      if (neg !== undefined) {
        segScore -= neg * sign * weight;
      }
    }
    return segScore;
  };

  // Title carries more signal than body snippet
  const rawScore = scoreSegment(titleText, 1.0) + scoreSegment(bodyText, 0.45);

  let importanceWeight = 1.0;
  if (MARKET_IMPACT_PATTERNS.some((re) => re.test(combined))) {
    importanceWeight += 0.5;
  }
  if (OPINION_PATTERNS.some((re) => re.test(titleText))) {
    importanceWeight *= 0.55;
  }

  let sentiment: HeadlineSentiment = 'neutral';
  if (rawScore >= 0.85) sentiment = 'positive';
  else if (rawScore <= -0.85) sentiment = 'negative';

  return { sentiment, rawScore, importanceWeight };
}

function detectSectors(text: string, title = ''): string[] {
  const matched: string[] = [];
  const headlineText = title || text;
  const isCryptoOnly =
    /\b(bitcoin|btc|ethereum|eth|crypto|cryptocurrency|blockchain|solana|coinbase)\b/i.test(text) &&
    !/\b(europe|eurozone|uk|britain|japan|nikkei|ftse|dax|china|ecb|boj)\b/i.test(text);
  const isAerospaceOrUnrelatedTech =
    /\b(spacex|starlink|rocket|spacecraft|iphone|android|social media)\b/i.test(headlineText);

  for (const rule of SECTOR_RULES) {
    if (rule.name === 'INTERNATIONAL MARKETS' && isCryptoOnly) {
      continue;
    }
    if (rule.name === 'COMMODITIES' && isAerospaceOrUnrelatedTech) {
      continue;
    }
    if (rule.pattern.test(text)) {
      matched.push(rule.name);
    }
  }
  return matched.length > 0 ? matched : ['BROAD MARKET'];
}

function toSentimentLabel(score: number): 'BULLISH' | 'NEUTRAL' | 'BEARISH' {
  if (score >= 56) return 'BULLISH';
  if (score <= 44) return 'BEARISH';
  return 'NEUTRAL';
}

function computeTimeframeLabel(_articles: NewsItem[]): string {
  return 'LAST 24 HOURS';
}

export function analyzeDailyMarketSentiment(articles: NewsItem[]): DailyMarketSentimentResult {
  const validArticles = (articles || []).filter(
    (a) =>
      a &&
      typeof a.title === 'string' &&
      a.title.trim().length > 0 &&
      !ADMINISTRATIVE_PATTERNS.some((re) => re.test(a.title)) &&
      !LOW_VALUE_OBSERVATION_RE.test(a.title)
  );
  const timeframeLabel = computeTimeframeLabel(validArticles);

  if (validArticles.length < 2) {
    return {
      overall: 'UNAVAILABLE',
      score: 50,
      narrativeHeadline: 'INSUFFICIENT HEADLINE DATA',
      explanation: 'At least two distinct market headlines are required to compute a reliable daily sentiment reading.',
      timeframeLabel,
      sectors: [],
      headlinePoints: [],
      analyzedCount: validArticles.length,
      uniqueClusterCount: validArticles.length,
      positiveCount: 0,
      negativeCount: 0,
      neutralCount: validArticles.length,
      isInsufficientData: true,
    };
  }

  // Cluster substantially duplicate/syndicated stories
  interface Cluster {
    tokens: Set<string>;
    items: Array<{
      item: NewsItem;
      sentiment: HeadlineSentiment;
      rawScore: number;
      importanceWeight: number;
    }>;
  }

  const clusters: Cluster[] = [];
  for (const item of validArticles) {
    const tokens = tokenizeForDedup(item.title);
    const classified = classifyHeadline(item);
    let matchedCluster: Cluster | null = null;

    for (const cluster of clusters) {
      if (jaccardSimilarity(tokens, cluster.tokens) >= 0.52) {
        matchedCluster = cluster;
        break;
      }
    }

    if (matchedCluster) {
      matchedCluster.items.push({ item, ...classified });
    } else {
      clusters.push({ tokens, items: [{ item, ...classified }] });
    }
  }

  let weightedSum = 0;
  let totalWeight = 0;
  let positiveCount = 0;
  let negativeCount = 0;
  let neutralCount = 0;

  const sectorStats = new Map<
    string,
    {
      weightedSum: number;
      totalWeight: number;
      count: number;
      pos: number;
      neu: number;
      neg: number;
      articles: NewsItem[];
    }
  >();

  for (const cluster of clusters) {
    // Representative cluster values: average rawScore and max importanceWeight
    // so syndicated duplicates only count once.
    const avgRaw = cluster.items.reduce((acc, x) => acc + x.rawScore, 0) / cluster.items.length;
    const maxWeight = Math.max(...cluster.items.map((x) => x.importanceWeight));
    const rep = cluster.items[0];

    let clusterSent: HeadlineSentiment = 'neutral';
    if (avgRaw >= 0.85) {
      positiveCount++;
      clusterSent = 'positive';
    } else if (avgRaw <= -0.85) {
      negativeCount++;
      clusterSent = 'negative';
    } else {
      neutralCount++;
    }

    // Clamp per-cluster contribution to [-3, 3]
    const clamped = Math.max(-3, Math.min(3, avgRaw));
    weightedSum += clamped * maxWeight;
    totalWeight += maxWeight;

    const combinedText = `${rep.item.title} ${rep.item.content || ''}`;
    const sectors = detectSectors(combinedText, rep.item.title);
    for (const sec of sectors) {
      const prev = sectorStats.get(sec) || {
        weightedSum: 0,
        totalWeight: 0,
        count: 0,
        pos: 0,
        neu: 0,
        neg: 0,
        articles: [],
      };
      prev.weightedSum += clamped * maxWeight;
      prev.totalWeight += maxWeight;
      prev.count += 1;
      if (clusterSent === 'positive') prev.pos += 1;
      else if (clusterSent === 'negative') prev.neg += 1;
      else prev.neu += 1;
      // Push only the unique cluster representative so duplicates never create multiple chart observations
      prev.articles.push(rep.item);
      sectorStats.set(sec, prev);
    }
  }

  const normalizedAvg = totalWeight > 0 ? weightedSum / totalWeight : 0; // in [-3, 3]
  const score = Math.round(Math.max(0, Math.min(100, 50 + (normalizedAvg / 2.2) * 50)));
  const overall = toSentimentLabel(score);

  const buildOrderedPoints = (items: NewsItem[]): HeadlineSentimentPoint[] =>
    items
      .map((item, idx) => {
        const parsedTime = item.publishedAt ? new Date(item.publishedAt).getTime() : NaN;
        const classified = classifyHeadline(item);
        return {
          id: item.id || `h-${idx}`,
          title: item.title,
          sentiment: classified.sentiment,
          rawScore: Math.max(-3, Math.min(3, classified.rawScore)),
          sortTime: Number.isFinite(parsedTime) ? parsedTime : idx,
          origIdx: idx,
        };
      })
      .sort((a, b) => (a.sortTime !== b.sortTime ? a.sortTime - b.sortTime : a.origIdx - b.origIdx))
      .map(({ id, title, sentiment, rawScore }) => ({ id, title, sentiment, rawScore }));

  // Order unique cluster representatives oldest to newest for the overall visualization
  const uniqueRepArticles = clusters.map((c) => c.items[0].item);
  const headlinePoints = buildOrderedPoints(uniqueRepArticles);

  const getConfidence = (count: number): SentimentConfidence => {
    if (count >= 5) return 'HIGH';
    if (count >= 2) return 'LIMITED';
    return 'INSUFFICIENT';
  };

  const DANGLING_END_WORDS = new Set([
    'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
    'with', 'by', 'from', 'as', 'is', 'are', 'was', 'were', 'composit',
  ]);
  const BOILERPLATE_RE = /(\(updates with|updates with market moves|reuters\s*[-–—]|\.\.\.$|…$)/i;

  const isCleanCompleteText = (text: string, minWords: number): boolean => {
    const trimmed = text.trim();
    if (!trimmed || BOILERPLATE_RE.test(trimmed)) return false;
    if (ADMINISTRATIVE_PATTERNS.some((re) => re.test(trimmed))) return false;
    if (LOW_VALUE_OBSERVATION_RE.test(trimmed)) return false;
    const words = trimmed.split(/\s+/).filter(Boolean);
    if (words.length < minWords || words.length > 30) return false;
    const lastWord = words[words.length - 1].toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!lastWord || DANGLING_END_WORDS.has(lastWord)) return false;
    return true;
  };

  const extractBestSentence = (content: string): string | null => {
    const cleaned = content.replace(/\s+/g, ' ').trim();
    if (!cleaned || BOILERPLATE_RE.test(cleaned)) return null;
    const sentences = cleaned.match(/[^.!?]+[.!?]/g) || [];
    for (const s of sentences) {
      const candidate = s.trim();
      if (isCleanCompleteText(candidate, 8)) {
        return candidate;
      }
    }
    return null;
  };

  const usedQuoteIds = new Set<string>();
  const pickPullQuote = (items: NewsItem[]): SectorPullQuote | null => {
    if (!items || items.length === 0) return null;

    // Prefer unused stories first
    const ordered = [
      ...items.filter((it) => !usedQuoteIds.has(it.id || it.title)),
      ...items.filter((it) => usedQuoteIds.has(it.id || it.title)),
    ];

    for (const candidate of ordered) {
      const title = (candidate.title || '').trim();
      const rawContent = (candidate.content || '').trim();

      // Prefer clean headline if concise and informative
      if (isCleanCompleteText(title, 5)) {
        usedQuoteIds.add(candidate.id || title);
        return {
          text: title,
          isHeadlineOnly: true,
          source: candidate.source || 'Market News',
          time: candidate.time || '',
          publishedAt: candidate.publishedAt,
          url: candidate.url && /^https?:\/\//i.test(candidate.url) ? candidate.url : undefined,
        };
      }

      // Otherwise try a complete sentence from content
      if (rawContent && rawContent.toLowerCase() !== title.toLowerCase()) {
        const sentence = extractBestSentence(rawContent);
        if (sentence) {
          usedQuoteIds.add(candidate.id || title);
          return {
            text: sentence,
            isHeadlineOnly: false,
            source: candidate.source || 'Market News',
            time: candidate.time || '',
            publishedAt: candidate.publishedAt,
            url: candidate.url && /^https?:\/\//i.test(candidate.url) ? candidate.url : undefined,
          };
        }
      }
    }

    return null;
  };

  const minSectorArticles = clusters.length >= 10 ? 2 : 1;
  const specificSectors: SectorSentimentIndicator[] = Array.from(sectorStats.entries())
    .filter(([name, st]) => name !== 'BROAD MARKET' && st.count >= minSectorArticles)
    .sort((a, b) => b[1].count - a[1].count)
    .map(([name, st]) => {
      const secAvg = st.totalWeight > 0 ? st.weightedSum / st.totalWeight : 0;
      const secScore = Math.round(Math.max(0, Math.min(100, 50 + (secAvg / 2.2) * 50)));
      return {
        name,
        sentiment: toSentimentLabel(secScore),
        score: secScore,
        articleCount: st.count,
        timeframeLabel: computeTimeframeLabel(st.articles),
        headlinePoints: buildOrderedPoints(st.articles),
        positiveCount: st.pos,
        negativeCount: st.neg,
        neutralCount: st.neu,
        confidence: getConfidence(st.count),
        pullQuote: pickPullQuote(st.articles),
      };
    });

  const hasCommodities = specificSectors.some((s) => s.name === 'COMMODITIES');
  if (!hasCommodities) {
    specificSectors.push({
      name: 'COMMODITIES',
      sentiment: 'NEUTRAL',
      score: 50,
      articleCount: 0,
      timeframeLabel,
      headlinePoints: [],
      positiveCount: 0,
      negativeCount: 0,
      neutralCount: 0,
      confidence: 'INSUFFICIENT',
      pullQuote: null,
    });
  }

  const sectors: SectorSentimentIndicator[] = [
    {
      name: 'BROAD MARKET',
      sentiment: toSentimentLabel(score),
      score,
      articleCount: clusters.length,
      timeframeLabel,
      headlinePoints,
      positiveCount,
      negativeCount,
      neutralCount,
      confidence: getConfidence(clusters.length),
      pullQuote: pickPullQuote(uniqueRepArticles),
    },
    ...specificSectors,
  ];

  const topSectorNames = sectors.map((s) => s.name).join(', ');
  let narrativeHeadline = 'MIXED MARKET SIGNALS';
  if (overall === 'BULLISH') {
    narrativeHeadline = 'BULLISH MARKET SIGNALS';
  } else if (overall === 'BEARISH') {
    narrativeHeadline = 'BEARISH MARKET SIGNALS';
  }

  const explanation = `Analyzed ${validArticles.length} headlines (${clusters.length} unique stories): ${positiveCount} positive, ${negativeCount} negative, ${neutralCount} neutral.${topSectorNames ? ` Primary themes: ${topSectorNames}.` : ''}`;

  return {
    overall,
    score,
    narrativeHeadline,
    explanation,
    timeframeLabel,
    sectors,
    headlinePoints,
    analyzedCount: validArticles.length,
    uniqueClusterCount: clusters.length,
    positiveCount,
    negativeCount,
    neutralCount,
    isInsufficientData: false,
  };
}

export type CompositeClassification =
  | 'BULLISH'
  | 'BEARISH'
  | 'MIXED'
  | 'NEUTRAL'
  | 'INSUFFICIENT DATA';

export interface CompositeSentimentResult {
  classification: CompositeClassification;
  score: number | null; // 0-100, null when INSUFFICIENT DATA
  etfScore: number | null;
  newsScore: number | null;
  etfWeight: number;
  newsWeight: number;
  confidence: 'HIGH' | 'MODERATE' | 'LOW' | 'INSUFFICIENT';
  disagreement: boolean;
}

export interface EtfSignalInput {
  primary: {
    return1D: number | null;
    return5D: number | null;
    return1M: number | null;
    rs1D: number | null;
    rs5D: number | null;
    rs1M: number | null;
  };
  confirmation: 'CONFIRMED' | 'DIVERGING' | 'UNAVAILABLE';
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function computeEtfScore(etfSignal: EtfSignalInput | null | undefined): number | null {
  if (!etfSignal) return null;
  const { return1D, return5D, return1M, rs1D, rs5D, rs1M } = etfSignal.primary;
  if (return1D === null || return5D === null || return1M === null) {
    return null;
  }

  const weightedReturn = return1M * 0.45 + return5D * 0.35 + return1D * 0.2;
  const baseScore = 50 + clamp(weightedReturn / 8, -1, 1) * 40;

  let rsAdj = 0;
  if (rs1M !== null && rs5D !== null && rs1D !== null) {
    const weightedRs = rs1M * 0.45 + rs5D * 0.35 + rs1D * 0.2;
    rsAdj = clamp(weightedRs / 5, -1, 1) * 10;
  }

  let confAdj = 0;
  if (etfSignal.confirmation === 'CONFIRMED') confAdj = 3;
  else if (etfSignal.confirmation === 'DIVERGING') confAdj = -3;

  return Math.round(clamp(baseScore + rsAdj + confAdj, 0, 100));
}

export function computeCompositeSentiment(
  etfSignal: EtfSignalInput | null | undefined,
  newsScoreInput: number | null,
  newsConfidence: SentimentConfidence
): CompositeSentimentResult {
  const etfScore = computeEtfScore(etfSignal);
  const hasEtf = etfScore !== null;
  const hasNews = newsScoreInput !== null && newsConfidence !== 'INSUFFICIENT';
  const newsScore = hasNews ? clamp(Math.round(newsScoreInput), 0, 100) : null;

  if (!hasEtf && !hasNews) {
    return {
      classification: 'INSUFFICIENT DATA',
      score: null,
      etfScore: null,
      newsScore: null,
      etfWeight: 0,
      newsWeight: 0,
      confidence: 'INSUFFICIENT',
      disagreement: false,
    };
  }

  let etfWeight = 0;
  let newsWeight = 0;
  let confidence: CompositeSentimentResult['confidence'] = 'MODERATE';

  if (hasEtf && hasNews) {
    if (newsConfidence === 'HIGH') {
      etfWeight = 0.7;
      newsWeight = 0.3;
      confidence = 'HIGH';
    } else {
      // LIMITED news (2-4 stories): ETF remains dominant
      etfWeight = 0.85;
      newsWeight = 0.15;
      confidence = 'MODERATE';
    }
  } else if (hasEtf) {
    etfWeight = 1.0;
    newsWeight = 0.0;
    confidence = 'MODERATE';
  } else {
    etfWeight = 0.0;
    newsWeight = 1.0;
    confidence = newsConfidence === 'HIGH' ? 'MODERATE' : 'LOW';
  }

  const finalScore = Math.round(
    (etfScore ?? 0) * etfWeight + (newsScore ?? 0) * newsWeight
  );

  const disagreement =
    hasEtf &&
    hasNews &&
    Math.abs(etfScore! - newsScore!) >= 25 &&
    ((etfScore! >= 55 && newsScore! <= 45) || (etfScore! <= 45 && newsScore! >= 55));

  let classification: CompositeClassification;
  if (disagreement) {
    classification = 'MIXED';
  } else if (finalScore >= 58) {
    classification = 'BULLISH';
  } else if (finalScore <= 42) {
    classification = 'BEARISH';
  } else {
    classification = 'NEUTRAL';
  }

  return {
    classification,
    score: finalScore,
    etfScore,
    newsScore,
    etfWeight,
    newsWeight,
    confidence,
    disagreement,
  };
}
