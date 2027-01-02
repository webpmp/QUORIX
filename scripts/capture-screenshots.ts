import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright';

const BASE_URL = 'http://localhost:3000';
const OUTPUT_DIR = path.resolve(process.cwd(), 'docs/screenshots');
const VIEWPORT = { width: 1200, height: 1600 };
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface ScreenSpec {
  id: string;
  command: string;
  filename: string;
  viewport?: { width: number; height: number };
  waitForReady: (page: Page) => Promise<void>;
}

async function runTerminalCommand(page: Page, command: string): Promise<void> {
  const input = page.locator('header form input').first();
  await input.waitFor({ state: 'visible', timeout: 10000 });
  await input.click();
  await input.fill(command);
  await input.press('Enter');
  // Allow React state transition and any dropdowns to settle
  await page.waitForTimeout(300);
  // Press Escape to close any transient autocomplete/history dropdowns
  await page.keyboard.press('Escape');
}

async function waitForFontsAndImages(page: Page, timeout = 15000): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(
    () => {
      const imgs = Array.from(document.querySelectorAll('img'));
      return imgs.every((img) => {
        const style = window.getComputedStyle(img);
        if (style.display === 'none' || style.visibility === 'hidden' || img.offsetParent === null) {
          return true;
        }
        return img.complete && img.naturalWidth > 0;
      });
    },
    { timeout }
  ).catch(() => {});
  await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll('img')).filter((img) => img.complete && img.naturalWidth > 0);
    await Promise.all(imgs.map((img) => img.decode().catch(() => {})));
  });
}
async function waitForNoSpinners(page: Page, timeout = 15000): Promise<void> {
  try {
    await page.waitForFunction(
      () => {
        const spinners = document.querySelectorAll('.animate-spin');
        return spinners.length === 0;
      },
      { timeout }
    );
  } catch {
    // Some screens may have subtle background refresh indicators; continue if main content is present
  }
}

async function disableYouTubeCaptions(page: Page): Promise<void> {
  const iframeCount = await page.locator('iframe[src*="youtube.com"]').count().catch(() => 0);
  if (iframeCount === 0) return;

  try {
    await page.evaluate(() => {
      const iframes = Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe[src*="youtube.com"]'));
      const msgs = [
        { event: 'command', func: 'unloadModule', args: ['captions'] },
        { event: 'command', func: 'unloadModule', args: ['cc'] },
        { event: 'command', func: 'setOption', args: ['captions', 'track', {}] },
        { event: 'command', func: 'setOption', args: ['cc', 'track', {}] },
      ];
      for (const iframe of iframes) {
        if (!iframe.contentWindow) continue;
        for (const msg of msgs) {
          iframe.contentWindow.postMessage(JSON.stringify(msg), '*');
        }
      }
    });

    for (let i = 0; i < iframeCount; i++) {
      const ytFrame = page.frameLocator('iframe[src*="youtube.com"]').nth(i);
      const ccBtn = ytFrame.locator('button.ytp-subtitles-button[aria-pressed="true"]').first();
      if ((await ccBtn.count().catch(() => 0)) > 0) {
        await ccBtn.click({ force: true }).catch(() => {});
      }
    }

    await page.waitForTimeout(500);
  } catch {
    // Non-fatal: missing or inaccessible iframe API must not fail screenshot capture
  }
}

