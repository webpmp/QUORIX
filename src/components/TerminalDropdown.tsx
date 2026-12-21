import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  DROPDOWN_OPTION_ACTIVE_CLASSES,
  DROPDOWN_OPTION_CLASSES,
  DROPDOWN_OPTION_HOVER_CLASSES,
  DROPDOWN_PANEL_CLASSES,
  DROPDOWN_TRIGGER_CLASSES,
} from './dropdownStyles';

export interface TerminalDropdownOption {
  value: string;
  label: string;
  disabled?: boolean;
  sublabel?: string;
}

export interface TerminalDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: readonly TerminalDropdownOption[];
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  name?: string;
  'aria-label'?: string;
  title?: string;
  sizeVariant?: 'sm' | 'base' | 'md';
  containerClassName?: string;
  triggerClassName?: string;
  menuClassName?: string;
  chevronColorClass?: string;
  align?: 'left' | 'right';
}

export const TerminalDropdown: React.FC<TerminalDropdownProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Select...',
  disabled = false,
  id,
  name,
  'aria-label': ariaLabel,
  title,
  sizeVariant = 'md',
  containerClassName = 'relative inline-block',
  triggerClassName = '',
  menuClassName = '',
  chevronColorClass = 'text-zinc-400',
  align = 'left',
}) => {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxId = useId();

  const selectedIndex = options.findIndex((opt) => opt.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const moveHighlight = (direction: 1 | -1) => {
    if (options.length === 0) return;
    let next = highlightedIndex;
    for (let i = 0; i < options.length; i += 1) {
      next = (next + direction + options.length) % options.length;
      if (!options[next].disabled) {
        setHighlightedIndex(next);
        return;
      }
    }
  };

  const openMenu = () => {
    if (disabled) return;
    setOpen(true);
    if (selectedIndex >= 0 && !options[selectedIndex].disabled) {
      setHighlightedIndex(selectedIndex);
    } else {
      const firstEnabled = options.findIndex((o) => !o.disabled);
      setHighlightedIndex(firstEnabled);
    }
  };

  const handleSelect = (opt: TerminalDropdownOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveHighlight(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveHighlight(-1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const target = options[highlightedIndex];
      if (target && !target.disabled) {
        handleSelect(target);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  };

  const pyClass =
    sizeVariant === 'sm' ? 'py-0.5' : sizeVariant === 'base' ? 'py-1' : 'py-1.5';

  return (
    <div ref={containerRef} className={containerClassName}>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        title={title}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={`inline-flex items-center justify-between gap-2 text-left pl-2 pr-7 relative whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${DROPDOWN_TRIGGER_CLASSES} ${pyClass} ${triggerClassName}`}
      >
        <span className="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
        <ChevronDown
          size={12}
          aria-hidden="true"
          className={`pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 transition-transform ${
            open ? 'rotate-180' : ''
          } ${chevronColorClass}`}
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel || 'Options'}
          className={`absolute top-full mt-1 z-50 min-w-full w-max max-w-[min(24rem,calc(100vw-2rem))] max-h-56 overflow-y-auto ${
            align === 'right' ? 'right-0' : 'left-0'
          } ${DROPDOWN_PANEL_CLASSES} ${menuClassName}`}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === highlightedIndex;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                onClick={() => handleSelect(opt)}
                onMouseEnter={() => {
                  if (!opt.disabled) setHighlightedIndex(idx);
                }}
                className={`w-full text-left flex items-center justify-between gap-3 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${DROPDOWN_OPTION_CLASSES} ${
                  isSelected || isHighlighted
                    ? DROPDOWN_OPTION_ACTIVE_CLASSES
                    : `text-zinc-200 ${DROPDOWN_OPTION_HOVER_CLASSES}`
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {opt.sublabel ? (
                  <span className="text-zinc-400 shrink-0 uppercase">{opt.sublabel}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default TerminalDropdown;
