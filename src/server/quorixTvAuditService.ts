import fs from 'node:fs';
import path from 'node:path';
import { getQuorixTvVideos } from './quorixTvService.js';
import {
  extractCandidatesWithProvenance,
  fetchYouTubeVideoMetadata,
  getQuorixTvTitleAssets,
  getQuorixTvProgressiveTranscriptAssets,
  type CandidateWithProvenance,
  type RejectionReason,
} from './quorixTvAssetService.js';

export type VideoAuditStatus =
  | 'VERIFIED'
  | 'INCORRECT_TICKERS'
  | 'MISSING_TICKERS'
  | 'MIXED'
  | 'INSUFFICIENT_EVIDENCE'
  | 'AUDIT_ERROR';

export type RiskCategory = 'Low' | 'Moderate' | 'Elevated' | 'High' | 'Critical';

export interface TickerVerificationRecord {
  symbol: string;
  name: string;
  source: 'title' | 'description' | 'transcript';
  method: CandidateWithProvenance['method'];
  excerpt: string;
  timestampSeconds?: number;
  confidenceScore: number; // 0-100 heuristic score
  qualified: boolean;
  rejectionReason?: RejectionReason;
  explanation: string;
}

export interface VideoAuditRecord {
  videoId: string;
  title: string;
  broadcasterName: string;
  auditedAt: string;
  status: VideoAuditStatus;
  riskScore: number; // 0-100 heuristic score
  riskCategory: RiskCategory;
  riskReasons: string[];
  tickers: TickerVerificationRecord[];
}

export interface AuditStore {
  version: number;
  lastUpdatedAt: string;
  records: Record<string, VideoAuditRecord>;
}

const AUDIT_FILE_PATH = path.resolve(process.cwd(), 'data', 'quorix-tv-audit.json');

export function classifyRiskCategory(score: number): RiskCategory {
  if (score >= 80) return 'Critical';
  if (score >= 60) return 'High';
  if (score >= 40) return 'Elevated';
  if (score >= 20) return 'Moderate';
  return 'Low';
}

export function computeHeuristicTickerConfidence(
  source: 'title' | 'description' | 'transcript',
  method: CandidateWithProvenance['method'],
  corroborated: boolean
): number {
  let score = 50;
  if (source === 'title') {
    score = method === 'explicit_ticker' ? 85 : method === 'crypto_alias' ? 80 : 75;
  } else if (source === 'transcript') {
    score = method === 'explicit_ticker' ? 80 : method === 'crypto_alias' ? 70 : 65;
  } else {
    score = method === 'explicit_ticker' ? 70 : 55;
  }
  if (corroborated) score = Math.min(100, score + 15);
  return score;
}

