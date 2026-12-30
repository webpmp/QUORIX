import React, { useMemo, useState } from 'react';
import {
  calcBearCallVertical,
  calcBearPutVertical,
  calcBullCallVertical,
  calcBullPutVertical,
  calcCashSecuredPut,
  calcCoveredCall,
  CONTRACT_MULTIPLIER,
  type StrategyPayoffResult,
} from '../utils/optionsPayoff';
import { formatDash, type OptionContractRecord } from '../utils/optionsAnalytics';

type StrategyId =
  | 'covered_call'
  | 'cash_secured_put'
  | 'bull_call_vertical'
  | 'bear_put_vertical'
  | 'bear_call_vertical'
  | 'bull_put_vertical';

const STRATEGY_LABELS: Record<StrategyId, string> = {
  covered_call: 'Covered Call',
  cash_secured_put: 'Cash-Secured Put',
  bull_call_vertical: 'Bull Call Vertical',
  bear_put_vertical: 'Bear Put Vertical',
  bear_call_vertical: 'Bear Call Vertical',
  bull_put_vertical: 'Bull Put Vertical',
};

export function formatUsd(val: number): string {
  const abs = Math.abs(val).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return val < 0 ? `-$${abs}` : `$${abs}`;
}

export function validateStrategyInputs(
  strategy: StrategyId,
  stockPrice: number,
  strikeA: number,
  strikeB: number,
  premium: number,
  qty: number,
): { error: string | null; result: StrategyPayoffResult | null } {
  if (!Number.isFinite(qty) || qty < 1 || !Number.isInteger(qty)) {
    return { error: 'Contracts must be a positive whole number.', result: null };
  }
  if (!Number.isFinite(premium) || premium <= 0) {
    return { error: 'Premium / debit / credit must be greater than 0.', result: null };
  }
  if (!Number.isFinite(strikeA) || strikeA <= 0) {
    return { error: 'Strike price must be greater than 0.', result: null };
  }
  if (strategy === 'covered_call') {
    if (!Number.isFinite(stockPrice) || stockPrice <= 0) {
      return { error: 'Stock price must be greater than 0.', result: null };
    }
    if (premium >= stockPrice) {
      return { error: 'Premium cannot be greater than or equal to stock price.', result: null };
    }
    return { error: null, result: calcCoveredCall(stockPrice, strikeA, premium) };
  }
  if (strategy === 'cash_secured_put') {
    if (premium >= strikeA) {
      return { error: 'Premium cannot be greater than or equal to strike price.', result: null };
    }
    return { error: null, result: calcCashSecuredPut(strikeA, premium) };
  }
  if (!Number.isFinite(strikeB) || strikeB <= 0) {
    return { error: 'Second strike must be greater than 0.', result: null };
  }
  if (strategy === 'bull_call_vertical') {
    if (strikeB <= strikeA) return { error: 'Short call strike must be greater than long call strike.', result: null };
    if (premium >= strikeB - strikeA) return { error: 'Debit must be less than spread width.', result: null };
    return { error: null, result: calcBullCallVertical(strikeA, strikeB, premium) };
  }
  if (strategy === 'bear_put_vertical') {
    if (strikeB >= strikeA) return { error: 'Short put strike must be less than long put strike.', result: null };
    if (premium >= strikeA - strikeB) return { error: 'Debit must be less than spread width.', result: null };
    return { error: null, result: calcBearPutVertical(strikeA, strikeB, premium) };
  }
  if (strategy === 'bear_call_vertical') {
    if (strikeB <= strikeA) return { error: 'Long call strike must be greater than short call strike.', result: null };
    if (premium >= strikeB - strikeA) return { error: 'Credit must be less than spread width.', result: null };
    return { error: null, result: calcBearCallVertical(strikeA, strikeB, premium) };
  }
  if (strikeB >= strikeA) return { error: 'Long put strike must be less than short put strike.', result: null };
  if (premium >= strikeA - strikeB) return { error: 'Credit must be less than spread width.', result: null };
  return { error: null, result: calcBullPutVertical(strikeA, strikeB, premium) };
}

interface OptionsStrategyCalcTabProps {
  spot: number | null;
  contracts: OptionContractRecord[];
  expiryDate: string | null;
}

function nearestContract(
  list: OptionContractRecord[],
  type: 'call' | 'put',
  targetStrike: number,
): OptionContractRecord | null {
  const candidates = list.filter((c) => c.type === type && c.quote_usable && c.mid !== null);
  if (!candidates.length) return null;
  return candidates.reduce((best, cur) =>
    Math.abs(cur.strike - targetStrike) < Math.abs(best.strike - targetStrike) ? cur : best,
  );
}

