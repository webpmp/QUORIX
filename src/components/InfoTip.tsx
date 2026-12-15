import React from 'react';
import { Info } from 'lucide-react';

interface InfoTipProps {
  text: string;
  label?: string;
  className?: string;
}

export const InfoTip: React.FC<InfoTipProps> = ({
  text,
  label = 'More information',
  className = '',
}) => {
  return (
    <button
      type="button"
      title={text}
      aria-label={`${label}: ${text}`}
      className={`inline-flex items-center justify-center text-zinc-400 hover:text-[#ff9900] focus:outline-none focus:text-[#ff9900] cursor-help ${className}`}
    >
      <Info size={12} />
    </button>
  );
};

export default InfoTip;