const SCREENS: ScreenSpec[] = [
  {
    id: 'GP',
    command: 'GP AAPL',
    filename: 'gp.png',
    waitForReady: async (page) => {
      await page.getByText('LAST PRICE', { exact: false }).first().waitFor({ state: 'visible', timeout: 20000 });
      await waitForModuleContentReady(page, {
        moduleId: 'GP',
        description: 'ticker headlines rendered with no loading skeletons',
        timeoutMs: 30000,
        predicate: () => {
          const mainPane = document.querySelector('.lg\\:flex-row > div:last-child') || document.body;
          const text = (mainPane as HTMLElement).innerText || '';
          const hasHeadlinesSection = /HEADLINES/i.test(text);
          const spinnerCount = mainPane.querySelectorAll('.animate-spin').length;
          const pulseCount = mainPane.querySelectorAll('.animate-pulse').length;
          const headlineLinks = Array.from(mainPane.querySelectorAll('a[target="_blank"]')).filter(
            (a) => (a.textContent || '').trim().length > 10
          );
          const hasEmptyNotice = /NO RECENT HEADLINES/i.test(text);
          return (
            hasHeadlinesSection &&
            spinnerCount === 0 &&
            pulseCount === 0 &&
            (headlineLinks.length > 0 || hasEmptyNotice)
          );
        },
      });
      await waitForFontsAndImages(page, 10000);
    },
  },
  {
    id: 'ASK',
    command: 'ASK',
    filename: 'ask.png',
    waitForReady: async (page) => {
      const askInput = page.locator('textarea, input[placeholder*="Ask"], input[placeholder*="ask"]').first();
      await askInput.waitFor({ state: 'visible', timeout: 10000 });
      const initialLen = await page.evaluate(() => {
        const mainPane = document.querySelector('.lg\\:flex-row > div:last-child') || document.body;
        return ((mainPane as HTMLElement).innerText || document.body.innerText).length;
      });
      await askInput.fill('Give me a brief financial and valuation overview of Apple (AAPL).');
      const sendBtn = page.getByRole('button', { name: /send/i }).first();
      if (await sendBtn.isVisible().catch(() => false)) {
        await sendBtn.click();
      } else {
        await askInput.press('Enter');
      }
      try {
        await page.waitForFunction(
          (minLen) => {
            const mainPane = document.querySelector('.lg\\:flex-row > div:last-child') || document.body;
            const bodyText = (mainPane as HTMLElement).innerText || document.body.innerText;
            const spinnerCount = mainPane.querySelectorAll('.animate-spin').length;
            const pulseCount = mainPane.querySelectorAll('.animate-pulse').length;
            return (
              bodyText.length > minLen + 200 &&
              spinnerCount === 0 &&
              pulseCount === 0
            );
          },
          initialLen,
          { timeout: 60000 }
        );
      } catch (err) {
        throw new Error(
          `ASK QI response did not complete within 60s: ${err instanceof Error ? err.message : String(err)}`
        );
      }
      await waitForFontsAndImages(page, 10000);
    },
  },
  {
    id: 'NEWS',
    command: 'NEWS',
    filename: 'news.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page, 25000);
      await page.waitForFunction(
        () => {
          const text = document.body.innerText;
          return /NEWS HUB/i.test(text) && /LATEST MARKET NEWS/i.test(text);
        },
        { timeout: 25000 }
      );
      // Wait for the hologram sentiment chart SVG and its wipe reveal animation to finish
      await page.locator('.qh-svg').first().waitFor({ state: 'visible', timeout: 25000 });
      await page.waitForTimeout(2800);
      // Wait for the right-side featured article (WEEKEND READING / DAILY MARKET BRIEF + pullQuote)
      const featuredArticle = page.locator('a[aria-label^="Read original article:"]').first();
      try {
        await featuredArticle.waitFor({ state: 'visible', timeout: 30000 });
        await page.waitForFunction(
          () => {
            const el = document.querySelector('a[aria-label^="Read original article:"]');
            return Boolean(el && el.textContent && el.textContent.trim().length > 10);
          },
          { timeout: 15000 }
        );
      } catch (err) {
        const hasLabel = await page.getByText(/WEEKEND READING|DAILY MARKET BRIEF/i).first().isVisible().catch(() => false);
        throw new Error(
          `NEWS HUB featured article did not render within timeout (outlookLabel visible: ${hasLabel}). ${err instanceof Error ? err.message : String(err)}`
        );
      }
      // Wait for all three independent NEWS HUB stages (Hero brief, left detailed column,
      // right compact column) to finish loading with zero remaining skeletons.
      await page.waitForFunction(
        () => {
          const hasHeroLink = (() => {
            const el = document.querySelector('a[aria-label^="Read original article:"]');
            return Boolean(el && el.textContent && el.textContent.trim().length > 10);
          })();
          if (!hasHeroLink) return false;

          const skeletonSelectors = [
            '[aria-label="Loading featured market news"]',
            '[aria-label="Loading compact market news"]',
            '[aria-label="Loading market news"]',
            '[aria-label="Loading filtered market news"]',
          ];
          if (skeletonSelectors.some((sel) => document.querySelector(sel) !== null)) {
            return false;
          }

          const list = document.querySelector('[role="list"][aria-label="Latest market news"]');
          if (!list) return false;
          if (list.querySelector('[aria-busy="true"], .animate-pulse, .animate-spin')) {
            return false;
          }

          const cols = Array.from(list.children);
          if (cols.length < 2) return false;

          const leftLinks = Array.from(cols[0].querySelectorAll('a[href]')).filter(
            (a) => (a.textContent || '').trim().length > 10
          );
          const rightLinks = Array.from(cols[1].querySelectorAll('a[href]')).filter(
            (a) => (a.textContent || '').trim().length > 10
          );
          return leftLinks.length >= 1 && rightLinks.length >= 1;
        },
        undefined,
        { timeout: 30000 }
      ).catch(async (err) => {
        const diag = await page.evaluate(() => ({
          hasHeroLink: Boolean(document.querySelector('a[aria-label^="Read original article:"]')),
          leftSkeleton: Boolean(document.querySelector('[aria-label="Loading featured market news"]')),
          rightSkeleton: Boolean(document.querySelector('[aria-label="Loading compact market news"]')),
          generalSkeleton: Boolean(document.querySelector('[aria-label="Loading market news"]')),
          hasList: Boolean(document.querySelector('[role="list"][aria-label="Latest market news"]')),
          busyCount: document.querySelectorAll('[aria-busy="true"]').length,
          pulseCount: document.querySelectorAll('.animate-pulse').length,
        })).catch(() => null);
        throw new Error(
          `NEWS HUB did not reach full staged readiness within 30s (diag: ${JSON.stringify(diag)}). ${err instanceof Error ? err.message : String(err)}`
        );
      });

      await waitForFontsAndImages(page, 20000);
      await page.getByText('LATEST MARKET NEWS').first().scrollIntoViewIfNeeded();
      // Wait for CSS keyframe animation `quorixArticleReveal` (1.2s) on the featured article container to finish
      await page.waitForFunction(
        () => {
          const link = document.querySelector('a[aria-label^="Read original article:"]');
          if (!link) return false;
          const container = link.closest('div[style]') as HTMLElement | null;
          if (!container) return true; // Reduced motion / animation disabled (no inline style)
          const anims = container.getAnimations();
          if (anims.some((a) => a.playState === 'running' || a.pending)) {
            return false;
          }
          const clip = window.getComputedStyle(container).clipPath;
          if (!clip || clip === 'none') return true;
          const match = clip.match(/^inset\(([^)]+)\)$/);
          if (!match) return true;
          const parts = match[1].trim().split(/\s+/);
          // For inset(top right bottom left), check right inset is fully revealed (<= 0px)
          const rightRaw = parts[1] ?? parts[0] ?? '0px';
          if (rightRaw.includes('%') || rightRaw.includes('calc(')) {
            return false;
          }
          const rightPx = parseFloat(rightRaw);
          return Number.isFinite(rightPx) && rightPx <= 0;
        },
        undefined,
        { timeout: 15000 }
      );
      // Confirm headline DOM has settled across two checks
      const snapshotHeadlines = () =>
        page.evaluate(() => {
          const list = document.querySelector('[role="list"][aria-label="Latest market news"]');
          if (!list) return '';
          return Array.from(list.querySelectorAll('a[href]'))
            .map((a) => (a.textContent || '').trim())
            .join('|');
        });
      const firstSnap = await snapshotHeadlines();
      await page.waitForTimeout(300);
      const secondSnap = await snapshotHeadlines();
      if (!firstSnap || firstSnap !== secondSnap) {
        await page.waitForTimeout(500);
      }
    },
  },
  {
    id: 'QTV',
    command: 'QTV',
    filename: 'qtv.png',
    viewport: { width: 1200, height: 1600 },
    waitForReady: async (page) => {
      await waitForNoSpinners(page, 20000);
      await page.waitForFunction(
        () => /Bloomberg|CNBC|Yahoo|Fox Business|Schwab|CH|GUIDE|LIVE/i.test(document.body.innerText),
        { timeout: 20000 }
      );
      // Select a different broadcaster channel than the default first channel (Bloomberg Tech)
      const nextChannelBtn = page.locator('button[aria-label="Next news channel"]').first();
      if ((await nextChannelBtn.isVisible().catch(() => false)) && (await nextChannelBtn.isEnabled().catch(() => false))) {
        await nextChannelBtn.click();
        await page.waitForTimeout(400);
      }
      // Click the first playable video card in the QTV grid
      const videoCard = page.locator('button:has-text("AGO"), button:has-text("LIVE")').first();
      await videoCard.waitFor({ state: 'visible', timeout: 10000 });
      await videoCard.click();

      // Wait for YouTube iframe to mount
      await page.locator('iframe[src*="youtube.com"]').first().waitFor({ state: 'visible', timeout: 15000 });

      // Wait for 10s pre-roll intro to finish and black curtain to fade to opacity: 0 (YT.PlayerState.PLAYING)
      await page.waitForFunction(
        () => {
          const intro = document.querySelector('video[src="/videos/quorix-tv-intro.mp4"]');
          if (intro) return false;
          const unavailable = document.body.innerText.includes('This video is unavailable for embedded playback');
          if (unavailable) return true; // Let post-check throw clearly
          const curtain = document.querySelector('div[aria-hidden="true"].bg-black.pointer-events-none');
          if (!curtain) return false;
          return window.getComputedStyle(curtain).opacity === '0';
        },
        { timeout: 30000 }
      );

      const isUnavailable = await page.getByText('This video is unavailable for embedded playback').isVisible().catch(() => false);
      if (isUnavailable) {
        throw new Error('Selected QTV video is unavailable for embedded playback.');
      }

      // Move mouse away from the player and wait 10s for YouTube controls to auto-hide
      await page.mouse.move(10, 10);
      await page.waitForTimeout(10000);
    },
  },
  {
    id: 'QTV_EPG',
    command: 'QTV',
    filename: 'qtv-epg.png',
    viewport: { width: 1200, height: 1600 },
    waitForReady: async (page) => {
      await waitForNoSpinners(page, 20000);
      await page.waitForFunction(
        () => /Bloomberg|CNBC|Yahoo|Fox Business|Schwab|CH|GUIDE|LIVE/i.test(document.body.innerText),
        { timeout: 20000 }
      );

      // 2. Switch QTV to Guide / EPG mode so we can inspect all channel programming rows
      const guideToggle = page.locator('button[aria-label="Switch to Guide"]').first();
      if (await guideToggle.isVisible().catch(() => false)) {
        await guideToggle.click();
        await page.locator('button[aria-label="Switch to Channels"]').first().waitFor({ state: 'visible', timeout: 10000 });
      }

      // 3. Select the temporary test video (https://youtu.be/nW4iJ-i73w4) if available in EPG,
      //    otherwise fall back to a recognized company/ticker video title.
      const TEMP_TEST_VIDEO_ID = 'nW4iJ-i73w4';
      const TRACKED_MATCHERS: Array<{ ticker: string; pattern: string }> = [
        { ticker: 'AAPL', pattern: '\\b(apple|aapl)\\b' },
        { ticker: 'NVDA', pattern: '\\b(nvidia|nvda)\\b' },
        { ticker: 'TSLA', pattern: '\\b(tesla|tsla)\\b' },
        { ticker: 'MSFT', pattern: '\\b(microsoft|msft)\\b' },
        { ticker: 'GOOG', pattern: '\\b(google|alphabet|goog|googl)\\b' },
        { ticker: 'AMZN', pattern: '\\b(amazon|amzn)\\b' },
        { ticker: 'META', pattern: '\\b(meta|facebook)\\b' },
        { ticker: 'LULU', pattern: '\\b(lululemon|lulu)\\b' },
        { ticker: 'SNPS', pattern: '\\b(synopsys|snps)\\b' },
      ];

      const tempVideoBtn = page.locator(`[data-qtv-video-id="${TEMP_TEST_VIDEO_ID}"], button:has(img[src*="${TEMP_TEST_VIDEO_ID}"])`).first();
      let selection: { ticker: string; text: string; buttonIndex: number } | null = null;
      if (await tempVideoBtn.count() > 0) {
        const text = (await tempVideoBtn.innerText().catch(() => '')).trim().replace(/\s+/g, ' ').slice(0, 120);
        console.log(`  [QTV_EPG] Selected temporary test video ${TEMP_TEST_VIDEO_ID}: "${text}"`);
        await tempVideoBtn.click();
      } else {
        selection = await page.evaluate((matchers) => {
          const buttons = Array.from(document.querySelectorAll('button'));
          for (const m of matchers) {
            const re = new RegExp(m.pattern, 'i');
            const idx = buttons.findIndex((btn) => {
              const text = (btn.innerText || '').trim();
              return text.length > 10 && re.test(text) && !/TRACKED EQUITIES|TERMINAL COMMANDS/i.test(text);
            });
            if (idx !== -1) {
              return { ticker: m.ticker, text: (buttons[idx].innerText || '').trim().replace(/\s+/g, ' ').slice(0, 120), buttonIndex: idx };
            }
          }
          return null;
        }, TRACKED_MATCHERS);

        if (selection) {
          console.log(`  [QTV_EPG] Temporary test video ${TEMP_TEST_VIDEO_ID} not found in EPG; selected ${selection.ticker}: "${selection.text}"`);
          await page.locator('button').nth(selection.buttonIndex).click();
        } else {
          console.warn('  [QTV_EPG] No matching video found; falling back to first playable item.');
          const videoItem = page.locator('button:has-text("AGO"), button:has-text("LIVE")').first();
          await videoItem.waitFor({ state: 'visible', timeout: 10000 });
          await videoItem.click();
        }
      }

      // 4. Wait for YouTube iframe to mount and pre-roll intro curtain to fade out (actual playback started)
      const ytIframe = page.locator('iframe[src*="youtube.com"]').first();
      await ytIframe.waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForFunction(
        () => {
          const intro = document.querySelector('video[src="/videos/quorix-tv-intro.mp4"]');
          if (intro) return false;
          const unavailable = document.body.innerText.includes('This video is unavailable for embedded playback');
          if (unavailable) return true; // Let post-check throw clearly
          const curtain = document.querySelector('div[aria-hidden="true"].bg-black.pointer-events-none');
          if (!curtain) return true;
          return window.getComputedStyle(curtain).opacity === '0';
        },
        undefined,
        { timeout: 45000 }
      );

      const isUnavailable = await page.getByText('This video is unavailable for embedded playback').isVisible().catch(() => false);
      if (isUnavailable) {
        throw new Error('Selected QTV video is unavailable for embedded playback.');
      }

      // 5. Open the ticker sidebar if collapsed
      const showSidebarBtn = page.locator('button[aria-label="Show sidebar"]').first();
      if (await showSidebarBtn.count() > 0) {
        await showSidebarBtn.click({ force: true });
      }

      // Move mouse away from the player so YouTube controls auto-hide during the 20s wait
      await page.mouse.move(10, 10);

      // 7. Intentional 20-second wait after video playback starts so the ticker sidebar initializes and populates
      console.log('  [QTV_EPG] Playback confirmed; waiting 20s for ticker sidebar initialization...');
      await page.waitForTimeout(20000);

      // 8. Verify ticker sidebar visibility and populated content
      const trackedHeader = page.getByText(/TRACKED EQUITIES/i).first();
      try {
        await trackedHeader.waitFor({ state: 'visible', timeout: 15000 });
      } catch (err) {
        throw new Error(
          `QTV_EPG sidebar readiness failed: "TRACKED EQUITIES" header is not visible. ${err instanceof Error ? err.message : String(err)}`
        );
      }

      try {
        await page.waitForFunction(
          () => {
            const text = document.body.innerText;
            const idx = text.indexOf('TRACKED EQUITIES');
            if (idx === -1) return false;
            const section = text.slice(idx, idx + 800);
            const priceMatches = section.match(/\$\d+\.\d{2}/g);
            return Boolean(priceMatches && priceMatches.length >= 3);
          },
          undefined,
          { timeout: 15000 }
        );
      } catch (err) {
        throw new Error(
          `QTV_EPG sidebar readiness failed: ticker entries with live prices did not render. ${err instanceof Error ? err.message : String(err)}`
        );
      }

      const targetTicker = selection?.ticker ?? 'AAPL';
      const sidebarTicker = page.locator(`button:has-text("${targetTicker}"), div:has-text("TRACKED EQUITIES") >> text="${targetTicker}"`).first();
      if (!(await sidebarTicker.isVisible().catch(() => false))) {
        throw new Error(`QTV_EPG sidebar readiness failed: ticker "${targetTicker}" is not visible in the sidebar.`);
      }

      // 9. Confirm the EPG programming rows are populated below the player
      try {
        await page.waitForFunction(
          () => {
            const buttons = Array.from(document.querySelectorAll('button'));
            const epgButtons = buttons.filter((b) => /\d{1,2}:\d{2}|LIVE|Duration unavailable/i.test(b.innerText || ''));
            return epgButtons.length >= 6;
          },
          undefined,
          { timeout: 15000 }
        );
      } catch (err) {
        throw new Error(
          `QTV_EPG readiness failed: EPG programming rows are not sufficiently populated. ${err instanceof Error ? err.message : String(err)}`
        );
      }
    },
  },
  {
    id: 'HILO',
    command: 'HILO',
    filename: 'hilo.png',
    waitForReady: async (page: Page) => {
      await page.waitForFunction(
        () => /MARKET TAKEAWAY/i.test(document.body.innerText),
        { timeout: 15000 }
      );
      await waitForModuleContentReady(page, {
        moduleId: 'HILO',
        description: '3M closing net new highs chart SVG rendered with data path and completed line-draw animation',
        timeoutMs: 30000,
        predicate: () => {
          const headings = Array.from(document.querySelectorAll('div, span')).filter(
            (el) => el.childElementCount === 0 && /3M CLOSING NET NEW HIGHS/i.test(el.textContent || '')
          );
          const card = headings[0]?.closest('div.p-4') || document.body;
          if (card.querySelectorAll('.animate-pulse, .animate-spin').length > 0) {
            return false;
          }
          const svg = Array.from(card.querySelectorAll('svg')).find((el) => {
            const vb = el.getAttribute('viewBox') || '';
            const rect = el.getBoundingClientRect();
            return vb.startsWith('0 0 960 ') && rect.width > 100 && rect.height > 100;
          });
          if (!svg) return false;
          const seriesPaths = Array.from(svg.querySelectorAll('path')).filter(
            (p) => (p.getAttribute('d') || '').trim().length > 0
          );
          if (seriesPaths.length === 0) return false;
          const axisLabels = Array.from(svg.querySelectorAll('text')).filter(
            (t) => (t.textContent || '').trim().length > 0
          );
          if (axisLabels.length === 0) return false;
          const drawPaths = Array.from(svg.querySelectorAll('.hilo-line-draw'));
          if (drawPaths.some((p) => p.getAnimations().some((a) => a.playState === 'running'))) {
            return false;
          }
          return true;
        },
      });
    },
  },
  {
    id: 'CORR',
    command: 'CORR',
    filename: 'corr.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page);
      await page.waitForFunction(
        () => /CORRELATION|1\.00/i.test(document.body.innerText),
        { timeout: 15000 }
      );
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'PRM',
    command: 'PRM',
    filename: 'prm.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page);
      await page.waitForFunction(
        () => /PORTFOLIO|RISK|EXPOSURE|WEIGHT/i.test(document.body.innerText),
        { timeout: 15000 }
      );
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'HP',
    command: 'HP AAPL',
    filename: 'hp.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page, 25000);
      await page.locator('table').first().waitFor({ state: 'visible', timeout: 25000 });
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'DES',
    command: 'DES AAPL',
    filename: 'des.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page);
      await page.waitForFunction(
        () => /MARKET CAP|VALUATION|PREVIOUS CLOSE|APPLE/i.test(document.body.innerText),
        { timeout: 15000 }
      );
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'ANR',
    command: 'ANR AAPL',
    filename: 'anr.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page);
      await page.waitForFunction(
        () => /CONSENSUS|PRICE TARGET|BUY|HOLD/i.test(document.body.innerText),
        { timeout: 15000 }
      );
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'UA',
    command: 'UA',
    filename: 'ua.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page, 25000);
      await page.locator('table').first().waitFor({ state: 'visible', timeout: 25000 });
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'INST',
    command: 'INST AAPL',
    filename: 'inst.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page);
      await page.waitForFunction(
        () => /INSTITUTIONAL|13F|HOLDINGS|APPLE/i.test(document.body.innerText),
        { timeout: 15000 }
      );
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'OPTIONS',
    command: 'OPTIONS AAPL',
    filename: 'options.png',
    waitForReady: async (page) => {
      await page.waitForFunction(
        () =>
          !/LOADING OPTION CHAIN/i.test(document.body.innerText) &&
          /CALLS|PUTS|STRIKE/i.test(document.body.innerText),
        { timeout: 25000 }
      );
      await waitForNoSpinners(page, 10000);
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'CON',
    command: 'CON',
    filename: 'con.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page, 20000);
      await page.waitForFunction(
        () => {
          const text = document.body.innerText;
          return /CONGRESS|TX DATE|FILED|PELOSI|HOUSE/i.test(text) && document.querySelectorAll('table tbody tr').length > 0;
        },
        { timeout: 20000 }
      );
      await page.waitForTimeout(800);
    },
  },
  {
    id: 'CRNC',
    command: 'CRNC',
    filename: 'crnc.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page);
      await page.waitForFunction(
        () => /EUR\/USD|USD\/JPY|GBP\/USD|CURRENCIES/i.test(document.body.innerText),
        { timeout: 15000 }
      );
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'ECO',
    command: 'ECO',
    filename: 'eco.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page);
      await page.waitForFunction(
        () => /CPI|GDP|UNEMPLOYMENT|FED|ECONOMIC/i.test(document.body.innerText),
        { timeout: 15000 }
      );
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'POLY',
    command: 'POLY',
    filename: 'poly.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page);
      await page.waitForFunction(
        () => /POLYMARKET|PROBABILITY|VOLUME|LIQUIDITY/i.test(document.body.innerText),
        { timeout: 15000 }
      );
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'SETT',
    command: 'SETT',
    filename: 'sett.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page);
      await page.waitForFunction(
        () => /SETTINGS|API|GEMINI|FRED/i.test(document.body.innerText),
        { timeout: 10000 }
      );
      await page.waitForTimeout(400);
    },
  },
  {
    id: 'HELP',
    command: 'HELP',
    filename: 'help.png',
    waitForReady: async (page) => {
      await waitForNoSpinners(page);
      await page.waitForFunction(
        () => /USER MANUAL|COMMAND|SYNTAX|SHORTCUTS/i.test(document.body.innerText),
        { timeout: 10000 }
      );
      await page.waitForTimeout(400);
    },
  },
];

