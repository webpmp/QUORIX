import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ChartWidget from '../src/components/ChartWidget.tsx';
import {
  CHART_INTERVALS,
  CHART_INTERVAL_STORAGE_KEY,
  INTERVAL_SECONDS,
  filterClosedDetectionBars,
  isValidChartInterval,
  loadSavedChartInterval,
  saveChartInterval,
  type DetectionBar,
} from '../src/utils/detectionSeries.ts';
import {
  DEFAULT_CANDLESTICK_CONFIG,
  filterVisiblePatterns,
  type DetectedPattern,
  type DisplayMappedPattern,
} from '../src/utils/patternDetection.ts';
import { computeChartBarGeometry, computeVolumeBreakMarker, isEmptyLiveBar } from '../src/utils/yAxisZoom.ts';
import {
  clearMarketHistoryCache,
  setCachedMarketHistory,
} from '../src/utils/marketHistoryCache.ts';
import { STUDIES_STORAGE_KEY } from '../src/utils/technicalStudies.ts';
import {
  extractYahooBars,
  MARKET_HISTORY_DETECTION_MAP,
  MARKET_HISTORY_INTERVAL_MAP,
} from '../server.ts';
import type { StockData } from '../src/types.ts';

/**
 * Generates synthetic Yahoo Finance daily chart payload spanning `tradingDays` weekdays
 * ending on `endDateUtc` (YYYY-MM-DD), suitable for testing 3M / 6M / 1Y server slicing & indicators.
 */
function buildMockYahooDailyResult(tradingDays: number, endDateUtc = '2026-11-30') {
  const timestamps: number[] = [];
  const opens: number[] = [];
  const highs: number[] = [];
  const lows: number[] = [];
  const closes: number[] = [];
  const volumes: number[] = [];

  const cursor = new Date(`${endDateUtc}T14:30:00Z`);
  const dates: number[] = [];
  while (dates.length < tradingDays) {
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      dates.push(Math.floor(cursor.getTime() / 1000));
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  dates.reverse();

  let price = 150;
  for (let i = 0; i < dates.length; i++) {
    const wave = Math.sin(i / 10) * 1.6 + 0.15;
    const open = price;
    const close = Number((open + wave).toFixed(3));
    const high = Number((Math.max(open, close) + 1.4).toFixed(3));
    const low = Number((Math.min(open, close) - 1.3).toFixed(3));
    timestamps.push(dates[i]);
    opens.push(open);
    highs.push(high);
    lows.push(low);
    closes.push(close);
    volumes.push(40_000_000 + (i % 9) * 2_500_000);
    price = close;
  }

  return {
    meta: {
      exchangeTimezoneName: 'America/New_York',
      regularMarketTime: timestamps[timestamps.length - 1] + 24 * 3600,
      currentTradingPeriod: {
        regular: {
          start: timestamps[timestamps.length - 1],
          end: timestamps[timestamps.length - 1] + 6.5 * 3600,
        },
      },
    },
    timestamp: timestamps,
    indicators: {
      quote: [{ open: opens, high: highs, low: lows, close: closes, volume: volumes }],
    },
  };
}

function makeStock(symbol = 'AAPL', price = 225, prevClose = 223): StockData {
  return {
    symbol,
    name: 'Apple Inc.',
    price,
    change: price - prevClose,
    changePercent: ((price - prevClose) / prevClose) * 100,
    prevClose,
    open: prevClose + 0.5,
    high: price + 2,
    low: prevClose - 2,
    volume: 55_000_000,
    marketCap: '$3.4T',
    peRatio: 32.5,
    beta: 1.15,
    history: [],
  };
}

test('Part B1: CHART_INTERVALS, validation, persistence, and ChartWidget timeframe buttons include 3M, 6M, 1Y', () => {
  assert.deepEqual(
    [...CHART_INTERVALS],
    ['5m', '15m', '30m', '1h', '1D', '1W', '1M', '3M', '6M', '1Y']
  );

  assert.equal(isValidChartInterval('3M'), true);
  assert.equal(isValidChartInterval('6M'), true);
  assert.equal(isValidChartInterval('1Y'), true);
  assert.equal(isValidChartInterval('5Y'), false);
  assert.equal(isValidChartInterval(''), false);
  assert.equal(isValidChartInterval(null), false);

  // Persisted interval selection with validation via mocked localStorage
  const store = new Map<string, string>();
  const origStorage = (globalThis as any).localStorage;
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    });

    assert.equal(loadSavedChartInterval('1h'), '1h');
    saveChartInterval('6M');
    assert.equal(store.get(CHART_INTERVAL_STORAGE_KEY), '6M');
    assert.equal(loadSavedChartInterval('1h'), '6M');

    // Invalid persisted value falls back safely
    store.set(CHART_INTERVAL_STORAGE_KEY, 'INVALID_TF');
    assert.equal(loadSavedChartInterval('1h'), '1h');
  } finally {
    if (origStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: origStorage,
      });
    }
  }

  // SSR renders 3M, 6M, 1Y buttons with exact titles
  clearMarketHistoryCache();
  const mockDaily = buildMockYahooDailyResult(120);
  const bars = extractYahooBars(mockDaily, '3M', {
    windowSeconds: MARKET_HISTORY_INTERVAL_MAP['3M'].windowSeconds,
    maxBars: MARKET_HISTORY_INTERVAL_MAP['3M'].maxBars,
    evenlySample: false,
  });
  setCachedMarketHistory('AAPL', '3M', bars);

  const html = renderToStaticMarkup(
    React.createElement(ChartWidget, {
      stock: makeStock(),
      initialInterval: '3M',
      initialChartWidth: 900,
    })
  );

  assert.ok(html.includes('title="Last 3 Months"'), 'Missing 3M button title');
  assert.ok(html.includes('title="Last 6 Months"'), 'Missing 6M button title');
  assert.ok(html.includes('title="Last Year"'), 'Missing 1Y button title');
  assert.ok(html.includes('>3M</button>'));
  assert.ok(html.includes('>6M</button>'));
  assert.ok(html.includes('>1Y</button>'));
});

