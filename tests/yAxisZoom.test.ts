import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ChartWidget from '../src/components/ChartWidget.tsx';
import ErrorBoundary from '../src/components/ErrorBoundary.tsx';
import {
  clearMarketHistoryCache,
  setCachedMarketHistory,
  type HistoryBar,
} from '../src/utils/marketHistoryCache.ts';
import {
  ATR_ADJ_HEIGHT,
  ATR_MIN_ZOOM_FACTOR,
  ATR_PADDING_TOP,
  BASE_ATR_HEIGHT,
  BASE_MACD_HEIGHT,
  BASE_OBV_HEIGHT,
  BASE_PRICE_HEIGHT,
  BASE_VOL_ADJ_HEIGHT,
  BASE_VOL_HEIGHT,
  DEFAULT_EDGE_PADDING_RATIO,
  MACD_ADJ_HEIGHT,
  MACD_MAX_ZOOM_FACTOR_CAP,
  MACD_MIN_ZOOM_FACTOR,
  MACD_MIN_ZOOM_IN_HEADROOM,
  MACD_PADDING_BOTTOM,
  MACD_PADDING_TOP,
  MAX_ATR_EXPANSION_PX,
  MAX_MACD_EXPANSION_PX,
  MAX_OBV_EXPANSION_PX,
  MAX_VOL_EXPANSION_PX,
  OBV_ADJ_HEIGHT,
  OBV_MIN_ZOOM_FACTOR,
  OBV_PADDING_TOP,
  PRICE_MIN_CANDLE_HEIGHT_PX,
  PRICE_MIN_CANDLE_HEIGHT_RATIO,
  PRICE_ZOOM_EDGE_PADDING_RATIO,
  REFERENCE_LABEL_MIN_GAP_PX,
  RSI_MIN_VISIBLE_SPAN,
  RSI_NATURAL_MAX,
  RSI_NATURAL_MIN,
  VOL_PADDING_BOTTOM,
  VOL_PADDING_TOP,
  clampMacdZoomFactor,
  clampStudyZoomFactor,
  computeAtrPanelLayout,
  computeAutoAtrRange,
  computeAutoMacdRange,
  computeAutoObvRange,
  computeAutoPriceRange,
  computeMacdPanelLayout,
  computeMacdVisibleRange,
  computeObvPanelLayout,
  computeOffscalePcBadgeLayout,
  computePriceZoomLimits,
  computeScaledBoundedRange,
  computeScaledMacdZoom,
  computeScaledRsiRange,
  computeScaledStudyZoom,
  computeScaledVolumeMax,
  computeVolumePanelLayout,
  dragDeltaToZoomFactor,
  ensureRangeIncludesFocusBand,
  formatAtrAxisValue,
  formatMacdAxisValue,
  formatObvAxisValue,
  getVolumeZoomLimits,
  panBoundedRange,
  resolveReferenceLevelLabels,
  shouldShowYScaleIndicator,
  wheelDeltaToZoomFactor,
} from '../src/utils/yAxisZoom.ts';
import type { StockData } from '../src/types.ts';

function buildBars(count = 20): HistoryBar[] {
  const bars: HistoryBar[] = [];
  for (let i = 0; i < count; i++) {
    const close = 100 + Math.sin(i / 2) * 5 + i * 0.4;
    bars.push({
      date: `11/19 10:${String(i).padStart(2, '0')}`,
      timestamp: 1795080000 + i * 60,
      open: close - 0.5,
      high: close + 1.0,
      low: close - 1.0,
      close,
      volume: 100_000 + i * 25_000,
      volMa: 150_000 + i * 10_000,
    });
  }
  return bars;
}

function makeStock(overrides: Partial<StockData> = {}): StockData {
  return {
    symbol: 'AAPL',
    name: 'Apple Inc.',
    exchange: 'NASDAQ',
    price: 108.5,
    change: 1.25,
    changePercent: 1.17,
    high: 110,
    low: 96,
    open: 100,
    prevClose: 107.25,
    volume: 4_500_000,
    marketCap: '3.2T',
    peRatio: 28,
    beta: 1.2,
    history: [],
    ...overrides,
  };
}

function extractPriceSvgMetrics(html: string) {
  const clipMatch = html.match(/id="gp-price-plot-clip"><rect[^>]*y="([0-9.-]+)"[^>]*height="([0-9.-]+)"/);
  assert.ok(clipMatch, 'Expected gp-price-plot-clip rect in rendered SVG');
  const clipTop = Number(clipMatch[1]);
  const clipBottom = clipTop + Number(clipMatch[2]);
  const plotTop = clipTop + 3; // pricePaddingTop = 18
  const plotBottom = clipBottom - 3;

  const wickMatches = [
    ...html.matchAll(/<g><line x1="([0-9.-]+)" y1="([0-9.-]+)" x2="([0-9.-]+)" y2="([0-9.-]+)" stroke="[^"]+" stroke-width="[0-9.]+"(?: shape-rendering="crispEdges")?\/?>(?:<\/line>)?<rect /g),
  ];
  const bodyMatches = [
    ...html.matchAll(/<rect x="([0-9.-]+)" y="([0-9.-]+)" width="([0-9.-]+)" height="([0-9.-]+)" fill="[^"]+" stroke="[^"]+" stroke-width="[0-9.]+"(?: shape-rendering="crispEdges")? class="cursor-crosshair"\/?>(?:<\/rect>)?/g),
  ];
  const currentPriceCircle = html.match(/data-current-price-indicator="true"[\s\S]*?<circle[^>]*cy="([0-9.-]+)"/);

  return {
    clipTop,
    clipBottom,
    plotTop,
    plotBottom,
    wicks: wickMatches.map((m) => ({
      x: Number(m[1]),
      highY: Number(m[2]),
      lowY: Number(m[4]),
    })),
    bodies: bodyMatches.map((m) => ({
      topY: Number(m[2]),
      bottomY: Number(m[2]) + Number(m[4]),
    })),
    currentPriceY: currentPriceCircle ? Number(currentPriceCircle[1]) : null,
  };
}

test('wheel and drag delta conversions match Price Chart zoom sensitivity and direction', () => {
  // Wheel up (negative deltaY) zooms IN (factor > 1); wheel down zooms OUT (factor < 1)
  assert.ok(wheelDeltaToZoomFactor(-100) > 1);
  assert.ok(wheelDeltaToZoomFactor(100) < 1);
  assert.equal(wheelDeltaToZoomFactor(0), 1);

  // Dragging up (negative dy) zooms IN; dragging down zooms OUT
  assert.ok(dragDeltaToZoomFactor(-50) > 1);
  assert.ok(dragDeltaToZoomFactor(50) < 1);
  assert.equal(dragDeltaToZoomFactor(0), 1);
});

test('Volume zoom narrows/expands upper bound, preserves zero baseline, never goes negative, and enforces limits', () => {
  const autoMax = 1_000_000;
  const { minVisibleMax, maxVisibleMax } = getVolumeZoomLimits(autoMax);

  // Zoom in (factor > 1) lowers visible max volume -> expands volume bars upward from 0 baseline
  const zoomedIn = computeScaledVolumeMax(autoMax, autoMax, 2);
  assert.equal(zoomedIn, 500_000);

  // Zoom out (factor < 1) cannot exceed autoMaxVolume (lower zoom-out boundary)
  const zoomedOut = computeScaledVolumeMax(autoMax, autoMax, 0.5);
  assert.equal(zoomedOut, autoMax);

  // Zooming out after zooming in returns up to autoMax, never beyond
  const backOut = computeScaledVolumeMax(zoomedIn, autoMax, 0.25);
  assert.equal(backOut, autoMax);

  // Extreme zoom in cannot collapse below minVisibleMax and stays strictly positive
  let cur = autoMax;
  for (let i = 0; i < 40; i++) {
    cur = computeScaledVolumeMax(cur, autoMax, 2);
  }
  assert.equal(cur, minVisibleMax);
  assert.ok(cur >= 1);

  // Extreme zoom out cannot exceed maxVisibleMax (which equals autoMax)
  cur = autoMax;
  for (let i = 0; i < 40; i++) {
    cur = computeScaledVolumeMax(cur, autoMax, 0.5);
  }
  assert.equal(cur, maxVisibleMax);
  assert.equal(cur, autoMax);
});

test('Volume limited dynamic height expands up to +50px (125px max), fits taller bars where possible, preserves small bar magnification, and clips extreme outliers', () => {
  const outlierSpike = 14_500_000;
  const moderateHighBar = 900_000;
  const typicalSmallBar = 100_000;

  // 1. Default unzoomed layout stays exact 75px
  const defaultLayout = computeVolumePanelLayout({
    visibleMaxVolume: outlierSpike,
    peakRenderedVolume: outlierSpike,
    isZoomed: false,
  });
  assert.equal(defaultLayout.volHeight, BASE_VOL_HEIGHT);
  assert.equal(defaultLayout.extraHeight, 0);
  assert.equal(defaultLayout.volPlotHeight, BASE_VOL_ADJ_HEIGHT);

  const mapVolY = (vol: number, visibleMax: number, layout: ReturnType<typeof computeVolumePanelLayout>) =>
    layout.volBaselineY - (Math.max(0, vol) / Math.max(visibleMax, 1)) * layout.volScaleHeight;

  // 2. Moderate zoom on bars without extreme spike expands smoothly (e.g. 1.6x -> +27px) so tallest bar fits unclipped
  const moderateZoomMax = moderateHighBar / 1.6; // 562.5K
  const modLayout = computeVolumePanelLayout({
    visibleMaxVolume: moderateZoomMax,
    peakRenderedVolume: moderateHighBar,
    isZoomed: true,
  });
  assert.equal(modLayout.extraHeight, 27);
  assert.equal(modLayout.volHeight, 75 + 27);
  assert.equal(modLayout.volHeight, VOL_PADDING_TOP + modLayout.volPlotHeight + VOL_PADDING_BOTTOM);
  // Tallest bar fits completely above volPaddingTop and below volBaselineY
  const modPeakY = mapVolY(moderateHighBar, moderateZoomMax, modLayout);
  assert.ok(modPeakY >= modLayout.volPaddingTop && modPeakY <= modLayout.volBaselineY);
  // Smaller bar magnification is preserved (exact same scale as unexpanded)
  assert.equal(
    modLayout.volBaselineY - mapVolY(typicalSmallBar, moderateZoomMax, modLayout),
    (typicalSmallBar / moderateZoomMax) * BASE_VOL_ADJ_HEIGHT
  );

  // 3. Extreme zoom (e.g. 88.82x on 14.5M outlier -> visibleMax ~ 163K) caps strictly at +50px (125px max)
  const extremeZoomMax = outlierSpike / 88.82;
  const extremeLayout = computeVolumePanelLayout({
    visibleMaxVolume: extremeZoomMax,
    peakRenderedVolume: outlierSpike,
    isZoomed: true,
  });
  assert.equal(extremeLayout.extraHeight, MAX_VOL_EXPANSION_PX);
  assert.equal(extremeLayout.volHeight, 125);
  assert.equal(extremeLayout.volPlotHeight, 95);
  // Smaller bar (100K) is substantially magnified (~27.6px tall!)
  const smallBarHeightPx = extremeLayout.volBaselineY - mapVolY(typicalSmallBar, extremeZoomMax, extremeLayout);
  assert.ok(smallBarHeightPx > 27);
  // Zero baseline stays fixed at volBaselineY
  assert.equal(mapVolY(0, extremeZoomMax, extremeLayout), extremeLayout.volBaselineY);
  // Bars up to topBoundaryVolume (~2.11x visibleMax) fit completely inside the expanded 125px panel
  assert.ok(mapVolY(extremeZoomMax * 2, extremeZoomMax, extremeLayout) >= extremeLayout.volPaddingTop);
  // Extreme outlier (14.5M) extends above volPaddingTop and clips cleanly at #gp-vol-plot-clip instead of forcing unlimited height
  assert.ok(mapVolY(outlierSpike, extremeZoomMax, extremeLayout) < extremeLayout.volPaddingTop);

  // 4. Zooming out / resetting restores 75px height
  const zoomedOutLayout = computeVolumePanelLayout({
    visibleMaxVolume: outlierSpike * 2,
    peakRenderedVolume: outlierSpike,
    isZoomed: true,
  });
  assert.equal(zoomedOutLayout.volHeight, BASE_VOL_HEIGHT);
  assert.equal(zoomedOutLayout.extraHeight, 0);

  const resetLayout = computeVolumePanelLayout({
    visibleMaxVolume: outlierSpike,
    peakRenderedVolume: outlierSpike,
    isZoomed: false,
  });
  assert.equal(resetLayout.volHeight, BASE_VOL_HEIGHT);
});

