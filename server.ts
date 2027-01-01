import dotenv from "dotenv";
dotenv.config();

import express from "express";
import { loadHiloHistory, loadHiloLatest } from "./src/server/hiloStorage";
import { hiloScheduler } from "./src/server/hiloScheduler";
import { buildHiloHistorySeries, type HiloHistoryPeriod } from "./src/server/hiloHistoryService";
import { getAlpacaMarketCalendar } from "./src/server/alpacaService";
import {
  aggregateHiloSectors,
  buildHiloSectorHistory,
  getHiloSectorWorkerStatus,
  loadHiloSectorMap,
  runHiloSectorBatch,
  type SectorId,
} from "./src/server/hiloSectorCache";
import { getHiloEligibleUniverse } from "./src/server/hiloService";
import path from "path";
import { getQuorixTvVideos, getQuorixTvTickerVideos, getQuorixTvRelatedVideos, getQuorixTvChannelAvatarUrl } from "./src/server/quorixTvService";
import { getQuorixTvVideoAssets, getQuorixTvTitleAssets, getQuorixTvProgressiveTranscriptAssets, fetchAssetQuoteAndSparkline, type AssetCategory } from "./src/server/quorixTvAssetService";
import { loadAuditStore, runQuorixTvLibraryAudit } from "./src/server/quorixTvAuditService";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import {
  QI_SYSTEM_INSTRUCTION,
  normalizeGroundingSources,
  insertInlineCitations,
  stripTrailingSourceLines,
} from "./src/server/qiGrounding";
import { scoreArticleForTicker } from "./src/utils/gpNewsRelevance";
import { computeAnrConsensus, formatAnrConsensusDisplay } from "./src/utils/anrConsensus";
import { buildQiAnalystBlockItem, BUY_ADVICE_QUERY_RE } from "./src/utils/qiAnalyst";
import {
  QiNewsItem,
  QiNewsPayload,
  dedupeNewsItems,
  buildDeterministicNewsSummary,
} from "./src/utils/qiNewsUtils";
import {
  validateNewsSummaryInput,
  generateNewsSummary,
} from "./src/server/qiNewsSummary";
import {
  GeminiQuotaBreaker,
  LOCAL_SYSTEM_INSTRUCTION,
  createGeminiProvider,
  createLocalProvider,
  runQiProviderChain,
} from "./src/server/qiProviders";
import {
  buildQiModelsPayload,
  resolveEffectiveModelConfig,
} from "./src/server/qiModelRegistry";
import {
  buildQiDataPlan,
  checkNumericGrounding,
} from "./src/server/qiData";
import { buildAskFinancialContext, buildHiloDeterministicAnswer, buildQiTickerOverviewData } from "./src/server/askFinancialContext";
import {
  SEMICONDUCTOR_UNIVERSE,
  isSemiconductorMoversQuery,
  buildSectorMoversMarkdown,
  type SectorMoverQuote,
} from "./src/server/sectorMovers";
import { qiStatusTracker } from "./src/server/qiStatusTracker";
import { resolveQueryTickers } from "./src/utils/qiConversationContext";
import { derivePublisherAndDomain } from "./src/server/qiGrounding";
import { parseAndValidateUrlSyntax, safeFetchExternalHtml } from "./src/server/safeExternalFetch";

const qiQuotaBreaker = new GeminiQuotaBreaker(
  60 * 60 * 1000,
  process.env.GEMINI_DAILY_REQUEST_BUDGET ? Number(process.env.GEMINI_DAILY_REQUEST_BUDGET) : undefined
);
import {
  MACRO_QUERY_RE,
  COMPARE_QUERY_RE,
  NEWS_QUERY_RE,
  ANR_QUERY_RE,
  isAnalystQuery,
  DES_QUERY_RE,
  classifyVisualIntent,
  isStatusQuery,
  parseChartQuery,
  parseFundamentalsQuery,
  shouldRouteToNews,
  extractNewsSearchTopic,
  classifyMarketSessionQuery,
  classifyMarketBreadthQuery,
  isSingleStockHiloQuery,
  extractSingleStockHiloSubject,
  classifyUnsupportedHiloScope,
} from "./src/utils/qiQueryClassifier";
import {
  getMarketSessionSnapshot,
  buildDeterministicMarketSummary,
  buildMarketCausalPrompt,
  filterRelevantMarketHeadlines,
  MARKET_CAUSAL_SYSTEM_INSTRUCTION,
  type RawYahooQuote,
} from "./src/server/marketSessionSnapshot";
import {
  fetchMultiSourceHeadlines,
  detectMarketPremiseCorrection,
  formatMarketNewsFallback,
  formatWorstSectorsAnswer,
} from "./src/server/qiNewsFetcher";

async function fetchAlpacaNewsArticles(symbols: string[], limit = 10): Promise<any[]> {
  const keyId = (process.env.APCA_API_KEY_ID || process.env.ALPACA_API_KEY || "").trim();
  const secretKey = (process.env.APCA_API_SECRET_KEY || process.env.ALPACA_API_SECRET || "").trim();
  if (!keyId || !secretKey || symbols.length === 0) return [];
  try {
    const startIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const params = new URLSearchParams({
      symbols: symbols.join(","),
      start: startIso,
      sort: "desc",
      limit: String(limit),
    });
    const r = await fetch(`https://data.alpaca.markets/v1beta1/news?${params.toString()}`, {
      headers: {
        "APCA-API-KEY-ID": keyId,
        "APCA-API-SECRET-KEY": secretKey,
      },
    });
    if (!r.ok) return [];
    const data = (await r.json()) as any;
    return Array.isArray(data?.news) ? data.news : [];
  } catch {
    return [];
  }
}
import { parseMarketSessionDate } from "./src/utils/marketSessionDateParser";
import { loadQiFundamentals } from "./src/server/qiFundamentals";
import {
  filterRotationCandidates,
  parseNewsdataRateLimit,
  type NewsdataRateLimitInfo,
} from "./src/utils/newsTickerTransition";
import { enrichBarsWithStudies } from "./src/utils/technicalStudies";
import {
  VALID_SECURITY_TYPES,
  findValidYahooSearchEquity,
  isValidYahooChartMeta,
} from "./src/utils/equityValidation";
import {
  normalizeDailyPriceBars,
  type DailyPricePoint,
} from "./src/utils/correlation";
import {
  countDistinctTradingDays,
  deduplicateAndSortHistoricalBars,
  extractYahooSplits,
  formatHistoricalHourlyTimestamp,
  isClosingPriceSnapshotBar,
  isHistoricalDataStale,
  mergeDailyBarsWithReconstructed,
  parseAlphaVantageEarningsDates,
  parseAlphaVantageIntradayBars,
  reconstructDailyBarsFromHourly,
  resolveHistoricalWindowAnchorTimestamp,
  type CorporateActionSplit,
  type HistoricalPriceBar,
} from "./src/utils/historicalPricing";
import {
  aggregateBarsIntoInterval,
  filterClosedDetectionBars,
  filterPreSplitBars,
  INTERVAL_SECONDS,
  type DetectionBar,
} from "./src/utils/detectionSeries";
import { resolveYahooPriorRegularClose } from "./src/utils/priceChange";
import {
  CENTRAL_BANK_DIRECTORY,
  deriveCentralBankPolicySummary,
  normalizeObservations as normalizeFxObservations,
  parseBisPolicyCsv,
  shiftIsoDate,
} from "./src/utils/fxAnalytics";
import { COMMAND_DEFINITIONS } from "./src/utils/commandParser";
import {
  screenerScheduler,
} from "./src/server/screener/scheduler";
import {
  handleQualityGrowthScreenerRequest,
} from "./src/server/screener/screenerApi";
import {
  resolveEtfUnderlying,
  type EtfUnderlyingResolution,
} from "./src/server/etfUnderlyingResolver";
import {
  ThreeSpreadError,
  clearThreeSpreadCache,
  getAvailableReportingPeriods,
  getEnvThreeSpreadApiKey,
  fetchCompanyFundamentals,
  getInsiderTradingByTicker,
  getInstitutionalAccumulation,
  getInstitutionalHoldingsData,
  getInstitutionalInvestorProfile,
  getInstitutionalManagersDirectory,
  getInstitutionalPositionChanges,
  getThreeSpreadApiKey,
  isThreeSpreadConfigured,
  setRuntimeThreeSpreadApiKey,
} from "./src/server/threeSpreadService";
import { fetchYahooDividends } from "./src/server/yahooDividendsService";
import {
  clearSectorRotationCache,
  getSectorRotationData,
  getNewsHubEtfSignals,
} from "./src/server/sectorRotationService";
import {
  getCongressTradingStatus,
  initializeCongressionalTradingService,
  queryCongressTrades,
  runIngestionBackfill,
} from "./src/server/congressionalTradingService";
import { newsPaywallService } from "./src/server/newsPaywallService";
import {
  filterPolymarketEventsByTicker,
  getTickerCompanyProfile,
  resolveTickerFromQuery,
} from "./src/utils/polymarketFilter";
import { polymarketTickerResolver } from "./src/server/polymarketTickerResolver";
import {
  SECTOR_BY_ID,
  isBroadMarketOrMultiSectorFund,
  mapMarketSectorToGicsSector,
  matchDirectSectorEtf,
} from "./src/utils/sectorRotation";
import type { PortfolioSecurityMetadata } from "./src/types";
import {
  DIAGNOSTIC_PROVIDER_SET,
  runProviderConnectionTest,
  type DiagnosticProviderId,
} from "./src/server/apiDiagnostics";
import {
  API_KEY_IDS,
  API_KEY_LABELS,
  getActiveApiKey,
  getApiKeysStatusPayload,
  getEnvApiKey,
  getRuntimeApiKey,
  isMaskedKeyPlaceholder,
  redactErrorMessage,
  redactSecrets,
  setRuntimeApiKey,
  validateApiKeyInput,
  type ApiKeyId,
} from "./src/server/apiCredentials";
import {
  getAlpacaConfig,
  isAlpacaConfigured,
  getAlpacaStockSnapshot,
  getAlpacaMultiSnapshots,
  getAlpacaHistoricalBars,
  getAlpacaMarketMovers,
  getAlpacaMostActives,
  ALPACA_FEED_METADATA,
  type AlpacaSnapshot,
} from "./src/server/alpacaService";
import { runUnusualActivityScan } from "./src/server/unusualActivityService";
import { getOptionChain, scanUnusualOptions } from "./src/server/options/service";
import { formatExpectedMoveAskAnswer, isExpectedMoveAskPrompt } from "./src/server/options/expectedMoveAsk";

// In-memory cooldowns and 5-minute caches to prevent rate limits (429) on ticker switches / polling
const NEWS_CACHE_TTL_MS = 5 * 60 * 1000;
const apiCooldowns = {
  newsapi: 0,
  newsdata: 0,
};
let newsdataRateLimitState: NewsdataRateLimitInfo | null = null;
const newsProviderCache: {
  newsapi: { timestamp: number; items: any[] };
  newsdata: { timestamp: number; items: any[] };
  yahoo: { timestamp: number; items: any[] };
} = {
  newsapi: { timestamp: 0, items: [] },
  newsdata: { timestamp: 0, items: [] },
  yahoo: { timestamp: 0, items: [] },
};

// In-memory cache for FRED API responses (5 minute TTL)
const FRED_CACHE_TTL_MS = 5 * 60 * 1000;
const BIS_POLICY_CACHE_TTL_MS = 30 * 60 * 1000;
let fredEconomicsCache: { timestamp: number; data: any } | null = null;
let fredCurrenciesCache: { timestamp: number; data: any } | null = null;
let fredFxIntelligenceCache: { timestamp: number; data: any } | null = null;
let bisCentralBanksCache: {
  timestamp: number;
  data: {
    centralBanks: any[];
    fetchedAt: string;
    source: string | null;
    error: string | null;
  };
} | null = null;

function getFredApiKey(): string {
  return getActiveApiKey("FRED_API_KEY");
}

async function fetchFredObservations(
  seriesId: string,
  apiKey: string,
  options: {
    units?: "lin" | "pc1";
    limit?: number;
    observationStart?: string;
    sortOrder?: "asc" | "desc";
  } = {}
): Promise<Array<{ date: string; value: number }>> {
  const { units = "lin", limit = 6, observationStart, sortOrder = "desc" } = options;
  const startParam =
    observationStart && /^\d{4}-\d{2}-\d{2}$/.test(observationStart)
      ? `&observation_start=${encodeURIComponent(observationStart)}`
      : "";
  const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${encodeURIComponent(
    seriesId
  )}&api_key=${encodeURIComponent(apiKey)}&file_type=json&sort_order=${sortOrder}&limit=${limit}&units=${units}${startParam}`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`FRED ${seriesId} returned status ${res.status}`);
  }
  const data = await res.json();
  const obs = Array.isArray(data?.observations) ? data.observations : [];
  return obs
    .filter((o: any) => o.value !== "." && o.value !== "" && !isNaN(parseFloat(o.value)))
    .map((o: any) => ({
      date: o.date as string,
      value: parseFloat(o.value),
    }));
}

async function fetchCentralBankPolicyRates(
  fredApiKey: string,
  force = false
): Promise<{
  centralBanks: any[];
  fetchedAt: string;
  source: string | null;
  error: string | null;
}> {
  const now = Date.now();
  if (!force && bisCentralBanksCache && now - bisCentralBanksCache.timestamp < BIS_POLICY_CACHE_TTL_MS) {
    return bisCentralBanksCache.data;
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const startPeriod = shiftIsoDate(todayIso, -1100); // ~3 years of daily policy rate history

  let bisByArea: Record<string, Array<{ date: string; value: number }>> = {};
  let bisError: string | null = null;

  try {
    // Allowlisted static BIS SDMX v2 dataflow URL (Central Bank Policy Rates, daily)
    const bisUrl = `https://stats.bis.org/api/v2/data/dataflow/BIS/WS_CBPOL/1.0/D.US+XM+GB+JP+AU+CA?startPeriod=${encodeURIComponent(
      startPeriod
    )}&detail=dataonly&format=csv`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await fetch(bisUrl, {
        headers: { Accept: "text/csv" },
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`BIS WS_CBPOL returned status ${resp.status}`);
      }
      const csvText = await resp.text();
      bisByArea = parseBisPolicyCsv(csvText);
    } finally {
      clearTimeout(timer);
    }
  } catch (err: any) {
    bisError = redactErrorMessage(err, "BIS central bank policy rate feed temporarily unavailable.");
    console.warn("BIS policy rates fetch failed:", bisError);
  }

  const usedSources = new Set<string>();
  const centralBanks = await Promise.all(
    CENTRAL_BANK_DIRECTORY.map(async (meta) => {
      const bisObs = bisByArea[meta.bisArea];
      if (bisObs && bisObs.length > 0) {
        usedSources.add("BIS WS_CBPOL");
        return deriveCentralBankPolicySummary(
          bisObs,
          meta,
          "BIS WS_CBPOL",
          `D.${meta.bisArea}`
        );
      }

      // Fallback to FRED policy rate series if BIS data is missing and FRED_API_KEY is available
      if (fredApiKey) {
        try {
          const fredObs = await fetchFredObservations(meta.fredFallbackSeriesId, fredApiKey, {
            units: "lin",
            limit: 1200,
            observationStart: startPeriod,
            sortOrder: "asc",
          });
          if (fredObs.length > 0) {
            usedSources.add("FRED");
            return deriveCentralBankPolicySummary(
              fredObs,
              meta,
              "FRED",
              meta.fredFallbackSeriesId
            );
          }
        } catch (err: any) {
          console.warn(
            `FRED fallback policy series ${meta.fredFallbackSeriesId} error:`,
            redactErrorMessage(err, "FRED policy rate fallback failed.", { extraSecrets: [fredApiKey] })
          );
        }
      }

      return deriveCentralBankPolicySummary([], meta, "BIS WS_CBPOL", `D.${meta.bisArea}`);
    })
  );

  const anyAvailable = centralBanks.some((cb) => cb.available);
  const payload = {
    centralBanks,
    fetchedAt: new Date().toISOString(),
    source: usedSources.size > 0 ? Array.from(usedSources).join(" / ") : null,
    error: anyAvailable ? null : bisError || "Central bank policy rates are currently unavailable.",
  };

  if (anyAvailable) {
    bisCentralBanksCache = { timestamp: now, data: payload };
  }
  return payload;
}

const FRED_RELEASES_CATALOG_TTL_MS = 60 * 60 * 1000;
let fredReleasesCatalogCache: {
  timestamp: number;
  byId: Map<number, { link: string | null; pressRelease: boolean }>;
} | null = null;

function sanitizeReportUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return null;
}

async function fetchFredReleasesCatalog(apiKey: string) {
  const now = Date.now();
  if (fredReleasesCatalogCache && now - fredReleasesCatalogCache.timestamp < FRED_RELEASES_CATALOG_TTL_MS) {
    return fredReleasesCatalogCache.byId;
  }

  const byId = new Map<number, { link: string | null; pressRelease: boolean }>();
  const url = `https://api.stlouisfed.org/fred/releases?api_key=${encodeURIComponent(
    apiKey
  )}&file_type=json&limit=1000`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`FRED releases catalog returned status ${res.status}`);
  }
  const data = await res.json();
  const releases = Array.isArray(data?.releases) ? data.releases : [];
  for (const rel of releases) {
    if (typeof rel?.id === "number") {
      byId.set(rel.id, {
        link: sanitizeReportUrl(rel.link),
        pressRelease: Boolean(rel.press_release),
      });
    }
  }

  fredReleasesCatalogCache = { timestamp: now, byId };
  return byId;
}

async function fetchFredReleaseDates(apiKey: string, lookbackDays = 31) {
  const endDate = new Date();
  const startDate = new Date(endDate.getTime() - lookbackDays * 86400 * 1000);
  const startStr = startDate.toISOString().slice(0, 10);
  const endStr = endDate.toISOString().slice(0, 10);

  const [catalog, pages] = await Promise.all([
    fetchFredReleasesCatalog(apiKey).catch((err) => {
      console.warn("FRED releases catalog fetch failed:", err.message);
      return new Map<number, { link: string | null; pressRelease: boolean }>();
    }),
    (async () => {
      const collected: any[] = [];
      const pageLimit = 1000;
      const maxPages = 3;

      for (let page = 0; page < maxPages; page++) {
        const offset = page * pageLimit;
        const url = `https://api.stlouisfed.org/fred/releases/dates?api_key=${encodeURIComponent(
          apiKey
        )}&file_type=json&include_release_dates_with_no_data=false&sort_order=desc&realtime_start=${startStr}&realtime_end=${endStr}&limit=${pageLimit}&offset=${offset}`;
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`FRED releases/dates returned status ${res.status}`);
        }
        const data = await res.json();
        const batch = Array.isArray(data?.release_dates) ? data.release_dates : [];
        collected.push(...batch);
        if (batch.length < pageLimit) break;
      }
      return collected;
    })(),
  ]);

  const seen = new Set<string>();
  const results: Array<{
    releaseId: number;
    releaseName: string;
    date: string;
    fredUrl: string;
    sourceUrl: string | null;
    pressRelease: boolean;
  }> = [];

  for (const r of pages) {
    const releaseId = Number(r?.release_id);
    const releaseName = typeof r?.release_name === "string" ? r.release_name.trim() : "";
    const date = typeof r?.date === "string" ? r.date.trim() : "";
    if (!releaseId || !releaseName || !date) continue;
    if (date < startStr || date > endStr) continue;

    const dedupeKey = `${releaseId}:${date}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const meta = catalog.get(releaseId);
    results.push({
      releaseId,
      releaseName,
      date,
      fredUrl: `https://fred.stlouisfed.org/release?rid=${releaseId}`,
      sourceUrl: meta?.link ?? null,
      pressRelease: meta?.pressRelease ?? false,
    });
  }

  results.sort((a, b) => b.date.localeCompare(a.date) || a.releaseName.localeCompare(b.releaseName));
  return results;
}

async function fetchLiveFredEconomics(apiKey: string, force = false) {
  const now = Date.now();
  if (!force && fredEconomicsCache && now - fredEconomicsCache.timestamp < FRED_CACHE_TTL_MS) {
    return fredEconomicsCache.data;
  }

  const safeObs = async (
    seriesId: string,
    options: { units?: "lin" | "pc1"; limit?: number } = {}
  ) => {
    try {
      return await fetchFredObservations(seriesId, apiKey, options);
    } catch (err: any) {
      console.warn(`FRED series ${seriesId} fetch skipped:`, err.message);
      return [];
    }
  };

  const [
    usGdp,
    usUnrate,
    usCpi,
    usRateTarget,
    usRateEff,
    euGdp,
    euUnrate,
    euCpi,
    euRate,
    jpGdp,
    jpUnrate,
    jpCpi,
    jpRate,
    ukGdp,
    ukUnrate,
    ukCpi,
    ukRate,
    cnGdp,
    cnUnrate,
    cnCpi,
    cnRate,
    t10y2y,
    dgs10,
    dgs2,
    mortgage30,
    releaseDates,
  ] = await Promise.all([
    safeObs("A191RL1Q225SBEA", { units: "lin", limit: 3 }),
    safeObs("UNRATE", { units: "lin", limit: 3 }),
    safeObs("CPIAUCSL", { units: "pc1", limit: 3 }),
    safeObs("DFEDTARU", { units: "lin", limit: 3 }),
    safeObs("FEDFUNDS", { units: "lin", limit: 3 }),
    safeObs("CLVMNACSCAB1GQEA19", { units: "pc1", limit: 3 }),
    safeObs("LRHUTTTTEZM156S", { units: "lin", limit: 3 }),
    safeObs("CP0000EZ19M086NEST", { units: "pc1", limit: 3 }),
    safeObs("ECBDFR", { units: "lin", limit: 3 }),
    safeObs("JPNRGDPEXP", { units: "pc1", limit: 3 }),
    safeObs("LRUN64TTJPM156S", { units: "lin", limit: 3 }),
    safeObs("JPNCPIALLMINMEI", { units: "pc1", limit: 3 }),
    safeObs("IRSTCI01JPM156N", { units: "lin", limit: 3 }),
    safeObs("RGDPMPUKQ", { units: "pc1", limit: 3 }),
    safeObs("LRHUTTTTGBM156S", { units: "lin", limit: 3 }),
    safeObs("GBRCPALTT01IXNBM", { units: "pc1", limit: 3 }),
    safeObs("IRSTCI01GBM156N", { units: "lin", limit: 3 }),
    safeObs("CHNGDPNQDSMEI", { units: "pc1", limit: 3 }),
    safeObs("SLUEM1524ZSCHN", { units: "lin", limit: 3 }),
    safeObs("CHNCPIALLMINMEI", { units: "pc1", limit: 3 }),
    safeObs("IRSTCI01CNM156N", { units: "lin", limit: 3 }),
    safeObs("T10Y2Y", { units: "lin", limit: 3 }),
    safeObs("DGS10", { units: "lin", limit: 3 }),
    safeObs("DGS2", { units: "lin", limit: 3 }),
    safeObs("MORTGAGE30US", { units: "lin", limit: 3 }),
    fetchFredReleaseDates(apiKey, 31).catch((err) => {
      console.warn("FRED releases/dates fetch failed:", err.message);
      return [];
    }),
  ]);

  const fmtPct = (obs: Array<{ date: string; value: number }>, signed = false, decimals = 1) => {
    if (!obs || obs.length === 0) return "N/A";
    const val = obs[0].value;
    const prefix = signed && val > 0 ? "+" : "";
    return `${prefix}${val.toFixed(decimals)}%`;
  };

  const latestDate = (...lists: Array<Array<{ date: string; value: number }>>) => {
    const dates = lists.flatMap((l) => (l[0]?.date ? [l[0].date] : []));
    dates.sort();
    return dates[dates.length - 1] || "";
  };

  const indicators = [
    {
      country: "UNITED STATES",
      flag: "🇺🇸",
      gdpGrow: fmtPct(usGdp, true, 1),
      unemployment: fmtPct(usUnrate, false, 1),
      inflation: fmtPct(usCpi, false, 1),
      rate: fmtPct(usRateTarget.length > 0 ? usRateTarget : usRateEff, false, 2),
      updatedAt: latestDate(usGdp, usUnrate, usCpi, usRateTarget, usRateEff),
    },
    {
      country: "EURO AREA",
      flag: "🇪🇺",
      gdpGrow: fmtPct(euGdp, true, 1),
      unemployment: fmtPct(euUnrate, false, 1),
      inflation: fmtPct(euCpi, false, 1),
      rate: fmtPct(euRate, false, 2),
      updatedAt: latestDate(euGdp, euUnrate, euCpi, euRate),
    },
    {
      country: "JAPAN",
      flag: "🇯🇵",
      gdpGrow: fmtPct(jpGdp, true, 1),
      unemployment: fmtPct(jpUnrate, false, 1),
      inflation: fmtPct(jpCpi, false, 1),
      rate: fmtPct(jpRate, false, 2),
      updatedAt: latestDate(jpGdp, jpUnrate, jpCpi, jpRate),
    },
    {
      country: "UNITED KINGDOM",
      flag: "🇬🇧",
      gdpGrow: fmtPct(ukGdp, true, 1),
      unemployment: fmtPct(ukUnrate, false, 1),
      inflation: fmtPct(ukCpi, false, 1),
      rate: fmtPct(ukRate, false, 2),
      updatedAt: latestDate(ukGdp, ukUnrate, ukCpi, ukRate),
    },
    {
      country: "CHINA",
      flag: "🇨🇳",
      gdpGrow: fmtPct(cnGdp, true, 1),
      unemployment: fmtPct(cnUnrate, false, 1),
      inflation: fmtPct(cnCpi, false, 1),
      rate: fmtPct(cnRate, false, 2),
      updatedAt: latestDate(cnGdp, cnUnrate, cnCpi, cnRate),
    },
  ];

  const macroMetrics = [
    {
      id: "FEDFUNDS",
      label: "EFFECTIVE FED FUNDS",
      value: fmtPct(usRateEff, false, 2),
      date: usRateEff[0]?.date || "",
    },
    {
      id: "DGS10",
      label: "US 10Y TREASURY",
      value: fmtPct(dgs10, false, 2),
      date: dgs10[0]?.date || "",
    },
    {
      id: "DGS2",
      label: "US 2Y TREASURY",
      value: fmtPct(dgs2, false, 2),
      date: dgs2[0]?.date || "",
    },
    {
      id: "T10Y2Y",
      label: "10Y-2Y YIELD SPREAD",
      value: fmtPct(t10y2y, true, 2),
      date: t10y2y[0]?.date || "",
    },
    {
      id: "MORTGAGE30US",
      label: "30Y FIXED MORTGAGE",
      value: fmtPct(mortgage30, false, 2),
      date: mortgage30[0]?.date || "",
    },
  ];

  const payload = {
    indicators,
    macroMetrics,
    releases: releaseDates,
    fetchedAt: new Date().toISOString(),
  };

  fredEconomicsCache = { timestamp: now, data: payload };
  return payload;
}

export const app = express();
app.use(express.json());

function resolvePort(): number {
  const portFlagIdx = process.argv.indexOf("--port");
  const cliPort =
    portFlagIdx !== -1 && process.argv[portFlagIdx + 1]
      ? Number(process.argv[portFlagIdx + 1])
      : NaN;
  const envPort = Number(process.env.PORT);
  if (Number.isInteger(cliPort) && cliPort > 0) return cliPort;
  if (Number.isInteger(envPort) && envPort > 0) return envPort;
  return 3000;
}

const PORT = resolvePort();

// Lazy initialize Gemini API client and refresh automatically if GEMINI_API_KEY changes
let aiClient: GoogleGenAI | null = null;
let aiClientKey: string = "";

function getNormalizedGeminiKey(): string {
  const raw = process.env.GEMINI_API_KEY || process.env.API_KEY || "";
  const cleaned = raw.trim().replace(/^['"]|['"]$/g, "").trim();
  if (!cleaned || cleaned === "MY_GEMINI_API_KEY") return "";
  return cleaned;
}

function getAiClient(): GoogleGenAI | null {
  const key = getNormalizedGeminiKey();
  if (!key) {
    aiClient = null;
    aiClientKey = "";
    return null;
  }
  if (!aiClient || aiClientKey !== key) {
    try {
      aiClient = new GoogleGenAI({
        apiKey: key,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });
      aiClientKey = key;
    } catch (err) {
      console.warn("Failed to initialize GoogleGenAI client:", err);
      aiClient = null;
      aiClientKey = "";
    }
  }
  return aiClient;
}

// Cached Yahoo Finance session cookie + crumb for quoteSummary (unlocked fundamentals & business profile)
const YAHOO_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
let yahooCrumbCache: { cookie: string; crumb: string; timestamp: number } | null = null;
const YAHOO_CRUMB_TTL_MS = 30 * 60 * 1000;

async function getYahooCrumb(forceRefresh = false): Promise<{ cookie: string; crumb: string } | null> {
  const now = Date.now();
  if (!forceRefresh && yahooCrumbCache && now - yahooCrumbCache.timestamp < YAHOO_CRUMB_TTL_MS) {
    return { cookie: yahooCrumbCache.cookie, crumb: yahooCrumbCache.crumb };
  }
  try {
    const cRes = await fetch("https://fc.yahoo.com", { headers: { "User-Agent": YAHOO_UA } });
    const getSetCookie = (cRes.headers as any).getSetCookie;
    const rawCookies: string[] = typeof getSetCookie === "function"
      ? getSetCookie.call(cRes.headers)
      : [cRes.headers.get("set-cookie")].filter((v): v is string => Boolean(v));
    const cookie = rawCookies.map((c) => c.split(";")[0]).filter(Boolean).join("; ");
    if (!cookie) return null;

    const crumbRes = await fetch("https://query1.finance.yahoo.com/v1/test/getcrumb", {
      headers: { "User-Agent": YAHOO_UA, Cookie: cookie },
    });
    if (!crumbRes.ok) return null;
    const crumb = (await crumbRes.text()).trim();
    if (!crumb || crumb.includes("<")) return null;

    yahooCrumbCache = { cookie, crumb, timestamp: now };
    return { cookie, crumb };
  } catch {
    return null;
  }
}

async function fetchYahooQuoteSummary(symbol: string): Promise<any | null> {
  const yfSymbol = mapToYahooSymbol(symbol.toUpperCase());
  const modules = "assetProfile,summaryDetail,financialData,defaultKeyStatistics,recommendationTrend,price,summaryProfile,quoteType";

  for (let attempt = 0; attempt < 2; attempt++) {
    const auth = await getYahooCrumb(attempt > 0);
    if (!auth) continue;
    try {
      const url = `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(
        yfSymbol
      )}?modules=${modules}&crumb=${encodeURIComponent(auth.crumb)}`;
      const res = await fetch(url, {
        headers: { "User-Agent": YAHOO_UA, Cookie: auth.cookie },
      });
      if (res.status === 401 || res.status === 403) {
        yahooCrumbCache = null;
        continue;
      }
      if (!res.ok) return null;
      const data = await res.json();
      return data?.quoteSummary?.result?.[0] || null;
    } catch {
      return null;
    }
  }
  return null;
}

async function fetchYahooHistoricalClose(
  symbol: string,
  requestedDate: string
): Promise<{
  symbol: string;
  name: string;
  currency: string;
  close: number;
  tradingDate: string;
  requestedDate: string;
  adjusted: boolean;
} | null> {
  try {
    const yfSymbol = mapToYahooSymbol(symbol.toUpperCase());
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yfSymbol)}?interval=1d&range=3mo`;
    const res = await fetch(url, { headers: { "User-Agent": YAHOO_UA } });
    if (!res.ok) return null;
    const data = await res.json();
    const result = data?.chart?.result?.[0];
    const meta = result?.meta;
    const timestamps: number[] = result?.timestamp || [];
    const closes: Array<number | null> = result?.indicators?.quote?.[0]?.close || [];
    if (!meta || timestamps.length === 0 || closes.length === 0) return null;

    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });

    let best: { tradingDate: string; close: number } | null = null;
    for (let i = 0; i < timestamps.length; i++) {
      const ts = timestamps[i];
      const closeVal = closes[i];
      if (typeof ts !== "number" || typeof closeVal !== "number" || !Number.isFinite(closeVal)) {
        continue;
      }
      const dateStr = fmt.format(new Date(ts * 1000));
      if (dateStr <= requestedDate) {
        best = { tradingDate: dateStr, close: closeVal };
      }
    }
    if (!best) return null;
    return {
      symbol: symbol.toUpperCase(),
      name: meta.longName || meta.shortName || symbol.toUpperCase(),
      currency: meta.currency || "USD",
      close: best.close,
      tradingDate: best.tradingDate,
      requestedDate,
      adjusted: best.tradingDate !== requestedDate,
    };
  } catch {
    return null;
  }
}

async function fetchYahooChartSnapshot(symbol: string): Promise<any | null> {
  try {
    const yfSymbol = mapToYahooSymbol(symbol.toUpperCase());
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yfSymbol)}?interval=1h&range=5d`;
    const res = await fetch(url, { headers: { "User-Agent": YAHOO_UA } });
    if (!res.ok) return null;
    const data = await res.json();
    const meta = data?.chart?.result?.[0]?.meta;
    if (!meta) return null;
    const price = typeof meta.regularMarketPrice === "number" ? meta.regularMarketPrice : 0;
    const prevClose =
      typeof meta.regularMarketPreviousClose === "number"
        ? meta.regularMarketPreviousClose
        : typeof meta.previousClose === "number"
        ? meta.previousClose
        : price;
    const change = price - prevClose;
    const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;
    return {
      symbol: symbol.toUpperCase(),
      yfSymbol,
      name: meta.longName || meta.shortName || symbol.toUpperCase(),
      exchange: meta.fullExchangeName || meta.exchangeName || "",
      currency: meta.currency || "USD",
      price,
      prevClose,
      change,
      changePercent,
      dayHigh: meta.regularMarketDayHigh,
      dayLow: meta.regularMarketDayLow,
      high52w: meta.fiftyTwoWeekHigh,
      low52w: meta.fiftyTwoWeekLow,
      volume: meta.regularMarketVolume,
    };
  } catch {
    return null;
  }
}

async function fetchYahooSearchDetailed(
  query: string,
  quotesCount = 5,
  newsCount = 6
): Promise<{ ok: boolean; quotes: any[]; news: any[] }> {
  try {
    const url = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
      query
    )}&quotesCount=${quotesCount}&newsCount=${newsCount}`;
    const res = await fetch(url, { headers: { "User-Agent": YAHOO_UA } });
    if (!res.ok) return { ok: false, quotes: [], news: [] };
    const data = await res.json();
    return {
      ok: true,
      quotes: Array.isArray(data?.quotes) ? data.quotes : [],
      news: Array.isArray(data?.news) ? data.news : [],
    };
  } catch {
    return { ok: false, quotes: [], news: [] };
  }
}

async function fetchYahooSearch(query: string, quotesCount = 5, newsCount = 6): Promise<{ quotes: any[]; news: any[] }> {
  const { quotes, news } = await fetchYahooSearchDetailed(query, quotesCount, newsCount);
  return { quotes, news };
}

const COMPANY_NAME_TO_TICKER: Record<string, string> = {
  APPLE: "AAPL",
  NVIDIA: "NVDA",
  TESLA: "TSLA",
  MICROSOFT: "MSFT",
  AMAZON: "AMZN",
  ALPHABET: "GOOG",
  GOOGLE: "GOOG",
  META: "META",
  FACEBOOK: "META",
  AMD: "AMD",
  INTEL: "INTC",
  BROADCOM: "AVGO",
  NETFLIX: "NFLX",
  TERAWULF: "WULF",
  PALANTIR: "PLTR",
  SALESFORCE: "CRM",
  ORACLE: "ORCL",
  QUALCOMM: "QCOM",
  BERKSHIRE: "BRK-B",
  JPMORGAN: "JPM",
  WALMART: "WMT",
  EXXON: "XOM",
  CHEVRON: "CVX",
  FORD: "F",
  BITCOIN: "BTC",
  GOLD: "GC",
  CRUDE: "CL",
  WTI: "CL",
  BRENT: "BZ",
  "S&P": "SPX",
  SP500: "SPX",
  DOW: "DJI",
  NASDAQ: "IXIC",
  TREASURY: "TNX",
  "10Y": "TNX",
};

export const TICKER_STOP_WORDS: Set<string> = new Set([
  ...COMMAND_DEFINITIONS.map((cmd) => cmd.code.toUpperCase().trim()),
  "A", "I", "AM", "AN", "AS", "AT", "BE", "BY", "DO", "GO", "HE", "IF", "IN", "IS", "IT",
  "ME", "MY", "NO", "OF", "ON", "OR", "SO", "TO", "UP", "US", "WE",
  "AND", "ARE", "BUT", "CAN", "DID", "FOR", "GET", "HAS", "HAD", "HER", "HIM", "HIS", "HOW",
  "ITS", "LET", "MAY", "NEW", "NOT", "NOW", "OFF", "OLD", "ONE", "OUR", "OUT", "OWN", "PUT",
  "RUN", "SAY", "SEE", "SET", "SHE", "THE", "TOO", "TWO", "USE", "WAS", "WAY", "WHO", "WHY",
  "WIN", "YES", "YOU",
  "ALL", "ANY", "ASK", "BUY", "CEO", "CFO", "CPI", "CTO", "DAY", "DES", "ECO", "EPS", "EST",
  "ETF", "EUR", "FED", "FCF", "GDP", "GP", "HP", "HLP", "IPO", "JPY", "KEY", "LOW", "MAX",
  "MIN", "NET", "OIL", "GAS", "GOLD", "SILVER", "CRUDE", "BRENT", "WTI", "PAY", "PEG", "PE",
  "ROE", "ROI", "SEC", "TOP", "USD", "VS", "WEB", "YOY", "ANR", "CRNC", "POLY", "NEWS", "HELP",
  "SETT", "BWRITE", "QUORIX",
  "ABOUT", "ANALYZE", "ANALYSIS", "AFFECT", "BEAR", "BETA", "BOND", "BONDS", "BULL",
  "CASH", "CHART", "COMPARE", "COMPANY", "DATA", "DESCRIBE", "DETAILS", "DOES", "EARNINGS",
  "EXPLAIN", "FACTS", "FIND", "FLOW", "FREE", "FROM", "GIVE", "GLOBAL", "GROWTH", "HAVE",
  "HIGH", "HOLD", "HOWS", "IMPACT", "IMPACTS", "INFLATION", "INFO", "LATEST", "LIST", "LIVE",
  "LOGIC", "MAIN", "MARGIN", "MARGINS", "MARKET", "MARKETS", "METRICS", "MORE", "MOVERS",
  "OUTLOOK", "OVERVIEW", "PRICE", "PRICES", "QUOTE", "QUOTES", "RATE", "RATES", "RATING",
  "RECENT", "REPORT", "REVENUE", "RISK", "RISKS", "SEARCH", "SEGMENT", "SEGMENTS", "SELL",
  "SEMICONDUCTOR", "SHARE", "SHARES", "SHOW", "STOCK", "STOCKS", "SUMMARIZE", "SUMMARY",
  "TARGET", "TECH", "TELL", "TERMINAL", "THAT", "THEIR", "THEM", "THEN", "THEY", "THIS",
  "TODAY", "TREND", "TRENDS", "VALUATION", "VERSUS", "WHAT", "WHEN", "WHERE", "WHICH", "WITH",
  "YIELD", "YIELDS",
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function extractTickersFromCommand(command: string, fallbackTicker?: string): string[] {
  const found: string[] = [];
  const add = (sym: string) => {
    const clean = sym.toUpperCase().replace(/^\$/, "");
    if (clean && !found.includes(clean)) found.push(clean);
  };

  const normalizedCommand = command.replace(/([A-Za-z]{1,5})['’]s\b/g, "$1");
  const upper = normalizedCommand.toUpperCase();

  // 1. Named company/index keywords
  for (const [name, sym] of Object.entries(COMPANY_NAME_TO_TICKER)) {
    const re = new RegExp(`(^|[^A-Z0-9])${escapeRegExp(name)}([^A-Z0-9]|$)`);
    if (re.test(upper)) add(sym);
  }

  // 2. Explicit $TICKER tags
  for (const m of command.matchAll(/\$([A-Za-z]{1,6}(?:-[A-Za-z]{1,2})?)/g)) {
    add(m[1]);
  }

  // 3. Uppercase tokens in original command
  for (const m of command.matchAll(/\b([A-Z]{2,5}(?:-[A-Z]{1,2})?)\b/g)) {
    const tok = m[1];
    if (
      !TICKER_STOP_WORDS.has(tok) &&
      !Object.prototype.hasOwnProperty.call(COMPANY_NAME_TO_TICKER, tok)
    ) {
      add(tok);
    }
  }

  // 4. Lowercase ticker-like tokens directly after command verbs / prepositions (e.g. "describe nvda", "nvda vs amd")
  const verbPatterns = [
    /\b(?:describe|analyze|summarise|summarize|about|quote|price|target|rating|ratings|overview|des|anr|gp|hp|fnd)\s+([a-zA-Z]{1,5})\b/gi,
    /\b(?:compare)\s+([a-zA-Z]{1,5})\s+(?:and|vs\.?|versus|with|to)\s+([a-zA-Z]{1,5})\b/gi,
    /\b([a-zA-Z]{1,5})\s+(?:vs\.?|versus|and)\s+([a-zA-Z]{1,5})\b/gi,
    /\b(?:news|chart|revenue|sales|earnings|margins?|fcf|fundamentals|financials)\s+(?:on|for|about|of)\s+([a-zA-Z]{1,5})\b/gi,
    /\b(?:for|of)\s+([a-zA-Z]{1,5})\b/gi,
    /\bshow\s+me\s+(?:a\s+|the\s+)?([a-zA-Z]{1,5})\b/gi,
    /\b([a-zA-Z]{1,5})\s+(?:fundamentals|financials|revenue|sales|earnings|margins?|fcf|cash\s+flow|debt|chart|price|stock|share)\b/gi,
  ];
  for (const re of verbPatterns) {
    for (const m of normalizedCommand.matchAll(re)) {
      for (let idx = 1; idx < m.length; idx++) {
        let tok = (m[idx] || "").toUpperCase();
        if (
          tok.length >= 3 &&
          tok.endsWith("S") &&
          !KNOWN_EQUITY_TICKERS.has(tok) &&
          KNOWN_EQUITY_TICKERS.has(tok.slice(0, -1))
        ) {
          tok = tok.slice(0, -1);
        }
        if (tok && !TICKER_STOP_WORDS.has(tok)) add(tok);
      }
    }
  }

  if (found.length === 0 && fallbackTicker) {
    add(fallbackTicker);
  }
  return found.slice(0, 4);
}

const confirmedTickerCache = new Map<string, boolean>();
const KNOWN_EQUITY_TICKERS = new Set([
  "AAPL", "MSFT", "NVDA", "GOOGL", "GOOG", "AMZN", "META", "TSLA", "MU", "AMD",
  "INTC", "NFLX", "AVGO", "SPY", "QQQ", "DIA", "IWM", "BRK-B", "JPM", "V", "MA",
  "DIS", "BA", "KO", "PEP", "WMT", "COST", "HD", "ORCL", "CRM", "ADBE", "PYPL",
  "UBER", "PLTR", "COIN", "ARM", "SMCI", "TSM", "ASML", "LLY", "UNH", "JNJ",
  "XOM", "CVX", "NKE", "MCD", "SBUX", "BABA", "NIO", "RIVN", "LCID", "SOFI",
]);

async function isConfirmedTickerSymbol(sym: string): Promise<boolean> {
  if (confirmedTickerCache.has(sym)) {
    return confirmedTickerCache.get(sym)!;
  }
  try {
    const searchRes = await fetchYahooSearch(sym, 3, 3);
    const exact = searchRes.quotes.find(
      (q: any) =>
        (q.quoteType === "EQUITY" || q.quoteType === "ETF") &&
        typeof q.symbol === "string" &&
        q.symbol.toUpperCase() === sym
    );
    const ok = Boolean(exact?.symbol);
    confirmedTickerCache.set(sym, ok);
    return ok;
  } catch {
    return KNOWN_EQUITY_TICKERS.has(sym);
  }
}

export async function resolveTickersWithLowercaseSearch(
  command: string,
  fallbackTicker?: string
): Promise<string[]> {
  const direct = extractTickersFromCommand(command, fallbackTicker);
  const confirmedDirect: string[] = [];
  for (const sym of direct) {
    if (
      Object.values(COMPANY_NAME_TO_TICKER).includes(sym) ||
      (fallbackTicker && sym === fallbackTicker.toUpperCase()) ||
      new RegExp(`\\$${escapeRegExp(sym)}\\b`, "i").test(command) ||
      KNOWN_EQUITY_TICKERS.has(sym)
    ) {
      confirmedDirect.push(sym);
      continue;
    }
    if (await isConfirmedTickerSymbol(sym)) {
      confirmedDirect.push(sym);
    }
  }
  if (confirmedDirect.length > 0) return confirmedDirect;

  const candidates: string[] = [];
  for (const m of command.matchAll(/\b([a-z]{2,5})\b/g)) {
    const raw = m[1];
    const upper = raw.toUpperCase();
    if (
      !TICKER_STOP_WORDS.has(upper) &&
      !MACRO_QUERY_RE.test(raw) &&
      !candidates.includes(upper)
    ) {
      candidates.push(upper);
    }
    if (candidates.length >= 3) break;
  }

  for (const sym of candidates) {
    try {
      const searchRes = await fetchYahooSearch(sym, 3, 3);
      const exact = searchRes.quotes.find(
        (q: any) =>
          (q.quoteType === "EQUITY" || q.quoteType === "ETF") &&
          typeof q.symbol === "string" &&
          q.symbol.toUpperCase() === sym
      );
      if (exact?.symbol) {
        return [exact.symbol.toUpperCase()];
      }
    } catch {
      // ignore search errors
    }
  }

  if (!MACRO_QUERY_RE.test(command) && command.trim().length > 2) {
    try {
      const searchRes = await fetchYahooSearch(command, 3, 2);
      const eq = searchRes.quotes.find(
        (q: any) => (q.quoteType === "EQUITY" || q.quoteType === "ETF") && q.symbol
      );
      if (eq?.symbol) {
        return [eq.symbol.toUpperCase()];
      }
    } catch {
      // ignore search errors
    }
  }

  return [];
}

function fmtVal(obj: any, fallback = "N/A"): string {
  if (obj === null || obj === undefined) return fallback;
  if (typeof obj === "object" && typeof obj.fmt === "string" && obj.fmt.trim()) return obj.fmt;
  if (typeof obj === "object" && typeof obj.raw === "number") return obj.raw.toFixed(2);
  if (typeof obj === "number") return isFinite(obj) ? obj.toFixed(2) : fallback;
  if (typeof obj === "string" && obj.trim()) return obj;
  return fallback;
}

function formatDescribeReport(sym: string, summary: any, chart: any, newsItems: any[]) {
  const profile = summary?.assetProfile || {};
  const detail = summary?.summaryDetail || {};
  const fin = summary?.financialData || {};
  const stats = summary?.defaultKeyStatistics || {};
  const priceObj = summary?.price || {};

  const name = priceObj.longName || priceObj.shortName || chart?.name || sym;
  const exchange = priceObj.exchangeName || chart?.exchange || "MARKET";
  const lastPrice = typeof chart?.price === "number" && chart.price > 0
    ? chart.price
    : fin?.currentPrice?.raw || priceObj?.regularMarketPrice?.raw || 0;
  const chg = typeof chart?.change === "number" ? chart.change : priceObj?.regularMarketChange?.raw || 0;
  const chgPct = typeof chart?.changePercent === "number"
    ? chart.changePercent
    : typeof priceObj?.regularMarketChangePercent?.raw === "number"
    ? priceObj.regularMarketChangePercent.raw * 100
    : 0;
  const sign = chg >= 0 ? "+" : "";

  const lines: string[] = [];
  lines.push(`${name.toUpperCase()} (${sym})`);
  lines.push(`${"=".repeat(72)}`);

  if (profile.sector || profile.industry || profile.fullTimeEmployees) {
    lines.push(
      `SECTOR: ${profile.sector || "N/A"} | INDUSTRY: ${profile.industry || "N/A"} | EXCHANGE: ${exchange}`
    );
    const hqParts = [profile.city, profile.state, profile.country].filter(Boolean).join(", ");
    lines.push(
      `HQ: ${hqParts || "N/A"} | EMPLOYEES: ${
        typeof profile.fullTimeEmployees === "number" ? profile.fullTimeEmployees.toLocaleString() : "N/A"
      } | WEB: ${profile.website || "N/A"}`
    );
  } else {
    lines.push(`EXCHANGE: ${exchange} | CURRENCY: ${chart?.currency || "USD"}`);
  }

  lines.push("");
  lines.push(`MARKET & VALUATION METRICS`);
  lines.push(
    `  LAST PRICE   : ${lastPrice > 0 ? `$${lastPrice.toFixed(2)} (${sign}${chg.toFixed(2)} / ${sign}${chgPct.toFixed(2)}%)` : "N/A"}`
  );
  lines.push(
    `  MARKET CAP   : ${fmtVal(priceObj.marketCap || detail.marketCap)}    |  BETA         : ${fmtVal(detail.beta || stats.beta)}`
  );
  lines.push(
    `  TRAILING P/E : ${fmtVal(detail.trailingPE)}    |  FORWARD P/E  : ${fmtVal(detail.forwardPE || stats.forwardPE)}`
  );
  lines.push(
    `  52W RANGE    : ${fmtVal(detail.fiftyTwoWeekLow, chart?.low52w ? chart.low52w.toFixed(2) : "N/A")} - ${fmtVal(detail.fiftyTwoWeekHigh, chart?.high52w ? chart.high52w.toFixed(2) : "N/A")}    |  DIV YIELD    : ${fmtVal(detail.dividendYield, "0.00%")}`
  );

  if (fin && Object.keys(fin).length > 0) {
    lines.push("");
    lines.push(`FINANCIAL HEALTH & CASH FLOW`);
    lines.push(
      `  REVENUE (TTM): ${fmtVal(fin.totalRevenue)}    |  REV GROWTH   : ${fmtVal(fin.revenueGrowth)}`
    );
    lines.push(
      `  GROSS MARGIN : ${fmtVal(fin.grossMargins)}    |  OPER MARGIN  : ${fmtVal(fin.operatingMargins)}`
    );
    lines.push(
      `  PROFIT MARGIN: ${fmtVal(fin.profitMargins)}    |  ROE          : ${fmtVal(fin.returnOnEquity)}`
    );
    lines.push(
      `  FREE CASH FLW: ${fmtVal(fin.freeCashflow)}    |  TOTAL CASH   : ${fmtVal(fin.totalCash)}`
    );
    lines.push(
      `  TOTAL DEBT   : ${fmtVal(fin.totalDebt)}    |  DEBT/EQUITY  : ${fmtVal(fin.debtToEquity)}`
    );
    if (fin.recommendationKey || fin.targetMeanPrice) {
      lines.push(
        `  CONSENSUS    : ${(fin.recommendationKey || "N/A").toUpperCase()} (${fin.numberOfAnalystOpinions?.raw || "—"} analysts) | MEAN TARGET: ${fmtVal(fin.targetMeanPrice)}`
      );
    }
  }

  if (profile.longBusinessSummary) {
    lines.push("");
    lines.push(`BUSINESS OVERVIEW`);
    lines.push(profile.longBusinessSummary);
  }

  if (Array.isArray(profile.companyOfficers) && profile.companyOfficers.length > 0) {
    lines.push("");
    lines.push(`KEY EXECUTIVES`);
    for (const off of profile.companyOfficers.slice(0, 5)) {
      lines.push(`  • ${off.name} — ${off.title || "Executive"}`);
    }
  }

  const links: Array<{ title: string; url: string }> = [
    { title: `Yahoo Finance: ${sym}`, url: `https://finance.yahoo.com/quote/${encodeURIComponent(mapToYahooSymbol(sym))}` },
  ];
  const headlines: Array<{ date: string; source: string; title: string; url: string }> = [];

  if (newsItems.length > 0) {
    lines.push("");
    lines.push(`RECENT HEADLINES (${sym})`);
    for (const item of newsItems.slice(0, 4)) {
      const ts = item.providerPublishTime
        ? new Date(item.providerPublishTime * 1000).toISOString().slice(0, 10)
        : "RECENT";
      const publisher = item.publisher || "MarketWire";
      const title = item.title || "";
      const link = typeof item.link === "string" ? item.link : "";
      lines.push(`  • [${ts}] ${publisher}: ${title}`);
      if (link) {
        links.push({ title: `${publisher}: ${title}`, url: link });
        headlines.push({ date: ts, source: publisher, title, url: link });
      } else {
        headlines.push({ date: ts, source: publisher, title, url: "" });
      }
    }
  }

  return { output: lines.join("\n"), links, headlines };
}

function formatAnalystReport(sym: string, summary: any, chart: any) {
  const fin = summary?.financialData || {};
  const priceObj = summary?.price || {};
  const trend = Array.isArray(summary?.recommendationTrend?.trend) ? summary.recommendationTrend.trend : [];
  const name = priceObj.longName || priceObj.shortName || chart?.name || sym;

  const currentPrice = typeof chart?.price === "number" && chart.price > 0
    ? chart.price
    : fin?.currentPrice?.raw || 0;
  const targetMean = fin?.targetMeanPrice?.raw;
  const upside = currentPrice > 0 && typeof targetMean === "number"
    ? (((targetMean - currentPrice) / currentPrice) * 100).toFixed(2)
    : null;

  const currentTrend = trend.find(
    (row: any) => String(row?.period || "").trim().toLowerCase() === "0m"
  );
  const ratingKeys = ["strongBuy", "buy", "hold", "sell", "strongSell"] as const;
  const hasUsableCurrentTrend =
    currentTrend != null &&
    ratingKeys.some((k) => typeof currentTrend[k] === "number" && Number.isFinite(currentTrend[k]));
  const currentTrendTotal = hasUsableCurrentTrend
    ? ratingKeys.reduce((sum, k) => {
        const val = currentTrend[k];
        return sum + (typeof val === "number" && Number.isFinite(val) ? val : 0);
      }, 0)
    : null;
  const analystCount = currentTrendTotal !== null ? currentTrendTotal : (fin.numberOfAnalystOpinions?.raw ?? "N/A");
  const computedConsensus = computeAnrConsensus(currentTrend);

  const yahooRecKey = typeof fin.recommendationKey === "string" && fin.recommendationKey.trim()
    ? fin.recommendationKey.replace(/_/g, " ").toUpperCase()
    : null;
  const yahooRecMean = typeof fin.recommendationMean?.raw === "number" && Number.isFinite(fin.recommendationMean.raw)
    ? fin.recommendationMean.raw.toFixed(2)
    : null;
  const yahooOpinions = typeof fin.numberOfAnalystOpinions?.raw === "number" && Number.isFinite(fin.numberOfAnalystOpinions.raw)
    ? fin.numberOfAnalystOpinions.raw
    : null;
  const yahooDetails = [
    yahooRecMean,
    yahooOpinions !== null ? `${yahooOpinions} analysts` : null,
  ].filter(Boolean).join(", ");
  const yahooConsensusLine = yahooRecKey
    ? `YAHOO CONSENSUS: ${yahooRecKey}${yahooDetails ? ` (${yahooDetails})` : ""}`
    : null;

  const meanSegment =
    computedConsensus.mean !== null
      ? `  |  MEAN: ${computedConsensus.mean.toFixed(2)} (1=STRONG BUY, 5=STRONG SELL)`
      : "";

  const lines: string[] = [];
  lines.push(`${name.toUpperCase()} (${sym})`);
  lines.push(`${"=".repeat(72)}`);
  lines.push(
    `RECOMMENDATION : ${computedConsensus.label}${meanSegment}  |  ANALYST COUNT: ${analystCount}`
  );
  if (yahooConsensusLine) {
    lines.push(yahooConsensusLine);
  }
  lines.push(
    `CURRENT PRICE  : ${currentPrice > 0 ? `$${currentPrice.toFixed(2)}` : "N/A"}`
  );
  lines.push(
    `TARGET MEAN    : ${fmtVal(fin.targetMeanPrice)}${upside !== null ? ` (${parseFloat(upside) >= 0 ? "+" : ""}${upside}% implied)` : ""}`
  );
  lines.push(
    `TARGET RANGE   : LOW ${fmtVal(fin.targetLowPrice)}  |  MEDIAN ${fmtVal(fin.targetMedianPrice)}  |  HIGH ${fmtVal(fin.targetHighPrice)}`
  );

  if (trend.length > 0) {
    lines.push("");
    lines.push(`RATING BREAKDOWN (BY PERIOD)`);
    const columns = [
      { header: "PERIOD", align: "left" as const },
      { header: "STRONG BUY", align: "right" as const },
      { header: "BUY", align: "right" as const },
      { header: "HOLD", align: "right" as const },
      { header: "SELL", align: "right" as const },
      { header: "STRONG SELL", align: "right" as const },
    ];
    const rowValues = trend.slice(0, 4).map((row: any) => [
      String(row.period || ""),
      String(row.strongBuy ?? 0),
      String(row.buy ?? 0),
      String(row.hold ?? 0),
      String(row.sell ?? 0),
      String(row.strongSell ?? 0),
    ]);
    const colWidths = columns.map((col, idx) =>
      Math.max(col.header.length, ...rowValues.map((vals) => vals[idx].length))
    );
    const formatCols = (vals: string[]) =>
      "  " +
      vals
        .map((val, idx) =>
          columns[idx].align === "left"
            ? val.padEnd(colWidths[idx])
            : val.padStart(colWidths[idx])
        )
        .join("   ");

    lines.push(formatCols(columns.map((c) => c.header)));
    lines.push(formatCols(colWidths.map((w) => "-".repeat(w))));
    for (const vals of rowValues) {
      lines.push(formatCols(vals));
    }
  }

  lines.push("");
  lines.push(`KEY FUNDAMENTAL DRIVERS`);
  lines.push(`  • Revenue Growth (YoY) : ${fmtVal(fin.revenueGrowth)}`);
  lines.push(`  • Earnings Growth (YoY): ${fmtVal(fin.earningsGrowth)}`);
  lines.push(`  • Gross / Oper Margin  : ${fmtVal(fin.grossMargins)} / ${fmtVal(fin.operatingMargins)}`);
  lines.push(`  • Forward P/E          : ${fmtVal(summary?.summaryDetail?.forwardPE || summary?.defaultKeyStatistics?.forwardPE)}`);

  return {
    output: lines.join("\n"),
    links: [
      { title: `Yahoo Finance Analyst Estimates: ${sym}`, url: `https://finance.yahoo.com/quote/${encodeURIComponent(mapToYahooSymbol(sym))}/analysis` },
    ],
  };
}

export async function runExistingApiFallback(params: {
  command: string;
  screen?: string;
  ticker?: string;
  fredKey?: string;
}): Promise<{ output: string; links: Array<{ title: string; url: string }>; payload?: QiNewsPayload }> {
  const { command = "", screen = "", ticker = "", fredKey = "" } = params;
  const cmdLower = command.toLowerCase();
  let tickers = await resolveTickersWithLowercaseSearch(
    command,
    screen === "DES" || screen === "ANR" ? ticker : undefined
  );

  const nonEquityMacroSymbols = new Set(["GC", "CL", "BZ", "TNX", "SPX", "DJI", "IXIC"]);
  const equityTickers = tickers.filter((t) => !nonEquityMacroSymbols.has(t));

  const isMacroQuery = MACRO_QUERY_RE.test(command);

  const isCompare =
    equityTickers.length >= 2 ||
    (COMPARE_QUERY_RE.test(command) && tickers.length >= 2);

  const isNewsQuery =
    screen === "NEWS" ||
    NEWS_QUERY_RE.test(command);

  const isAnrQuery =
    screen === "ANR" ||
    isAnalystQuery(command, tickers);

  const isDesQuery =
    screen === "DES" ||
    (!isMacroQuery && DES_QUERY_RE.test(command));

  // 1. Multi-ticker comparison
  if (isCompare && tickers.length >= 2) {
    const results = await Promise.all(
      tickers.map(async (sym) => {
        const [summary, chart] = await Promise.all([
          fetchYahooQuoteSummary(sym),
          fetchYahooChartSnapshot(sym),
        ]);
        return { sym, summary, chart };
      })
    );

    const pad = (v: string, w = 13) => v.slice(0, w).padEnd(w);
    const lines: string[] = [];
    lines.push(`SIDE-BY-SIDE EQUITY COMPARISON: ${tickers.join(" vs ")}`);
    lines.push(`${"=".repeat(78)}`);
    lines.push(`${pad("METRIC", 18)} ${results.map((r) => pad(r.sym, 14)).join(" ")}`);
    lines.push(`${"-".repeat(18)} ${results.map(() => "-".repeat(14)).join(" ")}`);

    const rows: Array<[string, (r: { sym: string; summary: any; chart: any }) => string]> = [
      ["LAST PRICE", (r) => (r.chart?.price > 0 ? `$${r.chart.price.toFixed(2)}` : "N/A")],
      ["DAY CHG %", (r) => (typeof r.chart?.changePercent === "number" ? `${r.chart.changePercent >= 0 ? "+" : ""}${r.chart.changePercent.toFixed(2)}%` : "N/A")],
      ["MARKET CAP", (r) => fmtVal(r.summary?.price?.marketCap || r.summary?.summaryDetail?.marketCap)],
      ["TRAILING P/E", (r) => fmtVal(r.summary?.summaryDetail?.trailingPE)],
      ["FORWARD P/E", (r) => fmtVal(r.summary?.summaryDetail?.forwardPE || r.summary?.defaultKeyStatistics?.forwardPE)],
      ["BETA", (r) => fmtVal(r.summary?.summaryDetail?.beta || r.summary?.defaultKeyStatistics?.beta)],
      ["REV GROWTH", (r) => fmtVal(r.summary?.financialData?.revenueGrowth)],
      ["GROSS MARGIN", (r) => fmtVal(r.summary?.financialData?.grossMargins)],
      ["OPER MARGIN", (r) => fmtVal(r.summary?.financialData?.operatingMargins)],
      ["PROFIT MARGIN", (r) => fmtVal(r.summary?.financialData?.profitMargins)],
      ["FREE CASH FLW", (r) => fmtVal(r.summary?.financialData?.freeCashflow)],
      ["ROE", (r) => fmtVal(r.summary?.financialData?.returnOnEquity)],
      ["MEAN TARGET", (r) => fmtVal(r.summary?.financialData?.targetMeanPrice)],
      ["CONSENSUS", (r) => (r.summary?.financialData?.recommendationKey || "N/A").toUpperCase()],
    ];

    for (const [label, fn] of rows) {
      lines.push(`${pad(label, 18)} ${results.map((r) => pad(fn(r), 14)).join(" ")}`);
    }
    lines.push("");
    lines.push(`SOURCE: YAHOO FINANCE LIVE STREAM`);

    return {
      output: lines.join("\n"),
      links: results.map((r) => ({
        title: `Yahoo Finance: ${r.sym}`,
        url: `https://finance.yahoo.com/quote/${encodeURIComponent(mapToYahooSymbol(r.sym))}`,
      })),
    };
  }

  // 2. Analyst consensus (ANR)
  if (isAnrQuery && tickers.length === 0) {
    return {
      output: [
        `Which stock's analyst ratings would you like to see?`,
        `Try an example:`,
        `  • "aapl analyst ratings"`,
        `  • "MU consensus"`,
        `  • "should I buy NVDA"`,
      ].join("\n"),
      links: [],
    };
  }
  if (isAnrQuery && tickers.length >= 1) {
    const sym = tickers[0];
    const [summary, chart] = await Promise.all([
      fetchYahooQuoteSummary(sym),
      fetchYahooChartSnapshot(sym),
    ]);
    if (summary || chart) {
      return formatAnalystReport(sym, summary, chart);
    }
  }

  // 3. Security description / single-ticker deep dive (DES / "DESCRIBE NVDA")
  if ((isDesQuery || (!isNewsQuery && !isMacroQuery)) && tickers.length >= 1 && !(isMacroQuery && equityTickers.length === 0)) {
    const sym = equityTickers[0] || tickers[0];
    const [summary, chart, search] = await Promise.all([
      fetchYahooQuoteSummary(sym),
      fetchYahooChartSnapshot(sym),
      fetchYahooSearch(sym, 2, 5),
    ]);
    if (summary || chart) {
      return formatDescribeReport(sym, summary, chart, search.news);
    }

    // When explicitly on the DES screen and no company profile exists from Yahoo,
    // show a clean short notice instead of dumping market-wide benchmarks and FRED data
    if (screen === "DES") {
      const lines: string[] = [];
      lines.push(`${sym.toUpperCase()}`);
      lines.push("=".repeat(72));
      lines.push(`No company profile available for ${sym.toUpperCase()} yet.`);
      lines.push("");
      lines.push("SOURCE: LIVE MARKET DISCLOSURE DATA");

      return {
        output: lines.join("\n"),
        links: [
          {
            title: `Yahoo Finance: ${sym.toUpperCase()}`,
            url: `https://finance.yahoo.com/quote/${encodeURIComponent(mapToYahooSymbol(sym))}`,
          },
        ],
      };
    }
  }

  // 4. News / Web Headlines via Alpaca (primary) + multi-source fallback (NewsAPI, NewsData, Yahoo Finance)
  if (isNewsQuery) {
    const primaryTicker = tickers.length > 0 ? tickers[0].toUpperCase() : undefined;
    const cleanTopic = extractNewsSearchTopic(command, tickers);
    const topicLabel = cleanTopic || "stock market";

    const newsApiKey = getActiveApiKey("NEWS_API_KEY");
    const newsdataKey = getActiveApiKey("NEWSDATA_API_KEY");
    const alpacaSymbols =
      tickers.length > 0 ? tickers.map((t) => t.toUpperCase()) : ["SPY", "QQQ", "DIA"];

    const newsResult = await fetchMultiSourceHeadlines(cleanTopic, {
      fetchAlpaca: (syms) => fetchAlpacaNewsArticles(syms, 10),
      alpacaSymbols,
      fetchYahoo: (q, qCount, nCount) => fetchYahooSearch(q, qCount, nCount),
      fetchNewsApi: newsApiKey
        ? async (q) => {
            const url = q
              ? `https://newsapi.org/v2/everything?q=${encodeURIComponent(q)}&language=en&sortBy=publishedAt&pageSize=8`
              : `https://newsapi.org/v2/top-headlines?category=business&country=us&pageSize=8`;
            const r = await fetch(url, { headers: { "X-Api-Key": newsApiKey } });
            if (!r.ok) return [];
            const data = (await r.json()) as any;
            return Array.isArray(data?.articles) ? data.articles : [];
          }
        : undefined,
      fetchNewsData: newsdataKey
        ? async (q) => {
            const url = q
              ? `https://newsdata.io/api/1/news?apikey=${encodeURIComponent(newsdataKey)}&q=${encodeURIComponent(q)}&language=en`
              : `https://newsdata.io/api/1/news?apikey=${encodeURIComponent(newsdataKey)}&category=business&language=en`;
            const r = await fetch(url);
            if (!r.ok) return [];
            const data = (await r.json()) as any;
            return Array.isArray(data?.results) ? data.results : [];
          }
        : undefined,
    });

    const lines: string[] = [];
    const links: Array<{ title: string; url: string }> = [];
    const fetchedAt = newsResult.fetchedAt;

    lines.push(`LIVE MARKET NEWS DISPATCH — QUERY: "${topicLabel.toUpperCase()}"`);
    lines.push(`${"=".repeat(72)}`);
    if (newsResult.topicEmptyNote) {
      lines.push(newsResult.topicEmptyNote);
      lines.push("");
    }

    const rawItems: QiNewsItem[] = [];
    if (newsResult.items.length === 0) {
      lines.push("No live headlines matched this exact query. Try the NEWS tab for the full multi-source feed.");
    } else {
      for (const item of newsResult.items) {
        const dt = item.publishedAt
          ? item.publishedAt.replace("T", " ").slice(0, 16) + " UTC"
          : "LIVE";
        lines.push(`[${dt}] ${item.publisher}`);
        lines.push(`  ${item.title}`);
        lines.push("");
        if (item.url) links.push({ title: `${item.publisher}: ${item.title}`, url: item.url });

        let relevance: QiNewsItem["relevance"] = "general";
        if (primaryTicker) {
          const score = scoreArticleForTicker(
            {
              title: item.title,
              source: item.publisher,
              relatedTickers: item.relatedTickers,
              url: item.url,
            },
            primaryTicker
          );
          relevance = score === 1 ? "direct" : score === 2 ? "related" : "general";
        }

        rawItems.push({
          headline: item.title,
          publisher: item.publisher,
          publishedAt: item.publishedAt || fetchedAt,
          url: item.url,
          relevance,
        });
      }
    }
    const providerLabel =
      newsResult.providersUsed.length > 0
        ? newsResult.providersUsed.join(", ")
        : "Yahoo Finance live news stream";
    lines.push(`SOURCE: ${providerLabel.toUpperCase()}`);

    const items = dedupeNewsItems(rawItems);
    const payload: QiNewsPayload = {
      type: "news",
      query: command,
      ...(primaryTicker ? { ticker: primaryTicker } : {}),
      topic: topicLabel,
      fetchedAt,
      provider: providerLabel,
      summary: {
        text: buildDeterministicNewsSummary(items, primaryTicker, topicLabel),
        source: "fallback",
      },
      items,
    };

    return { output: lines.join("\n"), links, payload };
  }

  // 5. Fallback: ticker quote/profile if a ticker was found; macro brief only for macro queries; otherwise clarify
  if (tickers.length > 0) {
    const sym = tickers[0];
    const [summary, chart] = await Promise.all([
      fetchYahooQuoteSummary(sym),
      fetchYahooChartSnapshot(sym),
    ]);
    return formatDescribeReport(sym, summary, chart, []);
  }

  if (!isMacroQuery) {
    return {
      output: [
        `I couldn't match "${command.trim()}" to a specific ticker or macro indicator.`,
        `Try an example command:`,
        `  • "aapl analyst ratings" or "MU consensus"`,
        `  • "tell me about AAPL" or "DES NVDA"`,
        `  • "what is the fed funds rate" or "CPI and GDP"`,
      ].join("\n"),
      links: [],
    };
  }

  const lines: string[] = [];
  const links: Array<{ title: string; url: string }> = [];
  lines.push(`QUORIX LIVE DATA BRIEF — QUERY: "${command.toUpperCase()}"`);
  lines.push(`${"=".repeat(72)}`);

  const [spx, ixic, tnx, cl, bz, gc, btc, searchRes, fredData] = await Promise.all([
    fetchYahooChartSnapshot("SPX"),
    fetchYahooChartSnapshot("IXIC"),
    fetchYahooChartSnapshot("TNX"),
    fetchYahooChartSnapshot("CL"),
    fetchYahooChartSnapshot("BZ"),
    fetchYahooChartSnapshot("GC"),
    fetchYahooChartSnapshot("BTC"),
    fetchYahooSearch(command, 3, 5),
    fredKey ? fetchLiveFredEconomics(fredKey).catch(() => null) : Promise.resolve(null),
  ]);

  lines.push(`LIVE CROSS-ASSET BENCHMARKS`);
  for (const q of [spx, ixic, tnx, cl, bz, gc, btc]) {
    if (!q || !q.price) continue;
    const s = q.change >= 0 ? "+" : "";
    const unit = q.symbol === "TNX" ? "%" : "";
    const px = q.symbol === "TNX" ? q.price.toFixed(3) : q.price.toFixed(2);
    lines.push(`  ${q.symbol.padEnd(5)} (${q.name.slice(0, 22).padEnd(22)}): ${px}${unit} (${s}${q.changePercent.toFixed(2)}%)`);
  }

  if (fredData) {
    lines.push("");
    lines.push(`LIVE FRED MACROECONOMIC & TREASURY SNAPSHOT`);
    const us = fredData.indicators?.find((i: any) => i.country === "UNITED STATES");
    if (us) {
      lines.push(`  US GDP Growth: ${us.gdpGrow} | US Unemployment: ${us.unemployment} | US CPI YoY: ${us.inflation} | Fed Target: ${us.rate}`);
    }
    for (const m of fredData.macroMetrics || []) {
      if (m.value !== "N/A") {
        lines.push(`  ${m.label.padEnd(22)}: ${m.value} (as of ${m.date})`);
      }
    }
    links.push({ title: "St. Louis Fed FRED", url: "https://fred.stlouisfed.org/" });
  }

  if (cmdLower.includes("oil") || cmdLower.includes("crude") || cmdLower.includes("gold") || cmdLower.includes("fed") || cmdLower.includes("rate") || cmdLower.includes("inflation") || cmdLower.includes("polymarket")) {
    try {
      const pmRes = await fetch("https://gamma-api.polymarket.com/events?active=true&closed=false&limit=12&order=volume&ascending=false");
      if (pmRes.ok) {
        const pmEvents = await pmRes.json();
        if (Array.isArray(pmEvents)) {
          const keywords = command.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
          const matched = pmEvents.filter((ev: any) => {
            const title = (ev.title || "").toLowerCase();
            return keywords.some((kw) => title.includes(kw));
          }).slice(0, 3);
          if (matched.length > 0) {
            lines.push("");
            lines.push(`RELATED POLYMARKET PREDICTION ODDS`);
            for (const ev of matched) {
              lines.push(`  • ${ev.title} (Vol: $${Math.round(Number(ev.volume || 0)).toLocaleString()})`);
              if (ev.slug) links.push({ title: `Polymarket: ${ev.title}`, url: `https://polymarket.com/event/${ev.slug}` });
            }
          }
        }
      }
    } catch {
      // ignore Polymarket failure in fallback
    }
  }

  if (searchRes.news.length > 0) {
    lines.push("");
    lines.push(`RELATED LIVE NEWS HEADLINES`);
    for (const item of searchRes.news.slice(0, 4)) {
      const dt = item.providerPublishTime
        ? new Date(item.providerPublishTime * 1000).toISOString().slice(0, 10)
        : "LIVE";
      lines.push(`  • [${dt}] ${item.publisher || "MarketWire"}: ${item.title}`);
      if (item.link) links.push({ title: `${item.publisher || "News"}: ${item.title}`, url: item.link });
    }
  }

  lines.push("");
  lines.push(`SOURCE: FRED MACRO + YAHOO FINANCE + POLYMARKET`);

  return { output: lines.join("\n"), links };
}

// REST endpoints
app.get("/api/qi/status/:requestId", (req, res) => {
  const entry = qiStatusTracker.get(req.params.requestId);
  if (!entry) {
    return res.status(404).json({ error: "Not found" });
  }
  return res.json(entry);
});

app.get("/api/qi/models", async (req, res) => {
  const ai = getAiClient();
  const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
  const payload = await buildQiModelsPayload({
    aiClient: ai,
    breaker: qiQuotaBreaker,
    forceRefresh,
  });
  return res.json(payload);
});

app.post("/api/qi/news-summary", express.json({ limit: "32kb" }), async (req, res) => {
  const payloadBytes = Buffer.byteLength(JSON.stringify(req.body || {}), "utf8");
  if (payloadBytes > 32 * 1024) {
    return res.status(413).json({ error: "Payload too large" });
  }
  const parsed = validateNewsSummaryInput(req.body);
  if (parsed.ok === false) {
    return res.status(400).json({ error: parsed.error });
  }
  const ai = getAiClient();
  const modelsInfo = await buildQiModelsPayload({ aiClient: ai, breaker: qiQuotaBreaker });
  const eff = resolveEffectiveModelConfig(req.body?.modelPrefs, modelsInfo.gemini.models, modelsInfo.local.models);
  const result = await generateNewsSummary(parsed.data, {
    aiClient: ai,
    breaker: qiQuotaBreaker,
    providerOverride: eff.mode === "auto" ? undefined : eff.mode,
    geminiModel: eff.geminiModel,
    localModel: eff.localModel,
  });
  return res.json(result);
});

app.post("/api/terminal/analyze", async (req, res) => {
  const { command, context, ticker, screen, modelPrefs, requestId, history, activeTickers } = req.body;
  const ai = getAiClient();
  const hasModelPrefs = modelPrefs && typeof modelPrefs === "object" && Object.keys(modelPrefs).length > 0;
  const modelsInfo = hasModelPrefs
    ? await buildQiModelsPayload({ aiClient: ai, breaker: qiQuotaBreaker })
    : null;
  const eff = resolveEffectiveModelConfig(
    modelPrefs,
    modelsInfo ? (modelsInfo.gemini.allModels || modelsInfo.gemini.models) : [],
    modelsInfo ? modelsInfo.local.models : []
  );

  const fredKey = getFredApiKey();

  const startedAt = Date.now();
  const cmdStr = String(command || "");

  // 0b. Deterministic options expected-move query (no LLM call, zero LLM-generated numbers)
  if (isExpectedMoveAskPrompt(cmdStr)) {
    const respondExpectedMove = (output: string) =>
      res.json({
        success: true,
        output,
        format: "markdown",
        links: [],
        headlines: [],
        provider: "fallback",
        grounded: false,
        timestamp: new Date().toISOString(),
      });
    const stopWords = new Set(["WHAT", "WHATS", "IS", "THE", "BY", "IN", "INTO", "FOR", "MOVE", "WILL", "GO", "UP", "DOWN", "HIGHER", "LOWER", "BE", "ON", "AT", "TO", "OF", "A", "AN", "AND", "OR", "PRICED", "EXPECTED", "IMPLIED", "FRIDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]);
    const upperTokens = cmdStr.replace(/['’]S\b/gi, "").match(/\b[A-Z]{1,5}\b/g) || [];
    const extractedTicker = upperTokens.find((t) => !stopWords.has(t));
    const targetTicker = (extractedTicker || String(ticker || "")).trim().toUpperCase();
    if (!targetTicker) {
      return respondExpectedMove('Please specify a ticker symbol for the expected move (e.g. "What move is priced into NVDA by Friday?").');
    }
    if (!isAlpacaConfigured()) {
      return respondExpectedMove(`Expected move data is unavailable for ${targetTicker} (Alpaca credentials not configured). No estimate is provided.`);
    }
    try {
      const chain = await getOptionChain(targetTicker);
      const answer = formatExpectedMoveAskAnswer(chain, cmdStr);
      return respondExpectedMove(answer);
    } catch {
      return respondExpectedMove(`Expected move data is unavailable for ${targetTicker}. No estimate is provided.`);
    }
  }

  // 0. Deterministic status query (no model call)
  if (isStatusQuery(cmdStr)) {
    const localProv = createLocalProvider();
    const localReachable = await localProv.isAvailable().catch(() => false);
    const localModelId = (await localProv.getModelId?.().catch(() => null)) || "none";
    const override = (process.env.QI_PROVIDER || "").trim().toLowerCase();
    const order = (override === "local" ? "local" : (process.env.QI_PROVIDER_ORDER || "gemini,local"))
      .split(",")
      .map((s) => s.trim().toLowerCase());
    let answeringWith = "deterministic";
    if (override !== "none") {
      for (const p of order) {
        if (p === "gemini" && ai && !qiQuotaBreaker.isOpen()) {
          answeringWith = "gemini";
          break;
        }
        if (p === "local" && localReachable) {
          answeringWith = "local";
          break;
        }
      }
    }
    const statusMd = [
      "## QI Provider Status",
      `- **Answering with:** ${answeringWith}`,
      `- **Effective mode:** ${eff.mode} (source: ${eff.sources.mode})`,
      `- **Effective Gemini model:** ${eff.geminiModel} (source: ${eff.sources.geminiModel})`,
      `- **Effective local model:** ${eff.localModel || localModelId} (source: ${eff.sources.localModel})`,
      `- **Effective grounding:** ${eff.grounding} (source: ${eff.sources.grounding})`,
      `- **QI_PROVIDER_ORDER:** ${eff.order}`,
      `- **Gemini key configured:** ${ai ? "yes" : "no"}`,
      `- **Gemini breaker:** ${qiQuotaBreaker.getStatus()}`,
      `- **Gemini grounding:** ${qiQuotaBreaker.getGroundingStatus(eff.geminiModel)}`,
      `- **Last Gemini outcome:** ${qiQuotaBreaker.getLastOutcome()}`,
      `- **Local server reachable:** ${localReachable ? "yes" : "no"}`,
    ].join("\n");
    console.log(`[QI ANALYZE] route=status provider=deterministic fallbacks=none breaker=${qiQuotaBreaker.getStatus()} elapsed=${Date.now() - startedAt}ms`);
    return res.json({
      success: true,
      output: statusMd,
      format: "markdown",
      links: [],
      headlines: [],
      provider: "fallback",
      grounded: false,
      timestamp: new Date().toISOString(),
    });
  }

  // 1. Route news queries (with routing guard) directly to Yahoo Finance structured news payload
  const isDirectNewsQuery = shouldRouteToNews(cmdStr, screen);
  if (isDirectNewsQuery) {
    try {
      const liveNews = await runExistingApiFallback({ command: cmdStr, ticker, screen });
      console.log(`[QI ANALYZE] route=news provider=yahoo fallbacks=none breaker=${qiQuotaBreaker.getStatus()} elapsed=${Date.now() - startedAt}ms`);
      return res.json({
        success: true,
        output: liveNews.output,
        format: "plain",
        links: liveNews.links,
        payload: liveNews.payload,
        headlines: [],
        provider: "fallback",
        grounded: false,
        modelUsed: "yahoo-finance-news",
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error("[QI NEWS] Direct news fetch failed:", err);
    }
  }

  // 1a. Route single-date historical closing-price queries deterministically (zero LLM hallucination)
  if (
    screen !== "DES" &&
    screen !== "ANR" &&
    /\bclos(?:e|ed|ing)(?:\s+price|\s+at)?\b/i.test(cmdStr) &&
    !/\b(?:chart|graph|plot|gp)\b/i.test(cmdStr)
  ) {
    const parsedHistDate = parseMarketSessionDate(cmdStr);
    const histTickers = extractTickersFromCommand(cmdStr, ticker);
    if (parsedHistDate.dateStr && !parsedHistDate.isRange && histTickers.length > 0) {
      const targetSym = histTickers[0];
      const hist = await fetchYahooHistoricalClose(targetSym, parsedHistDate.dateStr);
      if (hist) {
        const adjNote = hist.adjusted
          ? `\n\n*Note: ${hist.requestedDate} was not a trading day; showing the preceding trading session (${hist.tradingDate}).*`
          : "";
        const output =
          `**${hist.symbol} Historical Closing Price**\n\n` +
          `${hist.name} (${hist.symbol}) closed at **$${hist.close.toFixed(2)} ${hist.currency}** on **${hist.tradingDate}**.${adjNote}`;
        console.log(
          `[QI ANALYZE] route=historical_close provider=yahoo ticker=${hist.symbol} date=${hist.tradingDate} requested=${hist.requestedDate} elapsed=${Date.now() - startedAt}ms`
        );
        return res.json({
          success: true,
          output,
          format: "markdown",
          links: [
            {
              title: `Yahoo Finance historical market data (${hist.symbol})`,
              uri: `https://finance.yahoo.com/quote/${encodeURIComponent(mapToYahooSymbol(hist.symbol))}/history`,
            },
          ],
          headlines: [],
          provider: "data",
          dataProviders: ["Yahoo Finance"],
          resolvedTickers: [hist.symbol],
          grounded: true,
          groundingType: "data",
          modelUsed: "yahoo-finance-historical-close",
          timestamp: new Date().toISOString(),
        });
      }
      return res.json({
        success: true,
        output: `Historical closing price data for **${targetSym}** on **${parsedHistDate.dateStr}** is unavailable right now. No current quote was substituted.`,
        format: "markdown",
        links: [],
        headlines: [],
        provider: "data",
        resolvedTickers: [targetSym],
        grounded: false,
        modelUsed: "yahoo-finance-historical-close",
        timestamp: new Date().toISOString(),
      });
    }
  }

  // 1b. Route market-session recap queries deterministically (zero LLM dependency)
  const marketSessionIntent = classifyMarketSessionQuery(cmdStr, []);
  if (marketSessionIntent.isMarketSession && screen !== "DES" && screen !== "ANR") {
    if (marketSessionIntent.isRange) {
      const rangeMsg =
        "Multi-day recaps are not available yet. Try a single day, for example: what happened Friday.";
      console.log(
        `[QI ANALYZE] route=market_session provider=deterministic status=range elapsed=${Date.now() - startedAt}ms`
      );
      return res.json({
        success: true,
        output: rangeMsg,
        format: "plain",
        links: [],
        headlines: [],
        provider: "fallback",
        grounded: true,
        modelUsed: "market-session-deterministic",
        timestamp: new Date().toISOString(),
      });
    }

    const forceRefresh = Boolean(req.body?.forceRefresh);
    const snapshotResult = await getMarketSessionSnapshot({
      requestedDate: marketSessionIntent.requestedDateStr,
      forceRefresh,
      fetchers: {
        fetchBatchQuotes: async (symbols: string[]) => {
          const map = new Map<string, RawYahooQuote>();
          const auth = await getYahooCrumb(false);
          if (!auth) throw new Error("Yahoo crumb unavailable");
          const url = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(
            symbols.join(",")
          )}&crumb=${encodeURIComponent(auth.crumb)}`;
          const yRes = await fetch(url, {
            headers: { "User-Agent": YAHOO_UA, Cookie: auth.cookie },
          });
          if (!yRes.ok) throw new Error(`Yahoo v7/finance/quote HTTP ${yRes.status}`);
          const data = await yRes.json();
          const results: any[] = data?.quoteResponse?.result || [];
          for (const item of results) {
            if (!item?.symbol) continue;
            map.set(String(item.symbol).toUpperCase(), {
              symbol: String(item.symbol).toUpperCase(),
              regularMarketPrice: item.regularMarketPrice,
              regularMarketChange: item.regularMarketChange,
              regularMarketChangePercent: item.regularMarketChangePercent,
              regularMarketPreviousClose: item.regularMarketPreviousClose,
              regularMarketTime: item.regularMarketTime,
              marketState: item.marketState,
            });
          }
          return map;
        },
        fetchSingleQuote: async (symbol: string) => {
          const snap = await fetchYahooChartSnapshot(symbol);
          if (!snap) return null;
          return {
            symbol: snap.symbol,
            regularMarketPrice: snap.price,
            regularMarketChange: snap.change,
            regularMarketChangePercent: snap.changePercent,
            regularMarketPreviousClose: snap.prevClose,
          };
        },
        fetchHistoricalDailyBars: async (symbol: string, sessionDate: string) => {
          const yfSymbol = mapToYahooSymbol(symbol.toUpperCase());
          const daysAgo = Math.max(
            1,
            Math.ceil((Date.now() - new Date(`${sessionDate}T00:00:00Z`).getTime()) / (86400 * 1000))
          );
          const range = daysAgo <= 20 ? "1mo" : daysAgo <= 60 ? "3mo" : daysAgo <= 200 ? "1y" : "max";
          const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
            yfSymbol
          )}?interval=1d&range=${range}`;
          for (let attempt = 0; attempt < 2; attempt++) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 5000);
            try {
              const yRes = await fetch(url, {
                headers: { "User-Agent": YAHOO_UA },
                signal: controller.signal,
              });
              clearTimeout(timer);
              if (yRes.status === 429 && attempt === 0) {
                await new Promise((r) => setTimeout(r, 300));
                continue;
              }
              if (!yRes.ok) return null;
              const data = await yRes.json();
              const result = data?.chart?.result?.[0];
              const timestamps: number[] = result?.timestamp || [];
              const closes: Array<number | null> = result?.indicators?.quote?.[0]?.close || [];
              const tz: string = result?.meta?.exchangeTimezoneName || "America/New_York";
              const fmt = new Intl.DateTimeFormat("en-CA", {
                timeZone: tz,
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
              });
              const bars: Array<{ dateStr: string; close: number; timestampSec: number }> = [];
              for (let i = 0; i < timestamps.length; i++) {
                const c = closes[i];
                if (typeof c !== "number" || !Number.isFinite(c)) continue;
                bars.push({
                  dateStr: fmt.format(new Date(timestamps[i] * 1000)),
                  close: c,
                  timestampSec: timestamps[i],
                });
              }
              return { symbol: symbol.toUpperCase(), timezone: tz, bars };
            } catch {
              clearTimeout(timer);
              if (attempt === 0) continue;
              return null;
            }
          }
          return null;
        },
      },
    });

    if (snapshotResult.ok === false) {
      console.log(
        `[QI ANALYZE] route=market_session provider=deterministic status=error reason="${snapshotResult.reason}" elapsed=${Date.now() - startedAt}ms`
      );
      return res.json({
        success: true,
        output: snapshotResult.error,
        format: "plain",
        payload: {
          kind: "market_session",
          error: snapshotResult.error,
          failedSource: snapshotResult.failedSource,
        },
        links: [],
        headlines: [],
        provider: "fallback",
        grounded: false,
        modelUsed: "market-session-deterministic",
        timestamp: new Date().toISOString(),
      });
    }

    const isWorstSectorsQuery =
      /\b(?:which|what)\s+sectors?\s+(?:are|were)\s+(?:hit\s+hardest|down|falling|dropping|lagging|worst|most\s+affected)\b/i.test(
        cmdStr
      );
    if (isWorstSectorsQuery) {
      const worstSummary = formatWorstSectorsAnswer(snapshotResult.snapshot, 5);
      console.log(
        `[QI ANALYZE] route=market_session_sectors provider=deterministic cacheHit=${snapshotResult.cacheHit} elapsed=${Date.now() - startedAt}ms`
      );
      return res.json({
        success: true,
        output: worstSummary,
        format: "markdown",
        links: [{ title: "Yahoo Finance", url: "https://finance.yahoo.com" }],
        headlines: [],
        provider: "deterministic",
        modelId: "DETERMINISTIC (NO LLM)",
        dataProviders: ["YAHOO"],
        grounded: true,
        modelUsed: "market-session-sectors",
        timestamp: new Date().toISOString(),
      });
    }

    const isCausalOrSummaryMarket =
      marketSessionIntent.isCausal || /\b(summari[sz]e|what\s+happened)\b/i.test(cmdStr);
    if (isCausalOrSummaryMarket) {
      const newsApiKey = getActiveApiKey("NEWS_API_KEY");
      const newsdataKey = getActiveApiKey("NEWSDATA_API_KEY");
      const newsResult = await fetchMultiSourceHeadlines("stock market today", {
        fetchAlpaca: (syms) => fetchAlpacaNewsArticles(syms, 10),
        alpacaSymbols: ["SPY", "QQQ", "DIA"],
        fetchYahoo: (q, qCount, nCount) => fetchYahooSearch(q, qCount, nCount),
        fetchNewsApi: newsApiKey
          ? async () => {
              const r = await fetch(
                `https://newsapi.org/v2/everything?q=${encodeURIComponent('"S&P 500" OR "stock market" OR "Wall Street"')}&language=en&sortBy=publishedAt&pageSize=8`,
                { headers: { "X-Api-Key": newsApiKey } }
              );
              if (!r.ok) return [];
              const data = (await r.json()) as any;
              return Array.isArray(data?.articles) ? data.articles : [];
            }
          : undefined,
        fetchNewsData: newsdataKey
          ? async () => {
              const r = await fetch(
                `https://newsdata.io/api/1/news?apikey=${encodeURIComponent(newsdataKey)}&q=${encodeURIComponent('"S&P 500" OR "stock market" OR "Wall Street"')}&language=en`
              );
              if (!r.ok) return [];
              const data = (await r.json()) as any;
              return Array.isArray(data?.results) ? data.results : [];
            }
          : undefined,
      });

      const sp = snapshotResult.snapshot.indexes.find((i) => i.symbol === "^GSPC");
      const premiseNote = detectMarketPremiseCorrection(cmdStr, sp?.changePercent);
      const dataSummary = buildDeterministicMarketSummary(snapshotResult.snapshot, {
        focus: marketSessionIntent.focus,
        isCausal: false,
      });
      const numberedHeadlines = filterRelevantMarketHeadlines(newsResult.items).slice(0, 8);
      const headlineLines = numberedHeadlines
        .map((h, i) => `[${i + 1}] ${h.publisher}: ${h.title}${h.url ? ` (${h.url})` : ""}`)
        .join("\n");
      const marketPrompt = buildMarketCausalPrompt({
        command: cmdStr,
        snapshot: snapshotResult.snapshot,
        premiseNote,
        headlineLines,
      });

      let writtenAnswer: string | null = null;
      let usedProvider = "fallback";
      let usedModelId = "DETERMINISTIC (NO LLM)";
      if (eff.mode !== "none") {
        const localSources = numberedHeadlines
          .filter((h) => h.url)
          .map((h) => ({ title: h.title, publisher: h.publisher, domain: h.publisher, url: h.url }));
        const marketSystem = MARKET_CAUSAL_SYSTEM_INSTRUCTION;
        const marketChain = await runQiProviderChain({
          providers: {
            gemini: createGeminiProvider(ai),
            local: createLocalProvider(),
          },
          breaker: qiQuotaBreaker,
          providerOverride: eff.mode === "auto" ? undefined : eff.mode,
          providerOrder: eff.order,
          groundingSetting: "off",
          geminiModel: eff.geminiModel,
          localModel: eff.localModel,
          wantGrounding: false,
          geminiSystem: marketSystem,
          localSystem: marketSystem,
          geminiPrompt: marketPrompt,
          localPrompt: marketPrompt,
          localSources,
          temperature: 0.1,
        });
        if (marketChain?.result?.text) {
          writtenAnswer = marketChain.result.text.trim();
          usedProvider = marketChain.result.providerId;
          usedModelId = marketChain.result.modelId || marketChain.result.providerId;
        }
      }

      const combinedOutput = writtenAnswer
        ? `${premiseNote ? premiseNote + "\n\n" : ""}${writtenAnswer}\n\n${dataSummary}`
        : formatMarketNewsFallback({
            command: cmdStr,
            snapshot: snapshotResult.snapshot,
            headlines: newsResult,
          });

      const links = numberedHeadlines
        .filter((h) => h.url)
        .map((h) => ({ title: `${h.publisher}: ${h.title}`, url: h.url }));

      console.log(
        `[QI ANALYZE] route=market_session_causal provider=${usedProvider} headlines=${numberedHeadlines.length} cacheHit=${snapshotResult.cacheHit} elapsed=${Date.now() - startedAt}ms`
      );
      return res.json({
        success: true,
        output: combinedOutput,
        format: "markdown",
        payload: {
          kind: "market_session",
          snapshot: snapshotResult.snapshot,
          summary: dataSummary,
          narrative: writtenAnswer
            ? `${premiseNote ? premiseNote + "\n\n" : ""}${writtenAnswer}`
            : premiseNote || undefined,
          focus: marketSessionIntent.focus,
          isCausal: true,
          cacheHit: snapshotResult.cacheHit,
        },
        links,
        headlines: numberedHeadlines.map((h) => ({
          title: h.title,
          source: h.publisher,
          url: h.url,
        })),
        provider: usedProvider,
        modelId: usedModelId,
        dataProviders: ["YAHOO", ...newsResult.providersUsed.map((p) => p.toUpperCase())],
        grounded: true,
        modelUsed: usedModelId,
        timestamp: new Date().toISOString(),
      });
    }

    const summary = buildDeterministicMarketSummary(snapshotResult.snapshot, {
      focus: marketSessionIntent.focus,
      isCausal: false,
    });
    console.log(
      `[QI ANALYZE] route=market_session provider=deterministic cacheHit=${snapshotResult.cacheHit} state=${snapshotResult.snapshot.session.state} elapsed=${Date.now() - startedAt}ms`
    );
    return res.json({
      success: true,
      output: summary,
      format: "plain",
      payload: {
        kind: "market_session",
        snapshot: snapshotResult.snapshot,
        summary,
        focus: marketSessionIntent.focus,
        isCausal: marketSessionIntent.isCausal,
        cacheHit: snapshotResult.cacheHit,
      },
      links: [{ title: "Yahoo Finance", url: "https://finance.yahoo.com" }],
      headlines: [],
      provider: "deterministic",
      modelId: "DETERMINISTIC (NO LLM)",
      dataProviders: ["YAHOO"],
      grounded: true,
      modelUsed: "market-session-deterministic",
      timestamp: new Date().toISOString(),
    });
  }

  // 1c. Single-ticker causal / move queries (e.g. "aapl down why?", "why did apple drop", "what is aapl down today?")
  const isTickerCausalMove =
    screen !== "DES" &&
    screen !== "ANR" &&
    /\b(why|down|up|drop(?:ped|ping)?|fall(?:ing)?|fell|rally(?:ing)?|surge[sd]?|sell[- ]?off)\b/i.test(
      cmdStr
    ) &&
    !/\b(compare|vs\.?|versus|analyst|consensus|rating|target|dividend|chart|graph|plot)\b/i.test(
      cmdStr
    );
  if (isTickerCausalMove) {
    const moveTickers = await resolveTickersWithLowercaseSearch(cmdStr, ticker);
    if (moveTickers.length === 1) {
      const sym = moveTickers[0].toUpperCase();
      const SECTOR_TO_ETF: Record<string, string> = {
        technology: "XLK",
        "information technology": "XLK",
        financials: "XLF",
        "financial services": "XLF",
        energy: "XLE",
        healthcare: "XLV",
        "health care": "XLV",
        "consumer cyclical": "XLY",
        "consumer discretionary": "XLY",
        "consumer defensive": "XLP",
        "consumer staples": "XLP",
        industrials: "XLI",
        "basic materials": "XLB",
        materials: "XLB",
        utilities: "XLU",
        "real estate": "XLRE",
        "communication services": "XLC",
      };

      const newsApiKey = getActiveApiKey("NEWS_API_KEY");
      const newsdataKey = getActiveApiKey("NEWSDATA_API_KEY");

      const [stockSummary, stockChart, spChart, tickerNews] = await Promise.all([
        fetchYahooQuoteSummary(sym).catch(() => null),
        fetchYahooChartSnapshot(sym).catch(() => null),
        fetchYahooChartSnapshot("^GSPC").catch(() => null),
        fetchMultiSourceHeadlines(sym, {
          fetchAlpaca: (syms) => fetchAlpacaNewsArticles(syms, 10),
          alpacaSymbols: [sym],
          fetchYahoo: (q, qCount, nCount) => fetchYahooSearch(q, qCount, nCount),
          fetchNewsApi: newsApiKey
            ? async (q) => {
                const r = await fetch(
                  `https://newsapi.org/v2/everything?q=${encodeURIComponent(q || sym)}&language=en&sortBy=publishedAt&pageSize=8`,
                  { headers: { "X-Api-Key": newsApiKey } }
                );
                if (!r.ok) return [];
                const data = (await r.json()) as any;
                return Array.isArray(data?.articles) ? data.articles : [];
              }
            : undefined,
          fetchNewsData: newsdataKey
            ? async (q) => {
                const r = await fetch(
                  `https://newsdata.io/api/1/news?apikey=${encodeURIComponent(newsdataKey)}&q=${encodeURIComponent(q || sym)}&language=en`
                );
                if (!r.ok) return [];
                const data = (await r.json()) as any;
                return Array.isArray(data?.results) ? data.results : [];
              }
            : undefined,
        }),
      ]);

      const rawSector = String(stockSummary?.assetProfile?.sector || "").trim();
      const sectorEtf =
        SECTOR_TO_ETF[rawSector.toLowerCase()] || (sym === "AAPL" ? "XLK" : "SPY");
      const sectorChart = await fetchYahooChartSnapshot(sectorEtf).catch(() => null);

      const stockPrice = stockChart?.price;
      const stockPct = stockChart?.changePercent;
      const spPct = spChart?.changePercent;
      const sectorPct = sectorChart?.changePercent;

      const missing: string[] = [];
      if (typeof stockPct !== "number") missing.push(`${sym} quote`);
      if (typeof spPct !== "number") missing.push("S&P 500 quote");
      if (typeof sectorPct !== "number") missing.push(`${sectorEtf} sector ETF quote`);
      if (tickerNews.items.length === 0) missing.push(`${sym} headlines`);

      const dataLines: string[] = [];
      if (typeof stockPrice === "number" && typeof stockPct === "number") {
        dataLines.push(
          `${sym}: $${stockPrice.toFixed(2)} (${stockPct >= 0 ? "+" : ""}${stockPct.toFixed(2)}%)`
        );
      }
      if (typeof spPct === "number") {
        dataLines.push(`S&P 500 (^GSPC): ${spPct >= 0 ? "+" : ""}${spPct.toFixed(2)}%`);
      }
      if (typeof sectorPct === "number") {
        dataLines.push(
          `Sector ETF (${sectorEtf}${rawSector ? ` - ${rawSector}` : ""}): ${sectorPct >= 0 ? "+" : ""}${sectorPct.toFixed(2)}%`
        );
      }

      const numberedHeadlines = tickerNews.items.slice(0, 8);
      const headlineLines = numberedHeadlines
        .map((h, i) => `[${i + 1}] ${h.publisher}: ${h.title}${h.url ? ` (${h.url})` : ""}`)
        .join("\n");

      const premiseNote = detectMarketPremiseCorrection(cmdStr, stockPct);
      const tickerPrompt = [
        `Answer "${cmdStr}" concisely (2-4 sentences) using ONLY the data and numbered headlines below.`,
        premiseNote ? `Premise check: ${premiseNote}` : "",
        `Compare ${sym}'s move to the S&P 500 and its sector ETF (${sectorEtf}). Never describe ${sym} itself as a sector.`,
        `Cite every cause with its [n] marker. If data or headlines are missing, state plainly what is missing — never guess or invent causes.`,
        dataLines.length > 0 ? `Market data:\n${dataLines.join("\n")}` : "Market data: unavailable.",
        missing.length > 0 ? `Missing data: ${missing.join(", ")}` : "",
        headlineLines ? `Headlines:\n${headlineLines}` : "Headlines: none retrieved.",
      ]
        .filter(Boolean)
        .join("\n\n");

      let writtenAnswer: string | null = null;
      let usedProvider = "fallback";
      let usedModelId = "DETERMINISTIC (NO LLM)";
      if (eff.mode !== "none") {
        const localSources = numberedHeadlines
          .filter((h) => h.url)
          .map((h) => ({ title: h.title, publisher: h.publisher, domain: h.publisher, url: h.url }));
        const tickerSystem =
          `Be concise, factual, and strictly grounded. Compare ${sym} to the S&P 500 and its sector ETF (${sectorEtf}). Cite every cause with [n]. Say plainly what is missing; never guess causes.`;
        const tickerChain = await runQiProviderChain({
          providers: {
            gemini: createGeminiProvider(ai),
            local: createLocalProvider(),
          },
          breaker: qiQuotaBreaker,
          providerOverride: eff.mode === "auto" ? undefined : eff.mode,
          providerOrder: eff.order,
          groundingSetting: "off",
          geminiModel: eff.geminiModel,
          localModel: eff.localModel,
          wantGrounding: false,
          geminiSystem: tickerSystem,
          localSystem: tickerSystem,
          geminiPrompt: tickerPrompt,
          localPrompt: tickerPrompt,
          localSources,
          temperature: 0.1,
        });
        if (tickerChain?.result?.text) {
          writtenAnswer = tickerChain.result.text.trim();
          usedProvider = tickerChain.result.providerId;
          usedModelId = tickerChain.result.modelId || tickerChain.result.providerId;
        }
      }

      const fallbackText = [
        premiseNote || "",
        dataLines.length > 0 ? `**Snapshot**\n${dataLines.map((l) => `- ${l}`).join("\n")}` : "",
        missing.length > 0 ? `*Missing:* ${missing.join(", ")}` : "",
        numberedHeadlines.length > 0
          ? `**Headlines**\n${numberedHeadlines.map((h, i) => `- [${i + 1}] [${h.publisher}] ${h.title}`).join("\n")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      const output = writtenAnswer || fallbackText;
      const links = numberedHeadlines
        .filter((h) => h.url)
        .map((h) => ({ title: `${h.publisher}: ${h.title}`, url: h.url }));

      console.log(
        `[QI ANALYZE] route=ticker_causal ticker=${sym} sectorEtf=${sectorEtf} provider=${usedProvider} headlines=${numberedHeadlines.length} elapsed=${Date.now() - startedAt}ms`
      );
      return res.json({
        success: true,
        output,
        format: "markdown",
        links,
        headlines: numberedHeadlines.map((h) => ({
          title: h.title,
          source: h.publisher,
          url: h.url,
        })),
        resolvedTickers: [sym],
        provider: usedProvider,
        modelId: usedModelId,
        dataProviders: ["YAHOO", ...tickerNews.providersUsed.map((p) => p.toUpperCase())],
        grounded: numberedHeadlines.length > 0 || dataLines.length > 0,
        modelUsed: usedModelId,
        timestamp: new Date().toISOString(),
      });
    }
  }

  // 1b. DES and ANR screens: default to Yahoo Finance first (fast deterministic report)
  if (screen === "DES" || screen === "ANR") {
    try {
      const fallback = await runExistingApiFallback({
        command: cmdStr || ticker || "",
        screen,
        ticker,
        fredKey,
      });
      console.log(
        `[QI ANALYZE] route=${screen.toLowerCase()} provider=yahoo fallbacks=none breaker=${qiQuotaBreaker.getStatus()} elapsed=${Date.now() - startedAt}ms`
      );
      return res.json({
        success: true,
        output: fallback.output,
        format: "plain",
        links: fallback.links,
        headlines: (fallback as any).headlines || [],
        provider: "fallback",
        grounded: false,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error(`[${screen}] Yahoo Finance fallback failed:`, err);
    }
  }

  // Prompt configuration based on screen type
  let prompt = "";
  let systemInstruction = QI_SYSTEM_INSTRUCTION;

  // Inject live FRED US macro snapshot when FRED_API_KEY is available
  let fredContextSummary = "";
  // Deferred until after the DES/ANR and news early returns: those paths never use
  // the FRED macro snapshot, and a cold FRED cache can take ~15s to populate.
  if (fredKey) {
    try {
      const fredData = await fetchLiveFredEconomics(fredKey);
      const us = fredData.indicators.find((i: any) => i.country === "UNITED STATES");
      const ratesSummary = fredData.macroMetrics
        .filter((m: any) => m.value !== "N/A")
        .map((m: any) => `${m.label}: ${m.value} (${m.date})`)
        .join(", ");
      if (us || ratesSummary) {
        fredContextSummary = `\nLive FRED Macro Snapshot: US GDP Growth=${us?.gdpGrow || "N/A"}, US Unemployment=${us?.unemployment || "N/A"}, US CPI YoY=${us?.inflation || "N/A"}, Fed Target=${us?.rate || "N/A"}; ${ratesSummary}.`;
      }
    } catch {
      // ignore if FRED fails during AI call
    }
  }

  if (screen === "DES") {
    prompt = `Generate a standard Quorix-style DES (Description) page for ticker ${ticker || command}. Provide:
    1. A concise business description of 3-4 sentences.
    2. Primary executives and titles.
    3. Structural financial characteristics (e.g. Major business segments, growth outlook).
    Keep it extremely factual, professional, and compact.`;
  } else if (screen === "ANR") {
    prompt = `Analyze current analyst consensus recommendations for ${ticker || command}. Provide:
    1. A breakdown of BUY / HOLD / SELL recommendations.
    2. An estimated Consensus Price Target.
    3. 3 core bullish arguments and 3 core bearish risks.
    Format as plain text with absolute brevity. If presenting tabular columns (e.g. a Rating Breakdown), pad every cell strictly with ASCII spaces (no tabs, no markdown tables) so every data value aligns cleanly under its column header in a monospaced font.`;
  } else if (screen === "NEWS") {
    prompt = `Retrieve 4 recent factual financial news headlines for stock ticker/symbol ${ticker || command || 'Global Markets'}.
    For each headline, specify:
    - Time of release (in hh:mm UTC format)
    - Source (e.g. Bloomberg News, Reuters, WSJ, SEC Filing)
    - A 1-line headline summarizing the story
    - Market Sentiment (Positive, Negative, or Neutral)
    Only provide factual news that fits current market conditions. Use Google Search grounding for real-time headlines.`;
  } else {
    // General terminal prompt or conversation (ASK / HELP)
    const cmdTickersForCtx = extractTickersFromCommand(command || "", ticker);
    const includeMacroCtx = MACRO_QUERY_RE.test(command || "");
    const ctxSnippet =
      cmdTickersForCtx.length > 0 ? ` Current terminal context: ${JSON.stringify(context || {})}.` : "";
    prompt = `You are interpreting a QUORIX terminal command/query: "${command}".
    If it represents a stock analysis, analyze it in a highly sophisticated financial context.
    If it's a general question or financial theory request, give a precise tabular or list breakdown of the core mechanics.${ctxSnippet}${includeMacroCtx ? fredContextSummary : ""}`;
  }

  // 1c. Visual intent (price chart, fundamentals, clarify, unsupported) — no model call
  const visualIntent = classifyVisualIntent(cmdStr);
  console.log(
    `[QI INTENT] type=${visualIntent.kind === "none" ? "other" : visualIntent.kind} cards=${visualIntent.kind === "fundamentals" ? visualIntent.cardIds.join(",") : "none"} period=${visualIntent.kind === "fundamentals" ? visualIntent.periodType : visualIntent.kind === "price" ? visualIntent.period : "none"} rule=${visualIntent.rule}`
  );
  if (visualIntent.kind === "clarify" || visualIntent.kind === "unsupported") {
    const explicitVisTickers = extractTickersFromCommand(cmdStr, ticker);
    const { tickers: visTickers, unresolvedReference } = resolveQueryTickers(
      cmdStr,
      explicitVisTickers,
      Array.isArray(activeTickers) ? activeTickers : []
    );
    if (unresolvedReference || visTickers.length === 0) {
      return res.json({
        success: true,
        output: "Which company or ticker do you mean?",
        format: "plain",
        links: [],
        headlines: [],
        resolvedTickers: [],
        provider: "fallback",
        grounded: false,
        timestamp: new Date().toISOString(),
      });
    }
    const sym = visTickers[0];
    const msg =
      visualIntent.kind === "clarify"
        ? `Do you want the price chart or the ${visualIntent.metricLabel} chart for ${sym}?`
        : `I can chart ${sym}'s price, revenue & earnings, margins, cash flow, or financial health. Which one?`;
    return res.json({
      success: true,
      output: msg,
      format: "plain",
      links: [],
      resolvedTickers: [sym],
      provider: "fallback",
      grounded: false,
      timestamp: new Date().toISOString(),
    });
  }

  // Inline price chart query (no model call)
  // Deterministic unsupported HILO scope guard (sector rankings & stock lists)
  const unsupportedHiloScope = classifyUnsupportedHiloScope(cmdStr);
  if (unsupportedHiloScope) {
    const msg =
      unsupportedHiloScope === "sector_ranking"
        ? "ASK does not support HILO sector rankings yet."
        : "ASK does not support HILO stock lists yet.";
    return res.json({
      success: true,
      output: `${msg}\n\n[HILO](?cmd=HILO)`,
      format: "markdown",
      links: [],
      headlines: [],
      resolvedTickers: [],
      provider: "fallback",
      grounded: false,
      timestamp: new Date().toISOString(),
    });
  }

  // Deterministic single-stock HILO-style question guard (before market-wide HILO routing)
  if (isSingleStockHiloQuery(cmdStr)) {
    const subject = extractSingleStockHiloSubject(cmdStr) || cmdStr;
    const explicitSingle = await resolveTickersWithLowercaseSearch(subject, ticker);
    const { tickers: singleTickers } = resolveQueryTickers(
      subject,
      explicitSingle,
      Array.isArray(activeTickers) ? activeTickers : []
    );
    const nonTickerWords = /^(HIT|LOW|HIGH|NEW|AT|DID|HAS|IS|ARE|WAS|WERE|WEEK)$/i;
    const filteredSingle = singleTickers.filter((t) => !nonTickerWords.test(t));
    const filteredExplicit = explicitSingle.filter((t) => !nonTickerWords.test(t));
    const explicitUpper =
      /^[A-Z]{1,5}$/.test(subject) && !nonTickerWords.test(subject) ? subject : null;
    const targetSym = filteredSingle[0] || filteredExplicit[0] || explicitUpper || "<ticker>";
    const hasResolved = targetSym !== "<ticker>";
    return res.json({
      success: true,
      output: hasResolved
        ? `ASK cannot check an individual stock's HILO status yet; try [GP ${targetSym}](?cmd=GP%20${encodeURIComponent(targetSym)}).`
        : `ASK cannot check an individual stock's HILO status yet; try GP ${targetSym}.`,
      format: hasResolved ? "markdown" : "plain",
      links: [],
      headlines: [],
      resolvedTickers: hasResolved ? [targetSym] : [],
      provider: "fallback",
      grounded: false,
      timestamp: new Date().toISOString(),
    });
  }

  // Deterministic HILO market-breadth path (must run before chart/fundamentals/ticker-clarification handlers)
  const hiloAnswer = buildHiloDeterministicAnswer(cmdStr);
  if (hiloAnswer) {
    return res.json({
      success: true,
      output: hiloAnswer.output,
      format: "markdown",
      links: [
        {
          title: "HILO · 52-WEEK MARKET BREADTH",
          domain: hiloAnswer.date ? `As of ${hiloAnswer.date}` : "As of N/A",
        },
      ],
      headlines: [],
      resolvedTickers: [],
      provider: "fallback",
      grounded: true,
      dataProviders: [
        hiloAnswer.date
          ? `HILO market breadth (as of ${hiloAnswer.date})`
          : "HILO market breadth",
      ],
      timestamp: new Date().toISOString(),
    });
  }

  const chartQuery = parseChartQuery(cmdStr);
  if (chartQuery.isChart) {
    const explicitChartTickers = extractTickersFromCommand(cmdStr, ticker);
    const { tickers: chartTickers, unresolvedReference } = resolveQueryTickers(
      cmdStr,
      explicitChartTickers,
      Array.isArray(activeTickers) ? activeTickers : []
    );
    if (unresolvedReference || chartTickers.length === 0) {
      return res.json({
        success: true,
        output: "Which company or ticker do you mean?",
        format: "plain",
        links: [],
        headlines: [],
        resolvedTickers: [],
        provider: "fallback",
        grounded: false,
        timestamp: new Date().toISOString(),
      });
    }
    const targetSym = chartTickers[0];
    const rangeMap: Record<string, { range: string; interval: string }> = {
      "1D": { range: "1d", interval: "5m" },
      "1W": { range: "5d", interval: "15m" },
      "1M": { range: "1mo", interval: "1d" },
      "3M": { range: "3mo", interval: "1d" },
      "6M": { range: "6mo", interval: "1d" },
      "1Y": { range: "1y", interval: "1d" },
    };
    const { range, interval } = rangeMap[chartQuery.period] || rangeMap["1M"];
    try {
      const yUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(mapToYahooSymbol(targetSym))}?range=${range}&interval=${interval}`;
      const yRes = await fetch(yUrl, { headers: { "User-Agent": YAHOO_UA } });
      if (!yRes.ok) throw new Error(`HTTP ${yRes.status}`);
      const yData = await yRes.json();
      const result = yData?.chart?.result?.[0];
      const timestamps: number[] = Array.isArray(result?.timestamp) ? result.timestamp : [];
      const quote = result?.indicators?.quote?.[0] || {};
      const closes: Array<number | null> = Array.isArray(quote.close) ? quote.close : [];
      const highs: Array<number | null> = Array.isArray(quote.high) ? quote.high : [];
      const lows: Array<number | null> = Array.isArray(quote.low) ? quote.low : [];
      const series = timestamps
        .map((ts, i) => ({
          time: new Date(ts * 1000).toISOString(),
          close: closes[i],
          high: highs[i] ?? undefined,
          low: lows[i] ?? undefined,
        }))
        .filter((p): p is { time: string; close: number; high: number | undefined; low: number | undefined } => typeof p.close === "number");
      if (series.length < 2) throw new Error("Insufficient chart points");
      const first = series[0].close;
      const last = series[series.length - 1].close;
      const pct = ((last - first) / first) * 100;
      const periodHigh = Math.max(...series.map((p) => p.high ?? p.close));
      const periodLow = Math.min(...series.map((p) => p.low ?? p.close));
      const caption = `${targetSym} ${chartQuery.period}: $${first.toFixed(2)} -> $${last.toFixed(2)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%), High $${periodHigh.toFixed(2)}, Low $${periodLow.toFixed(2)}`;
      return res.json({
        success: true,
        output: caption,
        format: "plain",
        links: [{ title: `Yahoo Finance: ${targetSym}`, domain: "finance.yahoo.com", url: `https://finance.yahoo.com/quote/${encodeURIComponent(mapToYahooSymbol(targetSym))}` }],
        dataProviders: ["YAHOO"],
        resolvedTickers: [targetSym],
        payload: {
          type: "chart",
          ticker: targetSym,
          period: chartQuery.period,
          ...(chartQuery.periodNote ? { periodNote: chartQuery.periodNote } : {}),
          series,
          caption,
          source: "YAHOO",
        },
        provider: "fallback",
        grounded: false,
        timestamp: new Date().toISOString(),
      });
    } catch {
      return res.json({
        success: true,
        output: `Couldn't load price history for ${targetSym} right now. Try GP ${targetSym}.`,
        format: "plain",
        links: [],
        resolvedTickers: [targetSym],
        provider: "fallback",
        grounded: false,
        timestamp: new Date().toISOString(),
      });
    }
  }

  // 1d. Inline fundamentals query (no model call)
  // Skip FND widget for segment-revenue queries so ASK explicitly explains segment data is unavailable.
  const isSegmentQuery = /\b(segment|segments|business\s+unit|product\s+breakdown)\b/i.test(cmdStr);
  const fndQuery = isSegmentQuery ? { isFundamentals: false as const } : parseFundamentalsQuery(cmdStr);
  if (fndQuery.isFundamentals) {
    const explicitFndTickers = extractTickersFromCommand(cmdStr, ticker);
    const { tickers: fndTickers, unresolvedReference } = resolveQueryTickers(
      cmdStr,
      explicitFndTickers,
      Array.isArray(activeTickers) ? activeTickers : []
    );
    if (unresolvedReference || fndTickers.length === 0) {
      return res.json({
        success: true,
        output: "Which company or ticker do you mean?",
        format: "plain",
        links: [],
        headlines: [],
        resolvedTickers: [],
        provider: "fallback",
        grounded: false,
        timestamp: new Date().toISOString(),
      });
    }
    const targetSym = fndTickers[0];
    qiStatusTracker.emit(requestId, `FUNDAMENTALS · ${targetSym} · 3SPREAD`);
    const fndStarted = Date.now();
    const fnd = await loadQiFundamentals(targetSym, fndQuery.periodType, fndQuery.cards);
    console.log(
      `[QI FUNDAMENTALS] ticker=${targetSym} period=${fndQuery.periodType} cards=${fndQuery.cardIds.join(",")} source=3SPREAD path=fetchCompanyFundamentals ok=${fnd.ok}${fnd.ok ? ` periods=${fnd.payload.periods.length}` : ` reason="${(fnd as { ok: false; reason: string }).reason}"`} ms=${Date.now() - fndStarted}`
    );
    if (!fnd.ok) {
      return res.json({
        success: true,
        output: fnd.output,
        format: "plain",
        links: [],
        resolvedTickers: [targetSym],
        provider: "fallback",
        grounded: false,
        timestamp: new Date().toISOString(),
      });
    }
    return res.json({
      success: true,
      output: fnd.output,
      format: "plain",
      links: [{ title: `3spread financials: ${targetSym} (FND ${targetSym})`, domain: "3spread.com", url: "https://3spread.com" }],
      dataProviders: ["3SPREAD"],
      resolvedTickers: [targetSym],
      payload: fnd.payload,
      provider: "fallback",
      grounded: false,
      elapsedMs: Date.now() - fndStarted,
      timestamp: new Date().toISOString(),
    });
  }

  // 2. Data-first plan & Provider chain (Tier 1/2: data + model, grounding OFF; Tier 3: empty plan + grounding ON)
  let explicitTickers = await resolveTickersWithLowercaseSearch(cmdStr, ticker);
  const { tickers: cmdTickers, unresolvedReference } = resolveQueryTickers(
    cmdStr,
    explicitTickers,
    Array.isArray(activeTickers) ? activeTickers : []
  );
  if (unresolvedReference) {
    return res.json({
      success: true,
      output: "Which company or ticker do you mean?",
      format: "plain",
      links: [],
      headlines: [],
      resolvedTickers: [],
      provider: "fallback",
      grounded: false,
      timestamp: new Date().toISOString(),
    });
  }
  const effectiveCmd =
    explicitTickers.length === 0 && cmdTickers.length > 0
      ? `${cmdStr} ${cmdTickers.join(" ")}`
      : cmdStr;
  if (isSemiconductorMoversQuery(cmdStr)) {
    qiStatusTracker.emit(requestId, "RETRIEVING SEMICONDUCTOR QUOTES");
    const quoteResults = await Promise.all(
      SEMICONDUCTOR_UNIVERSE.map(async (sym): Promise<SectorMoverQuote | null> => {
        try {
          const chart = await fetchYahooChartSnapshot(sym);
          if (!chart || typeof chart.price !== "number" || !Number.isFinite(chart.price)) return null;
          const prevClose = typeof chart.prevClose === "number" && Number.isFinite(chart.prevClose) ? chart.prevClose : null;
          const change = prevClose !== null ? chart.price - prevClose : 0;
          const changePct = prevClose !== null && prevClose > 0 ? ((chart.price - prevClose) / prevClose) * 100 : 0;
          return {
            ticker: sym,
            price: chart.price,
            previousClose: prevClose,
            open: typeof (chart as { open?: number }).open === "number" ? (chart as { open?: number }).open : null,
            change,
            changePct,
            volume: typeof (chart as { volume?: number }).volume === "number" ? (chart as { volume?: number }).volume : null,
          };
        } catch {
          return null;
        }
      })
    );
    const validQuotes = quoteResults.filter((q): q is SectorMoverQuote => q !== null);
    const output = buildSectorMoversMarkdown(validQuotes, 5);
    return res.json({
      success: true,
      output,
      format: "markdown",
      links: [
        {
          title: "Yahoo Finance Quotes",
          publisher: "Yahoo Finance",
          domain: "finance.yahoo.com",
          url: "https://finance.yahoo.com",
        },
      ],
      headlines: [],
      provider: "data",
      dataProviders: ["YAHOO"],
      resolvedTickers: [],
      grounded: true,
      elapsedMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    });
  }
  const dataPlan = buildQiDataPlan(effectiveCmd, cmdTickers, screen);
  if (dataPlan.length > 0) {
    qiStatusTracker.emit(requestId, "IDENTIFYING REQUEST SCOPE");
    const planLabelMap: Record<string, string> = {
      overview: "CREATING OVERVIEW",
      quote: "RETRIEVING QUOTE",
      earnings: "RETRIEVING EARNINGS",
      analyst: "RETRIEVING ANALYST ESTIMATES",
      institutional: "RETRIEVING INSTITUTIONAL HOLDINGS",
      macro: "RETRIEVING MACROECONOMIC DATA",
      news: "RETRIEVING MARKET NEWS",
    };
    for (const toolId of dataPlan) {
      qiStatusTracker.emit(requestId, planLabelMap[toolId] || `RETRIEVING ${toolId.toUpperCase()}`);
    }
  }
  const hasTickerOrDataIntent = dataPlan.length > 0;

  // Inline ANALYST CONSENSUS block for ASK (QI) queries (skip for why/how/explain follow-ups)
  const isExplainFollowUp = /\b(why|how|explain)\b/i.test(cmdStr);
  if (isAnalystQuery(cmdStr, cmdTickers) && cmdTickers.length === 0 && screen !== "ANR") {
    return res.json({
      success: true,
      output: [
        `Which stock's analyst ratings would you like to see?`,
        `Try an example:`,
        `  • "aapl analyst ratings"`,
        `  • "MU consensus"`,
        `  • "should I buy NVDA"`,
      ].join("\n"),
      format: "plain",
      links: [],
      headlines: [],
      resolvedTickers: [],
      provider: "fallback",
      grounded: false,
      timestamp: new Date().toISOString(),
    });
  }
  if (isAnalystQuery(cmdStr, cmdTickers) && cmdTickers.length > 0 && screen !== "ANR" && !isExplainFollowUp) {
    try {
      const targetSyms = cmdTickers.slice(0, 3);
      const isBuyAdviceQuery = BUY_ADVICE_QUERY_RE.test(cmdStr);
      const settled = await Promise.all(
        targetSyms.map(async (sym) => {
          const [summary, chart] = await Promise.all([
            fetchYahooQuoteSummary(sym),
            fetchYahooChartSnapshot(sym),
          ]);
          return buildQiAnalystBlockItem({ ticker: sym, summary, chart, isBuyAdviceQuery });
        })
      );
      const items = settled.filter((x): x is NonNullable<typeof x> => x !== null);
      if (items.length > 0) {
        const links = items.flatMap((i) =>
          i.sources.map((s) => ({ title: s.title, url: s.url }))
        );
        return res.json({
          success: true,
          output: items.map((i) => i.summaryLine).join("\n"),
          format: "plain",
          links,
          headlines: [],
          payload: { type: "analyst", items },
          resolvedTickers: cmdTickers,
          provider: "yahoo",
          grounded: true,
          dataProviders: ["YAHOO"],
          timestamp: new Date().toISOString(),
        });
      }
    } catch {
      // Fall back to text/LLM path on data failure
    }
  }
  const wantGrounding = dataPlan.length === 0 || screen === "ANR" || screen === "DES";

  const dataProviders: string[] = [];
  if (dataPlan.includes("macro") || (MACRO_QUERY_RE.test(cmdStr) && fredContextSummary)) {
    dataProviders.push("FRED");
  }
  if (
    dataPlan.includes("quote") ||
    dataPlan.includes("overview") ||
    dataPlan.includes("earnings") ||
    dataPlan.includes("analyst")
  ) {
    dataProviders.push("YAHOO");
  }

  let localPrompt = `User query: "${cmdStr}"${cmdTickers.length > 0 ? `\nCurrent terminal context: ${JSON.stringify(context || {})}` : ""}`;
  let geminiDataPrompt = prompt;
  let localSources: Array<{ title: string; publisher: string; domain: string; url: string }> = [];

  const needsLocalContext =
    hasTickerOrDataIntent &&
    screen !== "DES" &&
    screen !== "ANR";

  let inlineOverview: ReturnType<typeof buildQiTickerOverviewData> = null;
  if (needsLocalContext) {
    qiStatusTracker.emit(requestId, "RETRIEVING FINANCIAL DATA");
    try {
      const isBreadthQuery = classifyMarketBreadthQuery(cmdStr || "").isBreadthQuery;
      if ((cmdTickers.length > 0 && !dataPlan.includes("macro")) || isBreadthQuery) {
        const askCtx = await buildAskFinancialContext({
          command: cmdStr || ticker || "",
          tickers: cmdTickers,
          fetchers: {
            fetchYahooQuoteSummary,
            fetchYahooChartSnapshot,
            fetchYahooSearch,
          },
        });
        if (askCtx.contexts.length === 1 && askCtx.scope === "broad") {
          inlineOverview = buildQiTickerOverviewData(askCtx.contexts[0]);
        }
        if (askCtx.providersCalled.length > 0) {
          for (const p of askCtx.providersCalled) {
            if (!dataProviders.includes(p)) dataProviders.push(p);
          }
        }
        if (askCtx.promptBlock) {
          const asOfDate = new Date().toLocaleDateString("en-CA");
          const isFocusedFundamentals = askCtx.scope === "focused_fundamentals";
          const focusedRules = isFocusedFundamentals
            ? `\n\nFOCUSED FUNDAMENTALS ANSWER RULES:\n- Directly analyze and answer the user's exact question (interpreting trends, drivers, and key takeaways) using only the provided QUORIX financial data.\n- Do NOT dump unrelated metrics (e.g., Debt, Cash, P/E, Dividend Yield, or Analyst Consensus) unless the user specifically asked about them.\n- Do NOT output generic overview template sections ("Summary", "Key Financial Highlights", "Latest Quarterly", "TTM / MRQ Snapshot", "Market Metrics").\n- If the user asks about a trend and the provided data only contains a single snapshot without multi-period history, clearly state which periods are available and do NOT fabricate historical numbers.`
            : "";
          const analystRules =
            !isFocusedFundamentals && dataPlan.includes("analyst")
              ? cmdTickers.length === 1
                ? `\n\nANALYST ANSWER RULES:\n- The ANR visual cards above your response already display the consensus rating (BUY/HOLD/SELL), mean rating score, analyst count, and rating distribution.\n- Do NOT repeat the consensus rating, mean score, analyst count, or rating breakdown in your prose.\n- Do NOT include standalone "Consensus Rating" or "Analyst Breakdown" sections, and omit any duplicate "Consensus Rating" entry from "Analyst Consensus".\n- DO preserve the Mean Price Target and any associated upside/downside calculation, plus Key Financial Highlights, TTM Snapshot, Market Metrics, and company commentary.\n- If the user asks whether to buy or sell ("should i buy", "is X a buy"), include a one-line note that this is analyst consensus, not personal investment advice.`
                : `\n\nANALYST ANSWER RULES:\n- The side-by-side ANR visual cards above your response already display each ticker's consensus rating, mean score, analyst count, rating breakdown, and price target.\n- Do NOT repeat raw "Computed Consensus Rating", rating breakdown counts, or "Yahoo Consensus" summary paragraphs in your prose.\n- Focus directly on the side-by-side comparison tables and key analytical takeaways.\n- If the user asks whether to buy or sell ("should i buy", "is X a buy"), include a one-line note that this is analyst consensus, not personal investment advice.`
              : "";
          const dataSection = `\n\nProvided QUORIX financial data (as of ${asOfDate}; authoritative source — do not override with pretrained figures):\n${askCtx.promptBlock.slice(0, 5500)}${focusedRules}${analystRules}`;
          localPrompt += dataSection;
          geminiDataPrompt += dataSection;
        }
        if (askCtx.sources.length > 0) {
          localSources = askCtx.sources;
          const sourcesSection =
            "\n\nNumbered sources (cite as [n] when referencing):\n" +
            localSources.map((s, idx) => `[${idx + 1}] ${s.publisher}`).join("\n");
          localPrompt += sourcesSection;
          geminiDataPrompt += sourcesSection;
        }
        console.log(
          `[ASK CONTEXT] tickers=${cmdTickers.join(",")} scope=${askCtx.scope} providers=${askCtx.providersCalled.join(",") || "cache"} apiCalls=${askCtx.apiCallsConsumed}`
        );
      } else {
        const ctxData = await runExistingApiFallback({
          command: cmdStr || ticker || "",
          screen,
          ticker,
          fredKey,
        });
        if (ctxData?.output) {
          const asOfDate = new Date().toISOString().slice(0, 10);
          const relabeledOutput = ctxData.output
            .replace(/Fed Target:/gi, "Fed funds target rate (upper bound):")
            .replace(/CPI YoY:/gi, "CPI inflation, year over year:");
          localPrompt += `\n\nProvided terminal data (as of ${asOfDate}; use only these facts):\n${relabeledOutput.slice(0, 3500)}`;
        }
        if (Array.isArray(ctxData?.links) && ctxData.links.length > 0) {
          const FRED_SERIES_MAP: Array<[RegExp, string, string]> = [
            [/\bCPI\b/i, "CPIAUCSL", "FRED CPIAUCSL"],
            [/\b10Y\b|\b10-Year\b/i, "DGS10", "FRED DGS10"],
            [/\b2Y\b|\b2-Year\b/i, "DGS2", "FRED DGS2"],
            [/\b10Y-2Y\b|\bT10Y2Y\b/i, "T10Y2Y", "FRED T10Y2Y"],
            [/\bFed\s*Target\b/i, "DFEDTARU", "FRED DFEDTARU"],
            [/\bFed\s*Funds\b|\bEffective\b/i, "FEDFUNDS", "FRED FEDFUNDS"],
            [/\bMortgage\b/i, "MORTGAGE30US", "FRED MORTGAGE30US"],
            [/\bGDP\b/i, "GDP", "FRED GDP"],
            [/\bUnemployment\b/i, "UNRATE", "FRED UNRATE"],
          ];
          const expandedLinks: Array<{ title: string; url: string }> = [];
          for (const l of ctxData.links) {
            if (l.url === "https://fred.stlouisfed.org/" || l.url === "https://fred.stlouisfed.org") {
              const matched = FRED_SERIES_MAP.filter(([re]) => re.test(cmdStr) || re.test(ctxData.output || ""));
              if (matched.length > 0) {
                for (const [, seriesId, label] of matched) {
                  expandedLinks.push({
                    title: label,
                    url: `https://fred.stlouisfed.org/series/${seriesId}`,
                  });
                }
                continue;
              }
            }
            expandedLinks.push(l);
          }
          localSources = expandedLinks.slice(0, 8).map((l) => {
            const { publisher, domain } = derivePublisherAndDomain(l.url, l.title);
            return { title: l.title || publisher, publisher: l.title || publisher, domain, url: l.url };
          });
          localPrompt +=
            "\n\nNumbered sources (cite as [n] when referencing):\n" +
            localSources.map((s, idx) => `[${idx + 1}] ${s.publisher}`).join("\n");
        }
      }
    } catch {
      // ignore context pre-fetch errors
    }
  }

  if (wantGrounding && eff.mode !== "local" && eff.mode !== "none" && eff.grounding !== "off" && !qiQuotaBreaker.isGroundingOpen(eff.geminiModel)) {
    qiStatusTracker.emit(requestId, "SEARCHING THE WEB");
  } else if (eff.mode === "local") {
    qiStatusTracker.emit(requestId, dataPlan.length > 0 ? "ANALYZING FINANCIAL DATA" : "GENERATING ANALYSIS");
  } else if (eff.mode !== "none") {
    qiStatusTracker.emit(requestId, dataPlan.length > 0 ? "ANALYZING FINANCIAL DATA" : "GENERATING ANALYSIS");
  }
  let { result: chainRes, limitReached, geminiUnavailable, localError } = await runQiProviderChain({
    providers: {
      gemini: ai ? createGeminiProvider(ai) : undefined,
      local: screen === "DES" || screen === "ANR" ? undefined : createLocalProvider(),
    },
    breaker: qiQuotaBreaker,
    providerOverride: eff.mode === "auto" ? undefined : eff.mode,
    providerOrder: eff.order,
    groundingSetting: eff.grounding,
    geminiModel: eff.geminiModel,
    localModel: eff.localModel,
    wantGrounding,
    geminiSystem: systemInstruction,
    localSystem: LOCAL_SYSTEM_INSTRUCTION,
    geminiPrompt: geminiDataPrompt,
    localPrompt,
    history: Array.isArray(history) ? history.slice(-6) : undefined,
    localSources,
  });

  // Open-question ladder fallback when grounding was unavailable/failed:
  // (b) try Yahoo news retrieval as numbered sources, else (c) model knowledge without grounding
  if (!chainRes && dataPlan.length === 0 && eff.mode !== "none") {
    let openNewsSources: Array<{ title: string; publisher: string; domain: string; url: string }> = [];
    let openPrompt = prompt;
    try {
      const newsRes = await fetchYahooSearch(cmdStr, 0, 5);
      if (Array.isArray(newsRes?.news) && newsRes.news.length > 0) {
        openNewsSources = newsRes.news
          .filter((n: any) => n?.link)
          .slice(0, 5)
          .map((n: any) => {
            const { publisher, domain } = derivePublisherAndDomain(n.link, n.publisher);
            return { title: n.title || publisher, publisher, domain, url: n.link };
          });
        if (openNewsSources.length > 0) {
          openPrompt =
            `Answer "${cmdStr}" using ONLY these retrieved headlines (cite as [n]; say plainly what they do not cover):\n` +
            openNewsSources.map((s, idx) => `[${idx + 1}] ${s.publisher}: ${s.title}`).join("\n");
        }
      }
    } catch {
      // ignore news retrieval errors
    }

    const ladderRes = await runQiProviderChain({
      providers: {
        gemini: ai ? createGeminiProvider(ai) : undefined,
        local: createLocalProvider(),
      },
      breaker: qiQuotaBreaker,
      providerOverride: eff.mode === "auto" ? undefined : eff.mode,
      providerOrder: eff.order,
      groundingSetting: "off",
      geminiModel: eff.geminiModel,
      localModel: eff.localModel,
      wantGrounding: false,
      geminiSystem: systemInstruction,
      localSystem: LOCAL_SYSTEM_INSTRUCTION,
      geminiPrompt: openPrompt,
      localPrompt: openPrompt,
      localSources: openNewsSources,
    });
    console.log(
      `[QI LADDER] step=open-ungrounded provider=${ladderRes.result?.providerId || "none"} result=${ladderRes.result ? "ok" : "failed"}`
    );
    if (ladderRes.result) {
      chainRes = {
        ...ladderRes.result,
        sources: openNewsSources.length > 0 ? openNewsSources : ladderRes.result.sources,
        grounded: openNewsSources.length > 0,
      };
      limitReached = ladderRes.limitReached;
      geminiUnavailable = ladderRes.geminiUnavailable;
    }
  }

  if (chainRes) {
    // Numeric grounding check on Tier 1/2 (data-first) answers when data context was actually provided
    let dataGrounded = false;
    if (needsLocalContext && dataPlan.length > 0 && localPrompt) {
      qiStatusTracker.emit(requestId, "VERIFYING NUMBERS");
      let numCheck = checkNumericGrounding(chainRes.text, localPrompt);
      if (numCheck.ok) {
        dataGrounded = true;
      } else if (numCheck.unsupported.length > 0) {
        const retryPrompt = `${localPrompt}\n\nCORRECTION REQUIRED: Your previous draft contained unsupported financial numbers (${numCheck.unsupported.join(", ")}). Regenerate your answer using ONLY the supplied QUORIX financial data above.`;
        const retryRes = await runQiProviderChain({
          providers: {
            gemini: ai ? createGeminiProvider(ai) : undefined,
            local: screen === "DES" || screen === "ANR" ? undefined : createLocalProvider(),
          },
          breaker: qiQuotaBreaker,
          providerOverride: eff.mode === "auto" ? undefined : eff.mode,
          providerOrder: eff.order,
          groundingSetting: "off",
          geminiModel: eff.geminiModel,
          localModel: eff.localModel,
          wantGrounding: false,
          geminiSystem: systemInstruction,
          localSystem: LOCAL_SYSTEM_INSTRUCTION,
          geminiPrompt: retryPrompt,
          localPrompt: retryPrompt,
          localSources,
        });
        if (retryRes.result) {
          const retryCheck = checkNumericGrounding(retryRes.result.text, localPrompt);
          if (retryCheck.ok) {
            chainRes = retryRes.result;
            numCheck = retryCheck;
            dataGrounded = true;
          }
        }
      }
      if (!numCheck.ok) {
        console.log(
          `[QI ANALYZE] route=data-fallback-grounding reason=numeric-check-failed (${numCheck.grounded}/${numCheck.total} < ${numCheck.threshold}) plan=${dataPlan.join(",")} provider=fallback model=${chainRes.modelId || "unknown"} tier=0 elapsed=${Date.now() - startedAt}ms`
        );
        const fallback = await runExistingApiFallback({
          command: cmdStr || ticker || "",
          screen,
          ticker,
          fredKey,
        });
        return res.json({
          success: true,
          output: fallback.output,
          format: "plain",
          links: fallback.links,
          headlines: (fallback as any).headlines || [],
          provider: "fallback",
          grounded: Boolean(fallback?.output && dataProviders.length > 0),
          limitReached,
          geminiUnavailable,
          timestamp: new Date().toISOString(),
        });
      }
    }

    let inlineAnalyst: { type: "analyst"; items: NonNullable<ReturnType<typeof buildQiAnalystBlockItem>>[] } | undefined;
    if (dataPlan.includes("analyst") && cmdTickers.length >= 1) {
      try {
        const isBuyAdviceQuery = BUY_ADVICE_QUERY_RE.test(cmdStr);
        const items = (
          await Promise.all(
            cmdTickers.slice(0, 3).map(async (rawSym) => {
              const sym = rawSym.toUpperCase();
              const [summary, chart] = await Promise.all([
                fetchYahooQuoteSummary(sym),
                fetchYahooChartSnapshot(sym),
              ]);
              return buildQiAnalystBlockItem({
                ticker: sym,
                summary,
                chart,
                isBuyAdviceQuery,
              });
            })
          )
        ).filter((item): item is NonNullable<ReturnType<typeof buildQiAnalystBlockItem>> => Boolean(item));
        if (items.length > 0) {
          inlineAnalyst = { type: "analyst", items };
        }
      } catch {
        // Leave inlineAnalyst undefined if Yahoo data is unavailable
      }
    }

    const tier = dataPlan.length > 0 ? (chainRes.providerId === "gemini" ? 1 : 2) : 3;
    console.log(
      `[QI ANALYZE] route=ai plan=${dataPlan.join(",") || "none"} provider=${chainRes.providerId} model=${chainRes.modelId || "unknown"} tier=${tier} fallbacks=${limitReached ? "gemini-limit" : "none"} breaker=${qiQuotaBreaker.getStatus()} elapsed=${Date.now() - startedAt}ms`
    );
    return res.json({
      success: true,
      output: stripTrailingSourceLines(chainRes.text),
      format: "markdown",
      links: chainRes.sources.length > 0 ? chainRes.sources : localSources,
      headlines: [],
      ...(inlineAnalyst ? { analyst: inlineAnalyst } : {}),
      ...(inlineAnalyst && inlineOverview ? { overview: inlineOverview } : {}),
      provider: chainRes.providerId,
      modelId: chainRes.modelId,
      dataProviders,
      resolvedTickers: cmdTickers,
      grounded: Boolean(chainRes.grounded || dataGrounded),
      groundingType: chainRes.grounded ? "web" : dataGrounded ? "data" : "none",
      limitReached,
      geminiUnavailable,
      elapsedMs: Date.now() - startedAt,
      completedAt: Date.now(),
      traceSteps: qiStatusTracker.get(requestId)?.steps || [],
      ...(limitReached ? { fallbackReason: "GEMINI LIMIT REACHED" } : geminiUnavailable ? { fallbackReason: "GEMINI UNAVAILABLE" } : {}),
      modelUsed: chainRes.modelId || (chainRes.providerId === "gemini" ? eff.geminiModel : "local-llm"),
      timestamp: new Date().toISOString(),
    });
  }

  // 3. Deterministic fallback (only for data-intent queries; short message otherwise)
  if (!hasTickerOrDataIntent) {
    let outputMsg: string;
    let reason: string;
    if (eff.mode === "none") {
      reason = "mode=none";
      outputMsg = "AI answers are turned off. Use the MODEL switcher in the header to enable Gemini or Local.";
    } else {
      const tried: string[] = [];
      if (eff.mode === "auto" || eff.mode === "gemini") {
        tried.push(`Gemini (${ai ? qiQuotaBreaker.getStatus() : "not configured"})`);
      }
      if (eff.mode === "auto" || eff.mode === "local") {
        tried.push(`Local (${localError || "unavailable"})`);
      }
      reason = tried.join("; ");
      outputMsg = `No AI model is available right now (tried: ${reason}). Try a command such as DES NVDA or check your provider settings.`;
    }
    console.log(
      `[QI ANALYZE] route=catchall provider=fallback fallbacks=${reason} breaker=${qiQuotaBreaker.getStatus()} elapsed=${Date.now() - startedAt}ms`
    );
    return res.json({
      success: true,
      output: outputMsg,
      format: "plain",
      links: [],
      headlines: [],
      provider: "fallback",
      grounded: false,
      limitReached,
      geminiUnavailable,
      noModelAvailable: true,
      timestamp: new Date().toISOString(),
    });
  }

  // Fallback to existing live APIs (Yahoo Finance fundamentals/charts/search, FRED macro, Polymarket)
  try {
    const fallback = await runExistingApiFallback({
      command: command || ticker || "",
      screen,
      ticker,
      fredKey,
    });
    console.log(
      `[QI ANALYZE] route=data-fallback provider=fallback fallbacks=${limitReached ? "gemini-limit" : geminiUnavailable ? "gemini-unavailable" : "none"} outcome=${qiQuotaBreaker.getLastOutcome()} breaker=${qiQuotaBreaker.getStatus()} elapsed=${Date.now() - startedAt}ms`
    );
    return res.json({
      success: true,
      output: fallback.output,
      format: "plain",
      links: fallback.links,
      headlines: (fallback as any).headlines || [],
      provider: "fallback",
      grounded: false,
      limitReached,
      geminiUnavailable,
      modelUsed: "existing-apis-fallback",
      timestamp: new Date().toISOString(),
    });
  } catch (fallbackErr: any) {
    return res.json({
      success: false,
      output: `LIVE ANALYSIS UNAVAILABLE: ${fallbackErr?.message || "Failed to fetch fallback market data."}`,
      links: [],
      modelUsed: "unavailable",
      timestamp: new Date().toISOString(),
    });
  }
});

// Simple in-memory cache for Alpha Vantage quotes to protect against rate-limiting
const quoteCache: Record<string, { timestamp: number; quote: any }> = {};
const CACHE_TTL_MS = 60000; // Cache for 60 seconds (1 minute)

function getETDetails(date: Date = new Date()) {
  try {
    const etString = date.toLocaleString("en-US", { timeZone: "America/New_York" });
    const etDate = new Date(etString);
    
    const day = etDate.getDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
    const hours = etDate.getHours();
    const minutes = etDate.getMinutes();
    const totalMinutes = hours * 60 + minutes;

    const isWeekend = day === 0 || day === 6;
    const isCoreHours = !isWeekend && (totalMinutes >= 9 * 60 + 30) && (totalMinutes < 16 * 60);
    const isPreMarket = !isWeekend && (totalMinutes >= 4 * 60) && (totalMinutes < 9 * 60 + 30);
    const isAfterHours = !isWeekend && (totalMinutes >= 16 * 60) && (totalMinutes < 20 * 60);

    return {
      isWeekend,
      isCoreHours,
      isPreMarket,
      isAfterHours,
      hours,
      minutes,
      day,
      totalMinutes,
      timeStr: etDate.toLocaleTimeString("en-US", { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    };
  } catch (err) {
    const day = date.getDay();
    const hours = date.getHours();
    const minutes = date.getMinutes();
    const totalMinutes = hours * 60 + minutes;
    const isWeekend = day === 0 || day === 6;
    const isCoreHours = !isWeekend && (totalMinutes >= 9 * 60 + 30) && (totalMinutes < 16 * 60);
    const isPreMarket = !isWeekend && (totalMinutes >= 4 * 60) && (totalMinutes < 9 * 60 + 30);
    const isAfterHours = !isWeekend && (totalMinutes >= 16 * 60) && (totalMinutes < 20 * 60);
    return {
      isWeekend,
      isCoreHours,
      isPreMarket,
      isAfterHours,
      hours,
      minutes,
      day,
      totalMinutes,
      timeStr: date.toLocaleTimeString()
    };
  }
}

function adjustQuoteForTradingHours(quoteObj: any) {
  const cloned = { ...quoteObj };
  const et = getETDetails();
  const cacheKey = cloned.symbol.toUpperCase();
  const basePrice = cloned.price;
  
  let isPreMarket = false;
  let isAfterHours = false;
  let isCoreHours = et.isCoreHours;
  
  let preMarketPrice: number | null = null;
  let afterHoursPrice: number | null = null;
  let extHoursPrice: number | null = null;
  let extHoursChange: number | null = null;
  let extHoursChangePercent: number | null = null;
  let extHoursSession: 'PRE' | 'POST' | null = null;

  const decimals = cacheKey === 'TNX' ? 3 : 2;
  const candidateExt =
    typeof cloned.fulldayPriceYF === 'number' && cloned.fulldayPriceYF > 0
      ? cloned.fulldayPriceYF
      : et.isPreMarket && typeof cloned.preMarketPriceYF === 'number' && cloned.preMarketPriceYF > 0
      ? cloned.preMarketPriceYF
      : et.isAfterHours && typeof cloned.postMarketPriceYF === 'number' && cloned.postMarketPriceYF > 0
      ? cloned.postMarketPriceYF
      : null;

  const supportsPrePost = Boolean(cloned.hasPrePostMarketData || cloned.preMarketPriceYF || cloned.postMarketPriceYF);

  if (cloned.isRealYF && supportsPrePost && !et.isCoreHours && typeof candidateExt === 'number' && candidateExt > 0) {
    if (et.isPreMarket) {
      isPreMarket = true;
      preMarketPrice = parseFloat(candidateExt.toFixed(decimals));
      extHoursPrice = preMarketPrice;
      extHoursSession = 'PRE';
    } else if (et.isAfterHours) {
      isAfterHours = true;
      afterHoursPrice = parseFloat(candidateExt.toFixed(decimals));
      extHoursPrice = afterHoursPrice;
      extHoursSession = 'POST';
    } else if (Math.abs(candidateExt - basePrice) > 0.0001) {
      // Overnight / post-close outside 4:00-8:00 PM ET window: retain last post-market quote
      afterHoursPrice = parseFloat(candidateExt.toFixed(decimals));
      extHoursPrice = afterHoursPrice;
      extHoursSession = 'POST';
    }

    if (typeof extHoursPrice === 'number' && basePrice > 0) {
      extHoursChange = parseFloat((extHoursPrice - basePrice).toFixed(decimals));
      extHoursChangePercent = parseFloat(((extHoursChange / basePrice) * 100).toFixed(2));
    }
  }

  return {
    ...cloned,
    isPreMarket,
    isAfterHours,
    isCoreHours,
    preMarketPrice,
    afterHoursPrice,
    extHoursPrice,
    extHoursChange,
    extHoursChangePercent,
    extHoursSession,
    originalPrice: basePrice
  };
}

function mapToYahooSymbol(cacheKey: string): string {
  const key = cacheKey.toUpperCase().trim();
  if (key === 'SPX') return '^GSPC';
  if (key === 'DJI') return '^DJI';
  if (key === 'IXIC') return '^IXIC';
  if (key === 'VIX') return '^VIX';
  if (key === 'RUT') return '^RUT';
  if (key === 'GC') return 'GC=F';
  if (key === 'CL') return 'CL=F';
  if (key === 'BZ') return 'BZ=F';
  if (key === 'TNX') return '^TNX';
  if (key === 'BTC') return 'BTC-USD';
  if (key === 'ETH') return 'ETH-USD';
  if (key === 'SOL') return 'SOL-USD';
  if (key === 'DXY') return 'DX-Y.NYB';
  // Convert US class-share dot notation (e.g., BRK.B -> BRK-B, BF.B -> BF-B)
  if (/^[A-Z0-9]+\.[A-Z]$/.test(key)) return key.replace('.', '-');
  return key;
}

function formatYahooTimestamp(tsSeconds: number, interval: string): string {
  const date = new Date(tsSeconds * 1000);
  if (interval === '5m') {
    return date.toLocaleTimeString('en-US', {
      timeZone: 'America/New_York',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit'
    });
  }
  if (['15m', '30m', '1h'].includes(interval)) {
    const md = date.toLocaleDateString('en-US', {
      timeZone: 'America/New_York',
      month: 'numeric',
      day: 'numeric'
    });
    const hm = date.toLocaleTimeString('en-US', {
      timeZone: 'America/New_York',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit'
    });
    return `${md} ${hm}`;
  }
  if (interval === '1M') {
    return date.toLocaleDateString('en-US', {
      timeZone: 'America/New_York',
      month: 'short',
      year: 'numeric'
    });
  }
  return date.toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric'
  });
}

export function extractYahooBars(
  result: any,
  interval: string,
  maxBarsOrOpts:
    | number
    | {
        maxBars?: number;
        windowSeconds?: number;
        todayOnly?: boolean;
        evenlySample?: boolean;
        preserveAll?: boolean;
        supplementalBars?: any[];
      } = 24
) {
  const opts =
    typeof maxBarsOrOpts === 'number'
      ? { maxBars: maxBarsOrOpts, evenlySample: false, todayOnly: false, preserveAll: false }
      : { maxBars: 36, evenlySample: false, todayOnly: false, preserveAll: false, ...maxBarsOrOpts };

  const timestamps: number[] = Array.isArray(result?.timestamp) ? result.timestamp : [];
  const quote = result?.indicators?.quote?.[0] || {};
  const opens: any[] = Array.isArray(quote.open) ? quote.open : [];
  const highs: any[] = Array.isArray(quote.high) ? quote.high : [];
  const lows: any[] = Array.isArray(quote.low) ? quote.low : [];
  const closes: any[] = Array.isArray(quote.close) ? quote.close : [];
  const volumes: any[] = Array.isArray(quote.volume) ? quote.volume : [];

  // Detect whether timestamps span multiple calendar years (for unambiguous HP timestamps)
  let includeYearInHourly = false;
  if (opts.preserveAll && timestamps.length > 1) {
    const firstYear = new Date(timestamps[0] * 1000).toLocaleDateString('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
    });
    const lastYear = new Date(timestamps[timestamps.length - 1] * 1000).toLocaleDateString('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
    });
    includeYearInHourly = firstYear !== lastYear;
  }

  const byTimestamp = new Map<
    number,
    {
      date: string;
      timestamp: number;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
      isMarketCloseSnapshot?: boolean;
      [key: string]: any;
    }
  >();

  for (let i = 0; i < timestamps.length; i++) {
    const ts = timestamps[i];
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    if (
      typeof ts === 'number' &&
      typeof o === 'number' &&
      typeof h === 'number' &&
      typeof l === 'number' &&
      typeof c === 'number' &&
      Number.isFinite(ts) &&
      Number.isFinite(o) &&
      Number.isFinite(h) &&
      Number.isFinite(l) &&
      Number.isFinite(c)
    ) {
      const formattedDate = opts.preserveAll
        ? formatHistoricalHourlyTimestamp(ts, includeYearInHourly)
        : formatYahooTimestamp(ts, interval);
      const bar = {
        date: formattedDate,
        timestamp: ts,
        open: parseFloat(o.toFixed(3)),
        high: parseFloat(h.toFixed(3)),
        low: parseFloat(l.toFixed(3)),
        close: parseFloat(c.toFixed(3)),
        volume: typeof volumes[i] === 'number' && Number.isFinite(volumes[i]) ? volumes[i] : 0,
        isMarketCloseSnapshot: false,
      };
      bar.isMarketCloseSnapshot = isClosingPriceSnapshotBar(bar);

      const existing = byTimestamp.get(ts);
      if (!existing || bar.volume > existing.volume) {
        byTimestamp.set(ts, bar);
      }
    }
  }

  let bars = Array.from(byTimestamp.values());

  const tz = result?.meta?.exchangeTimezoneName || 'America/New_York';

  // Merge supplemental reconstructed bars (if provided) before computing technical indicators
  if (Array.isArray(opts.supplementalBars) && opts.supplementalBars.length > 0) {
    const { bars: mergedBars } = mergeDailyBarsWithReconstructed(bars, opts.supplementalBars, tz);
    bars = mergedBars;
  }

  // Sort strictly chronologically (oldest first)
  bars.sort((a, b) => a.timestamp - b.timestamp);

  // Compute all technical studies over full continuous warmup series BEFORE window slicing
  if (bars.length > 0 && !opts.preserveAll) {
    enrichBarsWithStudies(bars, tz);
  }

  if (bars.length > 0 && !opts.preserveAll) {
    const marketAnchorTs = resolveHistoricalWindowAnchorTimestamp(result, Math.floor(Date.now() / 1000));
    const effectiveAnchorTs =
      typeof marketAnchorTs === 'number' && Number.isFinite(marketAnchorTs) && marketAnchorTs > 0
        ? marketAnchorTs
        : bars[bars.length - 1].timestamp;

    if (opts.todayOnly) {
      const latestDay = new Date(effectiveAnchorTs * 1000).toLocaleDateString('en-US', { timeZone: tz });
      const sameDayBars = bars.filter(
        (b) => new Date(b.timestamp * 1000).toLocaleDateString('en-US', { timeZone: tz }) === latestDay
      );
      if (sameDayBars.length > 0) {
        bars = sameDayBars;
      } else {
        const lastBarDay = new Date(bars[bars.length - 1].timestamp * 1000).toLocaleDateString('en-US', { timeZone: tz });
        bars = bars.filter(
          (b) => new Date(b.timestamp * 1000).toLocaleDateString('en-US', { timeZone: tz }) === lastBarDay
        );
      }
    }
    if (typeof opts.windowSeconds === 'number' && opts.windowSeconds > 0) {
      const cutoff = effectiveAnchorTs - opts.windowSeconds;
      const windowed = bars.filter((b) => b.timestamp >= cutoff);
      if (windowed.length > 0) {
        bars = windowed;
      }
    }
  }

  if (!opts.preserveAll) {
    const maxBars = opts.maxBars ?? 36;
    if (bars.length > maxBars) {
      if (opts.evenlySample) {
        // Sample evenly while preserving earliest (index 0) and latest/current (index bars.length - 1)
        const sampled: typeof bars = [];
        for (let i = 0; i < maxBars; i++) {
          const idx = Math.round((i / (maxBars - 1)) * (bars.length - 1));
          if (sampled.length === 0 || sampled[sampled.length - 1].timestamp !== bars[idx].timestamp) {
            sampled.push(bars[idx]);
          }
        }
        bars = sampled;
      } else {
        bars = bars.slice(bars.length - maxBars);
      }
    }
  }

  // Return newest first
  return bars.reverse();
}

// Proxy endpoint for Alpha Vantage / Yahoo Finance quote updates to keep API keys safe server-side
app.get("/api/alpha-vantage/quote", async (req, res) => {
  try {
    const { symbol } = req.query;
    if (!symbol) {
      return res.status(400).json({ success: false, error: "Symbol is required" });
    }
    const cacheKey = (symbol as string).toUpperCase();
    const now = Date.now();
    const cached = quoteCache[cacheKey];
    const force = req.query.force === "true";

    // If cache exists and is fresh (within 60 seconds), return it immediately (unless forced)
    if (!force && cached && (now - cached.timestamp < CACHE_TTL_MS)) {
      console.log(`Serving FRESH cached quote for: ${cacheKey} (age: ${Math.round((now - cached.timestamp) / 1000)}s)`);
      return res.json({
        success: true,
        quote: adjustQuoteForTradingHours(cached.quote),
        cachedAt: new Date(cached.timestamp).toLocaleTimeString(),
        isCached: true
      });
    }

    const yfSymbol = mapToYahooSymbol(cacheKey);
    let yfChartReturned404 = false;

    // --- STEP 1: Try Yahoo Finance Chart First (Free, real-time, includes real hourly bars) ---
    try {
      console.log(`Querying Yahoo Finance proxy for symbol: ${yfSymbol} (requested as: ${cacheKey})`);
      const yfUrl = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yfSymbol)}?interval=1h&range=5d`;
      const yfResponse = await fetch(yfUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
        }
      });
      if (yfResponse.status === 404) {
        yfChartReturned404 = true;
      }
      if (yfResponse.ok) {
        const yfData = await yfResponse.json();
        const result = yfData?.chart?.result?.[0];
        if (result && isValidYahooChartMeta(result.meta)) {
          const meta = result.meta;
          const quote = result.indicators?.quote?.[0] || {};
          const timestamps: number[] = Array.isArray(result.timestamp) ? result.timestamp : [];
          const price = typeof meta.regularMarketPrice === 'number' && Number.isFinite(meta.regularMarketPrice)
            ? meta.regularMarketPrice
            : 0;
          const rawPrevClose = resolveYahooPriorRegularClose(result);
          const prevClose = rawPrevClose !== null ? rawPrevClose : 0;
          const decimals = cacheKey === 'TNX' ? 3 : 2;
          const change = rawPrevClose !== null && price > 0 ? parseFloat((price - rawPrevClose).toFixed(decimals)) : 0;
          const changePercent = rawPrevClose !== null && rawPrevClose > 0 && price > 0 ? parseFloat(((change / rawPrevClose) * 100).toFixed(2)) : 0;
          const history = extractYahooBars(result, '1h', 40);

          const regularStart = meta.currentTradingPeriod?.regular?.start;
          let todayOpen = typeof meta.regularMarketOpen === 'number' ? meta.regularMarketOpen : 0;
          if (!todayOpen && typeof regularStart === 'number' && Array.isArray(quote.open)) {
            const idx = timestamps.findIndex((ts) => ts >= regularStart);
            if (idx !== -1 && typeof quote.open[idx] === 'number') {
              todayOpen = quote.open[idx];
            }
          }
          if (!todayOpen && Array.isArray(quote.open)) {
            const validOpens = quote.open.filter((v: any) => typeof v === 'number');
            if (validOpens.length > 0) todayOpen = validOpens[validOpens.length - 1];
          }
          if (!todayOpen) todayOpen = prevClose;

          const formatExchangeName = (m: any): string => {
            const full = String(m?.fullExchangeName || '').trim();
            const code = String(m?.exchangeName || '').trim().toUpperCase();
            const fullUpper = full.toUpperCase();
            if (fullUpper.includes('NASDAQ') || ['NMS', 'NCM', 'NGM', 'NAS', 'NIM'].includes(code)) return 'NASDAQ';
            if (fullUpper === 'NYSEARCA' || code === 'PCX') return 'NYSE ARCA';
            if (fullUpper === 'NYSE' || code === 'NYQ') return 'NYSE';
            if (fullUpper.includes('NYSE AMERICAN') || code === 'ASE') return 'NYSE AMERICAN';
            if (fullUpper.includes('NY MERCANTILE') || code === 'NYM') return 'NYMEX';
            if (code === 'CMX') return 'COMEX';
            if (code === 'CCC' || fullUpper === 'CCC') return 'CRYPTO';
            if (code === 'SNP') return 'S&P INDEX';
            if (code === 'DJI') return 'DOW JONES';
            return (full || code || '').toUpperCase();
          };

          const parsedQuote = {
            symbol: cacheKey,
            open: todayOpen,
            high: typeof meta.regularMarketDayHigh === 'number' ? meta.regularMarketDayHigh : price,
            low: typeof meta.regularMarketDayLow === 'number' ? meta.regularMarketDayLow : price,
            price: price,
            volume: typeof meta.regularMarketVolume === 'number' ? meta.regularMarketVolume : 0,
            latestTradingDay: new Date().toISOString().split('T')[0],
            prevClose: prevClose,
            change: change,
            changePercent: changePercent,
            name: String(meta.longName || meta.shortName || cacheKey).trim(),
            exchange: formatExchangeName(meta),
            instrumentType: typeof meta.instrumentType === 'string' ? meta.instrumentType.toUpperCase() : undefined,
            isValidSecurity: true,
            history,
            isRealYF: true,
            hasPrePostMarketData: Boolean(meta.hasPrePostMarketData),
            fulldayPriceYF: typeof meta.fulldayPrice === 'number' && meta.fulldayPrice > 0 ? meta.fulldayPrice : null,
            preMarketPriceYF: meta.preMarketPrice || null,
            postMarketPriceYF: meta.postMarketPrice || meta.extendedMarketPrice || null,
            fiftyTwoWeekHigh: typeof meta.fiftyTwoWeekHigh === 'number' && Number.isFinite(meta.fiftyTwoWeekHigh) ? meta.fiftyTwoWeekHigh : null,
            fiftyTwoWeekLow: typeof meta.fiftyTwoWeekLow === 'number' && Number.isFinite(meta.fiftyTwoWeekLow) ? meta.fiftyTwoWeekLow : null
          };

          // Save to in-memory cache
          quoteCache[cacheKey] = {
            timestamp: now,
            quote: parsedQuote
          };

          console.log(`Yahoo Finance fetch successful for ${cacheKey} (via ${yfSymbol}): $${parsedQuote.price}`);
          return res.json({
            success: true,
            quote: adjustQuoteForTradingHours(parsedQuote),
            isCached: false
          });
        }
      }
    } catch (yfErr: any) {
      console.log("Yahoo Finance query failed or returned empty results, checking search/fallback:", yfErr.message);
    }

    // --- STEP 2: Verify Security Identity via Yahoo Search (accepts valid equities missing chart price/volume) ---
    const searchLookup = await fetchYahooSearchDetailed(cacheKey, 5, 0);
    const searchEquityMatch = findValidYahooSearchEquity(searchLookup.quotes, cacheKey, yfSymbol);

    // --- STEP 3: Fallback to Alpha Vantage if configured ---
    const apiKey = getActiveApiKey("ALPHA_VANTAGE_API_KEY");
    if (apiKey) {
      try {
        const url = `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(cacheKey)}&apikey=${encodeURIComponent(apiKey)}`;
        console.log(`Querying Alpha Vantage proxy for symbol: ${cacheKey}`);
        const response = await fetch(url);
        if (response.ok) {
          const data = await response.json();

          if (data.Note || data.Information) {
            console.log(
              "Alpha Vantage notice:",
              redactSecrets(data.Note || data.Information, { extraSecrets: [apiKey], maxLength: 240 })
            );
            if (cached) {
              return res.json({
                success: true,
                quote: adjustQuoteForTradingHours(cached.quote),
                cachedAt: new Date(cached.timestamp).toLocaleTimeString(),
                isCached: true,
                warning: "API rate limit reached. Serving last known live quote.",
                isRateLimited: true
              });
            }
          } else if (!data["Error Message"]) {
            const quote = data["Global Quote"];
            const avSymbol = String(quote?.["01. symbol"] || "").trim().toUpperCase();
            const avPrice = parseFloat(quote?.["05. price"] || "0");
            const hasQuoteFields = Boolean(quote && avSymbol && (avPrice > 0 || quote["07. latest trading day"]));
            if (hasQuoteFields) {
              const parsedQuote = {
                symbol: avSymbol,
                open: parseFloat(quote["02. open"] || "0"),
                high: parseFloat(quote["03. high"] || "0"),
                low: parseFloat(quote["04. low"] || "0"),
                price: Number.isFinite(avPrice) ? avPrice : 0,
                volume: parseInt(quote["06. volume"] || "0") || 0,
                latestTradingDay: quote["07. latest trading day"] || "",
                prevClose: parseFloat(quote["08. previous close"] || "0"),
                change: parseFloat(quote["09. change"] || "0"),
                changePercent: parseFloat((quote["10. change percent"] || "0%").replace("%", "")) || 0,
                name: searchEquityMatch?.longname || searchEquityMatch?.shortname || avSymbol,
                exchange: (searchEquityMatch?.exchDisp || searchEquityMatch?.exchange || "").toUpperCase(),
                instrumentType: searchEquityMatch?.quoteType,
                isValidSecurity: true,
              };

              quoteCache[cacheKey] = {
                timestamp: now,
                quote: parsedQuote
              };

              return res.json({
                success: true,
                quote: adjustQuoteForTradingHours(parsedQuote),
                isCached: false
              });
            }
          }
        }
      } catch (avErr: any) {
        console.log(
          "Alpha Vantage fallback failed:",
          redactErrorMessage(avErr, "Alpha Vantage request failed.", { extraSecrets: [apiKey] })
        );
      }
    }

    // --- STEP 4: Fallback to Alpaca Market Data if configured ---
    if (isAlpacaConfigured()) {
      try {
        console.log(`Querying Alpaca Market Data fallback for symbol: ${cacheKey}`);
        const alpacaSnapshotRes = await getAlpacaStockSnapshot(cacheKey);
        if (alpacaSnapshotRes.success && alpacaSnapshotRes.data) {
          const snap = alpacaSnapshotRes.data;
          const et = getETDetails();

          // Select price candidate with associated timestamp
          let priceCandidate = 0;
          let priceTimestamp: number | null = null;

          if (typeof snap.latestTrade?.p === "number" && snap.latestTrade.p > 0) {
            priceCandidate = snap.latestTrade.p;
            if (snap.latestTrade.t) {
              const tradeTime = new Date(snap.latestTrade.t).getTime();
              if (Number.isFinite(tradeTime)) priceTimestamp = tradeTime;
            }
          } else if (typeof snap.minuteBar?.c === "number" && snap.minuteBar.c > 0) {
            priceCandidate = snap.minuteBar.c;
            if (snap.minuteBar.t) {
              const barTime = new Date(snap.minuteBar.t).getTime();
              if (Number.isFinite(barTime)) priceTimestamp = barTime;
            }
          } else if (typeof snap.dailyBar?.c === "number" && snap.dailyBar.c > 0) {
            priceCandidate = snap.dailyBar.c;
            if (snap.dailyBar.t) {
              const dayTime = new Date(snap.dailyBar.t).getTime();
              if (Number.isFinite(dayTime)) priceTimestamp = dayTime;
            }
          }

          // Evaluate staleness: during core market hours, reject trade prices older than 2 hours as live quotes
          const isStaleDuringMarketHours =
            et.isCoreHours &&
            typeof priceTimestamp === "number" &&
            now - priceTimestamp > 2 * 60 * 60 * 1000;

          const currentPrice = isStaleDuringMarketHours ? 0 : priceCandidate;
          const prevClose = snap.prevDailyBar?.c || 0;
          const dayOpen = snap.dailyBar?.o || snap.minuteBar?.o || currentPrice;
          const dayHigh = snap.dailyBar?.h || currentPrice;
          const dayLow = snap.dailyBar?.l || currentPrice;
          const dayVolume = snap.dailyBar?.v || 0;

          if (currentPrice > 0 || prevClose > 0) {
            const priceChange = prevClose > 0 && currentPrice > 0 ? currentPrice - prevClose : 0;
            const changePercent = prevClose > 0 && currentPrice > 0 ? (priceChange / prevClose) * 100 : 0;

            const parsedQuote = {
              symbol: cacheKey,
              open: dayOpen,
              high: dayHigh,
              low: dayLow,
              price: currentPrice,
              volume: dayVolume,
              volumeScope: "IEX_ONLY",
              isConsolidatedVolume: false,
              latestTradingDay: snap.dailyBar?.t ? snap.dailyBar.t.slice(0, 10) : new Date().toISOString().slice(0, 10),
              prevClose,
              change: priceChange,
              changePercent,
              name: searchEquityMatch?.longname || searchEquityMatch?.shortname || cacheKey,
              exchange: (searchEquityMatch?.exchDisp || searchEquityMatch?.exchange || "IEX").toUpperCase(),
              instrumentType: searchEquityMatch?.quoteType || "EQUITY",
              isValidSecurity: true,
              dataProvider: "Alpaca (IEX)",
              alpacaRequestId: alpacaSnapshotRes.requestId || undefined,
              warning: "Quote and volume reflect IEX execution only, not consolidated US market volume.",
            };

            quoteCache[cacheKey] = {
              timestamp: now,
              quote: parsedQuote,
            };

            return res.json({
              success: true,
              quote: adjustQuoteForTradingHours(parsedQuote),
              isCached: false,
            });
          }
        }
      } catch (alpacaErr: any) {
        console.log(
          "Alpaca fallback failed:",
          redactErrorMessage(alpacaErr, "Alpaca snapshot request failed.")
        );
      }
    }

    // If Yahoo Search confirmed a legitimate identifiable security whose price/volume is temporarily unavailable, allow it
    if (searchEquityMatch) {
      const securityOnlyQuote = {
        symbol: cacheKey,
        open: 0,
        high: 0,
        low: 0,
        price: 0,
        volume: 0,
        latestTradingDay: new Date().toISOString().split('T')[0],
        prevClose: 0,
        change: 0,
        changePercent: 0,
        name: searchEquityMatch.longname || searchEquityMatch.shortname || cacheKey,
        exchange: (searchEquityMatch.exchDisp || searchEquityMatch.exchange || "").toUpperCase(),
        instrumentType: searchEquityMatch.quoteType,
        isValidSecurity: true,
        quoteUnavailable: true,
        history: [],
      };

      return res.json({
        success: true,
        quote: adjustQuoteForTradingHours(securityOnlyQuote),
        isCached: false
      });
    }

    if (cached && !yfChartReturned404) {
      return res.json({
        success: true,
        quote: adjustQuoteForTradingHours(cached.quote),
        cachedAt: new Date(cached.timestamp).toLocaleTimeString(),
        isCached: true,
        warning: "Live quote provider unavailable. Serving cached quote."
      });
    }

    const confirmedInvalid = searchLookup.ok && yfChartReturned404;
    return res.json({
      success: false,
      isInvalidTicker: confirmedInvalid,
      error: confirmedInvalid
        ? `No valid equity or security found for ticker "${cacheKey}".`
        : "Unable to verify live quote data for symbol."
    });
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Unable to fetch quote data.");
    console.log("Quote endpoint handled gracefully:", safeMsg);
    return res.json({
      success: false,
      isInvalidTicker: false,
      error: safeMsg,
    });
  }
});

// Dedicated Alpaca Market Data endpoints for research, testing, and future HOT scanner
const VALID_ALPACA_TIMEFRAMES = new Set(["1Min", "5Min", "15Min", "30Min", "1Hour", "1Day", "1Week", "1Month"]);
const TICKER_SYMBOL_REGEX = /^[A-Z0-9.\-_]{1,16}$/;

app.get("/api/options/unusual", async (req, res) => {
  try {
    const rawSymbols = typeof req.query.symbols === "string" ? req.query.symbols : "";
    const symbols = rawSymbols
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s) => TICKER_SYMBOL_REGEX.test(s))
      .slice(0, 100);
    if (!symbols.length) {
      return res.status(400).json({ success: false, error: "At least one valid symbol is required." });
    }
    if (!isAlpacaConfigured()) {
      return res.status(503).json({
        success: false,
        error: "Alpaca API credentials not configured (ALPACA_API_KEY or ALPACA_API_SECRET missing).",
      });
    }
    const include0dte = req.query.include0dte === "true" || req.query.include0dte === "1";
    const data = await scanUnusualOptions(symbols, include0dte);
    return res.status(200).json({ success: true, ...data });
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Unable to scan unusual options.");
    return res.status(500).json({ success: false, error: safeMsg });
  }
});

app.get("/api/options/chain", async (req, res) => {
  try {
    const rawSymbol = req.query.symbol;
    if (typeof rawSymbol !== "string" || !rawSymbol.trim()) {
      return res.status(400).json({ success: false, error: "Symbol is required" });
    }
    const symbol = rawSymbol.trim().toUpperCase();
    if (!TICKER_SYMBOL_REGEX.test(symbol)) {
      return res.status(400).json({ success: false, error: `Invalid symbol format "${rawSymbol}".` });
    }
    if (!isAlpacaConfigured()) {
      return res.status(503).json({
        success: false,
        error: "Alpaca API credentials not configured (ALPACA_API_KEY or ALPACA_API_SECRET missing).",
      });
    }
    const data = await getOptionChain(symbol);
    return res.status(200).json({ success: true, ...data });
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Unable to fetch option chain.");
    return res.status(500).json({ success: false, error: safeMsg });
  }
});

app.get("/api/alpaca/snapshot", async (req, res) => {
  try {
    const rawSymbol = req.query.symbol;
    if (typeof rawSymbol !== "string" || !rawSymbol.trim()) {
      return res.status(400).json({ success: false, error: "Symbol is required" });
    }
    const symbol = rawSymbol.trim().toUpperCase();
    if (!TICKER_SYMBOL_REGEX.test(symbol)) {
      return res.status(400).json({ success: false, error: `Invalid symbol format "${rawSymbol}".` });
    }
    if (!isAlpacaConfigured()) {
      return res.status(503).json({
        success: false,
        error: "Alpaca API credentials not configured (ALPACA_API_KEY or ALPACA_API_SECRET missing).",
      });
    }

    const meta = ALPACA_FEED_METADATA.basic_snapshot;
    const result = await getAlpacaStockSnapshot(symbol);
    return res.status(result.statusCode || (result.success ? 200 : 500)).json({
      success: result.success,
      symbol,
      feed: meta.feed,
      volumeScope: meta.volumeScope,
      isConsolidatedVolume: meta.isConsolidatedVolume,
      notice: meta.description,
      data: result.data || null,
      requestId: result.requestId,
      error: result.error || null,
      isRateLimited: result.isRateLimited || false,
    });
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Unable to fetch Alpaca snapshot.");
    return res.status(500).json({
      success: false,
      error: safeMsg,
    });
  }
});

app.get("/api/alpaca/bars", async (req, res) => {
  try {
    const rawSymbol = req.query.symbol;
    if (typeof rawSymbol !== "string" || !rawSymbol.trim()) {
      return res.status(400).json({ success: false, error: "Symbol is required" });
    }
    const symbol = rawSymbol.trim().toUpperCase();
    if (!TICKER_SYMBOL_REGEX.test(symbol)) {
      return res.status(400).json({ success: false, error: `Invalid symbol format "${rawSymbol}".` });
    }

    const rawTimeframe = typeof req.query.timeframe === "string" ? req.query.timeframe.trim() : "1Day";
    if (!VALID_ALPACA_TIMEFRAMES.has(rawTimeframe)) {
      return res.status(400).json({
        success: false,
        error: `Invalid timeframe "${rawTimeframe}". Supported timeframes: ${Array.from(VALID_ALPACA_TIMEFRAMES).join(", ")}.`,
      });
    }
    const timeframe = rawTimeframe;

    let limit = 50;
    if (req.query.limit !== undefined) {
      const rawLimit = String(req.query.limit).trim();
      const parsed = Number(rawLimit);
      if (!/^\d+$/.test(rawLimit) || !Number.isInteger(parsed) || parsed < 1 || parsed > 1000) {
        return res.status(400).json({
          success: false,
          error: `Invalid limit "${req.query.limit}". Must be an integer between 1 and 1000.`,
        });
      }
      limit = parsed;
    }

    if (req.query.feed !== undefined && req.query.feed !== "sip" && req.query.feed !== "iex") {
      return res.status(400).json({
        success: false,
        error: `Invalid feed "${req.query.feed}". Supported feeds: "iex", "sip".`,
      });
    }
    const feed = req.query.feed === "sip" ? "sip" : "iex";
    const start = typeof req.query.start === "string" ? req.query.start.trim() : undefined;
    const end = typeof req.query.end === "string" ? req.query.end.trim() : undefined;

    if (!isAlpacaConfigured()) {
      return res.status(503).json({
        success: false,
        error: "Alpaca API credentials not configured (ALPACA_API_KEY or ALPACA_API_SECRET missing).",
      });
    }

    const result = await getAlpacaHistoricalBars(symbol, {
      timeframe,
      start,
      end,
      limit,
      feed,
    });

    const isSipSuccessful = feed === "sip" && result.success && Array.isArray(result.data?.bars) && result.data.bars.length > 0;
    const meta = isSipSuccessful
      ? ALPACA_FEED_METADATA.bars_sip
      : feed === "sip"
      ? {
          feed: "sip" as const,
          volumeScope: "UNCONFIRMED_SIP" as const,
          isConsolidatedVolume: false,
          description: "Historical bars queried via SIP feed; verify subscription timing eligibility.",
        }
      : ALPACA_FEED_METADATA.bars_iex;

    return res.status(result.statusCode || (result.success ? 200 : 500)).json({
      success: result.success,
      symbol,
      timeframe,
      feed: meta.feed,
      volumeScope: meta.volumeScope,
      isConsolidatedVolume: meta.isConsolidatedVolume,
      notice: meta.description,
      data: result.data || null,
      requestId: result.requestId,
      error: result.error || null,
      isRateLimited: result.isRateLimited || false,
    });
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Unable to fetch Alpaca bars.");
    return res.status(500).json({
      success: false,
      error: safeMsg,
    });
  }
});

app.get("/api/alpaca/movers", async (req, res) => {
  try {
    let top = 10;
    if (req.query.top !== undefined) {
      const rawTop = String(req.query.top).trim();
      const parsed = Number(rawTop);
      if (!/^\d+$/.test(rawTop) || !Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
        return res.status(400).json({
          success: false,
          error: `Invalid top parameter "${req.query.top}". Must be an integer between 1 and 50.`,
        });
      }
      top = parsed;
    }

    if (!isAlpacaConfigured()) {
      return res.status(503).json({
        success: false,
        error: "Alpaca API credentials not configured (ALPACA_API_KEY or ALPACA_API_SECRET missing).",
      });
    }

    const meta = ALPACA_FEED_METADATA.screener_movers;
    const result = await getAlpacaMarketMovers({ top });
    return res.status(result.statusCode || (result.success ? 200 : 500)).json({
      success: result.success,
      purpose: "CANDIDATE_DISCOVERY",
      feed: meta.feed,
      volumeScope: meta.volumeScope,
      isConsolidatedVolume: meta.isConsolidatedVolume,
      notice: meta.description,
      data: result.data || null,
      requestId: result.requestId,
      error: result.error || null,
      isRateLimited: result.isRateLimited || false,
    });
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Unable to fetch Alpaca market movers.");
    return res.status(500).json({
      success: false,
      error: safeMsg,
    });
  }
});

app.get("/api/alpaca/most-actives", async (req, res) => {
  try {
    if (req.query.by !== undefined && req.query.by !== "volume" && req.query.by !== "trades") {
      return res.status(400).json({
        success: false,
        error: `Invalid by parameter "${req.query.by}". Must be "volume" or "trades".`,
      });
    }
    const by = req.query.by === "trades" ? "trades" : "volume";

    let top = 10;
    if (req.query.top !== undefined) {
      const rawTop = String(req.query.top).trim();
      const parsed = Number(rawTop);
      if (!/^\d+$/.test(rawTop) || !Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
        return res.status(400).json({
          success: false,
          error: `Invalid top parameter "${req.query.top}". Must be an integer between 1 and 100.`,
        });
      }
      top = parsed;
    }

    if (!isAlpacaConfigured()) {
      return res.status(503).json({
        success: false,
        error: "Alpaca API credentials not configured (ALPACA_API_KEY or ALPACA_API_SECRET missing).",
      });
    }

    const meta =
      by === "trades"
        ? ALPACA_FEED_METADATA.screener_most_actives_trades
        : ALPACA_FEED_METADATA.screener_most_actives_volume;

    const result = await getAlpacaMostActives({ by, top });
    return res.status(result.statusCode || (result.success ? 200 : 500)).json({
      success: result.success,
      purpose: "CANDIDATE_DISCOVERY",
      rankingMetric: by,
      feed: meta.feed,
      volumeScope: meta.volumeScope,
      isConsolidatedVolume: meta.isConsolidatedVolume,
      notice: meta.description,
      data: result.data || null,
      requestId: result.requestId,
      error: result.error || null,
      isRateLimited: result.isRateLimited || false,
    });
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Unable to fetch Alpaca most active stocks.");
    return res.status(500).json({
      success: false,
      error: safeMsg,
    });
  }
});

// UNUSUAL ACTIVITY (UA) scanner endpoint
app.get("/api/unusual-activity/scan", async (req, res) => {
  try {
    const force = req.query.force === "true";
    let minPrice = 1.0;
    if (req.query.minPrice !== undefined) {
      const parsedMin = Number(req.query.minPrice);
      if (Number.isFinite(parsedMin) && parsedMin >= 0) {
        minPrice = parsedMin;
      }
    }

    const result = await runUnusualActivityScan({ force, minPrice });
    return res.json(result);
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Unable to execute unusual activity scan.");
    return res.status(500).json({
      success: false,
      timestamp: new Date().toISOString(),
      error: safeMsg,
    });
  }
});

// Dedicated server-side cache for Historical Price (HP) hourly datasets (5-minute TTL)
const HP_HISTORY_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_HP_CACHE_ENTRIES = 120;
const hpHistoryCache = new Map<
  string,
  {
    timestamp: number;
    history: HistoricalPriceBar[];
    provider: string;
    tradingDays: number;
    warning: string | null;
  }
>();

function setHpHistoryCache(
  symbol: string,
  entry: {
    timestamp: number;
    history: HistoricalPriceBar[];
    provider: string;
    tradingDays: number;
    warning: string | null;
  }
) {
  if (hpHistoryCache.size >= MAX_HP_CACHE_ENTRIES) {
    const oldest = hpHistoryCache.keys().next().value;
    if (oldest) hpHistoryCache.delete(oldest);
  }
  hpHistoryCache.set(symbol, entry);
}

// Server-side cache for Alpha Vantage quarterly earnings announcement dates (6-hour TTL for valid responses, 60s cooldown on rate-limit)
const EARNINGS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const EARNINGS_RATE_LIMIT_COOLDOWN_MS = 60 * 1000;
const MAX_EARNINGS_CACHE_ENTRIES = 200;
interface EarningsHistoryCacheEntry {
  timestamp: number;
  ttlMs: number;
  success: boolean;
  reportedDates: string[];
  error: string | null;
}
const earningsHistoryCache = new Map<string, EarningsHistoryCacheEntry>();
const earningsInFlight = new Map<string, Promise<EarningsHistoryCacheEntry>>();

function setEarningsHistoryCache(symbol: string, entry: EarningsHistoryCacheEntry) {
  if (earningsHistoryCache.size >= MAX_EARNINGS_CACHE_ENTRIES) {
    const oldest = earningsHistoryCache.keys().next().value;
    if (oldest) earningsHistoryCache.delete(oldest);
  }
  earningsHistoryCache.set(symbol, entry);
}

// In-memory cache for 2-year daily adjusted-close series used by Correlation Analyzer (15-min TTL)
const DAILY_ADJ_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_DAILY_ADJ_CACHE_ENTRIES = 200;
interface DailyAdjCacheEntry {
  timestamp: number;
  symbol: string;
  resolvedSymbol: string;
  name: string;
  instrumentType: string;
  exchange: string;
  currency: string;
  priceBasis: "adjclose" | "close";
  adjustedCloseAvailable: boolean;
  bars: DailyPricePoint[];
  earliestDate: string | null;
  latestDate: string | null;
}
const dailyAdjHistoryCache = new Map<string, DailyAdjCacheEntry>();

function setDailyAdjHistoryCache(symbol: string, entry: DailyAdjCacheEntry) {
  if (dailyAdjHistoryCache.size >= MAX_DAILY_ADJ_CACHE_ENTRIES) {
    const oldest = dailyAdjHistoryCache.keys().next().value;
    if (oldest) dailyAdjHistoryCache.delete(oldest);
  }
  dailyAdjHistoryCache.set(symbol, entry);
}

const MARKET_SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_MARKET_SEARCH_CACHE_ENTRIES = 200;
const marketSearchCache = new Map<
  string,
  {
    timestamp: number;
    results: Array<{
      symbol: string;
      name: string;
      instrumentType: string;
      exchange: string;
      supported: boolean;
    }>;
  }
>();

const MARKET_SEARCH_ALIASES: ReadonlyArray<{
  symbol: string;
  aliases: string[];
  name: string;
  instrumentType: string;
  exchange: string;
}> = [
  { symbol: "SPX", aliases: ["SPX", "S&P 500", "S&P500", "^GSPC"], name: "S&P 500 Index", instrumentType: "INDEX", exchange: "SNP" },
  { symbol: "DJI", aliases: ["DJI", "DOW JONES", "DJIA", "^DJI"], name: "Dow Jones Industrial Average", instrumentType: "INDEX", exchange: "DJI" },
  { symbol: "IXIC", aliases: ["IXIC", "NASDAQ COMPOSITE", "^IXIC"], name: "NASDAQ Composite Index", instrumentType: "INDEX", exchange: "NIM" },
  { symbol: "VIX", aliases: ["VIX", "VOLATILITY", "^VIX"], name: "CBOE Volatility Index", instrumentType: "INDEX", exchange: "WCB" },
  { symbol: "RUT", aliases: ["RUT", "RUSSELL 2000", "^RUT"], name: "Russell 2000 Index", instrumentType: "INDEX", exchange: "WCB" },
  { symbol: "GC", aliases: ["GC", "GOLD", "GC=F"], name: "Gold Futures (COMEX)", instrumentType: "FUTURE", exchange: "COMEX" },
  { symbol: "CL", aliases: ["CL", "CRUDE OIL", "WTI", "CL=F"], name: "Crude Oil WTI Futures", instrumentType: "FUTURE", exchange: "NYMEX" },
  { symbol: "TNX", aliases: ["TNX", "10Y TREASURY", "US10Y", "^TNX"], name: "US 10-Year Treasury Yield Index", instrumentType: "INDEX", exchange: "ICE" },
  { symbol: "BTC", aliases: ["BTC", "BITCOIN", "BTC-USD"], name: "Bitcoin USD", instrumentType: "CRYPTOCURRENCY", exchange: "CCC" },
  { symbol: "ETH", aliases: ["ETH", "ETHEREUM", "ETH-USD"], name: "Ethereum USD", instrumentType: "CRYPTOCURRENCY", exchange: "CCC" },
  { symbol: "SOL", aliases: ["SOL", "SOLANA", "SOL-USD"], name: "Solana USD", instrumentType: "CRYPTOCURRENCY", exchange: "CCC" },
  { symbol: "DXY", aliases: ["DXY", "US DOLLAR INDEX", "DX-Y.NYB"], name: "US Dollar Index", instrumentType: "INDEX", exchange: "ICE" },
];

function formatExchangeIsoDate(tsSeconds: number, timeZone: string): string {
  const safeTz = timeZone && typeof timeZone === "string" ? timeZone : "America/New_York";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: safeTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(tsSeconds * 1000));
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fall through to UTC ISO date
  }
  return new Date(tsSeconds * 1000).toISOString().slice(0, 10);
}

function extractYahooDailyAdjustedBars(result: any): {
  bars: DailyPricePoint[];
  adjustedCloseAvailable: boolean;
  priceBasis: "adjclose" | "close";
} {
  const timestamps: unknown = result?.timestamp;
  const closes: unknown = result?.indicators?.quote?.[0]?.close;
  const adjCloses: unknown = result?.indicators?.adjclose?.[0]?.adjclose;
  const tz = result?.meta?.exchangeTimezoneName || "America/New_York";

  if (!Array.isArray(timestamps) || !Array.isArray(closes) || timestamps.length === 0) {
    return { bars: [], adjustedCloseAvailable: false, priceBasis: "close" };
  }

  const adjArr = Array.isArray(adjCloses) ? adjCloses : [];
  let validAdjCount = 0;
  let validCloseCount = 0;
  const rawBars: DailyPricePoint[] = [];

  for (let i = 0; i < timestamps.length; i++) {
    const ts = Number(timestamps[i]);
    const closeVal = Number(closes[i]);
    const adjVal = i < adjArr.length ? Number(adjArr[i]) : NaN;

    if (!Number.isFinite(ts) || ts <= 0) continue;
    const hasClose = Number.isFinite(closeVal) && closeVal > 0;
    const hasAdj = Number.isFinite(adjVal) && adjVal > 0;
    if (!hasClose && !hasAdj) continue;

    if (hasClose) validCloseCount++;
    if (hasAdj) validAdjCount++;

    const isoDate = formatExchangeIsoDate(ts, tz);
    rawBars.push({
      date: isoDate,
      timestamp: ts,
      close: hasClose ? Number(closeVal.toFixed(6)) : Number(adjVal.toFixed(6)),
      adjClose: hasAdj ? Number(adjVal.toFixed(6)) : Number(closeVal.toFixed(6)),
      usedAdjustedClose: hasAdj,
    });
  }

  const bars = normalizeDailyPriceBars(rawBars);
  const adjustedCloseAvailable =
    validAdjCount > 0 && validAdjCount >= Math.max(1, Math.floor(validCloseCount * 0.9));

  return {
    bars,
    adjustedCloseAvailable,
    priceBasis: adjustedCloseAvailable ? "adjclose" : "close",
  };
}

async function fetchAlphaVantageHourlyHistory(
  symbol: string
): Promise<{
  history: HistoricalPriceBar[];
  provider: string;
  warning: string | null;
  error: string | null;
}> {
  const apiKey = getActiveApiKey("ALPHA_VANTAGE_API_KEY");
  if (!apiKey) {
    return { history: [], provider: "Alpha Vantage", warning: null, error: "Alpha Vantage API key not configured." };
  }

  const queryAv = async (outputsize: "full" | "compact") => {
    const url = `https://www.alphavantage.co/query?function=TIME_SERIES_INTRADAY&symbol=${encodeURIComponent(
      symbol
    )}&interval=60min&outputsize=${outputsize}&apikey=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url, { signal: AbortSignal.timeout(12_000) });
    if (!resp.ok) {
      throw new Error(`Alpha Vantage returned HTTP ${resp.status}`);
    }
    const raw = await resp.json();
    return parseAlphaVantageIntradayBars(raw);
  };

  try {
    const fullAttempt = await queryAv("full");
    if (fullAttempt.bars.length > 0) {
      return {
        history: fullAttempt.bars,
        provider: "Alpha Vantage (TIME_SERIES_INTRADAY 60min, full)",
        warning: null,
        error: null,
      };
    }

    if (fullAttempt.premiumRestricted) {
      const compactAttempt = await queryAv("compact");
      if (compactAttempt.bars.length > 0) {
        return {
          history: compactAttempt.bars,
          provider: "Alpha Vantage (TIME_SERIES_INTRADAY 60min, compact)",
          warning:
            "Alpha Vantage outputsize=full requires a premium subscription; displaying latest 100 hourly intervals (compact).",
          error: null,
        };
      }
      return {
        history: [],
        provider: "Alpha Vantage",
        warning: null,
        error: compactAttempt.notice
          ? redactSecrets(compactAttempt.notice, { extraSecrets: [apiKey], maxLength: 200 })
          : "Alpha Vantage intraday history unavailable.",
      };
    }

    return {
      history: [],
      provider: "Alpha Vantage",
      warning: null,
      error: fullAttempt.notice
        ? redactSecrets(fullAttempt.notice, { extraSecrets: [apiKey], maxLength: 200 })
        : fullAttempt.errorMessage
        ? redactSecrets(fullAttempt.errorMessage, { extraSecrets: [apiKey], maxLength: 200 })
        : "No intraday records returned by Alpha Vantage.",
    };
  } catch (err) {
    return {
      history: [],
      provider: "Alpha Vantage",
      warning: null,
      error: redactErrorMessage(err, "Alpha Vantage intraday request failed.", { extraSecrets: [apiKey] }),
    };
  }
}

// Historical quarterly earnings announcement dates via Alpha Vantage EARNINGS endpoint
app.get("/api/market/earnings", async (req, res) => {
  try {
    const symbol = ((req.query.symbol as string) || "").toUpperCase().trim();
    if (!symbol || !/^[A-Z0-9][A-Z0-9.-]{0,14}$/.test(symbol)) {
      return res.status(400).json({
        success: false,
        symbol,
        reportedDates: [],
        error: "Valid ticker symbol is required",
      });
    }

    const now = Date.now();
    const cached = earningsHistoryCache.get(symbol);
    if (cached && now - cached.timestamp < cached.ttlMs) {
      return res.json({
        success: cached.success,
        symbol,
        reportedDates: cached.reportedDates,
        isCached: true,
        ...(cached.error ? { error: cached.error } : {}),
      });
    }

    const apiKey = getActiveApiKey("ALPHA_VANTAGE_API_KEY");
    if (!apiKey) {
      return res.json({
        success: false,
        symbol,
        reportedDates: [],
        isCached: false,
        error: "Alpha Vantage API key not configured.",
      });
    }

    let pending = earningsInFlight.get(symbol);
    if (!pending) {
      pending = (async (): Promise<EarningsHistoryCacheEntry> => {
        try {
          const url = `https://www.alphavantage.co/query?function=EARNINGS&symbol=${encodeURIComponent(
            symbol
          )}&apikey=${encodeURIComponent(apiKey)}`;
          const resp = await fetch(url, { signal: AbortSignal.timeout(12_000) });
          if (!resp.ok) {
            return {
              timestamp: Date.now(),
              ttlMs: 0,
              success: false,
              reportedDates: [],
              error: `Alpha Vantage earnings returned HTTP ${resp.status}`,
            };
          }
          const raw = await resp.json();
          const parsed = parseAlphaVantageEarningsDates(raw);

          if (parsed.rateLimited || parsed.premiumRestricted) {
            const entry: EarningsHistoryCacheEntry = {
              timestamp: Date.now(),
              ttlMs: EARNINGS_RATE_LIMIT_COOLDOWN_MS,
              success: false,
              reportedDates: [],
              error: parsed.notice
                ? redactSecrets(parsed.notice, { extraSecrets: [apiKey], maxLength: 200 })
                : "Alpha Vantage earnings rate limit reached.",
            };
            setEarningsHistoryCache(symbol, entry);
            return entry;
          }

          if (parsed.errorMessage) {
            return {
              timestamp: Date.now(),
              ttlMs: 0,
              success: false,
              reportedDates: [],
              error: redactSecrets(parsed.errorMessage, { extraSecrets: [apiKey], maxLength: 200 }),
            };
          }

          const entry: EarningsHistoryCacheEntry = {
            timestamp: Date.now(),
            ttlMs: EARNINGS_CACHE_TTL_MS,
            success: true,
            reportedDates: parsed.reportedDates,
            error: null,
          };
          setEarningsHistoryCache(symbol, entry);
          return entry;
        } catch (err) {
          return {
            timestamp: Date.now(),
            ttlMs: 0,
            success: false,
            reportedDates: [],
            error: redactErrorMessage(err, "Alpha Vantage earnings request failed.", {
              extraSecrets: [apiKey],
            }),
          };
        } finally {
          earningsInFlight.delete(symbol);
        }
      })();
      earningsInFlight.set(symbol, pending);
    }

    const result = await pending;
    return res.json({
      success: result.success,
      symbol,
      reportedDates: result.reportedDates,
      isCached: false,
      ...(result.error ? { error: result.error } : {}),
    });
  } catch (err) {
    return res.json({
      success: false,
      symbol: ((req.query.symbol as string) || "").toUpperCase().trim(),
      reportedDates: [],
      isCached: false,
      error: redactErrorMessage(err, "Unable to retrieve earnings history."),
    });
  }
});

export const MARKET_HISTORY_INTERVAL_MAP: Record<
  string,
  { yfInterval: string; yfRange: string; windowSeconds: number; todayOnly: boolean; maxBars: number; evenlySample: boolean }
> = {
  "5m": { yfInterval: "1m", yfRange: "5d", windowSeconds: 5 * 60, todayOnly: true, maxBars: 10, evenlySample: true },
  "15m": { yfInterval: "1m", yfRange: "5d", windowSeconds: 15 * 60, todayOnly: true, maxBars: 20, evenlySample: true },
  "30m": { yfInterval: "1m", yfRange: "5d", windowSeconds: 30 * 60, todayOnly: true, maxBars: 35, evenlySample: true },
  "1h": { yfInterval: "2m", yfRange: "5d", windowSeconds: 60 * 60, todayOnly: true, maxBars: 35, evenlySample: true },
  "1D": { yfInterval: "15m", yfRange: "5d", windowSeconds: 24 * 60 * 60, todayOnly: true, maxBars: 42, evenlySample: true },
  "1W": { yfInterval: "1h", yfRange: "1mo", windowSeconds: 7 * 24 * 60 * 60, todayOnly: false, maxBars: 48, evenlySample: true },
  "1M": { yfInterval: "1d", yfRange: "6mo", windowSeconds: 31 * 24 * 60 * 60, todayOnly: false, maxBars: 35, evenlySample: true },
  "3M": { yfInterval: "1d", yfRange: "1y", windowSeconds: 92 * 24 * 60 * 60, todayOnly: false, maxBars: 100, evenlySample: false },
  "6M": { yfInterval: "1d", yfRange: "1y", windowSeconds: 183 * 24 * 60 * 60, todayOnly: false, maxBars: 160, evenlySample: false },
  "1Y": { yfInterval: "1d", yfRange: "2y", windowSeconds: 366 * 24 * 60 * 60, todayOnly: false, maxBars: 270, evenlySample: false },
};

// Detection series configurations: un-sampled contiguous bars at the SAME granularity as the displayed candles.
// 5m/15m/30m -> 1m; 1h -> 2m; 1D -> 15m; 1W -> 60m; 1M/3M/6M/1Y -> 1d daily bars (containing every displayed bar + >=30 warmup bars, capped <= 320).
export const MARKET_HISTORY_DETECTION_MAP: Record<
  string,
  { yfInterval: string; yfRange: string; bucketSec: number; targetBars: number }
> = {
  "5m": { yfInterval: "1m", yfRange: "1d", bucketSec: 60, targetBars: 180 },
  "15m": { yfInterval: "1m", yfRange: "1d", bucketSec: 60, targetBars: 180 },
  "30m": { yfInterval: "1m", yfRange: "1d", bucketSec: 60, targetBars: 180 },
  "1h": { yfInterval: "2m", yfRange: "5d", bucketSec: 120, targetBars: 180 },
  "1D": { yfInterval: "15m", yfRange: "1mo", bucketSec: 15 * 60, targetBars: 180 },
  "1W": { yfInterval: "60m", yfRange: "3mo", bucketSec: 60 * 60, targetBars: 180 },
  "1M": { yfInterval: "1d", yfRange: "1y", bucketSec: 24 * 60 * 60, targetBars: 180 },
  "3M": { yfInterval: "1d", yfRange: "1y", bucketSec: 24 * 60 * 60, targetBars: 180 },
  "6M": { yfInterval: "1d", yfRange: "1y", bucketSec: 24 * 60 * 60, targetBars: 220 },
  "1Y": { yfInterval: "1d", yfRange: "2y", bucketSec: 24 * 60 * 60, targetBars: 320 },
};

// Real OHLCV history endpoint via Yahoo Finance for GP multi-interval charts and HP expanded hourly archive
app.get("/api/market/history", async (req, res) => {
  try {
    const symbol = ((req.query.symbol as string) || "").toUpperCase().trim();
    const interval = ((req.query.interval as string) || "1h").trim();
    const force = req.query.force === "true";
    const isDetection = req.query.detect === "1" || req.query.detect === "true";
    if (!symbol) {
      return res.status(400).json({ success: false, error: "Symbol is required" });
    }

    // Expanded Historical Price (HP) hourly archive mode: 3 months of full 60-minute OHLCV bars (no artificial 16-bar cap)
    if (interval === "hp") {
      const now = Date.now();
      const cached = hpHistoryCache.get(symbol);
      if (!force && cached && now - cached.timestamp < HP_HISTORY_CACHE_TTL_MS) {
        return res.json({
          success: true,
          symbol,
          interval: "60m",
          provider: cached.provider,
          tradingDays: cached.tradingDays,
          totalRecords: cached.history.length,
          history: cached.history,
          warning: cached.warning,
          isCached: true,
        });
      }

      const fetchYahooHp = async (targetYfSymbol: string) => {
        const yfUrl = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
          targetYfSymbol
        )}?interval=1h&range=3mo`;
        return fetch(yfUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
          },
          signal: AbortSignal.timeout(12_000),
        });
      };

      let yahooError: string | null = null;
      try {
        let yfSymbol = mapToYahooSymbol(symbol);
        let yfResponse = await fetchYahooHp(yfSymbol);

        if (yfResponse.status === 404) {
          const searchRes = await fetchYahooSearch(symbol, 5, 0);
          const resolved = findValidYahooSearchEquity(searchRes.quotes, symbol, yfSymbol)?.symbol;
          if (resolved && resolved.toUpperCase() !== yfSymbol.toUpperCase()) {
            yfSymbol = resolved;
            yfResponse = await fetchYahooHp(yfSymbol);
          }
        }

        if (yfResponse.ok) {
          const yfData = await yfResponse.json();
          const result = yfData?.chart?.result?.[0];
          if (result) {
            const history = deduplicateAndSortHistoricalBars(
              extractYahooBars(result, "1h", { preserveAll: true })
            );
            if (history.length > 0) {
              const tradingDays = countDistinctTradingDays(history);
              const entry = {
                timestamp: now,
                history,
                provider: "Yahoo Finance (60m, 3mo)",
                tradingDays,
                warning: null,
              };
              setHpHistoryCache(symbol, entry);
              return res.json({
                success: true,
                symbol,
                interval: "60m",
                provider: entry.provider,
                tradingDays,
                totalRecords: history.length,
                history,
                warning: null,
                isCached: false,
              });
            }
          }
          yahooError = `No hourly historical bars returned for "${symbol}".`;
        } else {
          yahooError = `Market history provider returned HTTP ${yfResponse.status}.`;
        }
      } catch (err) {
        yahooError = redactErrorMessage(err, "Primary hourly history request failed.");
      }

      // Secondary fallback: Alpha Vantage TIME_SERIES_INTRADAY (60min, outputsize=full with compact fallback)
      const avResult = await fetchAlphaVantageHourlyHistory(symbol);
      if (avResult.history.length > 0) {
        const tradingDays = countDistinctTradingDays(avResult.history);
        const entry = {
          timestamp: now,
          history: avResult.history,
          provider: avResult.provider,
          tradingDays,
          warning: avResult.warning,
        };
        setHpHistoryCache(symbol, entry);
        return res.json({
          success: true,
          symbol,
          interval: "60m",
          provider: entry.provider,
          tradingDays,
          totalRecords: avResult.history.length,
          history: avResult.history,
          warning: avResult.warning,
          isCached: false,
        });
      }

      // Tertiary fallback: Alpaca Market Data Historical Bars (feed=iex)
      let alpacaHistoryError: string | null = null;
      if (isAlpacaConfigured()) {
        try {
          const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
          const alpacaBarsRes = await getAlpacaHistoricalBars(symbol, {
            timeframe: "1Hour",
            start: ninetyDaysAgo,
            limit: 1000,
            feed: "iex",
          });

          if (alpacaBarsRes.success && alpacaBarsRes.data?.bars && alpacaBarsRes.data.bars.length > 0) {
            const mappedBars: HistoricalPriceBar[] = alpacaBarsRes.data.bars.map((bar) => {
              const dt = new Date(bar.t);
              const formattedDate = `${String(dt.getUTCMonth() + 1).padStart(2, "0")}/${String(
                dt.getUTCDate()
              ).padStart(2, "0")}/${dt.getUTCFullYear()}`;
              const formattedTime = `${String(dt.getUTCHours()).padStart(2, "0")}:00`;
              return {
                date: formattedDate,
                time: formattedTime,
                open: bar.o,
                high: bar.h,
                low: bar.l,
                close: bar.c,
                volume: bar.v,
                rawTimestamp: dt.getTime(),
              };
            });

            const history = deduplicateAndSortHistoricalBars(mappedBars);
            if (history.length > 0) {
              const tradingDays = countDistinctTradingDays(history);
              const entry = {
                timestamp: now,
                history,
                provider: "Alpaca (1Hour, IEX)",
                tradingDays,
                warning: "Data provided by Alpaca Market Data (IEX feed only, not consolidated US market volume).",
                volumeScope: "IEX_ONLY",
                isConsolidatedVolume: false,
              };
              setHpHistoryCache(symbol, entry);
              return res.json({
                success: true,
                symbol,
                interval: "60m",
                provider: entry.provider,
                tradingDays,
                totalRecords: history.length,
                history,
                warning: entry.warning,
                volumeScope: "IEX_ONLY",
                isConsolidatedVolume: false,
                alpacaRequestId: alpacaBarsRes.requestId || undefined,
                isCached: false,
              });
            }
          } else if (alpacaBarsRes.error) {
            alpacaHistoryError = alpacaBarsRes.error;
          }
        } catch (alpacaErr: any) {
          alpacaHistoryError = redactErrorMessage(alpacaErr, "Alpaca history request failed.");
        }
      }

      // Preserve previously cached valid historical data rather than replacing it with an empty response
      if (cached && cached.history.length > 0) {
        return res.json({
          success: true,
          symbol,
          interval: "60m",
          provider: cached.provider,
          tradingDays: cached.tradingDays,
          totalRecords: cached.history.length,
          history: cached.history,
          warning: "Live historical refresh unavailable. Serving last valid cached dataset.",
          isCached: true,
        });
      }

      return res.json({
        success: false,
        symbol,
        interval: "60m",
        error: alpacaHistoryError || avResult.error || yahooError || `No historical data returned for "${symbol}".`,
        history: [],
      });
    }

    // Daily adjusted-close 2-year history mode for Correlation Analyzer (reuses Yahoo Finance chart API)
    if (interval === "daily_adj") {
      const now = Date.now();
      const cached = dailyAdjHistoryCache.get(symbol);
      if (!force && cached && now - cached.timestamp < DAILY_ADJ_CACHE_TTL_MS) {
        return res.json({
          success: true,
          symbol: cached.symbol,
          resolvedSymbol: cached.resolvedSymbol,
          name: cached.name,
          instrumentType: cached.instrumentType,
          exchange: cached.exchange,
          currency: cached.currency,
          interval: "1d",
          priceBasis: cached.priceBasis,
          adjustedCloseAvailable: cached.adjustedCloseAvailable,
          earliestDate: cached.earliestDate,
          latestDate: cached.latestDate,
          totalRecords: cached.bars.length,
          bars: cached.bars,
          isCached: true,
        });
      }

      const fetchYahooDailyAdj = async (targetYfSymbol: string) => {
        const yfUrl = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
          targetYfSymbol
        )}?interval=1d&range=2y`;
        return fetch(yfUrl, {
          headers: {
            "User-Agent": YAHOO_UA,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(12_000),
        });
      };

      try {
        let yfSymbol = mapToYahooSymbol(symbol);
        let yfResponse = await fetchYahooDailyAdj(yfSymbol);

        if (yfResponse.status === 404) {
          const searchRes = await fetchYahooSearch(symbol, 5, 0);
          const resolved = findValidYahooSearchEquity(searchRes.quotes, symbol, yfSymbol)?.symbol;
          if (resolved && resolved.toUpperCase() !== yfSymbol.toUpperCase()) {
            yfSymbol = resolved;
            yfResponse = await fetchYahooDailyAdj(yfSymbol);
          }
        }

        if (yfResponse.status === 429) {
          if (cached && cached.bars.length > 0) {
            return res.json({
              success: true,
              symbol: cached.symbol,
              resolvedSymbol: cached.resolvedSymbol,
              name: cached.name,
              instrumentType: cached.instrumentType,
              exchange: cached.exchange,
              currency: cached.currency,
              interval: "1d",
              priceBasis: cached.priceBasis,
              adjustedCloseAvailable: cached.adjustedCloseAvailable,
              earliestDate: cached.earliestDate,
              latestDate: cached.latestDate,
              totalRecords: cached.bars.length,
              bars: cached.bars,
              warning: "Market data rate limit encountered; serving cached historical prices.",
              isCached: true,
            });
          }
          return res.status(429).json({
            success: false,
            symbol,
            rateLimited: true,
            error: "Historical market data provider rate limit reached. Please retry shortly.",
            bars: [],
          });
        }

        if (yfResponse.status === 404) {
          return res.json({
            success: false,
            symbol,
            isInvalidTicker: true,
            error: `Symbol "${symbol}" was not found in the market data directory.`,
            bars: [],
          });
        }

        if (!yfResponse.ok) {
          if (cached && cached.bars.length > 0) {
            return res.json({
              success: true,
              symbol: cached.symbol,
              resolvedSymbol: cached.resolvedSymbol,
              name: cached.name,
              instrumentType: cached.instrumentType,
              exchange: cached.exchange,
              currency: cached.currency,
              interval: "1d",
              priceBasis: cached.priceBasis,
              adjustedCloseAvailable: cached.adjustedCloseAvailable,
              earliestDate: cached.earliestDate,
              latestDate: cached.latestDate,
              totalRecords: cached.bars.length,
              bars: cached.bars,
              warning: "Live historical refresh unavailable; serving cached daily prices.",
              isCached: true,
            });
          }
          return res.json({
            success: false,
            symbol,
            error: `Historical market data provider returned HTTP ${yfResponse.status} for "${symbol}".`,
            bars: [],
          });
        }

        const yfData = await yfResponse.json();
        const result = yfData?.chart?.result?.[0];
        const meta = result?.meta;
        if (!result || !isValidYahooChartMeta(meta)) {
          return res.json({
            success: false,
            symbol,
            isInvalidTicker: true,
            error: `No valid security metadata returned for "${symbol}".`,
            bars: [],
          });
        }

        const instrumentType = String(meta?.instrumentType || "EQUITY").toUpperCase();
        if (!VALID_SECURITY_TYPES.has(instrumentType)) {
          return res.json({
            success: false,
            symbol,
            unsupported: true,
            instrumentType,
            error: `Instrument "${symbol}" (${instrumentType}) is not supported for daily correlation analysis.`,
            bars: [],
          });
        }

        const extracted = extractYahooDailyAdjustedBars(result);
        if (extracted.bars.length === 0) {
          return res.json({
            success: false,
            symbol,
            error: `No daily historical closing prices are available for "${symbol}".`,
            bars: [],
          });
        }

        const resolvedName = String(meta?.longName || meta?.shortName || symbol).trim();
        const exchange = String(meta?.fullExchangeName || meta?.exchangeName || "US").trim();
        const currency = String(meta?.currency || "USD").trim();
        const earliestDate = extracted.bars[0]?.date || null;
        const latestDate = extracted.bars[extracted.bars.length - 1]?.date || null;

        const entry: DailyAdjCacheEntry = {
          timestamp: now,
          symbol,
          resolvedSymbol: yfSymbol,
          name: resolvedName,
          instrumentType,
          exchange,
          currency,
          priceBasis: extracted.priceBasis,
          adjustedCloseAvailable: extracted.adjustedCloseAvailable,
          bars: extracted.bars,
          earliestDate,
          latestDate,
        };
        setDailyAdjHistoryCache(symbol, entry);

        return res.json({
          success: true,
          symbol: entry.symbol,
          resolvedSymbol: entry.resolvedSymbol,
          name: entry.name,
          instrumentType: entry.instrumentType,
          exchange: entry.exchange,
          currency: entry.currency,
          interval: "1d",
          priceBasis: entry.priceBasis,
          adjustedCloseAvailable: entry.adjustedCloseAvailable,
          earliestDate: entry.earliestDate,
          latestDate: entry.latestDate,
          totalRecords: entry.bars.length,
          bars: entry.bars,
          isCached: false,
        });
      } catch (err: any) {
        if (cached && cached.bars.length > 0) {
          return res.json({
            success: true,
            symbol: cached.symbol,
            resolvedSymbol: cached.resolvedSymbol,
            name: cached.name,
            instrumentType: cached.instrumentType,
            exchange: cached.exchange,
            currency: cached.currency,
            interval: "1d",
            priceBasis: cached.priceBasis,
            adjustedCloseAvailable: cached.adjustedCloseAvailable,
            earliestDate: cached.earliestDate,
            latestDate: cached.latestDate,
            totalRecords: cached.bars.length,
            bars: cached.bars,
            warning: "Live historical refresh failed; serving last valid cached daily prices.",
            isCached: true,
          });
        }
        const safeMsg = redactErrorMessage(err, `Failed to retrieve daily history for "${symbol}".`);
        return res.json({
          success: false,
          symbol,
          error: safeMsg,
          bars: [],
        });
      }
    }

    const cfg = isDetection
      ? MARKET_HISTORY_DETECTION_MAP[interval] || MARKET_HISTORY_DETECTION_MAP["1h"]
      : MARKET_HISTORY_INTERVAL_MAP[interval] || MARKET_HISTORY_INTERVAL_MAP["1h"];

    const fetchChartForSymbol = async (targetYfSymbol: string) => {
      const yfUrl = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(targetYfSymbol)}?interval=${cfg.yfInterval}&range=${cfg.yfRange}&events=splits`;
      return fetch(yfUrl, {
        headers: {
          'User-Agent': YAHOO_UA
        }
      });
    };

    let yfSymbol = mapToYahooSymbol(symbol);
    let yfResponse = await fetchChartForSymbol(yfSymbol);

    // If Yahoo returned 404, only resolve if search confirms an exact security match
    if (yfResponse.status === 404) {
      const searchRes = await fetchYahooSearch(symbol, 5, 0);
      const resolved = findValidYahooSearchEquity(searchRes.quotes, symbol, yfSymbol)?.symbol;
      if (resolved && resolved.toUpperCase() !== yfSymbol.toUpperCase()) {
        yfSymbol = resolved;
        yfResponse = await fetchChartForSymbol(yfSymbol);
      }
    }

    if (yfResponse.status === 404) {
      console.log(`Yahoo Finance returned 404 for symbol "${symbol}" (${yfSymbol})`);
      return res.json({
        success: false,
        error: `No market chart data found for symbol "${symbol}".`,
        history: []
      });
    }

    if (!yfResponse.ok) {
      console.log(`Yahoo Finance history status ${yfResponse.status} for ${yfSymbol}`);
      return res.json({
        success: false,
        error: `Yahoo Finance returned status ${yfResponse.status}`,
        history: []
      });
    }

    const yfData = await yfResponse.json();
    const result = yfData?.chart?.result?.[0];
    if (!result) {
      return res.json({ success: false, error: "No historical data returned.", history: [] });
    }

    const tz = result?.meta?.exchangeTimezoneName || "America/New_York";
    const splits = extractYahooSplits(result, tz);

    let supplementalBars: any[] | undefined;
    let dataQuality: 'complete' | 'recovered' | 'incomplete' | 'stale' = 'complete';
    let dataNotice: string | null = null;
    let recoveredCount = 0;

    const isDailyInterval = interval === "1M" || interval === "3M" || interval === "6M" || interval === "1Y";

    if (isDailyInterval) {
      // Check if primary daily bars are incomplete/missing near regularMarketTime
      const rawTimestamps: number[] = Array.isArray(result.timestamp) ? result.timestamp : [];
      const quote = result.indicators?.quote?.[0] || {};
      const closes: any[] = Array.isArray(quote.close) ? quote.close : [];

      let hasTrailingNulls = false;
      const tailLen = Math.min(rawTimestamps.length, 10);
      for (let i = rawTimestamps.length - tailLen; i < rawTimestamps.length; i++) {
        if (closes[i] === null || closes[i] === undefined || !Number.isFinite(closes[i])) {
          hasTrailingNulls = true;
          break;
        }
      }

      const marketAnchorTs = resolveHistoricalWindowAnchorTimestamp(result, Math.floor(Date.now() / 1000));
      const validDailyTimestamps: number[] = [];
      for (let i = 0; i < rawTimestamps.length; i++) {
        if (
          typeof rawTimestamps[i] === 'number' &&
          typeof quote.open?.[i] === 'number' &&
          typeof quote.close?.[i] === 'number' &&
          Number.isFinite(quote.close[i])
        ) {
          validDailyTimestamps.push(rawTimestamps[i]);
        }
      }
      const latestValidDailyTs = validDailyTimestamps.length > 0
        ? validDailyTimestamps[validDailyTimestamps.length - 1]
        : 0;

      const isStaleBeforeRecovery = marketAnchorTs
        ? isHistoricalDataStale(latestValidDailyTs, marketAnchorTs, tz)
        : false;

      if (hasTrailingNulls || isStaleBeforeRecovery) {
        // Attempt fallback recovery via Yahoo Finance hourly historical bars
        // Use range=3mo to guarantee full coverage of the entire 1M (31-day) window
        try {
          const hourlyUrl = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
            yfSymbol
          )}?interval=1h&range=3mo&events=splits`;
          const hourlyResp = await fetch(hourlyUrl, {
            headers: {
              'User-Agent': YAHOO_UA,
            },
            signal: AbortSignal.timeout(10_000),
          });
          if (hourlyResp.ok) {
            const hourlyData = await hourlyResp.json();
            const hourlyResult = hourlyData?.chart?.result?.[0];
            if (hourlyResult) {
              const reconstructed = reconstructDailyBarsFromHourly(hourlyResult, '1M', tz);
              if (reconstructed.length > 0) {
                supplementalBars = reconstructed;
                recoveredCount = reconstructed.length;
                dataQuality = 'recovered';
                dataNotice = 'Historical sessions recovered from verified regular-session hourly observations.';
              }
            }
          }
        } catch {
          // If hourly fallback fails or times out, proceed to evaluate remaining coverage
        }

        if (!supplementalBars || supplementalBars.length === 0) {
          dataQuality = isStaleBeforeRecovery ? 'stale' : 'incomplete';
          dataNotice = 'Recent historical trading sessions are unpopulated by primary provider.';
        }
      }
    }

    if (isDetection) {
      // 1. Extract raw continuous bars (extractYahooBars returns newest first)
      const rawDetectionBars = extractYahooBars(result, interval, {
        preserveAll: true,
        supplementalBars: interval === "1M" ? undefined : supplementalBars,
      });

      // 2. Sort strictly chronologically (oldest first)
      const chronBars = [...rawDetectionBars].reverse();

      // 3. Drop pre-split bars so detection never encounters artificial split gaps
      const postSplitBars = filterPreSplitBars(chronBars, splits);

      // 4. Exclude isMarketCloseSnapshot and the unclosed/forming final bar
      const closedBars = filterClosedDetectionBars(postSplitBars, result.meta, interval);

      // 5. Cap at targetBars (taking the most recent 120-200 contiguous bars)
      const targetCount = (cfg as any).targetBars || 180;
      const slicedBars =
        closedBars.length > targetCount
          ? closedBars.slice(closedBars.length - targetCount)
          : closedBars;

      return res.json({
        success: true,
        symbol,
        interval,
        isDetection: true,
        history: slicedBars,
        dataQuality: 'complete',
        dataNotice: null,
        splits,
        provider: 'Yahoo Finance (Contiguous Detection)',
      });
    }

    const history = extractYahooBars(result, interval, {
      windowSeconds: (cfg as any).windowSeconds,
      todayOnly: (cfg as any).todayOnly,
      maxBars: (cfg as any).maxBars,
      evenlySample: (cfg as any).evenlySample ?? true,
      supplementalBars,
    });

    // Check final staleness against the latest surviving bar returned
    if (history.length > 0 && isDailyInterval && dataQuality !== 'recovered') {
      const latestBarTs = history[0].timestamp; // newest is at index 0
      const anchorTs = resolveHistoricalWindowAnchorTimestamp(result, Math.floor(Date.now() / 1000));
      if (anchorTs && isHistoricalDataStale(latestBarTs, anchorTs, tz)) {
        dataQuality = 'stale';
        dataNotice = `Historical price series ends on ${new Date(latestBarTs * 1000).toLocaleDateString('en-US', {
          timeZone: tz,
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })}.`;
      }
    }

    return res.json({
      success: true,
      symbol,
      interval,
      history,
      dataQuality,
      dataNotice,
      splits,
      provider: dataQuality === 'recovered' ? 'Yahoo Finance (Aggregated Hourly Fallback)' : 'Yahoo Finance',
    });
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Unable to fetch market history.");
    console.log("History endpoint handled gracefully:", safeMsg);
    return res.json({ success: false, error: safeMsg, history: [] });
  }
});

// Security search endpoint by ticker or company/instrument name (reuses Yahoo Finance search)
app.get("/api/market/search", async (req, res) => {
  try {
    const rawQuery = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!rawQuery) {
      return res.json({ success: true, results: [] });
    }
    const queryKey = rawQuery.toUpperCase();
    const now = Date.now();
    const cached = marketSearchCache.get(queryKey);
    if (cached && now - cached.timestamp < MARKET_SEARCH_CACHE_TTL_MS) {
      return res.json({ success: true, results: cached.results, isCached: true });
    }

    const merged: Array<{
      symbol: string;
      name: string;
      instrumentType: string;
      exchange: string;
      supported: boolean;
    }> = [];
    const seen = new Set<string>();

    // Match terminal benchmark/commodity/index/crypto aliases first
    for (const alias of MARKET_SEARCH_ALIASES) {
      const matched =
        alias.symbol === queryKey ||
        alias.aliases.some((a) => a.includes(queryKey) || queryKey.includes(a)) ||
        alias.name.toUpperCase().includes(queryKey);
      if (matched && !seen.has(alias.symbol)) {
        seen.add(alias.symbol);
        merged.push({
          symbol: alias.symbol,
          name: alias.name,
          instrumentType: alias.instrumentType,
          exchange: alias.exchange,
          supported: true,
        });
      }
    }

    const searchRes = await fetchYahooSearchDetailed(rawQuery, 10, 0);
    if (searchRes.ok) {
      for (const item of searchRes.quotes) {
        if (!item || typeof item !== "object") continue;
        if (item.isYahooFinance === false) continue;
        const sym = typeof item.symbol === "string" ? item.symbol.toUpperCase().trim() : "";
        if (!sym || seen.has(sym)) continue;
        const quoteType = String(item.quoteType || "").toUpperCase().trim();
        const name = String(item.longname || item.shortname || sym).trim();
        const exchange = String(item.exchDisp || item.exchange || "US").trim();
        const supported = VALID_SECURITY_TYPES.has(quoteType);

        seen.add(sym);
        merged.push({
          symbol: sym,
          name,
          instrumentType: quoteType || "UNKNOWN",
          exchange,
          supported,
        });
        if (merged.length >= 10) break;
      }
    }

    if (searchRes.ok) {
      if (marketSearchCache.size >= MAX_MARKET_SEARCH_CACHE_ENTRIES) {
        const oldest = marketSearchCache.keys().next().value;
        if (oldest) marketSearchCache.delete(oldest);
      }
      marketSearchCache.set(queryKey, { timestamp: now, results: merged });
    }

    return res.json({ success: true, results: merged, isCached: false });
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Unable to search securities.");
    return res.json({ success: false, error: safeMsg, results: [] });
  }
});

// Batch portfolio security metadata endpoint (price + name + verified sector/industry; reuses Yahoo chart/search & quoteCache)
const portfolioMetaCache = new Map<string, { timestamp: number; data: PortfolioSecurityMetadata }>();
const PORTFOLIO_META_CACHE_TTL_MS = 10 * 60 * 1000;
const PORTFOLIO_PRICE_FRESH_TTL_MS = 60 * 1000;
const MAX_PORTFOLIO_META_CACHE = 400;

async function resolveSinglePortfolioMetadata(
  rawSymbol: string,
  force = false
): Promise<PortfolioSecurityMetadata> {
  const sym = rawSymbol.toUpperCase().trim();
  const now = Date.now();
  const cachedMeta = portfolioMetaCache.get(sym);

  if (
    !force &&
    cachedMeta &&
    now - cachedMeta.timestamp < PORTFOLIO_PRICE_FRESH_TTL_MS
  ) {
    return cachedMeta.data;
  }

  const yfSymbol = mapToYahooSymbol(sym);

  // 1. Live price & basic instrument info (reuse existing quoteCache when fresh)
  let price: number | null = null;
  let prevClose: number | null = null;
  let changePercent: number | null = null;
  let name = cachedMeta?.data.name || sym;
  let exchange = cachedMeta?.data.exchange || "";
  let instrumentType = cachedMeta?.data.instrumentType || "EQUITY";
  let chartValid = false;

  const existingQuote = quoteCache[sym];
  if (!force && existingQuote && now - existingQuote.timestamp < CACHE_TTL_MS) {
    const q = existingQuote.quote;
    if (typeof q?.price === "number" && Number.isFinite(q.price) && q.price > 0) {
      price = q.price;
      prevClose = typeof q.prevClose === "number" && Number.isFinite(q.prevClose) ? q.prevClose : null;
      changePercent =
        typeof q.changePercent === "number" && Number.isFinite(q.changePercent) ? q.changePercent : null;
      name = String(q.name || name).trim() || sym;
      exchange = String(q.exchange || exchange).trim();
      instrumentType = String(q.instrumentType || instrumentType).toUpperCase();
      chartValid = true;
    }
  }

  if (!chartValid) {
    try {
      const yfUrl = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
        yfSymbol
      )}?interval=1d&range=5d`;
      const yfResp = await fetch(yfUrl, {
        headers: { "User-Agent": YAHOO_UA, Accept: "application/json" },
        signal: AbortSignal.timeout(8_000),
      });
      if (yfResp.ok) {
        const yfData = await yfResp.json();
        const result = yfData?.chart?.result?.[0];
        if (result && isValidYahooChartMeta(result.meta)) {
          const meta = result.meta;
          chartValid = true;
          const p =
            typeof meta.regularMarketPrice === "number" && Number.isFinite(meta.regularMarketPrice) && meta.regularMarketPrice > 0
              ? meta.regularMarketPrice
              : null;
          const pc =
            typeof meta.regularMarketPreviousClose === "number" && Number.isFinite(meta.regularMarketPreviousClose)
              ? meta.regularMarketPreviousClose
              : typeof meta.chartPreviousClose === "number" && Number.isFinite(meta.chartPreviousClose)
              ? meta.chartPreviousClose
              : null;
          price = p;
          prevClose = pc;
          changePercent =
            p !== null && pc !== null && pc > 0
              ? Number((((p - pc) / pc) * 100).toFixed(2))
              : null;
          name = String(meta.longName || meta.shortName || name || sym).trim();
          exchange = String(meta.fullExchangeName || meta.exchangeName || exchange || "").trim().toUpperCase();
          if (typeof meta.instrumentType === "string" && meta.instrumentType.trim()) {
            instrumentType = meta.instrumentType.trim().toUpperCase();
          }
        }
      }
    } catch {
      // Fall through to search/cached metadata
    }
  }

  // 2. Sector & industry classification (cached for 10 min; reuse Yahoo Search without inventing missing values)
  let sector: string | null = cachedMeta?.data.sector ?? null;
  let gicsSectorId = cachedMeta?.data.gicsSectorId ?? null;
  let industry: string | null = cachedMeta?.data.industry ?? null;
  let classificationMethod: PortfolioSecurityMetadata["classificationMethod"] =
    cachedMeta?.data.classificationMethod ?? "unavailable";
  let searchValid = Boolean(cachedMeta?.data.valid);

  const needsClassificationRefresh =
    force || !cachedMeta || now - cachedMeta.timestamp >= PORTFOLIO_META_CACHE_TTL_MS;

  if (needsClassificationRefresh) {
    const searchRes = await fetchYahooSearchDetailed(sym, 6, 0);
    const matched = searchRes.ok
      ? searchRes.quotes.find((q: any) => {
          if (!q || typeof q !== "object" || q.isYahooFinance === false) return false;
          const qSym = String(q.symbol || "").toUpperCase().trim();
          return qSym === sym || qSym === yfSymbol.toUpperCase();
        })
      : null;

    if (matched) {
      const qType = String(matched.quoteType || "").toUpperCase().trim();
      if (VALID_SECURITY_TYPES.has(qType)) {
        searchValid = true;
        instrumentType = qType || instrumentType;
        name = String(matched.longname || matched.shortname || name || sym).trim();
        exchange = String(matched.exchDisp || matched.exchange || exchange || "").trim().toUpperCase();
      }

      const rawSector = typeof matched.sectorDisp === "string" && matched.sectorDisp.trim()
        ? matched.sectorDisp.trim()
        : typeof matched.sector === "string" && matched.sector.trim()
        ? matched.sector.trim()
        : null;
      const rawIndustry = typeof matched.industryDisp === "string" && matched.industryDisp.trim()
        ? matched.industryDisp.trim()
        : typeof matched.industry === "string" && matched.industry.trim()
        ? matched.industry.trim()
        : null;

      const directSectorId = matchDirectSectorEtf(name, sym);
      if (directSectorId) {
        gicsSectorId = directSectorId;
        sector = SECTOR_BY_ID[directSectorId].name;
        industry = rawIndustry || `${SECTOR_BY_ID[directSectorId].name} Sector ETF`;
        classificationMethod = "sector_etf";
      } else if (
        qType === "ETF" ||
        qType === "MUTUALFUND" ||
        qType === "INDEX" ||
        isBroadMarketOrMultiSectorFund(name)
      ) {
        gicsSectorId = null;
        sector = null;
        industry = null;
        classificationMethod = "unclassified_fund";
      } else if (rawSector) {
        const mappedGics = mapMarketSectorToGicsSector(rawSector);
        gicsSectorId = mappedGics;
        sector = mappedGics ? SECTOR_BY_ID[mappedGics].name : rawSector;
        industry = rawIndustry;
        classificationMethod = "yahoo_search";
      } else {
        gicsSectorId = null;
        sector = null;
        industry = null;
        classificationMethod = "unavailable";
      }
    } else if (chartValid) {
      const directSectorId = matchDirectSectorEtf(name, sym);
      if (directSectorId) {
        gicsSectorId = directSectorId;
        sector = SECTOR_BY_ID[directSectorId].name;
        industry = `${SECTOR_BY_ID[directSectorId].name} Sector ETF`;
        classificationMethod = "sector_etf";
      } else if (
        instrumentType === "ETF" ||
        instrumentType === "MUTUALFUND" ||
        instrumentType === "INDEX" ||
        isBroadMarketOrMultiSectorFund(name)
      ) {
        classificationMethod = "unclassified_fund";
      } else {
        classificationMethod = "unavailable";
      }
    }
  }

  const valid = chartValid || searchValid;
  const record: PortfolioSecurityMetadata = {
    symbol: sym,
    valid,
    name: valid ? name : sym,
    exchange,
    instrumentType,
    price,
    prevClose,
    changePercent,
    sector,
    gicsSectorId,
    industry,
    classificationMethod,
    fetchedAt: new Date(now).toISOString(),
    error: valid ? null : `Symbol "${sym}" could not be verified as a valid market security.`,
  };

  if (valid) {
    if (portfolioMetaCache.size >= MAX_PORTFOLIO_META_CACHE) {
      const oldest = portfolioMetaCache.keys().next().value;
      if (oldest) portfolioMetaCache.delete(oldest);
    }
    portfolioMetaCache.set(sym, { timestamp: now, data: record });
  }

  return record;
}

app.get("/api/portfolio/metadata", async (req, res) => {
  try {
    const rawSymbols = typeof req.query.symbols === "string" ? req.query.symbols : "";
    const force = req.query.force === "true";
    const parsedSymbols = Array.from(
      new Set(
        rawSymbols
          .split(",")
          .map((s) => s.toUpperCase().trim())
          .filter((s) => /^[A-Z0-9^][A-Z0-9.-]{0,11}$/.test(s))
      )
    ).slice(0, 40);

    if (parsedSymbols.length === 0) {
      return res.json({ success: true, metadata: {} });
    }

    // Bounded concurrency of 6 to stay polite to upstream Yahoo endpoints
    const results = new Array<PortfolioSecurityMetadata>(parsedSymbols.length);
    let cursor = 0;
    const worker = async () => {
      while (cursor < parsedSymbols.length) {
        const idx = cursor++;
        results[idx] = await resolveSinglePortfolioMetadata(parsedSymbols[idx], force);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(6, parsedSymbols.length) }, () => worker())
    );

    const metadata: Record<string, PortfolioSecurityMetadata> = {};
    for (const item of results) {
      metadata[item.symbol] = item;
    }

    return res.json({
      success: true,
      metadata,
      benchmarkSectorWeightsAvailable: false,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Unable to retrieve portfolio security metadata.");
    return res.status(500).json({ success: false, error: safeMsg, metadata: {} });
  }
});

// FRED API: Global Economic Indicators, US Macro Benchmarks, and Release Calendar
app.get("/api/fred/economics", async (req, res) => {
  try {
    const apiKey = getFredApiKey();
    if (!apiKey) {
      return res.json({
        success: false,
        requiresKey: true,
        error: "FRED_API_KEY is not configured. Add FRED_API_KEY to AI Studio Secrets or .env.",
        indicators: [],
        macroMetrics: [],
        releases: [],
      });
    }

    const force = req.query.force === "true";
    const data = await fetchLiveFredEconomics(apiKey, force);
    return res.json({
      success: true,
      ...data,
    });
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Failed to retrieve FRED macroeconomic data.");
    console.error("FRED economics error:", safeMsg);
    return res.json({
      success: false,
      error: safeMsg,
      indicators: [],
      macroMetrics: [],
      releases: [],
    });
  }
});

// FRED API: Federal Reserve H.10 Daily Spot Exchange Rates
app.get("/api/fred/currencies", async (req, res) => {
  try {
    const apiKey = getFredApiKey();
    if (!apiKey) {
      return res.json({
        success: false,
        requiresKey: true,
        error: "FRED_API_KEY is not configured. Add FRED_API_KEY to AI Studio Secrets or .env.",
        currencies: [],
      });
    }

    const now = Date.now();
    const force = req.query.force === "true";
    if (!force && fredCurrenciesCache && now - fredCurrenciesCache.timestamp < FRED_CACHE_TTL_MS) {
      return res.json({
        success: true,
        ...fredCurrenciesCache.data,
        isCached: true,
      });
    }

    const fxSeries = [
      { pair: "EUR/USD", seriesId: "DEXUSEU" },
      { pair: "USD/JPY", seriesId: "DEXJPUS" },
      { pair: "GBP/USD", seriesId: "DEXUSUK" },
      { pair: "AUD/USD", seriesId: "DEXUSAL" },
      { pair: "USD/CAD", seriesId: "DEXCAUS" },
    ];

    const results = await Promise.all(
      fxSeries.map(async ({ pair, seriesId }) => {
        try {
          const obs = await fetchFredObservations(seriesId, apiKey, { units: "lin", limit: 5 });
          if (obs.length === 0) return null;
          const latest = obs[0];
          const prev = obs[1] || latest;
          return {
            pair,
            seriesId,
            rate: latest.value,
            prevRate: prev.value,
            change: parseFloat((latest.value - prev.value).toFixed(4)),
            date: latest.date,
          };
        } catch (err: any) {
          console.warn(
            `FRED FX ${seriesId} error:`,
            redactErrorMessage(err, "FRED FX series error.", { extraSecrets: [apiKey] })
          );
          return null;
        }
      })
    );

    const currencies = results.filter(Boolean);
    const payload = {
      currencies,
      fetchedAt: new Date().toISOString(),
    };
    fredCurrenciesCache = { timestamp: now, data: payload };

    return res.json({
      success: true,
      ...payload,
      isCached: false,
    });
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Failed to retrieve FRED FX rates.");
    console.error("FRED currencies error:", safeMsg);
    return res.json({
      success: false,
      error: safeMsg,
      currencies: [],
    });
  }
});

// FRED H.10 + BIS Central Bank Policy Rates: Comprehensive FX Market Intelligence Workspace
app.get("/api/fred/fx-intelligence", async (req, res) => {
  try {
    const apiKey = getFredApiKey();
    const force = req.query.force === "true";
    const now = Date.now();

    // Central bank policy rates come primarily from public BIS WS_CBPOL daily feed
    // (with FRED fallback when configured), so they can load even if FRED_API_KEY is absent.
    const centralBankPromise = fetchCentralBankPolicyRates(apiKey, force);

    if (!apiKey) {
      const cbData = await centralBankPromise;
      return res.json({
        success: false,
        requiresKey: true,
        error: "FRED_API_KEY is not configured. Add FRED_API_KEY to AI Studio Secrets or .env.",
        fetchedAt: null,
        isCached: false,
        currencies: [],
        pairHistories: [],
        usdIndex: null,
        centralBanks: cbData.centralBanks,
        centralBanksFetchedAt: cbData.fetchedAt,
        centralBanksSource: cbData.source,
        centralBanksError: cbData.error,
      });
    }

    if (
      !force &&
      fredFxIntelligenceCache &&
      now - fredFxIntelligenceCache.timestamp < FRED_CACHE_TTL_MS
    ) {
      const cbData = await centralBankPromise;
      return res.json({
        success: true,
        ...fredFxIntelligenceCache.data,
        centralBanks: cbData.centralBanks,
        centralBanksFetchedAt: cbData.fetchedAt,
        centralBanksSource: cbData.source,
        centralBanksError: cbData.error,
        isCached: true,
      });
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    // ~5.2 years of business-day observations to cleanly cover 5Y historical window without interpolation
    const observationStart = shiftIsoDate(todayIso, -1900);

    const fxPairSpecs = [
      {
        pair: "EUR/USD",
        baseCurrency: "EUR",
        quoteCurrency: "USD",
        seriesId: "DEXUSEU",
        title: "U.S. Dollars to One Euro",
        isDirectUsdQuote: true,
      },
      {
        pair: "USD/JPY",
        baseCurrency: "USD",
        quoteCurrency: "JPY",
        seriesId: "DEXJPUS",
        title: "Japanese Yen to One U.S. Dollar",
        isDirectUsdQuote: false,
      },
      {
        pair: "GBP/USD",
        baseCurrency: "GBP",
        quoteCurrency: "USD",
        seriesId: "DEXUSUK",
        title: "U.S. Dollars to One U.K. Pound",
        isDirectUsdQuote: true,
      },
      {
        pair: "AUD/USD",
        baseCurrency: "AUD",
        quoteCurrency: "USD",
        seriesId: "DEXUSAL",
        title: "U.S. Dollars to One Australian Dollar",
        isDirectUsdQuote: true,
      },
      {
        pair: "USD/CAD",
        baseCurrency: "USD",
        quoteCurrency: "CAD",
        seriesId: "DEXCAUS",
        title: "Canadian Dollars to One U.S. Dollar",
        isDirectUsdQuote: false,
      },
    ] as const;

    const [pairResults, usdIndexObs, cbData] = await Promise.all([
      Promise.all(
        fxPairSpecs.map(async (spec) => {
          try {
            const rawObs = await fetchFredObservations(spec.seriesId, apiKey, {
              units: "lin",
              limit: 2000,
              observationStart,
              sortOrder: "asc",
            });
            const observations = normalizeFxObservations(rawObs);
            return { ...spec, observations };
          } catch (err: any) {
            console.warn(
              `FRED FX history ${spec.seriesId} error:`,
              redactErrorMessage(err, "FRED FX history error.", { extraSecrets: [apiKey] })
            );
            return { ...spec, observations: [] as Array<{ date: string; value: number }> };
          }
        })
      ),
      (async () => {
        try {
          const rawObs = await fetchFredObservations("DTWEXBGS", apiKey, {
            units: "lin",
            limit: 2000,
            observationStart,
            sortOrder: "asc",
          });
          return normalizeFxObservations(rawObs);
        } catch (err: any) {
          console.warn(
            "FRED DTWEXBGS error:",
            redactErrorMessage(err, "FRED Broad USD Index error.", { extraSecrets: [apiKey] })
          );
          return [] as Array<{ date: string; value: number }>;
        }
      })(),
      centralBankPromise,
    ]);

    const currencies = pairResults
      .map((item) => {
        if (item.observations.length === 0) return null;
        const latest = item.observations[item.observations.length - 1];
        const prev =
          item.observations.length >= 2
            ? item.observations[item.observations.length - 2]
            : latest;
        return {
          pair: item.pair,
          seriesId: item.seriesId,
          rate: latest.value,
          prevRate: prev.value,
          change: parseFloat((latest.value - prev.value).toFixed(4)),
          date: latest.date,
        };
      })
      .filter(Boolean);

    const fetchedAt = new Date().toISOString();
    const fredPayload = {
      currencies,
      pairHistories: pairResults,
      usdIndex: {
        seriesId: "DTWEXBGS",
        name: "Nominal Broad U.S. Dollar Index",
        observations: usdIndexObs,
      },
      fetchedAt,
    };

    fredFxIntelligenceCache = { timestamp: now, data: fredPayload };
    if (currencies.length > 0) {
      fredCurrenciesCache = { timestamp: now, data: { currencies, fetchedAt } };
    }

    return res.json({
      success: true,
      ...fredPayload,
      centralBanks: cbData.centralBanks,
      centralBanksFetchedAt: cbData.fetchedAt,
      centralBanksSource: cbData.source,
      centralBanksError: cbData.error,
      isCached: false,
    });
  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Failed to retrieve FX Market Intelligence data.");
    console.error("FRED FX intelligence error:", safeMsg);
    return res.json({
      success: false,
      error: safeMsg,
      fetchedAt: null,
      currencies: [],
      pairHistories: [],
      usdIndex: null,
      centralBanks: [],
      centralBanksFetchedAt: null,
      centralBanksSource: null,
      centralBanksError: safeMsg,
    });
  }
});

// QUORIX TV: YouTube broadcaster video discovery feed
app.get("/api/quorix-tv/videos", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
    const data = await getQuorixTvVideos(forceRefresh);
    res.json(data);
  } catch (err) {
    console.error("[QUORIX TV] Error fetching broadcaster videos:", err);
    res.status(500).json({ error: "Failed to load QUORIX TV videos" });
  }
});

// QUORIX TV: Ticker-aware approved broadcaster video discovery
app.get("/api/quorix-tv/ticker", async (req, res) => {
  try {
    const ticker = String(req.query.ticker || "").trim();
    if (!ticker) {
      return res.status(400).json({ error: "Missing ticker parameter" });
    }
    const companyName = String(req.query.companyName || "").trim() || undefined;
    const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
    const data = await getQuorixTvTickerVideos(ticker, companyName, forceRefresh);
    res.json(data);
  } catch (err) {
    console.error("[QUORIX TV] Error fetching ticker videos:", err);
    res.status(500).json({ error: "Failed to load QUORIX TV ticker videos" });
  }
});

// QUORIX TV: Related videos from approved broadcasters
app.get("/api/quorix-tv/related", async (req, res) => {
  try {
    const videoId = String(req.query.videoId || "").trim();
    if (!videoId) {
      return res.status(400).json({ error: "Missing videoId parameter" });
    }
    const ticker = String(req.query.ticker || "").trim() || undefined;
    const videos = await getQuorixTvRelatedVideos(videoId, ticker);
    res.json({ videos });
  } catch (err) {
    console.error("[QUORIX TV] Error fetching related videos:", err);
    res.status(500).json({ error: "Failed to load QUORIX TV related videos" });
  }
});

// QUORIX TV: Instant title-first asset identification (no transcript/AI delay)
app.get("/api/quorix-tv/assets/title", async (req, res) => {
  try {
    const videoId = String(req.query.videoId || "").trim();
    const title = String(req.query.title || "").trim();
    if (!videoId) {
      return res.status(400).json({ success: false, error: "videoId is required" });
    }
    const result = await getQuorixTvTitleAssets(videoId, title);
    res.json({ success: true, ...result });
  } catch (err) {
    console.error("[QUORIX TV] Error identifying title assets:", err);
    res.status(500).json({ success: false, status: "error", assets: [] });
  }
});

// QUORIX TV: Audit summary, high-risk videos, and verification records
app.get("/api/quorix-tv/audit", (req, res) => {
  const store = loadAuditStore();
  const records = Object.values(store.records);
  const highRisk = records
    .filter((r) => r.riskScore >= 40)
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, 25);
  res.json({
    success: true,
    lastUpdatedAt: store.lastUpdatedAt,
    totalAudited: records.length,
    verifiedCount: records.filter((r) => r.status === "VERIFIED").length,
    insufficientEvidenceCount: records.filter((r) => r.status === "INSUFFICIENT_EVIDENCE").length,
    errorCount: records.filter((r) => r.status === "AUDIT_ERROR").length,
    highRiskVideos: highRisk,
    records: store.records,
  });
});

// QUORIX TV: Trigger resumable historical library audit
app.post("/api/quorix-tv/audit/run", async (req, res) => {
  try {
    const limit = typeof req.body?.limit === "number" ? req.body.limit : 25;
    const force = req.body?.force === true;
    const result = await runQuorixTvLibraryAudit({ limit, force });
    res.json({
      success: true,
      totalInventory: result.totalInventory,
      newlyAudited: result.newlyAudited,
      totalAudited: result.totalAudited,
    });
  } catch (err) {
    console.error("[QUORIX TV] Audit run failed:", err);
    res.status(500).json({ success: false, error: "Audit run failed" });
  }
});

// QUORIX TV: Progressive timestamped transcript asset discovery
app.get("/api/quorix-tv/assets/transcript", async (req, res) => {
  try {
    const videoId = String(req.query.videoId || "").trim();
    const title = String(req.query.title || "").trim();
    if (!videoId) {
      return res.status(400).json({ success: false, error: "videoId is required" });
    }
    const result = await getQuorixTvProgressiveTranscriptAssets(videoId, title);
    res.json({ success: true, ...result });
  } catch (err) {
    console.error("[QUORIX TV] Error identifying progressive transcript assets:", err);
    res.status(500).json({ success: false, status: "unavailable", assets: [] });
  }
});

// QUORIX TV: AI-powered video asset identification & market data enrichment
app.get("/api/quorix-tv/assets", async (req, res) => {
  try {
    const videoId = String(req.query.videoId || "").trim();
    const title = String(req.query.title || "").trim();
    if (!videoId) {
      return res.status(400).json({ success: false, error: "videoId is required" });
    }
    const result = await getQuorixTvVideoAssets(videoId, title, getAiClient());
    res.json({ success: true, ...result });
  } catch (err) {
    console.error("[QUORIX TV] Error identifying video assets:", err);
    res.status(500).json({ success: false, status: "error", assets: [], error: "Failed to identify video assets" });
  }
});

// QUORIX TV: Refresh quotes & sparklines for already-identified symbols without re-running AI
app.get("/api/quorix-tv/assets/quotes", async (req, res) => {
  try {
    const rawItems = String(req.query.items || "").trim();
    if (!rawItems) {
      return res.json({ success: true, quotes: {} });
    }
    const pairs = rawItems.split(",").map((entry) => {
      const [sym, cat] = entry.split(":");
      return {
        symbol: (sym || "").toUpperCase().trim(),
        category: (cat === "ETF" || cat === "FUND" || cat === "CRYPTO" ? cat : "STOCK") as AssetCategory,
      };
    }).filter((p) => p.symbol);

    const entries = await Promise.all(
      pairs.map(async (p) => {
        const quote = await fetchAssetQuoteAndSparkline(p.symbol, p.category);
        return [p.symbol, quote] as const;
      })
    );

    const quotes: Record<string, Awaited<ReturnType<typeof fetchAssetQuoteAndSparkline>>> = {};
    for (const [sym, quote] of entries) {
      if (quote) quotes[sym] = quote;
    }
    res.json({ success: true, quotes });
  } catch (err) {
    console.error("[QUORIX TV] Error refreshing asset quotes:", err);
    res.status(500).json({ success: false, quotes: {} });
  }
});

// QUORIX TV: Proxy verified broadcaster channel artwork to avoid browser ORB blocks
app.get("/api/quorix-tv/avatar", async (req, res) => {
  try {
    const channelId = String(req.query.channelId || "").trim();
    if (!channelId) {
      return res.status(400).end();
    }
    const avatarUrl = await getQuorixTvChannelAvatarUrl(channelId);
    if (!avatarUrl) {
      return res.status(404).end();
    }
    const upstream = await fetch(avatarUrl, { signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) {
      return res.status(404).end();
    }
    const contentType = upstream.headers.get("content-type") || "image/jpeg";
    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(buffer);
  } catch {
    res.status(404).end();
  }
});

// Proxy endpoint for Polymarket API focused on individual stocks, earnings, equities, and market catalysts
app.get("/api/polymarket/events", async (req, res) => {
  try {
    const search = ((req.query.search as string) || "").trim();
    const tickerParam = ((req.query.ticker as string) || "").trim();
    const companyNameParam = ((req.query.companyName as string) || "").trim();
    const category = ((req.query.category as string) || "Stocks").trim();
    const limitNum = Math.min(50, Math.max(10, parseInt(String(req.query.limit || "30"), 10) || 30));
    const effectiveTicker = resolveTickerFromQuery(tickerParam, search);

    const fetchGammaByTag = async (tagSlug: string, tagLimit: number): Promise<any[]> => {
      try {
        const url = `https://gamma-api.polymarket.com/events?active=true&closed=false&limit=${tagLimit}&order=volume&ascending=false&tag_slug=${encodeURIComponent(tagSlug)}`;
        const r = await fetch(url);
        if (!r.ok) return [];
        const json = await r.json();
        return Array.isArray(json) ? json : [];
      } catch {
        return [];
      }
    };

    const fetchGammaSearch = async (query: string, searchLimit: number): Promise<any[]> => {
      const searchUrl = `https://gamma-api.polymarket.com/public-search?q=${encodeURIComponent(query)}&events_status=active&limit_per_type=${searchLimit}`;
      const r = await fetch(searchUrl);
      if (!r.ok) {
        throw new Error(`Polymarket search returned status ${r.status}`);
      }
      const json = await r.json();
      return Array.isArray(json?.events) ? json.events : [];
    };

    const getTagSlugs = (ev: any): string[] => {
      if (!Array.isArray(ev?.tags)) return [];
      return ev.tags.map((t: any) => String(t?.slug || t?.label || "").toLowerCase()).filter(Boolean);
    };

    const classifyEvent = (ev: any): string => {
      const slugs = getTagSlugs(ev);
      if (slugs.includes("earnings")) return "Earnings";
      if (slugs.includes("ipos") || slugs.includes("ipo") || slugs.includes("acquisitions")) return "IPOs & M&A";
      if (slugs.includes("big-tech") || slugs.includes("ai") || slugs.includes("tech")) return "Big Tech & AI";
      if (slugs.includes("fed-rates") || slugs.includes("fed") || slugs.includes("fomc")) return "Fed & Macro";
      if (slugs.includes("stocks") || slugs.includes("equities") || slugs.includes("multi-strikes") || slugs.includes("hit-price") || slugs.includes("market-cap")) return "Stocks";
      if (slugs.includes("economy") || slugs.includes("economic-policy")) return "Fed & Macro";
      return "Stocks";
    };

    const isEquityOrMarketRelevant = (ev: any, allowMacro = false): boolean => {
      if (!ev || ev.closed === true || ev.active === false) return false;
      const slugs = getTagSlugs(ev);
      const title = String(ev.title || "").toLowerCase();

      const hasStockTag = slugs.some((s) =>
        ["stocks", "equities", "earnings", "market-cap", "hit-price", "multi-strikes", "ipos", "ipo", "acquisitions", "big-tech", "corporate-financials"].includes(s)
      );
      const hasPoliticalTag = slugs.some((s) =>
        ["politics", "elections", "geopolitics", "diplomacy-ceasefire", "sports", "ukraine", "iran", "senate", "congress", "presidential-election"].includes(s)
      );

      // Block pure politics/geopolitics/sports unless explicitly equity-tagged
      if (hasPoliticalTag && !hasStockTag) return false;
      if (/\b(election|senate|president|trump|biden|macron|ukrain|ceasefire|military|nato|tariff|indiana enacts)\b/i.test(title) && !hasStockTag) {
        return false;
      }

      if (allowMacro) return true;
      // In stock-first mode, avoid general political/crypto noise unless matched by stock/tech/earnings tags
      if (!hasStockTag && slugs.includes("crypto") && !/\b(mstr|microstrategy|coin|coinbase|hood|robinhood|mara|riot)\b/i.test(title)) {
        return false;
      }
      return true;
    };

    let rawEvents: any[] = [];
    let resolvedCompanyName: string | null = null;

    if (effectiveTicker) {
      const resolution = await polymarketTickerResolver.resolveTicker(
        effectiveTicker,
        companyNameParam || undefined,
      );

      if (resolution.status === "invalid" || resolution.status === "unrecognized") {
        return res.json({
          success: true,
          status: "unrecognized_ticker",
          appliedTicker: effectiveTicker,
          resolvedCompanyName: null,
          error:
            resolution.reason ||
            `Ticker "${effectiveTicker}" is not recognized as a valid stock symbol.`,
          data: [],
        });
      }

      resolvedCompanyName = resolution.companyName || null;
      const profile =
        resolution.profile ||
        getTickerCompanyProfile(effectiveTicker, resolvedCompanyName || undefined);
      const searchWindow = Math.max(limitNum, 40);
      const settledResults = await Promise.allSettled(
        profile.searchQueries.map((q) => fetchGammaSearch(q, searchWindow)),
      );

      const fulfilledBatches = settledResults
        .filter((r): r is PromiseFulfilledResult<any[]> => r.status === "fulfilled")
        .map((r) => r.value);

      if (fulfilledBatches.length === 0) {
        const firstRejection = settledResults.find(
          (r): r is PromiseRejectedResult => r.status === "rejected",
        );
        throw new Error(
          firstRejection?.reason?.message ||
            "Polymarket search provider did not respond.",
        );
      }

      const seenIds = new Set<string>();
      const mergedEvents: any[] = [];
      for (const batch of fulfilledBatches) {
        for (const ev of batch) {
          const evId = String(ev?.id || ev?.slug || ev?.title || "");
          if (!evId || seenIds.has(evId)) continue;
          seenIds.add(evId);
          mergedEvents.push(ev);
        }
      }

      // Strictly filter events and multi-company contracts to only those belonging to the selected ticker/company
      rawEvents = filterPolymarketEventsByTicker(mergedEvents, effectiveTicker, {
        companyName: resolvedCompanyName || undefined,
      });
    } else if (search) {
      rawEvents = await fetchGammaSearch(search, limitNum);
    } else {
      const catLower = category.toLowerCase();
      let batchArrays: any[][] = [];
      let allowMacro = false;

      if (catLower === "earnings") {
        batchArrays = await Promise.all([fetchGammaByTag("earnings", limitNum)]);
      } else if (catLower === "big tech & ai" || catLower === "tech") {
        batchArrays = await Promise.all([fetchGammaByTag("big-tech", limitNum), fetchGammaByTag("tech", 15)]);
      } else if (catLower === "ipos & m&a" || catLower === "ipos") {
        batchArrays = await Promise.all([fetchGammaByTag("ipos", limitNum), fetchGammaByTag("acquisitions", 15)]);
      } else if (catLower === "fed & macro" || catLower === "macro") {
        allowMacro = true;
        batchArrays = await Promise.all([fetchGammaByTag("fed-rates", limitNum), fetchGammaByTag("economy", 15)]);
      } else {
        // Default "Stocks" / "All": focus strictly on individual stocks, equities, and earnings
        batchArrays = await Promise.all([
          fetchGammaByTag("stocks", limitNum),
          fetchGammaByTag("equities", limitNum),
          fetchGammaByTag("earnings", 20),
        ]);
      }

      const seenIds = new Set<string>();
      for (const arr of batchArrays) {
        for (const ev of arr) {
          const evId = String(ev?.id || ev?.slug || ev?.title || "");
          if (!evId || seenIds.has(evId)) continue;
          if (!isEquityOrMarketRelevant(ev, allowMacro)) continue;
          seenIds.add(evId);
          rawEvents.push(ev);
        }
      }
    }

    const normalized = rawEvents
      .filter((ev) => ev && ev.closed !== true && Array.isArray(ev.markets) && ev.markets.length > 0)
      .map((ev) => ({
        ...ev,
        category: classifyEvent(ev),
        volume: Number(ev.volume || 0),
      }))
      .sort((a, b) => (b.volume || 0) - (a.volume || 0))
      .slice(0, limitNum);

    return res.json({
      success: true,
      status: normalized.length > 0 ? "ok" : "no_matching_markets",
      appliedTicker: effectiveTicker || null,
      resolvedCompanyName,
      data: normalized,
    });
  } catch (err: any) {
    console.log("Polymarket events fetch handled gracefully:", err.message);
    return res.json({
      success: false,
      status: "provider_error",
      error: err.message || "Unable to retrieve market data from Polymarket.",
      data: [],
    });
  }
});

const DIAGNOSTIC_PROVIDER_TO_KEY_ID: Partial<Record<DiagnosticProviderId, ApiKeyId>> = {
  ALPHA_VANTAGE: "ALPHA_VANTAGE_API_KEY",
  NEWS_API: "NEWS_API_KEY",
  NEWSDATA: "NEWSDATA_API_KEY",
  FRED: "FRED_API_KEY",
  "3SPREAD": "3SPREAD_API_KEY",
};

// GET current keys status (fixed placeholder & source metadata only — never expose any characters of saved keys)
app.get("/api/settings/keys", (_req, res) => {
  const status = getApiKeysStatusPayload();
  res.json({
    success: true,
    maskedKeys: status.maskedKeys,
    credentials: status.credentials,
    alpaca: {
      configured: isAlpacaConfigured(),
      source: isAlpacaConfigured() ? "environment" : "none",
    },
  });
});

// POST to update optional runtime keys in server memory only (environment credentials always take precedence)
app.post("/api/settings/keys", (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const validatedUpdates: Partial<Record<ApiKeyId, string>> = {};

  for (const id of API_KEY_IDS) {
    if (!Object.prototype.hasOwnProperty.call(body, id)) continue;
    const rawValue = body[id];
    const validation = validateApiKeyInput(rawValue, API_KEY_LABELS[id]);
    if (!validation.ok) {
      return res.status(400).json({
        success: false,
        error: validation.error || "Invalid API credential submitted.",
      });
    }
    if (!validation.skipped && !getEnvApiKey(id)) {
      validatedUpdates[id] = validation.value || "";
    }
  }

  const protectedByEnvironment: ApiKeyId[] = [];
  for (const id of API_KEY_IDS) {
    if (!Object.prototype.hasOwnProperty.call(body, id)) continue;
    if (getEnvApiKey(id)) {
      if (!isMaskedKeyPlaceholder(body[id]) && typeof body[id] === "string" && body[id].trim() !== "") {
        protectedByEnvironment.push(id);
      }
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(validatedUpdates, id)) continue;

    const nextVal = validatedUpdates[id] || "";
    const result = setRuntimeApiKey(id, nextVal);
    if (result.blockedByEnv) {
      protectedByEnvironment.push(id);
      continue;
    }
    if (result.updated) {
      if (id === "ALPHA_VANTAGE_API_KEY") {
        hpHistoryCache.clear();
        earningsHistoryCache.clear();
      } else if (id === "NEWS_API_KEY") {
        newsProviderCache.newsapi = { timestamp: 0, items: [] };
        apiCooldowns.newsapi = 0;
      } else if (id === "NEWSDATA_API_KEY") {
        newsProviderCache.newsdata = { timestamp: 0, items: [] };
        apiCooldowns.newsdata = 0;
      } else if (id === "FRED_API_KEY") {
        fredEconomicsCache = null;
        fredCurrenciesCache = null;
        fredFxIntelligenceCache = null;
      } else if (id === "3SPREAD_API_KEY") {
        clearThreeSpreadCache();
        clearSectorRotationCache();
        if (nextVal && screenerScheduler.getStatus().state === "WARMING_UP") {
          screenerScheduler.triggerBuild({ force: true }).catch((err) => {
            console.warn("[Screener Scheduler] Deferred build after key update failed:", err);
          });
        }
      }
    }
  }

  const status = getApiKeysStatusPayload();
  return res.json({
    success: true,
    message: "API Keys updated in-memory successfully",
    protectedByEnvironment,
    maskedKeys: status.maskedKeys,
    credentials: status.credentials,
  });
});

// POST to execute a lightweight connectivity & authentication test for a single configured API provider
app.post("/api/settings/test-connection", async (req, res) => {
  const rawProvider = typeof req.body?.provider === "string" ? req.body.provider.trim().toUpperCase() : "";
  if (!DIAGNOSTIC_PROVIDER_SET.has(rawProvider)) {
    return res.status(400).json({
      success: false,
      status: "FAILED",
      message: "Unsupported API provider requested for connection test.",
    });
  }

  const provider = rawProvider as DiagnosticProviderId;

  if (provider === "ALPACA") {
    const result = await runProviderConnectionTest({
      provider: "ALPACA",
      apiKey: "",
    });
    return res.json({
      success: result.ok,
      provider,
      status: result.status,
      message: result.message,
      latencyMs: result.latencyMs,
    });
  }

  const keyId = DIAGNOSTIC_PROVIDER_TO_KEY_ID[provider];
  if (!keyId) {
    return res.status(400).json({
      success: false,
      status: "FAILED",
      message: "Unsupported API provider requested for connection test.",
    });
  }
  const envKey = getEnvApiKey(keyId);

  let candidateKey = "";
  if (!envKey && req.body && Object.prototype.hasOwnProperty.call(req.body, "apiKey")) {
    const rawCandidate = req.body.apiKey;
    if (rawCandidate !== undefined && rawCandidate !== null && rawCandidate !== "" && !isMaskedKeyPlaceholder(rawCandidate)) {
      const validation = validateApiKeyInput(rawCandidate, API_KEY_LABELS[keyId]);
      if (!validation.ok) {
        return res.status(400).json({
          success: false,
          provider,
          status: "FAILED",
          message: validation.error || "Invalid API credential submitted.",
        });
      }
      candidateKey = validation.value || "";
    }
  }

  // Strict precedence: environment credential > unsaved UI candidate > saved runtime credential
  const resolvedKey = envKey || candidateKey || getRuntimeApiKey(keyId);

  const result = await runProviderConnectionTest({
    provider,
    apiKey: resolvedKey,
  });

  return res.json({
    success: result.ok,
    provider,
    status: result.status,
    message: result.message,
    latencyMs: result.latencyMs,
  });
});

// Helper functions for News Ticker
function formatNewsTime(dateStr?: string): string {
  if (!dateStr) return new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
    return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
  } catch {
    return new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
  }
}

function isBlacklistedNews(title: string, content: string): boolean {
  const fullText = `${title} ${content}`.toLowerCase();
  const blacklist = [
    "lotto", "lottery", "jackpot", "powerball", "mega millions", "mega-millions", "scratch-off",
    "recipe", "recipes", "how to cook", "bake", "baking", "dessert", "culinary", "delicious", "chef", "cocktail",
    "obituary", "obituaries", "funeral", "neighborhood", "traffic accident", "car crash", "local resident",
    "high school", "sports scores", "horoscope", "dating tips", "relationship advice", "best books to read",
    "lucky winner", "drawn numbers", "soup", "salad", "sauce", "kitchen", "restaurant review"
  ];
  return blacklist.some((word) => fullText.includes(word));
}

function isStockOrMarketRelated(title: string, content: string): boolean {
  const fullText = `${title} ${content}`.toLowerCase();

  // Strict blacklist to filter out lotto, recipes, local fluff, sports, lifestyle, crime obits
  if (isBlacklistedNews(title, content)) {
    return false;
  }

  // Ensure it has clear relevance to business, stocks, finance, macroeconomics, or public markets
  const businessKeywords = [
    // Markets & Indices
    "s&p", "dow", "nasdaq", "nikkei", "ftse", "dax", "hang seng", "index", "indices", "market", "equities", "bonds", "yield", "treasuries", "futures", "forex", "fomc", "fed", "federal reserve", "inflation", "cpi", "gdp", "interest rate", "interest rates", "monetary",
    // Corporate financial events
    "earnings", "quarterly", "revenue", "profit", "dividend", "ipo", "acquisition", "merger", "shares", "stocks", "stock", "equity", "ticker", "valuation", "market cap", "antitrust", "sec", "ceo", "board of directors", "layoffs", "restructuring", "guidance", "q1", "q2", "q3", "q4", "fiscal", "shareholder", "buyback",
    // Sectors / Commodities
    "oil", "wti", "crude", "gold", "energy", "semiconductor", "automaker", "retailer", "banking", "treasury", "tariff", "trade", "economic", "commodity", "commodities",
    // Major publicly traded company references & tech giants
    "apple", "microsoft", "nvidia", "amazon", "alphabet", "google", "meta", "tesla", "berkshire", "broadcom", "eli lilly", "jpmorgan", "visa", "walmart", "exxon", "chevron", "intel", "amd", "tsmc",
    // Major digital assets / crypto markets
    "bitcoin", "btc", "ethereum", "solana", "crypto", "cryptocurrency"
  ];

  const hasBusinessKeyword = businessKeywords.some(keyword => fullText.includes(keyword));
  return hasBusinessKeyword;
}

const NEWS_ENTITY_MAP: Record<string, string> = {
  "&amp;": "&",
  "&apos;": "'",
  "&quot;": '"',
  "&lt;": "<",
  "&gt;": ">",
  "&nbsp;": " ",
};

function decodeNewsText(raw: string): string {
  if (!raw) return "";
  let text = raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(
      /&(?:amp|apos|quot|lt|gt|nbsp);|&#(\d+);|&#x([0-9a-f]+);/gi,
      (match, num, hex) => {
        if (num !== undefined) {
          const code = parseInt(num, 10);
          return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : match;
        }
        if (hex !== undefined) {
          const code = parseInt(hex, 16);
          return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : match;
        }
        return NEWS_ENTITY_MAP[match.toLowerCase()] ?? match;
      }
    );
  // Fix merged Yahoo RSS section labels like "Key TakeawaysApple is..."
  text = text.replace(/\bKey Takeaways(?=[A-Z])/g, "Key Takeaways: ");
  return text.replace(/\s+/g, " ").trim();
}

function formatIntroSentences(raw: string, title = "", maxSentences = 2, maxChars = 260): string {
  const clean = decodeNewsText(raw);
  if (!clean) return "";
  // Avoid repeating identical headline text verbatim
  if (title && clean.toLowerCase() === decodeNewsText(title).toLowerCase()) {
    return "";
  }
  const parts = clean.split(/(?<=[.!?]["”']?)\s+(?=[A-Z0-9"“‘$])/).filter(Boolean);
  let selected = parts.slice(0, maxSentences).join(" ").trim();
  if (!selected) selected = clean;
  if (selected.length > maxChars) {
    selected = selected.slice(0, maxChars - 1).replace(/\s+\S*$/, "") + "…";
  }
  return selected;
}

async function fetchYahooTickerRssIntros(
  yfTicker: string
): Promise<{
  byGuid: Map<string, string>;
  byTitle: Map<string, string>;
  items: Array<{ guid: string; title: string; link: string; publishedAt: string; intro: string }>;
}> {
  const byGuid = new Map<string, string>();
  const byTitle = new Map<string, string>();
  const items: Array<{ guid: string; title: string; link: string; publishedAt: string; intro: string }> = [];
  try {
    const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(
      yfTicker
    )}&region=US&lang=en-US`;
    const res = await fetch(url, { headers: { "User-Agent": YAHOO_UA } });
    if (!res.ok) return { byGuid, byTitle, items };
    const xml = await res.text();
    for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const block = m[1];
      const getTag = (tag: string) => {
        const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
        return match ? match[1].trim() : "";
      };
      const guid = decodeNewsText(getTag("guid"));
      const rawTitle = decodeNewsText(getTag("title"));
      const link = decodeNewsText(getTag("link"));
      const pubDateRaw = decodeNewsText(getTag("pubDate"));
      const rawDesc = getTag("description");
      const intro = formatIntroSentences(rawDesc, rawTitle, 2, 260);
      if (guid && intro) byGuid.set(guid, intro);
      if (rawTitle && intro) {
        const normTitle = rawTitle.toLowerCase().replace(/[^\w\s]/g, "").replace(/\s+/g, " ").trim();
        if (normTitle) byTitle.set(normTitle, intro);
      }
      if (rawTitle && link) {
        let publishedAt = new Date().toISOString();
        if (pubDateRaw) {
          const parsed = new Date(pubDateRaw);
          if (!isNaN(parsed.getTime())) publishedAt = parsed.toISOString();
        }
        items.push({ guid, title: rawTitle, link, publishedAt, intro });
      }
    }
  } catch {
    // Non-fatal if RSS fails; search items still render headlines
  }
  return { byGuid, byTitle, items };
}

function normalizeNewsUrl(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    const keptParams = new URLSearchParams();
    parsed.searchParams.forEach((value, key) => {
      const lowerKey = key.toLowerCase();
      if (
        lowerKey.startsWith("utm_") ||
        lowerKey === "fbclid" ||
        lowerKey === "gclid" ||
        lowerKey === "ref" ||
        lowerKey === "src" ||
        lowerKey === "ocid" ||
        lowerKey === "guccounter" ||
        lowerKey === "guce_referrer" ||
        lowerKey === "guce_referrer_sig"
      ) {
        return;
      }
      keptParams.append(key, value);
    });
    const query = keptParams.toString();
    return `${host}${pathname}${query ? `?${query}` : ""}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, "");
  }
}

function normalizeNewsTitle(rawTitle?: string): string {
  if (!rawTitle || typeof rawTitle !== "string") return "";
  return decodeNewsText(rawTitle)
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const NEWS_DEDUP_STOPWORDS = new Set([
  "with", "that", "from", "this", "have", "been", "about", "will",
  "after", "over", "amid", "says", "near", "under", "into",
]);

function extractSignificantNewsWords(title: string): string[] {
  return normalizeNewsTitle(title)
    .split(" ")
    .filter((w) => w.length > 3 && !NEWS_DEDUP_STOPWORDS.has(w));
}

function deduplicateNewsItems<T extends { title?: string; url?: string }>(items: T[]): T[] {
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const keptWordSets: string[][] = [];
  const result: T[] = [];

  for (const item of items) {
    const normTitle = normalizeNewsTitle(item?.title);
    if (!normTitle) continue;
    const normUrl = normalizeNewsUrl(item?.url);

    if (normUrl && seenUrls.has(normUrl)) continue;
    if (seenTitles.has(normTitle)) continue;

    const words = extractSignificantNewsWords(item?.title || "");
    let isTopicDup = false;
    if (words.length > 0) {
      for (const existingWords of keptWordSets) {
        if (existingWords.length === 0) continue;
        const common = words.filter((w) => existingWords.includes(w));
        const overlap = common.length / Math.min(words.length, existingWords.length);
        if (overlap > 0.5) {
          isTopicDup = true;
          break;
        }
      }
    }
    if (isTopicDup) continue;

    if (normUrl) seenUrls.add(normUrl);
    seenTitles.add(normTitle);
    keptWordSets.push(words);
    result.push(item);
  }

  return result;
}

function analyzeNewsSentiment(_text: string): "positive" | "negative" | "neutral" {
  // News sentiment scoring temporarily disabled until accuracy is improved
  /*
  const lower = _text.toLowerCase();
  const positiveWords = ["rally", "surge", "gain", "rise", "beat", "positive", "bullish", "record", "growth", "high", "success", "won", "boost", "exceed", "upgrade", "acquisition", "merger", "expansion"];
  const negativeWords = ["fall", "plummet", "drop", "loss", "decline", "negative", "bearish", "miss", "low", "failure", "risk", "retreat", "slump", "cooldown", "downgrade", "scarcity", "cut", "inflation", "tariff", "lawsuit"];

  let positiveScore = 0;
  let negativeScore = 0;

  positiveWords.forEach(w => {
    if (lower.includes(w)) positiveScore++;
  });
  negativeWords.forEach(w => {
    if (lower.includes(w)) negativeScore++;
  });

  if (positiveScore > negativeScore) return "positive";
  if (negativeScore > positiveScore) return "negative";
  */
  return "neutral";
}

// Proxy endpoint for news aggregation from News API, Newsdata.io, and ticker-specific Yahoo Finance
app.get("/api/news/etf-signals", async (req, res) => {
  try {
    const force = req.query.force === "true";
    const payload = await getNewsHubEtfSignals(force);
    res.json(payload);
  } catch (err) {
    res.status(500).json({ success: false, error: "Failed to load sector ETF signals." });
  }
});

const newsDescriptionCache = new Map<string, { description: string; expiresAt: number }>();
const NEWS_ENRICH_TTL_MS = 30 * 60 * 1000;

function extractMetaDescriptionFromHtml(html: string): string {
  const ogMatch =
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']{15,800})["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']{15,800})["'][^>]+property=["']og:description["']/i);
  if (ogMatch?.[1]) return ogMatch[1].trim();

  const twMatch =
    html.match(/<meta[^>]+name=["']twitter:description["'][^>]+content=["']([^"']{15,800})["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']{15,800})["'][^>]+name=["']twitter:description["']/i);
  if (twMatch?.[1]) return twMatch[1].trim();

  const metaMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{15,800})["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']{15,800})["'][^>]+name=["']description["']/i);
  if (metaMatch?.[1]) return metaMatch[1].trim();

  const itemPropMatch =
    html.match(/<meta[^>]+itemprop=["']description["'][^>]+content=["']([^"']{15,800})["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']{15,800})["'][^>]+itemprop=["']description["']/i);
  if (itemPropMatch?.[1]) return itemPropMatch[1].trim();

  const ldMatch = html.match(/"description"\s*:\s*"([^"\\]{20,600})"/i);
  if (ldMatch?.[1]) return ldMatch[1].trim();

  return '';
}

app.post("/api/news/enrich-descriptions", async (req, res) => {
  try {
    const rawUrls = Array.isArray(req.body?.urls) ? req.body.urls : [];
    const urls: string[] = Array.from(
      new Set<string>(
        rawUrls
          .filter((u: unknown): u is string => typeof u === 'string' && parseAndValidateUrlSyntax(u) !== null)
          .slice(0, 20)
      )
    );
    const descriptions: Record<string, string> = {};
    const now = Date.now();
    const toFetch: string[] = [];

    for (const u of urls) {
      const cached = newsDescriptionCache.get(u);
      if (cached && cached.expiresAt > now) {
        if (cached.description) descriptions[u] = cached.description;
      } else {
        toFetch.push(u);
      }
    }

    await Promise.all(
      toFetch.map(async (u) => {
        try {
          const resp = await safeFetchExternalHtml(u, {
            timeoutMs: 4000,
            maxRedirects: 5,
            maxBytes: 150000,
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; QUORIX/1.0)',
              Accept: 'text/html,application/xhtml+xml',
            },
          });
          if (!resp.ok) {
            newsDescriptionCache.set(u, { description: '', expiresAt: now + NEWS_ENRICH_TTL_MS });
            return;
          }
          const ct = resp.contentType;
          if (!ct.includes('text/html') && !ct.includes('application/xhtml')) {
            newsDescriptionCache.set(u, { description: '', expiresAt: now + NEWS_ENRICH_TTL_MS });
            return;
          }
          const desc = extractMetaDescriptionFromHtml(resp.body);
          newsDescriptionCache.set(u, { description: desc, expiresAt: now + NEWS_ENRICH_TTL_MS });
          if (desc) descriptions[u] = desc;
        } catch {
          newsDescriptionCache.set(u, { description: '', expiresAt: now + 5 * 60 * 1000 });
        }
      })
    );

    res.json({ success: true, descriptions });
  } catch {
    res.json({ success: false, descriptions: {} });
  }
});

app.get("/api/news/ticker", async (req, res) => {
  const newsApiKey = getActiveApiKey("NEWS_API_KEY");
  const newsdataKey = getActiveApiKey("NEWSDATA_API_KEY");
  const alpacaKeyId = (process.env.APCA_API_KEY_ID || process.env.ALPACA_API_KEY || "").trim();
  const alpacaSecretKey = (process.env.APCA_API_SECRET_KEY || process.env.ALPACA_API_SECRET || "").trim();
  const requestedTicker = ((req.query.ticker as string) || "").toUpperCase().trim();
  const requestedTickers = requestedTicker
    ? Array.from(new Set(requestedTicker.split(/[\s,]+/).filter(Boolean)))
    : [];
  const forceRefresh = req.query.force === "true";
  const requestedProvider = ((req.query.provider as string) || "all").toLowerCase().trim();
  const rotateMode = req.query.mode === "rotate";
  const parsedSlot = parseInt(String(req.query.slot ?? ""), 10);

  const hasNewsApiKey = Boolean(newsApiKey);
  const hasNewsdataKey = Boolean(newsdataKey);

  const configuredSources = {
    news: hasNewsApiKey,
    newsdata: hasNewsdataKey,
  };

  type ApiNewsSourceId = "news" | "newsdata";
  type RotationSourceId = ApiNewsSourceId | "yahoo";
  const availableApiSources: ApiNewsSourceId[] = [];
  if (hasNewsApiKey) availableApiSources.push("news");
  if (hasNewsdataKey) availableApiSources.push("newsdata");

  const newsItems: any[] = [];
  const activeSources: string[] = [];
  const fetchPromises: Promise<any>[] = [];
  let chosenRotationSource: RotationSourceId | null = null;

  // 0. Yahoo Finance News
  // For ticker-specific queries: fetch Yahoo search + ticker RSS intros for each requested ticker
  if (requestedTickers.length > 0) {
    for (const singleTicker of requestedTickers) {
      const yfTicker = mapToYahooSymbol(singleTicker);
      const yfUpper = yfTicker.toUpperCase();
      const baseTicker = yfUpper.split("-")[0].split("=")[0].replace(/^\^/, "");
      const tickerMatchSet = new Set([singleTicker, yfUpper, baseTicker]);

      const newsSearchAlias: Record<string, string> = {
        BTC: "Bitcoin",
        "BTC-USD": "Bitcoin",
        ETH: "Ethereum",
        "ETH-USD": "Ethereum",
        SOL: "Solana",
        "SOL-USD": "Solana",
        SPX: "S&P 500",
        "^GSPC": "S&P 500",
        DJI: "Dow Jones",
        "^DJI": "Dow Jones",
        IXIC: "Nasdaq",
        "^IXIC": "Nasdaq",
        GC: "Gold price",
        "GC=F": "Gold price",
        CL: "Crude oil",
        "CL=F": "Crude oil",
        TNX: "Treasury yield",
        "^TNX": "Treasury yield",
      };

      const aliasQuery = newsSearchAlias[singleTicker] || newsSearchAlias[yfUpper];
      const primaryQuery = aliasQuery || yfTicker;
      const escapedBase = baseTicker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const escapedAlias = aliasQuery ? aliasQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "";
      const titleTickerRegex = escapedAlias
        ? new RegExp(`(\\b${escapedBase}\\b|\\b${escapedAlias}\\b)`, "i")
        : new RegExp(`\\b${escapedBase}\\b`, "i");

      activeSources.push(`Yahoo Finance (${singleTicker})`);
      fetchPromises.push(
        Promise.all([
          fetchYahooSearch(primaryQuery, 2, 50).then(async (resData) => {
            if (Array.isArray(resData?.news) && resData.news.length > 0) return resData;
            if (primaryQuery !== yfTicker) return fetchYahooSearch(yfTicker, 2, 50);
            return resData;
          }),
          fetchYahooTickerRssIntros(yfTicker),
        ])
          .then(([searchData, rssIntros]) => {
            const rawNews = Array.isArray(searchData?.news) ? searchData.news : [];
            const seenKeys = new Set<string>();
            const fromSearch = rawNews
              .filter((art: any) => {
                if (!art?.title || !art?.link) return false;
                if (isBlacklistedNews(art.title, "")) return false;
                const rel = Array.isArray(art.relatedTickers)
                  ? art.relatedTickers.map((t: any) => String(t).toUpperCase())
                  : [];
                if (rel.length > 0) {
                  if (rel.some((t: string) => tickerMatchSet.has(t))) return true;
                }
                return titleTickerRegex.test(art.title);
              })
              .map((art: any, index: number) => {
                const publishedAt =
                  typeof art.providerPublishTime === "number"
                    ? new Date(art.providerPublishTime * 1000).toISOString()
                    : new Date().toISOString();
                const publisher = typeof art.publisher === "string" && art.publisher.trim()
                  ? art.publisher.trim()
                  : "Yahoo Finance";
                const normTitle = decodeNewsText(art.title).toLowerCase().replace(/[^\w\s]/g, "").replace(/\s+/g, " ").trim();
                if (art.uuid) seenKeys.add(art.uuid);
                if (normTitle) seenKeys.add(normTitle);
                const intro =
                  (art.uuid ? rssIntros.byGuid.get(art.uuid) : undefined) ||
                  rssIntros.byTitle.get(normTitle) ||
                  "";
                return {
                  id: `yf-${art.uuid || index}-${singleTicker}`,
                  title: art.title,
                  source: publisher === "Yahoo Finance" ? "Yahoo Finance" : `${publisher} / Yahoo Finance`,
                  time: formatNewsTime(publishedAt),
                  symbol: singleTicker,
                  relatedTickers: Array.isArray(art.relatedTickers)
                    ? art.relatedTickers.filter((t: any) => typeof t === "string" && /^[A-Z0-9.-]{1,8}$/i.test(t))
                    : [singleTicker],
                  sentiment: analyzeNewsSentiment(`${art.title} ${intro}`),
                  classification: `YAHOO FINANCE - ${singleTicker}`,
                  content: intro,
                  url: art.link,
                  publishedAt,
                };
              });

            // Also include fresh Yahoo Finance RSS articles for the ticker not returned by Search
            const fromRss = rssIntros.items
              .filter((rssArt) => {
                if (isBlacklistedNews(rssArt.title, rssArt.intro)) return false;
                const normTitle = rssArt.title.toLowerCase().replace(/[^\w\s]/g, "").replace(/\s+/g, " ").trim();
                if (rssArt.guid && seenKeys.has(rssArt.guid)) return false;
                if (normTitle && seenKeys.has(normTitle)) return false;
                return titleTickerRegex.test(`${rssArt.title} ${rssArt.intro}`);
              })
              .slice(0, 20)
              .map((rssArt, index) => ({
                id: `yfrss-${rssArt.guid || index}-${singleTicker}`,
                title: rssArt.title,
                source: "Yahoo Finance",
                time: formatNewsTime(rssArt.publishedAt),
                symbol: singleTicker,
                relatedTickers: [singleTicker],
                sentiment: analyzeNewsSentiment(`${rssArt.title} ${rssArt.intro}`),
                classification: `YAHOO FINANCE - ${singleTicker}`,
                content: rssArt.intro,
                url: rssArt.link,
                publishedAt: rssArt.publishedAt,
              }));

            return [...fromSearch, ...fromRss];
          })
          .catch(() => [])
      );
    }
  } else if (!rotateMode) {
    // For general unfiltered NEWS HUB: execute broad Yahoo Finance search queries (markets, stock market, SPY)
    activeSources.push("Yahoo Finance (Markets)");
    const generalYahooQueries = [
      "markets",
      "stock market",
      "SPY",
      "technology stocks",
      "artificial intelligence enterprise AI",
      "financials bank stocks",
      "healthcare biotech stocks",
      "energy oil stocks",
      "semiconductors chips",
      "industrials",
      "consumer retail",
      "utilities power",
      "materials mining",
      "real estate REIT",
      "communication services media",
      "European stocks FTSE DAX",
      "Asia Nikkei China stocks",
      "Bitcoin crypto ETF",
      "IBIT Bitcoin ETF",
      "Federal Reserve Treasury yields",
      "Treasury yields bond market",
      "commodity futures gold oil",
      "copper wheat natural gas",
      "SOXX semiconductor stocks",
    ];
    const SECTOR_DISCOVERY_ETFS: Record<string, string[]> = {
      TECHNOLOGY: ["XLK", "VGT", "FTEC", "IYW", "QQQ"],
      AI: ["AIQ", "BOTZ", "ROBO", "IRBO", "CHAT"],
      SEMICONDUCTORS: ["SOXX", "SMH", "PSI"],
      FINANCIALS: ["XLF", "VFH", "KBE", "KRE", "KIE"],
      HEALTHCARE: ["XLV", "VHT", "IYH", "IBB", "XBI"],
      ENERGY: ["XLE", "VDE", "IEO", "XOP", "AMLP"],
      COMMODITIES: ["DBC", "PDBC", "GSG", "COMT", "GLD", "SLV"],
      INDUSTRIALS: ["XLI", "VIS", "PAVE", "ITA", "XAR"],
      "CONSUMER & RETAIL": ["XLY", "VCR", "PEJ", "XRT"],
      "CONSUMER STAPLES": ["XLP", "VDC", "RHS"],
      UTILITIES: ["XLU", "VPU", "IDU"],
      "REAL ESTATE": ["XLRE", "VNQ", "SCHH", "IYR"],
      "COMMUNICATION SERVICES": ["XLC", "VOX", "FCOM"],
      MATERIALS: ["XLB", "VAW", "IYM", "PICK"],
    };

    const SECTOR_DISCOVERY_COMPANIES: Record<string, string[]> = {
      TECHNOLOGY: ["AAPL", "MSFT", "ORCL", "CRM", "IBM"],
      SEMICONDUCTORS: ["NVDA", "AMD", "AVGO", "TSM", "QCOM"],
      FINANCIALS: ["JPM", "GS", "BAC", "C", "MS"],
      COMMODITIES: ["GLD", "SLV", "FCX", "NEM", "XOM"],
      HEALTHCARE: ["LLY", "JNJ", "UNH", "ABBV", "MRK"],
      ENERGY: ["XOM", "CVX", "COP", "SLB", "EOG"],
      INDUSTRIALS: ["CAT", "GE", "HON", "DE", "RTX"],
      "CONSUMER & RETAIL": ["AMZN", "TSLA", "HD", "MCD", "NKE"],
      "CONSUMER STAPLES": ["WMT", "COST", "PG", "KO", "PEP"],
      UTILITIES: ["NEE", "DUK", "SO", "CEG"],
      "REAL ESTATE": ["PLD", "AMT", "EQIX", "SPG", "O"],
      MATERIALS: ["LIN", "APD", "SHW", "FCX", "NEM"],
    };

    const discoveryCompanyQueries = Array.from(
      new Set(Object.values(SECTOR_DISCOVERY_COMPANIES).flat())
    );

    const discoveryEtfQueries = Array.from(
      new Set(Object.values(SECTOR_DISCOVERY_ETFS).flat())
    ).map((sym) => `${sym} ETF`);

    const allYahooQueries = Array.from(
      new Set([...generalYahooQueries, ...discoveryEtfQueries, ...discoveryCompanyQueries])
    );

    // Alpaca Historical News REST API (when APCA_API_KEY_ID/ALPACA_API_KEY + secret are configured)
    if (alpacaKeyId && alpacaSecretKey && (requestedProvider === "all" || requestedProvider === "alpaca")) {
      activeSources.push("Alpaca News");
      const allAlpacaSymbols = Array.from(
        new Set([
          ...discoveryCompanyQueries,
          ...Object.values(SECTOR_DISCOVERY_ETFS).flat(),
        ])
      );
      const symbolChunks: string[][] = [];
      for (let i = 0; i < allAlpacaSymbols.length; i += 50) {
        symbolChunks.push(allAlpacaSymbols.slice(i, i + 50));
      }
      const startIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const endIso = new Date().toISOString();

      fetchPromises.push(
        (async () => {
          const collected: any[] = [];
          const seenIds = new Set<string>();
          for (const chunk of symbolChunks) {
            let pageToken: string | null = null;
            for (let page = 0; page < 2; page++) {
              const params = new URLSearchParams({
                symbols: chunk.join(","),
                start: startIso,
                end: endIso,
                sort: "desc",
                limit: "50",
                include_content: "true",
                exclude_contentless: "true",
              });
              if (pageToken) params.set("page_token", pageToken);

              const r = await fetch(`https://data.alpaca.markets/v1beta1/news?${params.toString()}`, {
                headers: {
                  "APCA-API-KEY-ID": alpacaKeyId,
                  "APCA-API-SECRET-KEY": alpacaSecretKey,
                  Accept: "application/json",
                },
                signal: AbortSignal.timeout(10_000),
              });
              if (!r.ok) break;
              const d: any = await r.json();
              const items = Array.isArray(d?.news) ? d.news : [];
              for (const art of items) {
                if (!art?.headline) continue;
                const id = `alpaca-${art.id || art.headline.slice(0, 24)}`;
                if (seenIds.has(id)) continue;
                seenIds.add(id);
                collected.push({
                  id,
                  title: String(art.headline),
                  source: String(art.source || "Alpaca News"),
                  time: art.created_at ? new Date(art.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Recent",
                  publishedAt: art.created_at || undefined,
                  sentiment: "neutral",
                  classification: "MARKET NEWS",
                  content: String(art.summary || art.content || art.headline),
                  url: String(art.url || ""),
                  relatedTickers: Array.isArray(art.symbols) ? art.symbols : [],
                  provider: "alpaca",
                });
              }
              pageToken = typeof d?.next_page_token === "string" && d.next_page_token ? d.next_page_token : null;
              if (!pageToken) break;
            }
          }
          console.info(`[NewsHub] Alpaca News: ${collected.length} articles retrieved`);
          return collected;
        })().catch((err) => {
          console.warn("[NewsHub] Alpaca News fetch failed:", err?.message || err);
          return [];
        })
      );
    }

    if (requestedProvider === "all" || requestedProvider === "yahoo") {
      fetchPromises.push(
        (async () => {
        const rawItems: any[] = [];
        const BATCH_SIZE = 6;
        for (let i = 0; i < allYahooQueries.length; i += BATCH_SIZE) {
          const batch = allYahooQueries.slice(i, i + BATCH_SIZE);
          const queryResults = await Promise.all(
            batch.map((query) =>
              fetchYahooSearch(query, 2, 50).catch(() => ({ quotes: [], news: [] }))
            )
          );
          for (const resData of queryResults) {
            if (Array.isArray(resData?.news)) {
              rawItems.push(...resData.news);
            }
          }
        }
        return rawItems;
      })()
        .then((rawItems) => {

          const seenUrls = new Set<string>();
          const seenUuids = new Set<string>();
          const seenNormTitles = new Set<string>();
          const normalizedArticles: any[] = [];

          for (let index = 0; index < rawItems.length; index++) {
            const art = rawItems[index];
            if (!art?.title || !art?.link) continue;
            if (isBlacklistedNews(art.title, "")) continue;

            const normUrl = normalizeNewsUrl(art.link);
            const uuid = typeof art.uuid === "string" ? art.uuid.trim() : "";
            const normTitle = decodeNewsText(art.title).toLowerCase().replace(/[^\w\s]/g, "").replace(/\s+/g, " ").trim();

            if (normUrl && seenUrls.has(normUrl)) continue;
            if (uuid && seenUuids.has(uuid)) continue;
            if (normTitle && seenNormTitles.has(normTitle)) continue;

            if (normUrl) seenUrls.add(normUrl);
            if (uuid) seenUuids.add(uuid);
            if (normTitle) seenNormTitles.add(normTitle);

            const publishedAt =
              typeof art.providerPublishTime === "number" && art.providerPublishTime > 0
                ? new Date(art.providerPublishTime * 1000).toISOString()
                : "";
            if (!publishedAt) continue;

            const publisher = typeof art.publisher === "string" && art.publisher.trim()
              ? art.publisher.trim()
              : "Yahoo Finance";

            const relatedTickers: string[] = Array.isArray(art.relatedTickers)
              ? art.relatedTickers.filter((t: any) => typeof t === "string" && /^[A-Z0-9.-]{1,8}$/i.test(t))
              : [];

            normalizedArticles.push({
              id: `yfg-${uuid || index}`,
              title: art.title,
              source: publisher === "Yahoo Finance" ? "Yahoo Finance" : `${publisher} / Yahoo Finance`,
              time: formatNewsTime(publishedAt),
              symbol: relatedTickers[0] || "MARKET",
              relatedTickers,
              sentiment: analyzeNewsSentiment(art.title),
              classification: "YAHOO FINANCE - MARKETS",
              content: "",
              url: art.link,
              publishedAt,
            });
          }

          // Deduplicate overlapping results across the three Yahoo queries
          return deduplicateNewsItems(normalizedArticles);
        })
        .catch(() => [])
      );
    }
  }

  const fetchNewsApiItems = async (): Promise<any[]> => {
    if (!hasNewsApiKey || (requestedProvider !== "all" && requestedProvider !== "newsapi")) return [];
    const newsApiAge = Date.now() - newsProviderCache.newsapi.timestamp;
    if (newsProviderCache.newsapi.items.length > 0 && ((!forceRefresh && newsApiAge < NEWS_CACHE_TTL_MS) || Date.now() < apiCooldowns.newsapi)) {
      return newsProviderCache.newsapi.items;
    }
    if (Date.now() < apiCooldowns.newsapi) {
      console.log("News API is in cooldown. Skipping fetch.");
      return [];
    }
    try {
      const r = await fetch("https://newsapi.org/v2/top-headlines?category=business&country=us", {
        headers: {
          "X-Api-Key": newsApiKey,
          Accept: "application/json",
        },
      });
      if (!r.ok) {
        apiCooldowns.newsapi = Date.now() + 5 * 60 * 1000;
        throw new Error(`News API status ${r.status}`);
      }
      const data = await r.json();
      if (data && Array.isArray(data.articles)) {
        const mapped = data.articles.map((art: any, index: number) => ({
          id: `newsapi-${index}-${art.publishedAt || index}`,
          title: art.title || "Corporate Headline",
          source: art.source?.name || "News API Business",
          time: formatNewsTime(art.publishedAt),
          sentiment: analyzeNewsSentiment((art.title || "") + " " + (art.description || "")),
          classification: "NEWSAPI - CORP",
          content: formatIntroSentences(art.description || art.content || "", art.title || "", 2, 260),
          url: art.url || "https://newsapi.org",
          publishedAt: art.publishedAt || new Date().toISOString()
        }));
        const filtered = deduplicateNewsItems(
          mapped.filter((item: any) => isStockOrMarketRelated(item.title, item.content))
        ).slice(0, 30);
        newsProviderCache.newsapi = { timestamp: Date.now(), items: filtered };
        return filtered;
      }
      return newsProviderCache.newsapi.items;
    } catch (err: any) {
      console.log(
        "News API fetch handled gracefully:",
        redactErrorMessage(err, "News API request failed.", { extraSecrets: [newsApiKey] })
      );
      return newsProviderCache.newsapi.items;
    }
  };

  const fetchNewsdataItems = async (): Promise<any[]> => {
    if (!hasNewsdataKey || (requestedProvider !== "all" && requestedProvider !== "newsdata")) return [];
    const newsdataAge = Date.now() - newsProviderCache.newsdata.timestamp;
    if (newsProviderCache.newsdata.items.length > 0 && ((!forceRefresh && newsdataAge < NEWS_CACHE_TTL_MS) || Date.now() < apiCooldowns.newsdata)) {
      return newsProviderCache.newsdata.items;
    }
    if (Date.now() < apiCooldowns.newsdata) {
      console.log("Newsdata.io is in cooldown. Skipping fetch.");
      return [];
    }
    try {
      const r = await fetch(
        `https://newsdata.io/api/1/news?apikey=${encodeURIComponent(newsdataKey)}&category=business&language=en`
      );
      if (!r.ok) {
        if (r.status === 429) {
          const errBody = await r.json().catch(() => null);
          const rateLimitInfo = parseNewsdataRateLimit(r.status, r.headers, errBody);
          newsdataRateLimitState = rateLimitInfo;
          apiCooldowns.newsdata =
            rateLimitInfo.resetAtMs && rateLimitInfo.resetAtMs > Date.now()
              ? rateLimitInfo.resetAtMs
              : Date.now() + 5 * 60 * 1000;
        } else {
          apiCooldowns.newsdata = Date.now() + 5 * 60 * 1000;
        }
        throw new Error(`Newsdata.io status ${r.status}`);
      }
      newsdataRateLimitState = null;
      const data = await r.json();
      if (data && Array.isArray(data.results)) {
        const mapped = data.results.map((art: any, index: number) => ({
          id: `newsdata-${index}-${art.pubDate || index}`,
          title: art.title || "Market Pulse",
          source: art.source_id || "Newsdata.io",
          time: formatNewsTime(art.pubDate),
          sentiment: analyzeNewsSentiment((art.title || "") + " " + (art.description || "")),
          classification: "NEWSDATA - MARKET",
          content: formatIntroSentences(art.description || "", art.title || "", 2, 260),
          url: art.link || "https://newsdata.io",
          publishedAt: art.pubDate || new Date().toISOString()
        }));
        const filtered = deduplicateNewsItems(
          mapped.filter((item: any) => isStockOrMarketRelated(item.title, item.content))
        ).slice(0, 30);
        newsProviderCache.newsdata = { timestamp: Date.now(), items: filtered };
        return filtered;
      }
      return newsProviderCache.newsdata.items;
    } catch (err: any) {
      console.log(
        "Newsdata.io API fetch handled gracefully:",
        redactErrorMessage(err, "Newsdata.io request failed.", { extraSecrets: [newsdataKey] })
      );
      return newsProviderCache.newsdata.items;
    }
  };

  const fetchYahooMarketItems = async (): Promise<any[]> => {
    const yahooAge = Date.now() - newsProviderCache.yahoo.timestamp;
    if (newsProviderCache.yahoo.items.length > 0 && !forceRefresh && yahooAge < NEWS_CACHE_TTL_MS) {
      return newsProviderCache.yahoo.items;
    }
    try {
      const r = await fetch(
        "https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC,%5EDJI,%5EIXIC&region=US&lang=en-US",
        { headers: { "User-Agent": YAHOO_UA } }
      );
      if (!r.ok) throw new Error(`Yahoo RSS status ${r.status}`);
      const xml = await r.text();
      const parsedItems: any[] = [];
      for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        const block = m[1];
        const getTag = (tag: string) => {
          const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
          return match ? match[1].trim() : "";
        };
        const guid = decodeNewsText(getTag("guid"));
        const rawTitle = decodeNewsText(getTag("title"));
        const link = decodeNewsText(getTag("link"));
        const pubDateRaw = decodeNewsText(getTag("pubDate"));
        const intro = formatIntroSentences(getTag("description"), rawTitle, 2, 260);
        if (!rawTitle || !link || isBlacklistedNews(rawTitle, intro)) continue;
        let publishedAt = new Date().toISOString();
        if (pubDateRaw) {
          const d = new Date(pubDateRaw);
          if (!isNaN(d.getTime())) publishedAt = d.toISOString();
        }
        parsedItems.push({
          id: `yhmkt-${guid || parsedItems.length}`,
          title: rawTitle,
          source: "Yahoo Finance",
          time: formatNewsTime(publishedAt),
          sentiment: analyzeNewsSentiment(`${rawTitle} ${intro}`),
          classification: "YAHOO FINANCE - MARKETS",
          content: intro,
          url: link,
          publishedAt,
        });
        if (parsedItems.length >= 30) break;
      }
      const dedupedYahoo = deduplicateNewsItems(parsedItems).slice(0, 30);
      if (dedupedYahoo.length > 0) {
        newsProviderCache.yahoo = { timestamp: Date.now(), items: dedupedYahoo };
        return dedupedYahoo;
      }
      return newsProviderCache.yahoo.items;
    } catch (err: any) {
      console.log("Yahoo Market RSS fetch handled gracefully:", err.message);
      return newsProviderCache.yahoo.items;
    }
  };

  const providerFetchers: Record<RotationSourceId, { label: string; fn: () => Promise<any[]> }> = {
    news: { label: "News API", fn: fetchNewsApiItems },
    newsdata: { label: "Newsdata.io", fn: fetchNewsdataItems },
    yahoo: { label: "Yahoo Finance", fn: fetchYahooMarketItems },
  };

  try {
    if (rotateMode && !requestedTicker) {
      const allRotationCandidates: RotationSourceId[] = [...availableApiSources, "yahoo"];
      const rawSourcesQuery =
        req.query.sources !== undefined ? String(req.query.sources) : undefined;
      const rotationCandidates = filterRotationCandidates(
        allRotationCandidates,
        rawSourcesQuery
      );
      const results = rotationCandidates.length > 0
        ? await Promise.all(
            rotationCandidates.map(async (id) => ({
              id,
              items: await providerFetchers[id].fn(),
            }))
          )
        : [];
      const workingPool = results.filter((entry) => entry.items.length > 0);
      if (workingPool.length > 0) {
        const slot = Number.isFinite(parsedSlot)
          ? Math.abs(parsedSlot)
          : Math.floor(Date.now() / (10 * 60 * 1000));
        const picked = workingPool[slot % workingPool.length];
        chosenRotationSource = picked.id;
        activeSources.push(providerFetchers[picked.id].label);
        newsItems.push(...picked.items);
      }
    } else {
      if (!requestedTicker) {
        // Unfiltered NEWS HUB: always include Yahoo Market RSS alongside any configured secondary sources
        activeSources.push("Yahoo Finance (RSS)");
        fetchPromises.push(providerFetchers.yahoo.fn());
      }
      for (const srcId of availableApiSources) {
        activeSources.push(providerFetchers[srcId].label);
        fetchPromises.push(providerFetchers[srcId].fn());
      }
    }

    if (fetchPromises.length > 0) {
      const results = await Promise.all(fetchPromises);
      results.forEach(items => {
        if (Array.isArray(items)) {
          newsItems.push(...items);
        }
      });
    }

    // Sort all real news by publication date descending (newest first) and deduplicate strictly
    const sortedNews = deduplicateNewsItems(
      [...newsItems].sort((a, b) => {
        const pubA = a.publishedAt || a.published_date || a.pubDate || '';
        const pubB = b.publishedAt || b.published_date || b.pubDate || '';
        if (!pubA) return 1;
        if (!pubB) return -1;
        return new Date(pubB).getTime() - new Date(pubA).getTime();
      })
    );

    // Prefer headlines published within a rolling 24-hour window (avoids midnight-ET cliff
    // collapsing a 15-article feed down to 1 headline right after 00:00 ET).
    const nowMs = Date.now();
    const ONE_DAY_MS = 24 * 60 * 60 * 1000;
    const FUTURE_SKEW_MS = 12 * 60 * 60 * 1000;
    const recentNews = sortedNews.filter((item) => {
      const pubStr = item.publishedAt || item.published_date || item.pubDate;
      if (!pubStr) return false;
      const itemMs = new Date(pubStr).getTime();
      if (Number.isNaN(itemMs)) return false;
      const ageMs = nowMs - itemMs;
      return ageMs >= -FUTURE_SKEW_MS && ageMs <= ONE_DAY_MS;
    });

    const minFreshCount = rotateMode ? 6 : 1;
    const finalNewsPool = recentNews.length >= minFreshCount ? recentNews : sortedNews;
    const finalNewsSlice = finalNewsPool.slice(0, 250);
    let enrichedNewsSlice = finalNewsSlice;
    try {
      enrichedNewsSlice = await newsPaywallService.enrichNewsItemsWithPaywall(finalNewsSlice);
    } catch {
      // Paywall detection failures must never block news retrieval or rendering
      enrichedNewsSlice = finalNewsSlice;
    }

    const sourceErrors =
      newsdataRateLimitState?.isRateLimited && Date.now() < apiCooldowns.newsdata
        ? {
            newsdata: {
              code: "rate_limit" as const,
              resetAtMs: newsdataRateLimitState.resetAtMs,
              limitType: newsdataRateLimitState.limitType,
            },
          }
        : undefined;

    return res.json({
      success: true,
      sources: activeSources,
      configuredSources,
      activeSource: chosenRotationSource,
      ...(sourceErrors ? { sourceErrors } : {}),
      isSimulated: false,
      data: enrichedNewsSlice
    });

  } catch (err: any) {
    const safeMsg = redactErrorMessage(err, "Unable to aggregate financial news.");
    console.error("News aggregation error:", safeMsg);
    return res.json({
      success: false,
      sources: activeSources,
      configuredSources,
      error: safeMsg,
      data: []
    });
  }
});

// ---------------------------------------------------------------------------
// INSTITUTIONAL ACTIVITY (Form 13F) — Exclusively powered by 3spread API
// ---------------------------------------------------------------------------
function handleInstitutionalError(res: express.Response, err: unknown, context: string) {
  if (err instanceof ThreeSpreadError) {
    return res.status(err.status).json({
      success: false,
      requiresKey: Boolean(err.requiresKey),
      rateLimited: Boolean(err.rateLimited),
      error: redactErrorMessage(err, "3spread API request failed."),
      provider: "3spread",
    });
  }
  const msg = redactErrorMessage(err, "Failed to retrieve institutional holdings data.");
  console.error(`Institutional (${context}) error:`, msg);
  return res.status(502).json({
    success: false,
    requiresKey: false,
    rateLimited: false,
    error: "Unable to retrieve institutional holdings data from 3spread.",
    provider: "3spread",
  });
}

app.get("/api/institutional/status", async (req, res) => {
  try {
    const configured = isThreeSpreadConfigured();
    if (!configured) {
      return res.json({
        success: true,
        configured: false,
        requiresKey: true,
        provider: "3spread",
        availablePeriods: [],
        freshness: null,
      });
    }
    const force = req.query.force === "true";
    const { periods, freshness } = await getAvailableReportingPeriods(force);
    return res.json({
      success: true,
      configured: true,
      requiresKey: false,
      provider: "3spread",
      availablePeriods: periods,
      freshness,
    });
  } catch (err) {
    return handleInstitutionalError(res, err, "status");
  }
});

app.get("/api/institutional/holdings", async (req, res) => {
  try {
    const data = await getInstitutionalHoldingsData({
      ticker: typeof req.query.ticker === "string" ? req.query.ticker : undefined,
      cusip: typeof req.query.cusip === "string" ? req.query.cusip : undefined,
      issuer: typeof req.query.issuer === "string" ? req.query.issuer : undefined,
      managerCik: typeof req.query.managerCik === "string" ? req.query.managerCik : undefined,
      managerQuery: typeof req.query.managerQuery === "string" ? req.query.managerQuery : undefined,
      period: typeof req.query.period === "string" ? req.query.period : undefined,
      sortBy: typeof req.query.sortBy === "string" ? req.query.sortBy : undefined,
      sortDir: typeof req.query.sortDir === "string" ? req.query.sortDir : undefined,
      statusFilter: typeof req.query.statusFilter === "string" ? req.query.statusFilter : undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : 50,
      force: req.query.force === "true",
    });
    return res.json({ success: true, provider: "3spread", ...data });
  } catch (err) {
    return handleInstitutionalError(res, err, "holdings");
  }
});

app.get("/api/institutional/accumulation", async (req, res) => {
  try {
    const data = await getInstitutionalAccumulation({
      period: typeof req.query.period === "string" ? req.query.period : undefined,
      minIncreasing: req.query.minIncreasing ? Number(req.query.minIncreasing) : 2,
      minPctIncrease: req.query.minPctIncrease ? Number(req.query.minPctIncrease) : 0,
      minNewPositions: req.query.minNewPositions ? Number(req.query.minNewPositions) : 0,
      search: typeof req.query.search === "string" ? req.query.search : undefined,
      sortBy: typeof req.query.sortBy === "string" ? req.query.sortBy : undefined,
      sortDir: typeof req.query.sortDir === "string" ? req.query.sortDir : undefined,
      force: req.query.force === "true",
    });
    return res.json({ success: true, provider: "3spread", ...data });
  } catch (err) {
    return handleInstitutionalError(res, err, "accumulation");
  }
});

app.get("/api/institutional/investors", async (req, res) => {
  try {
    const data = await getInstitutionalManagersDirectory({
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      period: typeof req.query.period === "string" ? req.query.period : undefined,
      force: req.query.force === "true",
    });
    return res.json({ success: true, provider: "3spread", ...data });
  } catch (err) {
    return handleInstitutionalError(res, err, "investors");
  }
});

app.get("/api/institutional/investor/:cik", async (req, res) => {
  try {
    const data = await getInstitutionalInvestorProfile({
      cik: req.params.cik,
      period: typeof req.query.period === "string" ? req.query.period : undefined,
      force: req.query.force === "true",
    });
    return res.json({ success: true, provider: "3spread", ...data });
  } catch (err) {
    return handleInstitutionalError(res, err, "investor-profile");
  }
});

app.get("/api/institutional/changes", async (req, res) => {
  try {
    const data = await getInstitutionalPositionChanges({
      category: typeof req.query.category === "string" ? req.query.category : "ALL",
      ticker: typeof req.query.ticker === "string" ? req.query.ticker : undefined,
      cusip: typeof req.query.cusip === "string" ? req.query.cusip : undefined,
      managerQuery: typeof req.query.managerQuery === "string" ? req.query.managerQuery : undefined,
      period: typeof req.query.period === "string" ? req.query.period : undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : 50,
      force: req.query.force === "true",
    });
    return res.json({ success: true, provider: "3spread", ...data });
  } catch (err) {
    return handleInstitutionalError(res, err, "changes");
  }
});

app.get("/api/institutional/sector-rotation", async (req, res) => {
  try {
    const data = await getSectorRotationData({
      period: typeof req.query.period === "string" ? req.query.period : undefined,
      windowDays: req.query.windowDays ? Number(req.query.windowDays) : 90,
      force: req.query.force === "true",
    });
    return res.json({ success: true, ...data });
  } catch (err) {
    const safeMsg = redactErrorMessage(err, "Failed to load Sector Rotation data.");
    console.error("Institutional sector-rotation API error:", safeMsg);
    return res.status(500).json({
      success: false,
      error: safeMsg,
    });
  }
});

// INSIDER TRADING (SEC Form 3/4/5) — Powered by 3spread /v1/insiders + /v1/insiders/transactions
app.get("/api/insiders", async (req, res) => {
  const rawTicker = typeof req.query.ticker === "string" ? req.query.ticker.trim().toUpperCase() : "";
  const limit = req.query.limit ? Number(req.query.limit) : 20;
  const offset = req.query.offset ? Number(req.query.offset) : 0;
  const force = req.query.force === "true";

  if (!rawTicker) {
    return res.status(400).json({
      success: false,
      provider: "3spread",
      ticker: "",
      issuerName: null,
      records: [],
      limit: 20,
      offset: 0,
      hasMore: false,
      windowStart: null,
      windowEnd: null,
      dataMode: "transactions",
      fetchedAt: null,
      error: "Ticker symbol is required.",
    });
  }

  if (!isThreeSpreadConfigured()) {
    return res.status(503).json({
      success: false,
      provider: "3spread",
      requiresKey: true,
      ticker: rawTicker,
      issuerName: null,
      records: [],
      limit: Math.min(50, Math.max(1, Math.floor(limit) || 20)),
      offset: Math.max(0, Math.floor(offset) || 0),
      hasMore: false,
      windowStart: null,
      windowEnd: null,
      dataMode: "transactions",
      fetchedAt: null,
      error: "Insider trading data requires THREESPREAD_API_KEY configuration on the server.",
    });
  }

  try {
    const data = await getInsiderTradingByTicker({
      ticker: rawTicker,
      limit,
      offset,
      force,
    });
    return res.json(data);
  } catch (err: any) {
    const credentialsConfigured = isThreeSpreadConfigured();
    if (err instanceof ThreeSpreadError) {
      const status = err.status;
      const endpoint = err.endpoint || "/v1/insiders";
      const providerCode = err.providerCode || (status === 401 || status === 403 ? "UNAUTHORIZED" : status === 429 ? "RATE_LIMITED" : "PROVIDER_ERROR");
      const sanitizedProviderMsg = redactErrorMessage(err, "Provider request failed.");

      const diagnosticMessage = `[3spread Diagnostic] Insider trading retrieval failed: status=${status}, code=${providerCode}, endpoint=${endpoint}, credentialsConfigured=${credentialsConfigured}, message="${sanitizedProviderMsg}"`;
      if (status >= 500) {
        console.error(diagnosticMessage);
      } else {
        console.warn(diagnosticMessage);
      }

      let userMessage = redactErrorMessage(err, "Unable to retrieve insider trading data.");
      if (status === 401 || status === 403) {
        userMessage = "3spread API authentication failed. Verify the configured THREESPREAD_API_KEY.";
      } else if (status === 429) {
        userMessage = "3spread API rate limit reached. Please wait a moment and retry.";
      } else if (status === 400 || status === 422) {
        userMessage = redactErrorMessage(err, "Invalid insider trading query parameters.");
      } else if (status >= 500) {
        userMessage = "Insider trading data is temporarily unavailable from 3spread.";
      }
      return res.status(status).json({
        success: false,
        provider: "3spread",
        requiresKey: Boolean(err.requiresKey),
        rateLimited: Boolean(err.rateLimited),
        ticker: rawTicker,
        issuerName: null,
        records: [],
        limit: Math.min(50, Math.max(1, Math.floor(limit) || 20)),
        offset: Math.max(0, Math.floor(offset) || 0),
        hasMore: false,
        windowStart: null,
        windowEnd: null,
        dataMode: "transactions",
        fetchedAt: null,
        error: userMessage,
      });
    }

    const safeMsg = redactErrorMessage(err, "Unable to retrieve insider trading data.");
    console.error(
      `[3spread Diagnostic] Unexpected error during insider trading retrieval: status=502, code=UNEXPECTED_ERROR, endpoint=/v1/insiders, credentialsConfigured=${credentialsConfigured}, message="${safeMsg}"`
    );
    return res.status(502).json({
      success: false,
      provider: "3spread",
      ticker: rawTicker,
      issuerName: null,
      records: [],
      limit: Math.min(50, Math.max(1, Math.floor(limit) || 20)),
      offset: Math.max(0, Math.floor(offset) || 0),
      hasMore: false,
      windowStart: null,
      windowEnd: null,
      dataMode: "transactions",
      fetchedAt: null,
      error: "Unable to retrieve insider trading data.",
    });
  }
});

// DES FUNDAMENTALS FINANCIALS ENDPOINT — Powered by 3spread /v1/financials/metrics + /v1/financials/factors
app.get("/api/etf/underlying", async (req, res) => {
  const symbol = typeof req.query.symbol === "string" ? req.query.symbol.trim().toUpperCase() : "";
  const force = req.query.force === "true";

  if (!symbol) {
    return res.status(400).json({
      success: false,
      error: "Symbol query parameter is required.",
    });
  }

  try {
    const resolution = await resolveEtfUnderlying(
      symbol,
      fetchYahooQuoteSummary,
      async (q) => fetchYahooSearchDetailed(q, 5, 0),
      force
    );
    return res.json({
      success: true,
      ...resolution,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || "Failed to resolve ETF underlying.",
    });
  }
});

// DES FUNDAMENTALS FINANCIALS ENDPOINT — Powered by 3spread /v1/financials/metrics + /v1/financials/factors
app.get("/api/financials/fundamentals", async (req, res) => {
  const symbol = typeof req.query.symbol === "string" ? req.query.symbol.trim().toUpperCase() : "";
  const periodType = req.query.periodType === "quarterly" ? "quarterly" : "annual";
  const force = req.query.force === "true";

  if (!symbol) {
    return res.status(400).json({
      success: false,
      symbol: "",
      periodType,
      periods: [],
      error: "Ticker symbol is required.",
    });
  }

  if (!isThreeSpreadConfigured()) {
    return res.status(503).json({
      success: false,
      symbol,
      periodType,
      periods: [],
      error: "Fundamentals data requires THREESPREAD_API_KEY configuration on the server.",
    });
  }

  try {
    const data = await fetchCompanyFundamentals(symbol, periodType, force);
    return res.json(data);
  } catch (err: any) {
    if (err instanceof ThreeSpreadError) {
      return res.status(err.status).json({
        success: false,
        symbol,
        periodType,
        periods: [],
        error: redactErrorMessage(err, "Unable to retrieve company fundamentals."),
      });
    }

    const safeMsg = redactErrorMessage(err, "Unable to retrieve company fundamentals.");
    console.error(`[Fundamentals Error] Symbol: ${symbol}, Error: ${safeMsg}`);
    return res.status(502).json({
      success: false,
      symbol,
      periodType,
      periods: [],
      error: "Unable to retrieve company fundamentals.",
    });
  }
});

// DES FUNDAMENTALS — Dividend Per Share (Yahoo Finance events=div, range=10y)
app.get("/api/financials/dividends", async (req, res) => {
  const symbol = typeof req.query.symbol === "string" ? req.query.symbol.trim().toUpperCase() : "";
  const force = req.query.force === "true";

  if (!symbol) {
    return res.status(400).json({
      success: false,
      symbol: "",
      status: "error",
      provider: "yahoo",
      annual: [],
      events: [],
      error: "Ticker symbol is required.",
    });
  }

  const data = await fetchYahooDividends(symbol, { force });
  return res.status(data.status === "error" ? 502 : 200).json(data);
});

// HILO (Market Highs & Lows) Endpoints
app.get("/api/hilo/summary", (_req, res) => {
  try {
    const history = loadHiloHistory();
    const latestRec = history.records.length > 0 ? history.records[history.records.length - 1] : null;
    if (!latestRec) {
      return res.status(404).json({ success: false, error: "No HILO breadth history available." });
    }
    return res.json({
      success: true,
      record: {
        date: latestRec.date,
        filterRuleVersion: latestRec.filterRuleVersion,
        provenance: latestRec.provenance,
        eligibleCount: latestRec.eligibleCount,
        validBarCount: latestRec.validBarCount,
        sufficientHistoryCount: latestRec.sufficientHistoryCount,
        evaluatedCount: latestRec.evaluatedCount,
        coverage: latestRec.coverage,
        isComplete: latestRec.isComplete,
        maturity: latestRec.maturity,
        isMature: latestRec.isMature,
        intraday: latestRec.intraday,
        closing: latestRec.closing,
        approachingHighCount: latestRec.approachingHighCount,
        approachingLowCount: latestRec.approachingLowCount,
      },
      survivorshipNote: history.survivorshipNote,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || "Failed to load HILO summary" });
  }
});

app.get("/api/hilo/stocks", (req, res) => {
  try {
    const history = loadHiloHistory();
    const latestRec = history.records.length > 0 ? history.records[history.records.length - 1] : null;
    const latest = loadHiloLatest();
    if (!latest && !latestRec) {
      return res.status(404).json({ success: false, error: "No HILO stock snapshot available." });
    }
    const category = String(req.query.category || "intraday_highs").toLowerCase();
    const q = String(req.query.q || "").trim().toUpperCase();

    const latestMatchesHistory =
      latest &&
      latestRec &&
      latest.asOfDate === latestRec.date &&
      latest.filterRuleVersion === latestRec.filterRuleVersion &&
      (!latestRec.runId || !latest.runId || latest.runId === latestRec.runId);

    if (latestMatchesHistory && latest) {
      const evaluated = latest.rows.filter((r) => r.status === "evaluated");
      let filtered = evaluated;
      if (category === "intraday_highs") filtered = evaluated.filter((r) => r.isNewIntradayHigh);
      else if (category === "intraday_lows") filtered = evaluated.filter((r) => r.isNewIntradayLow);
      else if (category === "closing_highs") filtered = evaluated.filter((r) => r.isNewClosingHigh);
      else if (category === "closing_lows") filtered = evaluated.filter((r) => r.isNewClosingLow);
      else if (category === "approaching_highs") filtered = evaluated.filter((r) => r.isApproachingHigh);
      else if (category === "approaching_lows") filtered = evaluated.filter((r) => r.isApproachingLow);

      if (q) {
        filtered = filtered.filter((r) => r.symbol.includes(q));
      }

      return res.json({
        success: true,
        asOfDate: latest.asOfDate,
        runId: latest.runId ?? latestRec.runId,
        filterRuleVersion: latest.filterRuleVersion,
        isComplete: latest.isComplete,
        coverage: latest.coverage,
        totalCount: filtered.length,
        rows: filtered,
      });
    }

    return res.status(503).json({
      success: false,
      error: "HILO latest stock snapshot is stale or mismatched with authoritative history. Refresh required.",
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || "Failed to load HILO stocks" });
  }
});

let hiloCalendarCache: { key: string; dates: string[]; expiresAt: number } | null = null;

app.get("/api/hilo/history", async (req, res) => {
  try {
    const rawPeriod = String(req.query.period || "3M").toUpperCase();
    const period: HiloHistoryPeriod =
      rawPeriod === "1M" || rawPeriod === "3M" || rawPeriod === "6M" || rawPeriod === "1Y"
        ? rawPeriod
        : "3M";

    const history = loadHiloHistory();
    let calendarDates: string[] | null = null;
    if (history.records.length > 0) {
      const start = history.records[0].date;
      const end = history.records[history.records.length - 1].date;
      const cacheKey = `${start}:${end}`;
      if (hiloCalendarCache && hiloCalendarCache.key === cacheKey && hiloCalendarCache.expiresAt > Date.now()) {
        calendarDates = hiloCalendarCache.dates;
      } else {
        const calRes = await getAlpacaMarketCalendar(start, end);
        if (calRes.success && Array.isArray(calRes.data)) {
          calendarDates = calRes.data.map((d) => d.date);
          hiloCalendarCache = { key: cacheKey, dates: calendarDates, expiresAt: Date.now() + 60 * 60 * 1000 };
        }
      }
    }

    const result = buildHiloHistorySeries(history, calendarDates, period);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || "Failed to build HILO history" });
  }
});

app.get("/api/hilo/sectors", async (_req, res) => {
  try {
    const history = loadHiloHistory();
    const latestRec = history.records.length > 0 ? history.records[history.records.length - 1] : null;
    if (!latestRec) {
      return res.status(404).json({ success: false, error: "No HILO breadth history available." });
    }
    const sectorMap = loadHiloSectorMap();
    const agg = aggregateHiloSectors(latestRec, sectorMap);
    const workerStatus = getHiloSectorWorkerStatus(latestRec.evaluatedSymbols);

    // Trigger non-blocking background enrichment if not yet running and symbols remain unprocessed
    if (!workerStatus.isRunning && workerStatus.notYetProcessed > 0) {
      getHiloEligibleUniverse()
        .then((u) => runHiloSectorBatch(u.retained))
        .catch(() => {});
    }

    return res.json({
      success: true,
      asOfDate: latestRec.date,
      runId: latestRec.runId,
      filterRuleVersion: latestRec.filterRuleVersion,
      taxonomy: "gics_aligned",
      taxonomyLabel: "GICS-aligned (Yahoo provider-reported)",
      historicalNote:
        "Historical sector trends use current sector classifications and do not represent historical sector membership.",
      workerStatus,
      ...agg,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || "Failed to load HILO sectors" });
  }
});

app.get("/api/hilo/sectors/history", async (req, res) => {
  try {
    const rawPeriod = String(req.query.period || "3M").toUpperCase();
    const period: HiloHistoryPeriod =
      rawPeriod === "1M" || rawPeriod === "3M" || rawPeriod === "6M" || rawPeriod === "1Y"
        ? rawPeriod
        : "3M";
    const sectorId = String(req.query.sector || "TECHNOLOGY").toUpperCase() as SectorId | "UNCLASSIFIED";

    const history = loadHiloHistory();
    let calendarDates: string[] | null = null;
    if (history.records.length > 0) {
      const start = history.records[0].date;
      const end = history.records[history.records.length - 1].date;
      const cacheKey = `${start}:${end}`;
      if (hiloCalendarCache && hiloCalendarCache.key === cacheKey && hiloCalendarCache.expiresAt > Date.now()) {
        calendarDates = hiloCalendarCache.dates;
      } else {
        const calRes = await getAlpacaMarketCalendar(start, end);
        if (calRes.success && Array.isArray(calRes.data)) {
          calendarDates = calRes.data.map((d) => d.date);
          hiloCalendarCache = { key: cacheKey, dates: calendarDates, expiresAt: Date.now() + 60 * 60 * 1000 };
        }
      }
    }

    const sectorMap = loadHiloSectorMap();
    const result = buildHiloSectorHistory(history, calendarDates, sectorMap, sectorId, period);
    return res.json({
      success: true,
      historicalNote:
        "Historical sector trends use current sector classifications, not historical sector membership.",
      ...result,
    });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || "Failed to build HILO sector history" });
  }
});

// Quality Growth Screener Status Endpoint
app.get("/api/screener/status", (req, res) => {
  try {
    const status = screenerScheduler.getStatus();
    return res.json({ success: true, ...status });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message || "Failed to get screener status" });
  }
});

// Quality Growth Screener Results Endpoint
app.get("/api/screener/quality-growth", async (req, res) => {
  return handleQualityGrowthScreenerRequest(req, res);
});

// Congressional Trading Routes
app.get("/api/congress/status", async (req, res) => {
  try {
    const refresh = req.query.refresh === "true" || req.query.checkIndex === "true";
    if (refresh) {
      const result = await runIngestionBackfill({ forceCheckIndex: false });
      const status = getCongressTradingStatus();
      return res.json({
        ...status,
        indexCheckRan: result.indexCheckRan,
        newFilingsFound: result.newFilingsFound,
        cooldownActive: result.cooldownActive,
        cooldownRemainingSeconds: result.cooldownRemainingSeconds,
      });
    }

    const status = getCongressTradingStatus();
    return res.json(status);
  } catch (err) {
    console.error("Congress status endpoint error:", err);
    return res.status(500).json({
      success: false,
      error: "Failed to retrieve Congressional trading status.",
    });
  }
});

app.get("/api/congress/trades", (req, res) => {
  try {
    const party = typeof req.query.party === "string" ? req.query.party : undefined;
    const type = typeof req.query.type === "string" ? req.query.type : undefined;
    const owner = typeof req.query.owner === "string" ? req.query.owner : undefined;
    const ticker = typeof req.query.ticker === "string" ? req.query.ticker : undefined;
    const politician = typeof req.query.politician === "string" ? req.query.politician : undefined;
    const assetGroup = typeof req.query.assetGroup === "string" ? req.query.assetGroup : undefined;
    const dateFrom = typeof req.query.dateFrom === "string" ? req.query.dateFrom : undefined;
    const dateTo = typeof req.query.dateTo === "string" ? req.query.dateTo : undefined;
    const sortBy =
      req.query.sortBy === "transactionDate" || req.query.sortBy === "amount"
        ? req.query.sortBy
        : "disclosureDate";
    const sortDir = req.query.sortDir === "asc" ? "asc" : "desc";
    const page = req.query.page ? parseInt(String(req.query.page), 10) : 1;
    const pageSize = req.query.pageSize ? parseInt(String(req.query.pageSize), 10) : 50;

    const data = queryCongressTrades({
      party,
      type,
      owner,
      ticker,
      politician,
      assetGroup,
      dateFrom,
      dateTo,
      sortBy,
      sortDir,
      page,
      pageSize,
    });

    return res.json(data);
  } catch (err) {
    console.error("Congress trades endpoint error:", err);
    return res.status(500).json({
      success: false,
      error: "Failed to query Congressional trades.",
      trades: [],
      totalTrades: 0,
      page: 1,
      pageSize: 50,
      totalPages: 1,
      isStale: true,
      lastUpdated: null,
    });
  }
});

// Configure Vite integration for develop and static assets for build

async function startServer() {
  // Prevent unmatched or errored /api/* requests from falling through to SPA HTML
  app.use("/api", (_req, res) => {
    return res.status(404).json({
      success: false,
      error: "API route not found",
    });
  });

  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith("/api")) {
      const safeMsg = redactErrorMessage(err, "Internal server error");
      console.error("Unhandled API error:", safeMsg);
      return res.status(err?.status || 500).json({
        success: false,
        error: safeMsg,
      });
    }
    return next(err);
  });

  let vite: Awaited<ReturnType<typeof createViteServer>> | null = null;
  if (process.env.NODE_ENV !== "production") {
    const hmrDisabled = process.env.DISABLE_HMR === "true";
    vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(hmrDisabled ? { hmr: false, ws: false, watch: null } : {}),
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const httpServer = app.listen(PORT, "0.0.0.0", () => {
    console.log(`QUORIX server running on http://localhost:${PORT}`);
    // Initialize background congressional trading ingest
    initializeCongressionalTradingService();
    // Initialize Quality Growth Screener snapshot scheduler
    screenerScheduler.start().catch((err) => {
      console.error("[Screener Scheduler] Failed to initialize:", err);
    });
    // Initialize HILO (Market Highs & Lows) snapshot scheduler
    hiloScheduler.start();
  });

  const shutdown = () => {
    screenerScheduler.stop();
    hiloScheduler.stop();
    httpServer.close(() => {
      if (vite) {
        vite.close().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

const isDirectRun = Boolean(
  process.argv[1] &&
    (process.argv[1].endsWith("server.ts") || process.argv[1].endsWith("server.cjs") || process.argv[1].endsWith("server.js"))
);

if (isDirectRun && process.env.NODE_ENV !== "test") {
  startServer().catch((err) => {
    console.error("Failed to start QUORIX server:", err);
    process.exit(1);
  });
}
