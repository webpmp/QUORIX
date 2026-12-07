import React from 'react';

interface SkeletonProps {
  className?: string;
}

export const Skeleton: React.FC<SkeletonProps> = ({ className = '' }) => (
  <div
    className={`bg-zinc-800/60 rounded animate-pulse motion-reduce:animate-none ${className}`}
    aria-hidden="true"
  />
);

export const DesOverviewSkeleton: React.FC = () => {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto pr-1" aria-busy="true" aria-label="Loading security overview">
      <div className="bg-black border border-[#333] p-4 rounded text-zinc-300 font-sans leading-relaxed text-xs space-y-5">
        {/* Company metadata row (Sector, Industry, Exchange, HQ, Employees, Website) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pb-3 border-b border-zinc-800/80">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="space-y-1.5">
              <Skeleton className="h-2.5 w-14 bg-zinc-800/70" />
              <Skeleton className="h-3.5 w-24" />
            </div>
          ))}
        </div>

        {/* Four metric cards: Last Price, Day Range, Previous Close, Trading Volume */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {['LAST PRICE', 'DAY RANGE', 'PREVIOUS CLOSE', 'TRADING VOLUME'].map((label) => (
            <div key={label} className="bg-[#050505] border border-[#333] p-3 rounded space-y-2">
              <span className="text-zinc-500 block text-[10px] font-bold uppercase tracking-wider">
                {label}
              </span>
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>

        {/* MARKET & VALUATION METRICS */}
        <div className="space-y-2.5">
          <div className="text-[#ff9900] font-bold uppercase tracking-wider text-[11px] border-b border-zinc-800/80 pb-1">
            MARKET &amp; VALUATION METRICS
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-2.5">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-2 py-0.5">
                <Skeleton className="h-3 w-20 bg-zinc-800/50" />
                <Skeleton className="h-3 w-14" />
              </div>
            ))}
          </div>
        </div>

        {/* FINANCIAL HEALTH & CASH FLOW */}
        <div className="space-y-2.5">
          <div className="text-[#ff9900] font-bold uppercase tracking-wider text-[11px] border-b border-zinc-800/80 pb-1">
            FINANCIAL HEALTH &amp; CASH FLOW
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-2.5">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-2 py-0.5">
                <Skeleton className="h-3 w-20 bg-zinc-800/50" />
                <Skeleton className="h-3 w-14" />
              </div>
            ))}
          </div>
        </div>

        {/* BUSINESS OVERVIEW */}
        <div className="space-y-2">
          <div className="text-[#ff9900] font-bold uppercase tracking-wider text-[11px] border-b border-zinc-800/80 pb-1">
            BUSINESS OVERVIEW
          </div>
          <div className="space-y-1.5 pt-0.5">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-11/12" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        </div>

        {/* KEY EXECUTIVES */}
        <div className="space-y-2">
          <div className="text-[#ff9900] font-bold uppercase tracking-wider text-[11px] border-b border-zinc-800/80 pb-1">
            KEY EXECUTIVES
          </div>
          <div className="space-y-2 pt-0.5">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-4">
                <Skeleton className="h-3 w-36" />
                <Skeleton className="h-3 w-48 bg-zinc-800/50" />
              </div>
            ))}
          </div>
        </div>

        {/* RECENT HEADLINES */}
        <div className="space-y-2">
          <div className="text-[#ff9900] font-bold uppercase tracking-wider text-[11px] border-b border-zinc-800/80 pb-1">
            RECENT HEADLINES
          </div>
          <div className="space-y-2 pt-0.5">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-4 py-0.5">
                <Skeleton className="h-3 w-3/4" />
                <Skeleton className="h-2.5 w-16 bg-zinc-800/50 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