test('Part B2 & B4: 3M, 6M, 1Y server configs use unsampled daily bars with indicator warmup and full detection containment', () => {
  // Existing 5m..1M intervals remain untouched (evenlySample: true)
  for (const legacy of ['5m', '15m', '30m', '1h', '1D', '1W', '1M']) {
    assert.equal(MARKET_HISTORY_INTERVAL_MAP[legacy].evenlySample, true, `${legacy} must preserve evenlySample=true`);
  }

  // 3M, 6M, 1Y daily configs: unsampled daily bars with generous warmup
  assert.equal(MARKET_HISTORY_INTERVAL_MAP['3M'].yfInterval, '1d');
  assert.equal(MARKET_HISTORY_INTERVAL_MAP['3M'].evenlySample, false);
  assert.equal(MARKET_HISTORY_INTERVAL_MAP['6M'].yfInterval, '1d');
  assert.equal(MARKET_HISTORY_INTERVAL_MAP['6M'].evenlySample, false);
  assert.equal(MARKET_HISTORY_INTERVAL_MAP['1Y'].yfInterval, '1d');
  assert.equal(MARKET_HISTORY_INTERVAL_MAP['1Y'].evenlySample, false);

  const mock2Y = buildMockYahooDailyResult(520); // ~2 years of trading days

  for (const [view, minExpected, maxExpected] of [
    ['3M', 58, 70],
    ['6M', 120, 135],
    ['1Y', 245, 265],
  ] as const) {
    const cfg = MARKET_HISTORY_INTERVAL_MAP[view];
    const detCfg = MARKET_HISTORY_DETECTION_MAP[view];
    assert.equal(detCfg.yfInterval, '1d');
    assert.ok(detCfg.targetBars <= 320, `${view} detection cap must stay <= 320`);
    assert.equal(INTERVAL_SECONDS[view], 24 * 60 * 60);

    const displayedNewestFirst = extractYahooBars(mock2Y, view, {
      windowSeconds: cfg.windowSeconds,
      todayOnly: cfg.todayOnly,
      maxBars: cfg.maxBars,
      evenlySample: cfg.evenlySample,
    });
    const displayed = [...displayedNewestFirst].reverse();
    assert.ok(
      displayed.length >= minExpected && displayed.length <= maxExpected,
      `${view}: expected ${minExpected}..${maxExpected} bars, got ${displayed.length}`
    );

    // First displayed bar must already have warmed-up SMA50, RSI, MACD, ATR, OBV
    const firstBar = displayed[0];
    assert.equal(typeof firstBar.sma50, 'number', `${view}: first bar must have SMA50 warmup`);
    assert.equal(typeof firstBar.rsi, 'number', `${view}: first bar must have RSI warmup`);
    assert.equal(typeof firstBar.macd, 'number', `${view}: first bar must have MACD warmup`);
    assert.equal(typeof firstBar.atr, 'number', `${view}: first bar must have ATR warmup`);
    assert.equal(typeof firstBar.obv, 'number', `${view}: first bar must have OBV warmup`);

    // Detection series: exact same granularity, contains EVERY displayed bar by exact timestamp + >=30 earlier warmup bars
    const rawDet = extractYahooBars(mock2Y, view, { preserveAll: true });
    const chronDet = [...rawDet].reverse();
    const closedDet = filterClosedDetectionBars(chronDet, mock2Y.meta, view);
    const detBars =
      closedDet.length > detCfg.targetBars
        ? closedDet.slice(closedDet.length - detCfg.targetBars)
        : closedDet;

    assert.ok(detBars.length <= 320);
    const detTsSet = new Set(detBars.map((b) => b.timestamp));
    for (const dBar of displayed) {
      assert.equal(detTsSet.has(dBar.timestamp), true, `${view}: detection series missing displayed bar ${dBar.timestamp}`);
    }
    const firstDisplayedIdxInDet = detBars.findIndex((b) => b.timestamp === displayed[0].timestamp);
    assert.ok(
      firstDisplayedIdxInDet >= 30,
      `${view}: expected >= 30 warmup bars before first displayed bar, got ${firstDisplayedIdxInDet}`
    );
  }
});

