import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CommandPanel from '../src/components/CommandPanel';
import Workspace from '../src/components/Workspace';
import PortfolioRiskMonitorScreen from '../src/components/PortfolioRiskMonitorScreen';
import {
  buildIndustryPieSlices,
  IndustryAllocationPieChart,
} from '../src/components/IndustryAllocationPieChart';
import {
  DEFAULT_PORTFOLIO_THRESHOLDS,
  addPortfolioToStore,
  createEmptyPortfolioStore,
  createPortfolioAccount,
  deletePortfolioFromStore,
  loadPortfolioStore,
  loadPortfolioThresholds,
  removeHoldingFromPortfolio,
  savePortfolioStore,
  savePortfolioThresholds,
  setPortfolioCashBalance,
  updatePortfolioInStore,
  upsertHoldingInPortfolio,
} from '../src/utils/portfolioStorage';
import {
  detectCsvColumnMapping,
  parseCsvText,
  validateCsvImportRows,
} from '../src/utils/portfolioCsv';
import {
  computeDownsideScenario,
  computePortfolioRiskAnalysis,
  filterCompletedDailySeries,
} from '../src/utils/portfolioRiskEngine';
import {
  buildCorrelationMatrix,
  type DailyPricePoint,
  type SecurityHistorySeries,
} from '../src/utils/correlation';
import type { PortfolioSecurityMetadata, StockData } from '../src/types';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

/**
 * Generates deterministic daily adjusted-close series with known return patterns
 * so volatility, covariance, beta, correlation, and drawdown math can be verified exactly.
 */
function buildSeriesFromDailyReturns(
  symbol: string,
  name: string,
  dailyReturns: number[],
  startPrice = 100
): SecurityHistorySeries {
  const bars: DailyPricePoint[] = [];
  let price = startPrice;
  const start = new Date('2025-01-02T00:00:00Z');
  let tradingDayIdx = 0;

  bars.push({
    date: '2025-01-02',
    timestamp: Math.floor(start.getTime() / 1000),
    close: Number(price.toFixed(6)),
    adjClose: Number(price.toFixed(6)),
    usedAdjustedClose: true,
  });

  for (let i = 0; i < dailyReturns.length; i++) {
    tradingDayIdx += 1;
    const d = new Date(start.getTime() + tradingDayIdx * 86400_000);
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
      tradingDayIdx += 1;
      d.setTime(start.getTime() + tradingDayIdx * 86400_000);
    }
    price = price * (1 + dailyReturns[i]);
    const rounded = Number(price.toFixed(6));
    bars.push({
      date: d.toISOString().slice(0, 10),
      timestamp: Math.floor(d.getTime() / 1000),
      close: rounded,
      adjClose: rounded,
      usedAdjustedClose: true,
    });
  }

  return {
    symbol,
    name,
    instrumentType: symbol === 'SPY' || symbol === 'TLT' ? 'ETF' : 'EQUITY',
    exchange: 'NASDAQ',
    currency: 'USD',
    priceBasis: 'adjclose',
    adjustedCloseAvailable: true,
    bars,
    earliestDate: bars[0]?.date ?? null,
    latestDate: bars[bars.length - 1]?.date ?? null,
  };
}

function makeFixtureData() {
  const n = 90;
  const spyReturns: number[] = [];
  const techAReturns: number[] = [];
  const techBReturns: number[] = [];
  const hedgeReturns: number[] = [];

  for (let i = 0; i < n; i++) {
    const wave1 = Math.sin((i + 1) * 0.45) * 0.012;
    const wave2 = Math.cos((i + 1) * 0.17) * 0.008;
    const drawShock = i >= 30 && i < 42 ? -0.015 : 0;
    const rSpy = wave1 + wave2 * 0.5 + drawShock;
    const idioA = Math.sin((i + 1) * 1.3) * 0.004;
    const idioB = Math.cos((i + 1) * 1.1) * 0.003;

    spyReturns.push(rSpy);
    techAReturns.push(rSpy * 1.4 + idioA);
    techBReturns.push(rSpy * 1.25 + idioA * 0.85 + idioB * 0.2);
    hedgeReturns.push(-rSpy * 0.6 + idioB * 0.4);
  }

  const spySeries = buildSeriesFromDailyReturns('SPY', 'SPDR S&P 500 ETF Trust', spyReturns, 500);
  const aaplSeries = buildSeriesFromDailyReturns('AAPL', 'Apple Inc.', techAReturns, 200);
  const msftSeries = buildSeriesFromDailyReturns('MSFT', 'Microsoft Corporation', techBReturns, 400);
  const tltSeries = buildSeriesFromDailyReturns('TLT', 'iShares 20+ Year Treasury Bond ETF', hedgeReturns, 90);

  const fetchedAt = '2026-01-15T12:00:00Z';
  const metadataMap: Record<string, PortfolioSecurityMetadata> = {
    AAPL: {
      symbol: 'AAPL',
      valid: true,
      name: 'Apple Inc.',
      exchange: 'NASDAQ',
      instrumentType: 'EQUITY',
      price: 200,
      prevClose: 198,
      changePercent: 1.01,
      sector: 'Technology',
      gicsSectorId: 'TECHNOLOGY',
      industry: 'Consumer Electronics',
      classificationMethod: 'yahoo_search',
      fetchedAt,
    },
    MSFT: {
      symbol: 'MSFT',
      valid: true,
      name: 'Microsoft Corporation',
      exchange: 'NASDAQ',
      instrumentType: 'EQUITY',
      price: 400,
      prevClose: 396,
      changePercent: 1.01,
      sector: 'Technology',
      gicsSectorId: 'TECHNOLOGY',
      industry: 'Software - Infrastructure',
      classificationMethod: 'yahoo_search',
      fetchedAt,
    },
    TLT: {
      symbol: 'TLT',
      valid: true,
      name: 'iShares 20+ Year Treasury Bond ETF',
      exchange: 'NASDAQ',
      instrumentType: 'ETF',
      price: 100,
      prevClose: 100,
      changePercent: 0,
      sector: null,
      gicsSectorId: null,
      industry: null,
      classificationMethod: 'unclassified_fund',
      fetchedAt,
    },
  };

  let portfolio = createPortfolioAccount('Core Growth', 10000);
  portfolio = upsertHoldingInPortfolio(portfolio, {
    ticker: 'AAPL',
    shares: 250, // $50,000 -> 50% of $100,000
    avgCostBasis: 160,
    source: 'manual',
  });
  portfolio = upsertHoldingInPortfolio(portfolio, {
    ticker: 'MSFT',
    shares: 75, // $30,000 -> 30% of $100,000
    avgCostBasis: 350,
    source: 'manual',
  });
  portfolio = upsertHoldingInPortfolio(portfolio, {
    ticker: 'TLT',
    shares: 100, // $10,000 -> 10% of $100,000
    avgCostBasis: 105,
    source: 'csv',
  });

  return {
    portfolio,
    metadataMap,
    historyMap: {
      AAPL: aaplSeries,
      MSFT: msftSeries,
      TLT: tltSeries,
    },
    spySeries,
  };
}