export function loadAuditStore(): AuditStore {
  try {
    if (fs.existsSync(AUDIT_FILE_PATH)) {
      const raw = fs.readFileSync(AUDIT_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as AuditStore;
      if (parsed && typeof parsed.records === 'object') {
        return parsed;
      }
    }
  } catch {
    // ignore corrupt/missing store and start fresh
  }
  return { version: 1, lastUpdatedAt: new Date().toISOString(), records: {} };
}

export function saveAuditStore(store: AuditStore): void {
  const dir = path.dirname(AUDIT_FILE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  store.lastUpdatedAt = new Date().toISOString();
  fs.writeFileSync(AUDIT_FILE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

export async function auditSingleVideo(
  videoId: string,
  fallbackTitle: string,
  broadcasterName: string
): Promise<VideoAuditRecord> {
  const auditedAt = new Date().toISOString();
  try {
    const meta = await fetchYouTubeVideoMetadata(videoId, fallbackTitle);
    const [titleRes, progRes] = await Promise.all([
      getQuorixTvTitleAssets(videoId, meta.title),
      getQuorixTvProgressiveTranscriptAssets(videoId, meta.title),
    ]);

    const titleSymbols = new Set(titleRes.assets.map((a) => a.symbol));
    const progSymbols = new Set(progRes.assets.map((a) => a.symbol));

    const tickers: TickerVerificationRecord[] = [];

    for (const a of titleRes.assets) {
      const corroborated = progSymbols.has(a.symbol);
      const method = a.provenance?.method ?? 'company_name';
      const excerpt = a.provenance?.excerpt ?? a.symbol;
      const confidenceScore = computeHeuristicTickerConfidence('title', method, corroborated);
      tickers.push({
        symbol: a.symbol,
        name: a.name,
        source: 'title',
        method,
        excerpt,
        confidenceScore,
        qualified: true,
        explanation: `${a.symbol} displayed because "${excerpt}" in the video title identifies ${a.name}${
          corroborated ? ' and is corroborated by the transcript' : ''
        }.`,
      });
    }

    for (const a of progRes.assets) {
      if (titleSymbols.has(a.symbol)) continue;
      const confidenceScore = computeHeuristicTickerConfidence('transcript', 'company_name', false);
      tickers.push({
        symbol: a.symbol,
        name: a.name,
        source: 'transcript',
        method: 'company_name',
        excerpt: `Mentioned at ${a.timestampSeconds.toFixed(1)}s`,
        timestampSeconds: a.timestampSeconds,
        confidenceScore,
        qualified: true,
        explanation: `${a.symbol} displayed because ${a.name} is discussed in the transcript at ${a.timestampSeconds.toFixed(
          1
        )}s.`,
      });
    }

    let riskScore = 0;
    const riskReasons: string[] = [];

    if (tickers.length === 0 && progRes.status === 'unavailable') {
      riskScore += 25;
      riskReasons.push('No title assets and transcript unavailable');
    }
    if (titleRes.assets.length === 0 && progRes.assets.length > 0) {
      riskScore += 15;
      riskReasons.push('Tickers discovered only in transcript (not in title)');
    }
    const minConf = tickers.reduce((m, t) => Math.min(m, t.confidenceScore), 100);
    if (tickers.length > 0 && minConf < 70) {
      riskScore += 20;
      riskReasons.push(`Low minimum ticker confidence (${minConf})`);
    }

    const status: VideoAuditStatus =
      tickers.length > 0
        ? 'VERIFIED'
        : progRes.status === 'unavailable'
        ? 'INSUFFICIENT_EVIDENCE'
        : 'VERIFIED';

    return {
      videoId,
      title: meta.title || fallbackTitle,
      broadcasterName,
      auditedAt,
      status,
      riskScore: Math.min(100, riskScore),
      riskCategory: classifyRiskCategory(riskScore),
      riskReasons,
      tickers,
    };
  } catch (err) {
    return {
      videoId,
      title: fallbackTitle,
      broadcasterName,
      auditedAt,
      status: 'AUDIT_ERROR',
      riskScore: 80,
      riskCategory: 'Critical',
      riskReasons: [err instanceof Error ? err.message : 'Audit failed'],
      tickers: [],
    };
  }
}

export async function runQuorixTvLibraryAudit(options?: {
  limit?: number;
  force?: boolean;
}): Promise<{
  totalInventory: number;
  newlyAudited: number;
  totalAudited: number;
  store: AuditStore;
}> {
  const feed = await getQuorixTvVideos();
  const distinct = new Map<string, { videoId: string; title: string; broadcasterName: string }>();
  for (const b of feed.broadcasters) {
    for (const v of b.videos) {
      distinct.set(v.videoId, {
        videoId: v.videoId,
        title: v.title,
        broadcasterName: v.broadcasterName || b.name,
      });
    }
  }
  for (const v of feed.liveVideos || []) {
    distinct.set(v.videoId, {
      videoId: v.videoId,
      title: v.title,
      broadcasterName: v.broadcasterName,
    });
  }

  const store = loadAuditStore();
  const pending = Array.from(distinct.values()).filter(
    (v) => options?.force || !store.records[v.videoId]
  );
  const batch = options?.limit ? pending.slice(0, options.limit) : pending;

  const CONCURRENCY = 4;
  for (let i = 0; i < batch.length; i += CONCURRENCY) {
    const slice = batch.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      slice.map((v) => auditSingleVideo(v.videoId, v.title, v.broadcasterName))
    );
    for (const rec of results) {
      store.records[rec.videoId] = rec;
    }
    saveAuditStore(store);
  }

  return {
    totalInventory: distinct.size,
    newlyAudited: batch.length,
    totalAudited: Object.keys(store.records).length,
    store,
  };
}
