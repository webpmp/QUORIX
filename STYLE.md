# QUORIX Terminal Design System & Style Standard

This document outlines the typography, contrast, color, and density standards established by the **Portfolio Risk Monitor (PRM)** standard across all QUORIX Terminal screens.

---

## 1. Typography Scale

All text in the application adheres to the following floor scale. Arbitrary pixel font sizes (`text-[9px]`, `text-[10px]`, etc.) are forbidden outside justified test or canvas scenarios:

| Category | Token / Class | Size | Typical Usages |
|---|---|---|---|
| **Labels & Captions** | `--text-label` / `text-xs` | 12px (0.75rem) | Table column headers, card titles, metadata, pill tags, badges |
| **Body & Table Cells** | `--text-body` / `text-[13px]` | 13px (0.8125rem) | Table row cells, description paragraphs, form inputs, dialog copy |
| **QI Subheaders** | `text-sm` | 14px (0.875rem) | ASK/QI section subheaders (`##` headings in `QiMarkdown`) |
| **Headline / Stat Numbers** | Values (`text-sm`, `text-base`, `text-lg`) | 14px–20px | Financial metrics, dollar values, percentages, ticker symbols |

---

## 2. Text Tiers & Contrast Standard

All text on near-black backgrounds (`#010101`, `#050505`, `#080808`, `#0a0a0a`) must meet or exceed a **4.5:1** contrast ratio:

- **Primary Text Tier:** Near-white (`#ffffff`, `text-zinc-100`, `text-zinc-200`) for active data, metrics, and key headings.
- **Secondary Text Tier:** High-contrast gray (`text-zinc-300`, `text-zinc-400`). **Do not use `text-zinc-500`, `text-zinc-600`, `text-gray-500`, or `text-gray-600` on dark surfaces**.
- **Status Colors:**
  - **Positive / Buy / Low Risk:** `#00ff00`
  - **Warning / Moderate Risk / Highlights:** `#ff9900`
  - **Negative / High Risk / Losses:** `#ff4444`
  - **Selected / Informational:** `#3498db`

---

## 3. Borders & Dividers

Faint, invisible borders on dark surfaces have been unified to semantic border tokens:

- **Subtle Borders (`border-subtle`):** `#3a3a3a` (used on cards, panels, inputs, buttons).
- **Dividers (`border-divider`):** `#2e2e2e` (used for table row separators, internal section lines).

---

## 4. Interactive Buttons & Navigation Pills

- Minimum height of **32px** (`min-h-8`).
- Font size of **12px** (`text-xs`).
- Bold uppercase typography with consistent focus and hover states (`hover:border-[#ff9900]`, `focus-visible:ring-1`).

---

## 5. Density & High-Density Screens

For dense financial data (such as the Correlation Matrix in `CORR`, 13F Holdings in `INST`, Sector Breakdown in `SECT`, and Order Tables in `POLY`):

1. **Do not shrink text** below the 12px label / 13px cell standard to fit columns.
2. Use horizontal scroll wrappers (`overflow-x-auto`) or column wrapping (`whitespace-nowrap` on figures, `truncate` on company names).
3. Ensure numerical data is tabular (`tabular-nums font-mono`).

---

## 6. Regression Testing

Run the automated typography and contrast check:
```bash
npm run check:typography
```
This check ensures no arbitrary `<12px` font classes or low-contrast gray text classes are introduced into the codebase.

---

## Quorix Intelligence (QI) Response UI

- **Header & Badge (`src/components/MessageView.tsx`, `src/components/QiBadge.tsx`)**: Renders `QiBadge` + `QUORIX INTELLIGENCE` when complete, or a live typed status trace (`GET /api/qi/status/:requestId`, 2-minute expiry in `src/server/qiStatusTracker.ts`) with a `TRACE (N)` toggle.
- **Skeleton Loaders (`QiSkeleton` in `src/components/MessageView.tsx`)**: Shapes for `generic`, `table`, `news`, `chart`, and `fundamentals` (`qi-skeleton-bar` in `src/index.css`, static under `prefers-reduced-motion`).
- **Provenance & Details Modal (`src/components/MessageView.tsx`)**: Displays `Sparkles` (Gemini), `Cpu` (local), or `Database` (data-only) icon; clicking opens the details modal listing model, grounding, fallback reason, and data providers.
- **Multi-Line List Spacing (`src/components/QiMarkdown.tsx`)**: Applies `qi-li-multiline` for wrapped list items.
- **Inline Block Buttons (`src/components/QiBlockButton.tsx`)**:
  - `toggle`: `px-2 py-0.5 rounded border text-xs font-mono font-bold uppercase`; active `bg-[#00ff00] text-black border-[#00ff00] font-extrabold`, inactive `bg-black border-[#333] text-zinc-400 hover:text-white`.
  - `command`: matches `src/components/CommandPanel.tsx` (`bg-black border-[#3a3a3a] text-[#ff9900] hover:bg-[#111] hover:border-[#ff9900]`).

## Chart Color Roles (`src/components/chart/chartTheme.ts`)

- **Direction**: `up` (`#2bff88` in `SOFT_PHOSPHOR`, `#00ff00` in `CURRENT`), `down` (`#ff5c5c` in `SOFT_PHOSPHOR`, `#ff4444` in `CURRENT`), `candleHollowFill` (`#0a0a0a`).
- **UI**: `select` (`#ff9900`), `action` (`#3498db`), `text` (`#e4e4e7`), `textMuted` (`#a1a1aa`), `border` (`#333`), `panelBg` (`#09090b`), `grid` (`#222`), `axisLabel` (`#e4e4e7`), `axisTick` (`#444`).
- **Series**: `ma3` (`#ff9900`), `ema9` (`#38bdf8`), `ema20` (`#f472b6`), `sma50` (`#eab308`), `vwap` (`#2dd4bf`), `bb` (`#60a5fa`), `psar` (`#fbbf24`), `rsi` (`#9b59b6`), `macdLine` (`#38bdf8`), `macdSignal` (`#ff9900`), `macdHistUp`/`macdHistDown` (derived from `direction.up`/`direction.down`), `stochK` (`#22d3ee`), `stochD` (`#f97316`), `cci` (`#a3e635`), `adx` (`#facc15`), `diPlus` (`#22c55e`), `diMinus` (`#ef4444`), `atr` (`#f59e0b`), `obv` (`#06b6d4`), `roc` (`#ec4899`), `volMa` (`#ff9900`).
- **Zones**: `overbought` (`#ef4444`), `oversold` (`#22c55e`).
- **Pattern**: `bullish` (`#22c55e`), `bearish` (`#ef4444`), `neutral` (`#e879f9`), `trendline` (`#d2b4de`).
