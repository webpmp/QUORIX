export interface QiHistoryMessage {
  role: 'user' | 'assistant';
  text: string;
}

export const REFERENCE_WORD_RE =
  /\b(their|its|it|them|that\s+company|that\s+stock|the\s+company|this\s+one)\b/i;

export function updateActiveTickers(current: string[], newTickers: string[]): string[] {
  const cleaned = newTickers
    .map((t) => (t || '').trim().toUpperCase())
    .filter(Boolean);
  if (cleaned.length === 0) return current;
  const merged = [...cleaned, ...current.filter((t) => !cleaned.includes(t))];
  return merged.slice(0, 5);
}

export function buildQiHistory(
  messages: Array<{ sender: 'user' | 'terminal'; text: string }>,
  maxMessages = 6,
  maxAssistantChars = 1200,
  maxTotalChars = 3000
): QiHistoryMessage[] {
  const recent = messages.slice(-maxMessages).map((m): QiHistoryMessage => {
    const role = m.sender === 'user' ? 'user' : 'assistant';
    let text = (m.text || '').trim();
    if (role === 'assistant' && text.length > maxAssistantChars) {
      text = text.slice(0, maxAssistantChars) + '…';
    }
    return { role, text };
  });

  let total = recent.reduce((sum, m) => sum + m.text.length, 0);
  while (recent.length > 0 && total > maxTotalChars) {
    const removed = recent.shift()!;
    total -= removed.text.length;
  }
  return recent;
}

export function resolveQueryTickers(
  command: string,
  explicitTickers: string[],
  activeTickers: string[]
): { tickers: string[]; unresolvedReference: boolean } {
  if (explicitTickers.length > 0) {
    return { tickers: explicitTickers, unresolvedReference: false };
  }
  if (REFERENCE_WORD_RE.test(command || '')) {
    if (activeTickers.length > 0) {
      return { tickers: activeTickers.slice(0, 3), unresolvedReference: false };
    }
    return { tickers: [], unresolvedReference: true };
  }
  return { tickers: [], unresolvedReference: false };
}
