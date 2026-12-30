import React from 'react';

const BULL = '#22c55e';
const BEAR = '#ef4444';
const NEUTRAL = '#a1a1aa';
const MUTED = '#52525b';
const GRID = '#18181b';

interface CandleSpec {
  x: number;
  wickTop: number;
  wickBottom: number;
  bodyTop: number;
  bodyBottom: number;
  bullish: boolean;
  muted?: boolean;
}

const Candle: React.FC<CandleSpec> = ({
  x,
  wickTop,
  wickBottom,
  bodyTop,
  bodyBottom,
  bullish,
  muted,
}) => {
  const color = muted ? MUTED : bullish ? BULL : BEAR;
  const bodyH = Math.max(2, bodyBottom - bodyTop);
  return (
    <g opacity={muted ? 0.55 : 1}>
      <line x1={x} y1={wickTop} x2={x} y2={wickBottom} stroke={color} strokeWidth={1.5} />
      <rect x={x - 5} y={bodyTop} width={10} height={bodyH} fill={color} rx={0.5} />
    </g>
  );
};

interface TrendArrowProps {
  points: string;
  color?: string;
  dashed?: boolean;
}

const Polyline: React.FC<TrendArrowProps> = ({ points, color = NEUTRAL, dashed = false }) => (
  <polyline
    points={points}
    fill="none"
    stroke={color}
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeDasharray={dashed ? '3 3' : undefined}
  />
);

