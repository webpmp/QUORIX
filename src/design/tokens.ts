/**
 * QUORIX Design System Tokens (Single Source of Truth)
 *
 * Semantic color roles, surfaces, typography, and the canonical FND chart palette.
 * Reuse these tokens and the shared primitives in `src/components/ui/` rather than
 * hardcoding arbitrary hex colors across screens.
 */

export const COLORS = {
  /** In-app terminal actions, command links, active tabs/filters, ticker chips, section headers */
  amber: '#ff9900',
  /** External web links leaving the app (ECO, POLY, NEWS headlines) */
  electricBlue: '#38bdf8',
  /** Live CLI input caret and positive market deltas ONLY (never link hovers) */
  terminalGreen: '#00ff00',
  /** Negative market deltas and destructive states */
  negativeRed: '#ff4444',

  /** Text colors */
  textPrimary: '#ffffff',
  textZinc100: '#f4f4f5',
  textMuted: '#a1a1aa',

  /** Borders */
  borderSubtle: '#262626',
  borderCard: '#333333',
  borderCardHover: '#444444',
  borderDivider: '#3a3a3a',
  borderGrid: '#1f1f1f',

  /** Surfaces */
  surfaceBlack: '#000000',
  surfaceCard: '#050505',
  surfaceLegend: '#080808',
  surfaceHeader: '#0a0a0a',
  surfaceChip: '#1a1a1a',
} as const;

/** Canonical FND chart palette */
export const CHART_PALETTE = {
  series: {
    blue: '#3498db',
    green: '#2ecc71',
    yellow: '#f1c40f',
    orange: '#e67e22',
    amber: '#ff9900',
    red: '#e74c3c',
    purple: '#9b59b6',
    cyan: '#06b6d4',
    teal: '#1abc9c',
    sky: '#38bdf8',
  },
  grid: {
    stroke: '#1f1f1f',
    strokeDasharray: '3 3',
  },
  axis: {
    stroke: '#a1a1aa',
    strokeWidth: 1.25,
    fontSize: 12,
  },
} as const;

export const UI_CLASSES = {
  sectionHeader: 'text-sm font-bold uppercase tracking-wider text-[#ff9900]',
  sectionHeaderBorder: 'border-b border-[#3a3a3a] pb-1',
  chartCard: 'rounded border border-[#333] bg-[#050505] hover:border-[#444] transition-colors',
  chartCardHeader: 'bg-[#0a0a0a] border-b border-[#262626] px-3 py-2 flex items-center justify-between gap-2',
  chartCardTitle: 'text-[13px] font-bold text-white uppercase tracking-wider',
  chartCardLegend: 'bg-[#080808] border-b border-[#1f1f1f] px-3 py-1.5 text-xs',
  tickerChip:
    'inline-flex items-center gap-1.5 font-mono text-xs leading-none uppercase px-[7px] py-[3px] bg-[#1a1a1a] border border-[#ff9900]/70 hover:border-[#ff9900] text-[#ff9900] rounded transition-colors',
  tickerChipRemove:
    'inline-flex items-center justify-center text-[#ff9900]/70 hover:text-[#ff9900] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] rounded-sm cursor-pointer transition-colors',
  actionLink: 'text-[#ff9900] hover:underline cursor-pointer transition-colors',
  externalLink: 'text-[#38bdf8] hover:underline inline-flex items-center gap-1.5 transition-colors',
} as const;

export const PAGE_SHELL_CLASS =
  'flex-1 flex flex-col min-h-0 font-mono text-zinc-300';