test('Volume zoom magnifies small bars even when an outlier spike dominates autoMax', () => {
  const outlierSpike = 14_500_000;
  const typicalSmallBar = 100_000;
  const { minVisibleMax } = getVolumeZoomLimits(outlierSpike, typicalSmallBar);
  assert.equal(minVisibleMax, 200_000);

  let visibleMax = outlierSpike;
  for (let i = 0; i < 12; i++) {
    visibleMax = computeScaledVolumeMax(visibleMax, outlierSpike, 2, typicalSmallBar);
  }
  assert.equal(visibleMax, 200_000);
});

test('RSI zoom stays strictly within [0, 100], enforces min span, and anchors near current RSI', () => {
  // Zoom in from natural [0, 100] anchored near 72
  const z1 = computeScaledRsiRange(0, 100, 1.5, 72);
  assert.ok(z1.min >= RSI_NATURAL_MIN);
  assert.ok(z1.max <= RSI_NATURAL_MAX);
  assert.ok(z1.max - z1.min < 100);
  assert.ok(72 >= z1.min && 72 <= z1.max);

  // Repeated zoom in stops at RSI_MIN_VISIBLE_SPAN while keeping valid 0..100 bounds
  let range = { min: 0, max: 100 };
  for (let i = 0; i < 30; i++) {
    range = computeScaledRsiRange(range.min, range.max, 1.5, 95);
  }
  assert.ok(range.min >= RSI_NATURAL_MIN);
  assert.ok(range.max <= RSI_NATURAL_MAX);
  assert.equal(Math.round(range.max - range.min), RSI_MIN_VISIBLE_SPAN);
  assert.ok(95 >= range.min && 95 <= range.max);

  // Repeated zoom out restores full [0, 100] and never exceeds it
  for (let i = 0; i < 30; i++) {
    range = computeScaledRsiRange(range.min, range.max, 0.5, 95);
  }
  assert.equal(range.min, 0);
  assert.equal(range.max, 100);
});

test('Price Chart range scaling preserves non-negative bounds and anchor tracking', () => {
  const scaled = computeScaledBoundedRange({
    baseMin: 95,
    baseMax: 115,
    factor: 2,
    minVisibleSpan: 2,
    maxVisibleSpan: 80,
    anchorValue: 112,
    boundMin: 0,
  });
  assert.ok(scaled.min >= 0);
  assert.equal(scaled.max - scaled.min, 10);
  assert.ok(112 >= scaled.min && 112 <= scaled.max);
});

test('computeAutoPriceRange prioritizes candlesticks and isolates large previous-close gaps', () => {
  // 1. Small gap from previous close: softly includes prevClose without crushing candles
  const smallGap = computeAutoPriceRange({
    candleLow: 164,
    candleHigh: 168,
    currentPrice: 167.2,
    prevClose: 163.2,
  });
  assert.equal(smallGap.includesPrevClose, true);
  assert.ok(smallGap.min < 163.2);
  assert.ok(smallGap.max > 168);
  assert.ok((168 - 164) / (smallGap.max - smallGap.min) > 0.55);

  // 2. Large gap UP from previous close: excludes distant prevClose so candles stay large & centered
  const largeGapUp = computeAutoPriceRange({
    candleLow: 165,
    candleHigh: 168.5,
    currentPrice: 167.8,
    prevClose: 148,
  });
  assert.equal(largeGapUp.includesPrevClose, false);
  assert.ok(largeGapUp.min > 160, 'Distant prevClose must not drag minPrice down');
  assert.ok(largeGapUp.min < 165 && largeGapUp.max > 168.5);
  assert.ok((168.5 - 165) / (largeGapUp.max - largeGapUp.min) > 0.72);

  // 3. Large gap DOWN from previous close: excludes distant prevClose above candles
  const largeGapDown = computeAutoPriceRange({
    candleLow: 140,
    candleHigh: 143,
    currentPrice: 141.2,
    prevClose: 162,
  });
  assert.equal(largeGapDown.includesPrevClose, false);
  assert.ok(largeGapDown.max < 146, 'Distant prevClose must not drag maxPrice up');
  assert.ok(largeGapDown.min < 140 && largeGapDown.max > 143);
  assert.ok((143 - 140) / (largeGapDown.max - largeGapDown.min) > 0.72);
});

test('Price Chart repeated zoom-in, zoom-out, and vertical panning keep highest/lowest candlesticks and current price strictly inside plot', () => {
  const candleLow = 163.46;
  const candleHigh = 168.6;
  const currentPrice = 166.38;
  const moderatePrevClose = 158.0;
  const auto = computeAutoPriceRange({
    candleLow,
    candleHigh,
    currentPrice,
    prevClose: moderatePrevClose,
  });
  const plotHeightPx = BASE_PRICE_HEIGHT - 36;
  const { minVisibleSpan, maxVisibleSpan, minCandleHeightRatio } = computePriceZoomLimits({
    candleLow,
    candleHigh,
    autoMinPrice: auto.min,
    autoMaxPrice: auto.max,
    plotHeightPx,
  });

  // Repeated zoom-in (50x): never clips highest or lowest wick or current price
  let range = { min: auto.min, max: auto.max };
  for (let step = 0; step < 50; step++) {
    range = computeScaledBoundedRange({
      baseMin: range.min,
      baseMax: range.max,
      factor: 1.2,
      minVisibleSpan,
      maxVisibleSpan,
      anchorValue: currentPrice,
      focusMin: auto.coreLow,
      focusMax: auto.coreHigh,
      boundMin: 0,
      edgePaddingRatio: PRICE_ZOOM_EDGE_PADDING_RATIO,
    });

    const span = range.max - range.min;
    const pad = span * PRICE_ZOOM_EDGE_PADDING_RATIO;
    assert.ok(candleLow >= range.min + pad - 1e-6, `zoom-in step ${step}: candleLow must stay padded`);
    assert.ok(candleHigh <= range.max - pad + 1e-6, `zoom-in step ${step}: candleHigh must stay padded`);
    assert.ok(currentPrice >= range.min + pad - 1e-6 && currentPrice <= range.max - pad + 1e-6);
  }

  // Repeated zoom-out (50x): stops at maxVisibleSpan (>= 25% plot height for candles)
  // while still allowing moderately nearby prevClose (158.0) to enter view in-scale
  for (let step = 0; step < 50; step++) {
    range = computeScaledBoundedRange({
      baseMin: range.min,
      baseMax: range.max,
      factor: 1 / 1.2,
      minVisibleSpan,
      maxVisibleSpan,
      anchorValue: currentPrice,
      focusMin: auto.coreLow,
      focusMax: auto.coreHigh,
      boundMin: 0,
      edgePaddingRatio: PRICE_ZOOM_EDGE_PADDING_RATIO,
    });
    assert.ok(range.min >= 0);
    assert.ok(candleLow >= range.min && candleHigh <= range.max);
    const renderedRatio = (candleHigh - candleLow) / (range.max - range.min);
    assert.ok(
      renderedRatio >= minCandleHeightRatio - 1e-6,
      `zoom-out step ${step}: candlestick height ratio (${renderedRatio}) must stay >= ${minCandleHeightRatio}`
    );
  }
  assert.ok(
    Math.abs((range.max - range.min) - maxVisibleSpan) < 1e-6,
    'Repeated zoom-out must stop cleanly at maxVisibleSpan'
  );
  assert.ok(
    moderatePrevClose >= range.min && moderatePrevClose <= range.max,
    'Zooming out should allow moderately nearby prevClose to enter view without flattening candles'
  );

  // Vertical panning up and down cannot push highest or lowest candlestick outside the visible plot
  const pannedUp = panBoundedRange({
    baseMin: range.min,
    baseMax: range.max,
    deltaPrice: 500,
    minVisibleSpan,
    maxVisibleSpan,
    anchorValue: currentPrice,
    focusMin: auto.coreLow,
    focusMax: auto.coreHigh,
    boundMin: 0,
    edgePaddingRatio: PRICE_ZOOM_EDGE_PADDING_RATIO,
  });
  const pannedDown = panBoundedRange({
    baseMin: range.min,
    baseMax: range.max,
    deltaPrice: -500,
    minVisibleSpan,
    maxVisibleSpan,
    anchorValue: currentPrice,
    focusMin: auto.coreLow,
    focusMax: auto.coreHigh,
    boundMin: 0,
    edgePaddingRatio: PRICE_ZOOM_EDGE_PADDING_RATIO,
  });
  for (const panned of [pannedUp, pannedDown]) {
    const pad = (panned.max - panned.min) * PRICE_ZOOM_EDGE_PADDING_RATIO;
    assert.ok(candleLow >= panned.min + pad - 1e-6);
    assert.ok(candleHigh <= panned.max - pad + 1e-6);
    assert.ok(currentPrice >= panned.min + pad - 1e-6 && currentPrice <= panned.max - pad + 1e-6);
  }
});

test('Price Chart zoom handles large latest-candlestick range and preserves zoom span when already visible', () => {
  const range = computeScaledBoundedRange({
    baseMin: 125,
    baseMax: 155,
    factor: 10,
    minVisibleSpan: 4.5,
    maxVisibleSpan: 120,
    anchorValue: 146,
    focusMin: 140,
    focusMax: 150,
    boundMin: 0,
  });

  const span = range.max - range.min;
  const pad = span * DEFAULT_EDGE_PADDING_RATIO;
  assert.ok(span >= 10 / (1 - 2 * DEFAULT_EDGE_PADDING_RATIO) - 1e-6);
  assert.ok(140 >= range.min + pad - 1e-6);
  assert.ok(150 <= range.max - pad + 1e-6);

  const alreadyVisible = ensureRangeIncludesFocusBand({
    range: { min: 135, max: 155 },
    focusMin: 142,
    focusMax: 148,
    anchorValue: 146,
    minVisibleSpan: 4.5,
    maxVisibleSpan: 120,
    boundMin: 0,
  });
  assert.equal(alreadyVisible.min, 135);
  assert.equal(alreadyVisible.max, 155);
});

test('Price Chart handles live price movement while zoomed without resetting zoom span', () => {
  const shiftedUp = ensureRangeIncludesFocusBand({
    range: { min: 100, max: 110 },
    focusMin: 106,
    focusMax: 113,
    anchorValue: 112.5,
    minVisibleSpan: 5,
    maxVisibleSpan: 80,
    boundMin: 0,
    edgePaddingRatio: PRICE_ZOOM_EDGE_PADDING_RATIO,
  });
  // Preserves exact 10-point zoom span while shifting minimally to frame [106, 113]
  assert.ok(Math.abs((shiftedUp.max - shiftedUp.min) - 10) < 1e-6);
  const pad = 10 * PRICE_ZOOM_EDGE_PADDING_RATIO;
  assert.ok(113 <= shiftedUp.max - pad + 1e-6);
  assert.ok(106 >= shiftedUp.min + pad - 1e-6);
});

