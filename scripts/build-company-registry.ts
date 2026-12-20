import fs from 'node:fs';
import path from 'node:path';

export interface CompanyRegistryEntry {
  cik: number;
  name: string;
  ticker: string;
  exchange: string | null;
}

export interface CompanyRegistrySnapshot {
  source: string;
  generatedAt: string;
  recordCount: number;
  uniqueCiks: number;
  exchanges: Record<string, number>;
  skippedCount: number;
  records: CompanyRegistryEntry[];
}

export const SEC_COMPANY_TICKERS_URL = 'https://www.sec.gov/files/company_tickers_exchange.json';
export const DEFAULT_USER_AGENT = 'QUORIX-Research/1.0 (contact@quorix.app)';
export const DEFAULT_OUTPUT_PATH = path.resolve(
  process.cwd(),
  'data/snapshots/company_registry.json'
);

interface SecCompanyTickersPayload {
  fields?: unknown;
  data?: unknown;
}

export function validateAndTransformSecPayload(payload: unknown): CompanyRegistrySnapshot {
  if (!payload || typeof payload !== 'object') {
    throw new Error('SEC payload must be an object.');
  }
  const { fields, data } = payload as SecCompanyTickersPayload;
  if (
    !Array.isArray(fields) ||
    fields.length < 4 ||
    fields[0] !== 'cik' ||
    fields[1] !== 'name' ||
    fields[2] !== 'ticker' ||
    fields[3] !== 'exchange'
  ) {
    throw new Error(
      `Unexpected SEC dataset fields: expected ['cik','name','ticker','exchange'], got ${JSON.stringify(fields)}`
    );
  }
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('SEC dataset data array is missing or empty.');
  }

  const records: CompanyRegistryEntry[] = [];
  const uniqueCiks = new Set<number>();
  const exchanges: Record<string, number> = {};
  let skippedCount = 0;

  for (const row of data) {
    if (!Array.isArray(row) || row.length < 4) {
      skippedCount += 1;
      continue;
    }
    const rawCik = row[0];
    const rawName = row[1];
    const rawTicker = row[2];
    const rawExchange = row[3];

    const cik = Number(rawCik);
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    const ticker = typeof rawTicker === 'string' ? rawTicker.trim().toUpperCase() : '';
    const exchange =
      typeof rawExchange === 'string' && rawExchange.trim().length > 0
        ? rawExchange.trim()
        : null;

    if (!Number.isFinite(cik) || cik <= 0 || !name || !ticker) {
      skippedCount += 1;
      continue;
    }

    records.push({ cik, name, ticker, exchange });
    uniqueCiks.add(cik);
    const exKey = exchange ?? '(none)';
    exchanges[exKey] = (exchanges[exKey] || 0) + 1;
  }

  if (records.length === 0) {
    throw new Error('No valid records found in SEC dataset.');
  }

  return {
    source: SEC_COMPANY_TICKERS_URL,
    generatedAt: new Date().toISOString(),
    recordCount: records.length,
    uniqueCiks: uniqueCiks.size,
    exchanges,
    skippedCount,
    records,
  };
}

export async function buildCompanyRegistry(options?: {
  outputPath?: string;
  fetchImpl?: typeof fetch;
  userAgent?: string;
  url?: string;
}): Promise<CompanyRegistrySnapshot> {
  const outputPath = options?.outputPath ?? DEFAULT_OUTPUT_PATH;
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const userAgent = options?.userAgent ?? (process.env.SEC_USER_AGENT || DEFAULT_USER_AGENT);
  const url = options?.url ?? SEC_COMPANY_TICKERS_URL;

  const res = await fetchImpl(url, {
    headers: { 'User-Agent': userAgent, Accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch SEC dataset: HTTP ${res.status}`);
  }

  const payload = await res.json();
  const snapshot = validateAndTransformSecPayload(payload);

  const dir = path.dirname(outputPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${outputPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(snapshot), 'utf8');
    fs.renameSync(tmpPath, outputPath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      fs.unlinkSync(tmpPath);
    }
    throw err;
  }

  return snapshot;
}

const isMainModule =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.includes('build-company-registry');

if (isMainModule) {
  buildCompanyRegistry()
    .then((snapshot) => {
      console.log(`Company registry updated: ${DEFAULT_OUTPUT_PATH}`);
      console.log(`  Records:        ${snapshot.recordCount}`);
      console.log(`  Unique issuers: ${snapshot.uniqueCiks}`);
      console.log(`  Skipped:        ${snapshot.skippedCount}`);
      console.log(`  Exchanges:      ${JSON.stringify(snapshot.exchanges)}`);
    })
    .catch((err) => {
      console.error('Failed to build company registry:', err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
