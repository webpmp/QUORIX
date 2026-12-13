export const QTV_PROGRESS_STORAGE_KEY = 'quorix_tv_video_progress_v1';

export interface VideoWatchProgress {
  currentTimeSeconds: number;
  durationSeconds: number;
  percent: number;
  completed: boolean;
  updatedAt: number;
}

export type QtvProgressMap = Record<string, VideoWatchProgress>;

export function computeVideoProgressUpdate(
  prev: VideoWatchProgress | undefined,
  input: {
    currentTimeSeconds: number;
    durationSeconds: number;
    ended?: boolean;
    nowMs?: number;
  }
): VideoWatchProgress | null {
  const { currentTimeSeconds, durationSeconds, ended = false, nowMs = Date.now() } = input;
  const hasValidDuration =
    typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0;

  if (!hasValidDuration) {
    if (ended && prev) {
      return {
        ...prev,
        percent: 100,
        completed: true,
        updatedAt: nowMs,
      };
    }
    return prev ?? null;
  }

  const safeTime =
    typeof currentTimeSeconds === 'number' && Number.isFinite(currentTimeSeconds)
      ? Math.max(0, Math.min(durationSeconds, currentTimeSeconds))
      : 0;

  const rawPercent = Math.min(100, Math.max(0, (safeTime / durationSeconds) * 100));
  const completed = Boolean(prev?.completed) || Boolean(ended) || rawPercent >= 98;
  const percent = completed ? 100 : rawPercent;

  return {
    currentTimeSeconds: safeTime,
    durationSeconds,
    percent,
    completed,
    updatedAt: nowMs,
  };
}

export function loadQtvProgressStore(): QtvProgressMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(QTV_PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { videos?: unknown };
    if (!parsed || typeof parsed !== 'object' || !parsed.videos || typeof parsed.videos !== 'object') {
      return {};
    }
    const result: QtvProgressMap = {};
    for (const [videoId, entry] of Object.entries(parsed.videos as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Partial<VideoWatchProgress>;
      if (
        typeof e.currentTimeSeconds === 'number' &&
        Number.isFinite(e.currentTimeSeconds) &&
        typeof e.durationSeconds === 'number' &&
        Number.isFinite(e.durationSeconds) &&
        e.durationSeconds > 0 &&
        typeof e.percent === 'number' &&
        Number.isFinite(e.percent)
      ) {
        result[videoId] = {
          currentTimeSeconds: e.currentTimeSeconds,
          durationSeconds: e.durationSeconds,
          percent: Math.min(100, Math.max(0, e.percent)),
          completed: Boolean(e.completed),
          updatedAt: typeof e.updatedAt === 'number' ? e.updatedAt : 0,
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveQtvProgressStore(map: QtvProgressMap): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      QTV_PROGRESS_STORAGE_KEY,
      JSON.stringify({ version: 1, videos: map })
    );
  } catch {
    // Ignore storage errors
  }
}