function withStudiesStorage<T>(studies: string[], fn: () => T): T {
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const store = new Map<string, string>([['quorix_gp_studies_v1', JSON.stringify(studies)]]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  });
  try {
    return fn();
  } finally {
    if (prevDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
}

test('ChartWidget keeps ALL candlesticks and current-price indicator unclipped across normal, large gap-up, large gap-down, wide-range, and zoomed states', () => {
  withStudiesStorage(['rsi', 'volume', 'levels', 'vwap'], () => {
    // Scenario 0: Normal trading session with small gap from previous close (PC stays in-range as dashed line)
    clearMarketHistoryCache();
    setCachedMarketHistory('AAPL', '1h', buildBars(24));
    const normalHtml = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock({ prevClose: 107.25 }),
      })
    );
    const normalMetrics = extractPriceSvgMetrics(normalHtml);
    assert.equal(normalHtml.includes('>PC</text>'), true, 'Small gap should render in-range horizontal PC line');
    assert.equal(normalHtml.includes('data-pc-offscale'), false);
    for (const wick of normalMetrics.wicks) {
      assert.ok(wick.highY >= normalMetrics.plotTop && wick.lowY <= normalMetrics.plotBottom);
    }
    assert.ok(
      normalMetrics.currentPriceY !== null &&
        normalMetrics.currentPriceY >= normalMetrics.plotTop &&
        normalMetrics.currentPriceY <= normalMetrics.plotBottom
    );

    // Scenario 1: Large gap UP from previous close (candles 165..169.5, prevClose 148, outlier VWAP ignored)
    clearMarketHistoryCache();
    const gapUpBars: HistoryBar[] = Array.from({ length: 24 }, (_, i) => {
      const base = 165.5 + Math.sin(i / 3) * 1.4 + i * 0.08;
      const isLast = i === 23;
      const open = isLast ? 167.2 : base;
      const close = isLast ? 168.4 : base + 0.35;
      const high = isLast ? 169.5 : Math.max(open, close) + 0.45;
      const low = isLast ? 166.4 : Math.min(open, close) - 0.45;
      return {
        date: `11/23 ${String(9 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 === 0 ? '00' : '30'}`,
        timestamp: 1795400000 + i * 3600,
        open,
        high,
        low,
        close,
        vwap: 154.0, // Deliberate distant VWAP to verify overlays never distort candlestick scale
        volume: 2_000_000 + i * 50_000,
      };
    });
    setCachedMarketHistory('NVDA', '1h', gapUpBars);

    const gapUpHtml = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock({
          symbol: 'NVDA',
          name: 'NVIDIA Corp.',
          price: 168.6,
          prevClose: 148.0,
        }),
      })
    );
    const gapUpMetrics = extractPriceSvgMetrics(gapUpHtml);
    assert.equal(gapUpMetrics.wicks.length, gapUpBars.length);
    assert.equal(gapUpMetrics.bodies.length, gapUpBars.length);
    assert.ok(gapUpHtml.includes('data-pc-offscale="below"'), 'Large gap up should show off-scale PC below badge');
    assert.ok(gapUpHtml.includes('▼ PC 148.00'), 'Off-scale PC badge should display exact previous close');
    assert.ok(gapUpMetrics.currentPriceY !== null);
    assert.ok(gapUpMetrics.currentPriceY >= gapUpMetrics.plotTop && gapUpMetrics.currentPriceY <= gapUpMetrics.plotBottom);
    // Every single candlestick wick and body must stay strictly inside [plotTop, plotBottom] (never negative Y!)
    const minWickY = Math.min(...gapUpMetrics.wicks.map((w) => w.highY));
    const maxWickY = Math.max(...gapUpMetrics.wicks.map((w) => w.lowY));
    assert.ok(minWickY >= gapUpMetrics.plotTop, `Highest wick (${minWickY}) must be >= plotTop (${gapUpMetrics.plotTop})`);
    assert.ok(maxWickY <= gapUpMetrics.plotBottom, `Lowest wick (${maxWickY}) must be <= plotBottom (${gapUpMetrics.plotBottom})`);
    // Candlesticks must occupy a substantial readable vertical share (>65% of plot height), not be compressed by prevClose/VWAP
    const plotHeightPx = gapUpMetrics.plotBottom - gapUpMetrics.plotTop;
    assert.ok((maxWickY - minWickY) / plotHeightPx > 0.65, 'Candlesticks should fill >65% of plot height');

    // Scenario 2: Large gap DOWN from previous close (candles 140..143, prevClose 162)
    clearMarketHistoryCache();
    const gapDownBars: HistoryBar[] = Array.from({ length: 20 }, (_, i) => {
      const close = 141.5 + Math.cos(i / 3) * 0.9;
      return {
        date: `11/23 10:${String(i).padStart(2, '0')}`,
        timestamp: 1795400000 + i * 60,
        open: close + 0.2,
        high: close + 0.6,
        low: close - 0.6,
        close,
        volume: 500_000 + i * 10_000,
      };
    });
    setCachedMarketHistory('TSLA', '1h', gapDownBars);

    const gapDownHtml = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock({
          symbol: 'TSLA',
          name: 'Tesla Inc.',
          price: 141.1,
          prevClose: 162.0,
        }),
      })
    );
    const gapDownMetrics = extractPriceSvgMetrics(gapDownHtml);
    assert.ok(gapDownHtml.includes('data-pc-offscale="above"'), 'Large gap down should show off-scale PC above badge');
    assert.ok(gapDownHtml.includes('▲ PC 162.00'));
    for (const wick of gapDownMetrics.wicks) {
      assert.ok(wick.highY >= gapDownMetrics.plotTop && wick.lowY <= gapDownMetrics.plotBottom);
    }
    assert.ok(
      gapDownMetrics.currentPriceY !== null &&
        gapDownMetrics.currentPriceY >= gapDownMetrics.plotTop &&
        gapDownMetrics.currentPriceY <= gapDownMetrics.plotBottom
    );

    // Scenario 3: Wide intraday high-to-low range + stale narrow zoomed customYRange (reproduces clipped multi-candle bug)
    clearMarketHistoryCache();
    const wideRallyBars: HistoryBar[] = Array.from({ length: 24 }, (_, i) => {
      const base = 128 + i * 1.65;
      const isLast = i === 23;
      const open = isLast ? 166.2 : base;
      const close = isLast ? 168.4 : base + 0.8;
      const high = isLast ? 169.5 : close + 0.9;
      const low = isLast ? 165.1 : open - 0.8;
      return {
        date: `11/23 ${String(9 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 === 0 ? '00' : '30'}`,
        timestamp: 1795400000 + i * 3600,
        open,
        high,
        low,
        close,
        vwap: (open + close) / 2,
        volume: 2_000_000 + i * 50_000,
      };
    });
    setCachedMarketHistory('NVDA', '1h', wideRallyBars);

    const zoomedHtml = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock({
          symbol: 'NVDA',
          name: 'NVIDIA Corp.',
          price: 163.84,
          prevClose: 161.2,
        }),
        // Stale narrow range from bug report (157.15..164.12) that previously pushed candles to negative Y and below plot
        initialCustomYRange: { min: 157.15, max: 164.12 },
      })
    );
    assert.equal(zoomedHtml.includes('X: 1.00x Y:'), true);
    const zoomedMetrics = extractPriceSvgMetrics(zoomedHtml);
    assert.equal(zoomedMetrics.wicks.length, wideRallyBars.length);
    for (const wick of zoomedMetrics.wicks) {
      assert.ok(Number.isFinite(wick.highY) && Number.isFinite(wick.lowY), 'Wick coordinates must be finite when zoomed');
    }
    for (const body of zoomedMetrics.bodies) {
      assert.ok(Number.isFinite(body.topY) && Number.isFinite(body.bottomY), 'Body coordinates must be finite when zoomed');
    }
    assert.ok(
      zoomedMetrics.currentPriceY !== null &&
        zoomedMetrics.currentPriceY >= zoomedMetrics.plotTop &&
        zoomedMetrics.currentPriceY <= zoomedMetrics.plotBottom
    );
  });
});

test('ChartWidget renders expanded 260px Price Chart, compact 75px Volume Study, increased Y-axis/plot horizontal gap, clip paths, and untouched RSI', () => {
  clearMarketHistoryCache();
  setCachedMarketHistory('AAPL', '1h', buildBars(24));

  const html = renderToStaticMarkup(
    React.createElement(ChartWidget, {
      stock: makeStock(),
    })
  );

  assert.equal(html.includes('gp-price-plot-clip'), true);
  assert.equal(html.includes('gp-vol-plot-clip'), true);
  assert.equal(html.includes('gp-rsi-plot-clip'), true);
  // Price Chart SVG adds +4px bottom clearance (priceSvgHeight = priceHeight + 4) for time-axis ticks/labels
  const expectedPriceSvgHeight = BASE_PRICE_HEIGHT + 4;
  assert.equal(html.includes(`height="${expectedPriceSvgHeight}" viewBox="0 0 600 ${expectedPriceSvgHeight}"`), true);
  assert.equal(html.includes('height="75" viewBox="0 0 600 75"'), true);
  assert.equal(html.includes('70 OB'), true);
  assert.equal(html.includes('30 OS'), true);

  // Visible Y-axis highlight boxes extend 6px farther above and below labels while keeping x="2" width="52"
  assert.equal(html.includes(`<rect x="2" y="6" width="52" height="${BASE_PRICE_HEIGHT - 12}"`), true);
  assert.equal(html.includes('<rect x="2" y="8" width="52" height="69"'), true);
  assert.equal(html.includes('<rect x="2" y="10" width="52" height="106"'), true);

  // Interactive Y-axis hit areas preserve 58px width and add 6px top & 6px bottom vertical padding
  assert.equal(html.includes(`<rect x="0" y="-6" width="58" height="${BASE_PRICE_HEIGHT + 12}"`), true);
  assert.equal(html.includes('<rect x="0" y="-6" width="58" height="87"'), true);
  assert.equal(html.includes('<rect x="0" y="-6" width="58" height="128"'), true);

  assert.equal(html.includes('<text x="46" y="34.66666666666667" text-anchor="end"'), true);
  assert.equal(html.includes('<text x="46" y="68" text-anchor="end"'), true);
  assert.equal(html.includes('<text x="52" y="26" text-anchor="end"'), false);
  assert.equal(html.includes('<text x="52" y="68" text-anchor="end"'), false);

  // Price Chart, Volume Study, and RSI plot area starts at x="74" (20px gap from x="54" box) and preserves x2="568" right edge
  assert.match(html, /<line x1="74" y1="([0-9.]+)" x2="568" y2="\1" stroke="#222" stroke-width="1" stroke-dasharray="2,2"/);
  assert.equal(html.includes('<line x1="74" y1="31.25" x2="568" y2="31.25"'), true);
  assert.equal(html.includes('<clipPath id="gp-price-plot-clip"><rect x="66" y="15" width="510"'), true);
  assert.equal(html.includes('<clipPath id="gp-vol-plot-clip"><rect x="66" y="19" width="510"'), true);
  assert.equal(html.includes('<rect x="74" y="18"'), true);
  assert.equal(html.includes('<rect x="74" y="20"'), true);

  // RSI Oscillator plot coordinates are aligned at x1="74" (clip at x="66")
  assert.equal(html.includes('<line x1="74" y1="46.6" x2="568" y2="46.6"'), true);
  assert.equal(html.includes('<clipPath id="gp-rsi-plot-clip"><rect x="66" y="19" width="510"'), true);

  // Default 1.00x zoom level never displays Y-SCALE indicator
  assert.equal(html.includes('Y-SCALE:'), false);

  // Verify every AAPL candlestick and current-price indicator sits cleanly inside plot bounds
  const metrics = extractPriceSvgMetrics(html);
  assert.equal(metrics.wicks.length, 24);
  for (const wick of metrics.wicks) {
    assert.ok(wick.highY >= metrics.plotTop && wick.lowY <= metrics.plotBottom);
  }
  assert.ok(
    metrics.currentPriceY !== null &&
      metrics.currentPriceY >= metrics.plotTop &&
      metrics.currentPriceY <= metrics.plotBottom
  );
});

test('shouldShowYScaleIndicator hides 1.00x default/reset scale and displays zoomed in/out multipliers', () => {
  assert.equal(shouldShowYScaleIndicator(1), false);
  assert.equal(shouldShowYScaleIndicator(1.004), false);
  assert.equal(shouldShowYScaleIndicator(0.996), false);
  assert.equal(shouldShowYScaleIndicator(NaN), false);
  assert.equal(shouldShowYScaleIndicator(0), false);

  assert.equal(shouldShowYScaleIndicator(1.13), true);
  assert.equal(shouldShowYScaleIndicator(1.01), true);
  assert.equal(shouldShowYScaleIndicator(0.99), true);
  assert.equal(shouldShowYScaleIndicator(0.5), true);
  assert.equal(shouldShowYScaleIndicator(8.21), true);
});

test('yAxisZoom helpers return finite valid ranges when given NaN or Infinity inputs', () => {
  const autoNan = computeAutoPriceRange({
    candleLow: Number.NaN,
    candleHigh: Number.POSITIVE_INFINITY,
    currentPrice: Number.NaN,
    prevClose: Number.NaN,
  });
  assert.ok(Number.isFinite(autoNan.min) && Number.isFinite(autoNan.max) && autoNan.max > autoNan.min);

  const ensuredNan = ensureRangeIncludesFocusBand({
    range: { min: Number.NaN, max: Number.NaN },
    focusMin: 100,
    focusMax: 105,
    anchorValue: 102,
    minVisibleSpan: Number.NaN,
    maxVisibleSpan: Number.POSITIVE_INFINITY,
    boundMin: 0,
    edgePaddingRatio: Number.NaN,
  });
  assert.ok(Number.isFinite(ensuredNan.min) && Number.isFinite(ensuredNan.max) && ensuredNan.max > ensuredNan.min);
  assert.ok(100 >= ensuredNan.min && 105 <= ensuredNan.max);

  const scaledNan = computeScaledBoundedRange({
    baseMin: Number.NaN,
    baseMax: Number.POSITIVE_INFINITY,
    factor: Number.NaN,
    minVisibleSpan: Number.NaN,
    maxVisibleSpan: Number.NaN,
    anchorValue: 150,
    focusMin: 148,
    focusMax: 152,
    boundMin: 0,
  });
  assert.ok(Number.isFinite(scaledNan.min) && Number.isFinite(scaledNan.max) && scaledNan.max > scaledNan.min);
  assert.ok(148 >= scaledNan.min && 152 <= scaledNan.max);

  const volMax = computeScaledVolumeMax(Number.NaN, Number.NaN, Number.NaN, Number.NaN);
  assert.ok(Number.isFinite(volMax) && volMax >= 1);

  const volLayout = computeVolumePanelLayout({
    visibleMaxVolume: Number.NaN,
    peakRenderedVolume: Number.POSITIVE_INFINITY,
    isZoomed: true,
  });
  assert.ok(Number.isFinite(volLayout.volHeight) && Number.isFinite(volLayout.topBoundaryVolume));
});