test('Navigation exposes PRM as a dedicated top-level workspace and HELP documents PRM', () => {
  const navHtml = renderToStaticMarkup(
    React.createElement(CommandPanel, {
      stocks: {},
      trackedTickers: ['AAPL', 'MSFT'],
      selectedTicker: 'AAPL',
      onSelectTicker: () => {},
      onReorderTicker: () => {},
      onRemoveTicker: () => {},
      onResetTrackedTickers: () => {},
      activeScreen: 'PRM',
      onSelectScreen: () => {},
    })
  );

  assert.match(navHtml, />PRM</);
  assert.match(navHtml, /PORTFOLIO RISK MONITOR/);
  assert.match(navHtml, /CORRELATION ANALYZER/);

  const helpHtml = renderToStaticMarkup(
    React.createElement(Workspace, {
      activeScreen: 'HELP',
      selectedTicker: 'AAPL',
      stocks: {},
      currencies: [],
      economics: [],
      onExecuteCommand: () => {},
    })
  );

  assert.match(helpHtml, /PRM/);
  assert.match(helpHtml, /Portfolio Risk Monitor/);
});

test('Portfolio storage supports empty default, multi-portfolio isolation, duplicate prevention, and localStorage round-trip', () => {
  const storage = new MemoryStorage();

  // Default state has no mock/simulated holdings
  const emptyStore = loadPortfolioStore(storage);
  assert.equal(emptyStore.portfolios.length, 0);
  assert.equal(emptyStore.activePortfolioId, null);

  // Create two independent portfolios via store helpers
  const step1 = addPortfolioToStore(createEmptyPortfolioStore(), 'Taxable Account', 5000);
  const p1Id = step1.created.id;
  let store = updatePortfolioInStore(step1.store, p1Id, (p) => {
    let next = upsertHoldingInPortfolio(p, {
      ticker: 'aapl',
      shares: 10,
      avgCostBasis: 150,
      source: 'manual',
    });
    // Replace mode overwrites without creating duplicate
    next = upsertHoldingInPortfolio(
      next,
      { ticker: 'AAPL', shares: 15, avgCostBasis: 160, source: 'manual' },
      'replace'
    );
    assert.equal(next.holdings.length, 1);
    assert.equal(next.holdings[0].shares, 15);
    assert.equal(next.holdings[0].avgCostBasis, 160);

    // Add mode merges shares and computes weighted average cost basis
    next = upsertHoldingInPortfolio(
      next,
      { ticker: 'AAPL', shares: 5, avgCostBasis: 200, source: 'csv' },
      'add'
    );
    return next;
  });

  const p1After = store.portfolios.find((p) => p.id === p1Id)!;
  assert.equal(p1After.holdings.length, 1);
  assert.equal(p1After.holdings[0].shares, 20);
  assert.ok(Math.abs((p1After.holdings[0].avgCostBasis ?? 0) - 170) < 1e-6);

  const step2 = addPortfolioToStore(store, 'IRA Retirement', 1250);
  const p2Id = step2.created.id;
  store = updatePortfolioInStore(step2.store, p2Id, (p) => {
    let next = upsertHoldingInPortfolio(p, {
      ticker: 'MSFT',
      shares: 8,
      avgCostBasis: 380,
      source: 'tracked_watchlist',
    });
    next = setPortfolioCashBalance(next, 2500);
    return next;
  });

  assert.equal(store.portfolios.length, 2);
  assert.equal(store.activePortfolioId, p2Id);

  // Persist and reload
  savePortfolioStore(storage, store);
  const reloaded = loadPortfolioStore(storage);
  assert.equal(reloaded.portfolios.length, 2);
  assert.equal(reloaded.portfolios[0].holdings[0].ticker, 'AAPL');
  assert.equal(reloaded.portfolios[1].holdings[0].ticker, 'MSFT');
  assert.equal(reloaded.portfolios[1].cashBalance, 2500);

  // Remove holding on p1 without affecting p2
  const afterUpdate = updatePortfolioInStore(reloaded, p1Id, (p) =>
    removeHoldingFromPortfolio(p, 'AAPL')
  );
  assert.equal(afterUpdate.portfolios[0].holdings.length, 0);
  assert.equal(afterUpdate.portfolios[1].holdings.length, 1);

  // Delete portfolio switches activePortfolioId cleanly
  const afterDelete = deletePortfolioFromStore(afterUpdate, p2Id);
  assert.equal(afterDelete.portfolios.length, 1);
  assert.equal(afterDelete.activePortfolioId, p1Id);

  // Thresholds persistence round-trip
  savePortfolioThresholds(storage, {
    ...DEFAULT_PORTFOLIO_THRESHOLDS,
    maxSinglePositionPct: 20,
  });
  const loadedThresholds = loadPortfolioThresholds(storage);
  assert.equal(loadedThresholds.maxSinglePositionPct, 20);
});

