import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const chartWidgetSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/ChartWidget.tsx'),
  'utf8'
);
const workspaceSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/Workspace.tsx'),
  'utf8'
);

test('ChartWidget renders PRICE HISTORY no-ticker empty state with clickable GP GOOG button', () => {
  assert.ok(chartWidgetSrc.includes("!stock?.symbol?.trim()"));
  assert.ok(chartWidgetSrc.includes('NO TICKER SELECTED'));
  assert.ok(chartWidgetSrc.includes('Enter a ticker symbol to view its price history.'));
  assert.ok(chartWidgetSrc.includes("onExecuteCommand?.('GP GOOG')"));
  assert.ok(chartWidgetSrc.includes('pointer-events-auto'));
  assert.ok(chartWidgetSrc.includes('text-sm font-bold'));
  assert.ok(workspaceSrc.includes('onExecuteCommand={onExecuteCommand}'));
});

test('Workspace renders shorter HEADLINES no-ticker empty state without GP GOOG and preserves NO RECENT HEADLINES', () => {
  assert.ok(workspaceSrc.includes("!selectedTicker?.trim()"));
  assert.ok(workspaceSrc.includes('Select a ticker to view headlines.'));
  assert.ok(workspaceSrc.includes('NO RECENT HEADLINES'));

  const headlinesEmptyIdx = workspaceSrc.indexOf('!selectedTicker?.trim()');
  const headlinesNoRecentIdx = workspaceSrc.indexOf('NO RECENT HEADLINES', headlinesEmptyIdx);
  const headlinesEmptyBlock = workspaceSrc.slice(headlinesEmptyIdx, headlinesNoRecentIdx);
  assert.ok(!headlinesEmptyBlock.includes('GP GOOG'), 'HEADLINES empty state must not repeat GP GOOG');
});