test('ChartWidget renders safely without NaN SVG attributes on malformed/partial OHLC bars and NaN customYRange', () => {
  withStudiesStorage(['rsi', 'volume', 'levels', 'vwap'], () => {
    clearMarketHistoryCache();
    const malformedBars: HistoryBar[] = [
      {
        date: '11/23 09:30',
        timestamp: 1795400000,
        open: Number.NaN,
        high: undefined as unknown as number,
        low: null as unknown as number,
        close: Number.NaN,
        volume: Number.NaN,
      },
      ...buildBars(18),
      {
        date: '11/23 11:00',
        timestamp: 1795405400,
        open: 108,
        high: Number.POSITIVE_INFINITY,
        low: 107,
        close: 108.5,
        volume: undefined as unknown as number,
      },
    ];
    setCachedMarketHistory('AAPL', '1h', malformedBars);

    const html = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock({ price: 108.5, prevClose: Number.NaN }),
        initialCustomYRange: { min: Number.NaN, max: Number.NaN },
      })
    );

    assert.equal(html.includes('NaN'), false, 'Rendered ChartWidget SVG must never contain NaN');
    assert.equal(html.includes('Infinity'), false, 'Rendered ChartWidget SVG must never contain Infinity');
    assert.equal(html.includes('PRICE CHART'), true);
    const metrics = extractPriceSvgMetrics(html);
    assert.equal(metrics.wicks.length, 18, 'Valid candlesticks still render while malformed bars are safely skipped');
  });
});

test('ErrorBoundary renders fallback state cleanly when in error state', () => {
  const errState = ErrorBoundary.getDerivedStateFromError(new Error('Simulated chart crash'));
  assert.ok(errState.error instanceof Error);
  assert.equal(errState.error.message, 'Simulated chart crash');

  const normalMarkup = renderToStaticMarkup(
    React.createElement(
      ErrorBoundary,
      { compact: true, fallbackTitle: 'PRICE CHART RENDER ERROR' },
      React.createElement('div', null, 'Healthy Chart')
    )
  );
  assert.equal(normalMarkup.includes('Healthy Chart'), true);
});

test('Maximum zoom-out enforces >= 25% candlestick plot height across wheel, Y-axis drag, and keyboard shortcuts, and allows zooming back in', () => {
  // Exact scenario from bug report: candles ~$163..$167, prevClose $125.53, 260px chart (224px plot)
  const candleLow = 163.0;
  const candleHigh = 167.0;
  const currentPrice = 165.4;
  const distantPrevClose = 125.53;
  const plotHeightPx = BASE_PRICE_HEIGHT - 36; // 224px

  const auto = computeAutoPriceRange({
    candleLow,
    candleHigh,
    currentPrice,
    prevClose: distantPrevClose,
  });
  const limits = computePriceZoomLimits({
    candleLow,
    candleHigh,
    autoMinPrice: auto.min,
    autoMaxPrice: auto.max,
    plotHeightPx,
  });

  // 25% of 224px = 56px -> maxVisibleSpan = 4 / 0.25 = 16.0 (Y-SCALE floor ~0.32x, never 0.06x!)
  assert.equal(limits.minCandleHeightRatio, PRICE_MIN_CANDLE_HEIGHT_RATIO);
  assert.equal(limits.minCandleHeightPx, plotHeightPx * PRICE_MIN_CANDLE_HEIGHT_RATIO);
  assert.ok(Math.abs(limits.maxVisibleSpan - 16.0) < 1e-6);
  assert.ok(limits.minZoomFactor > 0.3 && limits.minZoomFactor < 0.35);

  const runZoomOutSequence = (factor: number, steps: number) => {
    let range = { min: auto.min, max: auto.max };
    for (let i = 0; i < steps; i++) {
      range = computeScaledBoundedRange({
        baseMin: range.min,
        baseMax: range.max,
        factor,
        minVisibleSpan: limits.minVisibleSpan,
        maxVisibleSpan: limits.maxVisibleSpan,
        anchorValue: currentPrice,
        focusMin: auto.coreLow,
        focusMax: auto.coreHigh,
        boundMin: 0,
        edgePaddingRatio: PRICE_ZOOM_EDGE_PADDING_RATIO,
      });
    }
    return range;
  };

  // 1. Mouse-wheel zoom-out (deltaY > 0 repeated 60 times)
  const wheelMaxOut = runZoomOutSequence(wheelDeltaToZoomFactor(120), 60);
  // 2. Y-axis drag zoom-out (large positive dy = 500px in one drag)
  const dragMaxOut = computeScaledBoundedRange({
    baseMin: auto.min,
    baseMax: auto.max,
    factor: dragDeltaToZoomFactor(500),
    minVisibleSpan: limits.minVisibleSpan,
    maxVisibleSpan: limits.maxVisibleSpan,
    anchorValue: currentPrice,
    focusMin: auto.coreLow,
    focusMax: auto.coreHigh,
    boundMin: 0,
    edgePaddingRatio: PRICE_ZOOM_EDGE_PADDING_RATIO,
  });
  // 3. Keyboard '-' zoom-out (1 / 1.2 repeated 40 times)
  const keyMaxOut = runZoomOutSequence(1 / 1.2, 40);

  for (const r of [wheelMaxOut, dragMaxOut, keyMaxOut]) {
    const span = r.max - r.min;
    assert.ok(Math.abs(span - limits.maxVisibleSpan) < 1e-6, 'All zoom controls must stop at exact same maxVisibleSpan');
    const renderedCandleHeightPx = ((candleHigh - candleLow) / span) * plotHeightPx;
    assert.ok(renderedCandleHeightPx >= limits.minCandleHeightPx - 1e-6);
    assert.ok(renderedCandleHeightPx / plotHeightPx >= PRICE_MIN_CANDLE_HEIGHT_RATIO - 1e-6);
    // Distant prevClose ($125.53) stays outside range rather than flattening candles
    assert.ok(distantPrevClose < r.min);
  }

  // Zooming back in from max zoom-out narrows the span smoothly
  const zoomedBackIn = computeScaledBoundedRange({
    baseMin: wheelMaxOut.min,
    baseMax: wheelMaxOut.max,
    factor: 1.5,
    minVisibleSpan: limits.minVisibleSpan,
    maxVisibleSpan: limits.maxVisibleSpan,
    anchorValue: currentPrice,
    focusMin: auto.coreLow,
    focusMax: auto.coreHigh,
    boundMin: 0,
    edgePaddingRatio: PRICE_ZOOM_EDGE_PADDING_RATIO,
  });
  assert.ok(zoomedBackIn.max - zoomedBackIn.min < wheelMaxOut.max - wheelMaxOut.min);
  assert.ok(candleLow >= zoomedBackIn.min && candleHigh <= zoomedBackIn.max);
});

test('Live updates and chart resizing enforce max zoom-out without unnecessarily resetting valid user zoom', () => {
  // Initial volatile session: candles 160..172 (span 12), plotHeight 224px -> maxVisibleSpan = 48
  const autoWide = computeAutoPriceRange({ candleLow: 160, candleHigh: 172, currentPrice: 166 });
  const wideLimits = computePriceZoomLimits({
    candleLow: 160,
    candleHigh: 172,
    autoMinPrice: autoWide.min,
    autoMaxPrice: autoWide.max,
    plotHeightPx: 224,
  });
  // User zooms out to span 30 (well within 48)
  const userZoomed = { min: 151, max: 181 };

  // Case A: Small live tick (currentPrice 166.5, same candle band) preserves user's exact zoom span (no reset)
  const afterSmallTick = ensureRangeIncludesFocusBand({
    range: userZoomed,
    focusMin: 160,
    focusMax: 172,
    anchorValue: 166.5,
    minVisibleSpan: wideLimits.minVisibleSpan,
    maxVisibleSpan: wideLimits.maxVisibleSpan,
    boundMin: 0,
    edgePaddingRatio: PRICE_ZOOM_EDGE_PADDING_RATIO,
  });
  assert.ok(Math.abs((afterSmallTick.max - afterSmallTick.min) - 30) < 1e-6);

  // Case B: Live update rolls old bars off, narrowing candles to 164..168 (span 4 -> maxVisibleSpan = 16)
  const autoNarrow = computeAutoPriceRange({ candleLow: 164, candleHigh: 168, currentPrice: 166.5 });
  const narrowLimits = computePriceZoomLimits({
    candleLow: 164,
    candleHigh: 168,
    autoMinPrice: autoNarrow.min,
    autoMaxPrice: autoNarrow.max,
    plotHeightPx: 224,
  });
  const afterLiveNarrow = ensureRangeIncludesFocusBand({
    range: userZoomed,
    focusMin: autoNarrow.coreLow,
    focusMax: autoNarrow.coreHigh,
    anchorValue: 166.5,
    minVisibleSpan: narrowLimits.minVisibleSpan,
    maxVisibleSpan: narrowLimits.maxVisibleSpan,
    boundMin: 0,
    edgePaddingRatio: PRICE_ZOOM_EDGE_PADDING_RATIO,
  });
  assert.ok(afterLiveNarrow.max - afterLiveNarrow.min <= narrowLimits.maxVisibleSpan + 1e-6);
  assert.ok(((168 - 164) / (afterLiveNarrow.max - afterLiveNarrow.min)) >= PRICE_MIN_CANDLE_HEIGHT_RATIO - 1e-6);

  // Case C: Chart resized to compact 120px plot height enforces pixel floor (40px -> 33.3% of 120px)
  const compactLimits = computePriceZoomLimits({
    candleLow: 164,
    candleHigh: 168,
    autoMinPrice: autoNarrow.min,
    autoMaxPrice: autoNarrow.max,
    plotHeightPx: 120,
  });
  assert.equal(compactLimits.minCandleHeightPx, PRICE_MIN_CANDLE_HEIGHT_PX);
  assert.ok(compactLimits.maxVisibleSpan < narrowLimits.maxVisibleSpan);
  const afterResize = ensureRangeIncludesFocusBand({
    range: afterLiveNarrow,
    focusMin: autoNarrow.coreLow,
    focusMax: autoNarrow.coreHigh,
    anchorValue: 166.5,
    minVisibleSpan: compactLimits.minVisibleSpan,
    maxVisibleSpan: compactLimits.maxVisibleSpan,
    boundMin: 0,
    edgePaddingRatio: PRICE_ZOOM_EDGE_PADDING_RATIO,
  });
  const compactCandlePx = ((168 - 164) / (afterResize.max - afterResize.min)) * 120;
  assert.ok(compactCandlePx >= PRICE_MIN_CANDLE_HEIGHT_PX - 1e-6);
});

