import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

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

function maskPng(png: PNG) {
  const { width, height, data } = png;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      // Mask top 36px (live header numbers) and last 40px of plot width (live last bar)
      if (y < 36 || x >= width - 40) {
        const idx = (y * width + x) * 4;
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 255;
      }
    }
  }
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

    const img1 = PNG.sync.read(fs.readFileSync(basePath));
    const img2 = PNG.sync.read(fs.readFileSync(currPath));
    const w = Math.min(img1.width, img2.width);
    const h = Math.min(img1.height, img2.height);
    maskPng(img1);
    maskPng(img2);
    const diff = new PNG({ width: w, height: h });
    const numDiff = pixelmatch(img1.data, img2.data, diff.data, w, h, { threshold: 0.1 });
    fs.writeFileSync(diffPath, PNG.sync.write(diff));
    console.log(`${state.id}: ${numDiff} differing pixels`);
  }

  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
