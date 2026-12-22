import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Info } from 'lucide-react';

export const HOVER_OPEN_DELAY_MS = 150;
export const HOVER_CLOSE_DELAY_MS = 200;
export const TOOLTIP_OPEN_EVENT = 'quorix:tooltip-open';

export function notifyTooltipOpen(id: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TOOLTIP_OPEN_EVENT, { detail: id }));
  }
}

export function isFocusVisible(el: HTMLElement): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return true;
  }
}

export function deriveGlossaryTerm(term?: string, title?: string, label?: string): string {
  if (term && term.trim()) return term.trim();
  if (title && title.trim()) return title.trim();
  if (label && label.trim()) return label.replace(/\s+info$/i, '').trim();
  return '';
}

export interface TerminalTooltipProps {
  /** Concise tooltip body text or structured JSX content. */
  content: React.ReactNode;
  /** Optional short uppercase header rendered inside the tooltip box. */
  title?: string;
  /** Accessible text stored for screen readers / fallback identification. */
  ariaText?: string;
  /** Preferred maximum tooltip width in pixels (default: 260). */
  maxWidth?: number;
  /** Horizontal alignment relative to the trigger element (default: 'center'). */
  align?: 'center' | 'right';
  /** When true, tooltip ignores pointer events (ideal for interactive matrix cells so clicks are never blocked). */
  nonInteractive?: boolean;
  /** Element that triggers the tooltip on hover, focus, or touch/click. */
  children: React.ReactNode;
  className?: string;
}

interface TooltipCoords {
  top: number;
  left: number;
  width: number;
  arrowLeft: number;
  placement: 'top' | 'bottom';
  maxHeight: number;
}

/**
 * Portal-rendered dark-terminal tooltip matching Quorix's InstitutionalActivityScreen pattern.
 * - Opens on hover, keyboard focus, and touch/click toggle (unless trigger handles its own click).
 * - Automatically clamps within the viewport and flips above/below the trigger so it never clips
 *   inside overflow-x-auto tables or covers adjacent chart data unnecessarily.
 */
export const TerminalTooltip: React.FC<TerminalTooltipProps> = ({
  content,
  title,
  ariaText,
  maxWidth = 260,
  align = 'center',
  nonInteractive = true,
  children,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<TooltipCoords | null>(null);
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const tooltipId = useId();

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 10;
    const width = Math.min(maxWidth, Math.max(180, vw - margin * 2));
    const triggerCenterX = rect.left + rect.width / 2;
    const preferredLeft = align === 'right' ? rect.right - width : triggerCenterX - width / 2;
    const clampedLeft = Math.max(margin, Math.min(preferredLeft, vw - width - margin));
    const arrowLeft = Math.max(12, Math.min(width - 12, triggerCenterX - clampedLeft));

    // Prefer above the trigger when near bottom of viewport, otherwise below (or above if space allows)
    const spaceBelow = vh - rect.bottom;
    const spaceAbove = rect.top;
    const placement: 'top' | 'bottom' =
      spaceBelow < 130 && spaceAbove > spaceBelow ? 'top' : 'bottom';
    const top = placement === 'bottom' ? rect.bottom + 7 : rect.top - 7;
    const maxHeight = Math.max(140, (placement === 'bottom' ? spaceBelow : spaceAbove) - 18);

    setCoords({ top, left: clampedLeft, width, arrowLeft, placement, maxHeight });
  }, [maxWidth]);

  const cancelTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const openTip = useCallback(() => {
    cancelTimers();
    notifyTooltipOpen(tooltipId);
    updatePosition();
    setOpen(true);
  }, [cancelTimers, tooltipId, updatePosition]);

  const scheduleOpen = useCallback(() => {
    cancelTimers();
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      notifyTooltipOpen(tooltipId);
      updatePosition();
      setOpen(true);
    }, HOVER_OPEN_DELAY_MS);
  }, [cancelTimers, tooltipId, updatePosition]);

  const scheduleClose = useCallback(() => {
    cancelTimers();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
    }, HOVER_CLOSE_DELAY_MS);
  }, [cancelTimers]);

  const closeImmediately = useCallback(() => {
    cancelTimers();
    setOpen(false);
  }, [cancelTimers]);

  useEffect(() => {
    const onOtherOpen = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail !== tooltipId) {
        cancelTimers();
        setOpen(false);
      }
    };
    window.addEventListener(TOOLTIP_OPEN_EVENT, onOtherOpen);
    return () => {
      window.removeEventListener(TOOLTIP_OPEN_EVENT, onOtherOpen);
      cancelTimers();
    };
  }, [tooltipId, cancelTimers]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onReposition = () => updatePosition();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeImmediately();
        triggerRef.current?.focus();
      }
    };
    const onScroll = () => closeImmediately();
    const onOutsideDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        (!tooltipRef.current || !tooltipRef.current.contains(target))
      ) {
        closeImmediately();
      }
    };
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onOutsideDown);
    return () => {
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onOutsideDown);
    };
  }, [open, updatePosition, closeImmediately]);

  const hasDisplayClass = /(?:^|\s)(?:block|flex|grid|inline-flex)(?:\s|$)/.test(className);

  return (
    <span
      ref={triggerRef}
      tabIndex={0}
      onMouseEnter={scheduleOpen}
      onMouseLeave={scheduleClose}
      onFocus={(e) => {
        if (isFocusVisible(e.currentTarget)) {
          openTip();
        }
      }}
      onBlur={(e) => {
        const next = e.relatedTarget as Node | null;
        if (
          next &&
          (triggerRef.current?.contains(next) || tooltipRef.current?.contains(next))
        ) {
          return;
        }
        closeImmediately();
      }}
      onClick={() => {
        if (open) {
          closeImmediately();
        } else {
          openTip();
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (open) {
            closeImmediately();
          } else {
            openTip();
          }
        }
      }}
      data-tooltip-text={ariaText || (typeof content === 'string' ? content : title || '')}
      aria-describedby={open ? tooltipId : undefined}
      aria-expanded={open}
      className={hasDisplayClass ? className : `inline-flex items-center focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] rounded-xs ${className}`.trim()}
    >
      {children}
      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tooltipRef}
            id={tooltipId}
            role="tooltip"
            onMouseEnter={nonInteractive ? undefined : cancelTimers}
            onMouseLeave={nonInteractive ? undefined : scheduleClose}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              transform: coords.placement === 'top' ? 'translateY(-100%)' : undefined,
            }}
            className={`${
              nonInteractive ? 'pointer-events-none' : ''
            } z-50 rounded bg-[#0a0a0a] border border-[#3a3a3a] shadow-2xl shadow-black/95 px-2.5 py-2 font-mono text-xs leading-snug text-zinc-200 text-left normal-case tracking-normal font-normal`}
          >
            <span
              aria-hidden="true"
              style={{ left: `${coords.arrowLeft - 4}px` }}
              className={`absolute w-2 h-2 rotate-45 bg-[#0a0a0a] ${
                coords.placement === 'bottom'
                  ? '-top-[5px] border-l border-t border-[#3a3a3a]'
                  : '-bottom-[5px] border-r border-b border-[#3a3a3a]'
              }`}
            />
            {title && (
              <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900] mb-1">
                {title}
              </div>
            )}
            <div className="text-zinc-300">{content}</div>
          </div>,
          document.body
        )}
    </span>
  );
};