test('resolveReferenceLevelLabels and computeOffscalePcBadgeLayout prevent HI/LO/PC overlaps in all edge cases', () => {
  // 1. Well-spaced HI, PC, LO -> zero displacement
  const wellSpaced = resolveReferenceLevelLabels({
    items: [
      { id: 'HI', lineY: 48, priority: 0 },
      { id: 'PC', lineY: 125, priority: 1 },
      { id: 'LO', lineY: 205, priority: 2 },
    ],
    minY: 22,
    maxY: 238,
  });
  assert.deepEqual(
    wellSpaced.map((l) => [l.id, l.labelY, l.displaced]),
    [
      ['HI', 48, false],
      ['PC', 125, false],
      ['LO', 205, false],
    ]
  );

  // 2. Very close HI and LO (only 3px apart) -> separated symmetrically by >= REFERENCE_LABEL_MIN_GAP_PX
  const closeHiLo = resolveReferenceLevelLabels({
    items: [
      { id: 'HI', lineY: 120, priority: 0 },
      { id: 'LO', lineY: 123, priority: 2 },
    ],
    minY: 22,
    maxY: 238,
  });
  assert.equal(closeHiLo[0].id, 'HI');
  assert.equal(closeHiLo[1].id, 'LO');
  assert.ok(closeHiLo[1].labelY - closeHiLo[0].labelY >= REFERENCE_LABEL_MIN_GAP_PX - 1e-6);
  assert.equal(closeHiLo[0].lineY, 120, 'Underlying reference line Y must remain unchanged');
  assert.equal(closeHiLo[1].lineY, 123, 'Underlying reference line Y must remain unchanged');

  // 3. Flat-price session where HI === PC === LO near top boundary -> all stay in bounds & non-overlapping
  const flatTop = resolveReferenceLevelLabels({
    items: [
      { id: 'HI', lineY: 20, priority: 0 },
      { id: 'PC', lineY: 20, priority: 1 },
      { id: 'LO', lineY: 20, priority: 2 },
    ],
    minY: 22,
    maxY: 238,
  });
  assert.deepEqual(flatTop.map((l) => l.id), ['HI', 'PC', 'LO']);
  assert.ok(flatTop[0].labelY >= 22);
  assert.ok(flatTop[2].labelY <= 238);
  assert.ok(flatTop[1].labelY - flatTop[0].labelY >= REFERENCE_LABEL_MIN_GAP_PX - 1e-6);
  assert.ok(flatTop[2].labelY - flatTop[1].labelY >= REFERENCE_LABEL_MIN_GAP_PX - 1e-6);

  // 4. Off-scale PC badge shifts to left edge if HI or LO sits in the same right-edge vertical band
  const clearRight = computeOffscalePcBadgeLayout({
    isAbove: false,
    labelText: '▼ PC 125.53',
    plotLeft: 74,
    plotRight: 568,
    plotTop: 18,
    plotBottom: 242,
    avoidRightEdgeYs: [60, 180],
  });
  assert.equal(clearRight.side, 'right');
  assert.ok(clearRight.x >= 74 && clearRight.x + clearRight.width <= 568);
  assert.ok(clearRight.y >= 18 && clearRight.y + clearRight.height <= 242);

  const crowdedBottomRight = computeOffscalePcBadgeLayout({
    isAbove: false,
    labelText: '▼ PC 125.53',
    plotLeft: 74,
    plotRight: 568,
    plotTop: 18,
    plotBottom: 242,
    avoidRightEdgeYs: [180, 232], // LO right at bottom edge
  });
  assert.equal(crowdedBottomRight.side, 'left');
  assert.ok(crowdedBottomRight.x >= 74 && crowdedBottomRight.x + crowdedBottomRight.width <= 568);
  assert.ok(crowdedBottomRight.y >= 18 && crowdedBottomRight.y + crowdedBottomRight.height <= 242);
});

test('ChartWidget clamps extreme zoom-out (bug-report $143..$230 / 0.06x case), keeps candles >= 25% tall, keeps HI/LO non-overlapping, and preserves off-scale PC badge', () => {
  withStudiesStorage(['rsi', 'volume', 'levels', 'vwap'], () => {
    clearMarketHistoryCache();
    // Reproduce bug report: candles clustered at $163..$167, prevClose $125.53
    const clusteredBars: HistoryBar[] = Array.from({ length: 24 }, (_, i) => {
      const base = 164.0 + Math.sin(i / 2.5) * 1.2;
      const open = base;
      const close = base + (i % 2 === 0 ? 0.4 : -0.35);
      const high = i === 12 ? 167.0 : Math.max(open, close) + 0.35;
      const low = i === 4 ? 163.0 : Math.min(open, close) - 0.35;
      return {
        date: `11/23 10:${String(i).padStart(2, '0')}`,
        timestamp: 1795400000 + i * 60,
        open,
        high,
        low,
        close,
        volume: 800_000 + i * 20_000,
      };
    });
    setCachedMarketHistory('NVDA', '1h', clusteredBars);

    // Supply the exact overly zoomed-out range from the bug report ($143.34..$229.96 -> 0.06x)
    const html = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock({
          symbol: 'NVDA',
          name: 'NVIDIA Corp.',
          price: 165.4,
          prevClose: 125.53,
        }),
        initialCustomYRange: { min: 143.34, max: 229.96 },
      })
    );

    const metrics = extractPriceSvgMetrics(html);
    const plotHeightPx = metrics.plotBottom - metrics.plotTop;
    const minWickY = Math.min(...metrics.wicks.map((w) => w.highY));
    const maxWickY = Math.max(...metrics.wicks.map((w) => w.lowY));
    const candlePixelHeight = maxWickY - minWickY;

    // Candlesticks must occupy >= 25% of plot height (~56px), never collapsing to ~10px
    assert.ok(
      candlePixelHeight / plotHeightPx >= PRICE_MIN_CANDLE_HEIGHT_RATIO - 0.005,
      `Candlestick height (${candlePixelHeight.toFixed(1)}px / ${plotHeightPx}px) must be >= 25% of plot height`
    );

    // Y-SCALE must NOT collapse to 0.06x
    const yScaleMatch = html.match(/X:\s*\d+\.\d{2}x\s+Y:\s*([0-9.]+)x/);
    assert.ok(yScaleMatch, 'Expected X/Y zoom indicator when zoomed out');
    const yScaleVal = Number(yScaleMatch[1]);
    assert.ok(yScaleVal >= 0.3, `Y-SCALE (${yScaleVal}x) must be clamped well above 0.06x`);

    // HI, LO, and off-scale PC badge all visible and non-overlapping
    const hiLabelMatch = html.match(/data-level-label="HI"[^>]*y="([0-9.-]+)"/);
    const loLabelMatch = html.match(/data-level-label="LO"[^>]*y="([0-9.-]+)"/);
    assert.ok(hiLabelMatch && loLabelMatch, 'Both HI and LO labels must render');
    const hiLabelY = Number(hiLabelMatch[1]);
    const loLabelY = Number(loLabelMatch[1]);
    assert.ok(loLabelY - hiLabelY >= REFERENCE_LABEL_MIN_GAP_PX - 0.1, 'HI and LO labels must not overlap');
    assert.ok(html.includes('data-pc-offscale="below"'), 'Distant PC $125.53 must render as off-scale below badge');
    assert.ok(html.includes('▼ PC 125.53'));

    // Also test flat/nearly-flat candles where HI and LO are nearly identical: labels still do not overlap!
    clearMarketHistoryCache();
    const flatBars: HistoryBar[] = Array.from({ length: 12 }, (_, i) => ({
      date: `11/23 11:${String(i).padStart(2, '0')}`,
      timestamp: 1795403600 + i * 60,
      open: 165.0,
      high: 165.01,
      low: 165.0,
      close: 165.0,
      volume: 100_000,
    }));
    setCachedMarketHistory('NVDA', '1h', flatBars);

    const flatHtml = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock({
          symbol: 'NVDA',
          name: 'NVIDIA Corp.',
          price: 165.0,
          prevClose: 165.0,
        }),
      })
    );
    const flatHi = flatHtml.match(/data-level-label="HI"[^>]*y="([0-9.-]+)"/);
    const flatPc = flatHtml.match(/data-level-label="PC"[^>]*y="([0-9.-]+)"/);
    const flatLo = flatHtml.match(/data-level-label="LO"[^>]*y="([0-9.-]+)"/);
    assert.ok(flatHi && flatPc && flatLo, 'HI, PC, and LO labels must all render on flat session');
    assert.ok(Number(flatPc[1]) - Number(flatHi[1]) >= REFERENCE_LABEL_MIN_GAP_PX - 0.1);
    assert.ok(Number(flatLo[1]) - Number(flatPc[1]) >= REFERENCE_LABEL_MIN_GAP_PX - 0.1);
  });
});

function extractSvgPathPoints(pathD: string): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  const regex = /[ML]\s*([0-9.-]+),([0-9.-]+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(pathD)) !== null) {
    const x = Number(match[1]);
    const y = Number(match[2]);
    if (Number.isFinite(x) && Number.isFinite(y)) pts.push({ x, y });
  }
  return pts;
}

test('MACD data-aware scaling and bounded zoom expansion keep plotted data visible across balanced, uptrend, downtrend, large-magnitude, and outlier datasets', () => {
  assert.equal(BASE_MACD_HEIGHT, 104);
  assert.equal(MACD_PADDING_TOP, 22);
  assert.equal(MACD_PADDING_BOTTOM, 12);
  assert.equal(MACD_ADJ_HEIGHT, 70);
  assert.equal(MAX_MACD_EXPANSION_PX, 80);

  // 1. Balanced positive/negative MACD bars -> symmetric around 0
  const balancedBars = Array.from({ length: 30 }, (_, i) => {
    const macd = Math.sin(i / 3) * 0.85;
    const macdSignal = Math.sin((i - 2) / 3) * 0.7;
    return { macd, macdSignal, macdHist: macd - macdSignal };
  });
  const balancedAuto = computeAutoMacdRange(balancedBars);
  assert.equal(balancedAuto.isSymmetric, true);
  assert.ok(Math.abs(balancedAuto.max + balancedAuto.min) < 1e-9);
  assert.ok(balancedAuto.maxZoomFactor >= MACD_MIN_ZOOM_IN_HEADROOM);
  assert.ok(balancedAuto.maxZoomFactor <= MACD_MAX_ZOOM_FACTOR_CAP);

  const balancedBaseLayout = computeMacdPanelLayout(balancedAuto, null);
  const basePxPerUnit = balancedBaseLayout.plotHeight / (balancedBaseLayout.max - balancedBaseLayout.min);

  // Verify exact pixel magnification and zero clipping across 1.5x, 2.0x, and max zoom-in
  for (const targetZoom of [1.5, 2.0, balancedAuto.maxZoomFactor]) {
    const layout = computeMacdPanelLayout(balancedAuto, targetZoom);
    const pxPerUnit = layout.plotHeight / (layout.max - layout.min);
    assert.ok(
      Math.abs(pxPerUnit / basePxPerUnit - layout.zoomFactor) < 1e-9,
      'Pixels per MACD unit must equal exact zoomFactor * basePixelsPerUnit'
    );
    const allVals = balancedBars.flatMap((b) => [b.macd, b.macdSignal, b.macdHist]);
    const inBoundsRatio =
      allVals.filter((v) => v >= layout.min && v <= layout.max).length / allVals.length;
    assert.ok(
      inBoundsRatio >= 0.9,
      `Expected >=90% of balanced MACD values in bounds at ${layout.zoomFactor.toFixed(2)}x, got ${(inBoundsRatio * 100).toFixed(1)}%`
    );
  }

  // 2. Strongly positive-skewed uptrend -> adaptive asymmetry with zero strictly in [0.20, 0.80]
  const uptrendBars = Array.from({ length: 30 }, (_, i) => {
    const macd = 1.4 + Math.sin(i / 4) * 0.55;
    const macdSignal = 1.2 + Math.sin((i - 2) / 4) * 0.45;
    return { macd, macdSignal, macdHist: macd - macdSignal };
  });
  const uptrendAuto = computeAutoMacdRange(uptrendBars);
  assert.equal(uptrendAuto.isSymmetric, false);
  const upZeroRatio = uptrendAuto.max / (uptrendAuto.max - uptrendAuto.min);
  assert.ok(upZeroRatio >= 0.2 && upZeroRatio <= 0.8);

  const upMaxLayout = computeMacdPanelLayout(uptrendAuto, uptrendAuto.maxZoomFactor);
  const upMinLayout = computeMacdPanelLayout(uptrendAuto, uptrendAuto.minZoomFactor);
  // Zero baseline relative position stays identical across default, zoom-in, and zoom-out
  assert.ok(Math.abs(upZeroRatio - upMaxLayout.max / (upMaxLayout.max - upMaxLayout.min)) < 1e-9);
  assert.ok(Math.abs(upZeroRatio - upMinLayout.max / (upMinLayout.max - upMinLayout.min)) < 1e-9);
  const upVals = uptrendBars.flatMap((b) => [b.macd, b.macdSignal, b.macdHist]);
  const upInBounds = upVals.filter((v) => v >= upMaxLayout.min && v <= upMaxLayout.max).length / upVals.length;
  assert.ok(upInBounds >= 0.9, `Expected >=90% of uptrend MACD points in bounds at max zoom, got ${(upInBounds * 100).toFixed(1)}%`);

  // 3. Strongly negative downtrend -> adaptive asymmetry with zero strictly in [0.20, 0.80]
  const downtrendBars = Array.from({ length: 30 }, (_, i) => {
    const macd = -2.2 - Math.sin(i / 4) * 0.6;
    const macdSignal = -1.9 - Math.sin((i - 2) / 4) * 0.45;
    return { macd, macdSignal, macdHist: macd - macdSignal };
  });
  const downtrendAuto = computeAutoMacdRange(downtrendBars);
  assert.equal(downtrendAuto.isSymmetric, false);
  const downZeroRatio = downtrendAuto.max / (downtrendAuto.max - downtrendAuto.min);
  assert.ok(downZeroRatio >= 0.2 && downZeroRatio <= 0.8);
  const downMaxLayout = computeMacdPanelLayout(downtrendAuto, downtrendAuto.maxZoomFactor);
  const downVals = downtrendBars.flatMap((b) => [b.macd, b.macdSignal, b.macdHist]);
  const downInBounds =
    downVals.filter((v) => v >= downMaxLayout.min && v <= downMaxLayout.max).length / downVals.length;
  assert.ok(downInBounds >= 0.9);

  // 4. High-magnitude security (e.g. BTC weekly MACD +-1850) has no hardcoded ceiling
  const btcBars = Array.from({ length: 24 }, (_, i) => {
    const macd = Math.sin(i / 3) * 1850;
    const macdSignal = Math.sin((i - 2) / 3) * 1500;
    return { macd, macdSignal, macdHist: macd - macdSignal };
  });
  const btcAuto = computeAutoMacdRange(btcBars);
  assert.ok(btcAuto.max > 1850 && btcAuto.min < -1850);
  assert.equal(formatMacdAxisValue(btcAuto.max, btcAuto.max), Math.round(btcAuto.max).toString());

  // 5. Extreme outlier (>3x p90) does not crush ordinary MACD bars
  const outlierBars = [...balancedBars, { macd: 18.0, macdSignal: 4.5, macdHist: 13.5 }];
  const outlierAuto = computeAutoMacdRange(outlierBars);
  assert.ok(outlierAuto.max < 6.0, `Extreme spike must not expand auto range to 18+; got ${outlierAuto.max}`);
  const ordinaryVals = balancedBars.flatMap((b) => [b.macd, b.macdSignal, b.macdHist]);
  assert.ok(
    ordinaryVals.every((v) => v >= outlierAuto.min && v <= outlierAuto.max),
    'All ordinary bars remain cleanly visible when extreme outlier is capped'
  );

  // 6. Wheel/drag/keyboard direction, limits, non-finite safety, and axis label formatting
  const zoomedIn = computeScaledMacdZoom(1, wheelDeltaToZoomFactor(-100), balancedAuto);
  const zoomedOut = computeScaledMacdZoom(1, wheelDeltaToZoomFactor(100), balancedAuto);
  assert.ok(zoomedIn > 1);
  assert.ok(zoomedOut < 1);

  let cur = 1;
  for (let i = 0; i < 40; i++) cur = computeScaledMacdZoom(cur, 1.2, balancedAuto);
  assert.ok(Math.abs(cur - balancedAuto.maxZoomFactor) < 1e-9);

  for (let i = 0; i < 40; i++) cur = computeScaledMacdZoom(cur, 1 / 1.2, balancedAuto);
  assert.ok(Math.abs(cur - MACD_MIN_ZOOM_FACTOR) < 1e-9);

  assert.equal(
    computeScaledMacdZoom(1, dragDeltaToZoomFactor(-800), balancedAuto),
    balancedAuto.maxZoomFactor
  );
  assert.equal(
    computeScaledMacdZoom(1, dragDeltaToZoomFactor(800), balancedAuto),
    MACD_MIN_ZOOM_FACTOR
  );

  // computeMacdVisibleRange stays synchronized with computeMacdPanelLayout
  const vis = computeMacdVisibleRange(balancedAuto, 1.5);
  const lay = computeMacdPanelLayout(balancedAuto, 1.5);
  assert.equal(vis.min, lay.min);
  assert.equal(vis.max, lay.max);
  assert.equal(vis.zoomFactor, lay.zoomFactor);

  // Non-finite and empty inputs remain safe
  assert.equal(clampMacdZoomFactor(Number.NaN, balancedAuto), 1);
  assert.ok(Number.isFinite(computeScaledMacdZoom(Number.NaN, Number.NaN, balancedAuto)));
  const emptyAuto = computeAutoMacdRange([Number.NaN, Number.POSITIVE_INFINITY]);
  assert.ok(Number.isFinite(emptyAuto.min) && Number.isFinite(emptyAuto.max) && emptyAuto.max > 0);

  // Axis label formatting avoids redundant 0.00 and stays compact for large values
  assert.equal(formatMacdAxisValue(0, 0.05), '0');
  assert.equal(formatMacdAxisValue(0.85, 0.85), '0.85');
  assert.equal(formatMacdAxisValue(-0.045, 0.045), '-0.045');
  assert.equal(formatMacdAxisValue(0.0042, 0.0042), '0.0042');
  assert.equal(formatMacdAxisValue(-1850, 1850), '-1850');
});

