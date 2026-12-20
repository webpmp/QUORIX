import fs from 'node:fs';
import path from 'node:path';

export interface CompanyRegistryEntry {
  cik: number;
  name: string;
  ticker: string;
  exchange: string | null;
}

export interface CompanyRegistrySnapshot {
  source?: string;
  generatedAt?: string;
  recordCount: number;
  uniqueCiks: number;
  exchanges?: Record<string, number>;
  skippedCount?: number;
  records: CompanyRegistryEntry[];
}

export interface CompanyRegistryIndexes {
  byExactName: Map<string, CompanyRegistryEntry[]>;
  byNormalizedName: Map<string, CompanyRegistryEntry[]>;
  singleWordNames: Set<string>;
  recordCount: number;
  loaded: boolean;
}

export const DEFAULT_REGISTRY_PATH = path.resolve(
  process.cwd(),
  'data/snapshots/company_registry.json'
);

// Only strip legal entity suffixes. Meaningful words like Technologies, Systems,
// Group, Holdings, Financial, and International are intentionally preserved.
const LEGAL_SUFFIX_RE =
  /(?:[,\s]+(?:incorporated|inc\.?|corporation|corp\.?|limited|ltd\.?|plc\.?|llc\.?|l\.p\.?|lp\.?|n\.v\.?|nv\.?|s\.a\.?|sa\.?|co\.?|company|class\s+[a-z]|series\s+[a-z]|\/[a-z]{2,3}\/))+$/i;

const EXCHANGE_PRIORITY: Record<string, number> = {
  NASDAQ: 0,
  NYSE: 1,
  'NYSE ARCA': 2,
  CBOE: 3,
  TXSE: 4,
  OTC: 5,
};

function exchangeRank(exchange: string | null): number {
  if (!exchange) return 99;
  return EXCHANGE_PRIORITY[exchange.toUpperCase()] ?? 50;
}

