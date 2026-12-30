import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Skeleton } from './Skeleton';
import { useRefreshTimestampVisible } from './RefreshTimestamp';
import {
  Search,
  RefreshCw,
  AlertCircle,
  ArrowUpDown,
  Building2,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
} from 'lucide-react';
import type {
  InstitutionalAccumulationRow,
  InstitutionalDataFreshness,
  InstitutionalHoldingRow,
  InstitutionalHoldingsSummary,
  InstitutionalInvestorProfile,
  InstitutionalManagerDirectoryItem,
  InstitutionalPositionChangeRow,
  InstitutionalPositionStatus,
  SectorRotationResponse,
  StockData,
} from '../types';
import {
  formatCompactShares,
  formatCompactUsd,
  formatIsoDateShort,
  formatQuarterLabel,
  formatQuarterShort,
  formatSignedPercent,
} from '../utils/institutionalActivity';
import SectorRotationPanel from './SectorRotationPanel';
import CongressionalTradingPanel, {
  CongressionalTradingPanelRef,
  CongressTradingPanelStatusUpdate,
} from './CongressionalTradingPanel';
import TerminalSelect from './TerminalSelect';
import CompanyLogo from './CompanyLogo';

interface InstitutionalActivityScreenProps {
  selectedTicker: string;
  stocks: Record<string, StockData>;
  onSelectTicker?: (ticker: string) => void;
  onExecuteCommand?: (cmd: string) => void;
  initialTab?: InstitutionalTab;
  initialPoliticianSearch?: string;
  congressSubmissionSignal?: { id: number; politician: string } | null;
  onActiveTabChange?: (tab: InstitutionalTab) => void;
  onPoliticianSearchChange?: (query: string) => void;
}

type InstitutionalTab = 'HOLDINGS' | 'ACCUMULATION' | 'INVESTORS' | 'CHANGES' | 'SECTOR_ROTATION' | 'CONGRESS';

const EXCLUDED_QUICK_TICKERS = new Set(['SPX', 'DJI', 'IXIC', 'GC', 'CL', 'TNX', 'BTC']);

export function formatHoldingsLimitationsNotice(limitations: string[]): string {
  return limitations
    .filter((msg) => !/no confirmed prior-period filing/i.test(msg))
    .map((msg) =>
      /^Showing top 500 reported institutional positions by USD value for this period/i.test(msg)
        ? 'Showing top 500 reported institutional positions by USD value for this period.'
        : msg
    )
    .join(' ')
    .trim();
}

function getSafeExternalUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return null;
}

function getStatusTextClass(status: InstitutionalPositionStatus): string {
  switch (status) {
    case 'NEW':
      return 'text-[#00ff00] border-[#00ff00]/40 bg-[#00ff00]/10';
    case 'INCREASED':
      return 'text-emerald-400 border-emerald-500/35 bg-emerald-950/30';
    case 'DECREASED':
      return 'text-amber-400 border-amber-500/35 bg-amber-950/30';
    case 'EXITED':
      return 'text-[#ff4444] border-[#ff4444]/40 bg-[#ff4444]/10';
    case 'UNCHANGED':
      return 'text-zinc-300 border-zinc-700 bg-zinc-900/40';
    case 'NO_PRIOR_DATA':
    default:
      return 'text-zinc-300 border-zinc-800 bg-zinc-950';
  }
}

function formatStatusLabel(status: InstitutionalPositionStatus, verbose = false): string {
  switch (status) {
    case 'NEW':
      return verbose ? 'NEW POSITION' : 'NEW';
    case 'INCREASED':
      return verbose ? 'INCREASED POSITION' : 'INCREASED';
    case 'DECREASED':
      return verbose ? 'DECREASED POSITION' : 'DECREASED';
    case 'EXITED':
      return verbose ? 'EXITED POSITION' : 'EXITED';
    case 'UNCHANGED':
      return 'UNCHANGED';
    case 'NO_PRIOR_DATA':
      return 'NO PRIOR';
  }
}

