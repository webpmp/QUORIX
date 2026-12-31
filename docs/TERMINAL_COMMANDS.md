# QUORIX Terminal Commands

> Auto-generated from `src/utils/terminalCommands.ts`. Do not edit this table manually; run `npx tsx scripts/generate-terminal-commands-doc.ts`.

## Resolution Order

1. **`$XYZ`**: Always resolves as a ticker (`GP` view), even if `XYZ` is a command code.
2. **Bare command**: A bare token in `RESERVED_COMMAND_TOKENS` runs the command.
3. **`COMMAND TICKER`**: Runs the command with that ticker argument. The argument is always treated as a ticker, never re-parsed as a command (so `GP GP` or `GP WEAT` work as tickers).
4. **Bare ticker**: Any other single token matching the ticker pattern is validated as a ticker through `/api/market/search`.
5. **Natural-language fallback**: Anything else routes to `ASK QUORIX`.

## Command Table

| Code | Aliases | Description | Arguments | Collides With Ticker |
| --- | --- | --- | --- | --- |
| `ASK` | BWRITE, AI, QI | Consult AI analyst | `free_text` | AI (C3.ai Inc., NYSE) |
| `NEWS` | — | Real-time grounding | `optional_ticker` | — |
| `QTV` | — | Live market video feeds | `optional_ticker` | — |
| `GP` | GRAPH, CHART | Candlestick / Vol Chart | `optional_ticker` | Use $GP for Granite Point Mortgage Trust |
| `CORR` | CORRELATION | Correlation & portfolio analysis | `optional_ticker` | — |
| `PRM` | RISK | Exposure, risk & stress tests | `none` | Use $PRM for Perimeter Solutions |
| `HP` | HISTORICAL, PRICING | Price Archive table | `optional_ticker` | HP (HP Inc., NYSE) |
| `DES` | ANALYTICS, SECURITY | Core Info & Bio | `optional_ticker` | Use $DES for Despegar.com |
| `ANR` | ANALYST, RECS, RECOMMENDATIONS | Consensus estimates | `optional_ticker` | Use $RECS for RECS |
| `UA` | UNUSUAL, ACTIVITY SCANNER, SCANNER | Market momentum & vol scanner | `optional_ticker` | UA (Under Armour Inc., NYSE) |
| `HILO` | HIGHS, LOWS, BREADTH | 52-week highs, lows & breadth | `none` | — |
| `INST` | 13F, INSTITUTIONAL, ACTIVITY | 13F Holdings & Accumulation | `optional_ticker` | — |
| `OPTIONS` | OMON | Option chain, IV skew & term structure | `optional_ticker` | — |
| `CON` | — | House member trades filter | `free_text` | Use $CON for CON |
| `FND` | FUNDAMENTALS | DES Financial Health & Cash Flow | `optional_ticker` | Use $FND for FND |
| `SCR` | SCREENER | Quality Growth stock screener rankings | `none` | — |
| `CRNC` | CURRENCIES, FX, FOREX | Foreign Exchange Rates | `optional_ticker` | Use $CRNC for Cerence Inc. |
| `ECO` | ECONOMIC, INDICATOR, MACRO, FRED | FRED Macro & Calendar | `optional_ticker` | Use $ECO for ECO |
| `POLY` | POLYMARKET, PREDICTIONS, PREDICTION | Predictive market arbitrage | `optional_ticker` | — |
| `SETT` | SETTINGS, CONFIG, KEYS | Configure API Keys | `none` | Use $KEYS for Keysight Technologies |
| `HELP` | HLP, MANUAL | Syntax reference guide | `none` | Use $HELP / $HLP for HELP / HLP |

## How to Add a Command

1. Add one entry to `TERMINAL_COMMANDS` in `src/utils/terminalCommands.ts`.
2. Prefer short, non-ticker-like codes. If the code or an alias is also a known market ticker, document it in `collidesWithTicker`.
3. Regenerate this doc: `npx tsx scripts/generate-terminal-commands-doc.ts`.
4. Run the verification suite: `npx tsx scripts/verify-terminal-commands.ts`.

## Escape Hatch

Use `$TICKER` (e.g., `$AI`, `$HP`, `$UA`, `$GP`) or `GP TICKER` to force ticker resolution whenever a symbol collides with a command code or alias.
