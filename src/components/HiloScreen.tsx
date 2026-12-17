import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Skeleton } from './Skeleton';
import StickyScreenHeader from './StickyScreenHeader';
import { SortableTh } from './SortableTh';
import { HiloTrendChart } from './HiloTrendChart';
import { computeHiloTakeaway, formatHiloSessionDate } from '../utils/hiloTakeaway';
import { InfoTooltipIcon } from './TerminalTooltip';
import type { HiloHistoryPeriod, HiloHistoryResponse } from '../server/hiloHistoryService';

interface HiloBreadthMetrics {
  newHighs: number;
  newLows: number;
  netNewHighs: number;
  highLowRatio: number | null;
}

interface HiloSummaryRecord {
  date: string;
  filterRuleVersion: string;
  provenance: 'backfilled' | 'prospective';
  eligibleCount: number;
  validBarCount: number;
  sufficientHistoryCount: number;
  evaluatedCount: number;
  coverage: number;
  isComplete: boolean;
  maturity: number;
  isMature: boolean;
  intraday: HiloBreadthMetrics;
  closing: HiloBreadthMetrics;
  approachingHighCount: number;
  approachingLowCount: number;
}

interface HiloStockRow {
  symbol: string;
  sessionDate?: string;
  close?: number;
  high?: number;
  low?: number;
  priorHigh251?: number;
  priorLow251?: number;
  priorCloseHigh251?: number;
  priorCloseLow251?: number;
  isNewIntradayHigh: boolean;
  isNewIntradayLow: boolean;
  isNewClosingHigh: boolean;
  isNewClosingLow: boolean;
  isApproachingHigh: boolean;
  isApproachingLow: boolean;
}

type StockCategory =
  | 'intraday_highs'
  | 'intraday_lows'
  | 'closing_highs'
  | 'closing_lows'
  | 'approaching_highs'
  | 'approaching_lows';

type SortKey = 'symbol' | 'close' | 'high' | 'low' | 'priorHigh251' | 'priorLow251';

