import test from 'node:test';
import assert from 'node:assert/strict';
import type { QuorixTvAsset } from '../src/server/quorixTvAssetService';

function makeAsset(symbol: string, name: string): QuorixTvAsset {
  return {
    symbol,
    name,
    category: 'STOCK',
    relevance: 'PRIMARY',
    price: 100,
    change: 1.5,
    changePercent: 1.52,
    sparkline: [98, 99, 100],
  };
}

function mergeAssetsIncremental(
  prev: QuorixTvAsset[],
  incoming: QuorixTvAsset[],
): QuorixTvAsset[] {
  const map = new Map<string, QuorixTvAsset>();
  for (const a of prev) map.set(a.symbol, a);
  for (const a of incoming) {
    if (!map.has(a.symbol)) map.set(a.symbol, a);
  }
  return Array.from(map.values());
}

test('incremental asset merge preserves existing tickers, order, and prevents duplicates', () => {
  const qcom = makeAsset('QCOM', 'Qualcomm');
  const vz = makeAsset('VZ', 'Verizon');
  const spcx = makeAsset('SPCX', 'SpaceX ETF');

  // 1. First detection: QCOM
  const step1 = mergeAssetsIncremental([], [qcom]);
  assert.deepEqual(step1.map((a) => a.symbol), ['QCOM']);

  // 2. Second detection: adds VZ while retaining QCOM
  const step2 = mergeAssetsIncremental(step1, [vz]);
  assert.deepEqual(step2.map((a) => a.symbol), ['QCOM', 'VZ']);
  assert.strictEqual(step2[0], qcom);

  // 3. Third detection: adds SPCX while retaining QCOM and VZ
  const step3 = mergeAssetsIncremental(step2, [spcx]);
  assert.deepEqual(step3.map((a) => a.symbol), ['QCOM', 'VZ', 'SPCX']);
  assert.strictEqual(step3[0], qcom);
  assert.strictEqual(step3[1], vz);

  // 4. Repeated detection of existing ticker does not create duplicates
  const step4 = mergeAssetsIncremental(step3, [makeAsset('VZ', 'Verizon Duplicate')]);
  assert.deepEqual(step4.map((a) => a.symbol), ['QCOM', 'VZ', 'SPCX']);
  assert.strictEqual(step4[1], vz);
});
