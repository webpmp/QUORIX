import React from 'react';

export interface QiBlockButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant: 'toggle' | 'command';
  active?: boolean;
}

const BASE_CLASSES =
  'px-2 py-0.5 rounded border text-xs font-mono font-bold uppercase transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

const TOGGLE_ACTIVE_CLASSES = 'bg-[#00ff00] text-black border-[#00ff00] font-extrabold';
const TOGGLE_INACTIVE_CLASSES = 'bg-black border-[#333] text-zinc-400 hover:text-white';
// Matches CommandPanel.tsx command badge tokens: bg-black border-[#3a3a3a] text-[#ff9900] + hover:#111 / #ff9900
const COMMAND_CLASSES = 'bg-black border-[#3a3a3a] text-[#ff9900] hover:bg-[#111] hover:border-[#ff9900]';

export const QiBlockButton: React.FC<QiBlockButtonProps> = ({
  variant,
  active = false,
  className = '',
  type = 'button',
  children,
  ...rest
}) => {
  const variantClasses =
    variant === 'command'
      ? COMMAND_CLASSES
      : active
      ? TOGGLE_ACTIVE_CLASSES
      : TOGGLE_INACTIVE_CLASSES;

  return (
    <button
      type={type}
      className={`${BASE_CLASSES} ${variantClasses} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
};
