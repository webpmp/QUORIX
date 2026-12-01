import { useState, useEffect, Fragment } from 'react';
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredStudies.map((study) => {
                const isActive = activeSet.has(study.id);
                return (
                  <Fragment key={study.id}>
                  <button
                    type="button"
                    onClick={() => onToggleStudy(study.id)}
                    aria-pressed={isActive}
                    className={`w-full text-left p-3 rounded border transition-colors flex items-start gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] ${
                      isActive
                        ? 'bg-[#121212] border-[#ff9900]/70 text-white'
                        : 'bg-[#0a0a0a] border-[#3a3a3a] hover:border-[#444] text-zinc-300'
                    }`}
                  >
                    {/* Checkbox */}
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-sm border flex items-center justify-center shrink-0 transition-colors ${
                        isActive
                          ? 'bg-[#ff9900] border-[#ff9900] text-black'
                          : 'bg-black border-[#444] text-transparent'
                      }`}
                    >
                      <Check size={11} strokeWidth={3} />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-2.5 h-1 rounded-full shrink-0 ${study.bgClass}`}
                          />
                          <span className="font-bold text-xs text-white truncate">
                            {study.code}
                          </span>
                        </div>
                        <span className="text-xs text-zinc-300 whitespace-nowrap shrink-0">
                          {study.placement}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-zinc-200 mt-0.5 truncate">
                        {study.name}
                      </div>
                      <p className="text-xs text-zinc-300 mt-1 leading-relaxed">
                        {study.description}
                      </p>
                    </div>
                  </button>
                  {study.id === 'patterns' &&
                    isActive &&
                    patternSettings &&
                    onPatternSettingsChange && (
                      <div
                        data-testid="pattern-settings-subrow"
                        className="col-span-full flex flex-wrap items-center gap-1.5 px-3 py-2 rounded border border-[#3a3a3a] bg-[#0a0a0a]"
                      >
                        {(
                          [
                            ['candles', 'CANDLES', 'Toggle candlestick patterns'],
                            ['structure', 'STRUCTURE', 'Toggle Double, Triple, Head & Shoulders, Rectangle'],
                            ['trendlines', 'TRENDLINES', 'Toggle Triangles, Wedges, Broadening, Flags, Pennants'],
                          ] as const
                        ).map(([famKey, label, tip]) => {
                          const on = patternSettings.families[famKey];
                          return (
                            <button
                              key={famKey}
                              type="button"
                              title={tip}
                              onClick={() =>
                                onPatternSettingsChange({
                                  ...patternSettings,
                                  families: {
                                    ...patternSettings.families,
                                    [famKey]: !on,
                                  },
                                })
                              }
                              className={`px-2 py-0.5 rounded border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                                on
                                  ? 'bg-[#ff9900] border-[#ff9900] text-black'
                                  : 'bg-black border-[#3a3a3a] text-zinc-300 hover:border-[#555]'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}

                        <span className="h-3.5 w-px bg-[#3a3a3a] mx-0.5" aria-hidden="true" />

                        {(['ALL', 'CONFIRMED'] as const).map((st) => {
                          const active = patternSettings.statusFilter === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              title={
                                st === 'ALL'
                                  ? 'Show forming and confirmed patterns'
                                  : 'Show confirmed patterns only'
                              }
                              onClick={() =>
                                onPatternSettingsChange({
                                  ...patternSettings,
                                  statusFilter: st,
                                })
                              }
                              className={`px-2 py-0.5 rounded border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                                active
                                  ? 'bg-[#ff9900] border-[#ff9900] text-black'
                                  : 'bg-black border-[#3a3a3a] text-zinc-300 hover:border-[#555]'
                              }`}
                            >
                              {st}
                            </button>
                          );
                        })}

                        <span className="h-3.5 w-px bg-[#3a3a3a] mx-0.5" aria-hidden="true" />

                        {(['LOW', 'MED', 'HIGH'] as const).map((sens: PatternSensitivity) => {
                          const active = patternSettings.sensitivity === sens;
                          return (
                            <button
                              key={sens}
                              type="button"
                              title={`Sensitivity: ${sens}`}
                              onClick={() =>
                                onPatternSettingsChange({
                                  ...patternSettings,
                                  sensitivity: sens,
                                })
                              }
                              className={`px-2 py-0.5 rounded border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                                active
                                  ? 'bg-[#ff9900] border-[#ff9900] text-black'
                                  : 'bg-black border-[#3a3a3a] text-zinc-300 hover:border-[#555]'
                              }`}
                            >
                              {sens}
                            </button>
                          );
                        })}
                      </div>
                    )}
                </Fragment>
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
