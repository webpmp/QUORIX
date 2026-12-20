import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright';

const BASE_URL = 'http://localhost:3000/';
const FIXTURE_PATH = path.resolve(process.cwd(), 'tests/fixtures/pattern-detection-baseline.json');

interface StateDef {
  id: string;
  viewport: { width: number; height: number };
  setup: (page: Page) => Promise<void>;
}

const openPatterns = async (page: Page) => {
  await page.getByRole('button', { name: /STUDIES/i }).click();
  await page.waitForTimeout(300);
  const patBtn = page.getByText('PATTERNS', { exact: true }).first();
  if (await patBtn.isVisible().catch(() => false)) {
    await patBtn.click();
    await page.waitForTimeout(200);
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
};

const openAllStudies = async (page: Page) => {
  await page.getByRole('button', { name: /STUDIES/i }).click();
  await page.waitForTimeout(300);
  for (const name of ['PATTERNS', 'MACD', 'CCI', 'BOLL', 'SMA', 'EMA', 'VWAP']) {
    const el = page.getByText(name, { exact: true }).first();
    if (await el.isVisible().catch(() => false)) {
      await el.click().catch(() => {});
      await page.waitForTimeout(100);
    }
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
};

const hoverCenter = async (page: Page) => {
  const svg = page.locator('svg').first();
  const box = await svg.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.3);
    await page.waitForTimeout(400);
  }
};

const states: StateDef[] = [
  {
    id: 'aapl-6m-patterns',
    viewport: { width: 1440, height: 900 },
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(1000);
      await openPatterns(page);
    },
  },
  {
    id: 'all-studies',
    viewport: { width: 1440, height: 900 },
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(1000);
      await openAllStudies(page);
    },
  },
  {
    id: 'hover',
    viewport: { width: 1440, height: 900 },
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(1000);
      await openPatterns(page);
      await hoverCenter(page);
    },
  },
  {
    id: 'intraday',
    viewport: { width: 1440, height: 900 },
    setup: async (page) => {
      const btn = page.getByRole('button', { name: '1D', exact: true });
      if (await btn.isVisible().catch(() => false)) await btn.click();
      await page.waitForTimeout(1000);
      await openPatterns(page);
    },
  },
  {
    id: 'hover-intraday',
    viewport: { width: 1440, height: 900 },
    setup: async (page) => {
      const btn = page.getByRole('button', { name: '1D', exact: true });
      if (await btn.isVisible().catch(() => false)) await btn.click();
      await page.waitForTimeout(1000);
      await openPatterns(page);
      await hoverCenter(page);
    },
  },
  {
    id: 'header-narrow-all-studies',
    viewport: { width: 1440, height: 900 },
    setup: async (page) => {
      await page.getByRole('button', { name: '6M', exact: true }).click();
      await page.waitForTimeout(1000);
      await openAllStudies(page);
      await page.evaluate(`(() => {
        const svg = document.querySelector('g.gp-patterns-overlay')?.closest('svg') || document.querySelector('svg');
        const container = svg?.closest('.flex-col') || svg?.parentElement;
        if (container) { container.style.width = '664px'; container.style.maxWidth = '664px'; }
      })()`);
      await page.waitForTimeout(400);
    },
  },
];