test('ChartWidget MACD separates Y-axis label box from histogram/clip path (matching RSI 4px gap) and prevents vertical zoom clipping', () => {
  withStudiesStorage(['rsi', 'volume', 'macd'], () => {
    clearMarketHistoryCache();
    const macdBars: HistoryBar[] = buildBars(28).map((b, i) => {
      const macd = Math.sin(i / 3) * 0.8;
      const macdSignal = Math.sin((i - 2) / 3) * 0.65;
      const macdHist = macd - macdSignal;
      return {
        ...b,
        macd,
        macdSignal,
        macdHist,
      };
    });
    macdBars[macdBars.length - 1] = {
      ...macdBars[macdBars.length - 1],
      macd: -0.27,
      macdSignal: -0.16,
      macdHist: -0.11,
    };
    setCachedMarketHistory('AAPL', '1h', macdBars);

    const expectedAuto = computeAutoMacdRange(macdBars);
    const expectedMaxLayout = computeMacdPanelLayout(expectedAuto, 10);

    // 1. Default 1.00x MACD render
    const defaultHtml = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock(),
      })
    );

    // Header matches RSI typography (text-xs / text-[11px] semantic) with preserved colors
    const headerMatch = defaultHtml.match(/<div class="([^"]*)" data-macd-header="true">/);
    assert.ok(headerMatch, 'Expected MACD header container');
    assert.equal(headerMatch[1].includes('text-xs') || headerMatch[1].includes('text-[11px]'), true);
    assert.equal(headerMatch[1].includes('text-[8px]'), false);
    assert.equal(defaultHtml.includes('MACD (12,26,9)'), true);
    assert.equal(defaultHtml.includes('M: -0.27'), true);
    assert.equal(defaultHtml.includes('S: -0.16'), true);
    assert.equal(defaultHtml.includes('H: -0.11'), true);
    assert.equal(defaultHtml.includes('data-macd-yscale="true"'), false);

    // Container height = 104, clipPath strictly begins at x=74 (aligned with plot left, 20px clear of label box right edge 54)
    assert.equal(defaultHtml.includes('height="104" viewBox="0 0 600 104"'), true);
    const clipMatch = defaultHtml.match(
      /id="gp-macd-plot-clip"><rect[^>]*x="([0-9.-]+)"[^>]*y="([0-9.-]+)"[^>]*width="([0-9.-]+)"[^>]*height="([0-9.-]+)"/
    );
    assert.ok(clipMatch, 'Expected #gp-macd-plot-clip rect');
    const clipX = Number(clipMatch[1]);
    const clipTop = Number(clipMatch[2]);
    const clipBottom = clipTop + Number(clipMatch[4]);
    assert.equal(clipX, 66, 'MACD clipPath must start at x=66 (aligned with getPlotClipRect left bleed)');
    assert.equal(clipTop, 19);
    assert.equal(clipBottom, 95);

    // Label box matches RSI horizontal framing (x=2, y=10, width=52, right edge=54 -> 12px clear gap to clip x=66)
    const boxMatch = defaultHtml.match(
      /data-macd-yaxis-box="true"[^>]*x="([0-9.-]+)"[^>]*y="([0-9.-]+)"[^>]*width="([0-9.-]+)"[^>]*height="([0-9.-]+)"[^>]*rx="([0-9.-]+)"/
    );
    assert.ok(boxMatch, 'Expected MACD Y-axis backdrop box');
    const boxRight = Number(boxMatch[1]) + Number(boxMatch[3]);
    assert.equal(Number(boxMatch[1]), 2);
    assert.equal(Number(boxMatch[2]), 10);
    assert.equal(Number(boxMatch[3]), 52);
    assert.equal(Number(boxMatch[4]), 94);
    assert.equal(Number(boxMatch[5]), 2);
    assert.equal(clipX - boxRight, 12, 'Visible 12px separation gap between label box (x=54) and clip (x=66)');

    // First histogram bar centers at x=74 (left edge x = 74 - macdBarHalf = 70) and is cleanly clipped at x=66
    const firstHistMatch = defaultHtml.match(/data-macd-hist-bar="0"[^>]*x="([0-9.-]+)"[^>]*width="([0-9.-]+)"/);
    assert.ok(firstHistMatch, 'Expected first histogram bar');
    assert.ok(
      Number(firstHistMatch[1]) >= 66 - 0.001,
      `Histogram bar 0 left edge x=${firstHistMatch[1]} must be >= 66 (clipped inside plot area)`
    );

    // Zero baseline centered at y = 57 (22 + 70/2) for balanced dataset
    const zeroLineDefault = defaultHtml.match(/data-macd-zero-line="true"[^>]*x1="([0-9.-]+)"[^>]*y1="([0-9.-]+)"/);
    assert.ok(zeroLineDefault);
    assert.equal(Number(zeroLineDefault[1]), 74);
    assert.equal(Number(zeroLineDefault[2]), 57);

    // Y-axis ticks use fontSize="9.5", sit strictly inside box [10, 104], and match plotted coordinates
    const maxTick = defaultHtml.match(/data-macd-axis-tick="max"[^>]*y="([0-9.-]+)"[^>]*font-size="([0-9.]+)"[^>]*>([^<]+)</);
    const zeroTick = defaultHtml.match(/data-macd-axis-tick="zero"[^>]*y="([0-9.-]+)"[^>]*font-size="([0-9.]+)"[^>]*>([^<]+)</);
    const minTick = defaultHtml.match(/data-macd-axis-tick="min"[^>]*y="([0-9.-]+)"[^>]*font-size="([0-9.]+)"[^>]*>([^<]+)</);
    assert.ok(maxTick && zeroTick && minTick);
    assert.equal(maxTick[2], '9.5');
    assert.equal(zeroTick[2], '9.5');
    assert.equal(minTick[2], '9.5');
    assert.equal(zeroTick[3], '0');
    const maxTickY = Number(maxTick[1]);
    const zeroTickY = Number(zeroTick[1]);
    const minTickY = Number(minTick[1]);
    assert.ok(Number.isFinite(maxTickY) && Number.isFinite(zeroTickY) && Number.isFinite(minTickY));
    assert.ok(maxTickY >= 10 && maxTickY <= 104, `maxTickY=${maxTickY} must sit inside [10, 104]`);
    assert.ok(zeroTickY >= 10 && zeroTickY <= 104, `zeroTickY=${zeroTickY} must sit inside [10, 104]`);
    assert.ok(minTickY >= 10 && minTickY <= 104, `minTickY=${minTickY} must sit inside [10, 104]`);
    assert.ok(maxTickY < zeroTickY && zeroTickY < minTickY, `Expected maxTickY (${maxTickY}) < zeroTickY (${zeroTickY}) < minTickY (${minTickY})`);

    // All default MACD & Signal coordinates sit strictly inside x=[74, 568] and y=[22, 92]
    const defaultMacdPath = defaultHtml.match(/data-macd-line="true"[^>]*d="([^"]+)"/);
    const defaultSignalPath = defaultHtml.match(/data-macd-signal-line="true"[^>]*d="([^"]+)"/);
    assert.ok(defaultMacdPath && defaultSignalPath);
    const defaultPts = [
      ...extractSvgPathPoints(defaultMacdPath[1]),
      ...extractSvgPathPoints(defaultSignalPath[1]),
    ];
    assert.ok(defaultPts.every((p) => p.x >= 74 && p.x <= 568));
    assert.ok(defaultPts.every((p) => p.y >= 22 - 0.01 && p.y <= 92 + 0.01));

    // 2. Aggressive zoom-in (passing 10x) clamps to data-aware maxZoomFactor, expands panel & box height,
    //    preserves 4px horizontal separation, updates Y-axis ticks, and keeps >=90% (here 100%) inside plot
    const zoomedInHtml = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock(),
        initialCustomMacdZoom: 10,
      })
    );
    assert.equal(
      zoomedInHtml.includes(`data-macd-yscale="true">Y-SCALE: ${expectedAuto.maxZoomFactor.toFixed(2)}×</span>`),
      true
    );
    assert.equal(
      zoomedInHtml.includes(`height="${expectedMaxLayout.macdHeight}" viewBox="0 0 600 ${expectedMaxLayout.macdHeight}"`),
      true
    );
    const zoomedBoxMatch = zoomedInHtml.match(
      /data-macd-yaxis-box="true"[^>]*x="([0-9.-]+)"[^>]*y="([0-9.-]+)"[^>]*width="([0-9.-]+)"[^>]*height="([0-9.-]+)"/
    );
    assert.ok(zoomedBoxMatch);
    assert.equal(Number(zoomedBoxMatch[1]), 2);
    assert.equal(Number(zoomedBoxMatch[2]), 10);
    assert.equal(Number(zoomedBoxMatch[3]), 52);
    assert.equal(Number(zoomedBoxMatch[4]), expectedMaxLayout.plotHeight + 24);

    const zoomedClipMatch = zoomedInHtml.match(
      /id="gp-macd-plot-clip"><rect[^>]*x="([0-9.-]+)"[^>]*y="([0-9.-]+)"[^>]*width="([0-9.-]+)"[^>]*height="([0-9.-]+)"/
    );
    assert.ok(zoomedClipMatch);
    const zClipTop = Number(zoomedClipMatch[2]);
    const zClipBottom = zClipTop + Number(zoomedClipMatch[4]);
    assert.equal(Number(zoomedClipMatch[1]), 66);

    const zoomedMacdPath = zoomedInHtml.match(/data-macd-line="true"[^>]*d="([^"]+)"/);
    const zoomedSignalPath = zoomedInHtml.match(/data-macd-signal-line="true"[^>]*d="([^"]+)"/);
    assert.ok(zoomedMacdPath && zoomedSignalPath);
    const zoomedPts = [
      ...extractSvgPathPoints(zoomedMacdPath[1]),
      ...extractSvgPathPoints(zoomedSignalPath[1]),
    ];
    const inPlotRatio =
      zoomedPts.filter((p) => p.y >= MACD_PADDING_TOP - 0.01 && p.y <= MACD_PADDING_TOP + expectedMaxLayout.plotHeight + 0.01)
        .length / zoomedPts.length;
    assert.ok(
      inPlotRatio >= 0.9,
      `Expected >=90% of MACD/Signal points inside plotting region at max zoom-in, got ${(inPlotRatio * 100).toFixed(1)}%`
    );
    assert.ok(
      zoomedPts.every((p) => p.y >= zClipTop && p.y <= zClipBottom),
      'Balanced session at max zoom-in should have zero clipped MACD/Signal coordinates'
    );

    // 3. Extreme zoom-out clamps cleanly at 0.40x, keeps height=104, and keeps zero centered at y=57
    const zoomedOutHtml = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock(),
        initialCustomMacdZoom: 0.01,
      })
    );
    assert.equal(zoomedOutHtml.includes('data-macd-yscale="true">Y-SCALE: 0.40×</span>'), true);
    assert.equal(zoomedOutHtml.includes('height="104" viewBox="0 0 600 104"'), true);
    const zeroLineOut = zoomedOutHtml.match(/data-macd-zero-line="true"[^>]*y1="([0-9.-]+)"/);
    assert.ok(zeroLineOut && Number(zeroLineOut[1]) === 57);

    // 4. Asymmetric uptrend dataset keeps adaptive zero baseline clear and >=90% visible inside plot at max zoom-in
    const asymmetricBars: HistoryBar[] = buildBars(28).map((b, i) => {
      const macd = 1.6 + Math.sin(i / 4) * 0.45;
      const macdSignal = 1.4 + Math.sin((i - 2) / 4) * 0.35;
      return {
        ...b,
        macd,
        macdSignal,
        macdHist: macd - macdSignal,
      };
    });
    setCachedMarketHistory('MSFT', '1h', asymmetricBars);

    const asymAuto = computeAutoMacdRange(asymmetricBars);
    const asymLayout = computeMacdPanelLayout(asymAuto, 10);
    const asymZoomedHtml = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock({ symbol: 'MSFT', name: 'Microsoft Corp.' }),
        initialCustomMacdZoom: 10,
      })
    );
    const asymZero = asymZoomedHtml.match(/data-macd-zero-line="true"[^>]*y1="([0-9.-]+)"/);
    assert.ok(asymZero);
    const asymZeroRel = (Number(asymZero[1]) - MACD_PADDING_TOP) / asymLayout.plotHeight;
    assert.ok(asymZeroRel >= 0.2 && asymZeroRel <= 0.8);

    const asymMacdPath = asymZoomedHtml.match(/data-macd-line="true"[^>]*d="([^"]+)"/);
    const asymSignalPath = asymZoomedHtml.match(/data-macd-signal-line="true"[^>]*d="([^"]+)"/);
    assert.ok(asymMacdPath && asymSignalPath);
    const asymPts = [
      ...extractSvgPathPoints(asymMacdPath[1]),
      ...extractSvgPathPoints(asymSignalPath[1]),
    ];
    const asymInPlot =
      asymPts.filter(
        (p) => p.y >= MACD_PADDING_TOP - 0.01 && p.y <= MACD_PADDING_TOP + asymLayout.plotHeight + 0.01
      ).length / asymPts.length;
    assert.ok(
      asymInPlot >= 0.9,
      `Expected >=90% of asymmetric MACD/Signal points inside plot at max zoom-in, got ${(asymInPlot * 100).toFixed(1)}%`
    );
  });
});

