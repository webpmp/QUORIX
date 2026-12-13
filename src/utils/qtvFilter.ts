import type { QuorixTvVideo } from '../components/quorixTvTypes';
import type { StockData } from '../types';
import {
  getActiveTickerGroup,
  GP_STRONG_ALIASES,
  normalizeCompanyName,
} from './gpNewsRelevance';

const QTV_TICKER_ALIASES: Record<string, string[]> = {
  TSM: ['TSM', 'TSMC', 'TAIWAN SEMICONDUCTOR', 'TAIWAN SEMICONDUCTOR MANUFACTURING'],
  TSMC: ['TSM', 'TSMC', 'TAIWAN SEMICONDUCTOR', 'TAIWAN SEMICONDUCTOR MANUFACTURING'],
};

export function buildQtvTickerKeywordSets(
  tickers: string[],
  stocks: Record<string, Pick<StockData, 'name'> | undefined>
): string[][] {
  return tickers.map((sym) => {
    const keywords = new Set<string>([sym]);
    const aliases = QTV_TICKER_ALIASES[sym];
    if (aliases) {
      aliases.forEach((a) => keywords.add(a));
    }
    const strongAliases = GP_STRONG_ALIASES[sym];
    if (strongAliases) {
      strongAliases.forEach((a) => keywords.add(a.toUpperCase()));
    }
    const group = getActiveTickerGroup(sym);
    group.forEach((g) => keywords.add(g.toUpperCase()));
    const normCompany = normalizeCompanyName(stocks[sym]?.name);
    if (normCompany && normCompany.length >= 3) {
      keywords.add(normCompany.toUpperCase());
    }
    const companyFirstWord = (stocks[sym]?.name || '').trim().toUpperCase().split(/\s+/)[0] || '';
    if (companyFirstWord.length >= 3) {
      keywords.add(companyFirstWord);
    }
    return Array.from(keywords);
  });
}

function matchesKeyword(text: string, kw: string): boolean {
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![A-Z0-9])${escaped}(?![A-Z0-9])`, 'i').test(text);
}

export function matchesQtvTickerFilter(
  video: Pick<QuorixTvVideo, 'title' | 'broadcasterName'>,
  keywordSets: string[][]
): boolean {
  if (keywordSets.length === 0) return true;
  const upperTitle = video.title.toUpperCase();
  const upperBroadcaster = video.broadcasterName.toUpperCase();
  return keywordSets.some((kwSet) =>
    kwSet.some((kw) => matchesKeyword(upperTitle, kw) || matchesKeyword(upperBroadcaster, kw))
  );
}
