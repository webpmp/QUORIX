import fs from 'node:fs';
import path from 'node:path';
import { TERMINAL_COMMANDS } from '../src/utils/terminalCommands';

export function buildTerminalCommandsDoc(): string {
  const rows = TERMINAL_COMMANDS.map((cmd) => {
    const aliases = cmd.aliases.length > 0 ? cmd.aliases.join(', ') : '—';
    const collision = cmd.collidesWithTicker ?? '—';
    return `| \`${cmd.code}\` | ${aliases} | ${cmd.description} | \`${cmd.argumentSpec}\` | ${collision} |`;
  }).join('\n');

  return `# QUORIX Terminal Commands

> Auto-generated from \`src/utils/terminalCommands.ts\`. Do not edit this table manually; run \`npx tsx scripts/generate-terminal-commands-doc.ts\`.

## Resolution Order

1. **\`$XYZ\`**: Always resolves as a ticker (\`GP\` view), even if \`XYZ\` is a command code.
2. **Bare command**: A bare token in \`RESERVED_COMMAND_TOKENS\` runs the command.
3. **\`COMMAND TICKER\`**: Runs the command with that ticker argument. The argument is always treated as a ticker, never re-parsed as a command (so \`GP GP\` or \`GP WEAT\` work as tickers).
4. **Bare ticker**: Any other single token matching the ticker pattern is validated as a ticker through \`/api/market/search\`.
5. **Natural-language fallback**: Anything else routes to \`ASK QUORIX\`.

## Command Table

| Code | Aliases | Description | Arguments | Collides With Ticker |
| --- | --- | --- | --- | --- |
${rows}

## How to Add a Command

1. Add one entry to \`TERMINAL_COMMANDS\` in \`src/utils/terminalCommands.ts\`.
2. Prefer short, non-ticker-like codes. If the code or an alias is also a known market ticker, document it in \`collidesWithTicker\`.
3. Regenerate this doc: \`npx tsx scripts/generate-terminal-commands-doc.ts\`.
4. Run the verification suite: \`npx tsx scripts/verify-terminal-commands.ts\`.

## Escape Hatch

Use \`$TICKER\` (e.g., \`$AI\`, \`$HP\`, \`$UA\`, \`$GP\`) or \`GP TICKER\` to force ticker resolution whenever a symbol collides with a command code or alias.
`;
}

const outPath = path.resolve(process.cwd(), 'docs/TERMINAL_COMMANDS.md');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, buildTerminalCommandsDoc(), 'utf8');
console.log(`Generated ${outPath}`);