async function main() {
  const browser = await chromium.launch({ headless: true });
  const snapshot: Record<string, any[]> = {};

  const baseline = fs.existsSync(FIXTURE_PATH)
    ? JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'))
    : null;
  const failures: string[] = [];

  for (const s of states) {
    const context = await browser.newContext({ viewport: s.viewport });
    const page = await context.newPage();
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const input = page.locator('input').first();
    if (await input.isVisible().catch(() => false)) {
      await input.click().catch(() => {});
      await input.fill('GP AAPL');
      await input.press('Enter');
      await page.waitForTimeout(2000);
    }
    await s.setup(page);
    await page.waitForTimeout(500);

    const result: any = await page.evaluate(`(() => {
      const stateId = ${JSON.stringify(s.id)};
      const overlay = document.querySelector('g.gp-patterns-overlay');
      const svg = overlay ? overlay.closest('svg') : document.querySelector('svg');
      const svgRect = svg ? svg.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };

      function toRect(el) {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
          x: r.left - svgRect.left,
          y: r.top - svgRect.top,
          w: r.width,
          h: r.height,
        };
      }

      function rectsOverlap(a, b, pad) {
        const p = pad || 0;
        return a && b && a.w > 0 && a.h > 0 && b.w > 0 && b.h > 0 &&
          a.x - p < b.x + b.w && a.x + a.w + p > b.x &&
          a.y - p < b.y + b.h && a.y + a.h + p > b.y;
      }

      function segIntersectsRect(x1, y1, x2, y2, r, pad) {
        const p = pad || 0;
        const minX = r.x - p, maxX = r.x + r.w + p, minY = r.y - p, maxY = r.y + r.h + p;
        // Quick reject
        if (Math.max(x1, x2) < minX || Math.min(x1, x2) > maxX ||
            Math.max(y1, y2) < minY || Math.min(y1, y2) > maxY) return false;
        // Check endpoints inside
        if ((x1 >= minX && x1 <= maxX && y1 >= minY && y1 <= maxY) ||
            (x2 >= minX && x2 <= maxX && y2 >= minY && y2 <= maxY)) return true;
        // Sample along segment (deterministic, fast)
        const steps = 20;
        for (let i = 1; i < steps; i++) {
          const t = i / steps;
          const x = x1 + (x2 - x1) * t;
          const y = y1 + (y2 - y1) * t;
          if (x >= minX && x <= maxX && y >= minY && y <= maxY) return true;
        }
        return false;
      }

      const plotRight = svgRect.width - 68;
      // Collect visible candle bodies (rects inside plot, excluding overlay and full-height transparent hit targets)
      const candleBodies = svg
        ? Array.from(svg.querySelectorAll('rect'))
            .filter(r => {
              if (overlay && overlay.contains(r)) return false;
              const fill = (r.getAttribute('fill') || '').toLowerCase();
              const fillOp = parseFloat(r.getAttribute('fill-opacity') || '1');
              const op = parseFloat(r.getAttribute('opacity') || '1');
              if (fill === 'transparent' || fill === 'none' || fillOp === 0 || op === 0) return false;
              return true;
            })
            .map(r => toRect(r))
            .filter(r => r && r.w > 1 && r.w <= 20 && r.h >= 1 && r.h < svgRect.height * 0.45 && r.x >= 0 && r.x + r.w <= plotRight && r.y < svgRect.height * 0.65)
            .sort((a, b) => a.x - b.x)
        : [];

      // Collect candle wicks in the same bounding-client-rect coordinate space as labels/bodies
      const candleWicks = svg
        ? Array.from(svg.querySelectorAll('line'))
            .filter(l => (!overlay || !overlay.contains(l)))
            .map(l => toRect(l))
            .filter(r => r && r.w <= 2 && r.h > 1 && r.x >= 0 && r.x <= plotRight && r.y < svgRect.height * 0.65)
        : [];

      function nearestBarIndex(cx) {
        if (candleBodies.length === 0) return -1;
        let best = 0;
        let bestDist = Infinity;
        for (let i = 0; i < candleBodies.length; i++) {
          const bcx = candleBodies[i].x + candleBodies[i].w / 2;
          const d = Math.abs(bcx - cx);
          if (d < bestDist) { bestDist = d; best = i; }
        }
        return best;
      }

      const patterns = [];
      const labels = [];
      const zones = [];
      const segments = [];

      if (overlay) {
        const groups = Array.from(overlay.children).filter(c => c.tagName.toLowerCase() === 'g');
        groups.forEach((g, idx) => {
          const textEl = g.querySelector('text');
          const polyEl = g.querySelector('polygon');
          const zoneEl = g.querySelector('rect');
          const lineEls = Array.from(g.querySelectorAll('line[stroke-dasharray]'));
          const pathEls = Array.from(g.querySelectorAll('path'));
          const labelRect = toRect(textEl);
          const markerRect = toRect(polyEl);
          const zoneRect = toRect(zoneEl);
          const labelText = textEl && textEl.textContent ? textEl.textContent.trim() : null;

          // Infer direction from polygon points
          let direction = 'neutral';
          if (polyEl) {
            const pts = (polyEl.getAttribute('points') || '').trim().split(/\s+/).map(p => p.split(',').map(Number));
            if (pts.length === 3) {
              // If apex (unique y) is above base, bullish (pointing up); else bearish (pointing down)
              const ys = pts.map(p => p[1]).sort((a, b) => a - b);
              direction = (ys[1] - ys[0] > ys[2] - ys[1]) ? 'bullish' : 'bearish';
            }
          }

          if (labelRect) labels.push({ idx, labelText, rect: labelRect });
          if (zoneRect) {
            const alpha = parseFloat(zoneEl.getAttribute('fill-opacity') || '0.08');
            zones.push({ idx, rect: zoneRect, alpha });
          }
          lineEls.forEach(l => {
            segments.push({
              idx,
              x1: parseFloat(l.getAttribute('x1') || '0'),
              y1: parseFloat(l.getAttribute('y1') || '0'),
              x2: parseFloat(l.getAttribute('x2') || '0'),
              y2: parseFloat(l.getAttribute('y2') || '0'),
            });
          });
          pathEls.forEach(p => {
            const d = p.getAttribute('d') || '';
            const m = d.match(/M\s*([-\d.]+),([-\d.]+)\s*L\s*([-\d.]+),([-\d.]+)/);
            if (m) {
              segments.push({ idx, x1: parseFloat(m[1]), y1: parseFloat(m[2]), x2: parseFloat(m[3]), y2: parseFloat(m[4]) });
            }
          });

          const gRect = toRect(g);
          const startBarIndex = gRect ? nearestBarIndex(gRect.x) : -1;
          const endBarIndex = gRect ? nearestBarIndex(gRect.x + gRect.w) : -1;

          patterns.push({
            id: g.getAttribute('data-pattern-id') || ('p' + idx),
            type: g.getAttribute('data-pattern-type') || labelText || 'unknown',
            key: g.getAttribute('data-pattern-key') || undefined,
            direction: g.getAttribute('data-pattern-direction') || direction,
            confidence: g.getAttribute('data-pattern-confidence') !== null ? Number(g.getAttribute('data-pattern-confidence')) : undefined,
            startBarIndex: g.getAttribute('data-pattern-start') !== null ? Number(g.getAttribute('data-pattern-start')) : startBarIndex,
            endBarIndex: g.getAttribute('data-pattern-end') !== null ? Number(g.getAttribute('data-pattern-end')) : endBarIndex,
          });
        });
      }

      // Metrics
      let labelVsTrendline = 0;
      for (const l of labels) {
        for (const seg of segments) {
          if (segIntersectsRect(seg.x1, seg.y1, seg.x2, seg.y2, l.rect, 2)) labelVsTrendline++;
        }
      }

      let labelVsZone = 0;
      for (const l of labels) {
        for (const z of zones) {
          if (rectsOverlap(l.rect, z.rect, 0)) labelVsZone++;
        }
      }

      let trendlineCrossingCandleBodies = 0;
      const crossedCandleSet = new Set();
      for (const seg of segments) {
        for (let i = 0; i < candleBodies.length; i++) {
          if (segIntersectsRect(seg.x1, seg.y1, seg.x2, seg.y2, candleBodies[i], 0)) {
            trendlineCrossingCandleBodies++;
            crossedCandleSet.add(i);
          }
        }
      }
      const pctVisibleCandlesCrossed = candleBodies.length > 0
        ? Math.round((crossedCandleSet.size / candleBodies.length) * 1000) / 10
        : 0;

      const zoneCoveredCandles = { '1': 0, '2': 0, '3+': 0 };
      let maxCombinedZoneAlpha = 0;
      for (const c of candleBodies) {
        const covering = zones.filter(z => rectsOverlap(c, z.rect, 0));
        if (covering.length === 1) zoneCoveredCandles['1']++;
        else if (covering.length === 2) zoneCoveredCandles['2']++;
        else if (covering.length >= 3) zoneCoveredCandles['3+']++;
        if (covering.length > 0) {
          const combined = 1 - covering.reduce((acc, z) => acc * (1 - z.alpha), 1);
          if (combined > maxCombinedZoneAlpha) maxCombinedZoneAlpha = combined;
        }
      }
      maxCombinedZoneAlpha = Math.round(maxCombinedZoneAlpha * 1000) / 1000;

      let labelVsCandleBody = 0;
      let labelVsCandleWick = 0;
      let sampleOverlap = null;
      for (const l of labels) {
        const hitBody = candleBodies.find(c => rectsOverlap(l.rect, c, 0));
        const hitWick = candleWicks.find(w => rectsOverlap(l.rect, w, 0));
        if (hitBody) labelVsCandleBody++;
        if (hitWick) labelVsCandleWick++;
        if (!sampleOverlap && hitBody) {
          sampleOverlap = { label: l.labelText, labelRect: l.rect, bodyRect: hitBody, wickRect: hitWick || null };
        }
      }

      // Worst 3 clusters by bar index range (sort patterns by endBarIndex and group within 20 bars)
      const sorted = patterns.slice().sort((a, b) => a.endBarIndex - b.endBarIndex);
      const clusters = [];
      for (const p of sorted) {
        const last = clusters[clusters.length - 1];
        if (last && p.startBarIndex <= last.endBar + 15) {
          last.endBar = Math.max(last.endBar, p.endBarIndex);
          last.count++;
          last.types.push(p.type);
        } else {
          clusters.push({ startBar: p.startBarIndex, endBar: p.endBarIndex, count: 1, types: [p.type] });
        }
      }
      const worstClusters = clusters.sort((a, b) => b.count - a.count).slice(0, 3);

      // Gate checks: halo, trendline opacity, label-vs-label, label-vs-legend, label-vs-pill, outside-plot
      let labelsMissingHalo = 0;
      let maxTrendlineOpacity = 0;
      if (overlay) {
        Array.from(overlay.querySelectorAll('text')).forEach(t => {
          const po = t.getAttribute('paint-order') || '';
          const sw = parseFloat(t.getAttribute('stroke-width') || '0');
          if (!po.includes('stroke') || sw < 2) labelsMissingHalo++;
        });
        Array.from(overlay.querySelectorAll('line[stroke-dasharray]')).forEach(l => {
          const op = parseFloat(l.getAttribute('opacity') || '1');
          if (op > maxTrendlineOpacity) maxTrendlineOpacity = op;
        });
      }

      let labelVsLabel = 0;
      for (let i = 0; i < labels.length; i++) {
        for (let j = i + 1; j < labels.length; j++) {
          if (rectsOverlap(labels[i].rect, labels[j].rect, 0)) labelVsLabel++;
        }
      }

      const legendRects = svg
        ? Array.from(svg.querySelectorAll('text'))
            .filter(t => !overlay || !overlay.contains(t))
            .map(t => toRect(t))
            .filter(r => r && r.y >= 0 && r.y < 32)
        : [];
      let labelVsLegend = 0;
      for (const l of labels) {
        if (legendRects.some(leg => rectsOverlap(l.rect, leg, 0))) labelVsLegend++;
      }

      const pillRects = svg
        ? Array.from(svg.querySelectorAll('rect'))
            .filter(r => !overlay || !overlay.contains(r))
            .map(r => ({ rect: toRect(r), fill: (r.getAttribute('fill') || '').toLowerCase() }))
            .filter(p => p.rect && (p.fill.includes('f59e0b') || p.fill.includes('fbbf24') || p.fill.includes('d97706')))
            .map(p => p.rect)
        : [];
      let labelVsAxisPill = 0;
      for (const l of labels) {
        if (pillRects.some(p => rectsOverlap(l.rect, p, 0))) labelVsAxisPill++;
      }

      let labelOutsidePlot = 0;
      for (const l of labels) {
        if (l.rect.x < 0 || l.rect.y < 0 || l.rect.x + l.rect.w > plotRight || l.rect.y + l.rect.h > svgRect.height) {
          labelOutsidePlot++;
        }
      }

      const tooltipCount = overlay ? overlay.querySelectorAll('[data-pattern-tooltip]').length : 0;
      const leaderLines = overlay
        ? Array.from(overlay.querySelectorAll('line')).filter(l => !l.getAttribute('stroke-dasharray')).length
        : 0;

      return {
        state: stateId,
        svgWidth: Math.round(svgRect.width),
        labelCount: labels.length,
        tooltipCount,
        visibleCandles: candleBodies.length,
        patterns,
        metrics: {
          labelVsLabel,
          labelVsAxisPill,
          labelVsLegend,
          labelOutsidePlot,
          labelVsTrendline,
          leaderLines,
          labelVsZone,
          trendlineCrossingCandleBodies,
          pctVisibleCandlesCrossed,
          zoneCoveredCandles,
          labelVsCandleBody,
          labelVsCandleWick,
          maxCombinedZoneAlpha,
          labelsMissingHalo,
          maxTrendlineOpacity: Math.round(maxTrendlineOpacity * 1000) / 1000,
        },
        sampleOverlap,
        worstClusters,
      };
    })()`);

    snapshot[s.id] = result.patterns;
    console.log(`=== STATE: ${s.id} (svgWidth=${result.svgWidth}, labelCount=${result.labelCount}, tooltips=${result.tooltipCount}, visibleCandles=${result.visibleCandles}) ===`);
    console.log(JSON.stringify({ metrics: result.metrics, sampleOverlap: result.sampleOverlap, worstClusters: result.worstClusters }));

    // Gate assertions
    const m = result.metrics;
    if (m.labelVsLabel > 0) failures.push(`${s.id}: labelVsLabel=${m.labelVsLabel} > 0`);
    if (m.labelVsAxisPill > 0) failures.push(`${s.id}: labelVsAxisPill=${m.labelVsAxisPill} > 0`);
    if (m.labelVsLegend > 0) failures.push(`${s.id}: labelVsLegend=${m.labelVsLegend} > 0`);
    if (m.labelOutsidePlot > 0) failures.push(`${s.id}: labelOutsidePlot=${m.labelOutsidePlot} > 0`);
    if (m.labelVsTrendline > 1) failures.push(`${s.id}: labelVsTrendline=${m.labelVsTrendline} > 1`);
    if (m.leaderLines > 2) failures.push(`${s.id}: leaderLines=${m.leaderLines} > 2`);
    if (m.labelsMissingHalo > 0) failures.push(`${s.id}: labelsMissingHalo=${m.labelsMissingHalo} > 0`);
    if (m.maxTrendlineOpacity > 0.541) failures.push(`${s.id}: maxTrendlineOpacity=${m.maxTrendlineOpacity} > 0.54`);
    if (baseline && baseline[s.id]) {
      const expIds = baseline[s.id].map((p: any) => p.id).join(',');
      const actIds = result.patterns.map((p: any) => p.id).join(',');
      if (expIds !== actIds) failures.push(`${s.id}: detection mismatch vs fixture`);
    }

    await context.close();
  }

  await browser.close();
  if (failures.length > 0) {
    console.error('CENSUS GATE FAILED:\n' + failures.map((f) => '  - ' + f).join('\n'));
    process.exit(1);
  }
  console.log('CENSUS GATE PASSED: all 6 states within thresholds and match detection fixture.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
