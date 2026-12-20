import { chromium } from 'playwright';

const BASE_URL = 'http://localhost:3000/';

const readPriceText = (page: any) =>
  page.evaluate(() => {
    const el = document.querySelector('[data-chart-panel="price"]');
    return el ? (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120) : '(missing)';
  });

const readHeaderFlags = (page: any) =>
  page.evaluate(() => {
    const text = document.body.innerText || '';
    const hasStale = /\bSTALE\b/.test(text);
    const hasRetry = Array.from(document.querySelectorAll('button')).some((b) =>
      /^\s*RETRY\s*$/i.test(b.textContent || '')
    );
    const panels = Array.from(document.querySelectorAll('[data-chart-panel]')).map((el) =>
      el.getAttribute('data-chart-panel')
    );
    return { hasStale, hasRetry, panels };
  });

async function runCaseD() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));

  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const input = page.locator('input').first();
  if (await input.isVisible().catch(() => false)) {
    await input.fill('GP AAPL');
    await input.press('Enter');
  }
  await page.waitForSelector('[data-chart-panel="price"]', { timeout: 10000 });
  await page.getByRole('button', { name: '6M', exact: true }).click();
  await page.waitForTimeout(1200);

  let failSwitch = true;
  await page.route('**/api/market/history*', async (route) => {
    if (failSwitch) {
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{"success":false}' });
      return;
    }
    await route.continue();
  });

  console.log('=== CASE D: 6M -> 1W switch returning HTTP 500 ===');
  await page.getByRole('button', { name: '1W', exact: true }).click();
  await page.waitForTimeout(500);
  console.log('+500ms:', JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));
  await page.waitForTimeout(3500);
  console.log('+4000ms:', JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));

  failSwitch = false;
  const retryBtn = page.getByRole('button', { name: /^RETRY$/i }).first();
  if (await retryBtn.isVisible().catch(() => false)) {
    await retryBtn.click();
    await page.waitForTimeout(500);
    console.log('Retry +500ms:', JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));
    await page.waitForTimeout(2500);
    console.log('Retry +3000ms:', JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));
  }

  await page.getByRole('button', { name: '6M', exact: true }).click();
  await page.waitForTimeout(1200);
  console.log('After switch back to 6M:', JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));
  console.log(`Case D consoleErrors (${consoleErrors.length}): ${JSON.stringify(consoleErrors)} | pageErrors=${pageErrors.length}`);
  await browser.close();
}

async function runCaseF() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));

  let reqCount = 0;
  await page.route('**/api/market/history*', async () => {
    reqCount++;
    // Never fulfill — let the 10s AbortController timeout fire
  });

  console.log('=== CASE F: request never resolves (10s timeout) ===');
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);
  const input = page.locator('input').first();
  if (await input.isVisible().catch(() => false)) {
    await input.fill('GP AAPL');
    await input.press('Enter');
  }
  await page.waitForSelector('[data-chart-panel="price"]', { timeout: 10000 });

  for (const s of [3, 9, 11, 13]) {
    const prev = s === 3 ? 0 : s === 9 ? 3 : s === 11 ? 9 : 11;
    await page.waitForTimeout((s - prev) * 1000);
    console.log(`+${s}s (reqs=${reqCount}):`, JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));
  }
  console.log(`Case F consoleErrors (${consoleErrors.length}): ${JSON.stringify(consoleErrors)} | pageErrors=${pageErrors.length}`);
  await browser.close();
}