function payoffAtPrice(
  strategy: StrategyId,
  price: number,
  stockPrice: number,
  strikeA: number,
  strikeB: number,
  premium: number,
  qty: number,
): number {
  const mult = CONTRACT_MULTIPLIER * qty;
  switch (strategy) {
    case 'covered_call':
      return ((price - stockPrice) + premium - Math.max(0, price - strikeA)) * mult;
    case 'cash_secured_put':
      return (premium - Math.max(0, strikeA - price)) * mult;
    case 'bull_call_vertical':
      return (Math.max(0, price - strikeA) - Math.max(0, price - strikeB) - premium) * mult;
    case 'bear_put_vertical':
      return (Math.max(0, strikeA - price) - Math.max(0, strikeB - price) - premium) * mult;
    case 'bear_call_vertical':
      return (premium - Math.max(0, price - strikeA) + Math.max(0, price - strikeB)) * mult;
    case 'bull_put_vertical':
      return (premium - Math.max(0, strikeA - price) + Math.max(0, strikeB - price)) * mult;
  }
}

export default function OptionsStrategyCalcTab({
  spot,
  contracts,
  expiryDate,
}: OptionsStrategyCalcTabProps) {
  const baseSpot = spot && spot > 0 ? spot : 100;
  const atmCall = useMemo(() => nearestContract(contracts, 'call', baseSpot), [contracts, baseSpot]);
  const atmPut = useMemo(() => nearestContract(contracts, 'put', baseSpot), [contracts, baseSpot]);
  const otmCall = useMemo(() => nearestContract(contracts, 'call', baseSpot * 1.05), [contracts, baseSpot]);
  const otmPut = useMemo(() => nearestContract(contracts, 'put', baseSpot * 0.95), [contracts, baseSpot]);

  const [strategy, setStrategy] = useState<StrategyId>('covered_call');
  const [stockInput, setStockInput] = useState(() => baseSpot.toFixed(2));
  const [strikeAInput, setStrikeAInput] = useState(() => (otmCall?.strike ?? Math.round(baseSpot * 1.05)).toString());
  const [strikeBInput, setStrikeBInput] = useState(() => (Math.round(baseSpot * 1.1)).toString());
  const [premiumInput, setPremiumInput] = useState(() => (otmCall?.mid ?? 2).toFixed(2));
  const [premiumTouched, setPremiumTouched] = useState(false);
  const [qtyInput, setQtyInput] = useState('1');

  const prefill = (next: StrategyId) => {
    setStrategy(next);
    setPremiumTouched(false);
    setStockInput(baseSpot.toFixed(2));
    if (next === 'covered_call') {
      setStrikeAInput((otmCall?.strike ?? Math.round(baseSpot * 1.05)).toString());
      setPremiumInput((otmCall?.mid ?? 2).toFixed(2));
    } else if (next === 'cash_secured_put') {
      setStrikeAInput((otmPut?.strike ?? Math.round(baseSpot * 0.95)).toString());
      setPremiumInput((otmPut?.mid ?? 2).toFixed(2));
    } else if (next === 'bull_call_vertical') {
      const k1 = atmCall?.strike ?? Math.round(baseSpot);
      const k2 = otmCall && otmCall.strike > k1 ? otmCall.strike : k1 + 5;
      const d = atmCall?.mid && otmCall?.mid && atmCall.mid > otmCall.mid ? atmCall.mid - otmCall.mid : 2;
      setStrikeAInput(k1.toString());
      setStrikeBInput(k2.toString());
      setPremiumInput(d.toFixed(2));
    } else if (next === 'bear_put_vertical') {
      const k1 = atmPut?.strike ?? Math.round(baseSpot);
      const k2 = otmPut && otmPut.strike < k1 ? otmPut.strike : Math.max(1, k1 - 5);
      const d = atmPut?.mid && otmPut?.mid && atmPut.mid > otmPut.mid ? atmPut.mid - otmPut.mid : 2;
      setStrikeAInput(k1.toString());
      setStrikeBInput(k2.toString());
      setPremiumInput(d.toFixed(2));
    } else if (next === 'bear_call_vertical') {
      const k1 = atmCall?.strike ?? Math.round(baseSpot);
      const k2 = otmCall && otmCall.strike > k1 ? otmCall.strike : k1 + 5;
      setStrikeAInput(k1.toString());
      setStrikeBInput(k2.toString());
      setPremiumInput('1.50');
    } else if (next === 'bull_put_vertical') {
      const k1 = atmPut?.strike ?? Math.round(baseSpot);
      const k2 = otmPut && otmPut.strike < k1 ? otmPut.strike : Math.max(1, k1 - 5);
      setStrikeAInput(k1.toString());
      setStrikeBInput(k2.toString());
      setPremiumInput('1.50');
    }
  };

  const stockPrice = Number(stockInput);
  const strikeA = Number(strikeAInput);
  const strikeB = Number(strikeBInput);
  const premium = Number(premiumInput);
  const qty = Number(qtyInput);

  const isVertical =
    strategy === 'bull_call_vertical' ||
    strategy === 'bear_put_vertical' ||
    strategy === 'bear_call_vertical' ||
    strategy === 'bull_put_vertical';

  const { error, result } = useMemo(
    () => validateStrategyInputs(strategy, stockPrice, strikeA, strikeB, premium, qty),
    [strategy, stockPrice, strikeA, strikeB, premium, qty],
  );

  const chartSvg = useMemo(() => {
    if (!result) return null;
    const center = isVertical ? 0.5 * (strikeA + strikeB) : strikeA;
    const lo = Math.max(0, center * 0.8);
    const hi = center * 1.2;
    const steps = 60;
    const pts: Array<{ p: number; pl: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const p = lo + ((hi - lo) * i) / steps;
      pts.push({ p, pl: payoffAtPrice(strategy, p, stockPrice, strikeA, strikeB, premium, qty) });
    }
    const minY = Math.min(0, ...pts.map((d) => d.pl));
    const maxY = Math.max(0, ...pts.map((d) => d.pl));
    const spanY = Math.max(100, maxY - minY);
    const w = 680;
    const h = 230;
    const padL = 68;
    const padR = 24;
    const padT = 18;
    const padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const xOf = (p: number) => padL + ((p - lo) / Math.max(1e-6, hi - lo)) * plotW;
    const yOf = (y: number) => padT + plotH - ((y - minY) / spanY) * plotH;
    const zeroY = yOf(0);
    const poly = pts.map((d) => `${xOf(d.p)},${yOf(d.pl)}`).join(' ');
    const beX = result.breakeven >= lo && result.breakeven <= hi ? xOf(result.breakeven) : null;

    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-56 block font-mono">
        <line x1={padL} y1={zeroY} x2={w - padR} y2={zeroY} stroke="#52525b" strokeWidth="1" strokeDasharray="3 3" />
        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#3a3a3a" strokeWidth="1" />
        <text x={padL - 8} y={padT + 8} fontSize="11" fill="#22c55e" textAnchor="end">{formatUsd(Math.round(maxY))}</text>
        <text x={padL - 8} y={zeroY + 4} fontSize="11" fill="#a1a1aa" textAnchor="end">$0</text>
        <text x={padL - 8} y={padT + plotH} fontSize="11" fill="#ef4444" textAnchor="end">{formatUsd(Math.round(minY))}</text>
        <polyline fill="none" stroke="#ff9900" strokeWidth="2.2" points={poly} />
        {beX !== null && (() => {
          const isFalling = strategy === 'bear_put_vertical' || strategy === 'bear_call_vertical';
          const estLabelW = 76;
          let labelX = isFalling ? beX + 8 : beX - 8;
          let labelY = zeroY - 8;
          let anchor: 'start' | 'end' = isFalling ? 'start' : 'end';
          if (isFalling && beX + 8 + estLabelW > w - padR) {
            labelX = beX - 8;
            labelY = zeroY + 14;
            anchor = 'end';
          } else if (!isFalling && beX - 8 - estLabelW < padL) {
            labelX = beX + 8;
            labelY = zeroY + 14;
            anchor = 'start';
          }
          return (
            <g>
              <circle cx={beX} cy={zeroY} r="4" fill="#38bdf8" />
              <text x={labelX} y={labelY} fontSize="11" fill="#38bdf8" textAnchor={anchor}>
                BE ${formatDash(result.breakeven, 2)}
              </text>
            </g>
          );
        })()}
        <text x={padL} y={h - 10} fontSize="11" fill="#9ca3af" textAnchor="start">${lo.toFixed(0)}</text>
        <text x={padL + plotW / 2} y={h - 10} fontSize="11" fill="#9ca3af" textAnchor="middle">Price at Expiration</text>
        <text x={w - padR} y={h - 10} fontSize="11" fill="#9ca3af" textAnchor="end">${hi.toFixed(0)}</text>
      </svg>
    );
  }, [result, isVertical, strategy, stockPrice, strikeA, strikeB, premium, qty]);

  const strikeALabel =
    strategy === 'covered_call'
      ? 'Short Call Strike'
      : strategy === 'cash_secured_put'
        ? 'Short Put Strike'
        : strategy === 'bull_call_vertical'
          ? 'Long Call Strike'
          : strategy === 'bear_put_vertical'
            ? 'Long Put Strike'
            : strategy === 'bear_call_vertical'
              ? 'Short Call Strike'
              : 'Short Put Strike';

  const strikeBLabel =
    strategy === 'bull_call_vertical'
      ? 'Short Call Strike'
      : strategy === 'bear_put_vertical'
        ? 'Short Put Strike'
        : strategy === 'bear_call_vertical'
          ? 'Long Call Strike'
          : 'Long Put Strike';

  const premiumLabel =
    strategy === 'bull_call_vertical' || strategy === 'bear_put_vertical'
      ? 'Net Debit ($/share)'
      : strategy === 'bear_call_vertical' || strategy === 'bull_put_vertical'
        ? 'Net Credit ($/share)'
        : 'Premium ($/share)';

  return (
    <div className="space-y-3 text-xs font-mono">
      <div className="flex flex-wrap items-center gap-1.5">
        {(Object.keys(STRATEGY_LABELS) as StrategyId[]).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => prefill(id)}
            className={`px-2.5 py-1 rounded border text-xs font-bold uppercase tracking-wider cursor-pointer ${
              strategy === id
                ? 'border-[#ff9900] bg-amber-950/30 text-[#ff9900]'
                : 'border-[#3a3a3a] bg-black text-zinc-300 hover:border-[#ff9900]'
            }`}
          >
            {STRATEGY_LABELS[id]}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 border border-[#2a2a2a] bg-[#080808] rounded p-3">
        {strategy === 'covered_call' && (
          <label className="flex flex-col gap-1">
            <span className="text-zinc-400 uppercase">Stock Price</span>
            <input type="number" step="0.01" value={stockInput} onChange={(e) => setStockInput(e.target.value)} className="bg-black border border-[#3a3a3a] rounded px-2 py-1 text-zinc-100" />
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-zinc-400 uppercase">{strikeALabel}</span>
          <input
            type="number"
            step="0.5"
            value={strikeAInput}
            onChange={(e) => {
              const val = e.target.value;
              setStrikeAInput(val);
              if (!premiumTouched) {
                const k = Number(val);
                const optType = strategy === 'cash_secured_put' || strategy === 'bear_put_vertical' || strategy === 'bull_put_vertical' ? 'put' : 'call';
                const match = Number.isFinite(k) && k > 0 ? nearestContract(contracts, optType, k) : null;
                if (match && match.mid !== null) setPremiumInput(match.mid.toFixed(2));
              }
            }}
            className="bg-black border border-[#3a3a3a] rounded px-2 py-1 text-zinc-100"
          />
        </label>
        {isVertical && (
          <label className="flex flex-col gap-1">
            <span className="text-zinc-400 uppercase">{strikeBLabel}</span>
            <input type="number" step="0.5" value={strikeBInput} onChange={(e) => setStrikeBInput(e.target.value)} className="bg-black border border-[#3a3a3a] rounded px-2 py-1 text-zinc-100" />
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-zinc-400 uppercase">{premiumLabel}</span>
          <input
            type="number"
            step="0.05"
            value={premiumInput}
            onChange={(e) => {
              setPremiumTouched(true);
              setPremiumInput(e.target.value);
            }}
            className="bg-black border border-[#3a3a3a] rounded px-2 py-1 text-zinc-100"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-zinc-400 uppercase">Contracts</span>
          <input type="number" min="1" step="1" value={qtyInput} onChange={(e) => setQtyInput(e.target.value)} className="bg-black border border-[#3a3a3a] rounded px-2 py-1 text-zinc-100" />
        </label>
      </div>

      {error && (
        <div className="border border-red-900/70 bg-red-950/20 rounded px-3 py-2 text-red-400">
          {error}
        </div>
      )}

      {result && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="border border-[#2a2a2a] bg-[#080808] rounded px-3 py-2">
              <div className="text-zinc-400 uppercase">Breakeven</div>
              <div className="text-sm font-bold text-sky-400 tabular-nums">${formatDash(result.breakeven, 2)}</div>
            </div>
            <div className="border border-[#2a2a2a] bg-[#080808] rounded px-3 py-2">
              <div className="text-zinc-400 uppercase">Max Gain ({qty} × 100)</div>
              <div className="text-sm font-bold text-green-400 tabular-nums">
                {formatUsd(result.maxGain * qty)}
              </div>
              {qty > 1 && <div className="text-zinc-400">{formatUsd(result.maxGain)} / contract</div>}
            </div>
            <div className="border border-[#2a2a2a] bg-[#080808] rounded px-3 py-2">
              <div className="text-zinc-400 uppercase">Max Loss ({qty} × 100)</div>
              <div className="text-sm font-bold text-red-400 tabular-nums">
                {formatUsd(result.maxLoss * qty)}
              </div>
              {qty > 1 && <div className="text-zinc-400">{formatUsd(result.maxLoss)} / contract</div>}
            </div>
          </div>

          <div className="border border-[#2a2a2a] bg-[#080808] rounded p-3">
            <div className="flex items-center justify-between text-zinc-400 uppercase mb-1">
              <span>Payoff at Expiration {expiryDate ? `(${expiryDate})` : ''}</span>
              <span>Excludes fees & early assignment</span>
            </div>
            {chartSvg}
          </div>
        </>
      )}
    </div>
  );
}
