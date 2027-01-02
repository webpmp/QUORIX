import React, { useEffect, useRef, useState } from 'react';
import TerminalDropdown from './TerminalDropdown';
import type { QiModelMode, QiGroundingMode, QiModelPrefs, QiModelsResponse } from '../server/qiModelRegistry';

export const QI_MODEL_PREFS_KEY = 'quorix_qi_model_prefs';

export function loadQiModelPrefs(): QiModelPrefs {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(QI_MODEL_PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const prefs: QiModelPrefs = {};
    if (parsed.mode === 'auto' || parsed.mode === 'gemini' || parsed.mode === 'local' || parsed.mode === 'none') {
      prefs.mode = parsed.mode;
    }
    if (typeof parsed.geminiModel === 'string' && parsed.geminiModel.trim()) {
      prefs.geminiModel = parsed.geminiModel.trim();
    }
    if (typeof parsed.localModel === 'string' && parsed.localModel.trim()) {
      prefs.localModel = parsed.localModel.trim();
    }
    if (parsed.grounding === 'auto' || parsed.grounding === 'off') {
      prefs.grounding = parsed.grounding;
    }
    return prefs;
  } catch {
    return {};
  }
}

export function saveQiModelPrefs(prefs: QiModelPrefs): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (Object.keys(prefs).length === 0) {
      window.localStorage.removeItem(QI_MODEL_PREFS_KEY);
    } else {
      window.localStorage.setItem(QI_MODEL_PREFS_KEY, JSON.stringify(prefs));
    }
  } catch {
    // ignore storage errors
  }
}

