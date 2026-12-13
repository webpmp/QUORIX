export interface QiStatusEntry {
  steps: Array<{ label: string; at: number }>;
  current: string;
  updatedAt: number;
}

const STATUS_TTL_MS = 2 * 60 * 1000;
const MAX_ENTRIES = 500;

const ALLOWED_STEP_RE =
  /^(PLANNING|IDENTIFYING REQUEST SCOPE|CREATING OVERVIEW|RETRIEVING [A-Z0-9 &_-]+|PLANNED · [A-Z0-9, ·_-]+|DATA PULLED · [A-Z0-9, ·_-]+|SEARCHING THE WEB|GEMINI LIMIT REACHED, SWITCHED TO LOCAL|ANALYZING FINANCIAL DATA|GENERATING ANALYSIS|ASKING (?:GEMINI|LOCAL) · [A-Za-z0-9._:/-]+|CHECKING NUMBERS|VERIFYING NUMBERS)$/;

export function sanitizeStatusLabel(raw: string): string {
  const cleaned = (raw || '').trim();
  if (ALLOWED_STEP_RE.test(cleaned)) {
    return cleaned;
  }
  return 'PLANNING';
}

export class QiStatusTracker {
  private map = new Map<string, QiStatusEntry>();

  prune(nowMs = Date.now()): void {
    for (const [id, entry] of this.map.entries()) {
      if (nowMs - entry.updatedAt > STATUS_TTL_MS) {
        this.map.delete(id);
      }
    }
    if (this.map.size > MAX_ENTRIES) {
      const oldest = Array.from(this.map.entries()).sort((a, b) => a[1].updatedAt - b[1].updatedAt);
      for (let i = 0; i < oldest.length - MAX_ENTRIES; i++) {
        this.map.delete(oldest[i][0]);
      }
    }
  }

  emit(requestId: string | undefined, rawLabel: string, nowMs = Date.now()): void {
    if (!requestId || typeof requestId !== 'string' || requestId.length > 64) return;
    this.prune(nowMs);
    const label = sanitizeStatusLabel(rawLabel);
    const existing = this.map.get(requestId);
    if (existing) {
      if (existing.current !== label) {
        existing.steps.push({ label, at: nowMs });
        existing.current = label;
      }
      existing.updatedAt = nowMs;
    } else {
      this.map.set(requestId, {
        steps: [{ label, at: nowMs }],
        current: label,
        updatedAt: nowMs,
      });
    }
  }

  get(requestId: string, nowMs = Date.now()): QiStatusEntry | null {
    this.prune(nowMs);
    const entry = this.map.get(requestId);
    if (!entry) return null;
    if (nowMs - entry.updatedAt > STATUS_TTL_MS) {
      this.map.delete(requestId);
      return null;
    }
    return entry;
  }

  size(): number {
    return this.map.size;
  }
}

export const qiStatusTracker = new QiStatusTracker();
