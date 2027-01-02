import React from 'react';
import { SecurityHeader } from './ui/SecurityHeader';

export interface CompanyIdentityBarProps {
  symbol: string;
  name?: string | null;
  exchange?: string | null;
  subtitle?: string | null;
  logoSize?: number;
  className?: string;
}

/**
 * Shared Company Identity Bar delegating to the canonical `<SecurityHeader />`
 * (`LOGO | TICKER | COMPANY NAME`, non-clickable white ticker, no exchange/CUSIP suffix).
 */
export const CompanyIdentityBar: React.FC<CompanyIdentityBarProps> = ({
  symbol,
  name,
  subtitle,
  logoSize = 32,
  className = '',
}) => {
  return (
    <SecurityHeader
      symbol={symbol}
      name={name}
      subtitle={subtitle}
      logoSize={logoSize}
      className={className}
    />
  );
};

export default CompanyIdentityBar;