const BreakoutArrow: React.FC<{ x1: number; y1: number; x2: number; y2: number; bullish: boolean }> = ({
  x1,
  y1,
  x2,
  y2,
  bullish,
}) => {
  const color = bullish ? BULL : BEAR;
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = 5;
  const ax1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
  const ay1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
  const ax2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
  const ay2 = y2 - headLen * Math.sin(angle + Math.PI / 6);
  return (
    <g>
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={color}
        strokeWidth={1.5}
        strokeDasharray="2.5 2"
      />
      <polyline
        points={`${ax1},${ay1} ${x2},${y2} ${ax2},${ay2}`}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
};

const CANDLESTICK_RENDERERS: Record<string, () => React.ReactNode> = {
  'gp-hammer': () => (
    <g>
      <Polyline points="35,20 75,38 110,54" color={MUTED} dashed />
      <Candle x={145} wickTop={30} wickBottom={72} bodyTop={32} bodyBottom={44} bullish />
    </g>
  ),
  'gp-inverted-hammer': () => (
    <g>
      <Polyline points="35,20 75,38 110,56" color={MUTED} dashed />
      <Candle x={145} wickTop={14} wickBottom={62} bodyTop={48} bodyBottom={60} bullish />
    </g>
  ),
  'gp-hanging-man': () => (
    <g>
      <Polyline points="35,64 75,44 110,28" color={MUTED} dashed />
      <Candle x={145} wickTop={18} wickBottom={64} bodyTop={20} bodyBottom={32} bullish={false} />
    </g>
  ),
  'gp-shooting-star': () => (
    <g>
      <Polyline points="35,64 75,44 110,28" color={MUTED} dashed />
      <Candle x={145} wickTop={12} wickBottom={58} bodyTop={44} bodyBottom={56} bullish={false} />
    </g>
  ),
  'gp-bullish-engulfing': () => (
    <g>
      <Polyline points="35,22 72,42" color={MUTED} dashed />
      <Candle x={115} wickTop={34} wickBottom={60} bodyTop={38} bodyBottom={54} bullish={false} />
      <Candle x={142} wickTop={24} wickBottom={64} bodyTop={28} bodyBottom={60} bullish />
    </g>
  ),
  'gp-bearish-engulfing': () => (
    <g>
      <Polyline points="35,62 72,42" color={MUTED} dashed />
      <Candle x={115} wickTop={24} wickBottom={50} bodyTop={30} bodyBottom={46} bullish />
      <Candle x={142} wickTop={20} wickBottom={60} bodyTop={24} bodyBottom={56} bullish={false} />
    </g>
  ),
  'gp-morning-star': () => (
    <g>
      <Polyline points="30,18 60,34" color={MUTED} dashed />
      <Candle x={92} wickTop={20} wickBottom={58} bodyTop={24} bodyBottom={54} bullish={false} />
      <Candle x={122} wickTop={56} wickBottom={72} bodyTop={60} bodyBottom={67} bullish />
      <Candle x={152} wickTop={22} wickBottom={60} bodyTop={28} bodyBottom={56} bullish />
    </g>
  ),
  'gp-evening-star': () => (
    <g>
      <Polyline points="30,66 60,50" color={MUTED} dashed />
      <Candle x={92} wickTop={26} wickBottom={64} bodyTop={30} bodyBottom={60} bullish />
      <Candle x={122} wickTop={12} wickBottom={28} bodyTop={17} bodyBottom={24} bullish={false} />
      <Candle x={152} wickTop={24} wickBottom={62} bodyTop={28} bodyBottom={56} bullish={false} />
    </g>
  ),
  'gp-three-white-soldiers': () => (
    <g>
      <Candle x={88} wickTop={44} wickBottom={70} bodyTop={48} bodyBottom={66} bullish />
      <Candle x={120} wickTop={30} wickBottom={58} bodyTop={34} bodyBottom={54} bullish />
      <Candle x={152} wickTop={14} wickBottom={44} bodyTop={18} bodyBottom={40} bullish />
    </g>
  ),
  'gp-three-black-crows': () => (
    <g>
      <Candle x={88} wickTop={14} wickBottom={40} bodyTop={18} bodyBottom={36} bullish={false} />
      <Candle x={120} wickTop={26} wickBottom={54} bodyTop={30} bodyBottom={50} bullish={false} />
      <Candle x={152} wickTop={40} wickBottom={70} bodyTop={44} bodyBottom={66} bullish={false} />
    </g>
  ),
};

const STRUCTURAL_RENDERERS: Record<string, () => React.ReactNode> = {
  'gp-double-top': () => (
    <g>
      <line x1={35} y1={54} x2={205} y2={54} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <Polyline points="30,68 70,22 115,54 158,22 190,54" color={BEAR} />
      <BreakoutArrow x1={190} y1={54} x2={208} y2={72} bullish={false} />
    </g>
  ),
  'gp-double-bottom': () => (
    <g>
      <line x1={35} y1={30} x2={205} y2={30} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <Polyline points="30,16 70,62 115,30 158,62 190,30" color={BULL} />
      <BreakoutArrow x1={190} y1={30} x2={208} y2={12} bullish />
    </g>
  ),
  'gp-triple-top': () => (
    <g>
      <line x1={30} y1={54} x2={210} y2={54} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <Polyline points="25,68 55,20 88,54 120,20 152,54 182,20 198,54" color={BEAR} />
      <BreakoutArrow x1={198} y1={54} x2={214} y2={72} bullish={false} />
    </g>
  ),
  'gp-triple-bottom': () => (
    <g>
      <line x1={30} y1={30} x2={210} y2={30} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <Polyline points="25,16 55,64 88,30 120,64 152,30 182,64 198,30" color={BULL} />
      <BreakoutArrow x1={198} y1={30} x2={214} y2={12} bullish />
    </g>
  ),
  'gp-head-and-shoulders': () => (
    <g>
      <line x1={32} y1={54} x2={208} y2={54} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <Polyline points="25,68 58,32 88,54 120,14 152,54 180,32 198,54" color={BEAR} />
      <BreakoutArrow x1={198} y1={54} x2={214} y2={72} bullish={false} />
    </g>
  ),
  'gp-inverse-head-and-shoulders': () => (
    <g>
      <line x1={32} y1={30} x2={208} y2={30} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <Polyline points="25,16 58,52 88,30 120,70 152,30 180,52 198,30" color={BULL} />
      <BreakoutArrow x1={198} y1={30} x2={214} y2={12} bullish />
    </g>
  ),
  'gp-rectangle': () => (
    <g>
      <line x1={40} y1={24} x2={200} y2={24} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <line x1={40} y1={60} x2={200} y2={60} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <Polyline points="30,42 52,24 85,60 118,24 150,60 182,24 195,38" color={NEUTRAL} />
    </g>
  ),
  'gp-ascending-triangle': () => (
    <g>
      <line x1={40} y1={22} x2={202} y2={22} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <line x1={40} y1={68} x2={202} y2={22} stroke={NEUTRAL} strokeWidth={1.25} />
      <Polyline points="30,52 55,22 82,56 115,22 142,39 170,22" color={BULL} />
      <BreakoutArrow x1={170} y1={22} x2={204} y2={10} bullish />
    </g>
  ),
  'gp-descending-triangle': () => (
    <g>
      <line x1={40} y1={62} x2={202} y2={62} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <line x1={40} y1={16} x2={202} y2={62} stroke={NEUTRAL} strokeWidth={1.25} />
      <Polyline points="30,32 55,62 82,28 115,62 142,45 170,62" color={BEAR} />
      <BreakoutArrow x1={170} y1={62} x2={204} y2={74} bullish={false} />
    </g>
  ),
  'gp-symmetrical-triangle': () => (
    <g>
      <line x1={40} y1={18} x2={202} y2={42} stroke={NEUTRAL} strokeWidth={1.25} />
      <line x1={40} y1={66} x2={202} y2={42} stroke={NEUTRAL} strokeWidth={1.25} />
      <Polyline points="28,42 52,20 82,60 112,29 140,51 168,37" color={NEUTRAL} />
    </g>
  ),
  'gp-rising-wedge': () => (
    <g>
      <line x1={45} y1={44} x2={195} y2={16} stroke={NEUTRAL} strokeWidth={1.25} />
      <line x1={45} y1={68} x2={195} y2={24} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <Polyline points="30,72 60,41 85,56 118,30 142,40 170,21 182,28" color={BEAR} />
      <BreakoutArrow x1={182} y1={28} x2={204} y2={58} bullish={false} />
    </g>
  ),
  'gp-falling-wedge': () => (
    <g>
      <line x1={45} y1={16} x2={195} y2={60} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <line x1={45} y1={40} x2={195} y2={68} stroke={NEUTRAL} strokeWidth={1.25} />
      <Polyline points="30,12 60,43 85,28 118,54 142,44 170,63 182,56" color={BULL} />
      <BreakoutArrow x1={182} y1={56} x2={204} y2={26} bullish />
    </g>
  ),
  'gp-broadening': () => (
    <g>
      <line x1={45} y1={34} x2={198} y2={14} stroke={NEUTRAL} strokeWidth={1.25} />
      <line x1={45} y1={50} x2={198} y2={70} stroke={NEUTRAL} strokeWidth={1.25} />
      <Polyline points="30,42 55,33 82,55 115,25 148,63 182,16" color={NEUTRAL} />
    </g>
  ),
  'gp-bull-flag': () => (
    <g>
      <line x1={96} y1={18} x2={182} y2={34} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <line x1={96} y1={36} x2={182} y2={52} stroke={NEUTRAL} strokeWidth={1.25} />
      <Polyline points="38,70 96,18 118,40 140,26 162,48 178,33" color={BULL} />
      <BreakoutArrow x1={178} y1={33} x2={204} y2={12} bullish />
    </g>
  ),
  'gp-bear-flag': () => (
    <g>
      <line x1={96} y1={48} x2={182} y2={32} stroke={NEUTRAL} strokeWidth={1.25} />
      <line x1={96} y1={66} x2={182} y2={50} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <Polyline points="38,14 96,66 118,44 140,58 162,36 178,51" color={BEAR} />
      <BreakoutArrow x1={178} y1={51} x2={204} y2={72} bullish={false} />
    </g>
  ),
  'gp-pennant': () => (
    <g>
      <line x1={96} y1={18} x2={184} y2={34} stroke={NEUTRAL} strokeWidth={1.25} strokeDasharray="4 3" />
      <line x1={96} y1={48} x2={184} y2={34} stroke={NEUTRAL} strokeWidth={1.25} />
      <Polyline points="38,70 96,18 116,45 138,25 158,38 176,33" color={BULL} />
      <BreakoutArrow x1={176} y1={33} x2={204} y2={14} bullish />
    </g>
  ),
};

const AMBER = '#ff9900';
const SKY = '#38bdf8';
const AXIS = '#52525b';
const TEXT_MUTED = '#a1a1aa';
const TEXT_LIGHT = '#e4e4e7';

const OPTIONS_RENDERERS: Record<string, () => React.ReactNode> = {
  'opt-call': () => (
    <g fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fontSize="9">
      {/* Axes */}
      <line x1="42" y1="68" x2="340" y2="68" stroke={AXIS} strokeWidth="1" />
      <line x1="42" y1="14" x2="42" y2="104" stroke={AXIS} strokeWidth="1" />
      <text x="38" y="18" fill={TEXT_MUTED} textAnchor="end">+P/L</text>
      <text x="38" y="71" fill={TEXT_MUTED} textAnchor="end">$0</text>
      <text x="38" y="102" fill={TEXT_MUTED} textAnchor="end">-Loss</text>
      <text x="340" y="114" fill={TEXT_MUTED} textAnchor="end">Stock Price at Expiry →</text>

      {/* Strike reference line */}
      <line x1="160" y1="18" x2="160" y2="98" stroke={MUTED} strokeWidth="1" strokeDasharray="3 3" />
      <text x="160" y="106" fill={AMBER} textAnchor="middle">Strike</text>

      {/* Payoff curve: flat max loss (-premium) then rising */}
      <polyline
        points="42,88 160,88 290,18"
        fill="none"
        stroke={AMBER}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Breakeven marker */}
      <circle cx="197" cy="68" r="3" fill={SKY} />
      <text x="203" y="80" fill={SKY} textAnchor="start">Breakeven = Strike + Prem.</text>

      {/* Max loss label */}
      <text x="52" y="83" fill={TEXT_LIGHT}>Max loss = premium</text>
      {/* Profit label */}
      <text x="292" y="21" fill={BULL}>Profit ↑</text>
    </g>
  ),

  'opt-put': () => (
    <g fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fontSize="9">
      {/* Axes */}
      <line x1="42" y1="68" x2="340" y2="68" stroke={AXIS} strokeWidth="1" />
      <line x1="42" y1="14" x2="42" y2="104" stroke={AXIS} strokeWidth="1" />
      <text x="38" y="18" fill={TEXT_MUTED} textAnchor="end">+P/L</text>
      <text x="38" y="71" fill={TEXT_MUTED} textAnchor="end">$0</text>
      <text x="38" y="102" fill={TEXT_MUTED} textAnchor="end">-Loss</text>
      <text x="44" y="114" fill={TEXT_MUTED} textAnchor="start">$0 floor</text>
      <text x="340" y="114" fill={TEXT_MUTED} textAnchor="end">Stock Price at Expiry →</text>

      {/* Strike reference line */}
      <line x1="210" y1="18" x2="210" y2="98" stroke={MUTED} strokeWidth="1" strokeDasharray="3 3" />
      <text x="210" y="106" fill={AMBER} textAnchor="middle">Strike</text>

      {/* Payoff curve: capped at $0 price boundary on left, flat max loss on right */}
      <polyline
        points="42,18 210,88 336,88"
        fill="none"
        stroke={AMBER}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Breakeven marker */}
      <circle cx="162" cy="68" r="3" fill={SKY} />
      <text x="156" y="80" fill={SKY} textAnchor="end">Breakeven = Strike − Prem.</text>

      {/* Profit & max loss labels */}
      <text x="48" y="19" fill={BULL}>Profit (to $0)</text>
      <text x="218" y="83" fill={TEXT_LIGHT}>Max loss = premium</text>
    </g>
  ),

  'opt-moneyness': () => (
    <g fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fontSize="9">
      {/* Vertical spot line (rendered behind ATM boxes so it never crosses ATM text) */}
      <line x1="198" y1="16" x2="198" y2="102" stroke={AMBER} strokeWidth="1.25" strokeDasharray="3 2" />
      <text x="198" y="12" fill={AMBER} textAnchor="middle" fontWeight="bold">Spot (S)</text>

      {/* Row labels */}
      <text x="12" y="42" fill={AMBER} fontWeight="bold">CALLS</text>
      <text x="12" y="86" fill={SKY} fontWeight="bold">PUTS</text>

      {/* Calls bar */}
      <rect x="64" y="28" width="102" height="22" rx="2" fill="#14532d" opacity="0.7" stroke={BULL} strokeWidth="1" />
      <text x="115" y="42" fill={TEXT_LIGHT} textAnchor="middle">ITM (K &lt; S)</text>

      <rect x="170" y="28" width="56" height="22" rx="2" fill="#451a03" stroke={AMBER} strokeWidth="1" />
      <text x="198" y="42" fill={AMBER} textAnchor="middle">ATM</text>

      <rect x="230" y="28" width="110" height="22" rx="2" fill="#18181b" stroke={AXIS} strokeWidth="1" />
      <text x="285" y="42" fill={TEXT_MUTED} textAnchor="middle">OTM (K &gt; S)</text>

      {/* Puts bar */}
      <rect x="64" y="72" width="102" height="22" rx="2" fill="#18181b" stroke={AXIS} strokeWidth="1" />
      <text x="115" y="86" fill={TEXT_MUTED} textAnchor="middle">OTM (K &lt; S)</text>

      <rect x="170" y="72" width="56" height="22" rx="2" fill="#451a03" stroke={AMBER} strokeWidth="1" />
      <text x="198" y="86" fill={AMBER} textAnchor="middle">ATM</text>

      <rect x="230" y="72" width="110" height="22" rx="2" fill="#14532d" opacity="0.7" stroke={BULL} strokeWidth="1" />
      <text x="285" y="86" fill={TEXT_LIGHT} textAnchor="middle">ITM (K &gt; S)</text>

      {/* Strike scale */}
      <text x="115" y="112" fill={TEXT_MUTED} textAnchor="middle">Lower Strikes (K)</text>
      <text x="198" y="112" fill={TEXT_LIGHT} textAnchor="middle">Closest</text>
      <text x="285" y="112" fill={TEXT_MUTED} textAnchor="middle">Higher Strikes (K)</text>
    </g>
  ),

  'opt-mid': () => (
    <g fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fontSize="9.5">
      {/* Horizontal price line */}
      <line x1="40" y1="56" x2="320" y2="56" stroke={AXIS} strokeWidth="1.5" />

      {/* Spread highlight bar */}
      <line x1="90" y1="56" x2="270" y2="56" stroke={SKY} strokeWidth="4" opacity="0.45" />
      <line x1="90" y1="26" x2="270" y2="26" stroke={SKY} strokeWidth="1" />
      <line x1="90" y1="22" x2="90" y2="56" stroke={SKY} strokeWidth="1" strokeDasharray="2 2" />
      <line x1="270" y1="22" x2="270" y2="56" stroke={SKY} strokeWidth="1" strokeDasharray="2 2" />
      <text x="180" y="20" fill={SKY} textAnchor="middle" fontWeight="bold">Spread: $0.30</text>

      {/* Bid marker */}
      <circle cx="90" cy="56" r="5" fill={BULL} />
      <text x="90" y="76" fill={BULL} textAnchor="middle" fontWeight="bold">Bid</text>
      <text x="90" y="90" fill={TEXT_LIGHT} textAnchor="middle">$1.00</text>

      {/* Mid marker */}
      <circle cx="180" cy="56" r="5" fill={AMBER} />
      <text x="180" y="76" fill={AMBER} textAnchor="middle" fontWeight="bold">Mid</text>
      <text x="180" y="90" fill={TEXT_LIGHT} textAnchor="middle">$1.15</text>

      {/* Ask marker */}
      <circle cx="270" cy="56" r="5" fill={BEAR} />
      <text x="270" y="76" fill={BEAR} textAnchor="middle" fontWeight="bold">Ask</text>
      <text x="270" y="90" fill={TEXT_LIGHT} textAnchor="middle">$1.30</text>

      {/* Formula footer */}
      <text x="180" y="110" fill={TEXT_MUTED} textAnchor="middle">Mid = (Bid + Ask) / 2</text>
    </g>
  ),

  'opt-expected-move': () => (
    <g fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fontSize="9">
      {/* Range highlight */}
      <rect x="76" y="42" width="208" height="24" rx="2" fill="#38bdf8" opacity="0.12" stroke={SKY} strokeWidth="1" strokeDasharray="3 2" />

      {/* Center line */}
      <line x1="28" y1="54" x2="332" y2="54" stroke={AXIS} strokeWidth="1" />

      {/* Lower boundary */}
      <line x1="76" y1="30" x2="76" y2="74" stroke={SKY} strokeWidth="1.5" />
      <text x="76" y="24" fill={SKY} textAnchor="middle">Lower Bound</text>
      <text x="76" y="86" fill={TEXT_LIGHT} textAnchor="middle">S − EM ($)</text>

      {/* Spot center */}
      <line x1="180" y1="26" x2="180" y2="74" stroke={AMBER} strokeWidth="1.75" />
      <circle cx="180" cy="54" r="4" fill={AMBER} />
      <text x="180" y="20" fill={AMBER} textAnchor="middle" fontWeight="bold">Spot (S)</text>

      {/* Upper boundary */}
      <line x1="284" y1="30" x2="284" y2="74" stroke={SKY} strokeWidth="1.5" />
      <text x="284" y="24" fill={SKY} textAnchor="middle">Upper Bound</text>
      <text x="284" y="86" fill={TEXT_LIGHT} textAnchor="middle">S + EM ($)</text>

      {/* Symmetrical move labels */}
      <text x="128" y="57" fill={TEXT_LIGHT} textAnchor="middle">− EM ($)</text>
      <text x="232" y="57" fill={TEXT_LIGHT} textAnchor="middle">+ EM ($)</text>

      {/* Formula + disclaimer */}
      <text x="180" y="102" fill={AMBER} textAnchor="middle">(ATM call midpoint + ATM put midpoint) × 0.85</text>
      <text x="180" y="114" fill={TEXT_MUTED} textAnchor="middle">Estimate only — not a guaranteed range or probability interval</text>
    </g>
  ),
};

