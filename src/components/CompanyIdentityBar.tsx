import React from 'react';
import CompanyLogo, { isCompanyEquitySymbol } from './CompanyLogo';

export interface CompanyIdentityBarProps {
  symbol: string;
  name?: string | null;
  exchange?: string | null;
  subtitle?: string | null;
  logoSize?: number;
  className?: string;
}

/**
 * Shared Company Identity Bar displaying 32px corporate logo, ticker in orange,
 * company name in white, and exchange in muted text.
 * Reused identically across GRAPH PRICE and DES SECURITY ANALYTICS.
 */
export const CompanyIdentityBar: React.FC<CompanyIdentityBarProps> = ({
  symbol,
  name,
  exchange,
  subtitle,
  logoSize = 32,
  className = '',
}) => {
  return (
    <div className={`flex items-center gap-2 min-w-0 ${className}`}>
      {isCompanyEquitySymbol(symbol) && (
        <div
          className="shrink-0 flex items-center justify-center"
          style={{ width: logoSize, height: logoSize, minWidth: logoSize, minHeight: logoSize }}
        >
          <CompanyLogo symbol={symbol} size={logoSize} />
        </div>
      )}
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-extrabold uppercase tracking-wider leading-tight min-w-0">
          <span className="text-[#ff9900]">{symbol}</span>
          {name && name !== symbol && (
            <>
              <span className="text-zinc-300 font-normal">|</span>
              <span className="text-white truncate max-w-[260px] sm:max-w-none">{name}</span>
            </>
          )}
          {exchange && (
            <>
              <span className="text-zinc-300 font-normal">|</span>
              <span className="text-zinc-300 text-xs sm:text-xs font-bold">{exchange}</span>
            </>
          )}
        </div>
        {subtitle && (
          <div className="text-xs text-zinc-400 font-normal tracking-normal truncate mt-0.5">
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
};

export default CompanyIdentityBar;
