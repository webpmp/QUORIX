import { execSync } from 'node:child_process';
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
  expectedTimeframe: string;
  expectedPanels: number;
  expectedPanelNames: string[];
  isHover?: boolean;
  constrainWidth?: number;
  setup: (page: Page) => Promise<void>;
}

const ALL_STUDY_NAMES = ['9EMA', '20EMA', '50SMA', 'VWAP', 'BB', 'PSAR', 'PATTERNS', 'MACD', 'STOCH', 'ATR', 'OBV', 'CCI', 'ADX', 'ROC'];
const ALL_PANEL_NAMES = ['price', 'volume', 'rsi', 'macd', 'stoch', 'cci', 'adx', 'atr', 'obv', 'roc'];

async function enableAllStudies(page: Page) {
  await page.getByRole('button', { name: /STUDIES/i }).click();
  await page.waitForTimeout(300);
  for (const name of ALL_STUDY_NAMES) {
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
    throw new Error('Expected price header to contain "PATTERNS"');
  }
}

async function constrainChartWidth(page: Page, targetW: number) {
  await page.evaluate((w) => {
    const pricePanel = document.querySelector('[data-chart-panel="price"]') as HTMLElement | null;
    const container = pricePanel?.parentElement as HTMLElement | null;
    if (container) {
      container.style.width = `${w}px`;
      container.style.maxWidth = `${w}px`;
    }
    window.dispatchEvent(new Event('resize'));
  }, targetW);
  await page.waitForTimeout(400);
}

const STATES: StateSpec[] = [
  {
    id: 'aapl-6m-vol-rsi-macd',
    expectedTimeframe: '6M',
    expectedPanels: 4,
    expectedPanelNames: ['price', 'volume', 'rsi', 'macd'],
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
    expectedTimeframe: '1W',
    expectedPanels: 4,
    expectedPanelNames: ['price', 'volume', 'rsi', 'macd'],
    setup: async (page) => {
      await page.getByRole('button', { name: '1W', exact: true }).click();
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
    id: 'aapl-6m-patterns',
    expectedTimeframe: '6M',
    expectedPanels: 3,
    expectedPanelNames: ['price', 'volume', 'rsi'],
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
    expectedTimeframe: '6M',
    expectedPanels: 3,
    expectedPanelNames: ['price', 'volume', 'rsi'],
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(800);
      await page.getByRole('button', { name: 'LINE', exact: true }).click();
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'aapl-6m-area',
    expectedTimeframe: '6M',
    expectedPanels: 3,
    expectedPanelNames: ['price', 'volume', 'rsi'],
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(800);
      await page.getByRole('button', { name: 'AREA', exact: true }).click();
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'aapl-1y',
    expectedTimeframe: '1Y',
    expectedPanels: 3,
    expectedPanelNames: ['price', 'volume', 'rsi'],
    setup: async (page) => {
      await page.getByRole('button', { name: 'CANDLES', exact: true }).click();
      await page.getByRole('button', { name: '1Y', exact: true }).click();
      await page.waitForTimeout(1000);
    },
  },
  {
    id: 'all-studies',
    expectedTimeframe: '6M',
    expectedPanels: 10,
    expectedPanelNames: ALL_PANEL_NAMES,
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(800);
      await enableAllStudies(page);
    },
  },
  {
    id: 'all-studies-1w',
    expectedTimeframe: '1W',
    expectedPanels: 10,
    expectedPanelNames: ALL_PANEL_NAMES,
    setup: async (page) => {
      await page.getByRole('button', { name: '1W', exact: true }).click();
      await page.waitForTimeout(800);
      await enableAllStudies(page);
    },
  },
  {
    id: 'hover',
    expectedTimeframe: '6M',
    expectedPanels: 10,
    expectedPanelNames: ALL_PANEL_NAMES,
    isHover: true,
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(800);
      await enableAllStudies(page);
      const priceSvg = page.locator('[data-chart-panel="price"] svg').first();
      const box = await priceSvg.boundingBox();
      if (box) {
        const px = Math.round(box.x + box.width * 0.5);
        const py = Math.round(box.y + box.height * 0.5);
        console.log(`  [hover] pointer=(${px}, ${py})`);
        await page.mouse.move(px, py);
        await page.waitForTimeout(300);
      }
    },
  },
  {
    id: 'intraday',
    expectedTimeframe: '1D',
    expectedPanels: 10,
    expectedPanelNames: ALL_PANEL_NAMES,
    setup: async (page) => {
      await page.getByRole('button', { name: '1D', exact: true }).click();
      await page.waitForTimeout(1000);
      await enableAllStudies(page);
    },
  },
  {
    id: 'hover-intraday',
    expectedTimeframe: '1D',
    expectedPanels: 10,
    expectedPanelNames: ALL_PANEL_NAMES,
    isHover: true,
    setup: async (page) => {
      await page.getByRole('button', { name: '1D', exact: true }).click();
      await page.waitForTimeout(1000);
      await enableAllStudies(page);
      const priceSvg = page.locator('[data-chart-panel="price"] svg').first();
      const box = await priceSvg.boundingBox();
      if (box) {
        const px = Math.round(box.x + 82);
        const py = Math.round(box.y + box.height * 0.5);
        console.log(`  [hover-intraday] pointer=(${px}, ${py})`);
        await page.mouse.move(px, py);
        await page.waitForTimeout(300);
      }
    },
  },
  {
    id: 'header-narrow-all-studies',
    expectedTimeframe: '6M',
    expectedPanels: 10,
    expectedPanelNames: ALL_PANEL_NAMES,
    constrainWidth: 664,
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(800);
      await enableAllStudies(page);
      await constrainChartWidth(page, 664);
    },
  },
  {
    id: 'header-narrow-short',
    expectedTimeframe: '6M',
    expectedPanels: 10,
    expectedPanelNames: ALL_PANEL_NAMES,
    constrainWidth: 884,
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(800);
      await enableAllStudies(page);
      await constrainChartWidth(page, 884);
    },
  },
  {
    id: 'header-narrow-boundary',
    expectedTimeframe: '6M',
    expectedPanels: 10,
    expectedPanelNames: ALL_PANEL_NAMES,
    constrainWidth: 1020,
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(800);
      await enableAllStudies(page);
      await constrainChartWidth(page, 1020);
    },
  },
  {
    id: 'header-narrow-full',
    expectedTimeframe: '6M',
    expectedPanels: 10,
    expectedPanelNames: ALL_PANEL_NAMES,
    constrainWidth: 444,
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(800);
      await enableAllStudies(page);
      await constrainChartWidth(page, 444);
    },
  },
];