export interface ModelSwitcherProps {
  prefs: QiModelPrefs;
  onChangePrefs: (next: QiModelPrefs) => void;
  modelsData?: QiModelsResponse | null;
  onRefreshLists?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export const ModelSwitcherDrawer: React.FC<{
  prefs: QiModelPrefs;
  onChangePrefs: (next: QiModelPrefs) => void;
  modelsData?: QiModelsResponse | null;
  onRefreshLists?: () => void;
}> = ({ prefs, onChangePrefs, modelsData = null, onRefreshLists }) => {
  const [showAllGemini, setShowAllGemini] = useState(false);

  const effectiveMode: QiModelMode = prefs.mode || modelsData?.defaults.mode || 'auto';
  const geminiDisabled =
    !modelsData?.gemini.configured ||
    (modelsData?.gemini.breaker.state || '').startsWith('cooling down') ||
    (modelsData?.gemini.breaker.state || '').includes('exhausted');
  const localDisabled = !modelsData?.local.reachable;

  const setMode = (mode: QiModelMode) => {
    const next = { ...prefs, mode };
    saveQiModelPrefs(next);
    onChangePrefs(next);
  };

  const setGrounding = (grounding: QiGroundingMode) => {
    const next = { ...prefs, grounding };
    saveQiModelPrefs(next);
    onChangePrefs(next);
  };

  return (
    <div className="shrink-0 bg-[#070707] text-zinc-300 text-[13px] font-mono text-left overflow-y-auto max-h-[50vh]">
      <div className="p-4 pt-3 grid grid-cols-1 md:grid-cols-2 gap-6 md:relative md:after:content-[''] md:after:absolute md:after:top-3 md:after:bottom-3 md:after:left-1/2 md:after:-translate-x-1/2 md:after:w-px md:after:bg-[#222] md:after:pointer-events-none">
        {/* Left Column: MODE & GROUNDING */}
        <div className="space-y-4">
          <div>
            <div className="text-[#ff9900] font-bold text-xs uppercase tracking-wider border-b border-[#3a3a3a] pb-1 mb-2">
              MODE
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'auto', label: 'AUTO', disabled: false },
                  { id: 'gemini', label: 'GEMINI', disabled: geminiDisabled },
                  { id: 'local', label: 'LOCAL', disabled: localDisabled },
                  { id: 'none', label: 'OFF', disabled: false },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={m.disabled}
                  onClick={() => setMode(m.id)}
                  className={`px-2 py-0.5 rounded border text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    effectiveMode === m.id
                      ? 'border-[#ff9900] text-[#ff9900] bg-[#ff9900]/10'
                      : 'border-[#333] text-zinc-300 hover:border-zinc-500'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[#ff9900] font-bold text-xs uppercase tracking-wider border-b border-[#3a3a3a] pb-1 mb-2">
              GROUNDING
            </div>
            <div className="flex gap-1.5">
              {(['auto', 'off'] as const).map((g) => {
                const active = (prefs.grounding || modelsData?.defaults.grounding || 'auto') === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGrounding(g)}
                    className={`px-2 py-0.5 rounded border text-xs font-bold uppercase tracking-wider cursor-pointer ${
                      active
                        ? 'border-[#ff9900] text-[#ff9900] bg-[#ff9900]/10'
                        : 'border-[#333] text-zinc-300 hover:border-zinc-500'
                    }`}
                  >
                    {g.toUpperCase()}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: GEMINI MODEL & LOCAL MODEL */}
        <div className="space-y-4">
          <div>
            <div className="flex items-center justify-between border-b border-[#3a3a3a] pb-1 mb-2">
              <div className="text-[#ff9900] font-bold text-xs uppercase tracking-wider">
                GEMINI MODEL
              </div>
              {modelsData?.gemini.allModels && modelsData.gemini.allModels.length > modelsData.gemini.models.length && (
                <button
                  type="button"
                  onClick={() => setShowAllGemini((prev) => !prev)}
                  className="text-xs text-zinc-400 hover:text-white uppercase tracking-wider cursor-pointer"
                >
                  {showAllGemini ? 'RECOMMENDED' : 'ALL MODELS'}
                </button>
              )}
            </div>
            {modelsData?.gemini.reason ? (
              <div className="text-xs text-zinc-400">{modelsData.gemini.reason}</div>
            ) : (
              <TerminalDropdown
                aria-label="Gemini model"
                sizeVariant="base"
                containerClassName="relative w-full"
                triggerClassName="w-full"
                value={prefs.geminiModel || modelsData?.defaults.geminiModel || ''}
                onChange={(val) => {
                  const next = { ...prefs, geminiModel: val };
                  saveQiModelPrefs(next);
                  onChangePrefs(next);
                }}
                disabled={!modelsData?.gemini.configured}
                options={((showAllGemini ? modelsData?.gemini.allModels : modelsData?.gemini.models)?.length
                  ? (showAllGemini ? modelsData!.gemini.allModels : modelsData!.gemini.models)
                  : [modelsData?.defaults.geminiModel || 'gemini-4-hydrogen']
                ).map((id) => {
                  const isDefault = id === (modelsData?.defaults.geminiModel || 'gemini-4-hydrogen');
                  const tag = modelsData?.gemini.tags?.[id];
                  const label = `${id}${isDefault ? ' (default)' : ''}${tag ? ` · ${tag}` : ''}`;
                  return { value: id, label };
                })}
              />
            )}
          </div>

          <div>
            <div className="text-[#ff9900] font-bold text-xs uppercase tracking-wider border-b border-[#3a3a3a] pb-1 mb-2">
              LOCAL MODEL
            </div>
            {!modelsData?.local.reachable ? (
              <div className="text-xs text-zinc-400">LM STUDIO NOT REACHABLE</div>
            ) : (
              <TerminalDropdown
                aria-label="Local model"
                sizeVariant="base"
                containerClassName="relative w-full"
                triggerClassName="w-full"
                value={prefs.localModel || modelsData?.defaults.localModel || modelsData.local.models[0] || ''}
                onChange={(val) => {
                  const next = { ...prefs, localModel: val };
                  saveQiModelPrefs(next);
                  onChangePrefs(next);
                }}
                options={modelsData.local.models.map((id) => ({ value: id, label: id }))}
              />
            )}
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={onRefreshLists}
                className="text-xs font-bold uppercase tracking-wider text-[#3498db] hover:underline cursor-pointer"
              >
                REFRESH MODELS
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Footer Row */}
      <div className="border-t border-[#222] pt-2.5 px-4 pb-3 text-xs">
        <div className="flex flex-col gap-0.5 text-zinc-400">
          <span>Gemini key: {modelsData?.gemini.configured ? 'yes' : 'no'}</span>
          <span>Last outcome: {modelsData?.gemini.breaker.lastOutcome || 'none'}</span>
          <span>Breaker: {modelsData?.gemini.breaker.state || 'available'}</span>
          {modelsData?.gemini.breaker.groundingState && modelsData.gemini.breaker.groundingState !== 'ok' && (
            <span>GROUNDING: PAID PLAN ONLY (OR UNAVAILABLE ON THIS KEY)</span>
          )}
          <span>LM Studio: {modelsData?.local.reachable ? 'yes' : 'no'}</span>
        </div>
      </div>
    </div>
  );
};

export const ModelSwitcher: React.FC<ModelSwitcherProps> = ({
  prefs,
  onChangePrefs,
  modelsData = null,
  onRefreshLists,
  open: controlledOpen,
  onOpenChange,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    if (isControlled) {
      onOpenChange?.(next);
    } else {
      setInternalOpen(next);
    }
  };
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || isControlled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [open, isControlled]);

  const effectiveMode: QiModelMode = prefs.mode || modelsData?.defaults.mode || 'auto';
  const modeLabel = effectiveMode === 'none' ? 'OFF' : effectiveMode.toUpperCase();

  return (
    <div ref={containerRef} className="relative font-mono select-none">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="text-xs font-bold uppercase tracking-wider text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer"
      >
        <span>MODEL: {modeLabel}</span>
        <span>{open ? '[-]' : '[+]'}</span>
      </button>

      {open && !isControlled && (
        <div className="absolute right-0 mt-2 w-[36rem] max-w-[90vw] rounded border border-[#444] shadow-2xl shadow-black/95 z-50">
          <ModelSwitcherDrawer
            prefs={prefs}
            onChangePrefs={onChangePrefs}
            modelsData={modelsData}
            onRefreshLists={onRefreshLists}
          />
        </div>
      )}
    </div>
  );
};