test('ATR data-aware non-negative scaling and OBV cumulative scaling support zoom-in/out, prevent clipping, and handle diverse market ranges', () => {
  assert.equal(BASE_ATR_HEIGHT, BASE_MACD_HEIGHT);
  assert.equal(ATR_ADJ_HEIGHT, MACD_ADJ_HEIGHT);
  assert.equal(MAX_ATR_EXPANSION_PX, MAX_MACD_EXPANSION_PX);
  assert.equal(BASE_OBV_HEIGHT, BASE_MACD_HEIGHT);
  assert.equal(OBV_ADJ_HEIGHT, MACD_ADJ_HEIGHT);
  assert.equal(MAX_OBV_EXPANSION_PX, MAX_MACD_EXPANSION_PX);

  // 1. ATR well above zero (e.g. AAPL 1D ATR 4.10..4.90) fits tightly without flattening to 0
  const midAtrVals = Array.from({ length: 28 }, (_, i) => 4.5 + Math.sin(i / 3) * 0.38);
  const midAtrAuto = computeAutoAtrRange(midAtrVals);
  assert.ok(midAtrAuto.min > 3.5, `ATR range should not force 0 floor when trading at 4.1..4.9; got min=${midAtrAuto.min}`);
  assert.ok(midAtrVals.every((v) => v >= midAtrAuto.min && v <= midAtrAuto.max));

  const midAtrBase = computeAtrPanelLayout(midAtrAuto, null);
  const atrBasePxPerUnit = midAtrBase.plotHeight / (midAtrBase.max - midAtrBase.min);
  for (const z of [1.5, 2.0, midAtrAuto.maxZoomFactor, ATR_MIN_ZOOM_FACTOR]) {
    const layout = computeAtrPanelLayout(midAtrAuto, z);
    assert.ok(layout.min >= 0, 'ATR min must NEVER go negative');
    const pxPerUnit = layout.plotHeight / (layout.max - layout.min);
    assert.ok(Math.abs(pxPerUnit / atrBasePxPerUnit - layout.zoomFactor) < 1e-9);
    const inBounds = midAtrVals.filter((v) => v >= layout.min && v <= layout.max).length / midAtrVals.length;
    assert.ok(inBounds >= 0.9, `Expected >=90% ATR points visible at ${layout.zoomFactor.toFixed(2)}x, got ${(inBounds * 100).toFixed(1)}%`);
  }

  // 2. ATR near zero (e.g. 5m low-vol stock 0.04..0.14) clamps strictly at >= 0 even at max zoom-out (0.40x)
  const lowAtrVals = Array.from({ length: 24 }, (_, i) => 0.09 + Math.sin(i / 2.5) * 0.05);
  const lowAtrAuto = computeAutoAtrRange(lowAtrVals);
  assert.ok(lowAtrAuto.min >= 0);
  const lowAtrOut = computeAtrPanelLayout(lowAtrAuto, 0.01);
  assert.equal(lowAtrOut.zoomFactor, ATR_MIN_ZOOM_FACTOR);
  assert.equal(lowAtrOut.min, 0, 'Near-zero ATR zoomed out must clamp lower bound at 0, never negative');
  assert.ok(lowAtrVals.every((v) => v >= lowAtrOut.min && v <= lowAtrOut.max));

  // 3. Large high-price ATR (e.g. BTC 1D 1800..3100) and outlier ATR
  const btcAtrVals = Array.from({ length: 24 }, (_, i) => 2450 + Math.sin(i / 3) * 600);
  const btcAtrAuto = computeAutoAtrRange(btcAtrVals);
  assert.ok(btcAtrAuto.min >= 0 && btcAtrAuto.max > 3050);
  assert.equal(formatAtrAxisValue(2450, btcAtrAuto.max - btcAtrAuto.min), '2450');
  assert.equal(formatAtrAxisValue(0, 0.1), '0');
  assert.equal(formatAtrAxisValue(0.0045, 0.01), '0.0045');
  assert.equal(formatAtrAxisValue(0.185, 0.12), '0.185');

  const atrOutlierAuto = computeAutoAtrRange([...midAtrVals, 45.0]);
  assert.ok(atrOutlierAuto.max < 12.0, 'Single extreme ATR spike must not crush ordinary volatility');

  // 4. OBV strictly positive large cumulative range (45.2M..48.9M) preserves detail without forcing 0
  const posObvVals = Array.from({ length: 28 }, (_, i) => 47_000_000 + Math.sin(i / 3.5) * 1_800_000);
  const posObvAuto = computeAutoObvRange(posObvVals);
  assert.ok(posObvAuto.min > 40_000_000, `Positive OBV should stay near 45M..49M (got min=${posObvAuto.min})`);
  assert.ok(posObvVals.every((v) => v >= posObvAuto.min && v <= posObvAuto.max));

  const posObvBase = computeObvPanelLayout(posObvAuto, null);
  const obvBasePxPerUnit = posObvBase.plotHeight / (posObvBase.max - posObvBase.min);
  for (const z of [1.5, posObvAuto.maxZoomFactor, OBV_MIN_ZOOM_FACTOR]) {
    const layout = computeObvPanelLayout(posObvAuto, z);
    const pxPerUnit = layout.plotHeight / (layout.max - layout.min);
    assert.ok(Math.abs(pxPerUnit / obvBasePxPerUnit - layout.zoomFactor) < 1e-9);
    const inBounds = posObvVals.filter((v) => v >= layout.min && v <= layout.max).length / posObvVals.length;
    assert.ok(inBounds >= 0.9, `Expected >=90% OBV points visible at ${layout.zoomFactor.toFixed(2)}x`);
  }

  // 5. OBV strictly negative cumulative range (-120M..-95M) and zero-crossing range (-1.4M..+2.8M)
  const negObvVals = Array.from({ length: 24 }, (_, i) => -108_000_000 + Math.cos(i / 3) * 11_000_000);
  const negObvAuto = computeAutoObvRange(negObvVals);
  assert.ok(negObvAuto.max < -80_000_000 && negObvAuto.min < -118_000_000);
  assert.ok(negObvVals.every((v) => v >= negObvAuto.min && v <= negObvAuto.max));

  const crossObvVals = Array.from({ length: 24 }, (_, i) => 700_000 + Math.sin(i / 3) * 2_000_000);
  const crossObvAuto = computeAutoObvRange(crossObvVals);
  assert.ok(crossObvAuto.min < 0 && crossObvAuto.max > 0);

  // 6. Zoom controls direction/limits & span-aware OBV formatting
  assert.ok(computeScaledStudyZoom(1, wheelDeltaToZoomFactor(-100), midAtrAuto) > 1);
  assert.ok(computeScaledStudyZoom(1, wheelDeltaToZoomFactor(100), midAtrAuto) < 1);
  assert.equal(computeScaledStudyZoom(1, dragDeltaToZoomFactor(-800), midAtrAuto), midAtrAuto.maxZoomFactor);
  assert.equal(computeScaledStudyZoom(1, dragDeltaToZoomFactor(800), midAtrAuto), ATR_MIN_ZOOM_FACTOR);
  assert.equal(clampStudyZoomFactor(Number.NaN, posObvAuto), 1);
  assert.equal(formatObvAxisValue(45_480_000, 300_000), '45.48M');
  assert.equal(formatObvAxisValue(-12_400, 3_000), '-12.4K');
  assert.equal(formatObvAxisValue(0, 1000), '0');
});

