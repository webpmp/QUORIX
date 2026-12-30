import { calcAtmExpectedMove } from "../../utils/optionsPayoff";
import { findAtmStrike, formatDash, type OptionContractRecord } from "../../utils/optionsAnalytics";
import { formatHiloSessionDate } from "../../utils/hiloTakeaway";
import { formatUpdatedStamp } from "../../utils/qiNewsUtils";
import { getEasternDateString } from "./client";

/** Major US equity market holidays (YYYY-MM-DD). */
export const US_MARKET_HOLIDAYS = new Map<string, string>([
  ["2026-01-01", "New Year's Day"],
  ["2026-01-19", "Martin Luther King Jr. Day"],
  ["2026-02-16", "Presidents' Day"],
  ["2026-04-03", "Good Friday"],
  ["2026-05-25", "Memorial Day"],
  ["2026-06-19", "Juneteenth"],
  ["2026-07-03", "Independence Day (observed)"],
  ["2026-09-07", "Labor Day"],
  ["2026-11-26", "Thanksgiving Day"],
  ["2026-12-25", "Christmas Day"],
  ["2027-01-01", "New Year's Day"],
  ["2027-01-18", "Martin Luther King Jr. Day"],
  ["2027-02-15", "Presidents' Day"],
  ["2027-03-26", "Good Friday"],
  ["2027-05-31", "Memorial Day"],
  ["2027-06-18", "Juneteenth (observed)"],
  ["2027-07-05", "Independence Day (observed)"],
  ["2027-09-06", "Labor Day"],
  ["2027-11-25", "Thanksgiving Day"],
  ["2027-12-24", "Christmas Day (observed)"],
]);

export function isDirectionalMovePrompt(prompt: string): boolean {
  const p = (prompt || "").toLowerCase();
  return /\bwill\s+[a-z]{1,5}\s+(?:go|move|be)\s+(?:up|down|higher|lower)\b/.test(p);
}