export default function InstitutionalActivityScreen({
  selectedTicker,
  stocks,
  onSelectTicker,
  onExecuteCommand,
  initialTab,
  initialPoliticianSearch,
  congressSubmissionSignal,
  onActiveTabChange,
  onPoliticianSearchChange,
}: InstitutionalActivityScreenProps) {
  const [activeTab, setActiveTabState] = useState<InstitutionalTab>(initialTab || 'HOLDINGS');

  const handleSetActiveTab = useCallback((tab: InstitutionalTab) => {
    setActiveTabState(tab);
    if (onActiveTabChange) {
      onActiveTabChange(tab);
    }
  }, [onActiveTabChange]);

  // Handle explicit tab switch and query when congressSubmissionSignal updates
  useEffect(() => {
    if (congressSubmissionSignal) {
      handleSetActiveTab('CONGRESS');
    }
  }, [congressSubmissionSignal, handleSetActiveTab]);

  // Sync internal tab state when parent-driven initialTab changes (e.g. CON -> INST)
  useEffect(() => {
    if (initialTab) {
      setActiveTabState(initialTab);
    }
  }, [initialTab]);

  // Shared metadata & configuration state
  const [requiresKey, setRequiresKey] = useState<boolean>(false);
  const [rateLimited, setRateLimited] = useState<boolean>(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [freshness, setFreshness] = useState<InstitutionalDataFreshness | null>(null);
  const [availablePeriods, setAvailablePeriods] = useState<string[]>([]);
  const [selectedPeriod, setSelectedPeriod] = useState<string>('');
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string>('');
  const [lastRefreshedAtMs, setLastRefreshedAtMs] = useState<number | null>(null);
  useEffect(() => {
    if (lastRefreshedAt) setLastRefreshedAtMs(Date.now());
  }, [lastRefreshedAt]);
  const instUpdatedVisible = useRefreshTimestampVisible(lastRefreshedAtMs);

  // Congress tab status & refresh integration
  const congressPanelRef = useRef<CongressionalTradingPanelRef | null>(null);
  const [congressStatus, setCongressStatus] = useState<CongressTradingPanelStatusUpdate | null>(null);
  const [isCongressManualRefreshing, setIsCongressManualRefreshing] = useState<boolean>(false);
  const [lastSuccessfulCongressUpdated, setLastSuccessfulCongressUpdated] = useState<string | null>(null);

  const handleCongressStatusUpdate = useCallback((s: CongressTradingPanelStatusUpdate) => {
    if (s.lastUpdated) {
      setLastSuccessfulCongressUpdated((prev) => prev || s.lastUpdated);
    }
    setCongressStatus((prev) => {
      if (
        prev &&
        prev.lastUpdated === s.lastUpdated &&
        prev.lastIndexCheck === s.lastIndexCheck &&
        prev.isStale === s.isStale &&
        prev.isLoading === s.isLoading &&
        prev.isInitialLoading === s.isInitialLoading &&
        prev.isBackfilling === s.isBackfilling &&
        prev.backfillProgress?.processedFilings === s.backfillProgress?.processedFilings &&
        prev.backfillProgress?.totalFilings === s.backfillProgress?.totalFilings &&
        prev.backfillProgress?.percentComplete === s.backfillProgress?.percentComplete
      ) {
        return prev;
      }
      return s;
    });
  }, []);

  // Section A: Institutional Holdings state
  const [activeHoldingsQuery, setActiveHoldingsQuery] = useState<{
    ticker?: string;
    cusip?: string;
    issuer?: string;
  }>(selectedTicker ? { ticker: selectedTicker } : {});
  const [holdingsManagerFilter, setHoldingsManagerFilter] = useState<string>('');
  const [holdingsStatusFilter, setHoldingsStatusFilter] = useState<string>('ALL');
  const [holdingsSortBy, setHoldingsSortBy] = useState<string>('valueUsd');
  const [holdingsSortDir, setHoldingsSortDir] = useState<'asc' | 'desc'>('desc');
  const [holdingsPage, setHoldingsPage] = useState<number>(1);
  const [holdingsLoading, setHoldingsLoading] = useState<boolean>(false);
  const [holdingsError, setHoldingsError] = useState<string | null>(null);
  const [holdingsRows, setHoldingsRows] = useState<InstitutionalHoldingRow[]>([]);
  const [holdingsTotalRows, setHoldingsTotalRows] = useState<number>(0);
  const [holdingsSummary, setHoldingsSummary] = useState<InstitutionalHoldingsSummary | null>(null);
  const [holdingsResolved, setHoldingsResolved] = useState<{
    ticker: string | null;
    companyName: string | null;
    cusip: string | null;
  } | null>(null);
  const [holdingsPeriodInfo, setHoldingsPeriodInfo] = useState<{
    current: string;
    previous: string | null;
  }>({ current: '', previous: null });
  const [holdingsLimitations, setHoldingsLimitations] = useState<string[]>([]);

  // Section B: Accumulation Screener state
  const [accSearch, setAccSearch] = useState<string>('');
  const [accMinIncreasing, setAccMinIncreasing] = useState<number>(2);
  const [accMinPctIncrease, setAccMinPctIncrease] = useState<number>(0);
  const [accMinNewPositions, setAccMinNewPositions] = useState<number>(0);
  const [accSortBy, setAccSortBy] = useState<string>('institutionsIncreasing');
  const [accSortDir, setAccSortDir] = useState<'asc' | 'desc'>('desc');
  const [accLoading, setAccLoading] = useState<boolean>(false);
  const [accError, setAccError] = useState<string | null>(null);
  const [accRows, setAccRows] = useState<InstitutionalAccumulationRow[]>([]);
  const [accMeta, setAccMeta] = useState<{
    reportingPeriod: string;
    previousPeriod: string;
    managersAnalyzed: number;
    methodologyNote: string;
  } | null>(null);

  // Section C: Institutional Investor Profiles state
  const [managerSearch, setManagerSearch] = useState<string>('');
  const [managersLoading, setManagersLoading] = useState<boolean>(false);
  const [managersError, setManagersError] = useState<string | null>(null);
  const [managersList, setManagersList] = useState<InstitutionalManagerDirectoryItem[]>([]);
  const [selectedManagerCik, setSelectedManagerCik] = useState<string>('');
  const [selectedManagerPeriod, setSelectedManagerPeriod] = useState<string>('');
  const [profileLoading, setProfileLoading] = useState<boolean>(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [investorProfile, setInvestorProfile] = useState<InstitutionalInvestorProfile | null>(null);
  const [managerPeriods, setManagerPeriods] = useState<string[]>([]);
  const [profileHoldingsFilter, setProfileHoldingsFilter] = useState<string>('');
  const [profileStatusFilter, setProfileStatusFilter] = useState<string>('ALL');
  const [profilePage, setProfilePage] = useState<number>(1);
  const profileTableScrollRef = useRef<HTMLDivElement | null>(null);
  const [profileSortBy, setProfileSortBy] = useState<'issuer' | 'shares' | 'valueUsd' | 'portfolioPct' | 'change'>('valueUsd');
  const [profileSortDir, setProfileSortDir] = useState<'asc' | 'desc'>('desc');

  // Section D: Position Changes state
  const [changesCategory, setChangesCategory] = useState<string>('ALL');
  const [changesTickerInput, setChangesTickerInput] = useState<string>('');
  const [changesAppliedTicker, setChangesAppliedTicker] = useState<string>('');
  const [changesManagerInput, setChangesManagerInput] = useState<string>('');
  const [changesPage, setChangesPage] = useState<number>(1);
  const [changesLoading, setChangesLoading] = useState<boolean>(false);
  const [changesError, setChangesError] = useState<string | null>(null);
  const [changesRows, setChangesRows] = useState<InstitutionalPositionChangeRow[]>([]);
  const [changesTotalRows, setChangesTotalRows] = useState<number>(0);
  const [changesCounts, setChangesCounts] = useState({
    all: 0,
    NEW: 0,
    INCREASED: 0,
    DECREASED: 0,
    EXITED: 0,
  });
  const [changesMeta, setChangesMeta] = useState<{
    reportingPeriod: string;
    previousPeriod: string | null;
    managersAnalyzed: number | null;
  } | null>(null);

  // Section E: Sector Rotation state
  const [sectorWindowDays, setSectorWindowDays] = useState<number>(90);
  const [sectorPeriod, setSectorPeriod] = useState<'1W' | '1M' | '3M' | '6M'>('3M');
  const [selectedSectorId, setSelectedSectorId] = useState<string | null>(null);
  const [sectorLoading, setSectorLoading] = useState<boolean>(false);
  const [sectorError, setSectorError] = useState<string | null>(null);
  const [sectorData, setSectorData] = useState<SectorRotationResponse | null>(null);

  // Sync holdings query when user clicks a stock in Quorix's left Tracked Equities panel or uses INST command
  useEffect(() => {
    if (selectedTicker && !EXCLUDED_QUICK_TICKERS.has(selectedTicker)) {
      setActiveHoldingsQuery({ ticker: selectedTicker });
      setHoldingsPage(1);
    } else if (!selectedTicker) {
      setActiveHoldingsQuery({});
      setHoldingsPage(1);
    }
  }, [selectedTicker]);

  const applySharedResponseMeta = useCallback((data: any) => {
    if (data?.freshness) setFreshness(data.freshness);
    if (Array.isArray(data?.availablePeriods) && data.availablePeriods.length > 0) {
      setAvailablePeriods(data.availablePeriods);
    }
    setLastRefreshedAt(new Date().toLocaleTimeString());
  }, []);

  const handleApiErrorFlags = useCallback((data: any, fallbackMsg: string): string => {
    if (data?.requiresKey) {
      setRequiresKey(true);
      setRateLimited(false);
      setGlobalError(data.error || fallbackMsg);
    } else if (data?.rateLimited) {
      setRateLimited(true);
    }
    return data?.error || fallbackMsg;
  }, []);

  // Fetch Section A: Institutional Holdings
  const fetchHoldings = useCallback(
    async (force = false) => {
      setHoldingsLoading(true);
      setHoldingsError(null);
      setRateLimited(false);
      try {
        const qs = new URLSearchParams();
        if (activeHoldingsQuery.cusip) qs.set('cusip', activeHoldingsQuery.cusip);
        else if (activeHoldingsQuery.ticker) qs.set('ticker', activeHoldingsQuery.ticker);
        else if (activeHoldingsQuery.issuer) qs.set('issuer', activeHoldingsQuery.issuer);
        if (holdingsManagerFilter.trim()) qs.set('managerQuery', holdingsManagerFilter.trim());
        if (selectedPeriod) qs.set('period', selectedPeriod);
        if (holdingsStatusFilter !== 'ALL') qs.set('statusFilter', holdingsStatusFilter);
        qs.set('sortBy', holdingsSortBy);
        qs.set('sortDir', holdingsSortDir);
        qs.set('page', String(holdingsPage));
        qs.set('pageSize', '50');
        if (force) qs.set('force', 'true');

        const res = await fetch(`/api/institutional/holdings?${qs.toString()}`);
        const data = await res.json();
        if (!res.ok || !data.success) {
          const msg = handleApiErrorFlags(data, 'Failed to load institutional holdings.');
          setHoldingsError(msg);
          setHoldingsRows([]);
          return;
        }
        setRequiresKey(false);
        setGlobalError(null);
        applySharedResponseMeta(data);
        setHoldingsRows(Array.isArray(data.rows) ? data.rows : []);
        setHoldingsTotalRows(Number(data.totalRows || 0));
        setHoldingsSummary(data.summary || null);
        setHoldingsResolved(data.resolvedSecurity || null);
        setHoldingsPeriodInfo({
          current: data.reportingPeriod || '',
          previous: data.previousPeriod || null,
        });
        setHoldingsLimitations(Array.isArray(data.limitations) ? data.limitations : []);
        if (!selectedPeriod && data.reportingPeriod) {
          setSelectedPeriod(data.reportingPeriod);
        }
      } catch (err: any) {
        setHoldingsError(err?.message || 'Network error loading institutional holdings.');
      } finally {
        setHoldingsLoading(false);
      }
    },
    [
      activeHoldingsQuery,
      holdingsManagerFilter,
      selectedPeriod,
      holdingsStatusFilter,
      holdingsSortBy,
      holdingsSortDir,
      holdingsPage,
      applySharedResponseMeta,
      handleApiErrorFlags,
    ]
  );

  // Fetch Section B: Accumulation Screener
  const fetchAccumulation = useCallback(
    async (force = false) => {
      setAccLoading(true);
      setAccError(null);
      setRateLimited(false);
      try {
        const qs = new URLSearchParams();
        if (selectedPeriod) qs.set('period', selectedPeriod);
        qs.set('minIncreasing', String(accMinIncreasing));
        qs.set('minPctIncrease', String(accMinPctIncrease));
        qs.set('minNewPositions', String(accMinNewPositions));
        if (accSearch.trim()) qs.set('search', accSearch.trim());
        qs.set('sortBy', accSortBy);
        qs.set('sortDir', accSortDir);
        if (force) qs.set('force', 'true');

        const res = await fetch(`/api/institutional/accumulation?${qs.toString()}`);
        const data = await res.json();
        if (!res.ok || !data.success) {
          const msg = handleApiErrorFlags(data, 'Failed to load institutional accumulation screener.');
          setAccError(msg);
          setAccRows([]);
          return;
        }
        setRequiresKey(false);
        setGlobalError(null);
        applySharedResponseMeta(data);
        setAccRows(Array.isArray(data.rows) ? data.rows : []);
        setAccMeta({
          reportingPeriod: data.reportingPeriod || '',
          previousPeriod: data.previousPeriod || '',
          managersAnalyzed: Number(data.managersAnalyzed || 0),
          methodologyNote: data.methodologyNote || '',
        });
        if (!selectedPeriod && data.reportingPeriod) {
          setSelectedPeriod(data.reportingPeriod);
        }
      } catch (err: any) {
        setAccError(err?.message || 'Network error loading institutional accumulation screener.');
      } finally {
        setAccLoading(false);
      }
    },
    [
      selectedPeriod,
      accMinIncreasing,
      accMinPctIncrease,
      accMinNewPositions,
      accSearch,
      accSortBy,
      accSortDir,
      applySharedResponseMeta,
      handleApiErrorFlags,
    ]
  );

  // Fetch Section C: Managers Directory
  const fetchManagers = useCallback(
    async (queryOverride?: string, force = false) => {
      setManagersLoading(true);
      setManagersError(null);
      try {
        const qs = new URLSearchParams();
        const q = queryOverride !== undefined ? queryOverride : managerSearch;
        if (q.trim()) qs.set('q', q.trim());
        if (selectedPeriod) qs.set('period', selectedPeriod);
        if (force) qs.set('force', 'true');

        const res = await fetch(`/api/institutional/investors?${qs.toString()}`);
        const data = await res.json();
        if (!res.ok || !data.success) {
          const msg = handleApiErrorFlags(data, 'Failed to load institutional managers directory.');
          setManagersError(msg);
          setManagersList([]);
          return;
        }
        setRequiresKey(false);
        setGlobalError(null);
        applySharedResponseMeta(data);
        const list: InstitutionalManagerDirectoryItem[] = Array.isArray(data.managers) ? data.managers : [];
        setManagersList(list);
        if (!selectedManagerCik && list.length > 0) {
          setSelectedManagerCik(list[0].cik);
        }
      } catch (err: any) {
        setManagersError(err?.message || 'Network error loading institutional managers.');
      } finally {
        setManagersLoading(false);
      }
    },
    [managerSearch, selectedPeriod, selectedManagerCik, applySharedResponseMeta, handleApiErrorFlags]
  );

  // Fetch Section C: Selected Manager Profile
  const fetchInvestorProfile = useCallback(
    async (cik: string, periodOverride?: string, force = false) => {
      if (!cik) return;
      setProfileLoading(true);
      setProfileError(null);
      try {
        const qs = new URLSearchParams();
        const p = periodOverride !== undefined ? periodOverride : selectedManagerPeriod;
        if (p) qs.set('period', p);
        if (force) qs.set('force', 'true');

        const res = await fetch(`/api/institutional/investor/${encodeURIComponent(cik)}?${qs.toString()}`);
        const data = await res.json();
        if (!res.ok || !data.success) {
          const msg = handleApiErrorFlags(data, `Failed to load institutional investor profile (CIK ${cik}).`);
          setProfileError(msg);
          setInvestorProfile(null);
          return;
        }
        setRequiresKey(false);
        setGlobalError(null);
        applySharedResponseMeta(data);
        setInvestorProfile(data.profile || null);
        setManagerPeriods(Array.isArray(data.availableManagerPeriods) ? data.availableManagerPeriods : []);
        if (!p && data.profile?.reportingPeriod) {
          setSelectedManagerPeriod(data.profile.reportingPeriod);
        }
      } catch (err: any) {
        setProfileError(err?.message || 'Network error loading investor profile.');
      } finally {
        setProfileLoading(false);
      }
    },
    [selectedManagerPeriod, applySharedResponseMeta, handleApiErrorFlags]
  );

  // Fetch Section D: Position Changes Feed
  const fetchChanges = useCallback(
    async (force = false) => {
      setChangesLoading(true);
      setChangesError(null);
      try {
        const qs = new URLSearchParams();
        qs.set('category', changesCategory);
        if (changesAppliedTicker) {
          if (/^[A-Z0-9]{9}$/.test(changesAppliedTicker) && /\d/.test(changesAppliedTicker)) {
            qs.set('cusip', changesAppliedTicker);
          } else {
            qs.set('ticker', changesAppliedTicker);
          }
        }
        if (changesManagerInput.trim()) qs.set('managerQuery', changesManagerInput.trim());
        if (selectedPeriod) qs.set('period', selectedPeriod);
        qs.set('page', String(changesPage));
        qs.set('pageSize', '50');
        if (force) qs.set('force', 'true');

        const res = await fetch(`/api/institutional/changes?${qs.toString()}`);
        const data = await res.json();
        if (!res.ok || !data.success) {
          const msg = handleApiErrorFlags(data, 'Failed to load institutional position changes.');
          setChangesError(msg);
          setChangesRows([]);
          return;
        }
        setRequiresKey(false);
        setGlobalError(null);
        applySharedResponseMeta(data);
        setChangesRows(Array.isArray(data.rows) ? data.rows : []);
        setChangesTotalRows(Number(data.totalRows || 0));
        if (data.counts) setChangesCounts(data.counts);
        setChangesMeta({
          reportingPeriod: data.reportingPeriod || '',
          previousPeriod: data.previousPeriod || null,
          managersAnalyzed: data.managersAnalyzed ?? null,
        });
        if (!selectedPeriod && data.reportingPeriod) {
          setSelectedPeriod(data.reportingPeriod);
        }
      } catch (err: any) {
        setChangesError(err?.message || 'Network error loading position changes.');
      } finally {
        setChangesLoading(false);
      }
    },
    [
      changesCategory,
      changesAppliedTicker,
      changesManagerInput,
      selectedPeriod,
      changesPage,
      applySharedResponseMeta,
      handleApiErrorFlags,
    ]
  );

  // Fetch Section E: Sector Rotation (Market SPDR ETFs + Institutional 13F Cohort + Form 4 Insiders)
  const fetchSectorRotation = useCallback(
    async (force = false) => {
      setSectorLoading(true);
      setSectorError(null);
      try {
        const qs = new URLSearchParams();
        if (selectedPeriod) qs.set('period', selectedPeriod);
        qs.set('windowDays', String(sectorWindowDays));
        if (force) qs.set('force', 'true');

        const res = await fetch(`/api/institutional/sector-rotation?${qs.toString()}`);
        const data = await res.json();
        if (!res.ok || !data?.success) {
          setSectorError(data?.error || 'Failed to load Sector Rotation data.');
          return;
        }
        setSectorData(data as SectorRotationResponse);
        if (data?.institutionalMeta?.freshness) {
          setFreshness(data.institutionalMeta.freshness);
        }
        if (
          Array.isArray(data?.institutionalMeta?.availablePeriods) &&
          data.institutionalMeta.availablePeriods.length > 0
        ) {
          setAvailablePeriods(data.institutionalMeta.availablePeriods);
        }
        if (!selectedPeriod && data?.institutionalMeta?.reportingPeriod) {
          setSelectedPeriod(data.institutionalMeta.reportingPeriod);
        }
        setLastRefreshedAt(new Date().toLocaleTimeString());
      } catch (err: any) {
        setSectorError(err?.message || 'Network error loading Sector Rotation data.');
      } finally {
        setSectorLoading(false);
      }
    },
    [selectedPeriod, sectorWindowDays]
  );

  // Trigger active tab fetch
  useEffect(() => {
    if (activeTab === 'HOLDINGS') {
      void fetchHoldings(false);
    }
  }, [activeTab, fetchHoldings]);

  useEffect(() => {
    if (activeTab === 'ACCUMULATION') {
      void fetchAccumulation(false);
    }
  }, [activeTab, fetchAccumulation]);

  useEffect(() => {
    if (activeTab === 'INVESTORS') {
      void fetchManagers(undefined, false);
    }
  }, [activeTab, fetchManagers]);

  useEffect(() => {
    if (activeTab === 'INVESTORS' && selectedManagerCik) {
      void fetchInvestorProfile(selectedManagerCik, selectedManagerPeriod, false);
    }
  }, [activeTab, selectedManagerCik, selectedManagerPeriod, fetchInvestorProfile]);

  useEffect(() => {
    if (activeTab === 'CHANGES') {
      void fetchChanges(false);
    }
  }, [activeTab, fetchChanges]);

  useEffect(() => {
    if (activeTab === 'SECTOR_ROTATION') {
      void fetchSectorRotation(false);
    }
  }, [activeTab, fetchSectorRotation]);

  const openInvestorProfileFromTable = (cik: string) => {
    setSelectedManagerCik(cik);
    setSelectedManagerPeriod(selectedPeriod || '');
    setProfileHoldingsFilter('');
    setProfileStatusFilter('ALL');
    handleSetActiveTab('INVESTORS');
  };

  const openSecurityHoldingsFromTable = (security: { ticker?: string | null; cusip?: string; issuerName?: string }) => {
    setHoldingsPage(1);
    if (security.cusip) {
      setActiveHoldingsQuery({
        cusip: security.cusip,
        ticker: security.ticker || undefined,
        issuer: security.issuerName || undefined,
      });
    } else if (security.ticker) {
      setActiveHoldingsQuery({ ticker: security.ticker });
    }
    handleSetActiveTab('HOLDINGS');
  };

  const handleGlobalRefresh = async () => {
    if (activeTab === 'CONGRESS') {
      if (congressPanelRef.current) {
        setIsCongressManualRefreshing(true);
        try {
          const result = await congressPanelRef.current.refresh();
          if (result && typeof result === 'object') {
            if (result.success) {
              setLastSuccessfulCongressUpdated(result.lastUpdated || new Date().toISOString());
            }
          }
        } catch (err) {
          console.error('Congress manual refresh error:', err);
        } finally {
          setIsCongressManualRefreshing(false);
        }
      }
    } else if (activeTab === 'HOLDINGS') void fetchHoldings(true);
    else if (activeTab === 'ACCUMULATION') void fetchAccumulation(true);
    else if (activeTab === 'INVESTORS') {
      void fetchManagers(undefined, true);
      if (selectedManagerCik) void fetchInvestorProfile(selectedManagerCik, selectedManagerPeriod, true);
    } else if (activeTab === 'CHANGES') {
      void fetchChanges(true);
    } else if (activeTab === 'SECTOR_ROTATION') {
      void fetchSectorRotation(true);
    }
  };

  const filteredProfileHoldings = useMemo(() => {
    if (!investorProfile) return [];
    const q = profileHoldingsFilter.trim().toLowerCase();
    const filtered = investorProfile.holdings.filter((h) => {
      if (profileStatusFilter === 'LARGEST') {
        if (h.shares <= 0) return false;
      } else if (profileStatusFilter !== 'ALL' && h.status !== profileStatusFilter) {
        return false;
      }
      if (q) {
        const hay = `${h.issuerName} ${h.cusip} ${h.ticker || ''} ${h.titleOfClass || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const dir = profileSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (profileSortBy) {
        case 'issuer': {
          const aLabel = (a.ticker || a.issuerName || '').toLowerCase();
          const bLabel = (b.ticker || b.issuerName || '').toLowerCase();
          return aLabel.localeCompare(bLabel) * dir;
        }
        case 'shares':
          return (a.shares - b.shares) * dir;
        case 'portfolioPct':
          return ((a.portfolioPct ?? -1) - (b.portfolioPct ?? -1)) * dir;
        case 'change':
          return ((a.shareChange ?? 0) - (b.shareChange ?? 0)) * dir;
        case 'valueUsd':
        default:
          return (a.valueUsd - b.valueUsd) * dir;
      }
    });
  }, [investorProfile, profileHoldingsFilter, profileStatusFilter, profileSortBy, profileSortDir]);

  const PROFILE_PAGE_SIZE = 250;
  const profileTotalPages = Math.max(1, Math.ceil(filteredProfileHoldings.length / PROFILE_PAGE_SIZE));
  const effectiveProfilePage = Math.min(profilePage, profileTotalPages);
  const profileStartIdx = (effectiveProfilePage - 1) * PROFILE_PAGE_SIZE;
  const profileEndIdx = Math.min(profileStartIdx + PROFILE_PAGE_SIZE, filteredProfileHoldings.length);
  const paginatedProfileHoldings = useMemo(
    () => filteredProfileHoldings.slice(profileStartIdx, profileEndIdx),
    [filteredProfileHoldings, profileStartIdx, profileEndIdx]
  );

  useEffect(() => {
    setProfilePage(1);
  }, [selectedManagerCik, selectedManagerPeriod, profileHoldingsFilter, profileStatusFilter]);

  useEffect(() => {
    if (profileTableScrollRef.current) {
      profileTableScrollRef.current.scrollTop = 0;
    }
  }, [effectiveProfilePage]);

  const handleProfileSort = useCallback(
    (col: 'issuer' | 'shares' | 'valueUsd' | 'portfolioPct' | 'change') => {
      if (profileSortBy === col) {
        setProfileSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
      } else {
        setProfileSortBy(col);
        setProfileSortDir(col === 'issuer' ? 'asc' : 'desc');
      }
    },
    [profileSortBy]
  );

  const isCongressLoading =
    Boolean(isCongressManualRefreshing) || Boolean(congressStatus?.isLoading);

  const isAnyLoading =
    activeTab === 'CONGRESS'
      ? isCongressLoading
      : holdingsLoading ||
        accLoading ||
        managersLoading ||
        profileLoading ||
        changesLoading ||
        sectorLoading;

  // Determine Congress cache age and stale marker (> 24 hours)
  const isCongressStale = useMemo(() => {
    if (!lastSuccessfulCongressUpdated) return false;
    const cacheTime = new Date(lastSuccessfulCongressUpdated).getTime();
    if (Number.isNaN(cacheTime)) return false;
    return Date.now() - cacheTime > 24 * 60 * 60 * 1000;
  }, [lastSuccessfulCongressUpdated]);

  const congressTimestampDisplay = useMemo(() => {
    if (congressStatus?.isInitialLoading || !lastSuccessfulCongressUpdated) return null;
    const d = new Date(lastSuccessfulCongressUpdated);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleTimeString();
  }, [congressStatus?.isInitialLoading, lastSuccessfulCongressUpdated]);

  const activeReportingPeriodDisplay =
    activeTab === 'HOLDINGS'
      ? holdingsPeriodInfo.current || selectedPeriod
      : activeTab === 'ACCUMULATION'
      ? accMeta?.reportingPeriod || selectedPeriod
      : activeTab === 'INVESTORS'
      ? investorProfile?.reportingPeriod || selectedPeriod
      : activeTab === 'SECTOR_ROTATION'
      ? sectorData?.institutionalMeta?.reportingPeriod || selectedPeriod
      : changesMeta?.reportingPeriod || selectedPeriod;

  const holdingsTotalPages = Math.max(1, Math.ceil(holdingsTotalRows / 50));
  const changesTotalPages = Math.max(1, Math.ceil(changesTotalRows / 50));

  return (
    <div className="bg-[#050505] border border-[#333] rounded p-4 animate-fade-in shadow-xl select-text flex flex-col lg:h-full lg:flex-1 lg:min-h-0 lg:overflow-hidden font-mono text-xs text-zinc-200">
      {/* 1. WORKSPACE HEADER */}
      <div className="border-b border-[#333] pb-2 mb-2 flex flex-col md:flex-row justify-between items-start md:items-center gap-2 shrink-0 select-none text-base">
        <div>
          <span className="text-white text-sm font-bold uppercase tracking-wider">
            INSTITUTIONAL ACTIVITY MONITOR
          </span>
        </div>

        <div className="flex flex-col items-start md:items-end gap-1 text-xs text-zinc-300">
          {/* Metadata & Sync Row */}
          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'CONGRESS' ? (
              <>
                {congressTimestampDisplay && (
                  <span
                    className={`tabular-nums transition-opacity duration-[450ms] motion-reduce:transition-none ${
                      instUpdatedVisible ? 'text-zinc-400 opacity-100' : 'text-zinc-400 opacity-0 pointer-events-none'
                    }`}
                  >
                    UPDATED {congressTimestampDisplay}
                  </span>
                )}
                {isCongressStale && (
                  <span className="px-2 py-0.5 rounded border border-amber-500/40 bg-amber-950/30 text-amber-400 text-xs font-bold uppercase">
                    STALE
                  </span>
                )}
              </>
            ) : activeTab === 'SECTOR_ROTATION' && !instUpdatedVisible && sectorData?.benchmark?.latestDate ? (
              <span className="tabular-nums text-zinc-400 opacity-100">
                AS OF {sectorData.benchmark.latestDate.slice(5)}
              </span>
            ) : (
              lastRefreshedAt && (
                <span
                  className={`tabular-nums transition-opacity duration-[450ms] motion-reduce:transition-none ${
                    instUpdatedVisible ? 'text-zinc-400 opacity-100' : 'text-zinc-400 opacity-0 pointer-events-none'
                  }`}
                >
                  UPDATED {lastRefreshedAt}
                </span>
              )
            )}
            <button
              type="button"
              onClick={handleGlobalRefresh}
              disabled={isAnyLoading}
              aria-label={isAnyLoading ? 'Refreshing institutional data' : 'Refresh institutional data'}
              title={isAnyLoading ? 'Refreshing institutional data' : 'Refresh institutional data'}
              className={`ml-1 p-1 rounded border transition-all cursor-pointer inline-flex items-center justify-center ${
                isAnyLoading
                  ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900] cursor-not-allowed opacity-90'
                  : 'bg-black border-[#333] hover:border-[#ff9900] hover:text-[#ff9900] text-zinc-300'
              }`}
            >
              <RefreshCw size={12} className={isAnyLoading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </div>

      {/* 2. COMPANY/SECURITY & REPORTING CONTROLS */}
      {(() => {
        const normalizedSelectedTicker = (selectedTicker || '').trim().toUpperCase();
        const activeHeaderTicker =
          normalizedSelectedTicker && !EXCLUDED_QUICK_TICKERS.has(normalizedSelectedTicker)
            ? normalizedSelectedTicker
            : (holdingsResolved?.ticker || '').trim().toUpperCase();
        const matchesResolvedTicker =
          Boolean(holdingsResolved?.ticker) &&
          (!activeHeaderTicker || holdingsResolved!.ticker!.trim().toUpperCase() === activeHeaderTicker);
        const stockMeta = activeHeaderTicker ? stocks[activeHeaderTicker] : undefined;
        const headerCompanyName =
          (matchesResolvedTicker ? holdingsResolved?.companyName : null) ||
          (stockMeta?.name && stockMeta.name.trim().toUpperCase() !== activeHeaderTicker
            ? stockMeta.name.trim()
            : null);
        const headerCusip = matchesResolvedTicker ? holdingsResolved?.cusip || null : null;
        const shouldShowTickerHeader = Boolean(activeHeaderTicker);

        return (activeTab === 'SECTOR_ROTATION' && sectorData?.benchmark) ||
          shouldShowTickerHeader ||
          (activeTab !== 'CONGRESS' && availablePeriods.length > 0) ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#333] pb-2 mb-2 shrink-0 select-none text-xs">
          {activeTab === 'SECTOR_ROTATION' && sectorData?.benchmark ? (
            (() => {
              const activeSector = selectedSectorId
                ? sectorData.sectors.find((s) => s.id === selectedSectorId) ?? null
                : null;
              if (activeSector) {
                const rank = activeSector.market.periods?.[sectorPeriod]?.rank ?? null;
                return (
                  <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedSectorId(null)}
                      className="text-[#ff9900] hover:underline font-extrabold uppercase cursor-pointer shrink-0"
                      title="Back to Sector Rotation"
                    >
                      ← SECTORS
                    </button>
                    <span className="text-zinc-400">/</span>
                    <span
                      className="text-white font-extrabold uppercase tracking-wider truncate"
                      title={activeSector.etfName}
                    >
                      {activeSector.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectTicker?.(activeSector.etfTicker)}
                      className="px-1.5 py-0.5 rounded bg-[#ff9900]/15 border border-[#ff9900]/40 text-[#ff9900] font-extrabold cursor-pointer hover:border-[#ff9900] shrink-0"
                      title={`Open ${activeSector.etfTicker} chart`}
                    >
                      {activeSector.etfTicker}
                    </button>
                    <span className="text-zinc-100 font-bold shrink-0">
                      {activeSector.market.latestPrice !== null
                        ? `$${activeSector.market.latestPrice.toFixed(2)}`
                        : '—'}
                    </span>
                    <span className="px-1.5 py-0.5 rounded border border-[#3a3a3a] bg-black text-zinc-200 font-bold uppercase shrink-0">
                      {activeSector.rotationStatus}
                    </span>
                    {rank !== null && (
                      <span className="text-zinc-300 font-bold shrink-0">
                        RS #{rank}/{sectorData.sectors.length}
                      </span>
                    )}
                  </div>
                );
              }
              return (
                <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums min-w-0">
                  <span className="text-white font-extrabold uppercase tracking-wider">US SECTORS</span>
                  <span className="text-zinc-400">vs</span>
                  <span className="text-[#ff9900] font-extrabold">{sectorData.benchmark.ticker}</span>
                  <span className="text-zinc-100 font-bold">
                    {sectorData.benchmark.latestPrice !== null
                      ? `$${sectorData.benchmark.latestPrice.toFixed(2)}`
                      : '—'}
                  </span>
                  {(() => {
                    const rawRet = sectorData.benchmark.returns?.[sectorPeriod];
                    const ret =
                      typeof rawRet === 'number'
                        ? rawRet
                        : rawRet && typeof rawRet === 'object' && 'returnPct' in rawRet
                        ? (rawRet as { returnPct?: number | null }).returnPct ?? null
                        : null;
                    const isFiniteRet = typeof ret === 'number' && Number.isFinite(ret);
                    const retClass =
                      !isFiniteRet
                        ? 'text-zinc-400'
                        : ret > 0
                        ? 'text-[#00ff00]'
                        : ret < 0
                        ? 'text-[#ff4444]'
                        : 'text-zinc-300';
                    const retText =
                      !isFiniteRet ? '—' : `${ret >= 0 ? '+' : ''}${ret.toFixed(2)}%`;
                    return (
                      <span className={`font-bold ${retClass}`}>
                        ({sectorPeriod} {retText})
                      </span>
                    );
                  })()}
                </div>
              );
            })()
          ) : shouldShowTickerHeader ? (
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <CompanyLogo
                symbol={activeHeaderTicker}
                size={32}
                className="shrink-0"
              />
              <div className="flex flex-wrap items-center gap-2 min-w-0 text-xs sm:text-sm font-extrabold uppercase tracking-wider leading-tight">
                <button
                  type="button"
                  onClick={() => onSelectTicker?.(activeHeaderTicker)}
                  className="text-[#ff9900] hover:underline font-extrabold uppercase cursor-pointer shrink-0"
                  title={`Open ${activeHeaderTicker} chart`}
                >
                  {activeHeaderTicker}
                </button>
                {(headerCompanyName || headerCusip) && (
                  <span className="text-zinc-300 shrink-0">|</span>
                )}
                {headerCompanyName && (
                  <span
                    className="text-white truncate max-w-[220px] sm:max-w-[320px] md:max-w-[420px]"
                    title={headerCompanyName}
                  >
                    {headerCompanyName}
                  </span>
                )}
                {headerCompanyName && headerCusip && (
                  <span className="text-zinc-300 shrink-0">|</span>
                )}
                {headerCusip && (
                  <span className="text-zinc-300 text-xs font-bold shrink-0">
                    CUSIP: {headerCusip}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div />
          )}

          {activeTab !== 'CONGRESS' && availablePeriods.length > 0 && (
            <div className="flex items-center gap-1.5 shrink-0 ml-auto select-none">
              <label htmlFor="inst-period-select" className="text-zinc-300 font-bold uppercase text-xs">
                13F PERIOD
              </label>
              <TerminalSelect
                id="inst-period-select"
                sizeVariant="sm"
                value={selectedPeriod}
                onChange={(e) => {
                  setSelectedPeriod(e.target.value);
                  setHoldingsPage(1);
                  setChangesPage(1);
                }}
                className="font-mono"
              >
                {availablePeriods.map((p) => (
                  <option key={p} value={p} title={formatQuarterLabel(p)}>
                    {formatQuarterShort(p)}
                  </option>
                ))}
              </TerminalSelect>
            </div>
          )}
        </div>
      ) : null;
      })()}

      {/* 3. PRIMARY SECTION TABS */}
      <div className="flex items-center border-b border-[#3a3a3a] pb-2.5 mb-3 shrink-0 select-none">
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none w-full">
          {(
            [
              { id: 'HOLDINGS', label: 'HOLDINGS', title: 'INSTITUTIONAL HOLDINGS' },
              { id: 'ACCUMULATION', label: 'ACCUMULATION', title: 'ACCUMULATION SCREENER' },
              { id: 'INVESTORS', label: 'INVESTORS', title: 'INVESTOR PROFILES' },
              { id: 'CHANGES', label: 'CHANGES', title: 'POSITION CHANGES' },
              { id: 'SECTOR_ROTATION', label: 'SECTOR', title: 'SECTOR ROTATION' },
              { id: 'CONGRESS', label: 'CONGRESS', title: 'CONGRESS' },
            ] as const
          ).map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                title={tab.title}
                aria-label={tab.title}
                onClick={() => handleSetActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded text-xs font-extrabold uppercase tracking-wider border transition-colors shrink-0 inline-flex items-center justify-center cursor-pointer ${
                  isActive
                    ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900]'
                    : 'bg-black border-[#3a3a3a] text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
                }`}
              >
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. SERVER API KEY MISSING OR RATE-LIMIT STATE */}
      {requiresKey && activeTab !== 'SECTOR_ROTATION' && activeTab !== 'CONGRESS' ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-xl w-full bg-black border border-[#333] rounded p-5 space-y-3">
            <div className="flex items-center gap-2 text-[#ff9900] text-xs font-bold uppercase tracking-wider">
              <AlertCircle size={15} />
              <span>3SPREAD API CONFIGURATION REQUIRED</span>
            </div>
            <p className="text-zinc-300 leading-relaxed">
              {globalError ||
                'THREESPREAD_API_KEY is not configured in the server environment. Institutional Activity connects exclusively to the 3spread Form 13F API and never displays fabricated or placeholder holdings.'}
            </p>
            <div className="bg-[#0a0a0a] border border-[#3a3a3a] rounded p-3 text-xs text-zinc-300 space-y-1.5">
              <div className="text-zinc-200 font-bold uppercase text-xs">SERVER SETUP INSTRUCTIONS</div>
              <div>
                1. Obtain a free Community tier API key from{' '}
                <a
                  href="https://www.3spread.com/auth/signup"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#3498db] hover:underline inline-flex items-center gap-1"
                >
                  <span>3spread.com</span>
                  <ExternalLink size={9} />
                </a>{' '}
                (10,000 req/day, 600 req/min).
              </div>
              <div>
                2. Add <code className="text-[#00ff00]">THREESPREAD_API_KEY=your_key</code> to your server{' '}
                <code className="text-zinc-200">.env</code> environment configuration and restart the server.
              </div>
            </div>
            <div className="pt-1 flex items-center gap-2">
              <button
                type="button"
                onClick={handleGlobalRefresh}
                className="px-3 py-1.5 bg-[#ff9900] hover:bg-amber-500 text-black font-extrabold text-xs uppercase rounded cursor-pointer transition-colors"
              >
                RETRY CONNECTION
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {rateLimited && (
            <div className="mb-2.5 px-3 py-2 rounded bg-amber-950/30 border border-amber-600/40 text-amber-300 text-xs flex items-center justify-between gap-2 shrink-0">
              <span>3spread API rate limit cooldown active. Cached views remain available; retry shortly.</span>
              <button
                type="button"
                onClick={handleGlobalRefresh}
                className="px-2 py-0.5 border border-amber-500/50 rounded text-xs font-bold uppercase hover:bg-amber-500/15 cursor-pointer"
              >
                RETRY
              </button>
            </div>
          )}

          {/* ============================================================== */}
          {/* SECTION A: INSTITUTIONAL HOLDINGS                              */}
          {/* ============================================================== */}
          {activeTab === 'HOLDINGS' && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden space-y-2.5">
              {/* Filter / Search Bar */}
              <div className="space-y-2 shrink-0 select-none">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-2">
                  <div className="lg:col-span-5 flex items-center bg-black border border-[#333] focus-within:border-[#3498db] rounded px-2 py-1">
                    <Building2 size={12} className="text-zinc-300 mr-1.5 shrink-0" />
                    <input
                      type="text"
                      value={holdingsManagerFilter}
                      onChange={(e) => {
                        setHoldingsManagerFilter(e.target.value);
                        setHoldingsPage(1);
                      }}
                      placeholder="Filter investor / fund or CIK..."
                      className="flex-1 bg-transparent text-xs text-zinc-200 outline-none font-mono"
                    />
                  </div>

                  <div className="lg:col-span-7 flex flex-wrap items-center gap-1.5 text-xs">
                    <TerminalSelect
                      aria-label="Filter by position status"
                      value={holdingsStatusFilter}
                      onChange={(e) => {
                        setHoldingsStatusFilter(e.target.value);
                        setHoldingsPage(1);
                      }}
                    >
                      <option value="ALL">STATUS: ALL</option>
                      <option value="NEW">NEW POSITION</option>
                      <option value="INCREASED">INCREASED</option>
                      <option value="DECREASED">DECREASED</option>
                      <option value="EXITED">EXITED</option>
                      <option value="UNCHANGED">UNCHANGED</option>
                    </TerminalSelect>
                  </div>
                </div>
              </div>

              {/* KPI Summary Strip */}
              {holdingsSummary && (
                <div className="grid grid-cols-2 md:grid-cols-5 gap-2 shrink-0">
                  <div className="bg-black border border-[#3a3a3a] rounded px-3 py-2">
                    <div className="text-xs text-zinc-300 uppercase font-bold">REPORTED INST VALUE</div>
                    <div className="text-sm font-extrabold text-white tabular-nums mt-0.5">
                      {formatCompactUsd(holdingsSummary.totalReportedValueUsd)}
                    </div>
                  </div>
                  <div className="bg-black border border-[#3a3a3a] rounded px-3 py-2">
                    <div className="text-xs text-zinc-300 uppercase font-bold">REPORTED SHARES</div>
                    <div className="text-sm font-extrabold text-zinc-100 tabular-nums mt-0.5">
                      {formatCompactShares(holdingsSummary.totalReportedShares)}
                    </div>
                  </div>
                  <div className="bg-black border border-[#3a3a3a] rounded px-3 py-2">
                    <div className="text-xs text-zinc-300 uppercase font-bold">ACTIVE MANAGERS</div>
                    <div className="text-sm font-extrabold text-[#3498db] tabular-nums mt-0.5">
                      {holdingsSummary.activeInstitutions.toLocaleString()}
                    </div>
                  </div>
                  <div className="bg-black border border-[#3a3a3a] rounded px-3 py-2">
                    <div className="text-xs text-zinc-300 uppercase font-bold">NET SHARE CHANGE</div>
                    <div
                      className={`text-sm font-extrabold tabular-nums mt-0.5 ${
                        holdingsSummary.netShareChange > 0
                          ? 'text-[#00ff00]'
                          : holdingsSummary.netShareChange < 0
                          ? 'text-[#ff4444]'
                          : 'text-zinc-300'
                      }`}
                    >
                      {formatCompactShares(holdingsSummary.netShareChange, true)}
                      {holdingsSummary.netPercentChange !== null && (
                        <span className="text-xs font-bold ml-1.5">
                          ({formatSignedPercent(holdingsSummary.netPercentChange, 1)})
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="bg-black border border-[#3a3a3a] rounded px-3 py-2 col-span-2 md:col-span-1">
                    <div className="text-xs text-zinc-300 uppercase font-bold">ACTIVITY SPLIT</div>
                    <div className="text-xs font-bold tabular-nums mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                      <span className="text-[#00ff00]">+{holdingsSummary.newPositions} NEW</span>
                      <span className="text-emerald-400">▲{holdingsSummary.institutionsIncreasing}</span>
                      <span className="text-amber-400">▼{holdingsSummary.institutionsDecreasing}</span>
                      <span className="text-[#ff4444]">✕{holdingsSummary.exitedPositions}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Holdings Table */}
              <div className="flex-1 min-h-[260px] bg-black border border-[#333] rounded flex flex-col overflow-hidden">
                <div className="bg-[#0c0c0c] border-b border-[#333] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 select-none">
                  <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
                    INSTITUTIONAL HOLDERS ({holdingsTotalRows.toLocaleString()})
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <TerminalSelect
                      aria-label="Sort institutional holdings"
                      value={holdingsSortBy}
                      onChange={(e) => setHoldingsSortBy(e.target.value)}
                    >
                      <option value="valueUsd">SORT: POSITION VALUE</option>
                      <option value="percentChange">SORT: % CHANGE</option>
                      <option value="shareChange">SORT: SHARE CHANGE</option>
                      <option value="shares">SORT: SHARES HELD</option>
                      <option value="portfolioPct">SORT: PORTFOLIO %</option>
                      <option value="managerName">SORT: INVESTOR NAME</option>
                    </TerminalSelect>

                    <button
                      type="button"
                      onClick={() => setHoldingsSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                      className="px-2 py-1.5 rounded bg-black border border-[#333] hover:border-[#ff9900] text-zinc-300 font-bold uppercase inline-flex items-center gap-1 cursor-pointer"
                      title="Toggle sort direction"
                    >
                      <ArrowUpDown size={10} />
                      <span>{holdingsSortDir.toUpperCase()}</span>
                    </button>
                  </div>
                </div>

                {holdingsLoading ? (
                  <div className="flex-1 min-h-0 overflow-hidden" aria-busy="true" aria-label="Loading institutional holdings">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-[#0d0d0d] border-b border-[#333]">
                        <tr>
                          <th className="py-2 px-2.5"><Skeleton className="h-3 w-28 bg-zinc-800/70" /></th>
                          <th className="py-2 px-2.5"><Skeleton className="h-3 w-16 ml-auto bg-zinc-800/70" /></th>
                          <th className="py-2 px-2.5"><Skeleton className="h-3 w-16 ml-auto bg-zinc-800/70" /></th>
                          <th className="py-2 px-2.5"><Skeleton className="h-3 w-12 ml-auto bg-zinc-800/70" /></th>
                          <th className="py-2 px-2.5"><Skeleton className="h-3 w-16 ml-auto bg-zinc-800/70" /></th>
                          <th className="py-2 px-2.5"><Skeleton className="h-3 w-14 ml-auto bg-zinc-800/70" /></th>
                          <th className="py-2 px-2.5"><Skeleton className="h-3 w-12 ml-auto bg-zinc-800/70" /></th>
                          <th className="py-2 px-2.5"><Skeleton className="h-3 w-14 mx-auto bg-zinc-800/70" /></th>
                          <th className="py-2 px-2.5"><Skeleton className="h-3 w-20 ml-auto bg-zinc-800/70" /></th>
                        </tr>
                      </thead>
                      <tbody>
                        {Array.from({ length: 10 }).map((_, idx) => (
                          <tr key={idx} className="border-b border-zinc-900">
                            <td className="py-2.5 px-2.5"><Skeleton className="h-3 w-40" /></td>
                            <td className="py-2.5 px-2.5"><Skeleton className="h-3 w-16 ml-auto" /></td>
                            <td className="py-2.5 px-2.5"><Skeleton className="h-3 w-16 ml-auto" /></td>
                            <td className="py-2.5 px-2.5"><Skeleton className="h-3 w-10 ml-auto" /></td>
                            <td className="py-2.5 px-2.5"><Skeleton className="h-3 w-16 ml-auto" /></td>
                            <td className="py-2.5 px-2.5"><Skeleton className="h-3 w-14 ml-auto" /></td>
                            <td className="py-2.5 px-2.5"><Skeleton className="h-3 w-12 ml-auto" /></td>
                            <td className="py-2.5 px-2.5"><Skeleton className="h-3.5 w-14 mx-auto" /></td>
                            <td className="py-2.5 px-2.5"><Skeleton className="h-3 w-20 ml-auto" /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : holdingsError ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-6 text-[#ff4444] text-center gap-2">
                    <AlertCircle size={18} />
                    <span>{holdingsError}</span>
                  </div>
                ) : holdingsRows.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-1.5">
                    <div className="text-zinc-200 font-bold text-xs uppercase tracking-wider">
                      NO INSTITUTIONAL HOLDINGS FOUND
                    </div>
                    <div className="text-zinc-400 text-xs">
                      Enter a ticker in Search to view institutional holdings. Example:{' '}
                      <button
                        type="button"
                        onClick={() => onExecuteCommand?.('INST NVDA')}
                        className="text-[#ff9900] font-bold hover:text-amber-300 hover:underline focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] rounded px-0.5 cursor-pointer transition-colors"
                      >
                        INST NVDA
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 overflow-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-[#0d0d0d] border-b border-[#333] text-xs text-zinc-300 uppercase select-none z-10">
                        <tr>
                          <th className="py-2 px-2.5 font-bold">Investor / Fund</th>
                          <th className="py-2 px-2.5 font-bold text-right">Shares Held</th>
                          <th className="py-2 px-2.5 font-bold text-right">Value (USD)</th>
                          <th className="py-2 px-2.5 font-bold text-right">Port %</th>
                          <th className="py-2 px-2.5 font-bold text-right">Prev Shares</th>
                          <th className="py-2 px-2.5 font-bold text-right">Share Chg</th>
                          <th className="py-2 px-2.5 font-bold text-right">% Chg</th>
                          <th className="py-2 px-2.5 font-bold text-center">Status</th>
                          <th className="py-2 px-2.5 font-bold text-right">Period / Filed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1a1a1a] tabular-nums">
                        {holdingsRows.map((row) => {
                          const safeUrl = getSafeExternalUrl(row.sourceUrl);
                          return (
                            <tr key={row.id} className="hover:bg-[#101010] transition-colors">
                              <td className="py-2 px-2.5 max-w-[280px]">
                                <button
                                  type="button"
                                  onClick={() => openInvestorProfileFromTable(row.managerCik)}
                                  className="text-left text-zinc-100 hover:text-[#ff9900] font-bold truncate block max-w-full cursor-pointer"
                                  title={`Inspect ${row.managerName} (CIK ${row.managerCik})`}
                                >
                                  {row.managerName}
                                </button>
                                <span className="text-xs text-zinc-300">CIK {row.managerCik}</span>
                              </td>
                              <td className="py-2 px-2.5 text-right text-zinc-100 font-semibold">
                                {row.shares.toLocaleString('en-US')}
                              </td>
                              <td className="py-2 px-2.5 text-right text-white font-bold">
                                {formatCompactUsd(row.valueUsd)}
                              </td>
                              <td className="py-2 px-2.5 text-right text-zinc-300">
                                {row.portfolioPct !== null ? `${row.portfolioPct.toFixed(2)}%` : '—'}
                              </td>
                              <td className="py-2 px-2.5 text-right text-zinc-300">
                                {row.previousShares !== null ? row.previousShares.toLocaleString('en-US') : '—'}
                              </td>
                              <td
                                className={`py-2 px-2.5 text-right font-bold ${
                                  row.shareChange === null
                                    ? 'text-zinc-300'
                                    : row.shareChange > 0
                                    ? 'text-[#00ff00]'
                                    : row.shareChange < 0
                                    ? 'text-[#ff4444]'
                                    : 'text-zinc-300'
                                }`}
                              >
                                {formatCompactShares(row.shareChange, true)}
                              </td>
                              <td
                                className={`py-2 px-2.5 text-right font-bold ${
                                  row.percentChange === null
                                    ? 'text-zinc-300'
                                    : row.percentChange > 0
                                    ? 'text-[#00ff00]'
                                    : row.percentChange < 0
                                    ? 'text-[#ff4444]'
                                    : 'text-zinc-300'
                                }`}
                              >
                                {row.status === 'NEW' ? 'NEW' : formatSignedPercent(row.percentChange)}
                              </td>
                              <td className="py-2 px-2.5 text-center">
                                <span
                                  className={`inline-block px-1.5 py-0.5 rounded border text-xs font-bold uppercase ${getStatusTextClass(
                                    row.status
                                  )}`}
                                >
                                  {formatStatusLabel(row.status)}
                                </span>
                              </td>
                              <td className="py-2 px-2.5 text-right text-xs text-zinc-300 whitespace-nowrap">
                                <div>{row.reportingPeriod}</div>
                                <div className="text-xs text-zinc-300 inline-flex items-center gap-1 justify-end">
                                  <span>{row.filingDate ? formatIsoDateShort(row.filingDate) : '—'}</span>
                                  {safeUrl && (
                                    <a
                                      href={safeUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-[#3498db] hover:text-[#ff9900]"
                                      title="View filing index"
                                    >
                                      <ExternalLink size={9} />
                                    </a>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Pagination */}
                {holdingsTotalRows > 50 && (
                  <div className="bg-[#0c0c0c] border-t border-[#3a3a3a] px-3 py-1.5 flex items-center justify-between text-xs text-zinc-300 shrink-0 select-none">
                    <span>
                      PAGE {holdingsPage} OF {holdingsTotalPages} ({holdingsTotalRows.toLocaleString()} ROWS)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={holdingsPage <= 1}
                        onClick={() => setHoldingsPage((p) => Math.max(1, p - 1))}
                        className="px-2 py-0.5 rounded bg-black border border-[#333] hover:border-[#ff9900] disabled:opacity-40 cursor-pointer inline-flex items-center gap-0.5"
                      >
                        <ChevronLeft size={11} />
                        <span>PREV</span>
                      </button>
                      <button
                        type="button"
                        disabled={holdingsPage >= holdingsTotalPages}
                        onClick={() => setHoldingsPage((p) => Math.min(holdingsTotalPages, p + 1))}
                        className="px-2 py-0.5 rounded bg-black border border-[#333] hover:border-[#ff9900] disabled:opacity-40 cursor-pointer inline-flex items-center gap-0.5"
                      >
                        <span>NEXT</span>
                        <ChevronRight size={11} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* SECTION B: INSTITUTIONAL ACCUMULATION SCREENER                 */}
          {/* ============================================================== */}
          {activeTab === 'ACCUMULATION' && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden space-y-2.5">
              {/* Screener Controls */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2 shrink-0 select-none text-xs">
                <div className="md:col-span-3 flex items-center bg-black border border-[#333] focus-within:border-[#ff9900] rounded px-2 py-1">
                  <Search size={12} className="text-zinc-300 mr-1.5 shrink-0" />
                  <input
                    type="text"
                    value={accSearch}
                    onChange={(e) => setAccSearch(e.target.value)}
                    placeholder="Filter issuer or CUSIP..."
                    className="flex-1 bg-transparent text-xs text-zinc-100 outline-none font-mono"
                  />
                </div>

                <div className="md:col-span-9 flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-zinc-300 font-bold uppercase">MIN INCREASING:</span>
                    <TerminalSelect
                      aria-label="Minimum increasing managers"
                      sizeVariant="base"
                      value={accMinIncreasing}
                      onChange={(e) => setAccMinIncreasing(Math.max(2, Number(e.target.value)))}
                    >
                      <option value={2}>≥ 2 Managers</option>
                      <option value={3}>≥ 3 Managers</option>
                      <option value={4}>≥ 4 Managers</option>
                      <option value={5}>≥ 5 Managers</option>
                    </TerminalSelect>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-zinc-300 font-bold uppercase">MIN % INC:</span>
                    <TerminalSelect
                      aria-label="Minimum percent increase"
                      sizeVariant="base"
                      value={accMinPctIncrease}
                      onChange={(e) => setAccMinPctIncrease(Number(e.target.value))}
                    >
                      <option value={0}>Any</option>
                      <option value={5}>≥ +5%</option>
                      <option value={10}>≥ +10%</option>
                      <option value={25}>≥ +25%</option>
                      <option value={50}>≥ +50%</option>
                    </TerminalSelect>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-zinc-300 font-bold uppercase">MIN NEW POS:</span>
                    <TerminalSelect
                      aria-label="Minimum new positions"
                      sizeVariant="base"
                      value={accMinNewPositions}
                      onChange={(e) => setAccMinNewPositions(Number(e.target.value))}
                    >
                      <option value={0}>Any</option>
                      <option value={1}>≥ 1 New</option>
                      <option value={2}>≥ 2 New</option>
                      <option value={3}>≥ 3 New</option>
                    </TerminalSelect>
                  </div>

                  <TerminalSelect
                    aria-label="Sort accumulation screener"
                    value={accSortBy}
                    onChange={(e) => setAccSortBy(e.target.value)}
                  >
                    <option value="institutionsIncreasing">SORT: INST INCREASING</option>
                    <option value="newPositions">SORT: NEW POSITIONS</option>
                    <option value="netShareChange">SORT: NET SHARE CHG</option>
                    <option value="netPercentChange">SORT: NET % CHG</option>
                    <option value="totalValueUsd">SORT: TOTAL VALUE</option>
                  </TerminalSelect>

                  <button
                    type="button"
                    onClick={() => setAccSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                    className="px-2 py-1.5 rounded bg-black border border-[#333] hover:border-[#ff9900] text-zinc-300 font-bold uppercase inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowUpDown size={10} />
                    <span>{accSortDir.toUpperCase()}</span>
                  </button>
                </div>
              </div>

              {/* Accumulation Screener Table */}
              <div className="flex-1 min-h-[260px] bg-black border border-[#333] rounded flex flex-col overflow-hidden">
                <div className="bg-[#0c0c0c] border-b border-[#333] px-3 py-1.5 flex items-center justify-between text-xs shrink-0 select-none">
                  <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
                    MULTI-INSTITUTION ACCUMULATION CANDIDATES ({accRows.length})
                  </span>
                  {accMeta && (
                    <span className="text-zinc-300 tabular-nums">
                      COHORT: {accMeta.managersAnalyzed} MANAGERS · {accMeta.previousPeriod} → {accMeta.reportingPeriod}
                    </span>
                  )}
                </div>

                {accLoading ? (
                  <div className="flex-1 flex flex-col items-center justify-center py-12 text-zinc-300 gap-2">
                    <RefreshCw size={18} className="animate-spin text-[#3498db]" />
                    <span>AGGREGATING COMPARABLE-PERIOD 13F FILINGS FROM 3SPREAD...</span>
                  </div>
                ) : accError ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-6 text-[#ff4444] text-center gap-2">
                    <AlertCircle size={18} />
                    <span>{accError}</span>
                  </div>
                ) : accRows.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center p-6 text-zinc-300 text-center">
                    No securities met the multi-institution accumulation filters for this reporting period. Try lowering the minimum thresholds.
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 overflow-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-[#0d0d0d] border-b border-[#333] text-xs text-zinc-300 uppercase select-none z-10">
                        <tr>
                          <th className="py-2 px-2.5 font-bold">Issuer / CUSIP</th>
                          <th className="py-2 px-2.5 font-bold text-right">Inst Inc</th>
                          <th className="py-2 px-2.5 font-bold text-right">New Pos</th>
                          <th className="py-2 px-2.5 font-bold text-right">Inst Dec</th>
                          <th className="py-2 px-2.5 font-bold text-right">Exited</th>
                          <th className="py-2 px-2.5 font-bold text-right">Net Share Chg</th>
                          <th className="py-2 px-2.5 font-bold text-right">Net % Chg</th>
                          <th className="py-2 px-2.5 font-bold text-right">Cohort Value (USD)</th>
                          <th className="py-2 px-2.5 font-bold text-center">Trend</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1a1a1a] tabular-nums">
                        {accRows.map((row) => (
                          <tr key={row.cusip} className="hover:bg-[#101010] transition-colors">
                            <td className="py-2 px-2.5 max-w-[240px]">
                              <button
                                type="button"
                                onClick={() =>
                                  openSecurityHoldingsFromTable({
                                    ticker: row.ticker,
                                    cusip: row.cusip,
                                    issuerName: row.issuerName,
                                  })
                                }
                                className="text-left text-zinc-100 hover:text-[#ff9900] font-bold truncate block max-w-full cursor-pointer"
                                title={`Inspect all institutional holders of ${row.issuerName} (${row.cusip})`}
                              >
                                {row.ticker ? `${row.ticker} · ` : ''}
                                {row.issuerName}
                              </button>
                              <span className="text-xs text-zinc-300">
                                CUSIP {row.cusip}
                                {row.titleOfClass ? ` · ${row.titleOfClass}` : ''}
                              </span>
                            </td>
                            <td className="py-2 px-2.5 text-right font-bold text-[#00ff00]">
                              {row.institutionsIncreasing}
                            </td>
                            <td className="py-2 px-2.5 text-right font-bold text-emerald-400">
                              {row.newPositions}
                            </td>
                            <td className="py-2 px-2.5 text-right text-amber-400 font-semibold">
                              {row.institutionsDecreasing}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[#ff4444] font-semibold">
                              {row.exitedPositions}
                            </td>
                            <td
                              className={`py-2 px-2.5 text-right font-bold ${
                                row.netShareChange > 0
                                  ? 'text-[#00ff00]'
                                  : row.netShareChange < 0
                                  ? 'text-[#ff4444]'
                                  : 'text-zinc-300'
                              }`}
                            >
                              {formatCompactShares(row.netShareChange, true)}
                            </td>
                            <td
                              className={`py-2 px-2.5 text-right font-bold ${
                                row.netPercentChange === null
                                  ? 'text-zinc-300'
                                  : row.netPercentChange > 0
                                  ? 'text-[#00ff00]'
                                  : row.netPercentChange < 0
                                  ? 'text-[#ff4444]'
                                  : 'text-zinc-300'
                              }`}
                            >
                              {formatSignedPercent(row.netPercentChange)}
                            </td>
                            <td className="py-2 px-2.5 text-right text-white font-bold">
                              {formatCompactUsd(row.totalValueUsd)}
                            </td>
                            <td className="py-2 px-2.5 text-center">
                              {row.isAccumulating ? (
                                <span className="inline-block px-1.5 py-0.5 rounded border border-[#00ff00]/40 bg-[#00ff00]/10 text-[#00ff00] text-xs font-bold uppercase">
                                  ACCUMULATING
                                </span>
                              ) : (
                                <span className="inline-block px-1.5 py-0.5 rounded border border-zinc-700 bg-zinc-900/50 text-zinc-300 text-xs font-bold uppercase">
                                  MIXED FLOW
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* SECTION C: INSTITUTIONAL INVESTOR PROFILES                     */}
          {/* ============================================================== */}
          {activeTab === 'INVESTORS' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0 overflow-hidden">
              {/* Left Column: Manager Directory */}
              <div className="lg:col-span-4 bg-black border border-[#333] rounded flex flex-col min-h-[280px] lg:min-h-0 overflow-hidden">
                <div className="bg-[#0c0c0c] border-b border-[#333] p-2 space-y-2 shrink-0 select-none">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
                      INSTITUTIONAL MANAGERS ({managersList.length})
                    </span>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void fetchManagers(managerSearch, false);
                    }}
                    className="flex items-center bg-black border border-[#333] focus-within:border-[#ff9900] rounded overflow-hidden p-0.5"
                  >
                    <Search size={11} className="text-zinc-300 mx-1.5 shrink-0" />
                    <input
                      type="text"
                      value={managerSearch}
                      onChange={(e) => setManagerSearch(e.target.value)}
                      placeholder="Fund name or CIK (e.g. 1067983)..."
                      className="flex-1 bg-transparent text-xs text-zinc-100 outline-none px-1 font-mono"
                    />
                    <button
                      type="submit"
                      className="px-2 py-0.5 bg-[#ff9900] text-black font-extrabold text-xs uppercase rounded cursor-pointer"
                    >
                      FIND
                    </button>
                  </form>
                </div>

                {managersLoading ? (
                  <div className="flex-1 flex flex-col items-center justify-center py-8 text-zinc-300 gap-2">
                    <RefreshCw size={16} className="animate-spin text-[#3498db]" />
                    <span>LOADING 13F MANAGERS...</span>
                  </div>
                ) : managersError ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-4 text-[#ff4444] text-center gap-2">
                    <AlertCircle size={16} />
                    <span>{managersError}</span>
                  </div>
                ) : managersList.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center p-4 text-zinc-300 text-center">
                    No institutional managers matched your search. Try searching by SEC CIK number.
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 overflow-y-auto">
                    {managersList.map((mgr) => {
                      const isSelected = mgr.cik === selectedManagerCik;
                      return (
                        <button
                          key={`${mgr.cik}-${mgr.latestFilingId}`}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            setSelectedManagerCik(mgr.cik);
                            setSelectedManagerPeriod(mgr.latestPeriod);
                            setProfileHoldingsFilter('');
                            setProfileStatusFilter('ALL');
                          }}
                          className={`block w-full text-left p-2.5 transition-colors cursor-pointer border ${
                            isSelected
                              ? 'relative z-10 bg-[#1a1308] border-[#ff9900] text-white'
                              : 'border-transparent border-b-[#1a1a1a] last:border-b-transparent hover:bg-[#0b0b0b] text-zinc-300'
                          }`}
                        >
                          <div className="font-bold text-xs truncate text-zinc-100">
                            {mgr.name}
                          </div>
                          <div className="flex items-center justify-between text-xs text-zinc-300 mt-1 tabular-nums">
                            <span>CIK {mgr.cik}</span>
                            <span className="text-zinc-300 font-semibold">
                              {mgr.tableValueTotalUsd !== null
                                ? formatCompactUsd(mgr.tableValueTotalUsd)
                                : '—'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs text-zinc-300 mt-0.5 tabular-nums">
                            <span>{mgr.tableEntryTotal ?? '—'} positions</span>
                            <span>{mgr.latestPeriod}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Column: Selected Investor Profile */}
              <div className="lg:col-span-8 bg-black border border-[#333] rounded flex flex-col min-h-[340px] lg:min-h-0 overflow-hidden">
                {profileLoading ? (
                  <div className="flex-1 flex flex-col items-center justify-center py-12 text-zinc-300 gap-2">
                    <RefreshCw size={18} className="animate-spin text-[#3498db]" />
                    <span>LOADING INVESTOR PORTFOLIO &amp; QUARTER-OVER-QUARTER DIFFS...</span>
                  </div>
                ) : profileError ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-6 text-[#ff4444] text-center gap-2">
                    <AlertCircle size={18} />
                    <span>{profileError}</span>
                  </div>
                ) : !investorProfile ? (
                  <div className="flex-1 flex items-center justify-center p-6 text-zinc-300 text-center">
                    Select an institutional investment manager from the directory to inspect holdings and period-over-period portfolio activity.
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                    {/* Manager Profile Header (3 compact lines) */}
                    <div className="bg-[#0c0c0c] border-b border-[#333] px-3 py-2.5 shrink-0 space-y-1.5">
                      {/* Line 1: Manager identity & period selector */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-white font-extrabold text-sm truncate min-w-0">
                          {investorProfile.managerName}
                        </h3>

                        {managerPeriods.length > 0 && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <label htmlFor="inst-manager-period-select" className="text-zinc-400 font-bold uppercase text-xs">
                              MANAGER PERIOD
                            </label>
                            <TerminalSelect
                              id="inst-manager-period-select"
                              aria-label="Manager reporting period"
                              sizeVariant="sm"
                              title={selectedManagerPeriod || investorProfile.reportingPeriod}
                              value={selectedManagerPeriod || investorProfile.reportingPeriod}
                              onChange={(e) => setSelectedManagerPeriod(e.target.value)}
                            >
                              {managerPeriods.map((p) => (
                                <option key={p} value={p} title={p}>
                                  {formatQuarterLabel(p)}
                                </option>
                              ))}
                            </TerminalSelect>
                          </div>
                        )}
                      </div>

                      {/* Line 2: Manager metadata */}
                      <div className="text-xs text-zinc-300 flex flex-wrap items-center gap-2">
                        <span>CIK {investorProfile.managerCik}</span>
                        {investorProfile.location && (
                          <>
                            <span className="text-zinc-400">·</span>
                            <span>{investorProfile.location}</span>
                          </>
                        )}
                        {investorProfile.filingDate && (
                          <>
                            <span className="text-zinc-400">·</span>
                            {(() => {
                              const url = getSafeExternalUrl(investorProfile.sourceUrl);
                              if (!url) {
                                return <span>FILED {formatIsoDateShort(investorProfile.filingDate)}</span>;
                              }
                              return (
                                <a
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#3498db] hover:underline inline-flex items-center gap-1 font-bold"
                                  title="Open SEC filing index"
                                >
                                  <span>FILED {formatIsoDateShort(investorProfile.filingDate)}</span>
                                  <ExternalLink size={9} />
                                </a>
                              );
                            })()}
                          </>
                        )}
                      </div>

                      {/* Line 3: Inline financial statistics strip */}
                      <div className="text-xs flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums text-zinc-300">
                        <span>
                          <span className="text-zinc-400 font-bold uppercase mr-1">13F VALUE</span>
                          <span className="text-white font-extrabold">
                            {formatCompactUsd(investorProfile.totalValueUsd)}
                          </span>
                          {investorProfile.totalValueChangePct !== null && (
                            <span
                              className={`ml-1 font-bold ${
                                investorProfile.totalValueChangePct >= 0
                                  ? 'text-[#00ff00]'
                                  : 'text-[#ff4444]'
                              }`}
                            >
                              ({formatSignedPercent(investorProfile.totalValueChangePct, 1)})
                            </span>
                          )}
                        </span>
                        <span className="text-zinc-400">·</span>
                        <span>
                          <span className="text-zinc-400 font-bold uppercase mr-1">POSITIONS</span>
                          <span className="text-[#3498db] font-extrabold">
                            {investorProfile.positionsCount.toLocaleString()}
                          </span>
                          {investorProfile.priorPositionsCount !== null && (
                            <span className="text-zinc-400 ml-1">
                              (prev {investorProfile.priorPositionsCount.toLocaleString()})
                            </span>
                          )}
                        </span>
                      </div>
                    </div>

                    {/* Manager Holdings Toolbar */}
                    <div className="px-3 py-2 border-b border-[#3a3a3a] bg-[#070707] flex flex-wrap items-center justify-between gap-2 shrink-0 select-none">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider shrink-0">
                          HOLDINGS
                        </span>
                        <div className="flex items-center bg-black border border-[#333] focus-within:border-[#ff9900] rounded px-2 py-1 min-w-[160px] max-w-[220px]">
                          <Search size={11} className="text-zinc-300 mr-1.5 shrink-0" />
                          <input
                            type="text"
                            value={profileHoldingsFilter}
                            onChange={(e) => setProfileHoldingsFilter(e.target.value)}
                            placeholder="Search ticker or issuer..."
                            className="flex-1 bg-transparent text-xs text-zinc-100 outline-none font-mono min-w-0"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-1 text-xs tabular-nums">
                          {(
                            [
                              ['NEW', `+${investorProfile.newCount} NEW`, 'text-[#00ff00]'],
                              ['INCREASED', `▲${investorProfile.increasedCount} INC`, 'text-emerald-400'],
                              ['DECREASED', `▼${investorProfile.decreasedCount} DEC`, 'text-amber-400'],
                              ['EXITED', `✕${investorProfile.exitedCount} EXIT`, 'text-[#ff4444]'],
                            ] as const
                          ).map(([code, label, colorClass]) => {
                            const isActive = profileStatusFilter === code;
                            return (
                              <button
                                key={code}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() => setProfileStatusFilter(isActive ? 'ALL' : code)}
                                className={`px-2 py-0.5 rounded border font-bold uppercase cursor-pointer transition-colors ${
                                  isActive
                                    ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900]'
                                    : `bg-black border-[#3a3a3a] hover:border-zinc-500 ${colorClass}`
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <span className="text-xs text-zinc-400 font-bold uppercase tabular-nums ml-auto">
                        SHOWING{' '}
                        {filteredProfileHoldings.length === 0
                          ? '0'
                          : `${(profileStartIdx + 1).toLocaleString()}–${profileEndIdx.toLocaleString()}`}{' '}
                        OF {filteredProfileHoldings.length.toLocaleString()}
                        {investorProfile.holdingsTruncated ? ' · TOP 1,000 BY VALUE' : ''}
                      </span>
                    </div>

                    {/* Investor Holdings Table (5 columns, sortable) */}
                    <div
                      ref={profileTableScrollRef}
                      key={effectiveProfilePage}
                      className="flex-1 min-h-0 overflow-auto"
                    >
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-[#0d0d0d] border-b border-[#333] text-xs text-zinc-300 uppercase select-none z-10">
                          <tr>
                            {(
                              [
                                ['issuer', 'ISSUER', 'text-left'],
                                ['shares', 'SHARES', 'text-right'],
                                ['valueUsd', 'VALUE (USD)', 'text-right'],
                                ['portfolioPct', 'PORT %', 'text-right'],
                                ['change', 'CHANGE', 'text-right'],
                              ] as const
                            ).map(([colKey, label, alignClass]) => {
                              const isActive = profileSortBy === colKey;
                              const ariaSort = isActive
                                ? profileSortDir === 'asc'
                                  ? 'ascending'
                                  : 'descending'
                                : 'none';
                              return (
                                <th
                                  key={colKey}
                                  aria-sort={ariaSort}
                                  className={`py-2 px-2.5 font-bold ${alignClass}`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleProfileSort(colKey)}
                                    className={`inline-flex items-center gap-1 cursor-pointer hover:text-[#ff9900] transition-colors uppercase ${
                                      isActive ? 'text-[#ff9900]' : 'text-zinc-300'
                                    }`}
                                  >
                                    <span>{label}</span>
                                    {isActive && (
                                      <span className="text-xs">
                                        {profileSortDir === 'asc' ? '▲' : '▼'}
                                      </span>
                                    )}
                                  </button>
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1a1a1a] tabular-nums">
                          {paginatedProfileHoldings.map((row) => {
                            const genericEtfIssuers = new Set([
                              'ISHARES TR',
                              'SELECT SECTOR SPDR TR',
                              'SPDR SERIES TRUST',
                              'VANECK ETF TRUST',
                            ]);
                            const isGenericEtf = genericEtfIssuers.has(
                              (row.issuerName || '').trim().toUpperCase()
                            );
                            const primaryLabel = row.ticker
                              ? row.ticker
                              : isGenericEtf && row.titleOfClass
                              ? row.titleOfClass
                              : row.issuerName;
                            const secondaryLabel = row.ticker
                              ? isGenericEtf && row.titleOfClass
                                ? `${row.titleOfClass} · ${row.issuerName}`
                                : row.issuerName
                              : row.titleOfClass || '';
                            const rowTooltip = `CUSIP: ${row.cusip}${
                              row.titleOfClass ? ` · ${row.titleOfClass}` : ''
                            }`;

                            return (
                              <tr key={row.id} className="hover:bg-[#101010] transition-colors">
                                <td className="py-1.5 px-2.5 max-w-[260px]">
                                  <button
                                    type="button"
                                    title={rowTooltip}
                                    onClick={() =>
                                      openSecurityHoldingsFromTable({
                                        ticker: row.ticker,
                                        cusip: row.cusip,
                                        issuerName: row.issuerName,
                                      })
                                    }
                                    className="text-left text-zinc-100 hover:text-[#ff9900] font-bold truncate block max-w-full cursor-pointer"
                                  >
                                    {primaryLabel}
                                  </button>
                                  {secondaryLabel && (
                                    <span
                                      className="text-xs text-zinc-400 truncate block max-w-full"
                                      title={secondaryLabel}
                                    >
                                      {secondaryLabel}
                                    </span>
                                  )}
                                </td>
                                <td
                                  className="py-1.5 px-2.5 text-right text-zinc-100"
                                  title={
                                    row.previousShares !== null
                                      ? `prev ${row.previousShares.toLocaleString('en-US')}`
                                      : undefined
                                  }
                                >
                                  {row.shares.toLocaleString('en-US')}
                                </td>
                                <td className="py-1.5 px-2.5 text-right text-white font-bold">
                                  {formatCompactUsd(row.valueUsd)}
                                </td>
                                <td className="py-1.5 px-2.5 text-right text-zinc-300">
                                  {row.portfolioPct !== null ? `${row.portfolioPct.toFixed(2)}%` : '—'}
                                </td>
                                <td
                                  className={`py-1.5 px-2.5 text-right font-bold ${
                                    row.shareChange === null
                                      ? 'text-zinc-300'
                                      : row.shareChange > 0
                                      ? 'text-[#00ff00]'
                                      : row.shareChange < 0
                                      ? 'text-[#ff4444]'
                                      : 'text-zinc-300'
                                  }`}
                                >
                                  <span>{formatCompactShares(row.shareChange, true)}</span>
                                  {row.status === 'NEW' ? (
                                    <span className="ml-1.5 px-1 py-0.5 rounded bg-[#00ff00]/15 border border-[#00ff00]/40 text-[#00ff00] text-xs font-bold uppercase">
                                      NEW
                                    </span>
                                  ) : (
                                    row.percentChange !== null && (
                                      <span className="ml-1 text-xs">
                                        ({formatSignedPercent(row.percentChange)})
                                      </span>
                                    )
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Pagination Controls */}
                    <div className="border-t border-[#333] bg-[#0c0c0c] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 select-none tabular-nums">
                      <span className="text-zinc-300 font-bold uppercase">
                        SHOWING{' '}
                        {filteredProfileHoldings.length === 0
                          ? '0'
                          : `${(profileStartIdx + 1).toLocaleString()}–${profileEndIdx.toLocaleString()}`}{' '}
                        OF {filteredProfileHoldings.length.toLocaleString()}
                      </span>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label="Previous page"
                          disabled={effectiveProfilePage <= 1}
                          onClick={() => setProfilePage(Math.max(1, effectiveProfilePage - 1))}
                          className={`px-2 py-0.5 rounded border font-bold uppercase transition-colors ${
                            effectiveProfilePage <= 1
                              ? 'bg-black border-[#262626] text-zinc-600 cursor-not-allowed'
                              : 'bg-black border-[#3a3a3a] text-zinc-200 hover:border-[#ff9900] hover:text-[#ff9900] cursor-pointer'
                          }`}
                        >
                          ← Previous
                        </button>
                        <span className="text-zinc-300 font-bold uppercase" aria-live="polite">
                          PAGE {effectiveProfilePage} OF {profileTotalPages}
                        </span>
                        <button
                          type="button"
                          aria-label="Next page"
                          disabled={effectiveProfilePage >= profileTotalPages}
                          onClick={() =>
                            setProfilePage(Math.min(profileTotalPages, effectiveProfilePage + 1))
                          }
                          className={`px-2 py-0.5 rounded border font-bold uppercase transition-colors ${
                            effectiveProfilePage >= profileTotalPages
                              ? 'bg-black border-[#262626] text-zinc-600 cursor-not-allowed'
                              : 'bg-black border-[#3a3a3a] text-zinc-200 hover:border-[#ff9900] hover:text-[#ff9900] cursor-pointer'
                          }`}
                        >
                          Next →
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* SECTION D: POSITION CHANGES ACTIVITY FEED                      */}
          {/* ============================================================== */}
          {activeTab === 'CHANGES' && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {/* Position Changes Card */}
              <div className="flex-1 min-h-[260px] bg-black border border-[#333] rounded flex flex-col overflow-hidden">
                {/* Consolidated Toolbar */}
                <div className="bg-[#0c0c0c] border-b border-[#333] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 select-none">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider shrink-0">
                      POSITION CHANGES ({changesTotalRows.toLocaleString()})
                    </span>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        setChangesAppliedTicker(changesTickerInput.trim().toUpperCase());
                        setChangesPage(1);
                      }}
                      className="flex items-center bg-black border border-[#333] focus-within:border-[#ff9900] rounded overflow-hidden px-1.5 py-0.5 min-w-[140px] max-w-[190px]"
                    >
                      <Search size={11} className="text-zinc-300 mr-1 shrink-0" />
                      <input
                        type="text"
                        value={changesTickerInput}
                        onChange={(e) => setChangesTickerInput(e.target.value)}
                        placeholder={
                          changesAppliedTicker
                            ? changesAppliedTicker
                            : `COHORT · ${changesMeta?.managersAnalyzed ?? 0} MGRS`
                        }
                        aria-label="Scope by Ticker or CUSIP"
                        className="flex-1 bg-transparent text-xs text-zinc-100 outline-none font-mono min-w-0"
                      />
                      {changesAppliedTicker && (
                        <button
                          type="button"
                          aria-label="Clear ticker scope"
                          title="Clear ticker scope"
                          onClick={() => {
                            setChangesTickerInput('');
                            setChangesAppliedTicker('');
                            setChangesPage(1);
                          }}
                          className="px-1 text-zinc-400 hover:text-white cursor-pointer shrink-0"
                        >
                          ✕
                        </button>
                      )}
                    </form>

                    <div className="flex items-center bg-black border border-[#333] focus-within:border-[#3498db] rounded px-2 py-0.5 min-w-[170px] max-w-[230px]">
                      <Building2 size={11} className="text-zinc-300 mr-1.5 shrink-0" />
                      <input
                        type="text"
                        value={changesManagerInput}
                        onChange={(e) => {
                          setChangesManagerInput(e.target.value);
                          setChangesPage(1);
                        }}
                        placeholder="Filter by investor, issuer, or CIK..."
                        className="flex-1 bg-transparent text-xs text-zinc-200 outline-none font-mono min-w-0"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1 text-xs tabular-nums">
                      {(
                        [
                          ['NEW', `+${changesCounts.NEW.toLocaleString()} NEW`, 'text-[#00ff00]'],
                          ['INCREASED', `▲${changesCounts.INCREASED.toLocaleString()} INC`, 'text-emerald-400'],
                          ['DECREASED', `▼${changesCounts.DECREASED.toLocaleString()} DEC`, 'text-amber-400'],
                          ['EXITED', `✕${changesCounts.EXITED.toLocaleString()} EXIT`, 'text-[#ff4444]'],
                        ] as const
                      ).map(([cat, label, colorClass]) => {
                        const isActive = changesCategory === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => {
                              setChangesCategory(isActive ? 'ALL' : cat);
                              setChangesPage(1);
                            }}
                            className={`px-2 py-0.5 rounded border font-bold uppercase cursor-pointer transition-colors ${
                              isActive
                                ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900]'
                                : `bg-black border-[#3a3a3a] hover:border-zinc-500 ${colorClass}`
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {changesMeta && (
                    <span className="text-xs text-zinc-400 font-bold uppercase tabular-nums ml-auto">
                      {changesAppliedTicker
                        ? `SECURITY ${changesAppliedTicker}`
                        : `COHORT ${changesMeta.managersAnalyzed ?? 0} MGRS`}{' '}
                      · {changesMeta.previousPeriod || '—'} → {changesMeta.reportingPeriod || '—'}
                    </span>
                  )}
                </div>

                {changesLoading ? (
                  <div className="flex-1 flex flex-col items-center justify-center py-12 text-zinc-300 gap-2">
                    <RefreshCw size={18} className="animate-spin text-[#3498db]" />
                    <span>LOADING FORM 13F POSITION CHANGES...</span>
                  </div>
                ) : changesError ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-6 text-[#ff4444] text-center gap-2">
                    <AlertCircle size={18} />
                    <span>{changesError}</span>
                  </div>
                ) : changesRows.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center p-6 text-zinc-300 text-center">
                    No position changes matched the active category and filter criteria for this period.
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 overflow-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-[#0d0d0d] border-b border-[#333] text-xs text-zinc-300 uppercase select-none z-10">
                        <tr>
                          <th className="py-2 px-2.5 font-bold">SECURITY</th>
                          <th className="py-2 px-2.5 font-bold">INVESTOR</th>
                          <th className="py-2 px-2.5 font-bold text-right">SHARES</th>
                          <th className="py-2 px-2.5 font-bold text-right">CHANGE</th>
                          <th className="py-2 px-2.5 font-bold text-right">VALUE</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1a1a1a] tabular-nums">
                        {changesRows.map((row) => (
                          <tr key={row.id} className="hover:bg-[#101010] transition-colors">
                            <td className="py-2 px-2.5 max-w-[260px]">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {row.category === 'NEW' ? (
                                  <span
                                    aria-label="New position"
                                    className="w-3.5 inline-flex items-center justify-center shrink-0 font-bold text-[#00ff00]"
                                  >
                                    +
                                  </span>
                                ) : row.category === 'INCREASED' ? (
                                  <span
                                    aria-label="Increased position"
                                    className="w-3.5 inline-flex items-center justify-center shrink-0 font-bold text-emerald-400"
                                  >
                                    ▲
                                  </span>
                                ) : row.category === 'DECREASED' ? (
                                  <span
                                    aria-label="Decreased position"
                                    className="w-3.5 inline-flex items-center justify-center shrink-0 font-bold text-amber-400"
                                  >
                                    ▼
                                  </span>
                                ) : (
                                  <span
                                    aria-label="Exited position"
                                    className="w-3.5 inline-flex items-center justify-center shrink-0 font-bold text-[#ff4444]"
                                  >
                                    ✕
                                  </span>
                                )}
                                <button
                                  type="button"
                                  title={`CUSIP: ${row.cusip}`}
                                  onClick={() =>
                                    openSecurityHoldingsFromTable({
                                      ticker: row.ticker,
                                      cusip: row.cusip,
                                      issuerName: row.issuerName,
                                    })
                                  }
                                  className="text-left text-zinc-100 hover:text-[#ff9900] font-bold truncate block min-w-0 cursor-pointer"
                                >
                                  {row.ticker ? `${row.ticker} · ` : ''}
                                  {row.issuerName}
                                </button>
                              </div>
                            </td>
                            <td className="py-2 px-2.5 max-w-[220px]">
                              <button
                                type="button"
                                onClick={() => openInvestorProfileFromTable(row.managerCik)}
                                className="text-left text-zinc-200 hover:text-[#3498db] font-semibold truncate block max-w-full cursor-pointer"
                              >
                                {row.managerName}
                              </button>
                              <span className="text-xs text-zinc-400">CIK {row.managerCik}</span>
                            </td>
                            <td
                              className="py-2 px-2.5 text-right text-zinc-100 font-semibold"
                              title={`prev ${row.previousShares.toLocaleString('en-US')}`}
                            >
                              {row.currentShares.toLocaleString('en-US')}
                            </td>
                            <td
                              className={`py-2 px-2.5 text-right font-bold whitespace-nowrap ${
                                row.shareChange > 0 ? 'text-[#00ff00]' : 'text-[#ff4444]'
                              }`}
                            >
                              <span>{formatCompactShares(row.shareChange, true)}</span>
                              {row.category === 'NEW' ? null : row.category === 'EXITED' && row.percentChange === null ? (
                                <span className="ml-1 text-xs">(EXIT)</span>
                              ) : (
                                row.percentChange !== null && (
                                  <span className="ml-1 text-xs">
                                    ({formatSignedPercent(row.percentChange)})
                                  </span>
                                )
                              )}
                            </td>
                            <td className="py-2 px-2.5 text-right text-white font-bold whitespace-nowrap">
                              {formatCompactUsd(row.currentValueUsd || row.previousValueUsd)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {changesTotalRows > 50 && (
                  <div className="bg-[#0c0c0c] border-t border-[#3a3a3a] px-3 py-1.5 flex items-center justify-between text-xs text-zinc-300 shrink-0 select-none">
                    <span>
                      PAGE {changesPage} OF {changesTotalPages} ({changesTotalRows.toLocaleString()} EVENTS)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={changesPage <= 1}
                        onClick={() => setChangesPage((p) => Math.max(1, p - 1))}
                        className="px-2 py-0.5 rounded bg-black border border-[#333] hover:border-[#ff9900] disabled:opacity-40 cursor-pointer inline-flex items-center gap-0.5"
                      >
                        <ChevronLeft size={11} />
                        <span>PREV</span>
                      </button>
                      <button
                        type="button"
                        disabled={changesPage >= changesTotalPages}
                        onClick={() => setChangesPage((p) => Math.min(changesTotalPages, p + 1))}
                        className="px-2 py-0.5 rounded bg-black border border-[#333] hover:border-[#ff9900] disabled:opacity-40 cursor-pointer inline-flex items-center gap-0.5"
                      >
                        <span>NEXT</span>
                        <ChevronRight size={11} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* SECTION E: SECTOR ROTATION                                     */}
          {/* ============================================================== */}
          {activeTab === 'SECTOR_ROTATION' && (
            <SectorRotationPanel
              data={sectorData}
              loading={sectorLoading}
              error={sectorError}
              windowDays={sectorWindowDays}
              onWindowDaysChange={(days) => setSectorWindowDays(days)}
              selectedPeriod={sectorPeriod}
              onSelectedPeriodChange={setSectorPeriod}
              selectedSectorId={selectedSectorId}
              onSelectedSectorIdChange={setSelectedSectorId}
              onRefresh={() => void fetchSectorRotation(true)}
              onInspectSecurity={openSecurityHoldingsFromTable}
              onInspectInvestor={openInvestorProfileFromTable}
              onSelectEtfTicker={onSelectTicker}
            />
          )}

          {/* ============================================================== */}
          {/* SECTION F: CONGRESSIONAL TRADING                               */}
          {/* ============================================================== */}
          {activeTab === 'CONGRESS' && (
            <CongressionalTradingPanel
              ref={congressPanelRef}
              selectedTicker={selectedTicker}
              onSelectTicker={onSelectTicker}
              onStatusUpdate={handleCongressStatusUpdate}
              initialSearchQuery={initialPoliticianSearch}
              onSearchQueryChange={onPoliticianSearchChange}
              searchSubmissionSignal={
                congressSubmissionSignal
                  ? { id: congressSubmissionSignal.id, query: congressSubmissionSignal.politician }
                  : null
              }
            />
          )}
        </div>
      )}
    </div>
  );
}
