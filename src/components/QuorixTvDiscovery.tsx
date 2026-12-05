import React from 'react';
import { RefreshCw } from 'lucide-react';
import {
  formatRelativePublishedTime,
  type QuorixTvBroadcasterSection,
  type QuorixTvVideo,
} from './quorixTvTypes';

interface QuorixTvDiscoveryProps {
  channel: QuorixTvBroadcasterSection | undefined;
  loading: boolean;
  error: string | null;
  selectedVideoId: string | null;
  pageSize?: number;
  onSelectVideo: (video: QuorixTvVideo) => void;
  onRetry: () => void;
}

export const QuorixTvDiscovery: React.FC<QuorixTvDiscoveryProps> = ({
  channel,
  loading,
  error,
  selectedVideoId,
  pageSize,
  onSelectVideo,
  onRetry,
}) => {
  if (loading && !channel) {
    return (
      <div className="flex flex-col items-center py-12 space-y-2 text-zinc-300 text-xs bg-black border border-[#333] rounded">
        <RefreshCw className="animate-spin text-[#38bdf8]" size={20} />
        <span>LOADING QUORIX TV BROADCASTER FEEDS...</span>
      </div>
    );
  }

  if (error && !channel) {
    return (
      <div className="text-center py-10 text-zinc-400 text-xs bg-black border border-[#333] rounded space-y-3">
        <p>{error}</p>
        <button
          type="button"
          onClick={onRetry}
          disabled={loading}
          className="px-3 py-1 bg-[#0a0a0a] border border-[#333] hover:border-[#38bdf8] disabled:opacity-50 text-[#38bdf8] rounded text-[11px] font-mono uppercase tracking-wider transition-colors cursor-pointer"
        >
          {loading ? 'RETRYING...' : 'RETRY'}
        </button>
      </div>
    );
  }

  if (!channel) {
    return null;
  }

  const displayedVideos = pageSize ? channel.videos.slice(0, pageSize) : channel.videos;

  return (
    <section>
      {displayedVideos.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-2.5 gap-y-4">
          {displayedVideos.map((video) => {
            const isSelected = selectedVideoId === video.videoId;
            const relTime = formatRelativePublishedTime(video.publishedAt);
            return (
              <button
                key={video.videoId}
                type="button"
                onClick={() => onSelectVideo(video)}
                className={`group text-left bg-[#0a0a0a] border rounded overflow-hidden transition-colors cursor-pointer flex flex-col ${
                  isSelected
                    ? 'border-[#38bdf8] ring-1 ring-[#38bdf8]/40'
                    : 'border-[#262626] hover:border-[#38bdf8]/70'
                }`}
              >
                <div className="relative aspect-video w-full bg-black overflow-hidden">
                  <img
                    src={video.thumbnailUrl}
                    alt={video.title}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                </div>
                <div className="p-2 flex flex-col justify-between flex-1 gap-1.5">
                  <span
                    className={`text-xs font-sans font-medium leading-snug line-clamp-2 ${
                      isSelected ? 'text-[#38bdf8]' : 'text-zinc-200 group-hover:text-white'
                    }`}
                  >
                    {video.title}
                  </span>
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-zinc-500">
                    <span className="truncate">{video.broadcasterName}</span>
                    {relTime && <span className="shrink-0">{relTime}</span>}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="py-4 px-3 bg-[#0a0a0a] border border-[#222] rounded text-[11px] font-mono text-zinc-500">
          {channel.error || 'No recent videos available from this broadcaster.'}
        </div>
      )}
    </section>
  );
};
