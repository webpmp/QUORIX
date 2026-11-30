import React from 'react';
import { BookOpen } from 'lucide-react';

export interface TerminalGlossaryButtonProps {
  onClick: () => void;
  className?: string;
  label?: string;
}

/**
 * Shared terminal glossary button adhering strictly to STYLE.md.
 * Reused across PRM, DES Fundamentals, and SCR Stock Screener.
 * - Exact min-h-7 (28px height)
 * - 12px BookOpen icon with default text color (no orange)
 * - Bold uppercase text-xs
 */
export const TerminalGlossaryButton: React.FC<TerminalGlossaryButtonProps> = ({
  onClick,
  className = '',
  label = 'GLOSSARY',
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-7 px-2.5 py-1 rounded bg-black border border-[#3a3a3a] hover:border-[#ff9900] text-zinc-300 hover:text-white font-bold text-xs uppercase inline-flex items-center justify-center gap-1.5 leading-none transition-colors cursor-pointer ${className}`}
    >
      <BookOpen size={12} />
      <span>{label}</span>
    </button>
  );
};

export default TerminalGlossaryButton;
