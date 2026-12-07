import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';

export interface AddHoldingButtonProps {
  variant: 'primary' | 'ghost';
  onClick: (triggerEl: HTMLButtonElement | null) => void;
}

export const AddHoldingButton: React.FC<AddHoldingButtonProps> = ({ variant, onClick }) => {
  const btnRef = useRef<HTMLButtonElement | null>(null);

  if (variant === 'primary') {
    return (
      <button
        ref={btnRef}
        aria-label="Add holding"
        type="button"
        onClick={() => onClick(btnRef.current)}
        className="min-h-7 px-2.5 py-1 rounded bg-[#ff9900] hover:bg-amber-500 text-black font-extrabold text-xs uppercase inline-flex items-center justify-center gap-1.5 leading-none transition-colors cursor-pointer"
      >
        <Plus size={11} />
        <span>ADD HOLDING</span>
      </button>
    );
  }

  return (
    <button
      ref={btnRef}
      type="button"
      aria-label="Add holding"
      onClick={() => onClick(btnRef.current)}
      className="w-full py-1.5 rounded bg-transparent border border-[#3a3a3a] text-zinc-300 hover:border-[#ff9900] hover:text-[#ff9900] focus:outline-none focus:ring-1 focus:ring-[#ff9900] font-mono text-xs font-bold uppercase inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
    >
      <Plus size={11} />
      <span>ADD HOLDING</span>
    </button>
  );
};

export type InlineHoldingPanelMode = 'add' | 'edit' | 'cash';

