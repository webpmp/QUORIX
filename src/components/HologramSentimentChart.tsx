import { useEffect, useId, useState } from "react";

export type SentimentPoint = { date: string; score: number };

type Props = {
  data?: SentimentPoint[];
  label?: string;
  minLoadMs?: number;
  onRevealEnd?: () => void;
};

const W = 12.46; // bar width
const DX = 5;    // 3D depth, sideways
const DY = 4;    // 3D depth, upward

function bar(score: number) {
  if (score >= 58) {
    const h = (score - 50) * 0.76;
    return { y: 52 - h, h, color: "#22c55e", tone: "POSITIVE" };
  }
  if (score <= 42) {
    return { y: 52, h: (50 - score) * 0.76, color: "#ef4444", tone: "NEGATIVE" };
  }
  return { y: 47, h: 10, color: "#6b7280", tone: "NEUTRAL" };
}

export default function HologramSentimentChart({
  data,
  label = "BROAD MARKET",
  minLoadMs = 800,
  onRevealEnd,
}: Props) {
  const id = useId().replace(/:/g, "");
  const [displayed, setDisplayed] = useState<{ label: string; data: SentimentPoint[] } | null>(null);
  const [fadingOut, setFadingOut] = useState(false);
  const [wipeKey, setWipeKey] = useState(0);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!data?.length) return;

    if (!displayed) {
      const t = setTimeout(() => {
        setDisplayed({ label, data });
        setWipeKey((k) => k + 1);
      }, minLoadMs);
      return () => clearTimeout(t);
    }

    if (displayed.label === label && displayed.data === data) {
      return;
    }

    setFadingOut(true);
    setHoveredIdx(null);
    const t = setTimeout(() => {
      setDisplayed({ label, data });
      setWipeKey((k) => k + 1);
      setFadingOut(false);
    }, 220);
    return () => clearTimeout(t);
  }, [data, label, minLoadMs, displayed]);

  const points = displayed?.data ?? [];
  const activeLabel = displayed?.label ?? label;
  const step = points.length > 1 ? (413.72 - 31.82) / (points.length - 1) : 0;
  const x = (i: number) => 31.82 + i * step;

  return (
    <div className="qh-stage relative h-[100px] md:h-[110px] w-full">
      <style>{css}</style>

      {displayed && (
        <div
          key={wipeKey}
          className={`qh-wipe h-full transition-opacity duration-200 ease-out ${fadingOut ? "opacity-0" : "opacity-100"}`}
          onAnimationEnd={onRevealEnd}
        >
          <svg
            viewBox="0 0 440 104"
            preserveAspectRatio="none"
            className="qh-svg w-full h-full overflow-visible"
            role="img"
            aria-label={`Headline sentiment chart for ${activeLabel}`}
          >
            <defs>
              <filter id={`glow-${id}`} x="-20%" y="-50%" width="140%" height="200%">
                <feGaussianBlur stdDeviation="1.4" result="b" />
                <feMerge>
                  <feMergeNode in="b" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {[["+", 14], ["0", 55], ["-", 96]].map(([t, y]) => (
              <text key={t} x="23" y={y} textAnchor="end" fill="#9ca3af" fontSize="10">{t}</text>
            ))}
            <line x1="28" y1="52" x2="430" y2="52" stroke="#38bdf8" strokeOpacity="0.6" strokeDasharray="4 4" />

            <g filter={`url(#glow-${id})`}>
              {points.map((p, i) => {
                const { y, h, color, tone } = bar(p.score);
                const l = x(i);
                const r = l + W;
                const dimmed = hoveredIdx !== null && hoveredIdx !== i;
                return (
                  <g
                    key={p.date}
                    stroke={color}
                    fill={color}
                    aria-label={`${activeLabel} (${p.date}): ${p.score}/100 (${tone})`}
                    style={{ opacity: dimmed ? 0.45 : 1, transition: "opacity 120ms ease" }}
                  >
                    {/* top face */}
                    <polygon points={`${l},${y} ${l + DX},${y - DY} ${r + DX},${y - DY} ${r},${y}`} fillOpacity="0.9" strokeWidth="0.6" />
                    {/* side face */}
                    <polygon points={`${r},${y} ${r + DX},${y - DY} ${r + DX},${y + h - DY} ${r},${y + h}`} fillOpacity="0.85" strokeWidth="0.6" />
                    <polygon points={`${r},${y} ${r + DX},${y - DY} ${r + DX},${y + h - DY} ${r},${y + h}`} fill="#000" fillOpacity="0.24" stroke="none" />
                    {/* front face */}
                    <rect x={l} y={y} width={W} height={h} rx="1" fillOpacity="1" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                    {/* full-height transparent hit target */}
                    <rect
                      x={l - 3}
                      y={0}
                      width={W + 6}
                      height={104}
                      fill="transparent"
                      stroke="none"
                      style={{ cursor: "crosshair" }}
                      onMouseEnter={() => setHoveredIdx(i)}
                      onMouseLeave={() => setHoveredIdx(null)}
                    />
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
      )}

      {displayed && hoveredIdx !== null && points[hoveredIdx] && (() => {
        const p = points[hoveredIdx];
        const { color, tone } = bar(p.score);
        const l = x(hoveredIdx);
        const cx = l + W / 2 + DX;
        const rawElbowX = cx + (cx > 300 ? -14 : 14);
        const elbowX = Math.max(440 * 0.42, Math.min(440 * 0.86, rawElbowX));
        const leftPct = (elbowX / 440) * 100;
        return (
          <div
            role="tooltip"
            className="pointer-events-none absolute -top-[23px] z-30 -translate-x-1/2 whitespace-nowrap rounded-sm bg-[#11161d]/95 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider backdrop-blur-sm border-b-2 border-[#2a313c] shadow-[0_4px_12px_rgba(0,0,0,0.65)]"
            style={{ left: `${leftPct}%` }}
          >
            <span className="text-zinc-400">{p.date}</span>
            <span className="mx-1.5 text-zinc-600">|</span>
            <span className="font-bold tabular-nums text-zinc-100">{p.score}/100</span>
            <span className="mx-1.5 text-zinc-600">|</span>
            <span className="font-bold" style={{ color }}>{tone}</span>
          </div>
        );
      })()}

      {displayed && hoveredIdx !== null && points[hoveredIdx] && (() => {
        const p = points[hoveredIdx];
        const { y } = bar(p.score);
        const l = x(hoveredIdx);
        const cx = l + W / 2 + DX;
        const startY = y - DY;
        const rawElbowX = cx + (cx > 300 ? -14 : 14);
        const elbowX = Math.max(440 * 0.42, Math.min(440 * 0.86, rawElbowX));
        const endY = 0;
        return (
          <svg
            viewBox="0 0 440 104"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 z-40 h-full w-full overflow-visible"
            aria-hidden="true"
          >
            <circle cx={cx} cy={startY} r="2" fill="#2a313c" />
            <polyline
              points={`${cx},${startY} ${elbowX},${endY}`}
              fill="none"
              stroke="#2a313c"
              strokeWidth="1.25"
              vectorEffect="non-scaling-stroke"
            />
            <circle cx={elbowX} cy={endY} r="1.5" fill="#2a313c" />
          </svg>
        );
      })()}
    </div>
  );
}

const css = `
.qh-wipe { animation: qhWipe 1.2s linear .4s both; }
@keyframes qhWipe {
  from { clip-path: inset(-30px 100% -30px -12px); }
  to   { clip-path: inset(-30px -12px -30px -12px); }
}
@media (prefers-reduced-motion: reduce) {
  .qh-wipe { animation: none; }
}
`;