export function normalizeCompanyName(raw: string): string {
  if (!raw) return '';
  let s = raw
    .trim()
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[.,;:!?()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Iteratively strip trailing legal suffixes only (e.g. "Apple Inc." -> "apple",
  // "NVIDIA CORP" -> "nvidia", "BlackBerry Limited" -> "blackberry").
  let prev = '';
  while (s !== prev) {
    prev = s;
    const stripped = s.replace(LEGAL_SUFFIX_RE, '').trim();
    if (stripped.length >= 2) {
      s = stripped;
    }
  }
  return s;
}

export function normalizeExactName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ');
}

function sortEntriesDeterministically(entries: CompanyRegistryEntry[]): CompanyRegistryEntry[] {
  return [...entries].sort((a, b) => {
    const exDiff = exchangeRank(a.exchange) - exchangeRank(b.exchange);
    if (exDiff !== 0) return exDiff;
    if (a.ticker.length !== b.ticker.length) return a.ticker.length - b.ticker.length;
    return a.ticker.localeCompare(b.ticker);
  });
}

function buildEmptyIndexes(): CompanyRegistryIndexes {
  return {
    byExactName: new Map(),
    byNormalizedName: new Map(),
    singleWordNames: new Set(),
    recordCount: 0,
    loaded: false,
  };
}

function pushUnique(map: Map<string, CompanyRegistryEntry[]>, key: string, entry: CompanyRegistryEntry): void {
  if (!key) return;
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  if (!list.some((e) => e.ticker === entry.ticker && e.cik === entry.cik && e.exchange === entry.exchange)) {
    list.push(entry);
  }
}

export function buildIndexesFromSnapshot(snapshot: CompanyRegistrySnapshot): CompanyRegistryIndexes {
  const byExactName = new Map<string, CompanyRegistryEntry[]>();
  const byNormalizedName = new Map<string, CompanyRegistryEntry[]>();
  const singleWordNames = new Set<string>();

  for (const record of snapshot.records) {
    if (!record || !record.name || !record.ticker) continue;
    const entry: CompanyRegistryEntry = {
      cik: record.cik,
      name: record.name.trim(),
      ticker: record.ticker.trim().toUpperCase(),
      exchange: record.exchange ? record.exchange.trim() : null,
    };

    const exactKey = normalizeExactName(entry.name);
    const normKey = normalizeCompanyName(entry.name);

    pushUnique(byExactName, exactKey, entry);
    pushUnique(byNormalizedName, normKey, entry);

    if (normKey && /^[a-z0-9&.-]{3,24}$/.test(normKey) && !normKey.includes(' ')) {
      singleWordNames.add(normKey);
    }
  }

  for (const [k, v] of byExactName.entries()) {
    byExactName.set(k, sortEntriesDeterministically(v));
  }
  for (const [k, v] of byNormalizedName.entries()) {
    byNormalizedName.set(k, sortEntriesDeterministically(v));
  }

  return {
    byExactName,
    byNormalizedName,
    singleWordNames,
    recordCount: snapshot.records.length,
    loaded: true,
  };
}

let cachedIndexes: CompanyRegistryIndexes | null = null;
let cachedPath: string | null = null;

export function loadCompanyRegistry(filePath: string = DEFAULT_REGISTRY_PATH): CompanyRegistryIndexes {
  if (cachedIndexes && cachedPath === filePath) {
    return cachedIndexes;
  }

  try {
    if (!fs.existsSync(filePath)) {
      cachedIndexes = buildEmptyIndexes();
      cachedPath = filePath;
      return cachedIndexes;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<CompanyRegistrySnapshot>;
    if (!parsed || !Array.isArray(parsed.records)) {
      cachedIndexes = buildEmptyIndexes();
      cachedPath = filePath;
      return cachedIndexes;
    }
    cachedIndexes = buildIndexesFromSnapshot({
      recordCount: parsed.records.length,
      uniqueCiks: typeof parsed.uniqueCiks === 'number' ? parsed.uniqueCiks : 0,
      records: parsed.records,
    });
    cachedPath = filePath;
    return cachedIndexes;
  } catch {
    cachedIndexes = buildEmptyIndexes();
    cachedPath = filePath;
    return cachedIndexes;
  }
}

export function resetCompanyRegistryCache(): void {
  cachedIndexes = null;
  cachedPath = null;
}

export function lookupCompanyEntries(
  companyName: string,
  indexes: CompanyRegistryIndexes = loadCompanyRegistry()
): CompanyRegistryEntry[] {
  const exactKey = normalizeExactName(companyName);
  const exactMatches = indexes.byExactName.get(exactKey);
  if (exactMatches && exactMatches.length > 0) {
    return exactMatches;
  }

  const normKey = normalizeCompanyName(companyName);
  if (!normKey) return [];
  return indexes.byNormalizedName.get(normKey) ?? [];
}

export function isAmbiguousCompanyMatch(entries: CompanyRegistryEntry[]): boolean {
  if (entries.length <= 1) return false;
  const uniqueCiks = new Set(entries.map((e) => e.cik));
  return uniqueCiks.size > 1;
}

export function getCandidateTickers(
  companyName: string,
  indexes: CompanyRegistryIndexes = loadCompanyRegistry()
): string[] {
  const entries = lookupCompanyEntries(companyName, indexes);
  return Array.from(new Set(entries.map((e) => e.ticker)));
}

export function resolvePreferredCompanyEntry(
  companyName: string,
  indexes: CompanyRegistryIndexes = loadCompanyRegistry()
): CompanyRegistryEntry | null {
  const entries = lookupCompanyEntries(companyName, indexes);
  if (entries.length === 0) return null;
  if (isAmbiguousCompanyMatch(entries)) return null;
  return entries[0];
}

export function isKnownRegistrySingleWordCompany(
  word: string,
  indexes: CompanyRegistryIndexes = loadCompanyRegistry()
): boolean {
  const key = word.trim().toLowerCase();
  if (!key || key.length < 3) return false;
  return indexes.singleWordNames.has(key);
}
