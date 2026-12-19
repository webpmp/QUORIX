import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright';
import { comparePngBuffers } from './lib/pixelDiff';

function parseArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

interface StateSpec {
  id: string;
  expectedPanels: number;
  isHover?: boolean;
  setup: (page: Page) => Promise<void>;
}

const STATES: StateSpec[] = [
  {
    id: 'aapl-6m-vol-rsi-macd',
    expectedPanels: 4,
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(1000);
      await page.getByRole('button', { name: /STUDIES/i }).click();
      await page.waitForTimeout(300);
      await page.locator('button', { hasText: 'MACD' }).first().click();
      await page.waitForTimeout(200);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(800);
    },
  },
  {
    id: 'aapl-1w',
    expectedPanels: 4,
    setup: async (page) => {
      await page.getByRole('button', { name: '1W', exact: true }).click();
      await page.waitForTimeout(1000);
    },
  },
  {
    id: 'aapl-6m-patterns',
    expectedPanels: 4,
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(1000);
      await page.getByRole('button', { name: /STUDIES/i }).click();
      await page.waitForTimeout(300);
      await page.getByText('PATTERNS', { exact: true }).first().click();
      await page.waitForTimeout(200);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(800);
    },
  },
  {
    id: 'aapl-6m-line',
    expectedPanels: 4,
    setup: async (page) => {
      await page.getByRole('button', { name: 'LINE', exact: true }).click();
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'aapl-6m-area',
    expectedPanels: 4,
    setup: async (page) => {
      await page.getByRole('button', { name: 'AREA', exact: true }).click();
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'aapl-1y',
    expectedPanels: 4,
    setup: async (page) => {
      await page.getByRole('button', { name: 'CANDLES', exact: true }).click();
      await page.getByRole('button', { name: '1Y', exact: true }).click();
      await page.waitForTimeout(1000);
    },
  },
  {
    id: 'all-studies',
    expectedPanels: 10,
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(800);
      await page.getByRole('button', { name: /STUDIES/i }).click();
      await page.waitForTimeout(300);
      const studyNames = ['9EMA', '20EMA', '50SMA', 'VWAP', 'BB', 'PSAR', 'PATTERNS', 'MACD', 'STOCH', 'ATR', 'OBV', 'CCI', 'ADX', 'ROC'];
      for (const name of studyNames) {
        const btn = page.locator('button', { hasText: name }).first();
        if (await btn.count() > 0 && (await btn.getAttribute('aria-pressed')) !== 'true') {
          await btn.click();
        }
      }
      await page.waitForTimeout(200);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(1000);
      const headerText = await page.locator('[data-chart-panel="price"]').innerText();
      if (!headerText.includes('PATTERNS')) {
        throw new Error('[all-studies] Expected price header to contain "PATTERNS"');
      }
    },
  },
  {
    id: 'hover',
    expectedPanels: 10,
    isHover: true,
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(800);
      const priceSvg = page.locator('svg').filter({ hasText: /\.\d{2}/ }).first();
      const box = await priceSvg.boundingBox();
      if (box) {
        await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
        await page.waitForTimeout(300);
      }
    },
  },
  {
    id: 'intraday',
    expectedPanels: 10,
    setup: async (page) => {
      await page.getByRole('button', { name: '1D', exact: true }).click();
      await page.waitForTimeout(1000);
    },
  },
];

async function captureChartBox(page: Page, url: string, state: StateSpec, outPath: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.addStyleTag({
    content: `*, *::before, *::after { animation: none !important; transition: none !important; }`,
  });
  await page.waitForTimeout(1200);
  await page.fill('input[placeholder*="command" i], input[type="text"]', 'GP AAPL');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1200);
  await state.setup(page);

  await page.addStyleTag({
    content: `[style*="position: fixed"], .fixed { display: none !important; }`,
  });
  await page.waitForTimeout(50);

  if (!state.isHover) {
    await page.mouse.move(0, 0);
    await page.waitForTimeout(100);
  }

  const panels = page.locator('[data-chart-panel]');
  const panelCount = await panels.count();
  if (panelCount !== state.expectedPanels) {
    throw new Error(
      `[${state.id}] Expected ${state.expectedPanels} [data-chart-panel] elements, got ${panelCount}`,
    );
  }

  const panelNames: string[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < panelCount; i += 1) {
    const el = panels.nth(i);
    const name = (await el.getAttribute('data-chart-panel')) ?? '';
    panelNames.push(name);
    const b = await el.boundingBox();
    if (!b) continue;
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  const width = Math.round(maxX - minX);
  const height = Math.round(maxY - minY);
  if (width <= 0 || height <= 0) {
    throw new Error(`Invalid chart panel stack bounds for ${state.id}`);
  }
  console.log(`  [${state.id}] panels=${panelCount} [${panelNames.join(',')}], size=${width}x${height}`);
  await page.screenshot({
    path: outPath,
    clip: { x: minX, y: minY, width, height },
  });
}

async function main() {
  const baselineUrl = parseArg('baseline', '');
  const baselineDir = parseArg('baseline-dir', 'docs/chart-polish/phase2/baseline');
  const currentUrl = parseArg('current', 'http://localhost:3000');
  const saveBaseline = process.argv.includes('--save-baseline');
  const noMask = process.argv.includes('--no-mask');
  const outRoot = path.resolve('docs/chart-polish/phase2/diff');
  fs.mkdirSync(outRoot, { recursive: true });
  fs.mkdirSync(path.resolve(baselineDir), { recursive: true });

  const browser = await chromium.launch();
  const basePage = baselineUrl
    ? await browser.newPage({ viewport: { width: 1440, height: 2400 } })
    : null;
  const currPage = await browser.newPage({ viewport: { width: 1440, height: 2400 } });

  for (const state of STATES) {
    const dir = path.join(outRoot, state.id);
    fs.mkdirSync(dir, { recursive: true });
    const storedBasePath = path.join(path.resolve(baselineDir), `${state.id}.png`);
    const basePath = path.join(dir, 'baseline.png');
    const currPath = path.join(dir, 'current.png');
    const diffPath = path.join(dir, 'diff.png');

    if (saveBaseline && basePage && baselineUrl) {
      await captureChartBox(basePage, baselineUrl, state, storedBasePath);
      console.log(`saved baseline: ${storedBasePath}`);
      continue;
    }

    if (basePage && baselineUrl) {
      await Promise.all([
        captureChartBox(basePage, baselineUrl, state, basePath),
        captureChartBox(currPage, currentUrl, state, currPath),
      ]);
    } else {
      fs.copyFileSync(storedBasePath, basePath);
      await captureChartBox(currPage, currentUrl, state, currPath);
    }

    const { diffCount, diffPngBuffer } = comparePngBuffers(
      fs.readFileSync(basePath),
      fs.readFileSync(currPath),
      { mask: !noMask },
    );
    fs.writeFileSync(diffPath, diffPngBuffer);
    console.log(`${state.id}: ${diffCount} differing pixels`);
  }

  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