export default function HiloScreen({
  onSelectTicker,
}: {
  onSelectTicker?: (symbol: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<'overview' | 'trending' | 'stocks' | 'sectors'>('overview');
  const [sectorsData, setSectorsData] = useState<any>(null);
  const [sectorsLoading, setSectorsLoading] = useState(false);
  const [sectorsError, setSectorsError] = useState<string | null>(null);
  const [selectedSector, setSelectedSector] = useState<string>('TECHNOLOGY');
  const [showOverviewSource, setShowOverviewSource] = useState(false);
  const [showTrendingSource, setShowTrendingSource] = useState(false);
  const [showSectorsSource, setShowSectorsSource] = useState(false);
  const [sectorPeriod, setSectorPeriod] = useState<HiloHistoryPeriod>('3M');
  const [sectorHistory, setSectorHistory] = useState<any>(null);
  const [sectorHistoryLoading, setSectorHistoryLoading] = useState(false);
  const [period, setPeriod] = useState<HiloHistoryPeriod>('3M');
  const [historyData, setHistoryData] = useState<HiloHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [summary, setSummary] = useState<HiloSummaryRecord | null>(null);
  const [survivorshipNote, setSurvivorshipNote] = useState<string>('');
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [category, setCategory] = useState<StockCategory>('intraday_highs');
  const [searchQuery, setSearchQuery] = useState('');
  const [stocks, setStocks] = useState<HiloStockRow[]>([]);
  const [stocksLoading, setStocksLoading] = useState(false);
  const [stocksError, setStocksError] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({
    key: 'symbol',
    dir: 'asc',
  });

  useEffect(() => {
    if (activeTab !== 'sectors') return;
    let cancelled = false;
    setSectorHistoryLoading(true);
    fetch(`/api/hilo/sectors/history?sector=${encodeURIComponent(selectedSector)}&period=${sectorPeriod}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.success && Array.isArray(data.series)) {
          setSectorHistory(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSectorHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedSector, sectorPeriod]);

  useEffect(() => {
    if (activeTab !== 'sectors') return;
    let cancelled = false;
    setSectorsLoading(true);
    fetch('/api/hilo/sectors')
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.success && Array.isArray(data.rows)) {
          setSectorsData(data);
          setSectorsError(null);
        } else {
          setSectorsError(data.error || 'Failed to load HILO sectors.');
        }
      })
      .catch((err) => {
        if (!cancelled) setSectorsError(err?.message || 'Failed to load HILO sectors.');
      })
      .finally(() => {
        if (!cancelled) setSectorsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'sectors') return;
    let cancelled = false;
    setSectorHistoryLoading(true);
    fetch(`/api/hilo/sectors/history?sector=${encodeURIComponent(selectedSector)}&period=${sectorPeriod}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.success && Array.isArray(data.series)) {
          setSectorHistory(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSectorHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedSector, sectorPeriod]);

  useEffect(() => {
    if (activeTab !== 'trending') return;
    let cancelled = false;
    setHistoryLoading(true);
    fetch(`/api/hilo/history?period=${period}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.success && Array.isArray(data.series)) {
          setHistoryData(data as HiloHistoryResponse);
          setHistoryError(null);
        } else {
          setHistoryError(data.error || 'Failed to load HILO history.');
        }
      })
      .catch((err) => {
        if (!cancelled) setHistoryError(err?.message || 'Failed to load HILO history.');
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, period]);

  useEffect(() => {
    if (activeTab !== 'sectors') return;
    let cancelled = false;
    setSectorHistoryLoading(true);
    fetch(`/api/hilo/sectors/history?sector=${encodeURIComponent(selectedSector)}&period=${sectorPeriod}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.success && Array.isArray(data.series)) {
          setSectorHistory(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSectorHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedSector, sectorPeriod]);

  useEffect(() => {
    if (activeTab !== 'sectors') return;
    let cancelled = false;
    setSectorsLoading(true);
    fetch('/api/hilo/sectors')
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.success && Array.isArray(data.rows)) {
          setSectorsData(data);
          setSectorsError(null);
        } else {
          setSectorsError(data.error || 'Failed to load HILO sectors.');
        }
      })
      .catch((err) => {
        if (!cancelled) setSectorsError(err?.message || 'Failed to load HILO sectors.');
      })
      .finally(() => {
        if (!cancelled) setSectorsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'sectors') return;
    let cancelled = false;
    setSectorHistoryLoading(true);
    fetch(`/api/hilo/sectors/history?sector=${encodeURIComponent(selectedSector)}&period=${sectorPeriod}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.success && Array.isArray(data.series)) {
          setSectorHistory(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSectorHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedSector, sectorPeriod]);

  useEffect(() => {
    let cancelled = false;
    setSummaryLoading(true);
    fetch('/api/hilo/summary')
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.success && data.record) {
          setSummary(data.record);
          setSurvivorshipNote(data.survivorshipNote || '');
          setSummaryError(null);
        } else {
          setSummaryError(data.error || 'Failed to load HILO summary.');
        }
      })
      .catch((err) => {
        if (!cancelled) setSummaryError(err?.message || 'Failed to load HILO summary.');
      })
      .finally(() => {
        if (!cancelled) setSummaryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'sectors') return;
    let cancelled = false;
    setSectorHistoryLoading(true);
    fetch(`/api/hilo/sectors/history?sector=${encodeURIComponent(selectedSector)}&period=${sectorPeriod}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.success && Array.isArray(data.series)) {
          setSectorHistory(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSectorHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedSector, sectorPeriod]);

  useEffect(() => {
    if (activeTab !== 'sectors') return;
    let cancelled = false;
    setSectorsLoading(true);
    fetch('/api/hilo/sectors')
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.success && Array.isArray(data.rows)) {
          setSectorsData(data);
          setSectorsError(null);
        } else {
          setSectorsError(data.error || 'Failed to load HILO sectors.');
        }
      })
      .catch((err) => {
        if (!cancelled) setSectorsError(err?.message || 'Failed to load HILO sectors.');
      })
      .finally(() => {
        if (!cancelled) setSectorsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'sectors') return;
    let cancelled = false;
    setSectorHistoryLoading(true);
    fetch(`/api/hilo/sectors/history?sector=${encodeURIComponent(selectedSector)}&period=${sectorPeriod}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.success && Array.isArray(data.series)) {
          setSectorHistory(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSectorHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedSector, sectorPeriod]);

  useEffect(() => {
    if (activeTab !== 'trending') return;
    let cancelled = false;
    setHistoryLoading(true);
    fetch(`/api/hilo/history?period=${period}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.success && Array.isArray(data.series)) {
          setHistoryData(data as HiloHistoryResponse);
          setHistoryError(null);
        } else {
          setHistoryError(data.error || 'Failed to load HILO history.');
        }
      })
      .catch((err) => {
        if (!cancelled) setHistoryError(err?.message || 'Failed to load HILO history.');
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, period]);

  useEffect(() => {
    if (activeTab !== 'sectors') return;
    let cancelled = false;
    setSectorHistoryLoading(true);
    fetch(`/api/hilo/sectors/history?sector=${encodeURIComponent(selectedSector)}&period=${sectorPeriod}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.success && Array.isArray(data.series)) {
          setSectorHistory(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSectorHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedSector, sectorPeriod]);

  useEffect(() => {
    if (activeTab !== 'sectors') return;
    let cancelled = false;
    setSectorsLoading(true);
    fetch('/api/hilo/sectors')
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.success && Array.isArray(data.rows)) {
          setSectorsData(data);
          setSectorsError(null);
        } else {
          setSectorsError(data.error || 'Failed to load HILO sectors.');
        }
      })
      .catch((err) => {
        if (!cancelled) setSectorsError(err?.message || 'Failed to load HILO sectors.');
      })
      .finally(() => {
        if (!cancelled) setSectorsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'sectors') return;
    let cancelled = false;
    setSectorHistoryLoading(true);
    fetch(`/api/hilo/sectors/history?sector=${encodeURIComponent(selectedSector)}&period=${sectorPeriod}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.success && Array.isArray(data.series)) {
          setSectorHistory(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSectorHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedSector, sectorPeriod]);

  useEffect(() => {
    if (activeTab !== 'stocks') return;
    let cancelled = false;
    setStocksLoading(true);
    const params = new URLSearchParams({ category });
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    fetch(`/api/hilo/stocks?${params.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.success && Array.isArray(data.rows)) {
          setStocks(data.rows);
          setStocksError(null);
        } else {
          setStocksError(data.error || 'Failed to load HILO stocks.');
        }
      })
      .catch((err) => {
        if (!cancelled) setStocksError(err?.message || 'Failed to load HILO stocks.');
      })
      .finally(() => {
        if (!cancelled) setStocksLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, category, searchQuery]);

  const sortedStocks = useMemo(() => {
    const copy = [...stocks];
    copy.sort((a, b) => {
      const av = a[sort.key];
      const bv = b[sort.key];
      if (typeof av === 'string' && typeof bv === 'string') {
        return sort.dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      const an = typeof av === 'number' ? av : -Infinity;
      const bn = typeof bv === 'number' ? bv : -Infinity;
      return sort.dir === 'asc' ? an - bn : bn - an;
    });
    return copy;
  }, [stocks, sort]);

  const handleSort = (key: SortKey) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'symbol' ? 'asc' : 'desc' }
    );
  };

  const fmtRatio = (r: number | null) => (r === null ? 'N/A (0 lows)' : r.toFixed(2));
  const fmtPrice = (v?: number) => (typeof v === 'number' ? `$${v.toFixed(2)}` : '—');

  return (
    <div className="flex-1 flex flex-col h-full bg-[#050505] text-zinc-200 font-mono text-xs select-none overflow-hidden">
      <StickyScreenHeader>
        <div className="shrink-0 border-b border-zinc-800 pb-2 mb-3 select-none flex flex-wrap items-center justify-between gap-3">
          <span className="text-white text-base font-bold uppercase tracking-wider">
            MARKET HIGHS &amp; LOWS
          </span>

          <div
            role="tablist"
            aria-label="HILO views"
            className="inline-flex items-center gap-1.5 shrink-0 overflow-x-auto scrollbar-none"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'overview'}
              onClick={() => setActiveTab('overview')}
              className={`px-3 py-1.5 rounded text-xs font-extrabold uppercase tracking-wider border transition-colors shrink-0 inline-flex items-center justify-center cursor-pointer ${
                activeTab === 'overview'
                  ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900]'
                  : 'bg-black border-[#3a3a3a] text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
              }`}
            >
              <span>OVERVIEW</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'trending'}
              onClick={() => setActiveTab('trending')}
              className={`px-3 py-1.5 rounded text-xs font-extrabold uppercase tracking-wider border transition-colors shrink-0 inline-flex items-center justify-center cursor-pointer ${
                activeTab === 'trending'
                  ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900]'
                  : 'bg-black border-[#3a3a3a] text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
              }`}
            >
              <span>TRENDING</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'stocks'}
              onClick={() => setActiveTab('stocks')}
              className={`px-3 py-1.5 rounded text-xs font-extrabold uppercase tracking-wider border transition-colors shrink-0 inline-flex items-center justify-center cursor-pointer ${
                activeTab === 'stocks'
                  ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900]'
                  : 'bg-black border-[#3a3a3a] text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
              }`}
            >
              <span>STOCKS</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'sectors'}
              onClick={() => setActiveTab('sectors')}
              className={`px-3 py-1.5 rounded text-xs font-extrabold uppercase tracking-wider border transition-colors shrink-0 inline-flex items-center justify-center cursor-pointer ${
                activeTab === 'sectors'
                  ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900]'
                  : 'bg-black border-[#3a3a3a] text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
              }`}
            >
              <span>SECTORS</span>
            </button>
          </div>
        </div>
      </StickyScreenHeader>

      {/* Body */}
      <div className="flex-1 overflow-y-auto space-y-4">
        {summaryLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-36 w-full" />
          </div>
        ) : summaryError || !summary ? (
          <div className="p-4 border border-rose-500/40 bg-rose-950/20 text-xs text-rose-300">
            {summaryError || 'No HILO data available.'}
          </div>
        ) : activeTab === 'overview' ? (
          <>
            {/* Deterministic Market Takeaway */}
            {(() => {
              const takeaway = computeHiloTakeaway({
                evaluatedCount: summary.evaluatedCount,
                isComplete: summary.isComplete,
                isMature: summary.isMature,
                intraday: summary.intraday,
                closing: summary.closing,
              });
              return (
                <div className="p-5 border border-[#3a3a3a] bg-[#0a0a0a] rounded space-y-4 text-left">
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-4">
                      <span className="text-sm md:text-base font-bold text-[#38bdf8] tracking-wider uppercase">
                        MARKET TAKEAWAY
                      </span>
                      <span className="text-zinc-400 font-medium">
                        {formatHiloSessionDate(summary.asOfDate)}
                      </span>
                    </div>
                    {takeaway.sentiment && (
                      <span
                        className={`text-lg md:text-xl font-bold tracking-wider uppercase ${
                          takeaway.sentiment === 'BULLISH'
                            ? 'text-[#22c55e]'
                            : takeaway.sentiment === 'BEARISH'
                              ? 'text-[#ef4444]'
                              : takeaway.sentiment === 'MIXED'
                                ? 'text-[#f59e0b]'
                                : 'text-zinc-400'
                        }`}
                      >
                        {takeaway.sentiment}
                      </span>
                    )}
                  </div>
                  <div className="space-y-2">
                    <p className="text-lg font-semibold text-zinc-100 leading-snug">{takeaway.headline}</p>
                    {takeaway.supportingSentence && (
                      <p className="text-xs text-zinc-300 max-w-2xl leading-relaxed">{takeaway.supportingSentence}</p>
                    )}
                  </div>
                  {takeaway.ruleId !== '1' &&
                    takeaway.ruleId !== '2' &&
                    takeaway.ruleId !== '3' &&
                    summary.intraday &&
                    summary.closing && (() => {
                      const maxCount = Math.max(
                        1,
                        summary.intraday.newHighs,
                        summary.intraday.newLows,
                        summary.closing.newHighs,
                        summary.closing.newLows
                      );
                      const renderBarRow = (label: string, count: number, colorClass: string) => (
                        <div className="flex items-center gap-3 text-xs">
                          <span className="w-20 text-zinc-400 shrink-0">{label}</span>
                          <div className="flex-1 h-2 bg-zinc-900 rounded overflow-hidden">
                            <div
                              className={`h-full ${colorClass}`}
                              style={{ width: `${Math.max(2, (count / maxCount) * 100)}%` }}
                            />
                          </div>
                          <span className="w-12 text-right font-semibold text-zinc-200 tabular-nums">
                            {count.toLocaleString()}
                          </span>
                        </div>
                      );
                      return (
                        <div className="pt-2 grid grid-cols-1 md:grid-cols-2 gap-6">
                          <div className="space-y-2.5">
                            <div className="text-xs font-bold text-[#38bdf8] tracking-wider uppercase border-b border-[#2e2e2e] pb-2 mb-3">INTRADAY</div>
                            {renderBarRow('New Highs', summary.intraday.newHighs, 'bg-[#00ff00]')}
                            {renderBarRow('New Lows', summary.intraday.newLows, 'bg-[#ff4444]')}
                          </div>
                          <div className="space-y-2.5">
                            <div className="text-xs font-bold text-[#38bdf8] tracking-wider uppercase border-b border-[#2e2e2e] pb-2 mb-3">CLOSING</div>
                            {renderBarRow('New Highs', summary.closing.newHighs, 'bg-[#00ff00]')}
                            {renderBarRow('New Lows', summary.closing.newLows, 'bg-[#ff4444]')}
                          </div>
                        </div>
                      );
                    })()}
                </div>
              );
            })()}

            {/* Intraday vs Closing Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 border border-[#3a3a3a] bg-[#0a0a0a] rounded space-y-3">
                <div className="text-xs font-bold text-zinc-200 tracking-wider">INTRADAY 52-WEEK RECORDS</div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-2.5 bg-black border border-[#2e2e2e] rounded">
                    <div className="text-zinc-400">NEW HIGHS</div>
                    <div className="text-lg font-bold text-[#00ff00]">{summary.intraday.newHighs}</div>
                  </div>
                  <div className="p-2.5 bg-black border border-[#2e2e2e] rounded">
                    <div className="text-zinc-400">NEW LOWS</div>
                    <div className="text-lg font-bold text-[#ff4444]">{summary.intraday.newLows}</div>
                  </div>
                  <div className="p-2.5 bg-black border border-[#2e2e2e] rounded">
                    <div className="text-zinc-400">NET NEW HIGHS</div>
                    <div className={`text-base font-bold ${summary.intraday.netNewHighs >= 0 ? 'text-[#00ff00]' : 'text-[#ff4444]'}`}>
                      {summary.intraday.netNewHighs}
                    </div>
                  </div>
                  <div className="p-2.5 bg-black border border-[#2e2e2e] rounded">
                    <div className="text-zinc-400">HIGH / LOW RATIO</div>
                    <div className="text-base font-bold text-zinc-200">{fmtRatio(summary.intraday.highLowRatio)}</div>
                  </div>
                </div>
              </div>

              <div className="p-4 border border-[#3a3a3a] bg-[#0a0a0a] rounded space-y-3">
                <div className="text-xs font-bold text-zinc-200 tracking-wider">CLOSING 52-WEEK RECORDS</div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-2.5 bg-black border border-[#2e2e2e] rounded">
                    <div className="text-zinc-400">NEW HIGHS</div>
                    <div className="text-lg font-bold text-[#00ff00]">{summary.closing.newHighs}</div>
                  </div>
                  <div className="p-2.5 bg-black border border-[#2e2e2e] rounded">
                    <div className="text-zinc-400">NEW LOWS</div>
                    <div className="text-lg font-bold text-[#ff4444]">{summary.closing.newLows}</div>
                  </div>
                  <div className="p-2.5 bg-black border border-[#2e2e2e] rounded">
                    <div className="text-zinc-400">NET NEW HIGHS</div>
                    <div className={`text-base font-bold ${summary.closing.netNewHighs >= 0 ? 'text-[#00ff00]' : 'text-[#ff4444]'}`}>
                      {summary.closing.netNewHighs}
                    </div>
                  </div>
                  <div className="p-2.5 bg-black border border-[#2e2e2e] rounded">
                    <div className="text-zinc-400">HIGH / LOW RATIO</div>
                    <div className="text-base font-bold text-zinc-200">{fmtRatio(summary.closing.highLowRatio)}</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Approaching 52W */}
            <div className="p-4 border border-[#3a3a3a] bg-[#0a0a0a] rounded grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="flex items-center justify-between p-2.5 bg-black border border-[#2e2e2e] rounded">
                <span className="text-zinc-400">APPROACHING 52W HIGH (WITHIN 3%)</span>
                <span className="text-base font-bold text-[#00ff00]">{summary.approachingHighCount}</span>
              </div>
              <div className="flex items-center justify-between p-2.5 bg-black border border-[#2e2e2e] rounded">
                <span className="text-zinc-400">APPROACHING 52W LOW (WITHIN 3%)</span>
                <span className="text-base font-bold text-[#ff4444]">{summary.approachingLowCount}</span>
              </div>
            </div>

            {survivorshipNote && (
              <div className="text-xs text-zinc-400 px-1">
                Note: {survivorshipNote}
              </div>
            )}
          </>
        ) : activeTab === 'trending' ? (
          <div className="space-y-4">
            {/* Period Selector & Data Quality */}
            <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 bg-[#0a0a0a] border border-[#3a3a3a] rounded p-2">
              <div className="flex items-center gap-1">
                {(['1M', '3M', '6M', '1Y'] as HiloHistoryPeriod[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPeriod(p)}
                    className={`px-2.5 py-1 rounded text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                      period === p
                        ? 'bg-[#ff9900]/15 text-[#ff9900] border-[#ff9900]'
                        : 'bg-black text-zinc-300 border-[#3a3a3a] hover:border-zinc-500 hover:text-zinc-100'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              {historyData && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                  <span title="Number of trading sessions returned for the selected period.">
                    SESSIONS: <span className="text-zinc-200">{historyData.returnedSessions}</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    GAPS: <span className="text-zinc-200">{historyData.missingSessions + historyData.incompleteOrImmatureSessions}</span>
                    <InfoTooltipIcon
                      title="Gaps"
                      content={`Missing sessions (${historyData.missingSessions}) + incomplete or immature sessions (${historyData.incompleteOrImmatureSessions}).`}
                    />
                  </span>
                </div>
              )}
            </div>

            {historyLoading ? (
              <Skeleton className="h-72 w-full" />
            ) : historyError || !historyData ? (
              <div className="p-4 border border-[#ff4444]/40 bg-black rounded text-xs text-[#ff4444]">
                {historyError || 'No historical breadth data available.'}
              </div>
            ) : activeTab === 'sectors' ? (
          <div className="space-y-4">
            {sectorsLoading ? (
              <Skeleton className="h-64 w-full" />
            ) : sectorsError || !sectorsData ? (
              <div className="p-4 border border-[#ff4444]/40 bg-black rounded text-xs text-[#ff4444]">
                {sectorsError || 'No sector data available.'}
              </div>
            ) : (
              <>
                <div className="border border-[#3a3a3a] rounded overflow-x-auto bg-[#0a0a0a]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#2e2e2e] bg-black text-zinc-300 font-bold uppercase">
                        <th className="py-2 px-2.5">SECTOR</th>
                        <th className="py-2 px-2.5 text-right">EVALUATED</th>
                        <th className="py-2 px-2.5 text-right">INTRA HIGHS</th>
                        <th className="py-2 px-2.5 text-right">INTRA LOWS</th>
                        <th className="py-2 px-2.5 text-right">CLOSE HIGHS</th>
                        <th className="py-2 px-2.5 text-right">CLOSE LOWS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sectorsData.rows.map((r: any) => {
                        const isSelected = selectedSector === r.sectorId;
                        return (
                          <tr
                            key={r.sectorId}
                            className={`border-b border-[#2e2e2e] transition-colors ${
                              isSelected ? 'bg-[#38bdf8]/10' : 'hover:bg-zinc-900/50'
                            }`}
                          >
                            <td className="py-2 px-2.5">
                              <button
                                type="button"
                                onClick={() => setSelectedSector(r.sectorId)}
                                aria-pressed={isSelected}
                                className={`text-left font-semibold transition-colors focus:outline-none focus:underline cursor-pointer ${
                                  isSelected ? 'text-[#38bdf8]' : 'text-zinc-200 hover:text-[#38bdf8]'
                                }`}
                              >
                                {r.label}
                              </button>
                            </td>
                            <td className="py-2 px-2.5 text-right text-zinc-300">{r.evaluatedCount}</td>
                            <td className="py-2 px-2.5 text-right text-[#00ff00]">
                              {r.intradayHighs} {r.intradayHighPct !== null ? `(${r.intradayHighPct.toFixed(1)}%)` : ''}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#ff4444]">
                              {r.intradayLows} {r.intradayLowPct !== null ? `(${r.intradayLowPct.toFixed(1)}%)` : ''}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#00ff00]">
                              {r.closingHighs} {r.closingHighPct !== null ? `(${r.closingHighPct.toFixed(1)}%)` : ''}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#ff4444]">
                              {r.closingLows} {r.closingLowPct !== null ? `(${r.closingLowPct.toFixed(1)}%)` : ''}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Historical Sector Trends */}
                <div className="space-y-3 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0a0a0a] border border-[#3a3a3a] rounded p-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-zinc-300 uppercase">SECTOR TREND:</span>
                      <select
                        value={selectedSector}
                        onChange={(e) => setSelectedSector(e.target.value)}
                        className="px-2 py-1 bg-black border border-[#3a3a3a] rounded text-xs text-zinc-200 focus:outline-none focus:border-[#ff9900]"
                      >
                        {sectorsData.rows.map((r: any) => (
                          <option key={r.sectorId} value={r.sectorId}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-1">
                      {(['1M', '3M', '6M', '1Y'] as HiloHistoryPeriod[]).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setSectorPeriod(p)}
                          className={`px-2.5 py-1 rounded text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                            sectorPeriod === p
                              ? 'bg-[#ff9900]/15 text-[#ff9900] border-[#ff9900]'
                              : 'bg-black text-zinc-300 border-[#3a3a3a] hover:border-zinc-500 hover:text-zinc-100'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  {sectorHistoryLoading ? (
                    <Skeleton className="h-56 w-full" />
                  ) : sectorHistory?.series ? (
                    <HiloTrendChart
                      title={`${sectorHistory.label} — Net New Highs (% of Evaluated Stocks)`}
                      dates={sectorHistory.series.map((d: any) => d.date)}
                      alwaysShowZeroLine
                      series={[
                        {
                          label: 'Net New Highs %',
                          color: '#38bdf8',
                          values: sectorHistory.series.map((d: any) => d.netNewHighsPct),
                        },
                      ]}
                    />
                  ) : null}
                </div>

                <div className="mt-3 border-t border-[#222] pt-2">
                  <button
                    type="button"
                    onClick={() => setShowSectorsSource((v) => !v)}
                    aria-expanded={showSectorsSource}
                    className="text-xs text-zinc-400 hover:text-zinc-200 font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer select-none"
                  >
                    <span className="text-[#ff9900]">{showSectorsSource ? '▼' : '▶'}</span>
                    <span>SOURCES</span>
                  </button>
                  {showSectorsSource && (
                    <div className="mt-2 space-y-1.5 text-xs text-zinc-400 leading-relaxed">
                      <p>Sector classifications are sourced from Yahoo Finance and mapped to HILO sector categories.</p>
                      <p>
                        <span className="text-zinc-300 font-semibold">STOCKS WITH SECTOR ASSIGNMENTS:</span>{' '}
                        {(sectorsData.classificationCoverage * 100).toFixed(1)}% ({sectorsData.classifiedEvaluated.toLocaleString()} / {sectorsData.totalEvaluated.toLocaleString()}).
                        Unclassified represents eligible stocks with no sector assignment available.
                      </p>
                      <p>
                        Historical sector trends use current sector classifications, not historical sector membership.
                      </p>
                      <p>
                        Historical sector results use today&apos;s sector assignments. Companies that changed sectors may therefore appear under their current sector in earlier periods.
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
              <>
                <HiloTrendChart
                  title="Intraday Highs & Lows"
                  helpText="Stocks making new 52-week highs or lows during the session. Net = highs minus lows."
                  dates={historyData.series.map((d) => d.date)}
                  alwaysShowZeroLine
                  series={[
                    { label: 'New Highs', color: '#00ff00', values: historyData.series.map((d) => d.intradayNewHighs) },
                    { label: 'New Lows', color: '#ff4444', values: historyData.series.map((d) => d.intradayNewLows) },
                    { label: 'Net New Highs', color: '#38bdf8', values: historyData.series.map((d) => d.intradayNetNewHighs) },
                  ]}
                />
                <HiloTrendChart
                  title="Closing Highs & Lows"
                  helpText="Stocks closing at new 52-week highs or lows. Net = highs minus lows."
                  dates={historyData.series.map((d) => d.date)}
                  alwaysShowZeroLine
                  series={[
                    { label: 'New Highs', color: '#00ff00', values: historyData.series.map((d) => d.closingNewHighs) },
                    { label: 'New Lows', color: '#ff4444', values: historyData.series.map((d) => d.closingNewLows) },
                    { label: 'Net New Highs', color: '#38bdf8', values: historyData.series.map((d) => d.closingNetNewHighs) },
                  ]}
                />
                <HiloTrendChart
                  title="Intraday Net Trend"
                  helpText="Daily intraday highs minus lows. Moving averages show the longer-term direction."
                  dates={historyData.series.map((d) => d.date)}
                  alwaysShowZeroLine
                  series={[
                    { label: 'Daily Net', color: '#38bdf8', values: historyData.series.map((d) => d.intradayNetNewHighs), opacity: 0.5, strokeWidth: 1.25 },
                    { label: '20D MA', color: '#ff9900', values: historyData.series.map((d) => d.intradayMa20), strokeWidth: 2.25 },
                    { label: '50D MA', color: '#00ff00', values: historyData.series.map((d) => d.intradayMa50), strokeWidth: 2.25 },
                    { label: '200D MA', color: '#a855f7', values: historyData.series.map((d) => d.intradayMa200), strokeWidth: 2.25 },
                  ]}
                />
                <HiloTrendChart
                  title="Closing Net Trend"
                  helpText="Daily closing highs minus lows. Moving averages show the longer-term direction."
                  dates={historyData.series.map((d) => d.date)}
                  alwaysShowZeroLine
                  series={[
                    { label: 'Daily Net', color: '#38bdf8', values: historyData.series.map((d) => d.closingNetNewHighs), opacity: 0.5, strokeWidth: 1.25 },
                    { label: '20D MA', color: '#ff9900', values: historyData.series.map((d) => d.closingMa20), strokeWidth: 2.25 },
                    { label: '50D MA', color: '#00ff00', values: historyData.series.map((d) => d.closingMa50), strokeWidth: 2.25 },
                    { label: '200D MA', color: '#a855f7', values: historyData.series.map((d) => d.closingMa200), strokeWidth: 2.25 },
                  ]}
                />

                <HiloTrendChart
                  title="Highs / Lows Ratio"
                  helpText="Above 1 means more highs; below 1 means more lows. Large swings can occur when counts are small."
                  dates={historyData.series.map((d) => d.date)}
                  capOutliers
                  series={[
                    { label: 'Intraday H/L Ratio', color: '#38bdf8', values: historyData.series.map((d) => d.intradayHighLowRatio) },
                    { label: 'Closing H/L Ratio', color: '#ff9900', values: historyData.series.map((d) => d.closingHighLowRatio) },
                  ]}
                />

                <div className="mt-3 border-t border-[#222] pt-2">
                  <button
                    type="button"
                    onClick={() => setShowTrendingSource((v) => !v)}
                    aria-expanded={showTrendingSource}
                    className="text-xs text-zinc-400 hover:text-zinc-200 font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer select-none"
                  >
                    <span className="text-[#ff9900]">{showTrendingSource ? '▼' : '▶'}</span>
                    <span>SOURCES</span>
                  </button>
                  {showTrendingSource && (
                    <div className="mt-2 text-xs text-zinc-400 space-y-1">
                      <p>
                        Historical results apply today&apos;s eligible HILO universe to earlier periods. They do not reconstruct historical index membership or the universe of securities eligible at each past date.
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : activeTab === 'sectors' ? (
          <div className="space-y-4">
            {sectorsLoading ? (
              <Skeleton className="h-64 w-full" />
            ) : sectorsError || !sectorsData ? (
              <div className="p-4 border border-[#ff4444]/40 bg-black rounded text-xs text-[#ff4444]">
                {sectorsError || 'No sector data available.'}
              </div>
            ) : (
              <>
                <div className="border border-[#3a3a3a] rounded overflow-x-auto bg-[#0a0a0a]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#2e2e2e] bg-black text-zinc-300 font-bold uppercase">
                        <th className="py-2 px-2.5">SECTOR</th>
                        <th className="py-2 px-2.5 text-right">EVALUATED</th>
                        <th className="py-2 px-2.5 text-right">INTRA HIGHS</th>
                        <th className="py-2 px-2.5 text-right">INTRA LOWS</th>
                        <th className="py-2 px-2.5 text-right">CLOSE HIGHS</th>
                        <th className="py-2 px-2.5 text-right">CLOSE LOWS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sectorsData.rows.map((r: any) => {
                        const isSelected = selectedSector === r.sectorId;
                        return (
                          <tr
                            key={r.sectorId}
                            className={`border-b border-[#2e2e2e] transition-colors ${
                              isSelected ? 'bg-[#38bdf8]/10' : 'hover:bg-zinc-900/50'
                            }`}
                          >
                            <td className="py-2 px-2.5">
                              <button
                                type="button"
                                onClick={() => setSelectedSector(r.sectorId)}
                                aria-pressed={isSelected}
                                className={`text-left font-semibold transition-colors focus:outline-none focus:underline cursor-pointer ${
                                  isSelected ? 'text-[#38bdf8]' : 'text-zinc-200 hover:text-[#38bdf8]'
                                }`}
                              >
                                {r.label}
                              </button>
                            </td>
                            <td className="py-2 px-2.5 text-right text-zinc-300">{r.evaluatedCount}</td>
                            <td className="py-2 px-2.5 text-right text-[#00ff00]">
                              {r.intradayHighs} {r.intradayHighPct !== null ? `(${r.intradayHighPct.toFixed(1)}%)` : ''}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#ff4444]">
                              {r.intradayLows} {r.intradayLowPct !== null ? `(${r.intradayLowPct.toFixed(1)}%)` : ''}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#00ff00]">
                              {r.closingHighs} {r.closingHighPct !== null ? `(${r.closingHighPct.toFixed(1)}%)` : ''}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#ff4444]">
                              {r.closingLows} {r.closingLowPct !== null ? `(${r.closingLowPct.toFixed(1)}%)` : ''}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Historical Sector Trends */}
                <div className="space-y-3 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0a0a0a] border border-[#3a3a3a] rounded p-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-zinc-300 uppercase">SECTOR TREND:</span>
                      <select
                        value={selectedSector}
                        onChange={(e) => setSelectedSector(e.target.value)}
                        className="px-2 py-1 bg-black border border-[#3a3a3a] rounded text-xs text-zinc-200 focus:outline-none focus:border-[#ff9900]"
                      >
                        {sectorsData.rows.map((r: any) => (
                          <option key={r.sectorId} value={r.sectorId}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-1">
                      {(['1M', '3M', '6M', '1Y'] as HiloHistoryPeriod[]).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setSectorPeriod(p)}
                          className={`px-2.5 py-1 rounded text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                            sectorPeriod === p
                              ? 'bg-[#ff9900]/15 text-[#ff9900] border-[#ff9900]'
                              : 'bg-black text-zinc-300 border-[#3a3a3a] hover:border-zinc-500 hover:text-zinc-100'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  {sectorHistoryLoading ? (
                    <Skeleton className="h-56 w-full" />
                  ) : sectorHistory?.series ? (
                    <HiloTrendChart
                      title={`${sectorHistory.label} — Net New Highs (% of Evaluated Stocks)`}
                      dates={sectorHistory.series.map((d: any) => d.date)}
                      alwaysShowZeroLine
                      series={[
                        {
                          label: 'Net New Highs %',
                          color: '#38bdf8',
                          values: sectorHistory.series.map((d: any) => d.netNewHighsPct),
                        },
                      ]}
                    />
                  ) : null}
                </div>

                <div className="mt-3 border-t border-[#222] pt-2">
                  <button
                    type="button"
                    onClick={() => setShowSectorsSource((v) => !v)}
                    aria-expanded={showSectorsSource}
                    className="text-xs text-zinc-400 hover:text-zinc-200 font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer select-none"
                  >
                    <span className="text-[#ff9900]">{showSectorsSource ? '▼' : '▶'}</span>
                    <span>SOURCES</span>
                  </button>
                  {showSectorsSource && (
                    <div className="mt-2 space-y-1.5 text-xs text-zinc-400 leading-relaxed">
                      <p>Sector classifications are sourced from Yahoo Finance and mapped to HILO sector categories.</p>
                      <p>
                        <span className="text-zinc-300 font-semibold">STOCKS WITH SECTOR ASSIGNMENTS:</span>{' '}
                        {(sectorsData.classificationCoverage * 100).toFixed(1)}% ({sectorsData.classifiedEvaluated.toLocaleString()} / {sectorsData.totalEvaluated.toLocaleString()}).
                        Unclassified represents eligible stocks with no sector assignment available.
                      </p>
                      <p>
                        Historical sector trends use current sector classifications, not historical sector membership.
                      </p>
                      <p>
                        Historical sector results use today&apos;s sector assignments. Companies that changed sectors may therefore appear under their current sector in earlier periods.
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          /* STOCKS TAB */
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0a0a0a] border border-[#3a3a3a] rounded p-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    ['intraday_highs', 'Intraday Highs'],
                    ['intraday_lows', 'Intraday Lows'],
                    ['closing_highs', 'Closing Highs'],
                    ['closing_lows', 'Closing Lows'],
                    ['approaching_highs', 'Approaching Highs'],
                    ['approaching_lows', 'Approaching Lows'],
                  ] as [StockCategory, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCategory(key)}
                    className={`px-2.5 py-1 rounded text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                      category === key
                        ? 'bg-[#ff9900]/15 text-[#ff9900] border-[#ff9900]'
                        : 'bg-black text-zinc-300 border-[#3a3a3a] hover:border-zinc-500 hover:text-zinc-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter ticker..."
                  className="min-h-7 w-48 sm:w-60 pl-8 pr-3 py-1 bg-black border border-[#3a3a3a] rounded text-xs text-white placeholder-zinc-400 focus:outline-none focus:border-[#ff9900]"
                />
              </div>
            </div>

            {stocksLoading ? (
              <Skeleton className="h-64 w-full" />
            ) : stocksError ? (
              <div className="p-4 border border-[#ff4444]/40 bg-black rounded text-xs text-[#ff4444]">
                {stocksError}
              </div>
            ) : sortedStocks.length === 0 ? (
              <div className="p-8 text-center border border-[#3a3a3a] bg-[#0a0a0a] rounded text-xs text-zinc-400">
                No stocks match the selected category and filter.
              </div>
            ) : activeTab === 'trending' ? (
          <div className="space-y-4">
            {/* Period Selector & Data Quality */}
            <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 bg-[#0a0a0a] border border-[#3a3a3a] rounded p-2">
              <div className="flex items-center gap-1">
                {(['1M', '3M', '6M', '1Y'] as HiloHistoryPeriod[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPeriod(p)}
                    className={`px-2.5 py-1 rounded text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                      period === p
                        ? 'bg-[#ff9900]/15 text-[#ff9900] border-[#ff9900]'
                        : 'bg-black text-zinc-300 border-[#3a3a3a] hover:border-zinc-500 hover:text-zinc-100'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              {historyData && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                  <span title="Number of trading sessions returned for the selected period.">
                    SESSIONS: <span className="text-zinc-200">{historyData.returnedSessions}</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    GAPS: <span className="text-zinc-200">{historyData.missingSessions + historyData.incompleteOrImmatureSessions}</span>
                    <InfoTooltipIcon
                      title="Gaps"
                      content={`Missing sessions (${historyData.missingSessions}) + incomplete or immature sessions (${historyData.incompleteOrImmatureSessions}).`}
                    />
                  </span>
                </div>
              )}
            </div>

            {historyLoading ? (
              <Skeleton className="h-72 w-full" />
            ) : historyError || !historyData ? (
              <div className="p-4 border border-[#ff4444]/40 bg-black rounded text-xs text-[#ff4444]">
                {historyError || 'No historical breadth data available.'}
              </div>
            ) : activeTab === 'sectors' ? (
          <div className="space-y-4">
            {sectorsLoading ? (
              <Skeleton className="h-64 w-full" />
            ) : sectorsError || !sectorsData ? (
              <div className="p-4 border border-[#ff4444]/40 bg-black rounded text-xs text-[#ff4444]">
                {sectorsError || 'No sector data available.'}
              </div>
            ) : (
              <>
                <div className="border border-[#3a3a3a] rounded overflow-x-auto bg-[#0a0a0a]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#2e2e2e] bg-black text-zinc-300 font-bold uppercase">
                        <th className="py-2 px-2.5">SECTOR</th>
                        <th className="py-2 px-2.5 text-right">EVALUATED</th>
                        <th className="py-2 px-2.5 text-right">INTRA HIGHS</th>
                        <th className="py-2 px-2.5 text-right">INTRA LOWS</th>
                        <th className="py-2 px-2.5 text-right">CLOSE HIGHS</th>
                        <th className="py-2 px-2.5 text-right">CLOSE LOWS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sectorsData.rows.map((r: any) => {
                        const isSelected = selectedSector === r.sectorId;
                        return (
                          <tr
                            key={r.sectorId}
                            className={`border-b border-[#2e2e2e] transition-colors ${
                              isSelected ? 'bg-[#38bdf8]/10' : 'hover:bg-zinc-900/50'
                            }`}
                          >
                            <td className="py-2 px-2.5">
                              <button
                                type="button"
                                onClick={() => setSelectedSector(r.sectorId)}
                                aria-pressed={isSelected}
                                className={`text-left font-semibold transition-colors focus:outline-none focus:underline cursor-pointer ${
                                  isSelected ? 'text-[#38bdf8]' : 'text-zinc-200 hover:text-[#38bdf8]'
                                }`}
                              >
                                {r.label}
                              </button>
                            </td>
                            <td className="py-2 px-2.5 text-right text-zinc-300">{r.evaluatedCount}</td>
                            <td className="py-2 px-2.5 text-right text-[#00ff00]">
                              {r.intradayHighs} {r.intradayHighPct !== null ? `(${r.intradayHighPct.toFixed(1)}%)` : ''}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#ff4444]">
                              {r.intradayLows} {r.intradayLowPct !== null ? `(${r.intradayLowPct.toFixed(1)}%)` : ''}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#00ff00]">
                              {r.closingHighs} {r.closingHighPct !== null ? `(${r.closingHighPct.toFixed(1)}%)` : ''}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#ff4444]">
                              {r.closingLows} {r.closingLowPct !== null ? `(${r.closingLowPct.toFixed(1)}%)` : ''}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Historical Sector Trends */}
                <div className="space-y-3 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0a0a0a] border border-[#3a3a3a] rounded p-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-zinc-300 uppercase">SECTOR TREND:</span>
                      <select
                        value={selectedSector}
                        onChange={(e) => setSelectedSector(e.target.value)}
                        className="px-2 py-1 bg-black border border-[#3a3a3a] rounded text-xs text-zinc-200 focus:outline-none focus:border-[#ff9900]"
                      >
                        {sectorsData.rows.map((r: any) => (
                          <option key={r.sectorId} value={r.sectorId}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-1">
                      {(['1M', '3M', '6M', '1Y'] as HiloHistoryPeriod[]).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setSectorPeriod(p)}
                          className={`px-2.5 py-1 rounded text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                            sectorPeriod === p
                              ? 'bg-[#ff9900]/15 text-[#ff9900] border-[#ff9900]'
                              : 'bg-black text-zinc-300 border-[#3a3a3a] hover:border-zinc-500 hover:text-zinc-100'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  {sectorHistoryLoading ? (
                    <Skeleton className="h-56 w-full" />
                  ) : sectorHistory?.series ? (
                    <HiloTrendChart
                      title={`${sectorHistory.label} — Net New Highs (% of Evaluated Stocks)`}
                      dates={sectorHistory.series.map((d: any) => d.date)}
                      alwaysShowZeroLine
                      series={[
                        {
                          label: 'Net New Highs %',
                          color: '#38bdf8',
                          values: sectorHistory.series.map((d: any) => d.netNewHighsPct),
                        },
                      ]}
                    />
                  ) : null}
                </div>

                <div className="mt-3 border-t border-[#222] pt-2">
                  <button
                    type="button"
                    onClick={() => setShowSectorsSource((v) => !v)}
                    aria-expanded={showSectorsSource}
                    className="text-xs text-zinc-400 hover:text-zinc-200 font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer select-none"
                  >
                    <span className="text-[#ff9900]">{showSectorsSource ? '▼' : '▶'}</span>
                    <span>SOURCES</span>
                  </button>
                  {showSectorsSource && (
                    <div className="mt-2 space-y-1.5 text-xs text-zinc-400 leading-relaxed">
                      <p>Sector classifications are sourced from Yahoo Finance and mapped to HILO sector categories.</p>
                      <p>
                        <span className="text-zinc-300 font-semibold">STOCKS WITH SECTOR ASSIGNMENTS:</span>{' '}
                        {(sectorsData.classificationCoverage * 100).toFixed(1)}% ({sectorsData.classifiedEvaluated.toLocaleString()} / {sectorsData.totalEvaluated.toLocaleString()}).
                        Unclassified represents eligible stocks with no sector assignment available.
                      </p>
                      <p>
                        Historical sector trends use current sector classifications, not historical sector membership.
                      </p>
                      <p>
                        Historical sector results use today&apos;s sector assignments. Companies that changed sectors may therefore appear under their current sector in earlier periods.
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
              <>
                <HiloTrendChart
                  title="Intraday Highs & Lows"
                  helpText="Stocks making new 52-week highs or lows during the session. Net = highs minus lows."
                  dates={historyData.series.map((d) => d.date)}
                  alwaysShowZeroLine
                  series={[
                    { label: 'New Highs', color: '#00ff00', values: historyData.series.map((d) => d.intradayNewHighs) },
                    { label: 'New Lows', color: '#ff4444', values: historyData.series.map((d) => d.intradayNewLows) },
                    { label: 'Net New Highs', color: '#38bdf8', values: historyData.series.map((d) => d.intradayNetNewHighs) },
                  ]}
                />
                <HiloTrendChart
                  title="Closing Highs & Lows"
                  helpText="Stocks closing at new 52-week highs or lows. Net = highs minus lows."
                  dates={historyData.series.map((d) => d.date)}
                  alwaysShowZeroLine
                  series={[
                    { label: 'New Highs', color: '#00ff00', values: historyData.series.map((d) => d.closingNewHighs) },
                    { label: 'New Lows', color: '#ff4444', values: historyData.series.map((d) => d.closingNewLows) },
                    { label: 'Net New Highs', color: '#38bdf8', values: historyData.series.map((d) => d.closingNetNewHighs) },
                  ]}
                />
                <HiloTrendChart
                  title="Intraday Net Trend"
                  helpText="Daily intraday highs minus lows. Moving averages show the longer-term direction."
                  dates={historyData.series.map((d) => d.date)}
                  alwaysShowZeroLine
                  series={[
                    { label: 'Daily Net', color: '#38bdf8', values: historyData.series.map((d) => d.intradayNetNewHighs), opacity: 0.5, strokeWidth: 1.25 },
                    { label: '20D MA', color: '#ff9900', values: historyData.series.map((d) => d.intradayMa20), strokeWidth: 2.25 },
                    { label: '50D MA', color: '#00ff00', values: historyData.series.map((d) => d.intradayMa50), strokeWidth: 2.25 },
                    { label: '200D MA', color: '#a855f7', values: historyData.series.map((d) => d.intradayMa200), strokeWidth: 2.25 },
                  ]}
                />
                <HiloTrendChart
                  title="Closing Net Trend"
                  helpText="Daily closing highs minus lows. Moving averages show the longer-term direction."
                  dates={historyData.series.map((d) => d.date)}
                  alwaysShowZeroLine
                  series={[
                    { label: 'Daily Net', color: '#38bdf8', values: historyData.series.map((d) => d.closingNetNewHighs), opacity: 0.5, strokeWidth: 1.25 },
                    { label: '20D MA', color: '#ff9900', values: historyData.series.map((d) => d.closingMa20), strokeWidth: 2.25 },
                    { label: '50D MA', color: '#00ff00', values: historyData.series.map((d) => d.closingMa50), strokeWidth: 2.25 },
                    { label: '200D MA', color: '#a855f7', values: historyData.series.map((d) => d.closingMa200), strokeWidth: 2.25 },
                  ]}
                />

                <HiloTrendChart
                  title="Highs / Lows Ratio"
                  helpText="Above 1 means more highs; below 1 means more lows. Large swings can occur when counts are small."
                  dates={historyData.series.map((d) => d.date)}
                  capOutliers
                  series={[
                    { label: 'Intraday H/L Ratio', color: '#38bdf8', values: historyData.series.map((d) => d.intradayHighLowRatio) },
                    { label: 'Closing H/L Ratio', color: '#ff9900', values: historyData.series.map((d) => d.closingHighLowRatio) },
                  ]}
                />

                <div className="mt-3 border-t border-[#222] pt-2">
                  <button
                    type="button"
                    onClick={() => setShowTrendingSource((v) => !v)}
                    aria-expanded={showTrendingSource}
                    className="text-xs text-zinc-400 hover:text-zinc-200 font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer select-none"
                  >
                    <span className="text-[#ff9900]">{showTrendingSource ? '▼' : '▶'}</span>
                    <span>SOURCES</span>
                  </button>
                  {showTrendingSource && (
                    <div className="mt-2 text-xs text-zinc-400 space-y-1">
                      <p>
                        Historical results apply today&apos;s eligible HILO universe to earlier periods. They do not reconstruct historical index membership or the universe of securities eligible at each past date.
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : activeTab === 'sectors' ? (
          <div className="space-y-4">
            {sectorsLoading ? (
              <Skeleton className="h-64 w-full" />
            ) : sectorsError || !sectorsData ? (
              <div className="p-4 border border-[#ff4444]/40 bg-black rounded text-xs text-[#ff4444]">
                {sectorsError || 'No sector data available.'}
              </div>
            ) : (
              <>
                <div className="border border-[#3a3a3a] rounded overflow-x-auto bg-[#0a0a0a]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#2e2e2e] bg-black text-zinc-300 font-bold uppercase">
                        <th className="py-2 px-2.5">SECTOR</th>
                        <th className="py-2 px-2.5 text-right">EVALUATED</th>
                        <th className="py-2 px-2.5 text-right">INTRA HIGHS</th>
                        <th className="py-2 px-2.5 text-right">INTRA LOWS</th>
                        <th className="py-2 px-2.5 text-right">CLOSE HIGHS</th>
                        <th className="py-2 px-2.5 text-right">CLOSE LOWS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sectorsData.rows.map((r: any) => {
                        const isSelected = selectedSector === r.sectorId;
                        return (
                          <tr
                            key={r.sectorId}
                            className={`border-b border-[#2e2e2e] transition-colors ${
                              isSelected ? 'bg-[#38bdf8]/10' : 'hover:bg-zinc-900/50'
                            }`}
                          >
                            <td className="py-2 px-2.5">
                              <button
                                type="button"
                                onClick={() => setSelectedSector(r.sectorId)}
                                aria-pressed={isSelected}
                                className={`text-left font-semibold transition-colors focus:outline-none focus:underline cursor-pointer ${
                                  isSelected ? 'text-[#38bdf8]' : 'text-zinc-200 hover:text-[#38bdf8]'
                                }`}
                              >
                                {r.label}
                              </button>
                            </td>
                            <td className="py-2 px-2.5 text-right text-zinc-300">{r.evaluatedCount}</td>
                            <td className="py-2 px-2.5 text-right text-[#00ff00]">
                              {r.intradayHighs} {r.intradayHighPct !== null ? `(${r.intradayHighPct.toFixed(1)}%)` : ''}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#ff4444]">
                              {r.intradayLows} {r.intradayLowPct !== null ? `(${r.intradayLowPct.toFixed(1)}%)` : ''}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#00ff00]">
                              {r.closingHighs} {r.closingHighPct !== null ? `(${r.closingHighPct.toFixed(1)}%)` : ''}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#ff4444]">
                              {r.closingLows} {r.closingLowPct !== null ? `(${r.closingLowPct.toFixed(1)}%)` : ''}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Historical Sector Trends */}
                <div className="space-y-3 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0a0a0a] border border-[#3a3a3a] rounded p-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-zinc-300 uppercase">SECTOR TREND:</span>
                      <select
                        value={selectedSector}
                        onChange={(e) => setSelectedSector(e.target.value)}
                        className="px-2 py-1 bg-black border border-[#3a3a3a] rounded text-xs text-zinc-200 focus:outline-none focus:border-[#ff9900]"
                      >
                        {sectorsData.rows.map((r: any) => (
                          <option key={r.sectorId} value={r.sectorId}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-1">
                      {(['1M', '3M', '6M', '1Y'] as HiloHistoryPeriod[]).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setSectorPeriod(p)}
                          className={`px-2.5 py-1 rounded text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                            sectorPeriod === p
                              ? 'bg-[#ff9900]/15 text-[#ff9900] border-[#ff9900]'
                              : 'bg-black text-zinc-300 border-[#3a3a3a] hover:border-zinc-500 hover:text-zinc-100'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  {sectorHistoryLoading ? (
                    <Skeleton className="h-56 w-full" />
                  ) : sectorHistory?.series ? (
                    <HiloTrendChart
                      title={`${sectorHistory.label} — Net New Highs (% of Evaluated Stocks)`}
                      dates={sectorHistory.series.map((d: any) => d.date)}
                      alwaysShowZeroLine
                      series={[
                        {
                          label: 'Net New Highs %',
                          color: '#38bdf8',
                          values: sectorHistory.series.map((d: any) => d.netNewHighsPct),
                        },
                      ]}
                    />
                  ) : null}
                </div>

                <div className="mt-3 border-t border-[#222] pt-2">
                  <button
                    type="button"
                    onClick={() => setShowSectorsSource((v) => !v)}
                    aria-expanded={showSectorsSource}
                    className="text-xs text-zinc-400 hover:text-zinc-200 font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer select-none"
                  >
                    <span className="text-[#ff9900]">{showSectorsSource ? '▼' : '▶'}</span>
                    <span>SOURCES</span>
                  </button>
                  {showSectorsSource && (
                    <div className="mt-2 space-y-1.5 text-xs text-zinc-400 leading-relaxed">
                      <p>Sector classifications are sourced from Yahoo Finance and mapped to HILO sector categories.</p>
                      <p>
                        <span className="text-zinc-300 font-semibold">STOCKS WITH SECTOR ASSIGNMENTS:</span>{' '}
                        {(sectorsData.classificationCoverage * 100).toFixed(1)}% ({sectorsData.classifiedEvaluated.toLocaleString()} / {sectorsData.totalEvaluated.toLocaleString()}).
                        Unclassified represents eligible stocks with no sector assignment available.
                      </p>
                      <p>
                        Historical sector trends use current sector classifications, not historical sector membership.
                      </p>
                      <p>
                        Historical sector results use today&apos;s sector assignments. Companies that changed sectors may therefore appear under their current sector in earlier periods.
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
              <div className="border border-[#3a3a3a] rounded overflow-x-auto bg-[#0a0a0a]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#2e2e2e] bg-black">
                      <SortableTh label="SYMBOL" sortKey="symbol" currentSort={sort} onSort={handleSort} align="left" />
                      <SortableTh label="CLOSE" sortKey="close" currentSort={sort} onSort={handleSort} align="right" />
                      <SortableTh label="DAY HIGH" sortKey="high" currentSort={sort} onSort={handleSort} align="right" />
                      <SortableTh label="DAY LOW" sortKey="low" currentSort={sort} onSort={handleSort} align="right" />
                      <SortableTh label="PRIOR 52-WEEK HIGH" sortKey="priorHigh251" currentSort={sort} onSort={handleSort} align="right" />
                      <SortableTh label="PRIOR 52-WEEK LOW" sortKey="priorLow251" currentSort={sort} onSort={handleSort} align="right" />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedStocks.map((row) => (
                      <tr
                        key={row.symbol}
                        className="border-b border-[#2e2e2e] hover:bg-zinc-900/50 transition-colors"
                      >
                        <td className="py-2 px-2.5 font-bold">
                          <button
                            type="button"
                            onClick={() => onSelectTicker?.(row.symbol)}
                            className="text-[#38bdf8] hover:underline cursor-pointer"
                          >
                            {row.symbol}
                          </button>
                        </td>
                        <td className="py-2 px-2.5 text-right text-zinc-200">{fmtPrice(row.close)}</td>
                        <td className="py-2 px-2.5 text-right text-zinc-300">{fmtPrice(row.high)}</td>
                        <td className="py-2 px-2.5 text-right text-zinc-300">{fmtPrice(row.low)}</td>
                        <td className="py-2 px-2.5 text-right text-zinc-400">{fmtPrice(row.priorHigh251)}</td>
                        <td className="py-2 px-2.5 text-right text-zinc-400">{fmtPrice(row.priorLow251)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
