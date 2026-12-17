import type { HiloBreadthHistoryFile, HiloDailyRecord } from './hiloStorage';

export type HiloHistoryPeriod = '1M' | '3M' | '6M' | '1Y' | '2Y';

export const HILO_PERIOD_SESSIONS: Record<HiloHistoryPeriod, number> = {
  '1M': 21,
  '3M': 63,
  '6M': 126,
  '1Y': 252,
  '2Y': 504,
};

export interface HiloHistoryPoint {
  date: string;
  isMissing: boolean;
  intradayNewHighs: number | null;
  intradayNewLows: number | null;
  intradayNetNewHighs: number | null;
  closingNewHighs: number | null;
  closingNewLows: number | null;
  closingNetNewHighs: number | null;
  intradayHighLowRatio: number | null;
  closingHighLowRatio: number | null;
  evaluatedCount: number | null;
  eligibleCount: number | null;
  coverage: number | null;
  isComplete: boolean;
  isMature: boolean;
  provenance: 'backfilled' | 'prospective' | null;
  filterRuleVersion: string | null;
  intradayMa20: number | null;
  intradayMa50: number | null;
  intradayMa200: number | null;
  closingMa20: number | null;
  closingMa50: number | null;
  closingMa200: number | null;
}

export interface HiloHistoryResponse {
  period: HiloHistoryPeriod;
  requestedSessions: number;
  filterRuleVersion: string | null;
  totalAvailableSessions: number;
  returnedSessions: number;
  missingSessions: number;
  incompleteOrImmatureSessions: number;
  survivorshipNote: string;
  series: HiloHistoryPoint[];
}

function computeSmaSeries(
  values: (number | null)[],
  validFlags: boolean[],
  windowSize: number
): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  for (let i = windowSize - 1; i < values.length; i++) {
    let sum = 0;
    let valid = true;
    for (let j = i - windowSize + 1; j <= i; j++) {
      const v = values[j];
      if (!validFlags[j] || v === null || !Number.isFinite(v)) {
        valid = false;
        break;
      }
      sum += v;
    }
    if (valid) {
      out[i] = sum / windowSize;
    }
  }
  return out;
}

export function buildHiloHistorySeries(
  history: HiloBreadthHistoryFile,
  calendarDates: string[] | null,
  period: HiloHistoryPeriod
): HiloHistoryResponse {
  const requestedSessions = HILO_PERIOD_SESSIONS[period];
  const records = [...history.records].sort((a, b) => a.date.localeCompare(b.date));

  if (records.length === 0) {
    return {
      period,
      requestedSessions,
      filterRuleVersion: null,
      totalAvailableSessions: 0,
      returnedSessions: 0,
      missingSessions: 0,
      incompleteOrImmatureSessions: 0,
      survivorshipNote:
        'Historical backfilled data reflects the current eligible HILO universe and does not represent historical index or security membership.',
      series: [],
    };
  }

  const versions = new Set(records.map((r) => r.filterRuleVersion));
  if (versions.size > 1) {
    throw new Error(
      `Mixed filter rule versions detected in HILO history (${Array.from(versions).join(', ')}). Rebuild required before serving trends.`
    );
  }
  const filterRuleVersion = records[0].filterRuleVersion;

  const byDate = new Map<string, HiloDailyRecord>();
  for (const r of records) {
    byDate.set(r.date, r);
  }

  const firstDate = records[0].date;
  const lastDate = records[records.length - 1].date;
  const timeline =
    calendarDates && calendarDates.length > 0
      ? calendarDates.filter((d) => d >= firstDate && d <= lastDate).sort()
      : records.map((r) => r.date);

  const validFlags: boolean[] = [];
  const intradayNets: (number | null)[] = [];
  const closingNets: (number | null)[] = [];

  const fullPoints: HiloHistoryPoint[] = timeline.map((date) => {
    const rec = byDate.get(date);
    if (!rec) {
      validFlags.push(false);
      intradayNets.push(null);
      closingNets.push(null);
      return {
        date,
        isMissing: true,
        intradayNewHighs: null,
        intradayNewLows: null,
        intradayNetNewHighs: null,
        closingNewHighs: null,
        closingNewLows: null,
        closingNetNewHighs: null,
        intradayHighLowRatio: null,
        closingHighLowRatio: null,
        evaluatedCount: null,
        eligibleCount: null,
        coverage: null,
        isComplete: false,
        isMature: false,
        provenance: null,
        filterRuleVersion: null,
        intradayMa20: null,
        intradayMa50: null,
        intradayMa200: null,
        closingMa20: null,
        closingMa50: null,
        closingMa200: null,
      };
    }

    const isUsable = rec.isComplete && rec.isMature;
    validFlags.push(isUsable);
    intradayNets.push(rec.intraday.netNewHighs);
    closingNets.push(rec.closing.netNewHighs);

    return {
      date: rec.date,
      isMissing: false,
      intradayNewHighs: rec.intraday.newHighs,
      intradayNewLows: rec.intraday.newLows,
      intradayNetNewHighs: rec.intraday.netNewHighs,
      closingNewHighs: rec.closing.newHighs,
      closingNewLows: rec.closing.newLows,
      closingNetNewHighs: rec.closing.netNewHighs,
      intradayHighLowRatio: rec.intraday.newLows > 0 ? rec.intraday.highLowRatio : null,
      closingHighLowRatio: rec.closing.newLows > 0 ? rec.closing.highLowRatio : null,
      evaluatedCount: rec.evaluatedCount,
      eligibleCount: rec.eligibleCount,
      coverage: rec.coverage,
      isComplete: rec.isComplete,
      isMature: rec.isMature,
      provenance: rec.provenance,
      filterRuleVersion: rec.filterRuleVersion,
      intradayMa20: null,
      intradayMa50: null,
      intradayMa200: null,
      closingMa20: null,
      closingMa50: null,
      closingMa200: null,
    };
  });

  // Compute MAs across full chronological history before slicing
  const iMa20 = computeSmaSeries(intradayNets, validFlags, 20);
  const iMa50 = computeSmaSeries(intradayNets, validFlags, 50);
  const iMa200 = computeSmaSeries(intradayNets, validFlags, 200);
  const cMa20 = computeSmaSeries(closingNets, validFlags, 20);
  const cMa50 = computeSmaSeries(closingNets, validFlags, 50);
  const cMa200 = computeSmaSeries(closingNets, validFlags, 200);

  for (let i = 0; i < fullPoints.length; i++) {
    fullPoints[i].intradayMa20 = iMa20[i];
    fullPoints[i].intradayMa50 = iMa50[i];
    fullPoints[i].intradayMa200 = iMa200[i];
    fullPoints[i].closingMa20 = cMa20[i];
    fullPoints[i].closingMa50 = cMa50[i];
    fullPoints[i].closingMa200 = cMa200[i];
  }

  const sliced = fullPoints.slice(Math.max(0, fullPoints.length - requestedSessions));
  const missingSessions = sliced.filter((p) => p.isMissing).length;
  const incompleteOrImmatureSessions = sliced.filter(
    (p) => !p.isMissing && (!p.isComplete || !p.isMature)
  ).length;

  return {
    period,
    requestedSessions,
    filterRuleVersion,
    totalAvailableSessions: fullPoints.length,
    returnedSessions: sliced.length,
    missingSessions,
    incompleteOrImmatureSessions,
    survivorshipNote:
      'Historical backfilled data reflects the current eligible HILO universe and does not represent historical index or security membership.',
    series: sliced,
  };
}