export interface InlineHoldingPanelProps {
  isOpen: boolean;
  mode: InlineHoldingPanelMode;
  initialTicker?: string;
  initialShares?: string;
  initialCostBasis?: string;
  initialCashBalance?: string;
  existingTickers: string[];
  stocks: Record<string, { ticker?: string; price: number }> | Array<{ ticker: string; price: number }>;
  totalPortfolioValue: number;
  onVerifySymbol?: (symbol: string) => Promise<void>;
  onSaveHolding: (input: {
    ticker: string;
    shares: number;
    avgCostBasis: number | null;
  }) => void;
  onSaveCash: (cashBalance: number) => void;
  onSwitchToEdit: (ticker: string) => void;
  onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const TICKER_REGEX = /^[A-Z0-9.-]+$/;

export const InlineHoldingPanel: React.FC<InlineHoldingPanelProps> = ({
  isOpen,
  mode,
  initialTicker = '',
  initialShares = '',
  initialCostBasis = '',
  initialCashBalance = '',
  existingTickers,
  stocks,
  totalPortfolioValue,
  onVerifySymbol,
  onSaveHolding,
  onSaveCash,
  onSwitchToEdit,
  onClose,
  onDirtyChange,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  const [ticker, setTicker] = useState(initialTicker);
  const [shares, setShares] = useState(initialShares);
  const [costBasis, setCostBasis] = useState(initialCostBasis);
  const [cashBalance, setCashBalance] = useState(initialCashBalance);
  const [touched, setTouched] = useState<{
    ticker?: boolean;
    shares?: boolean;
    costBasis?: boolean;
    cashBalance?: boolean;
  }>({});
  const [lookupStatus, setLookupStatus] = useState<'idle' | 'checking' | 'found' | 'missing'>('idle');
  const [visible, setVisible] = useState(false);

  // Sync drafts when mode or initial values change while open
  useEffect(() => {
    setTicker(initialTicker.toUpperCase());
    setShares(initialShares);
    setCostBasis(initialCostBasis);
    setCashBalance(initialCashBalance);
    setTouched({});
    setLookupStatus('idle');
  }, [mode, initialTicker, initialShares, initialCostBasis, initialCashBalance, isOpen]);

  // Animate open/close (150ms) and scroll into view + focus first field
  useEffect(() => {
    if (!isOpen) {
      setVisible(false);
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      setVisible(true);
      panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      firstInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, mode, initialTicker]);

  // Track dirty state
  const isDirty = useMemo(() => {
    if (!isOpen) return false;
    if (mode === 'cash') {
      return cashBalance !== initialCashBalance;
    }
    return (
      ticker.trim().toUpperCase() !== initialTicker.trim().toUpperCase() ||
      shares !== initialShares ||
      costBasis !== initialCostBasis
    );
  }, [isOpen, mode, ticker, shares, costBasis, cashBalance, initialTicker, initialShares, initialCostBasis, initialCashBalance]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const normalizedTicker = ticker.trim().toUpperCase();
  const isDuplicate =
    mode === 'add' &&
    normalizedTicker.length > 0 &&
    existingTickers.includes(normalizedTicker);

  // Check market data availability for ticker
  const matchedStock = useMemo(() => {
    if (!normalizedTicker || !stocks) return undefined;
    if (Array.isArray(stocks)) {
      return stocks.find((s) => s.ticker.toUpperCase() === normalizedTicker);
    }
    return stocks[normalizedTicker];
  }, [stocks, normalizedTicker]);

  useEffect(() => {
    if (!isOpen || mode !== 'add') {
      setLookupStatus('idle');
      return;
    }
    if (!normalizedTicker || !TICKER_REGEX.test(normalizedTicker) || isDuplicate) {
      setLookupStatus('idle');
      return;
    }
    if (matchedStock && Number.isFinite(matchedStock.price) && matchedStock.price > 0) {
      setLookupStatus('found');
      return;
    }
    if (!onVerifySymbol) {
      setLookupStatus('idle');
      return;
    }

    let cancelled = false;
    setLookupStatus('checking');
    const timer = window.setTimeout(async () => {
      try {
        await onVerifySymbol(normalizedTicker);
        if (!cancelled) {
          setLookupStatus('missing');
        }
      } catch {
        if (!cancelled) {
          setLookupStatus('missing');
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, mode, normalizedTicker, isDuplicate, matchedStock, onVerifySymbol]);

  // If matchedStock arrives after verify, mark found
  useEffect(() => {
    if (matchedStock && Number.isFinite(matchedStock.price) && matchedStock.price > 0) {
      setLookupStatus('found');
    }
  }, [matchedStock]);

  // Validation
  const tickerError = useMemo(() => {
    if (mode === 'cash') return '';
    if (!normalizedTicker) return touched.ticker ? 'Ticker is required.' : '';
    if (!TICKER_REGEX.test(normalizedTicker)) {
      return 'Letters, digits, dot, or dash only.';
    }
    return '';
  }, [mode, normalizedTicker, touched.ticker]);

  const sharesNum = Number(shares);
  const sharesError = useMemo(() => {
    if (mode === 'cash') return '';
    if (shares === '' && !touched.shares) return '';
    if (!Number.isFinite(sharesNum) || sharesNum <= 0) {
      return 'Shares must be greater than 0.';
    }
    return '';
  }, [mode, shares, sharesNum, touched.shares]);

  const costNum = costBasis.trim() === '' ? null : Number(costBasis);
  const costError = useMemo(() => {
    if (mode === 'cash') return '';
    if (costBasis.trim() === '') return '';
    if (costNum === null || !Number.isFinite(costNum) || costNum < 0) {
      return 'Cost basis must be 0 or greater.';
    }
    return '';
  }, [mode, costBasis, costNum]);

  const cashNum = Number(cashBalance);
  const cashError = useMemo(() => {
    if (mode !== 'cash') return '';
    if (cashBalance.trim() === '' && !touched.cashBalance) return '';
    if (cashBalance.trim() === '' || !Number.isFinite(cashNum) || cashNum < 0) {
      return 'Cash balance must be 0 or greater.';
    }
    return '';
  }, [mode, cashBalance, cashNum, touched.cashBalance]);

  const isValid = useMemo(() => {
    if (mode === 'cash') {
      return cashBalance.trim() !== '' && Number.isFinite(cashNum) && cashNum >= 0;
    }
    return (
      normalizedTicker.length > 0 &&
      TICKER_REGEX.test(normalizedTicker) &&
      !isDuplicate &&
      lookupStatus !== 'missing' &&
      shares.trim() !== '' &&
      Number.isFinite(sharesNum) &&
      sharesNum > 0 &&
      (costBasis.trim() === '' || (costNum !== null && Number.isFinite(costNum) && costNum >= 0))
    );
  }, [mode, cashBalance, cashNum, normalizedTicker, isDuplicate, lookupStatus, shares, sharesNum, costBasis, costNum]);

  // Live preview when valid
  const previewText = useMemo(() => {
    if (mode === 'cash' || !isValid) return null;
    const price = matchedStock?.price && matchedStock.price > 0 ? matchedStock.price : costNum ?? 0;
    if (!Number.isFinite(price) || price <= 0) return null;
    const posValue = sharesNum * price;
    const denom = totalPortfolioValue > 0 ? totalPortfolioValue + posValue : posValue;
    const weightPct = denom > 0 ? (posValue / denom) * 100 : 0;
    return `Position value ≈ $${posValue.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} · Weight ≈ ${weightPct.toFixed(1)}%`;
  }, [mode, isValid, matchedStock, costNum, sharesNum, totalPortfolioValue]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isValid) return;
    if (mode === 'cash') {
      onSaveCash(cashNum);
      return;
    }
    onSaveHolding({
      ticker: normalizedTicker,
      shares: sharesNum,
      avgCostBasis: costNum,
    });
  };

  if (!isOpen) return null;

  const title =
    mode === 'cash'
      ? 'EDIT CASH'
      : mode === 'edit'
      ? `EDIT ${normalizedTicker || initialTicker}`
      : 'ADD HOLDING';

  const inputClass =
    'w-full bg-[#080808] border border-[#333] rounded px-2 py-1.5 text-xs text-zinc-100 font-mono tabular-nums outline-none focus:border-[#ff9900] placeholder:text-zinc-600';
  const labelClass = 'block text-xs text-zinc-300 uppercase mb-1 font-bold';

  return (
    <div
      ref={panelRef}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
      className={`bg-black border border-[#ff9900]/40 rounded p-3 space-y-3 transition-all duration-150 motion-reduce:transition-none ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'
      }`}
    >
      {/* Panel header */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
          {title}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="p-1 rounded border border-[#3a3a3a] text-zinc-300 hover:text-[#ff4444] hover:border-[#ff4444] transition-colors cursor-pointer"
        >
          <X size={12} />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2.5">
        {mode === 'cash' ? (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
            <div className="md:col-span-3">
              <label className={labelClass} htmlFor="prm-inline-cash">
                CASH BALANCE
              </label>
              <input
                ref={firstInputRef}
                id="prm-inline-cash"
                type="number"
                step="0.01"
                min="0"
                value={cashBalance}
                onChange={(e) => {
                  setCashBalance(e.target.value);
                  setTouched((prev) => ({ ...prev, cashBalance: true }));
                }}
                placeholder="$0.00"
                className={inputClass}
              />
              {cashError && <div className="text-[11px] text-[#ff4444] mt-1">{cashError}</div>}
            </div>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                disabled={!isValid}
                className="min-h-7 px-3 py-1 rounded bg-[#ff9900] hover:bg-amber-500 disabled:opacity-40 text-black font-extrabold text-xs uppercase inline-flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                SAVE CHANGES
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-7 px-3 py-1 rounded bg-black border border-[#3a3a3a] text-zinc-300 hover:border-[#ff9900] hover:text-[#ff9900] font-bold text-xs uppercase inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                CANCEL
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            {/* 1. TICKER */}
            <div>
              <label className={labelClass} htmlFor="prm-inline-ticker">
                TICKER
              </label>
              <input
                ref={firstInputRef}
                id="prm-inline-ticker"
                type="text"
                maxLength={10}
                autoFocus
                readOnly={mode === 'edit'}
                value={ticker}
                onChange={(e) => {
                  setTicker(e.target.value.toUpperCase());
                  setTouched((prev) => ({ ...prev, ticker: true }));
                }}
                placeholder="e.g. AVGO"
                className={`${inputClass} ${mode === 'edit' ? 'opacity-70 cursor-not-allowed' : ''}`}
              />
              {tickerError && <div className="text-[11px] text-[#ff4444] mt-1">{tickerError}</div>}
              {isDuplicate && (
                <div className="text-[11px] text-[#ff4444] mt-1 flex flex-wrap items-center gap-1.5">
                  <span>{normalizedTicker} is already in this portfolio. Edit it instead.</span>
                  <button
                    type="button"
                    onClick={() => onSwitchToEdit(normalizedTicker)}
                    className="text-[#ff9900] hover:underline font-bold uppercase cursor-pointer"
                  >
                    EDIT {normalizedTicker}
                  </button>
                </div>
              )}
              {!tickerError && !isDuplicate && lookupStatus === 'missing' && (
                <div className="text-[11px] text-zinc-400 mt-1">
                  No market data found for {normalizedTicker}. Check the symbol.
                </div>
              )}
            </div>

            {/* 2. SHARES */}
            <div>
              <label className={labelClass} htmlFor="prm-inline-shares">
                SHARES
              </label>
              <input
                id="prm-inline-shares"
                type="number"
                step="any"
                min="0"
                value={shares}
                onChange={(e) => {
                  setShares(e.target.value);
                  setTouched((prev) => ({ ...prev, shares: true }));
                }}
                placeholder="0"
                className={inputClass}
              />
              {sharesError && <div className="text-[11px] text-[#ff4444] mt-1">{sharesError}</div>}
            </div>

            {/* 3. COST BASIS / SHARE */}
            <div>
              <label className={labelClass} htmlFor="prm-inline-cost">
                COST BASIS / SHARE
              </label>
              <input
                id="prm-inline-cost"
                type="number"
                step="0.01"
                min="0"
                value={costBasis}
                onChange={(e) => {
                  setCostBasis(e.target.value);
                  setTouched((prev) => ({ ...prev, costBasis: true }));
                }}
                placeholder="$0.00"
                className={inputClass}
              />
              {costError && <div className="text-[11px] text-[#ff4444] mt-1">{costError}</div>}
            </div>

            {/* 4. Action cell */}
            <div className="col-span-2 md:col-span-1 flex items-end gap-2">
              <button
                type="submit"
                disabled={!isValid}
                className="min-h-7 px-3 py-1 rounded bg-[#ff9900] hover:bg-amber-500 disabled:opacity-40 text-black font-extrabold text-xs uppercase inline-flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {mode === 'edit' ? 'SAVE CHANGES' : 'SAVE'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-7 px-3 py-1 rounded bg-black border border-[#3a3a3a] text-zinc-300 hover:border-[#ff9900] hover:text-[#ff9900] font-bold text-xs uppercase inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                CANCEL
              </button>
            </div>
          </div>
        )}

        {previewText && (
          <div className="text-xs text-zinc-300 tabular-nums">{previewText}</div>
        )}
      </form>
    </div>
  );
};
