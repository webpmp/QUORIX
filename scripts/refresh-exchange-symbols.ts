import fs from 'node:fs';
import path from 'node:path';

export interface ExchangeSymbolEntry {
  symbol: string;
  name: string;
}

const NASDAQ_LISTED_URL = 'https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt';
const OTHER_LISTED_URL = 'https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt';

function parsePipeDelimited(text: string, symbolCol: number, nameCol: number, testIssueCol: number): ExchangeSymbolEntry[] {
  const lines = text.split(/\r?\n/);
  const entries: ExchangeSymbolEntry[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('File Creation Time:')) continue;
    const cols = line.split('|');
    const symbol = (cols[symbolCol] || '').trim().toUpperCase();
    const name = (cols[nameCol] || '').trim();
    const testIssue = (cols[testIssueCol] || '').trim().toUpperCase();
    if (!symbol || testIssue === 'Y' || !/^[A-Z0-9.-]{1,10}$/.test(symbol)) continue;
    entries.push({ symbol, name: name || symbol });
  }
  return entries;
}

async function main() {
  const [nasdaqRes, otherRes] = await Promise.all([
    fetch(NASDAQ_LISTED_URL),
    fetch(OTHER_LISTED_URL),
  ]);
  if (!nasdaqRes.ok || !otherRes.ok) {
    throw new Error(`Failed to fetch NASDAQ Trader directories: ${nasdaqRes.status} / ${otherRes.status}`);
  }
  const [nasdaqText, otherText] = await Promise.all([nasdaqRes.text(), otherRes.text()]);

  // nasdaqlisted.txt: Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares
  const nasdaqEntries = parsePipeDelimited(nasdaqText, 0, 1, 3);
  // otherlisted.txt: ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol
  const otherEntries = parsePipeDelimited(otherText, 0, 1, 6);

  const bySymbol = new Map<string, string>();
  for (const e of [...nasdaqEntries, ...otherEntries]) {
    if (!bySymbol.has(e.symbol)) {
      bySymbol.set(e.symbol, e.name);
    }
  }

  const sorted: ExchangeSymbolEntry[] = Array.from(bySymbol.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([symbol, name]) => ({ symbol, name }));

  const outPath = path.resolve(process.cwd(), 'src/data/exchange-symbols.json');
  fs.writeFileSync(outPath, JSON.stringify(sorted) + '\n', 'utf8');
  console.log(`Updated ${outPath} with ${sorted.length} symbols.`);
}

main();
