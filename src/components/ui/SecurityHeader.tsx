import React from 'react';
import CompanyLogo, { isCompanyEquitySymbol } from '../CompanyLogo';

export interface SecurityHeaderProps {
  symbol: string;
  name?: string | null;
  logoSize?: number;
  subtitle?: string | null;
  rightSlot?: React.ReactNode;
  className?: string;
}

/**
 * Shared canonical `LOGO | TICKER | COMPANY NAME` header.
 * - Non-clickable crisp white ticker (`text-white font-extrabold tracking-widest`)
 * - Muted `|` divider (`text-zinc-600`)
 * - Company name (`text-zinc-300 font-semibold tracking-wider`)
 * - Intentionally omits exchange and CUSIP suffixes.
 */
export const SecurityHeader: React.FC<SecurityHeaderProps> = ({
  symbol,
  name,
  logoSize = 32,
  subtitle,
  rightSlot,
  className = '',
}) => {
  const cleanName = name?.trim();
  const showName = Boolean(cleanName && cleanName.toUpperCase() !== symbol.trim().toUpperCase());

  return (
    <div className={`flex items-center justify-between gap-3 min-w-0 ${className}`.trim()}>
      <div className="flex items-center gap-2.5 min-w-0">
        {isCompanyEquitySymbol(symbol) && (
          <div
            className="shrink-0 flex items-center justify-center"
            style={{ width: logoSize, height: logoSize, minWidth: logoSize, minHeight: logoSize }}
          >
            <CompanyLogo symbol={symbol} size={logoSize} className="shrink-0" />
          </div>
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm uppercase leading-tight min-w-0">
            <span className="text-white font-extrabold tracking-widest shrink-0">{symbol}</span>
            {showName && (
              <>
                <span className="text-zinc-600 font-normal shrink-0">|</span>
                <span
                  className="text-zinc-300 font-semibold tracking-wider truncate max-w-[240px] sm:max-w-none"
                  title={cleanName}
                >
                  {cleanName}
                </span>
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
      {rightSlot && <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>}
    </div>
  );
};

export default SecurityHeader;
