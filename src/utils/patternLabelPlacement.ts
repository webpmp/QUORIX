export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SideHint = 'above' | 'below';

export interface PatternLabelInput {
  id: string;
  anchor: Point;
  size: { w: number; h: number };
  priority: number;
  side: SideHint;
  markerRect?: Rect;
}

export interface LeaderLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  strokeWidth: 1;
}

export interface PlacedPatternLabel {
  id: string;
  hidden: boolean;
  rect?: Rect;
  leaderLine?: LeaderLine;
}

export interface PlacePatternLabelsOptions {
  labelGap?: number;
  obstacleGap?: number;
  tierStep?: number;
  tiers?: number;
  nudgesX?: number[];
  leaderThreshold?: number;
  gutterRight?: number;
  markerSize?: number;
  anchorOffset?: number;
}

function rectsOverlapWithGap(a: Rect, b: Rect, gap: number): boolean {
  return (
    a.x < b.x + b.w + gap &&
    a.x + a.w + gap > b.x &&
    a.y < b.y + b.h + gap &&
    a.y + a.h + gap > b.y
  );
}

function isInsideBounds(rect: Rect, bounds: Rect, gutterRight: number): boolean {
  const rightLimit = bounds.x + bounds.w - gutterRight;
  return (
    rect.x >= bounds.x &&
    rect.y >= bounds.y &&
    rect.x + rect.w <= rightLimit &&
    rect.y + rect.h <= bounds.y + bounds.h
  );
}

function nearestPointOnRect(p: Point, r: Rect): Point {
  return {
    x: Math.max(r.x, Math.min(p.x, r.x + r.w)),
    y: Math.max(r.y, Math.min(p.y, r.y + r.h)),
  };
}

function buildCandidates(
  item: PatternLabelInput,
  tierStep: number,
  tiers: number,
  nudgesX: number[],
  anchorOffset: number
): Rect[] {
  const opposite: SideHint = item.side === 'above' ? 'below' : 'above';
  const sides: SideHint[] = [item.side, opposite];
  const candidates: Rect[] = [];

  for (let tier = 0; tier <= tiers; tier++) {
    for (const side of sides) {
      for (const dx of nudgesX) {
        const x = item.anchor.x - item.size.w / 2 + dx;
        const y =
          side === 'above'
            ? item.anchor.y - anchorOffset - item.size.h - tier * tierStep
            : item.anchor.y + anchorOffset + tier * tierStep;
        candidates.push({ x, y, w: item.size.w, h: item.size.h });
      }
    }
  }

  return candidates;
}

/**
 * Pure deterministic pattern label placement engine.
 * - Processes items in priority order as given (highest first).
 * - Tries preferred side, opposite side, up to 3 vertical tiers (12px step), and horizontal nudges.
 * - Enforces minimum 4px gap between labels and 3px gap from markers/obstacles.
 * - Keeps labels fully inside `bounds` (excluding optional `gutterRight`).
 * - Emits a 1px leader line when displaced > 8px from the anchor.
 * - Hides (`hidden: true`) rather than overlapping if no candidate fits.
 */
export function placePatternLabels(
  items: readonly PatternLabelInput[],
  bounds: Rect,
  obstacles: readonly Rect[] = [],
  options: PlacePatternLabelsOptions = {}
): PlacedPatternLabel[] {
  const labelGap = options.labelGap ?? 4;
  const obstacleGap = options.obstacleGap ?? 3;
  const tierStep = options.tierStep ?? 12;
  const tiers = options.tiers ?? 3;
  const nudgesX = options.nudgesX ?? [0, 8, -8, 16, -16];
  const leaderThreshold = options.leaderThreshold ?? 8;
  const gutterRight = options.gutterRight ?? 0;
  const markerSize = options.markerSize ?? 10;
  const anchorOffset = options.anchorOffset ?? markerSize / 2 + obstacleGap + 1;

  const markerRects: Rect[] = items.map(
    (item) =>
      item.markerRect ?? {
        x: item.anchor.x - markerSize / 2,
        y: item.anchor.y - markerSize / 2,
        w: markerSize,
        h: markerSize,
      }
  );

  const placedRects: Rect[] = [];
  const results: PlacedPatternLabel[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const candidates = buildCandidates(item, tierStep, tiers, nudgesX, anchorOffset);

    let chosen: Rect | undefined;
    for (const cand of candidates) {
      if (!isInsideBounds(cand, bounds, gutterRight)) continue;
      if (placedRects.some((p) => rectsOverlapWithGap(cand, p, labelGap))) continue;
      if (obstacles.some((o) => rectsOverlapWithGap(cand, o, obstacleGap))) continue;
      if (markerRects.some((m) => rectsOverlapWithGap(cand, m, obstacleGap))) continue;
      chosen = cand;
      break;
    }

    if (!chosen) {
      results.push({ id: item.id, hidden: true });
      continue;
    }

    placedRects.push(chosen);
    const defaultRect = candidates[0];
    const dispX = chosen.x - defaultRect.x;
    const dispY = chosen.y - defaultRect.y;
    const dist = Math.hypot(dispX, dispY);

    const out: PlacedPatternLabel = {
      id: item.id,
      hidden: false,
      rect: chosen,
    };

    if (dist > leaderThreshold) {
      const edgePt = nearestPointOnRect(item.anchor, chosen);
      out.leaderLine = {
        x1: item.anchor.x,
        y1: item.anchor.y,
        x2: edgePt.x,
        y2: edgePt.y,
        strokeWidth: 1,
      };
    }

    results.push(out);
  }

  return results;
}
