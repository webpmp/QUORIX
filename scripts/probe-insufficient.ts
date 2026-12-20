import { chromium, type Page } from 'playwright';

const BASE_URL = 'http://localhost:3000/';
const STUDIES = ['MACD', 'STOCH', 'CCI', 'ADX', 'ATR', 'OBV', 'ROC'];
const EXPECTED_PANELS = ['price', 'volume', 'rsi', 'macd', 'stoch', 'cci', 'adx', 'atr', 'obv', 'roc'];
const SUB_PANELS = ['volume', 'rsi', 'macd', 'stoch', 'cci', 'adx', 'atr', 'obv', 'roc'];

const BAR_COUNTS = [3, 8, 20];

const REQUIRED_BARS: Record<string, string> = {
  volume: '1 (raw volume)',
  rsi: '15 (period 14 + 1 delta)',
  macd: '35 (EMA26 + signal 9)',
  stoch: '16 (14 %K + 3 %D)',
  cci: '20 (period 20)',
  adx: '28 (14 TR/DM + 14 DX)',
  atr: '15 (period 14 + 1 prev close)',
  obv: '2 (cumulative from bar 1)',
  roc: '13 (period 12 + 1)',
};

async function enableStudies(page: Page) {
  await page.getByRole('button', { name: /STUDIES/i }).click();
  await page.waitForTimeout(300);
  for (const name of STUDIES) {
    const el = page.locator('button', { hasText: name }).first();
    if (await el.isVisible().catch(() => false)) {
      await el.click().catch(() => {});
      await page.waitForTimeout(100);
    }
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
}

async function probeForN(n: number) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => pageErrors.push(e.message));

  // Order: navigate with ?forceState=all-studies-insufficient&bars=N first, then open GP AAPL, then enable all 7 studies
  const url = `${BASE_URL}?forceState=all-studies-insufficient&bars=${n}`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const input = page.locator('input').first();
  if (await input.isVisible().catch(() => false)) {
    await input.fill('GP AAPL');
    await input.press('Enter');
    await page.waitForTimeout(2000);
  }
  await enableStudies(page);
  await page.waitForTimeout(400);

  const report: any = await page.evaluate(`(() => {
    const panels = Array.from(document.querySelectorAll('[data-chart-panel]'));
    const panelIds = panels.map(el => el.getAttribute('data-chart-panel'));
    const details = {};
    for (const el of panels) {
      const id = el.getAttribute('data-chart-panel');
      const paths = Array.from(el.querySelectorAll('path'));
      const rects = Array.from(el.querySelectorAll('rect'));
      const texts = Array.from(el.querySelectorAll('text')).map(t => (t.textContent || '').trim()).filter(Boolean);
      let nanCount = 0;
      let infCount = 0;
      const dataPaths = [];
      for (const p of paths) {
        const d = p.getAttribute('d') || '';
        if (d.includes('NaN')) nanCount++;
        if (d.includes('Infinity')) infCount++;
        const stroke = (p.getAttribute('stroke') || '').toLowerCase().trim();
        const dash = p.getAttribute('stroke-dasharray');
        const isGridOrFrame = !stroke || stroke === 'none' || Boolean(dash) ||
          stroke.includes('#27272a') || stroke.includes('#1f2937') || stroke.includes('#333') ||
          stroke.includes('#3f3f46') || stroke.includes('#52525b') || stroke.includes('#18181b') ||
          stroke.includes('rgba(');
        if (!isGridOrFrame) {
          const pts = (d.match(/[ML]\s*[-\d.]+/gi) || []).length;
          if (pts > 0) dataPaths.push({ stroke, pts });
        }
      }
      const maxPts = dataPaths.reduce((acc, dp) => Math.max(acc, dp.pts), 0);
      const verdict = dataPaths.length === 0
        ? 'no data line'
        : maxPts === 1
          ? 'single point'
          : maxPts < 10
            ? 'partial line (' + maxPts + ' points)'
            : 'full line';
      details[id] = {
        pathCount: paths.length,
        rectCount: rects.length,
        nanCount,
        infCount,
        dataPaths,
        verdict,
        axisLabels: texts.slice(0, 8),
        textSnippet: (el.textContent || '').trim().slice(0, 100),
      };
    }
    return { panelIds, details };
  })()`);

  await browser.close();
  return { url, consoleErrors, pageErrors, ...report };
}

async function main() {
  for (const n of BAR_COUNTS) {
    const r = await probeForN(n);
    const missing = EXPECTED_PANELS.filter((id) => !r.panelIds.includes(id));
    console.log(`=== N=${n} (${r.url}) ===`);
    console.log(`panels (${r.panelIds.length}): ${JSON.stringify(r.panelIds)} | missing: ${JSON.stringify(missing)}`);
    console.log(`consoleErrors=${r.consoleErrors.length} pageErrors=${r.pageErrors.length}`);
    for (const id of SUB_PANELS) {
      const d = r.details[id];
      if (!d) {
        console.log(`  [${id}] MISSING (required=${REQUIRED_BARS[id]})`);
        continue;
      }
      console.log(
        `  [${id}] avail=${n} dataPaths=${d.dataPaths.length} pts=${JSON.stringify(d.dataPaths.map((x: any) => x.pts))} verdict="${d.verdict}" NaN=${d.nanCount} labels=${JSON.stringify(d.axisLabels)}`
      );
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
