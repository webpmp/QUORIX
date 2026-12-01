import { useState, useEffect, useRef } from 'react';
import type { ChartInterval, DetectionBar } from '../utils/detectionSeries';
import {
  getCachedMarketHistory,
  setCachedMarketHistory,
  isCachedHistoryFresh,
  getHistoryCacheKey,
} from '../utils/marketHistoryCache';

export interface UseDetectionBarsResult {
  bars: DetectionBar[];
  isLoading: boolean;
  error: string | null;
}

/**
 * Hook to retrieve the continuous, deeper detection series for pattern detection.
 *
 * Rules:
 * - Only runs when isEnabled (e.g. PATTERNS study toggle) is true.
 * - Keyed by symbol and interval with `detect:1` suffix so it uses the marketHistoryCache.
 * - Does not fire or retain network listeners when isEnabled is false.
 */
export function useDetectionBars(
  symbol: string,
  interval: ChartInterval | string,
  isEnabled: boolean
): UseDetectionBarsResult {
  const sym = symbol ? symbol.toUpperCase().trim() : '';
  const detectionIntervalKey = `${interval}:detect`;

  const [bars, setBars] = useState<DetectionBar[]>(() => {
    if (!isEnabled || !sym) return [];
    const cached = getCachedMarketHistory(sym, detectionIntervalKey);
    return (cached?.bars as DetectionBar[]) || [];
  });
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const activeKeyRef = useRef<string>('');

  useEffect(() => {
    if (!isEnabled || !sym || !interval) {
      setBars([]);
      setIsLoading(false);
      setError(null);
      return;
    }

    const cacheKey = getHistoryCacheKey(sym, detectionIntervalKey);
    activeKeyRef.current = cacheKey;

    const existingCached = getCachedMarketHistory(sym, detectionIntervalKey);
    if (existingCached && existingCached.bars.length > 0) {
      setBars(existingCached.bars as DetectionBar[]);
      if (isCachedHistoryFresh(existingCached)) {
        setIsLoading(false);
        return;
      }
    }

    const controller = new AbortController();
    let cancelled = false;

    const fetchDetectionSeries = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/market/history?symbol=${encodeURIComponent(sym)}&interval=${encodeURIComponent(
            interval
          )}&detect=1`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (cancelled) return;

        if (data.success && Array.isArray(data.history)) {
          const fetchedBars = data.history as DetectionBar[];
          setCachedMarketHistory(sym, detectionIntervalKey, fetchedBars as any, Date.now(), {
            dataQuality: data.dataQuality,
            dataNotice: data.dataNotice,
            splits: data.splits,
            provider: data.provider,
          });
          if (activeKeyRef.current === cacheKey) {
            setBars(fetchedBars);
          }
        } else {
          setError(data.error || 'Failed to fetch detection series');
        }
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        if (!cancelled && activeKeyRef.current === cacheKey) {
          setError(err?.message || 'Network error fetching detection series');
        }
      } finally {
        if (!cancelled && activeKeyRef.current === cacheKey) {
          setIsLoading(false);
        }
      }
    };

    fetchDetectionSeries();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [sym, interval, isEnabled, detectionIntervalKey]);

  return { bars, isLoading, error };
}
