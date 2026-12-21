import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const hiloPath = path.resolve(process.cwd(), 'src/components/HiloScreen.tsx');
const source = fs.readFileSync(hiloPath, 'utf8');

const overviewStart = source.lastIndexOf("activeTab === 'overview' ?");
const overviewEnd = source.indexOf("activeTab === 'trending' ?", overviewStart);
assert.ok(overviewStart > 0 && overviewEnd > overviewStart, 'Overview section must exist');
const overview = source.slice(overviewStart, overviewEnd);

test('Overview contains the three redesigned cards', () => {
  assert.match(overview, /INTRADAY VS CLOSING/);
  assert.match(overview, /3M CLOSING NET NEW HIGHS/);
  assert.match(overview, /APPROACHING 52-WEEK \(WITHIN 3%\)/);
});

test('Overview uses shared bar scale with divide-by-zero guards and neutral colors', () => {
  assert.match(overview, /const maxCount = Math\.max\(\s*summary\.intraday\.newHighs,\s*summary\.intraday\.newLows,\s*summary\.closing\.newHighs,\s*summary\.closing\.newLows\s*\)/);
  assert.match(overview, /maxCount > 0 \? \(count \/ maxCount\) \* 100 : 0/);
  assert.match(overview, /total > 0 \? \(summary\.approachingHighCount \/ total\) \* 100 : 0/);
  assert.match(overview, /total > 0 \? \(summary\.approachingLowCount \/ total\) \* 100 : 0/);
  assert.match(overview, /bg-\[#38bdf8\]/);
  assert.match(overview, /bg-zinc-500/);
  assert.doesNotMatch(overview, /bg-\[#00ff00\]/);
  assert.doesNotMatch(overview, /bg-\[#ff4444\]/);
  assert.doesNotMatch(overview, /text-\[#00ff00\]/);
  assert.doesNotMatch(overview, /text-\[#ff4444\]/);
});

test('Overview reuses HiloTrendChart in bare mode with single title and no nested bordered containers', () => {
  assert.match(overview, /<HiloTrendChart/);
  assert.match(overview, /alwaysShowZeroLine/);
  assert.match(overview, /height=\{180\}/);
  assert.match(overview, /\bbare\b/);
  assert.match(
    overview,
    /Closing net new highs per trading session over the last three months\. Below zero means more new lows than new highs\./
  );
  assert.match(overview, /No 3-month closing net history available\./);
  assert.doesNotMatch(overview, /bg-black border border-\[#2e2e2e\] rounded p-3/);

  const chartSource = fs.readFileSync(path.resolve(process.cwd(), 'src/components/HiloTrendChart.tsx'), 'utf8');
  assert.match(chartSource, /bare = false/);
  assert.match(chartSource, /if \(bare\) \{[\s\S]*?\{hoverReadout\}[\s\S]*?\{svg\}/);
  assert.match(chartSource, /\{hoverReadout \?\?/);
});

test('Overview reuses Trending tab 3M history fetch and state', () => {
  assert.match(source, /const targetPeriod = activeTab === 'overview' \? '3M' : activeTab === 'trending' \? period : null;/);
  assert.match(source, /if \(activeTab === 'overview' && historyData\?\.period === '3M'\) return;/);
});

test('Overview animates bars with anr-grow and line with animateOnMount, respecting reduced motion', () => {
  assert.match(overview, /bg-\[#38bdf8\] anr-grow/);
  assert.match(overview, /bg-zinc-500 anr-grow/);
  assert.match(overview, /--anr-delay/);
  assert.match(overview, /animateOnMount/);

  // Only Overview uses animateOnMount; Trending and Sectors do not
  const allMatches = source.match(/\banimateOnMount\b/g) ?? [];
  assert.equal(allMatches.length, 1);

  const chartSource = fs.readFileSync(path.resolve(process.cwd(), 'src/components/HiloTrendChart.tsx'), 'utf8');
  assert.match(chartSource, /animateOnMount = false/);
  assert.match(chartSource, /hilo-line-draw/);

  const cssSource = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
  assert.match(cssSource, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.anr-grow,[\s\S]*?\.hilo-line-draw[\s\S]*?animation: none;/);
});
