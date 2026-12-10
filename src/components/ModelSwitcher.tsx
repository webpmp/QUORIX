import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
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
}

export const ModelSwitcher: React.FC<ModelSwitcherProps> = ({
  prefs,
  onChangePrefs,
  modelsData = null,
  onRefreshLists,
}) => {
  const [open, setOpen] = useState(false);
  const [showAllGemini, setShowAllGemini] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

  const effectiveMode: QiModelMode = prefs.mode || modelsData?.defaults.mode || 'auto';
  const modeLabel = effectiveMode === 'none' ? 'OFF' : effectiveMode.toUpperCase();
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

  const resetToDefault = () => {
    saveQiModelPrefs({});
    onChangePrefs({});
  };

  return (
    <div ref={containerRef} className="relative font-mono select-none">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="text-xs font-bold uppercase tracking-wider text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer"
      >
        {open ? (
          <ChevronDown size={12} className="text-[#ff9900]" />
        ) : (
          <ChevronRight size={12} className="text-[#ff9900]" />
        )}
        <span>MODEL: {modeLabel}</span>
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 rounded border border-[#333] bg-black p-3 shadow-xl z-50 space-y-3 text-left">
          {/* MODE */}
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900]">MODE</div>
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

          {/* GEMINI MODEL */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900]">GEMINI MODEL</div>
              {modelsData?.gemini.allModels && modelsData.gemini.allModels.length > modelsData.gemini.models.length && (
                <button
                  type="button"
                  onClick={() => setShowAllGemini((prev) => !prev)}
                  className="text-xs text-zinc-400 hover:text-white uppercase tracking-wider cursor-pointer"
                >
                  {showAllGemini ? 'SHOW MAIN ONLY' : 'SHOW ALL MODELS'}
                </button>
              )}
            </div>
            {modelsData?.gemini.reason ? (
              <div className="text-xs text-zinc-400">{modelsData.gemini.reason}</div>
            ) : (
              <select
                value={prefs.geminiModel || modelsData?.defaults.geminiModel || ''}
                onChange={(e) => {
                  const next = { ...prefs, geminiModel: e.target.value };
                  saveQiModelPrefs(next);
                  onChangePrefs(next);
                }}
                disabled={!modelsData?.gemini.configured}
                className="w-full bg-[#0a0a0a] border border-[#333] rounded px-2 py-1 text-[13px] text-zinc-200 outline-none"
              >
                {((showAllGemini ? modelsData?.gemini.allModels : modelsData?.gemini.models)?.length
                  ? (showAllGemini ? modelsData!.gemini.allModels : modelsData!.gemini.models)
                  : [modelsData?.defaults.geminiModel || 'gemini-4-hydrogen']
                ).map((id) => {
                  const isDefault = id === (modelsData?.defaults.geminiModel || 'gemini-4-hydrogen');
                  const tag = modelsData?.gemini.tags?.[id];
                  const label = `${id}${isDefault ? ' (default)' : ''}${tag ? ` · ${tag}` : ''}`;
                  return (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  );
                })}
              </select>
            )}
          </div>

          {/* LOCAL MODEL */}
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900]">LOCAL MODEL</div>
            {!modelsData?.local.reachable ? (
              <div className="text-xs text-zinc-400">LM STUDIO NOT REACHABLE</div>
            ) : (
              <select
                value={prefs.localModel || modelsData?.defaults.localModel || modelsData.local.models[0] || ''}
                onChange={(e) => {
                  const next = { ...prefs, localModel: e.target.value };
                  saveQiModelPrefs(next);
                  onChangePrefs(next);
                }}
                className="w-full bg-[#0a0a0a] border border-[#333] rounded px-2 py-1 text-[13px] text-zinc-200 outline-none"
              >
                {modelsData.local.models.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* GROUNDING */}
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900]">GROUNDING</div>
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

          {/* READ-ONLY STATUS */}
          <div className="border-t border-[#222] pt-2 space-y-0.5 text-xs text-zinc-400">
            <div>Gemini key: {modelsData?.gemini.configured ? 'yes' : 'no'}</div>
            <div>Last outcome: {modelsData?.gemini.breaker.lastOutcome || 'none'}</div>
            <div>Breaker: {modelsData?.gemini.breaker.state || 'available'}</div>
            {modelsData?.gemini.breaker.groundingState && modelsData.gemini.breaker.groundingState !== 'ok' && (
              <div>GROUNDING: PAID PLAN ONLY (OR UNAVAILABLE ON THIS KEY)</div>
            )}
            <div>LM Studio: {modelsData?.local.reachable ? 'yes' : 'no'}</div>
          </div>

          {/* ACTIONS */}
          <div className="border-t border-[#222] pt-2 flex items-center justify-between">
            <button
              type="button"
              onClick={onRefreshLists}
              className="text-xs font-bold uppercase tracking-wider text-[#3498db] hover:underline cursor-pointer"
            >
              REFRESH LISTS
            </button>
            <button
              type="button"
              onClick={resetToDefault}
              className="text-xs font-bold uppercase tracking-wider text-zinc-400 hover:text-white cursor-pointer"
            >
              RESET TO DEFAULT
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
