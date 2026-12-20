import { chromium } from 'playwright';

const BASE_URL = 'http://localhost:3000/';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => pageErrors.push(e.message));

  let mode: 'error' | 'delay' = 'error';
  let reqCount = 0;
  await page.route('**/api/market/history*', async (route) => {
    reqCount++;
    if (mode === 'error') {
      console.log(`[route] req #${reqCount}: returning HTTP 500`);
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: 'Simulated 500' }),
      });
      return;
    }
    console.log(`[route] req #${reqCount}: delaying 3000ms then continuing`);
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });

  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const input = page.locator('input').first();
  if (await input.isVisible().catch(() => false)) {
    await input.fill('GP AAPL');
    await input.press('Enter');
  }

  await page.waitForSelector('[data-chart-panel="price"]', { timeout: 10000 });
  await page.waitForTimeout(1500);

  const readPriceText = () =>
    page.evaluate(() => {
      const el = document.querySelector('[data-chart-panel="price"]');
      return el ? (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 140) : '(missing)';
    });

  console.log('=== INITIAL (after HTTP 500) ===');
  console.log(await readPriceText());

  const retryBtn = page.getByRole('button', { name: /^Retry$/i }).first();
  const hasRetry = await retryBtn.isVisible().catch(() => false);
  console.log(`Retry button visible: ${hasRetry}`);
  if (hasRetry) {
    mode = 'delay';
    await retryBtn.click();
    for (const ms of [100, 500, 1500, 4000]) {
      await page.waitForTimeout(ms === 100 ? 100 : ms === 500 ? 400 : ms === 1500 ? 1000 : 2500);
      console.log(`=== +${ms}ms after Retry ===`);
      console.log(await readPriceText());
    }
  }

  console.log(`consoleErrors (${consoleErrors.length}): ${JSON.stringify(consoleErrors)}`);
  console.log(`pageErrors (${pageErrors.length}): ${JSON.stringify(pageErrors)}`);
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