interface GlossaryPatternIllustrationProps {
  entryId: string;
}

export const GlossaryPatternIllustration: React.FC<GlossaryPatternIllustrationProps> = ({ entryId }) => {
  const optionsRender = OPTIONS_RENDERERS[entryId];
  if (optionsRender) {
    return (
      <div className="mt-2 mb-1.5 rounded border border-[#1f1f1f] bg-[#060606] px-2 py-1.5 flex items-center justify-center overflow-hidden">
        <svg
          viewBox="0 0 360 120"
          className="w-full max-w-[420px] h-auto"
          aria-hidden="true"
          role="img"
        >
          {optionsRender()}
        </svg>
      </div>
    );
  }

  const render = CANDLESTICK_RENDERERS[entryId] ?? STRUCTURAL_RENDERERS[entryId];
  if (!render) {
    return null;
  }

  return (
    <div className="mt-2 mb-1.5 rounded border border-[#1f1f1f] bg-[#060606] px-2 py-1 flex items-center justify-center overflow-hidden">
      <svg
        viewBox="0 0 240 84"
        className="w-full max-w-[260px] h-[84px]"
        aria-hidden="true"
        role="img"
      >
        <line x1="0" y1="28" x2="240" y2="28" stroke={GRID} strokeWidth="1" />
        <line x1="0" y1="56" x2="240" y2="56" stroke={GRID} strokeWidth="1" />
        {render()}
      </svg>
    </div>
  );
};
