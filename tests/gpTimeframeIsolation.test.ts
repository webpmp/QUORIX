import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const chartWidgetPath = path.resolve(process.cwd(), 'src/components/ChartWidget.tsx');
const workspacePath = path.resolve(process.cwd(), 'src/components/Workspace.tsx');

const chartWidgetSrc = fs.readFileSync(chartWidgetPath, 'utf8');
const workspaceSrc = fs.readFileSync(workspacePath, 'utf8');

test('GP timeframe isolation: interval state remains local to ChartWidget', () => {
  assert.match(
    chartWidgetSrc,
    /const \[interval, setInterval\] = useState<IntervalType>/,
    'ChartWidget should keep interval state local'
  );
  assert.match(
    chartWidgetSrc,
    /onClick=\{\(\) => setInterval\(int\)\}/,
    'Timeframe buttons should update local interval state'
  );
  assert.doesNotMatch(
    workspaceSrc,
    /<ChartWidget[^>]*interval=/,
    'Workspace should not lift or control ChartWidget interval prop'
  );
  assert.match(
    workspaceSrc,
    /resetKey=\{selectedTicker\}/,
    'GP ErrorBoundary resetKey should be scoped to selectedTicker, not timeframe'
  );
});

test('GP timeframe isolation: onTickTimeChange is suppressed during timeframe transition and deduplicated', () => {
  assert.match(
    chartWidgetSrc,
    /const lastEmittedTickTimeRef = useRef<string>\(''\);/,
    'ChartWidget should track last emitted tick time'
  );
  assert.match(
    chartWidgetSrc,
    /if \(isTransitioningTimeframe\) return;/,
    'ChartWidget should not emit transient empty tick time to App/Workspace while switching timeframes'
  );
  assert.match(
    chartWidgetSrc,
    /if \(next === lastEmittedTickTimeRef\.current\) return;/,
    'ChartWidget should deduplicate identical tick time updates'
  );
});

test('GP timeframe isolation: retains previous same-symbol bars during fetch with chart-local loading indicator', () => {
  assert.match(
    chartWidgetSrc,
    /const hasSameSymbolRetained =[\s\S]*?historyState\.key\.startsWith\(`\$\{sym\}:`\)[\s\S]*?historyState\.key !== currentKey;/,
    'Should only retain previous bars for the same symbol when switching timeframes'
  );
  assert.match(
    chartWidgetSrc,
    /const isTransitioningTimeframe =[\s\S]*?!hasCurrentHistory[\s\S]*?!cachedEntry\?\.bars\?\.length[\s\S]*?resolvedEmptyKey !== currentKey[\s\S]*?hasSameSymbolRetained;/,
    'Should compute isTransitioningTimeframe cleanly'
  );
  assert.match(
    chartWidgetSrc,
    /aria-busy=\{isTransitioningTimeframe \|\| undefined\}/,
    'Chart container should expose aria-busy while transitioning timeframes'
  );
  assert.match(
    chartWidgetSrc,
    /data-testid="chart-timeframe-loading"/,
    'Chart header should render a chart-local loading indicator during timeframe transitions'
  );
});

test('GP timeframe isolation: data quality badges are scoped to the active history key', () => {
  assert.match(
    chartWidgetSrc,
    /historyState\?\.key === currentKey && historyState\?\.dataQuality === 'incomplete'/,
    'INCOMPLETE badge must only reflect the active timeframe key'
  );
  assert.match(
    chartWidgetSrc,
    /historyState\?\.key === currentKey && historyState\?\.dataQuality === 'stale'/,
    'STALE badge must only reflect the active timeframe key'
  );
});

test('GP timeframe isolation: preserves caching, AbortController cancellation, and stale-response guard', () => {
  assert.match(chartWidgetSrc, /getCachedMarketHistory\(sym, activeInt\)/);
  assert.match(chartWidgetSrc, /setCachedMarketHistory\(/);
  assert.match(chartWidgetSrc, /const controller = new AbortController\(\);/);
  assert.match(chartWidgetSrc, /controller\.abort\(\);/);
  assert.match(chartWidgetSrc, /let cancelled = false;/);
  assert.match(chartWidgetSrc, /if \(!cancelled\)/);
});