export interface InfoTooltipIconProps {
  label: string;
  title?: string;
  /** Explicit term/section name for data-tooltip-term and "Look up: [Term] →" footer link. */
  term?: string;
  content: React.ReactNode;
  ariaText?: string;
  maxWidth?: number;
  size?: number;
  scrollable?: boolean;
  buttonClassName?: string;
  /** Optional click handler to open the Glossary scrolled/filtered to the relevant term. */
  onOpenGlossary?: (term?: string) => void;
  /** Optional callback fired when tooltip open state changes. */
  onOpenChange?: (open: boolean) => void;
  /** @deprecated Replaced by interactive "Look up: [Term] →" link. Kept for backwards compatibility. */
  glossaryHint?: string;
}

/**
 * Keyboard-accessible, touch-friendly Info icon trigger for section headings, metric labels, and header help.
 */
export const InfoTooltipIcon: React.FC<InfoTooltipIconProps> = ({
  label,
  title,
  term,
  content,
  ariaText,
  maxWidth = 260,
  size = 13,
  scrollable = false,
  buttonClassName,
  onOpenGlossary,
  onOpenChange,
}) => {
  const [touchOpen, setTouchOpen] = useState(false);

  useEffect(() => {
    onOpenChange?.(touchOpen);
  }, [touchOpen, onOpenChange]);

  useEffect(() => {
    return () => {
      onOpenChange?.(false);
    };
  }, [onOpenChange]);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const tooltipId = useId();
  const [coords, setCoords] = useState<TooltipCoords | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const resolvedTerm = deriveGlossaryTerm(term, title, label);

  const updatePosition = useCallback(() => {
    const el = btnRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 10;
    const width = Math.min(maxWidth, Math.max(190, vw - margin * 2));
    const triggerCenterX = rect.left + rect.width / 2;
    const clampedLeft = Math.max(margin, Math.min(triggerCenterX - width / 2, vw - width - margin));
    const arrowLeft = Math.max(12, Math.min(width - 12, triggerCenterX - clampedLeft));

    const spaceBelow = vh - rect.bottom;
    const spaceAbove = rect.top;
    const placement: 'top' | 'bottom' =
      spaceBelow < 130 && spaceAbove > spaceBelow ? 'top' : 'bottom';
    const top = placement === 'bottom' ? rect.bottom + 7 : rect.top - 7;
    const maxHeight = Math.max(160, (placement === 'bottom' ? spaceBelow : spaceAbove) - 18);

    setCoords({ top, left: clampedLeft, width, arrowLeft, placement, maxHeight });
  }, [maxWidth]);

  const cancelTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const openTip = useCallback(() => {
    cancelTimers();
    notifyTooltipOpen(tooltipId);
    updatePosition();
    setTouchOpen(true);
  }, [cancelTimers, tooltipId, updatePosition]);

  const scheduleOpen = useCallback(() => {
    cancelTimers();
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      notifyTooltipOpen(tooltipId);
      updatePosition();
      setTouchOpen(true);
    }, HOVER_OPEN_DELAY_MS);
  }, [cancelTimers, tooltipId, updatePosition]);

  const scheduleClose = useCallback(() => {
    cancelTimers();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setTouchOpen(false);
    }, HOVER_CLOSE_DELAY_MS);
  }, [cancelTimers]);

  const closeImmediately = useCallback(() => {
    cancelTimers();
    setTouchOpen(false);
  }, [cancelTimers]);

  useEffect(() => {
    const onOtherOpen = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail !== tooltipId) {
        cancelTimers();
        setTouchOpen(false);
      }
    };
    window.addEventListener(TOOLTIP_OPEN_EVENT, onOtherOpen);
    return () => {
      window.removeEventListener(TOOLTIP_OPEN_EVENT, onOtherOpen);
      cancelTimers();
    };
  }, [tooltipId, cancelTimers]);

  useEffect(() => {
    if (!touchOpen) return;
    updatePosition();
    const onResize = () => updatePosition();
    const onScroll = (e: Event) => {
      if (tooltipRef.current && e.target instanceof Node && tooltipRef.current.contains(e.target)) {
        return;
      }
      closeImmediately();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeImmediately();
        btnRef.current?.focus();
      }
    };
    const onOutsideDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        btnRef.current &&
        !btnRef.current.contains(target) &&
        (!tooltipRef.current || !tooltipRef.current.contains(target))
      ) {
        closeImmediately();
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onOutsideDown);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onOutsideDown);
    };
  }, [touchOpen, updatePosition, closeImmediately]);

  const defaultButtonClass =
    'inline-flex items-center justify-center p-0.5 text-zinc-400 hover:text-[#ff9900] focus:text-[#ff9900] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] rounded-sm transition-colors cursor-pointer align-middle shrink-0';

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-describedby={touchOpen ? tooltipId : undefined}
        aria-expanded={touchOpen}
        data-tooltip-text={ariaText || (typeof content === 'string' ? content : title || label)}
        data-tooltip-term={resolvedTerm}
        onMouseEnter={scheduleOpen}
        onMouseLeave={scheduleClose}
        onFocus={(e) => {
          if (isFocusVisible(e.currentTarget)) {
            openTip();
          }
        }}
        onBlur={(e) => {
          const next = e.relatedTarget as Node | null;
          if (
            next &&
            (btnRef.current?.contains(next) || tooltipRef.current?.contains(next))
          ) {
            return;
          }
          closeImmediately();
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (touchOpen) {
            closeImmediately();
          } else {
            openTip();
          }
        }}
        className={buttonClassName || defaultButtonClass}
      >
        <Info size={size} aria-hidden="true" />
      </button>
      {touchOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tooltipRef}
            id={tooltipId}
            role="tooltip"
            onMouseEnter={cancelTimers}
            onMouseLeave={scheduleClose}
            onBlur={(e) => {
              const next = e.relatedTarget as Node | null;
              if (
                next &&
                (btnRef.current?.contains(next) || tooltipRef.current?.contains(next))
              ) {
                return;
              }
              closeImmediately();
            }}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              transform: coords.placement === 'top' ? 'translateY(-100%)' : undefined,
            }}
            className="z-50 rounded bg-[#0a0a0a] border border-[#3a3a3a] shadow-2xl shadow-black/95 px-2.5 py-2 font-mono text-xs leading-snug text-zinc-200 text-left normal-case tracking-normal font-normal"
          >
            <span
              aria-hidden="true"
              style={{ left: `${coords.arrowLeft - 4}px` }}
              className={`absolute w-2 h-2 rotate-45 bg-[#0a0a0a] ${
                coords.placement === 'bottom'
                  ? '-top-[5px] border-l border-t border-[#3a3a3a]'
                  : '-bottom-[5px] border-r border-b border-[#3a3a3a]'
              }`}
            />
            <div
              style={scrollable ? { maxHeight: `${coords.maxHeight}px` } : undefined}
              className={scrollable ? 'overflow-y-auto pr-1' : undefined}
            >
              {title && (
                <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900] mb-1">
                  {title}
                </div>
              )}
              <div className="text-zinc-300">{content}</div>
              {onOpenGlossary && resolvedTerm && (
                <div className="mt-1.5 pt-1.5 border-t border-[#2e2e2e]">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeImmediately();
                      onOpenGlossary(resolvedTerm);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#ff9900] hover:underline focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] rounded-xs cursor-pointer text-left"
                  >
                    <BookOpen size={16} className="text-[#ff9900] shrink-0" aria-hidden="true" />
                    <span>{resolvedTerm} →</span>
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
