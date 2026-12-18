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
  setup: (page: Page) => Promise<void>;
}

const STATES: StateSpec[] = [
  {
    id: 'aapl-6m-vol-rsi-macd',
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
    setup: async (page) => {
      await page.getByRole('button', { name: '1W', exact: true }).click();
      await page.waitForTimeout(1000);
    },
  },
  {
    id: 'aapl-6m-patterns',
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
    setup: async (page) => {
      await page.getByRole('button', { name: 'LINE', exact: true }).click();
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'aapl-6m-area',
    setup: async (page) => {
      await page.getByRole('button', { name: 'AREA', exact: true }).click();
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'aapl-1y',
    setup: async (page) => {
      await page.getByRole('button', { name: 'CANDLES', exact: true }).click();
      await page.getByRole('button', { name: '1Y', exact: true }).click();
      await page.waitForTimeout(1000);
    },
  },
];

async function captureChartBox(page: Page, url: string, state: StateSpec, outPath: string) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await page.fill('input[placeholder*="command" i], input[type="text"]', 'GP AAPL');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1200);
  await state.setup(page);

  // Locate the bordered chart box (parent of the price SVG, excluding the toolbar)
  const priceSvg = page.locator('svg').filter({ hasText: /\.\d{2}/ }).first();
  const box = await priceSvg.boundingBox();
  if (!box) throw new Error(`Could not find chart SVG for ${state.id}`);
  await page.screenshot({
    path: outPath,
    clip: { x: box.x, y: box.y, width: box.width, height: box.height },
  });
}

async function main() {
  const baselineUrl = parseArg('baseline', 'http://localhost:3001');
  const currentUrl = parseArg('current', 'http://localhost:3000');
  const outRoot = path.resolve('docs/chart-polish/phase2/diff');
  fs.mkdirSync(outRoot, { recursive: true });

  const browser = await chromium.launch();
  const basePage = await browser.newPage({ viewport: { width: 1440, height: 1500 } });
  const currPage = await browser.newPage({ viewport: { width: 1440, height: 1500 } });

  for (const state of STATES) {
    const dir = path.join(outRoot, state.id);
    fs.mkdirSync(dir, { recursive: true });
    const basePath = path.join(dir, 'baseline.png');
    const currPath = path.join(dir, 'current.png');
    const diffPath = path.join(dir, 'diff.png');

    await Promise.all([
      captureChartBox(basePage, baselineUrl, state, basePath),
      captureChartBox(currPage, currentUrl, state, currPath),
    ]);

    const { diffCount, diffPngBuffer } = comparePngBuffers(
      fs.readFileSync(basePath),
      fs.readFileSync(currPath),
      { mask: true },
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