async function caseD2() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));

  let failMode = false;
  let reqCount = 0;
  await page.route('**/api/market/history*', async (route) => {
    reqCount++;
    if (failMode) {
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{"success":false}' });
      return;
    }
    await route.continue();
  });

  console.log('=== CASE D2: cached switch failure ===');
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const input = page.locator('input').first();
  if (await input.isVisible().catch(() => false)) {
    await input.fill('GP AAPL');
    await input.press('Enter');
  }
  await page.waitForSelector('[data-chart-panel="price"]', { timeout: 10000 });
  await page.getByRole('button', { name: '6M', exact: true }).click();
  await page.waitForTimeout(2000);
  console.log('step b: clicking 1W (real response)');
  await page.getByRole('button', { name: '1W', exact: true }).click();
  await page.waitForTimeout(3000);
  console.log('step b: clicking 6M (real response)');
  await page.getByRole('button', { name: '6M', exact: true }).click();
  await page.waitForTimeout(3000);

  const reqsBefore = reqCount;
  failMode = true;
  console.log(`step c: failMode=true (reqsBefore=${reqsBefore})`);

  let triggeredBy = '';
  for (const tf of ['1W', '1D', '3M']) {
    const prev = reqCount;
    await page.getByRole('button', { name: tf, exact: true }).click();
    await page.waitForTimeout(800);
    if (reqCount > prev) {
      triggeredBy = tf;
      console.log(`step d: clicking ${tf} triggered HTTP 500 request (reqs=${reqCount})`);
      break;
    }
    console.log(`step d: clicking ${tf} served from cache (no request, reqs=${reqCount})`);
  }

  if (!triggeredBy) {
    console.log('NO REFETCH ON CACHED SWITCH');
    console.log(`Case D2 consoleErrors (${consoleErrors.length}): ${JSON.stringify(consoleErrors)} | pageErrors=${pageErrors.length}`);
    await browser.close();
    return;
  }

  await page.waitForTimeout(500);
  console.log('step e +500ms:', JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));
  await page.waitForTimeout(3500);
  console.log('step e +4000ms:', JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));
  const box1 = await page.locator('[data-chart-panel="price"]').first().boundingBox();
  if (box1) {
    await page.screenshot({ path: '/tmp/case-d2-stale.png', clip: { x: box1.x, y: Math.max(0, box1.y - 40), width: box1.width, height: Math.min(900 - Math.max(0, box1.y - 40), box1.height + 240) } });
  } else {
    await page.screenshot({ path: '/tmp/case-d2-stale.png' });
  }
  console.log('Saved /tmp/case-d2-stale.png');

  failMode = false;
  const retryBtn = page.getByRole('button', { name: /^RETRY$/i }).first();
  if (await retryBtn.isVisible().catch(() => false)) {
    await retryBtn.click();
    await page.waitForTimeout(500);
    console.log('step f Retry +500ms:', JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));
    await page.waitForTimeout(3500);
    console.log('step f Retry +4000ms:', JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));
  }
  const box2 = await page.locator('[data-chart-panel="price"]').first().boundingBox();
  if (box2) {
    await page.screenshot({ path: '/tmp/case-d2-retry.png', clip: { x: box2.x, y: Math.max(0, box2.y - 40), width: box2.width, height: Math.min(900 - Math.max(0, box2.y - 40), box2.height + 240) } });
  } else {
    await page.screenshot({ path: '/tmp/case-d2-retry.png' });
  }
  console.log('Saved /tmp/case-d2-retry.png');

  await page.getByRole('button', { name: '6M', exact: true }).click();
  await page.waitForTimeout(1200);
  console.log('step f after switch to 6M:', JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));
  console.log(`Case D2 consoleErrors (${consoleErrors.length}): ${JSON.stringify(consoleErrors)} | pageErrors=${pageErrors.length}`);
  await browser.close();
}

async function caseD3() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));

  await page.clock.install();

  let failMode = false;
  let reqCount = 0;
  await page.route('**/api/market/history*', async (route) => {
    reqCount++;
    if (failMode) {
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{"success":false}' });
      return;
    }
    await route.continue();
  });

  console.log('=== CASE D3: expired cache refetch failure (TTL=30s) ===');
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const input = page.locator('input').first();
  if (await input.isVisible().catch(() => false)) {
    await input.fill('GP AAPL');
    await input.press('Enter');
  }
  await page.waitForSelector('[data-chart-panel="price"]', { timeout: 10000 });
  await page.getByRole('button', { name: '6M', exact: true }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: '1W', exact: true }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: '6M', exact: true }).click();
  await page.waitForTimeout(1500);

  failMode = true;
  console.log(`fastForwarding clock by 35000ms (past 30000ms TTL); reqsBefore=${reqCount}`);
  await page.clock.fastForward(35_000);

  // Switch 1W -> 6M to trigger refetch of the now-expired cached 6M range
  await page.getByRole('button', { name: '1W', exact: true }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: '6M', exact: true }).click();
  await page.waitForTimeout(500);
  console.log(`step 3 +500ms (reqs=${reqCount}):`, JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));
  await page.waitForTimeout(3500);
  console.log(`step 3 +4000ms (reqs=${reqCount}):`, JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));

  const box = await page.locator('[data-chart-panel="price"]').first().boundingBox();
  if (box) {
    await page.screenshot({ path: '/tmp/case-d3-stale.png', clip: { x: box.x, y: Math.max(0, box.y - 40), width: box.width, height: Math.min(900 - Math.max(0, box.y - 40), box.height + 240) } });
  } else {
    await page.screenshot({ path: '/tmp/case-d3-stale.png' });
  }
  console.log('Saved /tmp/case-d3-stale.png');

  failMode = false;
  const retryBtn = page.getByRole('button', { name: /^RETRY$/i }).first();
  if (await retryBtn.isVisible().catch(() => false)) {
    await retryBtn.click();
    await page.waitForTimeout(4000);
    console.log('step 4 Retry +4000ms:', JSON.stringify({ price: await readPriceText(page), ...(await readHeaderFlags(page)) }));
  } else {
    console.log('step 4: RETRY button not visible');
  }
  console.log(`Case D3 consoleErrors (${consoleErrors.length}): ${JSON.stringify(consoleErrors)} | pageErrors=${pageErrors.length}`);
  await browser.close();
}

async function main() {
  await caseD3();
}

main().catch((err) => { console.error(err); process.exit(1); });
