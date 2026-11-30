import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateBarsIntoInterval,
  filterPreSplitBars,
  filterClosedDetectionBars,
  mapDetectionBarToDisplayIndex,
  type DetectionBar,
  type DisplayBar,
} from '../src/utils/detectionSeries';

test('Stage 0: aggregateBarsIntoInterval aggregates contiguous sub-period bars into accurate OHLCV buckets', () => {
  // 4 consecutive 15-minute bars aggregating into one 1-hour bar (bucket 3600)
  const baseTs = 1700000000; // divisible by 3600: 1700000000 - (1700000000 % 3600) = 1700000000
  const bucket0 = Math.floor(baseTs / 3600) * 3600;

  const rawBars: DetectionBar[] = [
    {
      date: '10:00',
      timestamp: bucket0 + 0,
      open: 100.0,
      high: 102.5,
      low: 99.5,
      close: 101.0,
      volume: 1500,
    },
    {
      date: '10:15',
      timestamp: bucket0 + 900,
      open: 101.0,
      high: 104.0,
      low: 100.8,
      close: 103.5,
      volume: 2000,
    },
    {
      date: '10:30',
      timestamp: bucket0 + 1800,
      open: 103.5,
      high: 103.8,
      low: 98.0,
      close: 99.0,
      volume: 2500,
    },
    {
      date: '10:45',
      timestamp: bucket0 + 2700,
      open: 99.0,
      high: 101.2,
      low: 98.5,
      close: 100.5,
      volume: 1800,
    },
  ];

  const aggregated = aggregateBarsIntoInterval(rawBars, 3600);
  assert.equal(aggregated.length, 1);
  const bar = aggregated[0];
  assert.equal(bar.timestamp, bucket0);
  assert.equal(bar.open, 100.0, 'open must be first bar open');
  assert.equal(bar.high, 104.0, 'high must be bucket peak high');
  assert.equal(bar.low, 98.0, 'low must be bucket trough low');
  assert.equal(bar.close, 100.5, 'close must be last bar close');
  assert.equal(bar.volume, 1500 + 2000 + 2500 + 1800, 'volume must be bucket sum');
});

test('Stage 0: filterPreSplitBars drops bars occurring prior to the most recent stock split', () => {
  const bars: DetectionBar[] = [
    { date: 'Day 1', timestamp: 1000, open: 50, high: 55, low: 49, close: 52, volume: 100 },
    { date: 'Day 2', timestamp: 2000, open: 52, high: 56, low: 51, close: 54, volume: 120 },
    { date: 'Day 3', timestamp: 3000, open: 110, high: 115, low: 108, close: 112, volume: 200 }, // Split occurred here
    { date: 'Day 4', timestamp: 4000, open: 112, high: 118, low: 110, close: 116, volume: 210 },
  ];

  const splits = [{ date: 3000 }];
  const filtered = filterPreSplitBars(bars, splits);

  assert.equal(filtered.length, 2);
  assert.equal(filtered[0].timestamp, 3000);
  assert.equal(filtered[1].timestamp, 4000);

  // If no splits exist, all bars are retained
  assert.equal(filterPreSplitBars(bars, []).length, 4);
});

test('Stage 0: filterClosedDetectionBars excludes closing snapshot markers and incomplete forming bar', () => {
  const bars: DetectionBar[] = [
    { date: '14:00', timestamp: 1000, open: 100, high: 102, low: 99, close: 101, volume: 500 },
    { date: '15:00', timestamp: 2000, open: 101, high: 103, low: 100, close: 102, volume: 600 },
    // Closing snapshot bar (flat price, zero volume)
    {
      date: '16:00',
      timestamp: 3000,
      open: 102,
      high: 102,
      low: 102,
      close: 102,
      volume: 0,
      isMarketCloseSnapshot: true,
    },
    // Still-forming final bar during active market session
    { date: '16:01', timestamp: 4000, open: 102, high: 104, low: 101, close: 103, volume: 150 },
  ];

  // Active market session: regularMarketTime is 4000 (currently forming bar 4000)
  const metaActive = {
    regularMarketTime: 4000,
    currentTradingPeriod: {
      regular: {
        start: 1000,
        end: 5000,
      },
    },
  };

  const filtered = filterClosedDetectionBars(bars, metaActive, '1h');
  // Snapshot (3000) and forming bar (4000) should be dropped
  assert.equal(filtered.length, 2);
  assert.equal(filtered[0].timestamp, 1000);
  assert.equal(filtered[1].timestamp, 2000);
});

test('Stage 0: mapDetectionBarToDisplayIndex maps exact timestamps and respects exactMatchOnly', () => {
  const displayBars: DisplayBar[] = [
    { date: '10:00', timestamp: 1000, open: 10, high: 12, low: 9, close: 11, volume: 100 },
    { date: '11:00', timestamp: 2000, open: 11, high: 13, low: 10, close: 12, volume: 100 },
    { date: '12:00', timestamp: 3000, open: 12, high: 14, low: 11, close: 13, volume: 100 },
  ];

  // 1. Exact match with exactMatchOnly=true
  assert.equal(mapDetectionBarToDisplayIndex(2000, displayBars, '1h', true), 1);

  // 2. Non-exact match returns null when exactMatchOnly=true
  assert.equal(mapDetectionBarToDisplayIndex(2100, displayBars, '1h', true), null);

  // 3. Nearest snap within tolerance when exactMatchOnly=false (diff 100s with tolerance 2700s for 1h)
  assert.equal(mapDetectionBarToDisplayIndex(2100, displayBars, '1h', false), 1);
  assert.equal(mapDetectionBarToDisplayIndex(2900, displayBars, '1h', false), 2);

  // 4. Out of range / beyond tolerance
  assert.equal(mapDetectionBarToDisplayIndex(99999, displayBars, '1h', false), null);
});