export function isExpectedMoveAskPrompt(prompt: string): boolean {
  const p = (prompt || "").toLowerCase();
  return (
    /\b(expected|implied|priced\s+in(?:to)?)\s+move\b/.test(p) ||
    /\bwhat\s+move\s+is\s+priced\b/.test(p) ||
    isDirectionalMovePrompt(p)
  );
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function isWeekend(isoDate: string): boolean {
  const dow = new Date(`${isoDate}T12:00:00Z`).getUTCDay();
  return dow === 0 || dow === 6;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

export interface ResolvedExpiryTarget {
  expirationDate: string | null;
  usedDefault30d: boolean;
  holidayAdjusted: boolean;
  holidayNote: string | null;
  unrecognizedDate?: boolean;
}

function parseExplicitDate(prompt: string, todayEt: string): { iso: string | null; hadDatePhrase: boolean } {
  const [curY, curM, curD] = todayEt.split("-").map(Number);

  // Match "by M/D" or "on M/D"
  const slashMatch = prompt.match(/\b(?:by|on)\s+(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/i);
  if (slashMatch) {
    const month = parseInt(slashMatch[1], 10);
    const day = parseInt(slashMatch[2], 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) return { iso: null, hadDatePhrase: true };
    let year = slashMatch[3] ? parseInt(slashMatch[3], 10) : curY;
    if (year < 100) year += 2000;
    if (!slashMatch[3] && (month < curM || (month === curM && day < curD))) year++;
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return { iso, hadDatePhrase: true };
  }

  // Match "by Jan 29" / "by January 15"
  const monthMatch = prompt.match(/\b(?:by|on)\s+([a-z]+)\s+(\d{1,2})(?:,?\s*(\d{4}))?\b/i);
  if (monthMatch) {
    const monthKey = monthMatch[1].toLowerCase();
    const month = MONTH_MAP[monthKey];
    if (!month) {
      if (monthKey === "friday") return { iso: null, hadDatePhrase: false };
      return { iso: null, hadDatePhrase: true };
    }
    const day = parseInt(monthMatch[2], 10);
    if (day < 1 || day > 31) return { iso: null, hadDatePhrase: true };
    let year = monthMatch[3] ? parseInt(monthMatch[3], 10) : curY;
    if (!monthMatch[3] && (month < curM || (month === curM && day < curD))) year++;
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return { iso, hadDatePhrase: true };
  }

  return { iso: null, hadDatePhrase: false };
}

/**
 * Resolves explicit dates ("by Jan 8", "by January 15", "by 2/19") or "by Friday"
 * against the US market calendar. If Friday is a holiday, steps back to the prior
 * trading session. With no date given, defaults to the GP default (DTE >= 30).
 */
export function resolveTargetExpiryDate(
  prompt: string,
  expirations: Array<{ expiration_date: string; dte: number }>,
  now: Date = new Date(),
): ResolvedExpiryTarget {
  if (!expirations.length) {
    return { expirationDate: null, usedDefault30d: false, holidayAdjusted: false, holidayNote: null };
  }

  const todayEt = getEasternDateString(now);
  const p = (prompt || "").toLowerCase();

  // 1. Explicit date ("by Jan 8", "by January 15", "by 2/19")
  const explicit = parseExplicitDate(prompt, todayEt);
  if (explicit.hadDatePhrase) {
    if (!explicit.iso) {
      return { expirationDate: null, usedDefault30d: false, holidayAdjusted: false, holidayNote: null, unrecognizedDate: true };
    }
    const exact = expirations.find((e) => e.expiration_date === explicit.iso);
    if (exact) {
      return { expirationDate: exact.expiration_date, usedDefault30d: false, holidayAdjusted: false, holidayNote: null };
    }
    const onOrBefore = expirations
      .filter((e) => e.expiration_date <= explicit.iso! && e.dte >= 0)
      .sort((a, b) => b.expiration_date.localeCompare(a.expiration_date));
    if (onOrBefore.length > 0) {
      return { expirationDate: onOrBefore[0].expiration_date, usedDefault30d: false, holidayAdjusted: false, holidayNote: null };
    }
    return { expirationDate: null, usedDefault30d: false, holidayAdjusted: false, holidayNote: null };
  }

  // 2. "by Friday"
  const asksFriday = /\bfriday\b/.test(p);

  if (asksFriday) {
    const dow = new Date(`${todayEt}T12:00:00Z`).getUTCDay(); // 0=Sun..6=Sat
    const daysToFriday = (5 - dow + 7) % 7;
    let target = addDaysIso(todayEt, daysToFriday);
    let holidayAdjusted = false;
    let holidayNote: string | null = null;

    if (US_MARKET_HOLIDAYS.has(target)) {
      const holidayName = US_MARKET_HOLIDAYS.get(target)!;
      const origTarget = target;
      holidayAdjusted = true;
      do {
        target = addDaysIso(target, -1);
      } while (isWeekend(target) || US_MARKET_HOLIDAYS.has(target));
      holidayNote = `Friday ${formatHiloSessionDate(origTarget)} is a market holiday (${holidayName}); using prior session ${formatHiloSessionDate(target)}.`;
    }

    const exact = expirations.find((e) => e.expiration_date === target);
    if (exact) {
      return { expirationDate: exact.expiration_date, usedDefault30d: false, holidayAdjusted, holidayNote };
    }
    // Nearest expiry on or before target
    const onOrBefore = expirations
      .filter((e) => e.expiration_date <= target && e.dte >= 0)
      .sort((a, b) => b.expiration_date.localeCompare(a.expiration_date));
    if (onOrBefore.length > 0) {
      return { expirationDate: onOrBefore[0].expiration_date, usedDefault30d: false, holidayAdjusted, holidayNote };
    }
    return { expirationDate: null, usedDefault30d: false, holidayAdjusted, holidayNote };
  }

  // No date given -> GP default: first expiry >= 30 days out
  const monthPlus = expirations.filter((e) => e.dte >= 30).sort((a, b) => a.dte - b.dte);
  if (monthPlus.length > 0) {
    return { expirationDate: monthPlus[0].expiration_date, usedDefault30d: true, holidayAdjusted: false, holidayNote: null };
  }
  const fallback = expirations.filter((e) => e.dte >= 1).sort((a, b) => a.dte - b.dte);
  return {
    expirationDate: fallback[0]?.expiration_date ?? expirations[0].expiration_date,
    usedDefault30d: true,
    holidayAdjusted: false,
    holidayNote: null,
  };
}

export interface ExpectedMoveAskChainInput {
  symbol: string;
  as_of: string;
  underlying_spot: number | null;
  expirations: Array<{ expiration_date: string; dte: number }>;
  contracts: OptionContractRecord[];
}

/**
 * Produces a fully deterministic ASK answer using calcAtmExpectedMove.
 * The LLM must not calculate or supply any number.
 */
export function formatExpectedMoveAskAnswer(
  chain: ExpectedMoveAskChainInput,
  prompt: string,
  now: Date = new Date(),
): string {
  const sym = chain.symbol.toUpperCase();
  const resolved = resolveTargetExpiryDate(prompt, chain.expirations, now);
  if (resolved.unrecognizedDate) {
    return `Could not understand the requested expiration date for ${sym}. Try a date like "by Friday", "by Jan 29", or "by 2/19".`;
  }
  if (!resolved.expirationDate || chain.underlying_spot === null) {
    return `Expected move data is unavailable for ${sym}. No estimate is provided.`;
  }

  const expMeta = chain.expirations.find((e) => e.expiration_date === resolved.expirationDate);
  const expContracts = chain.contracts.filter((c) => c.expiration_date === resolved.expirationDate);
  const atmStrike = findAtmStrike(expContracts, chain.underlying_spot);
  if (atmStrike === null) {
    return `Expected move data is unavailable for ${sym} expiring ${formatHiloSessionDate(resolved.expirationDate)}. No estimate is provided.`;
  }

  const call = expContracts.find((c) => c.strike === atmStrike && c.type === "call");
  const put = expContracts.find((c) => c.strike === atmStrike && c.type === "put");
  const em = calcAtmExpectedMove(
    chain.underlying_spot,
    call?.bid ?? null,
    call?.ask ?? null,
    put?.bid ?? null,
    put?.ask ?? null,
  );

  if (em.status !== "ok" || em.move === null || em.percent === null || em.low === null || em.high === null) {
    return `Expected move data is unavailable for ${sym} expiring ${formatHiloSessionDate(resolved.expirationDate)} (ATM call or put quote is missing, zero-bid, or crossed). No estimate is provided.`;
  }

  const lines = [
    ...(isDirectionalMovePrompt(prompt)
      ? ["QUORIX does not predict direction. Below is the market-implied expected move size:", ""]
      : []),
    `**${sym} Expected Move** (indicative / delayed 15 min):`,
    `- **Move:** ±$${formatDash(em.move, 2)} (${formatDash(em.percent, 1)}%)`,
    `- **Range:** $${formatDash(em.low, 2)} – $${formatDash(em.high, 2)}`,
    `- **Spot:** $${formatDash(chain.underlying_spot, 2)}`,
    `- **Expiry:** ${formatHiloSessionDate(resolved.expirationDate)}${expMeta ? ` (${expMeta.dte}d)` : ""}${resolved.usedDefault30d ? " [default 30+ days]" : ""}`,
    `- **${formatUpdatedStamp(chain.as_of)}**`,
  ];
  if (resolved.holidayNote) {
    lines.push(`- **Calendar note:** ${resolved.holidayNote}`);
  }
  lines.push("Market-implied ATM straddle estimate (call mid + put mid); not a directional forecast.");
  return lines.join("\n");
}
