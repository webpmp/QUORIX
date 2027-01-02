## Development Server Management

The goal is to avoid unnecessary development server instances while ensuring the AI coder always works against the correct project and checkout.

- Before starting a development server, check whether a healthy development server for the current project is already running.
- Identify the current project's root directory and verify that an existing server belongs to that project. Do not rely solely on a port number or process name.
- If a healthy server for the current project is already running, reuse it. Do not start another instance.
- If no healthy server for the current project exists, start it using the project's existing development command and configured port.
- Do not assume that a server from a previous session is still running or belongs to the current project.
- Do not hardcode a development port, project directory, process ID, or server instance into this instruction. Read the current project's configuration and runtime state.
- If the expected port is occupied by another project, identify the process and its working directory before taking action.
- Never kill unrelated processes or another project's healthy development server.
- Do not change project ports simply to work around an existing process.
- Avoid launching duplicate watchers, development servers, or backend processes.
- If multiple instances of the current project's server are running, identify which one is healthy and which ones are stale or redundant before taking action.
- Stop only confirmed stale or redundant processes belonging to the current project, and only when necessary.
- When browser verification is needed, connect to the existing project server whenever possible.
- Only restart a server when necessary, such as when it is unresponsive or a change genuinely requires a restart.
- Before restarting, explain why the restart is necessary.
- Do not repeatedly stop and restart the development server during routine coding, testing, or browser verification.
- After starting or restarting a server, verify that it is healthy and responding before proceeding.
- In the final report, state whether the existing server was reused, a new server was started, or a restart was required.
- Before launching any development command, check whether its associated frontend, backend, watcher, or child processes are already running for this project. Reuse the existing process tree rather than launching duplicate processes.

## Design System & Consistency Rules

- Always reuse `src/design/tokens.ts` and the shared UI primitives in `src/components/ui/` (`SectionHeader`, `ChartCard`, `TickerChip`, `ActionLink`, `ExternalLink`).
- Never hardcode arbitrary hex colors for links, headers, ticker chips, or chart axes/titles.
- Semantic color roles:
  - Amber (`#ff9900`): in-app terminal actions, command links, active tabs/filters, active ticker chips, section headers, and ticker symbols in page headers.
  - Electric Blue (`#38bdf8`): external web links leaving the app (`ECO`, `POLY`, `NEWS` headlines). Avoid stray `#7dd3fc` / `#3498db` variants for links or headers.
  - Terminal Green (`#00ff00`): live CLI input caret and positive market deltas only (never link hovers).
- Expanded chart cards keep the standard `border-[#333]` border (no amber/gold border highlight).
- All `LOGO | TICKER | COMPANY` headers must use `<SecurityHeader />` (non-clickable white ticker, muted `text-zinc-600` pipe, `text-zinc-300` company name, no exchange/CUSIP suffix).
- Screens sit flat on the main workspace canvas (no outer `border border-[#333] rounded p-4` wrapper around the whole screen).
- Every screen opens with `<PageHeader title="..." />` (with optional `rightSlot`) inside `PAGE_SHELL_CLASS`.
- Ticker-scoped screens place `<SecurityHeader />` directly below `<PageHeader />` without an extra nested box container.
- Only inner content cards, tables, and `<ChartCard />` / `<ExpandableChartCard />` components use card borders.
- Any screen-level `UPDATED` timestamp and refresh button must be rendered inside `<PageHeader rightSlot={...} />` on the same row as the page title.
- Tooltip overlays must have a visible border (`border-[#444] bg-[#0a0a0a]`), a speech-bubble caret pointing to the trigger icon, and ALL-CAPS headers (`text-[#ff9900] uppercase tracking-wider font-bold`); trigger icons (`?` / `ⓘ`) are borderless.