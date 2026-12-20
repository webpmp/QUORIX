import { useState, useEffect } from 'react';
import { X, Search, Check, RotateCcw } from 'lucide-react';
import {
  STUDY_CATALOG,
  StudyCategory,
  StudyId,
} from '../utils/technicalStudies';
import {
  DEFAULT_PATTERN_SETTINGS,
  type PatternSensitivity,
  type PatternSettings,
} from '../utils/patternSettings';

interface StudiesModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeStudies: StudyId[];
  onToggleStudy: (id: StudyId) => void;
  onResetDefaults: () => void;
  onClearAll: () => void;
  patternSettings?: PatternSettings;
  onPatternSettingsChange?: (next: PatternSettings) => void;
}

type FilterTab = 'all' | StudyCategory;

export default function StudiesModal({
  isOpen,
  onClose,
  activeStudies,
  onToggleStudy,
  onResetDefaults,
  onClearAll,
  patternSettings,
  onPatternSettingsChange,
}: StudiesModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<FilterTab>('all');

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const q = searchQuery.trim().toLowerCase();
  const filteredStudies = STUDY_CATALOG.filter((study) => {
    if (categoryFilter !== 'all' && study.category !== categoryFilter) {
      return false;
    }
    if (!q) return true;
    return (
      study.name.toLowerCase().includes(q) ||
      study.code.toLowerCase().includes(q) ||
      study.description.toLowerCase().includes(q)
    );
  });

  const activeSet = new Set(activeStudies);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-[2px] p-4 font-mono select-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="studies-modal-title"
    >
      <div
        className="w-full max-w-3xl bg-[#080808] border border-[#333] rounded shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#3a3a3a] bg-[#050505]">
          <div className="min-w-0">
            <h2
              id="studies-modal-title"
              className="text-sm font-extrabold text-white tracking-wider uppercase"
            >
              Graph Price Studies &amp; Indicators
            </h2>
            <p className="text-xs text-zinc-300 mt-0.5 tabular-nums">
              {activeStudies.length} active · Selections persist automatically across sessions
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close studies modal"
            className="p-1.5 rounded border border-[#333] text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        {/* Search & Category Filters */}
        <div className="p-4 pb-3 border-b border-[#3a3a3a] space-y-3 bg-[#080808]">
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-300 pointer-events-none"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search studies (e.g. VWAP, MACD, Bollinger, Stochastic, ADX)..."
              className="w-full bg-black border border-[#333] focus:border-[#ff9900] rounded pl-9 pr-8 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none transition-colors"
              autoFocus
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-300 hover:text-white cursor-pointer"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1 bg-black p-1 rounded border border-[#3a3a3a]">
            {(
              [
                { id: 'all', label: 'All Studies' },
                { id: 'overlay', label: 'Price Overlays' },
                { id: 'momentum', label: 'Momentum & Trend' },
                { id: 'volume_volatility', label: 'Volume & Volatility' },
              ] as Array<{ id: FilterTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`px-3 py-1.5 rounded text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  categoryFilter === tab.id
                    ? 'bg-[#ff9900] text-black'
                    : 'text-zinc-300 hover:text-white hover:bg-[#141414]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Study Grid */}
        <div className="p-4 overflow-y-auto max-h-[55vh] bg-[#060606]">
          {filteredStudies.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-300 space-y-2 border border-dashed border-[#3a3a3a] rounded">
              <div>No studies match &ldquo;{searchQuery}&rdquo;.</div>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setCategoryFilter('all');
                }}
                className="px-3 py-1.5 border border-[#333] rounded text-[#ff9900] hover:border-[#ff9900] font-bold cursor-pointer"
              >
                Clear Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 grid-flow-dense gap-2.5">
              {filteredStudies.map((study) => {
                const isActive = activeSet.has(study.id);
                const isPatternsActive =
                  study.id === "patterns" &&
                  isActive &&
                  Boolean(patternSettings && onPatternSettingsChange);

                const cardInner = (
                  <>
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-sm border flex items-center justify-center shrink-0 transition-colors ${
                        isActive
                          ? "bg-[#ff9900] border-[#ff9900] text-black"
                          : "bg-black border-[#444] text-transparent"
                      }`}
                    >
                      <Check size={11} strokeWidth={3} />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2.5 h-1 rounded-full shrink-0" style={{ backgroundColor: study.color }} />
                          <span className="font-bold text-xs text-white truncate">{study.code}</span>
                        </div>
                        <span className="text-xs text-zinc-300 whitespace-nowrap shrink-0">{study.placement}</span>
                      </div>
                      <div className="text-xs font-semibold text-zinc-200 mt-0.5 truncate">{study.name}</div>
                      <p className="text-xs text-zinc-300 mt-1 leading-relaxed">{study.description}</p>
                    </div>
                  </>
                );

                if (isPatternsActive && patternSettings && onPatternSettingsChange) {
                  return (
                    <div
                      key={study.id}
                      data-testid="patterns-active-card"
                      className="sm:col-span-2 rounded border bg-[#ff9900]/10 border-[#ff9900] text-white"
                    >
                      <button
                        type="button"
                        onClick={() => onToggleStudy(study.id)}
                        aria-pressed={isActive}
                        className="w-full flex items-start gap-2.5 p-3 text-left transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900]"
                      >
                        {cardInner}
                      </button>

                      <div
                        data-testid="pattern-settings-subrow"
                        className="border-t border-[#ff9900]/30 px-3 py-2.5 space-y-2"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3">
                          <span className="sm:w-24 shrink-0 text-xs font-bold uppercase text-zinc-300">SHOW</span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {([
                              ["candles", "CANDLES", "Toggle candlestick patterns"],
                              ["structure", "STRUCTURE", "Toggle Double, Triple, Head & Shoulders, Rectangle"],
                              ["trendlines", "TRENDLINES", "Toggle Triangles, Wedges, Broadening, Flags, Pennants"],
                            ] as const).map(([famKey, label, tip]) => {
                              const on = patternSettings.families[famKey];
                              return (
                                <button
                                  key={famKey}
                                  type="button"
                                  aria-pressed={on}
                                  title={tip}
                                  onClick={() =>
                                    onPatternSettingsChange({
                                      ...patternSettings,
                                      families: { ...patternSettings.families, [famKey]: !on },
                                    })
                                  }
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] ${
                                    on ? "bg-[#ff9900]/15 border-[#ff9900] text-white" : "bg-black border-[#333] text-zinc-300 hover:border-[#555]"
                                  }`}
                                >
                                  <span
                                    className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 transition-colors ${
                                      on ? "bg-[#ff9900] border-[#ff9900] text-black" : "bg-black border-[#444] text-transparent"
                                    }`}
                                  >
                                    <Check size={10} strokeWidth={3} />
                                  </span>
                                  <span>{label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3">
                          <span className="sm:w-24 shrink-0 text-xs font-bold uppercase text-zinc-300">STATUS</span>
                          <div role="radiogroup" aria-label="Pattern status filter" className="inline-flex w-fit rounded bg-black border border-[#333] overflow-hidden">
                            {(["ALL", "CONFIRMED"] as const).map((st, idx) => {
                              const active = patternSettings.statusFilter === st;
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  role="radio"
                                  aria-checked={active}
                                  title={st === "ALL" ? "Show forming and confirmed patterns" : "Show confirmed patterns only"}
                                  onClick={() => onPatternSettingsChange({ ...patternSettings, statusFilter: st })}
                                  className={`px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] ${
                                    idx > 0 ? "border-l border-[#3a3a3a]" : ""
                                  } ${active ? "bg-[#ff9900] text-black" : "text-zinc-300 hover:text-white"}`}
                                >
                                  {st}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3">
                          <span className="sm:w-24 shrink-0 text-xs font-bold uppercase text-zinc-300">SENSITIVITY</span>
                          <div role="radiogroup" aria-label="Pattern sensitivity" className="inline-flex w-fit rounded bg-black border border-[#333] overflow-hidden">
                            {(["LOW", "MED", "HIGH"] as const).map((sens: PatternSensitivity, idx) => {
                              const active = patternSettings.sensitivity === sens;
                              return (
                                <button
                                  key={sens}
                                  type="button"
                                  role="radio"
                                  aria-checked={active}
                                  title={`Sensitivity: ${sens}`}
                                  onClick={() => onPatternSettingsChange({ ...patternSettings, sensitivity: sens })}
                                  className={`px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] ${
                                    idx > 0 ? "border-l border-[#3a3a3a]" : ""
                                  } ${active ? "bg-[#ff9900] text-black" : "text-zinc-300 hover:text-white"}`}
                                >
                                  {sens}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <button
                    key={study.id}
                    type="button"
                    onClick={() => onToggleStudy(study.id)}
                    aria-pressed={isActive}
                    className={`flex items-start gap-2.5 p-3 rounded border text-left transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] ${
                      isActive ? "bg-[#ff9900]/10 border-[#ff9900] text-white" : "bg-[#0a0a0a] border-[#3a3a3a] hover:border-[#444] text-zinc-300"
                    }`}
                  >
                    {cardInner}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-[#3a3a3a] bg-[#050505]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onResetDefaults();
                onPatternSettingsChange?.({
                  ...DEFAULT_PATTERN_SETTINGS,
                  families: { ...DEFAULT_PATTERN_SETTINGS.families },
                });
              }}
              className="px-3 py-1.5 rounded border border-[#333] text-xs font-bold text-zinc-300 hover:text-[#ff9900] hover:border-[#ff9900] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw size={12} />
              <span>Reset Defaults</span>
            </button>
            <button
              type="button"
              onClick={onClearAll}
              disabled={activeStudies.length === 0}
              className="px-3 py-1.5 rounded border border-[#333] text-xs font-bold text-zinc-300 hover:text-[#ff4444] hover:border-[#ff4444] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Clear All
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-1.5 rounded bg-[#ff9900] hover:bg-[#ffaa22] text-black text-xs font-extrabold tracking-wide transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