function isValidPng(buffer: Buffer): boolean {
  return buffer.length > 1024 && buffer.subarray(0, 8).equals(PNG_SIGNATURE);
}

export function isAskResponseComplete(state: {
  bodyText: string;
  initialLength: number;
  spinnerCount: number;
  pulseCount: number;
}): boolean {
  return (
    state.bodyText.length > state.initialLength + 200 &&
    state.spinnerCount === 0 &&
    state.pulseCount === 0
  );
}

export async function waitForModuleContentReady(
  page: Page,
  options: {
    moduleId: string;
    description: string;
    timeoutMs?: number;
    predicate: () => boolean;
  }
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 30000;
  try {
    await page.waitForFunction(options.predicate, undefined, { timeout: timeoutMs });
  } catch (err) {
    throw new Error(
      `${options.moduleId} failed content readiness (${options.description}) within ${timeoutMs}ms: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }
}

export type ScreenshotOrientation = 'landscape' | 'portrait';

export const ORIENTATION_VIEWPORTS: Record<ScreenshotOrientation, { width: number; height: number }> = {
  landscape: { width: 1440, height: 900 },
  portrait: { width: 1200, height: 1600 },
};

function printUsage(): void {
  const validScreens = SCREENS.map((s) => s.id).join(', ');
  console.log(`Usage: npm run screenshots [-- --help] [-- --screen=<NAME>] [-- --orientation=<landscape|portrait>]

Options:
  --help                          Show this help message and exit without capturing
  --screen=<NAME>                 Capture only the specified screen
                                  Valid screens: ${validScreens}
  --orientation=<landscape|portrait>
                                  Viewport orientation (default: portrait 1200x1600; landscape 1440x900)`);
}

export function parseArgs(argv: string[]): {
  help: boolean;
  screenId?: string;
  orientation: ScreenshotOrientation;
} {
  let help = false;
  let screenId: string | undefined;
  let orientation: ScreenshotOrientation = 'portrait';

  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg.startsWith('--screen=')) {
      screenId = arg.slice('--screen='.length).trim().toUpperCase();
    } else if (arg.startsWith('--orientation=')) {
      const value = arg.slice('--orientation='.length).trim().toLowerCase();
      if (value !== 'landscape' && value !== 'portrait') {
        throw new Error(`Invalid orientation "${value}". Supported values: portrait, landscape.`);
      }
      orientation = value;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { help, screenId, orientation };
}

async function main(): Promise<void> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    printUsage();
    process.exit(1);
  }
  const { help, screenId, orientation } = parsed;
  if (help) {
    printUsage();
    process.exit(0);
  }

  let targetScreens = SCREENS;
  if (screenId !== undefined) {
    const match = SCREENS.find((s) => s.id.toUpperCase() === screenId);
    if (!match) {
      console.error(`Error: Unknown screen "${screenId}".`);
      console.error(`Valid screens: ${SCREENS.map((s) => s.id).join(', ')}`);
      process.exit(1);
    }
    targetScreens = [match];
  }
  // Verify application is reachable before launching browser
  try {
    const res = await fetch(BASE_URL);
    if (!res.ok) {
      console.error(`Error: ${BASE_URL} responded with status ${res.status}`);
      process.exit(1);
    }
  } catch (err) {
    console.error(`Error: Cannot connect to ${BASE_URL}. Ensure the QUORIX server is running (npm run dev).`);
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const viewport = ORIENTATION_VIEWPORTS[orientation];
  const hasExplicitOrientation = process.argv.slice(2).some((arg) => arg.startsWith('--orientation='));
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  const failures: string[] = [];

  try {
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.locator('header form input').first().waitFor({ state: 'visible', timeout: 15000 });

    for (const screen of targetScreens) {
      const targetPath = path.join(OUTPUT_DIR, screen.filename);
      try {
        const screenViewport = hasExplicitOrientation ? viewport : (screen.viewport ?? viewport);
        await page.setViewportSize(screenViewport);
        console.log(`Capturing ${screen.id} (${screen.command}) -> docs/screenshots/${screen.filename}...`);
        await runTerminalCommand(page, screen.command);
        await screen.waitForReady(page);
        await disableYouTubeCaptions(page);

        const buffer = await page.screenshot({ type: 'png', fullPage: false });
        if (!isValidPng(buffer)) {
          throw new Error(`Captured buffer for ${screen.id} is not a valid non-empty PNG.`);
        }

        // Atomic write: only replace existing file after valid capture
        const tmpPath = `${targetPath}.tmp`;
        fs.writeFileSync(tmpPath, buffer);
        fs.renameSync(tmpPath, targetPath);
        console.log(`  [OK] ${screen.id} saved (${buffer.length} bytes)`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`  [FAIL] ${screen.id}: ${msg}`);
        failures.push(`${screen.id}: ${msg}`);
      }
    }
  } finally {
    await browser.close();
  }

  if (failures.length > 0) {
    console.error(`\nScreenshot capture completed with ${failures.length} failure(s):`);
    for (const f of failures) {
      console.error(`  - ${f}`);
    }
    process.exit(1);
  }

  console.log(`\nAll ${targetScreens.length} screenshot(s) captured successfully in docs/screenshots/.`);
}

if (process.argv[1]?.endsWith('capture-screenshots.ts')) {
  main();
}