test('CSV parser, auto-mapper, and validator handle brokerage rows, cash, duplicates, missing cost basis, and invalid tickers', () => {
  const csv = [
    'Symbol,Description,Quantity,"Average Cost Basis",Current Value',
    'AAPL,"Apple, Inc.",10,$150.00,$2000.00',
    'AAPL,"Apple, Inc.",5,$180.00,$1000.00',
    'MSFT,Microsoft Corp,8,,$3200.00',
    'SPAXX,Fidelity Government Money Market,2500,$1.00,$2500.00',
    'BAD$$$,Broken Symbol,4,$10.00,$40.00',
    'NVDA,NVIDIA Corp,-2,$120.00,$0.00',
  ].join('\r\n');

  const parsed = parseCsvText(csv);
  assert.equal(parsed.headers.length, 5);
  assert.equal(parsed.rows.length, 6);

  const mapping = detectCsvColumnMapping(parsed.headers);
  assert.equal(mapping.tickerCol, 0);
  assert.equal(mapping.sharesCol, 2);
  assert.equal(mapping.costBasisCol, 3);
  assert.equal(mapping.marketValueCol, 4);

  const summary = validateCsvImportRows(parsed.rows, mapping, {
    duplicateStrategy: 'merge',
    existingHoldings: [
      {
        id: 'existing-1',
        ticker: 'MSFT',
        shares: 2,
        avgCostBasis: 300,
        source: 'manual',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
  });

  assert.equal(summary.errorRowCount, 2); // BAD$$$ and NVDA negative shares
  assert.equal(summary.cashRowCount, 1); // SPAXX money market
  assert.equal(summary.detectedCashTotal, 2500);
  assert.equal(summary.duplicateRowCount, 1); // Second AAPL row
  assert.deepEqual(summary.existingOverlapTickers, ['MSFT']);
  assert.equal(summary.validHoldings.length, 2); // AAPL + MSFT

  const mergedAapl = summary.validHoldings.find((h) => h.ticker === 'AAPL');
  assert.ok(mergedAapl);
  assert.equal(mergedAapl.shares, 15);
  assert.ok(Math.abs((mergedAapl.avgCostBasis ?? 0) - 160) < 1e-6);

  const msftRow = summary.rows.find((r) => r.ticker === 'MSFT');
  assert.ok(msftRow);
  assert.equal(msftRow.existsInPortfolio, true);
  assert.ok(msftRow.warnings.some((w) => /cost basis/i.test(w)));

  // Skip strategy ignores second AAPL row instead of merging
  const skipSummary = validateCsvImportRows(parsed.rows, mapping, {
    duplicateStrategy: 'skip',
  });
  const skippedAapl = skipSummary.validHoldings.find((h) => h.ticker === 'AAPL');
  assert.equal(skippedAapl?.shares, 10);
});

test('Portfolio Risk Engine computes exact sizing, concentration, unclassified sectors, covariance volatility, CORR parity, and stress tests', () => {
  const { portfolio, metadataMap, historyMap, spySeries } = makeFixtureData();

  const analysis = computePortfolioRiskAnalysis({
    portfolio,
    metadataMap,
    stocksMap: {},
    historyMap,
    spySeries,
    lookbackPeriod: '90D',
    thresholds: DEFAULT_PORTFOLIO_THRESHOLDS,
  });

  // 1. Portfolio Valuation & Sizing
  assert.equal(analysis.totalPortfolioValue, 100000);
  assert.equal(analysis.totalEquityValue, 90000);
  assert.equal(analysis.cashBalance, 10000);
  assert.equal(analysis.cashWeightPct, 10);
  assert.equal(analysis.holdingCount, 3);
  assert.equal(analysis.concentration.largestPosition?.ticker, 'AAPL');
  assert.equal(analysis.concentration.largestPosition?.weightPct, 50);

  const aaplPos = analysis.positions.find((p) => p.ticker === 'AAPL')!;
  assert.equal(aaplPos.marketValue, 50000);
  assert.equal(aaplPos.unrealizedGain, 10000); // (200 - 160) * 250
  assert.equal(aaplPos.isOversized, true); // 50% > 15% default threshold

  // 2. Concentration & HHI
  assert.equal(analysis.concentration.top5WeightPct, 90);
  assert.equal(analysis.concentration.singleStockWeightPct, 80); // AAPL 50% + MSFT 30%
  assert.equal(analysis.concentration.etfFundWeightPct, 10); // TLT 10%
  // Total portfolio weights: AAPL 50%, MSFT 30%, TLT 10%, Cash 10% -> HHI = 2500+900+100+100 = 3600
  assert.ok(analysis.concentration.hhi !== null && Math.abs(analysis.concentration.hhi - 3600) < 1);
  assert.ok(analysis.concentration.warnings.length >= 1);

  // 3. Sector & Industry Exposure (no invented classifications for TLT)
  assert.equal(analysis.sectorExposure.benchmarkAvailable, false);
  assert.ok(analysis.sectorExposure.benchmarkUnavailableReason);
  const techSector = analysis.sectorExposure.sectors.find((s) => s.sector === 'Technology');
  const unclassifiedSector = analysis.sectorExposure.sectors.find((s) => !s.isClassified);
  assert.ok(techSector);
  assert.equal(techSector.portfolioWeightPct, 80); // AAPL 50% + MSFT 30%
  assert.equal(techSector.status, 'overweight');
  assert.ok(unclassifiedSector);
  assert.equal(unclassifiedSector.portfolioWeightPct, 10); // TLT remains explicitly Unclassified

  // 4. Covariance-weighted Volatility (NOT simple weighted average) + Euler Risk Contributions
  const vol = analysis.volatilityRisk;
  assert.ok(vol.portfolioVolatilityPct !== null);
  assert.ok(vol.weightedAvgHoldingVolPct !== null);
  assert.ok(vol.portfolioBetaVsSpy !== null && vol.portfolioBetaVsSpy > 0.8);
  assert.ok(vol.maxDrawdownPct !== null && vol.maxDrawdownPct < 0);
  assert.ok(vol.drawdownCurve.length > 20);

  // Verify diversification benefit: covariance-weighted vol < naive weighted average of individual vols
  assert.ok(
    vol.portfolioVolatilityPct < vol.weightedAvgHoldingVolPct,
    `Expected covariance vol (${vol.portfolioVolatilityPct.toFixed(2)}%) < weighted avg (${vol.weightedAvgHoldingVolPct.toFixed(2)}%)`
  );

  // Euler risk contributions must sum to 100%
  const totalRiskShare = analysis.positions.reduce(
    (sum, p) => sum + (p.riskContributionPct ?? 0),
    0
  );
  assert.ok(
    Math.abs(totalRiskShare - 100) < 0.5,
    `Expected Euler risk contributions to sum to 100%, got ${totalRiskShare}`
  );
  // TLT is negatively correlated, so its risk contribution should be negative (hedging)
  const tltPos = analysis.positions.find((p) => p.ticker === 'TLT')!;
  assert.ok((tltPos.riskContributionPct ?? 0) < 0);

  // 5. CORR Integration Parity: PRM reuses buildCorrelationMatrix directly
  const directCorr = buildCorrelationMatrix(
    [historyMap.AAPL, historyMap.MSFT, historyMap.TLT],
    '90D'
  );
  assert.deepEqual(analysis.diversification.matrix.symbols, directCorr.symbols);
  assert.deepEqual(analysis.diversification.matrix.cells, directCorr.cells);
  assert.ok(analysis.diversification.highlyCorrelatedPairs.length >= 1);
  assert.equal(analysis.diversification.highlyCorrelatedPairs[0].symbolA, 'AAPL');
  assert.equal(analysis.diversification.highlyCorrelatedPairs[0].symbolB, 'MSFT');
  assert.ok(analysis.diversification.clusters.length >= 1);

  // 6. Downside Risk Scenarios (SPY -5/-10/-15/-20, custom sector shock, multi-position shock)
  assert.equal(analysis.marketScenarios.length, 4);
  const spy10 = analysis.marketScenarios.find((s) => s.id === 'spy-10')!;
  assert.ok(spy10.estimatedLossDollars < 0);
  assert.equal(
    Number((spy10.remainingPortfolioValue - (100000 + spy10.estimatedLossDollars)).toFixed(2)),
    0
  );

  // Custom sector shock: Technology -20% hits AAPL (-$10,000) and MSFT (-$6,000), leaves TLT & Cash untouched
  const techShock = computeDownsideScenario({
    id: 'custom-tech',
    name: 'Technology -20%',
    category: 'sector',
    description: 'Test sector stress',
    methodologyNote: 'Test',
    positions: analysis.positions,
    cashBalance: analysis.cashBalance,
    totalPortfolioValue: analysis.totalPortfolioValue,
    sectorShock: { sector: 'Technology', shockPct: -20 },
  });
  assert.equal(techShock.estimatedLossDollars, -16000);
  assert.equal(techShock.estimatedLossPct, -16);
  assert.equal(techShock.remainingPortfolioValue, 84000);

  // Custom simultaneous multi-position shock: AAPL -30% (-$15,000) and TLT +10% (+$1,000) => -$14,000
  const multiShock = computeDownsideScenario({
    id: 'custom-multi',
    name: 'Simultaneous Shock',
    category: 'position',
    description: 'Test multi-position stress',
    methodologyNote: 'Test',
    positions: analysis.positions,
    cashBalance: analysis.cashBalance,
    totalPortfolioValue: analysis.totalPortfolioValue,
    positionShocks: { AAPL: -30, TLT: 10 },
  });
  assert.equal(multiShock.estimatedLossDollars, -14000);
  assert.equal(multiShock.remainingPortfolioValue, 86000);
});

test('PortfolioRiskMonitorScreen renders empty onboarding state and complete 7-section analytics workspace without errors', () => {
  // 1. Empty state (no mock portfolio data)
  const emptyHtml = renderToStaticMarkup(
    React.createElement(PortfolioRiskMonitorScreen, {
      stocks: {},
      trackedTickers: ['AAPL', 'MSFT'],
      initialStore: createEmptyPortfolioStore(),
      disableAutoFetch: true,
    })
  );

  assert.match(emptyHtml, /Portfolio Risk Monitor/i);
  assert.match(emptyHtml, /NO PERSONAL PORTFOLIO CONFIGURED/);
  assert.match(emptyHtml, /ADD HOLDINGS MANUALLY/);
  assert.match(emptyHtml, /IMPORT BROKERAGE CSV/);
  assert.match(emptyHtml, /SEED FROM TRACKED EQUITIES/);

  // 2. Populated 7-section analytics state
  const { portfolio, metadataMap, historyMap, spySeries } = makeFixtureData();
  const populatedStore = {
    version: 1 as const,
    activePortfolioId: portfolio.id,
    portfolios: [portfolio],
  };
  const stocks: Record<string, StockData> = {
    AAPL: {
      symbol: 'AAPL',
      name: 'Apple Inc.',
      price: 200,
      change: 2,
      changePercent: 1.01,
      high: 202,
      low: 197,
      open: 199,
      prevClose: 198,
      volume: 1000000,
      marketCap: '3.0T',
      peRatio: 30,
      beta: 1.2,
      history: [],
    },
  };

  const fullHtml = renderToStaticMarkup(
    React.createElement(PortfolioRiskMonitorScreen, {
      stocks,
      trackedTickers: ['AAPL', 'MSFT'],
      initialStore: populatedStore,
      initialMetadataMap: metadataMap,
      initialHistoryMap: historyMap,
      initialSpySeries: spySeries,
      initialLookback: '90D',
      disableAutoFetch: true,
      onOpenCorrWorkspace: () => {},
    })
  );

  // Verify all 7 required analytical sections render
  assert.match(fullHtml, /PORTFOLIO OVERVIEW/);
  assert.match(fullHtml, /PORTFOLIO CONCENTRATION/);
  assert.match(fullHtml, /SECTOR &amp; INDUSTRY EXPOSURE/);
  assert.match(fullHtml, /POSITION SIZING &amp; ALLOCATION/);
  assert.match(fullHtml, /VOLATILITY &amp; PORTFOLIO RISK/);
  assert.match(fullHtml, /PORTFOLIO DIVERSIFICATION &amp; CORRELATION RISK/);
  assert.match(fullHtml, /DOWNSIDE RISK SCENARIOS &amp; STRESS TESTS/);

  // Verify key analytics output & transparent disclaimers appear
  assert.match(fullHtml, /\$100,000\.00/);
  assert.match(fullHtml, /Unclassified/);
  assert.match(fullHtml, /OPEN IN CORR/);
  assert.match(fullHtml, /hypothetical stress test/i);

  // Verify header restructure: standalone title without PRM badge, toolbar controls on second row
  assert.match(fullHtml, /text-white text-base font-bold uppercase tracking-wider">PORTFOLIO RISK MONITOR<\/span>/);
  assert.doesNotMatch(fullHtml, />PRM<\/span>/);
  assert.match(fullHtml, /aria-label="Select portfolio"/);
  assert.match(fullHtml, />ADD HOLDING<\/span>/);
  assert.match(fullHtml, /<span>ACTIONS<\/span>/);

  // Verify Risk Assessment prominence
  assert.match(fullHtml, /text-xs font-bold text-zinc-300 uppercase tracking-wider">RISK ASSESSMENT:<\/span>/);
  assert.match(fullHtml, /px-3 py-1 rounded border text-sm font-extrabold uppercase tracking-wider/);

  // Verify Rule Drivers rendered as a semantic vertical list (<ul>/<li>)
  assert.match(fullHtml, /RULE DRIVERS:<\/div><ul class="list-disc pl-4 space-y-1/);
  assert.match(fullHtml, /<li>[^<]+<\/li>/);

  // Verify Concentration Warnings container has expanded max-height while retaining overflow scrolling
  assert.match(fullHtml, /space-y-1\.5 max-h-\[272px\] overflow-y-auto/);

  // Verify Section 3 (#prm-sectors): vertical stack, pie chart above industry table, no max-h-72 scrolling
  const sectorsStart = fullHtml.indexOf('id="prm-sectors"');
  const positionsStart = fullHtml.indexOf('id="prm-positions"');
  assert.ok(sectorsStart > 0 && positionsStart > sectorsStart);
  const sectorsSectionHtml = fullHtml.slice(sectorsStart, positionsStart);

  assert.doesNotMatch(sectorsSectionHtml, /lg:grid-cols-2/);
  assert.match(sectorsSectionHtml, /<div class="space-y-3">/);

  const sectorBreakdownIdx = sectorsSectionHtml.indexOf('SECTOR ALLOCATION BREAKDOWN');
  const industryBreakdownIdx = sectorsSectionHtml.indexOf('INDUSTRY ALLOCATION BREAKDOWN');
  const pieChartIdx = sectorsSectionHtml.indexOf('data-testid="industry-pie-chart-container"');
  const industryTableHeaderIdx = sectorsSectionHtml.indexOf('>Industry</th>');

  assert.ok(sectorBreakdownIdx > 0);
  assert.ok(industryBreakdownIdx > sectorBreakdownIdx, 'Sector panel must appear above Industry panel');
  assert.ok(pieChartIdx > industryBreakdownIdx, 'Pie chart must appear inside Industry panel');
  assert.ok(industryTableHeaderIdx > pieChartIdx, 'Pie chart must appear above Industry table');
  assert.doesNotMatch(sectorsSectionHtml, /max-h-72 overflow-y-auto/);

  // Pie chart displays exact portfolio weights matching the table (AAPL 50.0%, MSFT 30.0%, TLT 10.0%)
  assert.match(sectorsSectionHtml, /Consumer Electronics/);
  assert.match(sectorsSectionHtml, /Software - Infrastructure/);
  assert.match(sectorsSectionHtml, />50\.0%</);
  assert.match(sectorsSectionHtml, />30\.0%</);
  assert.match(sectorsSectionHtml, />10\.0%</);

  // Verify Section 6 (#prm-diversification): larger status badge in header, OPEN IN CORR moved out of header into summary panel, and vertical bullet list
  const divStart = fullHtml.indexOf('id="prm-diversification"');
  const scenStart = fullHtml.indexOf('id="prm-scenarios"');
  assert.ok(divStart > 0 && scenStart > divStart);
  const divSectionHtml = fullHtml.slice(divStart, scenStart);

  const summaryPanelStart = divSectionHtml.indexOf('bg-black border border-[#242424] rounded p-3 flex flex-col sm:flex-row');
  const matrixStart = divSectionHtml.indexOf('PORTFOLIO CORRELATION MATRIX');
  assert.ok(summaryPanelStart > 0 && matrixStart > summaryPanelStart);

  const divHeaderHtml = divSectionHtml.slice(0, summaryPanelStart);
  const divSummaryHtml = divSectionHtml.slice(summaryPanelStart, matrixStart);

  // Header has enlarged badge and NO OPEN IN CORR button
  assert.match(divHeaderHtml, /px-3 py-1 rounded border text-sm font-extrabold uppercase tracking-wider leading-none shrink-0/);
  assert.doesNotMatch(divHeaderHtml, /OPEN IN CORR/);

  // Summary panel contains OPEN IN CORR and vertical semantic <ul>/<li> drivers
  assert.match(divSummaryHtml, /OPEN IN CORR/);
  assert.match(divSummaryHtml, /<ul class="list-disc pl-4 space-y-1 text-\[10px\] leading-relaxed text-zinc-400 marker:text-zinc-500"><li>/);
  assert.doesNotMatch(divSummaryHtml, /flex flex-wrap gap-x-4/);
});

test('IndustryAllocationPieChart builds proportional slices matching table data and handles zero-weight, single-industry, unclassified, and cash updates', () => {
  const { portfolio, metadataMap, historyMap, spySeries } = makeFixtureData();

  const analysis = computePortfolioRiskAnalysis({
    portfolio,
    metadataMap,
    stocksMap: {},
    historyMap,
    spySeries,
    lookbackPeriod: '90D',
    thresholds: DEFAULT_PORTFOLIO_THRESHOLDS,
  });

  // 1. Direct parity with analysis.sectorExposure.industries (AAPL 50%, MSFT 30%, TLT Unclassified 10%, Cash 10%)
  const slices = buildIndustryPieSlices(analysis.sectorExposure.industries);
  assert.equal(slices.length, analysis.sectorExposure.industries.length);
  const totalSweep = slices.reduce((sum, s) => sum + s.sweepAngleDeg, 0);
  assert.ok(Math.abs(totalSweep - 360) < 1e-6, `Expected sweep sum 360, got ${totalSweep}`);

  for (let i = 0; i < slices.length; i++) {
    assert.equal(slices[i].industry, analysis.sectorExposure.industries[i].industry);
    assert.equal(slices[i].portfolioWeightPct, analysis.sectorExposure.industries[i].portfolioWeightPct);
    assert.equal(slices[i].marketValue, analysis.sectorExposure.industries[i].marketValue);
  }
  // Proportional ratio: 50% slice angle / 10% slice angle === 5.0
  assert.ok(Math.abs(slices[0].sweepAngleDeg / slices[2].sweepAngleDeg - 5) < 1e-6);

  // 2. Zero-weight industry rows are omitted from pie geometry
  const withZero = [
    ...analysis.sectorExposure.industries,
    {
      industry: 'Zero Weight Industry',
      sector: 'Utilities',
      isClassified: true,
      marketValue: 0,
      portfolioWeightPct: 0,
      holdingCount: 1,
      tickers: ['ZERO'],
    },
  ];
  const filteredSlices = buildIndustryPieSlices(withZero);
  assert.equal(filteredSlices.length, analysis.sectorExposure.industries.length);
  assert.ok(!filteredSlices.some((s) => s.industry === 'Zero Weight Industry'));

  // 3. Single positive industry renders a full circle rather than a degenerate arc path
  const singleSlices = buildIndustryPieSlices([analysis.sectorExposure.industries[0]]);
  assert.equal(singleSlices.length, 1);
  assert.equal(singleSlices[0].isFullCircle, true);
  const singleHtml = renderToStaticMarkup(
    React.createElement(IndustryAllocationPieChart, {
      industries: [analysis.sectorExposure.industries[0]],
    })
  );
  assert.match(singleHtml, /<circle /);

  // 4. Cash balance increase updates industry portfolioWeightPct consistently across engine & pie slices
  const higherCashPortfolio = setPortfolioCashBalance(portfolio, 110000); // Total portfolio = $200,000
  const higherCashAnalysis = computePortfolioRiskAnalysis({
    portfolio: higherCashPortfolio,
    metadataMap,
    stocksMap: {},
    historyMap,
    spySeries,
    lookbackPeriod: '90D',
    thresholds: DEFAULT_PORTFOLIO_THRESHOLDS,
  });
  const higherCashSlices = buildIndustryPieSlices(higherCashAnalysis.sectorExposure.industries);
  assert.equal(higherCashSlices[0].portfolioWeightPct, 25); // $50k / $200k = 25%
  assert.equal(higherCashSlices[1].portfolioWeightPct, 15); // $30k / $200k = 15%
  assert.equal(higherCashSlices[2].portfolioWeightPct, 5); // $10k / $200k = 5%
});

test('PRM layout and Workspace scroller integration matches CORR pattern', () => {
  // 1. Workspace gives PRM the single overflow-y-auto wrapper (not flex flex-col overflow-hidden)
  const workspacePrmHtml = renderToStaticMarkup(
    React.createElement(Workspace, {
      activeScreen: 'PRM',
      selectedTicker: 'AAPL',
      stocks: {},
      trackedTickers: ['AAPL'],
      corrSeedTicker: null,
      currencies: [],
      selectedCurrency: 'USD',
      onSelectCurrency: () => {},
      economics: null,
      fredMacroMetrics: null,
      fredReleases: [],
      news: [],
      newsLoading: false,
      onSelectTicker: () => {},
      onTickTimeChange: () => {},
      onExecuteCommand: () => {},
    })
  );

  // The workspace root scroller must have overflow-y-auto and must NOT have overflow-hidden
  assert.ok(
    workspacePrmHtml.includes('overflow-y-auto'),
    'Workspace wrapper for PRM must have overflow-y-auto'
  );
  assert.ok(
    !workspacePrmHtml.includes('flex flex-col overflow-hidden min-h-0'),
    'Workspace wrapper for PRM must not be in the overflow-hidden group'
  );

  // 2. PRM Screen root and sticky header
  const prmHtml = renderToStaticMarkup(
    React.createElement(PortfolioRiskMonitorScreen, {
      stocks: {},
    })
  );

  // PRM root has space-y-4 animate-fade-in font-mono text-zinc-300
  assert.ok(
    prmHtml.includes('space-y-4 animate-fade-in font-mono text-zinc-300'),
    'PRM root must match CORR root layout class'
  );

  // PRM root must NOT have flex flex-col flex-1 min-h-0 overflow-hidden
  assert.ok(
    !prmHtml.includes('flex flex-col flex-1 min-h-0 font-mono text-zinc-200 animate-fade-in overflow-hidden'),
    'PRM root must not have overflow-hidden'
  );

  // Inner nested scroller must NOT be present
  assert.ok(
    !prmHtml.includes('flex-1 min-h-0 overflow-y-auto space-y-4 pt-4 pr-1'),
    'PRM must not have nested overflow-y-auto scroller'
  );

  // StickyScreenHeader wrapper classes are present on the header
  assert.ok(
    prmHtml.includes('lg:[@media(min-height:800px)]:sticky'),
    'PRM header must include responsive sticky class'
  );
  assert.ok(
    prmHtml.includes('lg:[@media(min-height:800px)]:-top-4'),
    'PRM header must include top offset to cover scroller padding'
  );
  assert.ok(
    prmHtml.includes('z-30 bg-[#010101]'),
    'PRM header must include z-30 bg-[#010101]'
  );
});


test('Mixed-history portfolio excludes short-history holding from 1Y window, preserves actual weights, and fixes drawdown baseline', () => {
  // Build 252 daily bars (251 returns) for AAPL, MSFT, SPY, and only 17 bars (16 returns) for ANT
  const makeBars = (count: number, startPrice: number, dailyRetFn: (i: number) => number) => {
    const bars = [];
    let price = startPrice;
    const baseDate = new Date('2025-12-01T00:00:00Z');
    for (let i = 0; i < count; i++) {
      const d = new Date(baseDate.getTime() + i * 86400000);
      const iso = d.toISOString().slice(0, 10);
      if (i > 0) {
        price = price * (1 + dailyRetFn(i));
      }
      bars.push({ date: iso, timestamp: d.getTime(), close: price, adjClose: price, usedAdjustedClose: true });
    }
    return bars;
  };

  // First return is negative (-10%) to verify drawdown baseline starts at 0%
  const aaplBars = makeBars(252, 100, (i) => (i === 1 ? -0.10 : (i % 2 === 0 ? 0.012 : -0.006)));
  const msftBars = makeBars(252, 100, (i) => (i === 1 ? -0.10 : (i % 2 === 0 ? 0.01 : -0.005)));
  const spyBars = makeBars(252, 100, (i) => (i % 2 === 0 ? 0.008 : -0.004));
  // ANT only has the last 17 bars (16 returns)
  const antBars = aaplBars.slice(-17);

  const portfolio = {
    id: 'test-mixed',
    name: 'Mixed History',
    cashBalance: 1000,
    holdings: [
      { id: 'h1', ticker: 'AAPL', shares: 40, avgCostBasis: 100, source: 'manual' as const, updatedAt: '2026-01-01T00:00:00Z' },
      { id: 'h2', ticker: 'MSFT', shares: 40, avgCostBasis: 100, source: 'manual' as const, updatedAt: '2026-01-01T00:00:00Z' },
      { id: 'h3', ticker: 'ANT', shares: 10, avgCostBasis: 100, source: 'manual' as const, updatedAt: '2026-01-01T00:00:00Z' },
    ],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  const makeSeries = (symbol: string, bars: Array<{ date: string; timestamp: number; close: number; adjClose: number; usedAdjustedClose: boolean }>): SecurityHistorySeries => ({
    symbol,
    name: symbol,
    instrumentType: 'EQUITY',
    exchange: 'NASDAQ',
    priceBasis: 'adjclose',
    adjustedCloseAvailable: true,
    bars,
    earliestDate: bars[0].date,
    latestDate: bars[bars.length - 1].date,
    error: null,
  });

  const analysis = computePortfolioRiskAnalysis({
    portfolio,
    metadataMap: {},
    stocksMap: {
      AAPL: { price: 100, name: 'Apple Inc.' } as any,
      MSFT: { price: 100, name: 'Microsoft Corp.' } as any,
      ANT: { price: 100, name: 'Short History Co.' } as any,
    },
    historyMap: {
      AAPL: makeSeries('AAPL', aaplBars),
      MSFT: makeSeries('MSFT', msftBars),
      ANT: makeSeries('ANT', antBars),
    },
    spySeries: makeSeries('SPY', spyBars),
    lookbackPeriod: '1Y',
  });

  // ANT (16 sessions < 60) must be excluded, leaving ~251 common sessions for AAPL + MSFT
  assert.ok(analysis.volatilityRisk.alignedSessionCount >= 240, `Expected >=240 sessions, got ${analysis.volatilityRisk.alignedSessionCount}`);
  assert.ok(analysis.volatilityRisk.excludedFromRiskModel.some((e) => e.ticker === 'ANT'));

  // Actual portfolio weights must be preserved (AAPL 40%, MSFT 40%, ANT 10%, Cash 10%)
  const aaplPos = analysis.positions.find((p) => p.ticker === 'AAPL')!;
  const antPos = analysis.positions.find((p) => p.ticker === 'ANT')!;
  assert.ok(Math.abs((aaplPos.weightPct ?? 0) - 40) < 0.01);
  assert.ok(Math.abs((antPos.weightPct ?? 0) - 10) < 0.01);

  // Drawdown curve must start at 0% baseline and peakDate must precede troughDate
  assert.ok(analysis.volatilityRisk.drawdownCurve.length > 0);
  assert.equal(analysis.volatilityRisk.drawdownCurve[0].drawdownPct, 0);
  assert.notEqual(
    analysis.volatilityRisk.maxDrawdownPeakDate,
    analysis.volatilityRisk.maxDrawdownTroughDate
  );

  // Correlation: ANT pairs have 16 obs (< 60), so weightedAvgCorrWithPortfolio only uses eligible pairs
  assert.ok(analysis.diversification.weightedAvgPairwiseCorrelation !== null);
});


test('Renormalization invariant: excluded short-history holding produces identical risk metrics to portfolio with holding removed', () => {
  const makeBars = (count: number, startPrice: number, dailyRetFn: (i: number) => number) => {
    const bars = [];
    let price = startPrice;
    const baseDate = new Date('2025-12-01T00:00:00Z');
    for (let i = 0; i < count; i++) {
      const d = new Date(baseDate.getTime() + i * 86400000);
      const iso = d.toISOString().slice(0, 10);
      if (i > 0) {
        price = price * (1 + dailyRetFn(i));
      }
      bars.push({ date: iso, timestamp: d.getTime(), close: price, adjClose: price, usedAdjustedClose: true });
    }
    return bars;
  };

  const tickers = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const historyMap: Record<string, SecurityHistorySeries> = {};
  for (let idx = 0; idx < tickers.length; idx++) {
    const sym = tickers[idx];
    const bars = makeBars(252, 100, (i) => (i % 2 === 0 ? 0.01 + idx * 0.001 : -0.006 - idx * 0.0005));
    historyMap[sym] = {
      symbol: sym,
      name: sym,
      instrumentType: 'EQUITY',
      exchange: 'NASDAQ',
      priceBasis: 'adjclose',
      adjustedCloseAvailable: true,
      bars,
      earliestDate: bars[0].date,
      latestDate: bars[bars.length - 1].date,
      error: null,
    };
  }

  // Short-history holding with 17 observations (18 bars)
  const shortBars = historyMap['T1'].bars.slice(-18);
  historyMap['SHORT'] = {
    symbol: 'SHORT',
    name: 'SHORT',
    instrumentType: 'EQUITY',
    exchange: 'NASDAQ',
    priceBasis: 'adjclose',
    adjustedCloseAvailable: true,
    bars: shortBars,
    earliestDate: shortBars[0].date,
    latestDate: shortBars[shortBars.length - 1].date,
    error: null,
  };

  const spyBars = makeBars(252, 100, (i) => (i % 2 === 0 ? 0.007 : -0.004));
  const spySeries: SecurityHistorySeries = {
    symbol: 'SPY',
    name: 'SPY',
    instrumentType: 'ETF',
    exchange: 'ARCA',
    priceBasis: 'adjclose',
    adjustedCloseAvailable: true,
    bars: spyBars,
    earliestDate: spyBars[0].date,
    latestDate: spyBars[spyBars.length - 1].date,
    error: null,
  };

  const baseHoldings = tickers.map((t, i) => ({
    id: `h-${i}`,
    ticker: t,
    shares: 10,
    avgCostBasis: 100,
    source: 'manual' as const,
    updatedAt: '2026-01-01T00:00:00Z',
  }));

  const portfolioA = {
    id: 'port-a',
    name: 'Portfolio A',
    cashBalance: 1000,
    holdings: [
      ...baseHoldings,
      { id: 'h-short', ticker: 'SHORT', shares: 20, avgCostBasis: 100, source: 'manual' as const, updatedAt: '2026-01-01T00:00:00Z' },
    ],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  const portfolioB = {
    id: 'port-b',
    name: 'Portfolio B',
    cashBalance: 1000,
    holdings: baseHoldings,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  const resA = computePortfolioRiskAnalysis({ portfolio: portfolioA, metadataMap: {}, historyMap, spySeries, lookbackPeriod: '1Y' });
  const resB = computePortfolioRiskAnalysis({ portfolio: portfolioB, metadataMap: {}, historyMap, spySeries, lookbackPeriod: '1Y' });

  assert.ok(Math.abs((resA.volatilityRisk.portfolioVolatilityPct ?? 0) - (resB.volatilityRisk.portfolioVolatilityPct ?? 0)) < 1e-9);
  assert.ok(Math.abs((resA.volatilityRisk.portfolioBetaVsSpy ?? 0) - (resB.volatilityRisk.portfolioBetaVsSpy ?? 0)) < 1e-9);
  assert.ok(Math.abs((resA.volatilityRisk.maxDrawdownPct ?? 0) - (resB.volatilityRisk.maxDrawdownPct ?? 0)) < 1e-9);

  for (const sym of tickers) {
    const posA = resA.positions.find((p) => p.ticker === sym)!;
    const posB = resB.positions.find((p) => p.ticker === sym)!;
    assert.ok(Math.abs((posA.riskContributionPct ?? 0) - (posB.riskContributionPct ?? 0)) < 1e-9);
  }

  assert.equal(resA.volatilityRisk.excludedFromRiskModel.length, 1);
  assert.equal(resA.volatilityRisk.excludedFromRiskModel[0].ticker, 'SHORT');
  assert.ok(resA.volatilityRisk.coveredTotalWeightPct < 100);
});

test('Completed-session filter excludes today bar at 14:00 ET, retains at 16:30 ET, and always retains earlier bars', () => {
  const series: SecurityHistorySeries = {
    symbol: 'SPY',
    name: 'SPY',
    instrumentType: 'ETF',
    exchange: 'ARCA',
    priceBasis: 'adjclose',
    adjustedCloseAvailable: true,
    bars: [
      { date: '2026-12-14', timestamp: 1, close: 690, adjClose: 690, usedAdjustedClose: true },
      { date: '2026-12-15', timestamp: 2, close: 693, adjClose: 693, usedAdjustedClose: true },
    ],
    earliestDate: '2026-12-14',
    latestDate: '2026-12-15',
    error: null,
  };

  // 14:00 EST = 19:00 UTC
  const beforeClose = filterCompletedDailySeries(series, new Date('2026-12-15T19:00:00Z'));
  assert.equal(beforeClose.bars.length, 1);
  assert.equal(beforeClose.bars[0].date, '2026-12-14');

  // 16:30 EST = 21:30 UTC
  const afterClose = filterCompletedDailySeries(series, new Date('2026-12-15T21:30:00Z'));
  assert.equal(afterClose.bars.length, 2);
  assert.equal(afterClose.bars[1].date, '2026-12-15');
});

test('SPY-relative coverage rule: 100-session holding is excluded at 1Y (252 sessions preserved) and included at 180D (limitingHolding = MID100)', () => {
  const makeBars = (count: number) => {
    const bars = [];
    let price = 100;
    const baseDate = new Date('2025-12-01T00:00:00Z');
    for (let i = 0; i < count; i++) {
      const d = new Date(baseDate.getTime() + i * 86400000);
      if (i > 0) price *= i % 2 === 0 ? 1.01 : 0.995;
      bars.push({ date: d.toISOString().slice(0, 10), timestamp: d.getTime(), close: price, adjClose: price, usedAdjustedClose: true });
    }
    return bars;
  };

  const fullBars = makeBars(253); // 252 returns
  const midBars = fullBars.slice(-101); // 100 returns
  const tickers = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'];
  const historyMap: Record<string, SecurityHistorySeries> = {};
  for (const sym of tickers) {
    historyMap[sym] = {
      symbol: sym, name: sym, instrumentType: 'EQUITY', exchange: 'NASDAQ',
      priceBasis: 'adjclose', adjustedCloseAvailable: true, bars: fullBars,
      earliestDate: fullBars[0].date, latestDate: fullBars[fullBars.length - 1].date, error: null,
    };
  }
  historyMap['MID100'] = {
    symbol: 'MID100', name: 'MID100', instrumentType: 'EQUITY', exchange: 'NASDAQ',
    priceBasis: 'adjclose', adjustedCloseAvailable: true, bars: midBars,
    earliestDate: midBars[0].date, latestDate: midBars[midBars.length - 1].date, error: null,
  };
  const spySeries: SecurityHistorySeries = {
    symbol: 'SPY', name: 'SPY', instrumentType: 'ETF', exchange: 'ARCA',
    priceBasis: 'adjclose', adjustedCloseAvailable: true, bars: fullBars,
    earliestDate: fullBars[0].date, latestDate: fullBars[fullBars.length - 1].date, error: null,
  };

  const portfolio = {
    id: 'port-mid',
    name: 'Mid History',
    cashBalance: 0,
    holdings: [...tickers, 'MID100'].map((t, i) => ({
      id: `m-${i}`, ticker: t, shares: 10, avgCostBasis: 100, source: 'manual' as const, updatedAt: '2026-01-01T00:00:00Z',
    })),
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  // At 1Y, S = 252 -> ceil(0.5 * 252) = 126 -> MID100 (100) is excluded
  const res1Y = computePortfolioRiskAnalysis({ portfolio, metadataMap: {}, historyMap, spySeries, lookbackPeriod: '1Y' });
  assert.ok(res1Y.volatilityRisk.alignedSessionCount >= 240);
  assert.equal(res1Y.volatilityRisk.excludedFromRiskModel.length, 1);
  assert.equal(res1Y.volatilityRisk.excludedFromRiskModel[0].ticker, 'MID100');
  assert.ok(res1Y.volatilityRisk.excludedFromRiskModel[0].reason.includes('100 daily observations'));

  // At 180D, MID100 (100 sessions) qualifies and limits the common window to 100 sessions
  const res180D = computePortfolioRiskAnalysis({ portfolio, metadataMap: {}, historyMap, spySeries, lookbackPeriod: '180D' });
  assert.equal(res180D.volatilityRisk.excludedFromRiskModel.length, 0);
  assert.equal(res180D.volatilityRisk.alignedSessionCount, 100);
  assert.equal(res180D.volatilityRisk.limitingHolding?.ticker, 'MID100');
});


test('PortfolioRiskMonitorScreen renders complete exclusion banner for short-history holding at 1Y and omits it at 30D', () => {
  const makeBars = (count: number) => {
    const bars = [];
    let price = 100;
    const baseDate = new Date('2025-12-01T00:00:00Z');
    for (let i = 0; i < count; i++) {
      const d = new Date(baseDate.getTime() + i * 86400000);
      if (i > 0) price *= i % 2 === 0 ? 1.01 : 0.995;
      bars.push({ date: d.toISOString().slice(0, 10), timestamp: d.getTime(), close: price, adjClose: price, usedAdjustedClose: true });
    }
    return bars;
  };

  const fullBars = makeBars(252); // 251 returns
  const shortBars = fullBars.slice(-17); // 16 returns
  const makeSeries = (symbol: string, bars: typeof fullBars): SecurityHistorySeries => ({
    symbol,
    name: symbol,
    instrumentType: 'EQUITY',
    exchange: 'NASDAQ',
    priceBasis: 'adjclose',
    adjustedCloseAvailable: true,
    bars,
    earliestDate: bars[0].date,
    latestDate: bars[bars.length - 1].date,
    error: null,
  });

  const store = {
    version: 1 as const,
    activePortfolioId: 'p-banner',
    portfolios: [
      {
        id: 'p-banner',
        name: 'Banner Test',
        cashBalance: 1000,
        holdings: [
          { id: 'h1', ticker: 'AAPL', shares: 70, avgCostBasis: 100, source: 'manual' as const, updatedAt: '2026-01-01T00:00:00Z' },
          { id: 'h2', ticker: 'ANT', shares: 20, avgCostBasis: 100, source: 'manual' as const, updatedAt: '2026-01-01T00:00:00Z' },
        ],
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
  };

  const props = {
    stocks: {
      AAPL: { symbol: 'AAPL', name: 'Apple Inc.', price: 100 } as any,
      ANT: { symbol: 'ANT', name: 'Short History Co.', price: 100 } as any,
    },
    initialStore: store,
    initialMetadataMap: {},
    initialHistoryMap: {
      AAPL: makeSeries('AAPL', fullBars),
      ANT: makeSeries('ANT', shortBars),
    },
    initialSpySeries: makeSeries('SPY', fullBars),
    disableAutoFetch: true,
  };

  const html30D = renderToStaticMarkup(React.createElement(PortfolioRiskMonitorScreen, { ...props, initialLookback: '30D' }));
  assert.ok(!html30D.includes('Excluded from covariance model:'), '30D must not render exclusion banner when ANT (16 obs) >= 15');

  const html1Y = renderToStaticMarkup(React.createElement(PortfolioRiskMonitorScreen, { ...props, initialLookback: '1Y' }));
  assert.ok(html1Y.includes('Excluded from covariance model:'), '1Y must render exclusion banner');
  assert.ok(html1Y.includes('ANT (20.0% of portfolio)'), 'Banner must include excluded ticker and portfolio weight');
  assert.ok(html1Y.includes('Only 16 daily observations in 1 Year window (126 required for portfolio risk model).'), 'Banner must include observation count, lookback, and required threshold');
  assert.ok(html1Y.includes('Risk metrics cover 80.0% of portfolio.'), 'Banner must include remaining risk-model coverage');
});
