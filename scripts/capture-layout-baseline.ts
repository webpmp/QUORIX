import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright';

const BASE_URL = 'http://localhost:3000/';
const OUT_PATH = path.resolve(process.cwd(), 'tests/fixtures/layout-baseline.json');

const ALL_STUDIES = ['MACD', 'STOCH', 'CCI', 'ADX', 'ATR', 'OBV', 'ROC'];

const enableStudies = async (page: Page, names: string[]) => {
  await page.getByRole('button', { name: /STUDIES/i }).click();
  await page.waitForTimeout(300);
  for (const name of names) {
    const el = page.locator('button', { hasText: name }).first();
    if (await el.isVisible().catch(() => false)) {
      await el.click().catch(() => {});
      await page.waitForTimeout(120);
    }
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
};

async function measure(page: Page, stateId: string, tf: string, studies: string[], expectedPanels: string[]) {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const input = page.locator('input').first();
  if (await input.isVisible().catch(() => false)) {
    await input.fill('GP AAPL');
    await input.press('Enter');
    await page.waitForTimeout(2000);
  }
  await page.getByRole('button', { name: tf, exact: true }).click();
  await page.waitForTimeout(1000);
  await enableStudies(page, studies);

  // Explicit wait: price panel mounted and at least one <text> rendered inside its <svg>
  await page.waitForSelector('[data-chart-panel="price"] svg text', { timeout: 10000 });
  await page.waitForTimeout(400);

  const data: any = await page.evaluate(`(() => {
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const toPageRect = el => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x + sx), y: Math.round(r.y + sy), w: Math.round(r.width), h: Math.round(r.height) };
    };
    const panels = {};
    document.querySelectorAll('[data-chart-panel]').forEach(el => {
      const name = el.getAttribute('data-chart-panel');
      panels[name] = toPageRect(el);
    });
    const priceEl = document.querySelector('[data-chart-panel="price"]');
    const priceSvg = priceEl ? priceEl.querySelector('svg') : document.querySelector('svg');
    const svgRect = toPageRect(priceSvg);
    const priceRect = panels.price || null;
    const headerBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.trim() === ${JSON.stringify(tf)});
    const headerRow = toPageRect(headerBtn ? headerBtn.closest('div.flex') : null);

    // Print price-panel svg <text> elements with x positions
    const svgTexts = priceSvg
      ? Array.from(priceSvg.querySelectorAll('text')).map(t => {
          const r = t.getBoundingClientRect();
          return { text: (t.textContent || '').trim(), x: Math.round(r.x + sx), w: Math.round(r.width) };
        })
      : [];

    // Derive right gutter from panel right edge minus plot right edge (using clipPath rect if present, else svg width - 68)
    let rightGutter = null;
    let gutterMethod = 'none';
    if (priceSvg && svgRect) {
      const clipRectEl = priceSvg.querySelector('clipPath rect');
      if (clipRectEl) {
        const pw = parseFloat(clipRectEl.getAttribute('width') || '0');
        const px = parseFloat(clipRectEl.getAttribute('x') || '0');
        if (pw > 0) {
          const plotRight = svgRect.x + px + pw;
          rightGutter = { x: Math.round(plotRight), y: svgRect.y, w: Math.round((svgRect.x + svgRect.w) - plotRight), h: svgRect.h };
          gutterMethod = 'clipPath-rect';
        }
      }
      if (!rightGutter) {
        const plotRight = svgRect.x + svgRect.w - 68;
        rightGutter = { x: Math.round(plotRight), y: svgRect.y, w: 68, h: svgRect.h };
        gutterMethod = 'svg-minus-68';
      }
    }
    const timeAxis = priceRect ? { x: priceRect.x, y: priceRect.y + priceRect.h - 22, w: priceRect.w, h: 22 } : null;
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      scroll: { x: sx, y: sy },
      coords: 'page',
      gutterMethod,
      svg: svgRect,
      headerRow,
      panels,
      rightGutter,
      timeAxis,
      svgTextsCount: svgTexts.length,
      svgTextsSampleRight: svgTexts.filter(t => t.x > (svgRect ? svgRect.x + svgRect.w * 0.7 : 0)),
    };
  })()`);

  // Assertions
  for (const name of expectedPanels) {
    const r = data.panels[name];
    if (!r || r.w <= 0 || r.h <= 0) {
      throw new Error(`${stateId}: missing or zero-sized panel "${name}": ${JSON.stringify(r)}`);
    }
  }
  for (const key of ['svg', 'headerRow', 'rightGutter', 'timeAxis']) {
    const r = data[key];
    if (!r || r.w <= 0 || r.h <= 0) {
      throw new Error(`${stateId}: missing or zero-sized "${key}": ${JSON.stringify(r)}`);
    }
  }

  return data;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const result: Record<string, any> = {};
  const specs = [
    { id: 'aapl-6m-vol-rsi-macd', tf: '6M', studies: ['MACD'], expected: ['price', 'volume', 'rsi', 'macd'] },
    { id: 'all-studies', tf: '6M', studies: ALL_STUDIES, expected: ['price', 'volume', 'rsi', 'macd', 'stoch', 'cci', 'adx', 'atr', 'obv', 'roc'] },
    { id: 'all-studies-1w', tf: '1W', studies: ALL_STUDIES, expected: ['price', 'volume', 'rsi', 'macd', 'stoch', 'cci', 'adx', 'atr', 'obv', 'roc'] },
  ];
  for (const spec of specs) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const full = await measure(page, spec.id, spec.tf, spec.studies, spec.expected);
    if (spec.id === 'all-studies' || spec.id === 'all-studies-1w') {
      console.log(`--- SVG <text> (right 30%) for ${spec.id} (total=${full.svgTextsCount}) ---`);
      console.log(JSON.stringify(full.svgTextsSampleRight));
    }
    const { svgTextsCount, svgTextsSampleRight, ...clean } = full;
    result[spec.id] = clean;
    console.log(`=== LAYOUT BASELINE: ${spec.id} ===`);
    console.log(JSON.stringify(clean));
    await page.close();
  }
  await browser.close();
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(result, null, 2) + '\n', 'utf8');
  console.log(`Saved ${OUT_PATH}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