async function captureChartBox(page: Page, url: string, state: StateSpec, outPath: string) {
  await page.setViewportSize({ width: 1440, height: 2400 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.addStyleTag({
    content: `*, *::before, *::after { animation: none !important; transition: none !important; }`,
  });
  await page.waitForTimeout(1200);
  const cmdInput = page.locator('input[placeholder*="command" i], input[type="text"]').first();
  await cmdInput.waitFor({ state: 'visible', timeout: 10000 });
  await cmdInput.fill('GP AAPL');
  await cmdInput.press('Enter');
  await page.locator('[data-chart-panel="price"]').waitFor({ timeout: 15000 });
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
  if (panelNames.join(',') !== state.expectedPanelNames.join(',')) {
    throw new Error(
      `[${state.id}] Expected panels [${state.expectedPanelNames.join(',')}], got [${panelNames.join(',')}]`,
    );
  }

  // Assert selected timeframe button & print first/last x-axis labels
  const tfInfo = await page.evaluate((expectedTf) => {
    const btns = Array.from(document.querySelectorAll('button'));
    const tfBtn = btns.find((b) => b.textContent?.trim() === expectedTf);
    const pressed = tfBtn?.getAttribute('aria-pressed') ?? 'unknown';
    const bg = tfBtn ? getComputedStyle(tfBtn).backgroundColor : 'unknown';
    const panels = Array.from(document.querySelectorAll('[data-chart-panel]'));
    const lastPanel = panels[panels.length - 1];
    const texts = lastPanel
      ? Array.from(lastPanel.querySelectorAll('svg text')).map((t) => t.textContent?.trim() ?? '').filter(Boolean)
      : [];
    const xLabels = texts.filter((t) => /\d|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|:/.test(t));
    const upCandle = document.querySelector('[data-chart-panel="price"] svg rect[stroke="#2bff88"], [data-chart-panel="price"] svg line[stroke="#2bff88"]');
    const stroke = upCandle?.getAttribute('stroke') ?? 'none';
    const legendEl = document.querySelector('[data-ohlc-legend]');
    const legendMode = legendEl?.getAttribute('data-ohlc-legend') ?? 'hidden';
    const legendText = legendEl?.textContent?.trim() ?? '';
    const pricePanel = document.querySelector('[data-chart-panel="price"]');
    const headerW = pricePanel ? pricePanel.clientWidth : 0;
    return {
      tfText: tfBtn?.textContent?.trim() ?? 'missing',
      pressed,
      bg,
      firstX: xLabels[0] ?? 'none',
      lastX: xLabels[xLabels.length - 1] ?? 'none',
      upCandleStroke: stroke,
      legendMode,
      legendText,
      headerW,
    };
  }, state.expectedTimeframe);

  console.log(
    `  [${state.id}] tf=${tfInfo.tfText} x=[${tfInfo.firstX} .. ${tfInfo.lastX}] panels=${panelCount} size=${width}x${height} upCandle=${tfInfo.upCandleStroke} legend=${tfInfo.legendMode}(${tfInfo.headerW}px) "${tfInfo.legendText}"`,
  );
  if (state.constrainWidth) {
    await page.locator('[data-chart-panel="price"]').screenshot({ path: outPath });
  } else {
    await page.screenshot({
      path: outPath,
      clip: { x: minX, y: minY, width, height },
      fullPage: true,
    });
  }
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

  const ts = new Date().toISOString();
  const currHead = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  let baseHead = 'stored-baseline';
  if (baselineUrl && fs.existsSync('/tmp/quorix-baseline')) {
    try {
      baseHead = execSync('git -C /tmp/quorix-baseline rev-parse HEAD', { encoding: 'utf8' }).trim();
    } catch {
      baseHead = 'unknown';
    }
  }
  console.log(`Run timestamp: ${ts}`);
  console.log(`Baseline (${baselineUrl || baselineDir}): HEAD=${baseHead}`);
  console.log(`Current  (${currentUrl}): HEAD=${currHead}`);
  console.log(`Masks: ${noMask ? 'DISABLED' : 'right 40px = last bar, top 36px = live header numbers'}`);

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
      await captureChartBox(basePage, baselineUrl, state, basePath);
      await captureChartBox(currPage, currentUrl, state, currPath);
    } else {
      fs.copyFileSync(storedBasePath, basePath);
      await captureChartBox(currPage, currentUrl, state, currPath);
    }

    const baseBuf = fs.readFileSync(basePath);
    const currBuf = fs.readFileSync(currPath);
    const { PNG } = await import('pngjs');
    const baseImg = PNG.sync.read(baseBuf);
    const currImg = PNG.sync.read(currBuf);
    if (baseImg.width !== currImg.width || baseImg.height !== currImg.height) {
      throw new Error(
        `[${state.id}] PNG dimension mismatch: baseline=${baseImg.width}x${baseImg.height} vs current=${currImg.width}x${currImg.height}`
      );
    }

    const { diffCount, diffPngBuffer } = comparePngBuffers(
      baseBuf,
      currBuf,
      { mask: !noMask },
    );
    fs.writeFileSync(diffPath, diffPngBuffer);

    const manifestPath = path.join(outRoot, 'manifest.json');
    const manifest = fs.existsSync(manifestPath)
      ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
      : { generatedAt: new Date().toISOString(), baselineHead: baselineUrl || 'stored-baseline', currentHead: process.env.npm_package_version || 'HEAD', states: {} };
    manifest.generatedAt = new Date().toISOString();
    manifest.states[state.id] = { capturedAt: new Date().toISOString(), width: currImg.width, height: currImg.height };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

    // Compute bounding box & per-panel y-band counts
    const diffImg = PNG.sync.read(diffPngBuffer);
    const yBands: Array<[string, number, number]> = [
      ['price', 0, 278],
      ['volume', 279, 366],
      ['rsi', 367, 495],
      ['macd', 496, 612],
      ['stoch', 613, 693],
      ['cci', 694, 774],
      ['adx', 775, 855],
      ['atr', 856, 972],
      ['obv', 973, 1089],
      ['roc', 1090, 1162],
    ];
    const bandCounts: Record<string, number> = {};
    let dMinX = Infinity, dMinY = Infinity, dMaxX = -1, dMaxY = -1;
    for (let y = 0; y < diffImg.height; y += 1) {
      for (let x = 0; x < diffImg.width; x += 1) {
        const idx = (y * diffImg.width + x) * 4;
        if (diffImg.data[idx] > 200 && diffImg.data[idx + 1] < 50 && diffImg.data[idx + 2] < 50) {
          if (x < dMinX) dMinX = x;
          if (x > dMaxX) dMaxX = x;
          if (y < dMinY) dMinY = y;
          if (y > dMaxY) dMaxY = y;
          for (const [name, y0, y1] of yBands) {
            if (y >= y0 && y <= y1) {
              bandCounts[name] = (bandCounts[name] ?? 0) + 1;
              break;
            }
          }
        }
      }
    }
    const bboxStr = dMaxX >= 0 ? `bbox=(${dMinX}..${dMaxX}, ${dMinY}..${dMaxY})` : 'bbox=none';
    const bandsStr = Object.entries(bandCounts).map(([k, v]) => `${k}=${v}`).join(' ');
    console.log(`${state.id}: ${diffCount} differing pixels | ${bboxStr} | ${bandsStr || 'no-bands'}`);
  }

  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
