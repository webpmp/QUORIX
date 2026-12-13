import type { QuorixTvVideo } from '../components/quorixTvTypes';

export function isReliableDuration(duration: unknown): duration is number {
  return typeof duration === 'number' && Number.isFinite(duration) && duration > 0;
}

export interface ProjectedProgramBlock {
  videoId: string;
  video: QuorixTvVideo;
  startMs: number | null;
  endMs: number | null;
  durationSeconds: number | null;
  isCurrent: boolean;
  isIndeterminate: boolean;
}

export interface ProjectChannelScheduleInput {
  broadcasterId: string;
  videos: QuorixTvVideo[];
  currentVideoId: string | null;
  currentBroadcasterId: string | null;
  currentTimeSeconds: number;
  nowMs: number;
}

/**
 * Projects a broadcaster's recorded video queue onto timeline timestamps starting at nowMs.
 * Preserves original queue order and never fabricates durations or downstream times
 * once an indeterminate duration is encountered.
 */
export function projectChannelSchedule({
  broadcasterId,
  videos,
  currentVideoId,
  currentBroadcasterId,
  currentTimeSeconds,
  nowMs,
}: ProjectChannelScheduleInput): ProjectedProgramBlock[] {
  const recordedVideos = videos.filter((v) => v.broadcastStatus !== 'live');
  if (recordedVideos.length === 0) return [];

  const isPlayingThisChannel =
    Boolean(currentVideoId) && broadcasterId === currentBroadcasterId;

  let cursorMs: number | null = nowMs;
  const blocks: ProjectedProgramBlock[] = [];

  for (const video of recordedVideos) {
    const isCurrent = isPlayingThisChannel && video.videoId === currentVideoId;
    const rawDuration = video.durationSeconds;

    if (!isReliableDuration(rawDuration)) {
      blocks.push({
        videoId: video.videoId,
        video,
        startMs: cursorMs,
        endMs: null,
        durationSeconds: null,
        isCurrent,
        isIndeterminate: true,
      });
      // Once an unknown duration is hit, downstream start/end times cannot be precisely projected.
      cursorMs = null;
      continue;
    }

    if (cursorMs === null) {
      blocks.push({
        videoId: video.videoId,
        video,
        startMs: null,
        endMs: null,
        durationSeconds: rawDuration,
        isCurrent,
        isIndeterminate: true,
      });
      continue;
    }

    const effectiveDurationSec = isCurrent
      ? Math.max(1, rawDuration - (Number.isFinite(currentTimeSeconds) && currentTimeSeconds > 0 ? currentTimeSeconds : 0))
      : rawDuration;

    const startMs = cursorMs;
    const endMs = startMs + effectiveDurationSec * 1000;
    cursorMs = endMs;

    blocks.push({
      videoId: video.videoId,
      video,
      startMs,
      endMs,
      durationSeconds: effectiveDurationSec,
      isCurrent,
      isIndeterminate: false,
    });
  }

  return blocks;
}