test('Price scale zoom-in allows up to 4x, preserves >= $0 lower bound, and never collapses', () => {
  const autoMinPrice = 80;
  const autoMaxPrice = 120;
  const autoSpan = autoMaxPrice - autoMinPrice; // 40
  const limits = computePriceZoomLimits({
    candleLow: 85,
    candleHigh: 115,
    autoMinPrice,
    autoMaxPrice,
    plotHeightPx: 224,
  });

  // Max zoom-in is 4x -> minVisibleSpan = autoSpan / 4 = 10
  assert.equal(limits.minVisibleSpan, autoSpan / 4);

  // Repeatedly zoom in beyond 4x: span must cap at minVisibleSpan (4x) and never collapse
  let range = { min: autoMinPrice, max: autoMaxPrice };
  for (let i = 0; i < 40; i++) {
    range = computeScaledBoundedRange({
      baseMin: range.min,
      baseMax: range.max,
      factor: 1.25,
      minVisibleSpan: limits.minVisibleSpan,
      maxVisibleSpan: limits.maxVisibleSpan,
      anchorValue: 100,
      boundMin: 0,
    });
  }
  const finalSpan = range.max - range.min;
  assert.ok(Math.abs(finalSpan - limits.minVisibleSpan) < 1e-6, `Expected span ${limits.minVisibleSpan}, got ${finalSpan}`);
  assert.ok(finalSpan > 0, 'Visible price range must never collapse to zero');
  assert.ok(range.min >= 0, 'Lower price boundary must never go below $0');

  // Low-priced stock near $0 (e.g. MARA): lower bound stays >= $0, upper bound adjusts
  const lowLimits = computePriceZoomLimits({
    candleLow: 1.5,
    candleHigh: 8.5,
    autoMinPrice: 0,
    autoMaxPrice: 10,
    plotHeightPx: 224,
  });
  let lowRange = { min: 0, max: 10 };
  for (let i = 0; i < 20; i++) {
    lowRange = computeScaledBoundedRange({
      baseMin: lowRange.min,
      baseMax: lowRange.max,
      factor: 1.25,
      minVisibleSpan: lowLimits.minVisibleSpan,
      maxVisibleSpan: lowLimits.maxVisibleSpan,
      anchorValue: 2.0,
      boundMin: 0,
    });
  }
  assert.ok(lowRange.min >= 0, `Lower price boundary (${lowRange.min}) must be >= $0`);
  assert.ok(lowRange.max > lowRange.min, 'Upper price boundary must remain above lower boundary');
  assert.ok(Math.abs((lowRange.max - lowRange.min) - lowLimits.minVisibleSpan) < 1e-6);
});

test('ChartWidget ATR and OBV match MACD label box/typography/spacing, stay unclipped under zoom, and operate independently from each other and MACD', () => {
  withStudiesStorage(['rsi', 'volume', 'macd', 'atr', 'obv'], () => {
    clearMarketHistoryCache();
    const bars: HistoryBar[] = buildBars(28).map((b, i) => {
      const macd = Math.sin(i / 3) * 0.8;
      const macdSignal = Math.sin((i - 2) / 3) * 0.65;
      return {
        ...b,
        macd,
        macdSignal,
        macdHist: macd - macdSignal,
        atr: 0.25 + Math.sin(i / 3.5) * 0.12,
        obv: 46_500_000 + Math.sin(i / 4) * 1_400_000,
      };
    });
    setCachedMarketHistory('AAPL', '1h', bars);

    const expectedAtrAuto = computeAutoAtrRange(bars.map((b) => b.atr));
    const expectedAtrMaxLayout = computeAtrPanelLayout(expectedAtrAuto, 10);
    const expectedObvAuto = computeAutoObvRange(bars.map((b) => b.obv));
    const expectedObvMaxLayout = computeObvPanelLayout(expectedObvAuto, 10);

    // 1. Default render: ATR and OBV match MACD header typography, 9.5px ticks, 104px height, and 4px box-to-plot gap
    const defaultHtml = renderToStaticMarkup(React.createElement(ChartWidget, { stock: makeStock() }));

    // Headers match MACD (text-xs / text-[11px] semantic, no legacy text-[8px]), colors preserved, default hides Y-SCALE
    const atrHeader = defaultHtml.match(/<div class="([^"]*)" data-atr-header="true">/);
    const obvHeader = defaultHtml.match(/<div class="([^"]*)" data-obv-header="true">/);
    assert.ok(atrHeader && obvHeader);
    assert.equal(atrHeader[1].includes('text-xs') || atrHeader[1].includes('text-[11px]'), true);
    assert.equal(atrHeader[1].includes('text-[8px]'), false);
    assert.equal(obvHeader[1].includes('text-xs') || obvHeader[1].includes('text-[11px]'), true);
    assert.equal(obvHeader[1].includes('text-[8px]'), false);
    assert.equal(defaultHtml.includes('data-atr-yscale="true"'), false);
    assert.equal(defaultHtml.includes('data-obv-yscale="true"'), false);

    // Label boxes match MACD exactly: x=2, y=10, width=52, height=94, rx=2 -> 20px gap to clip x=74
    for (const prefix of ['atr', 'obv'] as const) {
      const box = defaultHtml.match(
        new RegExp(`data-${prefix}-yaxis-box="true"[^>]*x="([0-9.-]+)"[^>]*y="([0-9.-]+)"[^>]*width="([0-9.-]+)"[^>]*height="([0-9.-]+)"[^>]*rx="([0-9.-]+)"`)
      );
      const clip = defaultHtml.match(
        new RegExp(`id="gp-${prefix}-plot-clip"><rect[^>]*x="([0-9.-]+)"[^>]*y="([0-9.-]+)"[^>]*width="([0-9.-]+)"[^>]*height="([0-9.-]+)"`)
      );
      assert.ok(box && clip, `Expected ${prefix} label box and clipPath`);
      assert.equal(Number(box[1]), 2);
      assert.equal(Number(box[2]), 10);
      assert.equal(Number(box[3]), 52);
      assert.equal(Number(box[4]), 94);
      assert.equal(Number(box[5]), 2);
      assert.equal(Number(clip[1]), 66, `${prefix} clipPath must begin at x=66 (aligned with plot left x=74 - 8)`);
      assert.equal(Number(clip[2]), 19);
      assert.equal(Number(clip[4]), 76);

      // All 3 ticks use 9.5px font matching MACD
      for (const tickId of ['max', 'mid', 'min'] as const) {
        const tick = defaultHtml.match(
          new RegExp(`data-${prefix}-axis-tick="${tickId}"[^>]*y="([0-9.-]+)"[^>]*font-size="([0-9.]+)"[^>]*>([^<]+)<`)
        );
        assert.ok(tick, `Expected ${prefix} ${tickId} tick`);
        assert.equal(tick[2], '9.5');
      }
    }

    // Line colors preserved (#f59e0b ATR, #06b6d4 OBV) and all default coordinates inside [22, 92]
    assert.equal(defaultHtml.includes('data-atr-line="true"'), true);
    assert.equal(defaultHtml.includes('stroke="#f59e0b"'), true);
    assert.equal(defaultHtml.includes('data-obv-line="true"'), true);
    assert.equal(defaultHtml.includes('stroke="#06b6d4"'), true);
    const atrDefaultPath = defaultHtml.match(/data-atr-line="true"[^>]*d="([^"]+)"/);
    const obvDefaultPath = defaultHtml.match(/data-obv-line="true"[^>]*d="([^"]+)"/);
    assert.ok(atrDefaultPath && obvDefaultPath);
    assert.ok(extractSvgPathPoints(atrDefaultPath[1]).every((p) => p.x >= 74 && p.y >= 22 - 0.01 && p.y <= 92 + 0.01));
    assert.ok(extractSvgPathPoints(obvDefaultPath[1]).every((p) => p.x >= 74 && p.y >= 22 - 0.01 && p.y <= 92 + 0.01));
    // Strictly positive OBV (45M..48M) does NOT force a zero line
    assert.equal(defaultHtml.includes('data-obv-zero-line="true"'), false);

    // 2. Independence & max zoom-in on ATR ONLY: ATR zooms & expands without affecting OBV or MACD
    const atrZoomedHtml = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock(),
        initialCustomAtrZoom: 10,
      })
    );
    assert.equal(
      atrZoomedHtml.includes(`data-atr-yscale="true">Y-SCALE: ${expectedAtrAuto.maxZoomFactor.toFixed(2)}×</span>`),
      true
    );
    assert.equal(atrZoomedHtml.includes('data-obv-yscale="true"'), false, 'Zooming ATR must NOT zoom OBV');
    assert.equal(atrZoomedHtml.includes('data-macd-yscale="true"'), false, 'Zooming ATR must NOT zoom MACD');
    const atrZoomBox = atrZoomedHtml.match(/data-atr-yaxis-box="true"[^>]*height="([0-9.-]+)"/);
    const obvUnchangedBox = atrZoomedHtml.match(/data-obv-yaxis-box="true"[^>]*height="([0-9.-]+)"/);
    assert.ok(atrZoomBox && obvUnchangedBox);
    assert.equal(Number(atrZoomBox[1]), expectedAtrMaxLayout.plotHeight + 24);
    assert.equal(Number(obvUnchangedBox[1]), 94, 'OBV height must stay unchanged when only ATR is zoomed');

    const atrZoomPath = atrZoomedHtml.match(/data-atr-line="true"[^>]*d="([^"]+)"/);
    assert.ok(atrZoomPath);
    const atrZoomPts = extractSvgPathPoints(atrZoomPath[1]);
    const atrInPlot =
      atrZoomPts.filter(
        (p) => p.y >= ATR_PADDING_TOP - 0.01 && p.y <= ATR_PADDING_TOP + expectedAtrMaxLayout.plotHeight + 0.01
      ).length / atrZoomPts.length;
    assert.ok(atrInPlot >= 0.9, `Expected >=90% ATR points inside plot at max zoom-in, got ${(atrInPlot * 100).toFixed(1)}%`);

    // 3. ATR extreme zoom-out clamps at 0.40x and NEVER shows negative tick
    const atrZoomedOutHtml = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock(),
        initialCustomAtrZoom: 0.01,
      })
    );
    assert.equal(atrZoomedOutHtml.includes('data-atr-yscale="true">Y-SCALE: 0.40×</span>'), true);
    const atrOutMinTick = atrZoomedOutHtml.match(/data-atr-axis-tick="min"[^>]*>([^<]+)</);
    assert.ok(atrOutMinTick);
    assert.equal(atrOutMinTick[1].startsWith('-'), false, `ATR min tick must never be negative; got "${atrOutMinTick[1]}"`);

    // 4. OBV zoom-in independently on zero-crossing OBV (-1.4M..+2.8M) renders zero line and keeps >=90% unclipped
    const crossBars: HistoryBar[] = bars.map((b, i) => ({
      ...b,
      obv: 700_000 + Math.sin(i / 3.5) * 2_000_000,
    }));
    setCachedMarketHistory('NVDA', '1h', crossBars);
    const crossObvAuto = computeAutoObvRange(crossBars.map((b) => b.obv));
    const crossObvMaxLayout = computeObvPanelLayout(crossObvAuto, 10);

    const obvZoomedHtml = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: makeStock({ symbol: 'NVDA', name: 'NVIDIA Corp.' }),
        initialCustomObvZoom: 10,
      })
    );
    assert.equal(
      obvZoomedHtml.includes(`data-obv-yscale="true">Y-SCALE: ${crossObvAuto.maxZoomFactor.toFixed(2)}×</span>`),
      true
    );
    assert.equal(obvZoomedHtml.includes('data-atr-yscale="true"'), false, 'Zooming OBV must NOT zoom ATR');
    assert.equal(obvZoomedHtml.includes('data-macd-yscale="true"'), false, 'Zooming OBV must NOT zoom MACD');
    assert.equal(obvZoomedHtml.includes('data-obv-zero-line="true"'), true, 'Zero-crossing OBV should show zero reference line');

    const obvZoomPath = obvZoomedHtml.match(/data-obv-line="true"[^>]*d="([^"]+)"/);
    assert.ok(obvZoomPath);
    const obvZoomPts = extractSvgPathPoints(obvZoomPath[1]);
    const obvInPlot =
      obvZoomPts.filter(
        (p) => p.y >= OBV_PADDING_TOP - 0.01 && p.y <= OBV_PADDING_TOP + crossObvMaxLayout.plotHeight + 0.01
      ).length / obvZoomPts.length;
    assert.ok(obvInPlot >= 0.9, `Expected >=90% OBV points inside plot at max zoom-in, got ${(obvInPlot * 100).toFixed(1)}%`);

    // Confirm expectedObvMaxLayout is also consistent on strictly positive AAPL OBV
    assert.ok(expectedObvMaxLayout.min > 40_000_000);
  });
});


