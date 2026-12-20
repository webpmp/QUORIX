import { chromium } from 'playwright';

const url = process.argv.find((a) => a.startsWith('--url='))?.slice(6) || 'http://localhost:3000';
const PANEL_IDS = ['price', 'volume', 'rsi', 'macd', 'stoch', 'cci', 'adx', 'atr', 'obv', 'roc'];
const STATES: Array<{ name: string; tf: string; enable: string[]; expectedPanels: number }> = [
  { name: 'aapl-6m-vol-rsi-macd', tf: '6M', enable: ['MACD'], expectedPanels: 4 },
  { name: 'aapl-1w', tf: '1W', enable: [], expectedPanels: 4 },
  { name: 'all-studies', tf: '6M', enable: ['STOCH', 'CCI', 'ADX', 'ATR', 'OBV', 'ROC'], expectedPanels: 10 },
  { name: 'all-studies-1w', tf: '1W', enable: [], expectedPanels: 10 },
];

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const input = page.locator('input[type="text"], textarea, [data-testid="command-input"]').first();
  await input.waitFor({ state: 'visible', timeout: 15000 });
  await input.fill('GP AAPL');
  await input.press('Enter');
  await page.locator('[data-chart-panel="price"]').waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(300);

  let failed = false;

  for (const st of STATES) {
    if (st.enable.length > 0) {
      await page.getByRole('button', { name: /STUDIES/i }).click();
      await page.waitForTimeout(200);
      for (const label of st.enable) {
        const btn = page.getByRole('button', { name: new RegExp('^' + label, 'i') }).first();
        if (await btn.count()) await btn.click();
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }

    const tfBtn = page.locator(`button:has-text("${st.tf}")`).first();
    if (await tfBtn.count()) {
      await tfBtn.click();
      await page.waitForTimeout(300);
    }

    const rows = await page.evaluate((panelIds) => {
      const svgs = Array.from(document.querySelectorAll('svg')).filter(
        (svg) => svg.querySelectorAll('text[text-anchor="end"]').length > 0
      );
      return svgs.map((svg, idx) => {
        const panelId = panelIds[idx] ?? `panel-${idx}`;
        const texts = Array.from(svg.querySelectorAll('text[text-anchor="end"]'))
          .map((t) => {
            const r = t.getBoundingClientRect();
            return {
              txt: t.textContent?.trim() ?? '',
              y: Math.round(r.y),
              top: Math.round(r.top),
              bottom: Math.round(r.bottom),
            };
          })
          .sort((a, b) => a.top - b.top);
        let minGap: number | null = null;
        for (let k = 1; k < texts.length; k++) {
          const g = texts[k].top - texts[k - 1].bottom;
          if (minGap === null || g < minGap) minGap = g;
        }
        const labels = texts.map((t) => t.txt);
        const unique = new Set(labels).size === labels.length;
        return { panelId, labels, labelYs: texts.map((t) => t.y), minGap, unique };
      });
    }, PANEL_IDS);

    console.log(`STATE=${st.name} tf=${st.tf} panels=${rows.length} expected=${st.expectedPanels} ids=${rows.map((r) => r.panelId).join(',')}`);
    if (rows.length !== st.expectedPanels) failed = true;
    for (const r of rows) {
      console.log(JSON.stringify({ state: st.name, ...r }));
      if (!r.unique) failed = true;
      if (['volume', 'macd', 'cci', 'adx', 'atr', 'obv', 'roc'].includes(r.panelId) && r.minGap !== null && r.minGap < 5) {
        failed = true;
      }
      if (r.panelId === 'cci') {
        for (const req of ['+100', '0', '-100']) {
          if (!r.labels.includes(req)) {
            console.error(`CCI_GATE_FAIL: missing required label "${req}" in ${st.name} (got ${JSON.stringify(r.labels)})`);
            failed = true;
          }
        }
      }
    }
  }

  await browser.close();
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