test('Part B3: computeChartBarGeometry and 252-bar 1Y SSR render scale cleanly with HI/LO/PC, split marker, and non-overlapping date ticks', () => {
  // Wide spacing (>= 7.5px) uses 0.62 ratio and matching volume bar width
  const wide = computeChartBarGeometry(16);
  assert.equal(wide.candleWidth, 9);
  assert.equal(wide.candleStrokeWidth, 1.5);
  assert.equal(wide.wickStrokeWidth, 1.2);
  assert.equal(wide.volBarWidth, 9);
  assert.equal(wide.volStrokeWidth, 0.8);
  assert.equal(wide.subLineScale, 1.0);

  // Dense 252-bar spacing at 600px (barStep ~1.96px) and 900px (barStep ~3.15px)
  for (const step of [1.96, 3.15, 4.34, 6.3]) {
    const g = computeChartBarGeometry(step);
    assert.ok(g.candleWidth >= 1.2 && g.candleWidth < step, `candleWidth=${g.candleWidth} must fit within barStep=${step}`);
    if (step >= 5) {
      assert.equal(g.volBarWidth, g.candleWidth, `volBarWidth=${g.volBarWidth} must equal candleWidth=${g.candleWidth} at step=${step}`);
    } else {
      assert.ok(g.volBarWidth >= 1 && g.volBarWidth < step);
    }
    assert.equal(g.macdBarWidth, g.volBarWidth);
    assert.ok(g.wickStrokeWidth > 0 && g.wickStrokeWidth <= 1.2);
    assert.ok(g.candleStrokeWidth > 0 && g.candleStrokeWidth <= 1.5);
  }

  // Volume alpha and width rule at step boundary: 4.9 (old, 0.25) vs 5.0 (body width, 0.35)
  assert.equal(computeChartBarGeometry(4.9).volFillAlpha, 0.25);
  assert.equal(computeChartBarGeometry(4.9).volBarWidth, 2.94);
  assert.equal(computeChartBarGeometry(5.0).volFillAlpha, 0.35);
  assert.equal(computeChartBarGeometry(5.0).volBarWidth, computeChartBarGeometry(5.0).candleWidth);

  // Stage 3.5: empty live bar & volume break marker geometry
  assert.equal(isEmptyLiveBar({ open: 100, high: 100, low: 100, close: 100, volume: 0 }, true), true);
  assert.equal(isEmptyLiveBar({ open: 100, high: 100, low: 100, close: 100, volume: 0 }, false), false);
  assert.equal(isEmptyLiveBar({ open: 100, high: 101, low: 100, close: 100, volume: 0 }, true), false);
  assert.equal(isEmptyLiveBar({ open: 100, high: 100, low: 100, close: 100, volume: 10 }, true), false);
  const slashes = computeVolumeBreakMarker(50, 10, 4);
  assert.equal(slashes.length, 2);
  assert.deepEqual(slashes[0], { x1: 49.5, y1: 13.5, x2: 54.5, y2: 12, strokeWidth: 1.5 });
  assert.deepEqual(slashes[1], { x1: 49.5, y1: 17.5, x2: 54.5, y2: 16, strokeWidth: 1.5 });

  // Render full 252-bar 1Y chart with split annotation, HI/LO/PC, and current-price line
  clearMarketHistoryCache();
  const mock2Y = buildMockYahooDailyResult(520);
  const bars1Y = extractYahooBars(mock2Y, '1Y', {
    windowSeconds: MARKET_HISTORY_INTERVAL_MAP['1Y'].windowSeconds,
    todayOnly: false,
    maxBars: MARKET_HISTORY_INTERVAL_MAP['1Y'].maxBars,
    evenlySample: false,
  });
  const midBar = bars1Y[Math.floor(bars1Y.length / 2)];
  setCachedMarketHistory('AAPL', '1Y', bars1Y, Date.now(), {
    splits: [
      {
        date: midBar.timestamp,
        isoDate: new Date(midBar.timestamp * 1000).toISOString().slice(0, 10),
        numerator: 4,
        denominator: 1,
        splitRatio: '4:1',
        multiplier: 4,
      },
    ],
  });

  const latestClose = bars1Y[0].close;
  const origStorage = (globalThis as any).localStorage;
  const store = new Map<string, string>([
    [
      STUDIES_STORAGE_KEY,
      JSON.stringify(['volume', 'volMa', 'rsi', 'macd', 'atr', 'obv', 'stoch', 'cci', 'adx', 'roc', 'levels', 'sma50', 'psar']),
    ],
  ]);
  let html = '';
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    });
    html = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock('AAPL', latestClose, latestClose - 1.5),
        initialInterval: '1Y',
        initialChartWidth: 900,
      })
    );
  } finally {
    if (origStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: origStorage,
      });
    }
  }

  assert.equal(html.includes('NaN'), false, '252-bar 1Y SVG must contain zero NaN attributes');
  assert.ok(html.includes('data-current-price-indicator="true"'), 'Current price indicator must render on 1Y');
  assert.ok(html.includes('data-split-annotation='), 'Split marker must render on 1Y');
  assert.ok(html.includes('data-level-label="HI"'), 'HI level must render on 1Y');
  assert.ok(html.includes('data-level-label="LO"'), 'LO level must render on 1Y');
  assert.ok(html.includes('data-level-label="PC"'), 'PC level must render on 1Y');
  assert.ok(html.includes('data-macd-hist-bar="0"'), 'MACD histogram must render on 1Y');
  assert.ok(html.includes('data-atr-line="true"'), 'ATR line must render on 1Y');
  assert.ok(html.includes('data-obv-line="true"'), 'OBV line must render on 1Y');
  // 1Y X-axis ticks show month starts (with 'YY on January when spanDays >= 270)
  assert.ok(
    />(?:Jan (?:&#x27;|')\d{2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))<\/text>/.test(html),
    "1Y X-axis should show month-start ticks (with 'YY on January)"
  );
});