test('Multi-candle completeness: multi-bar pattern is dropped if any constituent candle is sampled out or not consecutive', () => {
  // Simulate detection series with 4 bars
  const detectionBars: DetectionBar[] = [
    { date: 'T100', timestamp: 100, open: 10, high: 12, low: 9, close: 11, volume: 100, isMarketCloseSnapshot: false },
    { date: 'T200', timestamp: 200, open: 11, high: 13, low: 10, close: 12, volume: 100, isMarketCloseSnapshot: false },
    { date: 'T300', timestamp: 300, open: 12, high: 14, low: 11, close: 13, volume: 100, isMarketCloseSnapshot: false },
    { date: 'T400', timestamp: 400, open: 13, high: 15, low: 12, close: 14, volume: 100, isMarketCloseSnapshot: false },
  ];

  // Helper matching the mapping logic in ChartWidget
  function mapPatternCompleteness(
    pat: { startIndex: number; endIndex: number },
    displayBars: DisplayBar[]
  ): { displayStartIndex: number; displayEndIndex: number } | null {
    const patternLength = pat.endIndex - pat.startIndex + 1;
    let displayStartIndex: number | null = null;
    let displayEndIndex: number | null = null;
    let isComplete = true;

    if (patternLength === 1) {
      const bar = detectionBars[pat.endIndex];
      if (!bar) return null;
      displayEndIndex = mapDetectionBarToDisplayIndex(bar.timestamp, displayBars, '1h', true);
      displayStartIndex = displayEndIndex;
      if (displayEndIndex === null) isComplete = false;
    } else {
      const firstBar = detectionBars[pat.startIndex];
      if (!firstBar) return null;
      displayStartIndex = mapDetectionBarToDisplayIndex(firstBar.timestamp, displayBars, '1h', true);
      if (displayStartIndex === null) {
        isComplete = false;
      } else {
        for (let k = 1; k < patternLength; k++) {
          const bar = detectionBars[pat.startIndex + k];
          if (!bar) {
            isComplete = false;
            break;
          }
          const expectedIdx = displayStartIndex + k;
          const mappedIdx = mapDetectionBarToDisplayIndex(bar.timestamp, displayBars, '1h', true);
          if (mappedIdx === null || mappedIdx !== expectedIdx) {
            isComplete = false;
            break;
          }
        }
        if (isComplete) {
          displayEndIndex = displayStartIndex + patternLength - 1;
        }
      }
    }

    if (isComplete && displayStartIndex !== null && displayEndIndex !== null) {
      return { displayStartIndex, displayEndIndex };
    }
    return null;
  }

  // 3-bar pattern: indices 0..2 (timestamps 100, 200, 300)
  const threeBarPat = { startIndex: 0, endIndex: 2 };

  // Case 1: Complete and consecutive in display
  const completeDisplay: DisplayBar[] = [
    { date: 'T100', timestamp: 100, open: 10, high: 12, low: 9, close: 11, volume: 100 },
    { date: 'T200', timestamp: 200, open: 11, high: 13, low: 10, close: 12, volume: 100 },
    { date: 'T300', timestamp: 300, open: 12, high: 14, low: 11, close: 13, volume: 100 },
  ];
  const res1 = mapPatternCompleteness(threeBarPat, completeDisplay);
  assert.deepEqual(res1, { displayStartIndex: 0, displayEndIndex: 2 });

  // Case 2: Middle candle (timestamp 200) was sampled out -> dropped completely!
  const sampledDisplay: DisplayBar[] = [
    { date: 'T100', timestamp: 100, open: 10, high: 12, low: 9, close: 11, volume: 100 },
    { date: 'T300', timestamp: 300, open: 12, high: 14, low: 11, close: 13, volume: 100 },
  ];
  const res2 = mapPatternCompleteness(threeBarPat, sampledDisplay);
  assert.equal(res2, null, 'Pattern must be dropped when middle candle is sampled out');

  // Case 3: First candle is outside visible window -> dropped
  const outsideDisplay: DisplayBar[] = [
    { date: 'T200', timestamp: 200, open: 11, high: 13, low: 10, close: 12, volume: 100 },
    { date: 'T300', timestamp: 300, open: 12, high: 14, low: 11, close: 13, volume: 100 },
  ];
  const res3 = mapPatternCompleteness(threeBarPat, outsideDisplay);
  assert.equal(res3, null, 'Pattern must be dropped when first candle is outside display window');

  // Case 4: Non-consecutive in display (intervening bar) -> dropped
  const disjointDisplay: DisplayBar[] = [
    { date: 'T100', timestamp: 100, open: 10, high: 12, low: 9, close: 11, volume: 100 },
    { date: 'T150', timestamp: 150, open: 10.5, high: 12.5, low: 9.5, close: 11.5, volume: 100 },
    { date: 'T200', timestamp: 200, open: 11, high: 13, low: 10, close: 12, volume: 100 },
    { date: 'T300', timestamp: 300, open: 12, high: 14, low: 11, close: 13, volume: 100 },
  ];
  const res4 = mapPatternCompleteness(threeBarPat, disjointDisplay);
  assert.equal(res4, null, 'Pattern must be dropped when candles are not consecutive in displayed history');
});