test('Part B5: density rule suppresses candlestick patterns below 12px spacing while keeping structural patterns', () => {
  assert.equal(DEFAULT_CANDLESTICK_CONFIG.minBarSpacingPxForDisplay, 12);

  const candlePat: DisplayMappedPattern = {
    pattern: {
      id: 'hammer-1',
      key: 'hammer',
      name: 'Hammer',
      family: 'candlestick',
      sentiment: 'bullish',
      startIndex: 20,
      endIndex: 20,
      confirmedAtIndex: 20,
      confidence: 0.78,
      supportedChartTypes: ['candle'],
    } as DetectedPattern,
    displayStartIndex: 20,
    displayEndIndex: 20,
  };

  const structuralPat: DisplayMappedPattern = {
    pattern: {
      id: 'double_top-1',
      key: 'double_top',
      name: 'Double Top',
      family: 'structural',
      sentiment: 'bearish',
      startIndex: 10,
      endIndex: 24,
      confirmedAtIndex: 26,
      confidence: 0.76,
      supportedChartTypes: ['candle'],
      status: 'confirmed',
    } as DetectedPattern,
    displayStartIndex: 10,
    displayEndIndex: 24,
  };

  const both = [candlePat, structuralPat];

  // Below threshold (11.9px): candlestick suppressed, structural kept
  const dense = filterVisiblePatterns(both, 'candle', 11.9, DEFAULT_CANDLESTICK_CONFIG);
  assert.deepEqual(
    dense.map((d) => d.pattern.family),
    ['structural']
  );

  // At/above threshold (12.0px): both kept
  const wide = filterVisiblePatterns(both, 'candle', 12.0, DEFAULT_CANDLESTICK_CONFIG);
  assert.deepEqual(
    wide.map((d) => d.pattern.family),
    ['candlestick', 'structural']
  );

  // Custom config threshold respected
  const custom = filterVisiblePatterns(both, 'candle', 15, { minBarSpacingPxForDisplay: 16 });
  assert.deepEqual(
    custom.map((d) => d.pattern.family),
    ['structural']
  );

  // Omitted spacing preserves backwards-compatible behavior
  const noSpacing = filterVisiblePatterns(both, 'candle');
  assert.equal(noSpacing.length, 2);
});
