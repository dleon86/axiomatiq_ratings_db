"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AiProviderKey,
  AiTaskKey,
  LiveCatalogModel,
  ResolvedAiModel,
} from "@/lib/ai-models";
import type { AiModelPreferences, CustomPinnedModel } from "@/lib/ai-preferences";

interface ModelsApiResponse {
  task: AiTaskKey;
  providers: Record<AiProviderKey, boolean>;
  defaultModelId: string;
  models: ResolvedAiModel[];
  preferences?: AiModelPreferences;
}

interface ModelSelectorProps {
  task: AiTaskKey;
  value?: string;
  onChange: (modelId: string, model?: ResolvedAiModel) => void;
  disabled?: boolean;
  label?: string;
}

const PROVIDER_META: Record<
  AiProviderKey,
  { title: string; subtitle: string; envVar: string; badgeClass: string }
> = {
  gemini: {
    title: "Google Gemini (Direct)",
    subtitle: "Google AI Studio API",
    envVar: "GEMINI_API_KEY",
    badgeClass: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300",
  },
  anthropic: {
    title: "Anthropic (Direct)",
    subtitle: "Anthropic Messages API",
    envVar: "ANTHROPIC_API_KEY",
    badgeClass: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  },
  openrouter: {
    title: "OpenRouter",
    subtitle: "Multi-lab gateway (live pricing)",
    envVar: "OPENROUTER_API_KEY",
    badgeClass: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300",
  },
};

const TASK_LABELS: Record<AiTaskKey, string> = {
  discover: "Discovery",
  research: "Research & Rate",
  audit: "Content Audit",
};

function formatPricePerM(val: number): string {
  if (val === 0) return "$0";
  if (val < 0.1) return `$${val.toFixed(3)}`;
  if (val < 1) return `$${val.toFixed(2)}`;
  return `$${Number(val.toFixed(2))}`;
}

function formatEstCost(cost: number): string {
  if (cost < 0.0001) return "<$0.0001";
  if (cost < 0.01) return `~$${cost.toFixed(4)}`;
  return `~$${cost.toFixed(3)}`;
}

export function ModelSelector({
  task,
  value,
  onChange,
  disabled,
  label,
}: ModelSelectorProps) {
  const [data, setData] = useState<ModelsApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [activeProvider, setActiveProvider] = useState<AiProviderKey | "all">("all");
  const [expandedInfoId, setExpandedInfoId] = useState<string | null>(null);

  // Manage & Search Models Modal state
  const [manageOpen, setManageOpen] = useState(false);
  const [manageTab, setManageTab] = useState<"curate" | "search">("curate");
  const [allModelsForManage, setAllModelsForManage] = useState<ResolvedAiModel[]>([]);
  const [draftHiddenIds, setDraftHiddenIds] = useState<Set<string>>(new Set());
  const [draftCustomModels, setDraftCustomModels] = useState<CustomPinnedModel[]>([]);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [manageError, setManageError] = useState<string | null>(null);

  // Live provider search state
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogProvider, setCatalogProvider] = useState<AiProviderKey | "all">("all");
  const [catalogResults, setCatalogResults] = useState<LiveCatalogModel[]>([]);
  const [searchingCatalog, setSearchingCatalog] = useState(false);

  const loadModels = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/ai/models?task=${task}`);
      const payload: ModelsApiResponse | null = res.ok ? await res.json() : null;
      if (!payload) return;
      setData(payload);

      let stored: string | null = null;
      try {
        stored = window.localStorage.getItem(`axiomatiq_ai_model_v2_${task}`);
      } catch {
        // ignore storage errors
      }

      const preferred =
        (value && payload.models.find((m) => m.id === value && m.available)) ||
        (stored && payload.models.find((m) => m.id === stored && m.available)) ||
        payload.models.find((m) => m.id === payload.defaultModelId) ||
        payload.models.find((m) => m.available) ||
        payload.models[0];

      if (preferred && preferred.id !== value) {
        onChange(preferred.id, preferred);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task]);

  useEffect(() => {
    loadModels();
  }, [loadModels]);

  const openManageModal = async () => {
    setManageOpen(true);
    setManageTab("curate");
    setManageError(null);

    try {
      const res = await fetch(`/api/ai/models?task=${task}&includeHidden=1`);
      if (res.ok) {
        const payload: ModelsApiResponse = await res.json();
        setAllModelsForManage(payload.models || []);
        setDraftHiddenIds(new Set(payload.preferences?.hiddenModelIds || []));
        setDraftCustomModels(payload.preferences?.customModels || []);
      }
    } catch {
      setManageError("Failed to load model settings");
    }
  };

  const searchCatalog = useCallback(async (q: string, prov: AiProviderKey | "all") => {
    setSearchingCatalog(true);
    setManageError(null);
    try {
      const params = new URLSearchParams({ provider: prov });
      if (q.trim()) params.set("q", q.trim());
      const res = await fetch(`/api/ai/models/catalog?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to search provider models");
      const json = await res.json();
      setCatalogResults(Array.isArray(json.models) ? json.models : []);
    } catch (err) {
      setManageError(err instanceof Error ? err.message : "Catalog search failed");
    } finally {
      setSearchingCatalog(false);
    }
  }, []);

  useEffect(() => {
    if (!manageOpen || manageTab !== "search") return;
    const handle = setTimeout(() => {
      searchCatalog(catalogQuery, catalogProvider);
    }, 250);
    return () => clearTimeout(handle);
  }, [manageOpen, manageTab, catalogQuery, catalogProvider, searchCatalog]);

  useEffect(() => {
    if (!manageOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !savingPrefs) setManageOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [manageOpen, savingPrefs]);

  const toggleHiddenModel = (id: string) => {
    setDraftHiddenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const pinFromCatalog = (item: LiveCatalogModel) => {
    // If it's a built-in curated model that was hidden, simply unhide it
    if (item.inCuratedList) {
      setDraftHiddenIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      return;
    }

    setDraftCustomModels((prev) => {
      if (prev.some((m) => m.id === item.id)) {
        return prev.filter((m) => m.id !== item.id);
      }
      return [
        ...prev,
        {
          id: item.id,
          provider: item.provider,
          apiModelId: item.apiModelId,
          lab: item.lab,
          name: item.name,
          inputPricePer1M: item.inputPricePer1M,
          outputPricePer1M: item.outputPricePer1M,
          contextWindow: item.contextWindow,
          tooltip: item.description,
        },
      ];
    });
  };

  const removeCustomModel = (id: string) => {
    setDraftCustomModels((prev) => prev.filter((m) => m.id !== id));
    setDraftHiddenIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const saveModelPreferences = async () => {
    setSavingPrefs(true);
    setManageError(null);
    try {
      const res = await fetch("/api/ai/models", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hiddenModelIds: [...draftHiddenIds],
          customModels: draftCustomModels,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to save preferences");
      }
      setManageOpen(false);
      await loadModels();
    } catch (err) {
      setManageError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSavingPrefs(false);
    }
  };

  const selectedModel = useMemo(() => {
    if (!data) return null;
    return (
      data.models.find((m) => m.id === value) ||
      data.models.find((m) => m.id === data.defaultModelId) ||
      data.models[0] ||
      null
    );
  }, [data, value]);

  const handleSelect = (model: ResolvedAiModel) => {
    if (!model.available) return;
    try {
      window.localStorage.setItem(`axiomatiq_ai_model_v2_${task}`, model.id);
    } catch {
      // ignore
    }
    onChange(model.id, model);
    setOpen(false);
  };

  const groupedByProvider = useMemo(() => {
    if (!data) return [];
    const order: AiProviderKey[] = ["gemini", "anthropic", "openrouter"];
    return order
      .filter((p) => activeProvider === "all" || activeProvider === p)
      .map((provider) => {
        const models = data.models
          .filter((m) => m.provider === provider)
          .sort((a, b) => a.taskCompatibility.rank - b.taskCompatibility.rank);
        return {
          provider,
          meta: PROVIDER_META[provider],
          configured: data.providers[provider],
          models,
        };
      });
  }, [data, activeProvider]);

  if (loading && !selectedModel) {
    return (
      <div className="text-xs text-gray-500 dark:text-gray-400 py-1">
        Loading AI models...
      </div>
    );
  }

  if (!data || !selectedModel) {
    return null;
  }

  const isSelectedIncompatible = selectedModel.taskCompatibility.status === "incompatible";
  const isSelectedCaution = selectedModel.taskCompatibility.status === "caution";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
          {label || `AI Model · Best for ${TASK_LABELS[task]}`}
        </span>
        <div className="flex items-center gap-3">
          <span className="text-[11px] text-gray-400 dark:text-gray-500 hidden sm:inline">
            Ordered best-for-task · Prices per 1M tokens (in / out)
          </span>
          <button
            type="button"
            disabled={disabled}
            onClick={openManageModal}
            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50"
          >
            Manage / Search Models
          </button>
        </div>
      </div>

      {/* Selected Model Trigger Bar */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={`w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-left transition-colors ${
          isSelectedIncompatible
            ? "border-red-400 dark:border-red-700 bg-red-50/70 dark:bg-red-950/30"
            : isSelectedCaution
            ? "border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/20"
            : "border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 hover:border-blue-400 dark:hover:border-blue-500"
        } disabled:opacity-60`}
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className={`text-[11px] font-medium px-2 py-0.5 rounded ${
              PROVIDER_META[selectedModel.provider].badgeClass
            }`}
          >
            {selectedModel.provider === "openrouter"
              ? `OpenRouter · ${selectedModel.lab}`
              : PROVIDER_META[selectedModel.provider].title}
          </span>
          <span className="font-semibold text-sm text-gray-900 dark:text-white truncate">
            {selectedModel.name}
          </span>
          {selectedModel.taskCompatibility.status === "recommended" && (
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 font-medium">
              Recommended
            </span>
          )}
          {selectedModel.isCustom && (
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300 font-medium">
              Pinned
            </span>
          )}
          {isSelectedIncompatible && (
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-red-600 text-white font-semibold">
              Not Recommended for Workflow
            </span>
          )}
          {isSelectedCaution && (
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 font-medium">
              Caution
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs text-gray-600 dark:text-gray-300 shrink-0">
          <span className="font-mono">
            {formatPricePerM(selectedModel.inputPricePer1M)} /{" "}
            {formatPricePerM(selectedModel.outputPricePer1M)}
          </span>
          <span className="text-gray-400 dark:text-gray-500 hidden sm:inline">
            ({formatEstCost(selectedModel.estimatedCostPerItem)}/item)
          </span>
          <svg
            className={`w-4 h-4 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </button>

      {/* Red Warning Banner if user deliberately chose an incompatible model */}
      {isSelectedIncompatible && (
        <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-2.5 text-xs text-red-700 dark:text-red-300">
          <strong>Workflow Warning:</strong>{" "}
          {selectedModel.taskCompatibility.note ||
            "This model is not conducive to Tavily web synthesis and strict JSON extraction. You can still test it, or switch to a recommended model above."}
        </div>
      )}

      {/* Expanded Provider-Grouped Picker */}
      {open && (
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/80 p-3 space-y-3 shadow-lg">
          {/* Provider Filter Tabs + Manage button */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "All Providers" },
                  { id: "gemini", label: "Google Direct", ok: data.providers.gemini },
                  { id: "anthropic", label: "Anthropic Direct", ok: data.providers.anthropic },
                  { id: "openrouter", label: "OpenRouter", ok: data.providers.openrouter },
                ] as const
              ).map((tab) => {
                const active = activeProvider === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveProvider(tab.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                      active
                        ? "bg-blue-600 text-white"
                        : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700"
                    }`}
                  >
                    <span>{tab.label}</span>
                    {"ok" in tab && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          tab.ok ? "bg-emerald-400" : "bg-gray-400"
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openManageModal();
              }}
              className="text-xs font-medium px-2.5 py-1 rounded-md bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:border-blue-400"
            >
              Curate / Add Models
            </button>
          </div>

          {/* Provider Sections */}
          <div className="space-y-4 max-h-[420px] overflow-y-auto pr-1">
            {groupedByProvider.map(({ provider, meta, configured, models }) => {
              if (models.length === 0) return null;
              return (
                <div key={provider} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-gray-200 dark:border-gray-700">
                    <div className="flex items-center gap-2">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded ${meta.badgeClass}`}>
                        {meta.title}
                      </span>
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        {meta.subtitle}
                      </span>
                    </div>
                    {configured ? (
                      <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        ● Connected
                      </span>
                    ) : (
                      <span className="text-[11px] text-gray-500 dark:text-gray-400">
                        Add <code className="px-1 py-0.5 bg-gray-200 dark:bg-gray-800 rounded">{meta.envVar}</code> to enable
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {models.map((model) => {
                      const isSelected = model.id === selectedModel.id;
                      const compat = model.taskCompatibility;
                      const isRed = compat.status === "incompatible";
                      const isAmber = compat.status === "caution";
                      const isRec = compat.status === "recommended";
                      const isInfoOpen = expandedInfoId === model.id;

                      return (
                        <div
                          key={model.id}
                          title={`${model.tooltip}${compat.note ? ` (${compat.note})` : ""}`}
                          className={`rounded-lg border transition-colors ${
                            !model.available
                              ? "opacity-55 border-gray-200 dark:border-gray-800 bg-gray-100/70 dark:bg-gray-800/40"
                              : isRed
                              ? isSelected
                                ? "border-red-500 bg-red-50 dark:bg-red-950/50 ring-1 ring-red-500"
                                : "border-red-300 dark:border-red-900 bg-red-50/60 dark:bg-red-950/25 hover:border-red-400"
                              : isSelected
                              ? "border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-blue-500"
                              : "border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:border-blue-300 dark:hover:border-blue-600"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2 p-2.5">
                            <button
                              type="button"
                              disabled={!model.available}
                              onClick={() => handleSelect(model)}
                              className="flex-1 text-left min-w-0 disabled:cursor-not-allowed"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                {provider === "openrouter" && (
                                  <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                                    {model.lab}
                                  </span>
                                )}
                                <span
                                  className={`text-sm font-semibold ${
                                    isRed
                                      ? "text-red-700 dark:text-red-300"
                                      : "text-gray-900 dark:text-white"
                                  }`}
                                >
                                  {model.name}
                                </span>
                                {model.isCustom && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300">
                                    Pinned
                                  </span>
                                )}
                                {isRec && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                                    ★ Best for {TASK_LABELS[task]}
                                  </span>
                                )}
                                {isAmber && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                    Caution
                                  </span>
                                )}
                                {isRed && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-red-600 text-white">
                                    ⚠ Poor Fit
                                  </span>
                                )}
                              </div>

                              <p
                                className={`text-xs mt-1 line-clamp-2 ${
                                  isRed
                                    ? "text-red-600 dark:text-red-300"
                                    : "text-gray-500 dark:text-gray-400"
                                }`}
                              >
                                {compat.note || model.tooltip}
                              </p>
                            </button>

                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <div className="text-right font-mono text-xs text-gray-800 dark:text-gray-200">
                                <span>
                                  {formatPricePerM(model.inputPricePer1M)} /{" "}
                                  {formatPricePerM(model.outputPricePer1M)}
                                </span>
                                <span className="block text-[10px] text-gray-400 dark:text-gray-500">
                                  {formatEstCost(model.estimatedCostPerItem)}/item · {model.contextWindow}
                                  {model.pricingSource === "live" ? " · live" : ""}
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedInfoId(isInfoOpen ? null : model.id);
                                }}
                                aria-label={`Inspect ${model.name} capabilities`}
                                className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                {isInfoOpen ? "Hide info" : "Details ?"}
                              </button>
                            </div>
                          </div>

                          {isInfoOpen && (
                            <div className="px-2.5 pb-2.5 pt-1 border-t border-gray-200/70 dark:border-gray-700/70 text-xs space-y-1.5">
                              <p className="text-gray-700 dark:text-gray-300">{model.tooltip}</p>
                              {compat.note && (
                                <p
                                  className={
                                    isRed
                                      ? "text-red-600 dark:text-red-400 font-medium"
                                      : "text-gray-600 dark:text-gray-400"
                                  }
                                >
                                  <strong>{TASK_LABELS[task]} fit:</strong> {compat.note}
                                </p>
                              )}
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                <span className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-[10px]">
                                  Speed: {model.speed}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-[10px]">
                                  Context: {model.contextWindow}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-[10px]">
                                  JSON Mode: {model.supportsJsonMode ? "Native" : "Prompted"}
                                </span>
                                {model.strengths.map((s) => (
                                  <span
                                    key={s}
                                    className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-[10px]"
                                  >
                                    {s}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Manage & Search Models Curation Modal (synced to Neon DB) */}
      {manageOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-6"
          onClick={() => !savingPrefs && setManageOpen(false)}
        >
          <div
            className="bg-white dark:bg-gray-900 rounded-xl shadow-2xl border border-gray-200 dark:border-gray-700 w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-700 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                  Curate &amp; Search AI Models
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Show only the models you want in your dropdown, or search live APIs to pin new releases (synced across desktop and mobile).
                </p>
              </div>
              <button
                type="button"
                disabled={savingPrefs}
                onClick={() => setManageOpen(false)}
                aria-label="Close model manager"
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-xl leading-none px-1"
              >
                &times;
              </button>
            </div>

            {/* Mode Tabs */}
            <div className="px-5 pt-3 flex gap-2 border-b border-gray-200 dark:border-gray-700">
              <button
                type="button"
                onClick={() => setManageTab("curate")}
                className={`pb-2.5 px-2 text-sm font-medium border-b-2 transition-colors ${
                  manageTab === "curate"
                    ? "border-blue-600 text-blue-600 dark:text-blue-400"
                    : "border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200"
                }`}
              >
                My Curated List ({allModelsForManage.length - draftHiddenIds.size + draftCustomModels.filter((c) => !allModelsForManage.some((a) => a.id === c.id)).length} shown)
              </button>
              <button
                type="button"
                onClick={() => setManageTab("search")}
                className={`pb-2.5 px-2 text-sm font-medium border-b-2 transition-colors ${
                  manageTab === "search"
                    ? "border-blue-600 text-blue-600 dark:text-blue-400"
                    : "border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200"
                }`}
              >
                Search All Live APIs
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {manageError && (
                <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-2.5 text-xs text-red-700 dark:text-red-300">
                  {manageError}
                </div>
              )}

              {manageTab === "curate" ? (
                <div className="space-y-4">
                  {/* Newly pinned custom models (not yet in allModelsForManage) */}
                  {draftCustomModels.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-purple-700 dark:text-purple-300">
                        Custom Pinned Models ({draftCustomModels.length})
                      </h4>
                      {draftCustomModels.map((cm) => (
                        <div
                          key={cm.id}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-purple-200 dark:border-purple-800 bg-purple-50/50 dark:bg-purple-950/20 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${PROVIDER_META[cm.provider].badgeClass}`}>
                                {cm.provider === "openrouter" ? `OpenRouter · ${cm.lab}` : PROVIDER_META[cm.provider].title}
                              </span>
                              <span className="font-semibold text-gray-900 dark:text-white">{cm.name}</span>
                              <code className="text-[10px] text-gray-500">{cm.apiModelId}</code>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="font-mono text-gray-600 dark:text-gray-300">
                              {formatPricePerM(cm.inputPricePer1M)} / {formatPricePerM(cm.outputPricePer1M)}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeCustomModel(cm.id)}
                              className="text-red-600 dark:text-red-400 hover:underline font-medium"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Built-in curated models grouped by provider */}
                  {(["gemini", "anthropic", "openrouter"] as AiProviderKey[]).map((prov) => {
                    const list = allModelsForManage.filter((m) => m.provider === prov && !m.isCustom);
                    if (list.length === 0) return null;
                    return (
                      <div key={prov} className="space-y-1.5">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                          {PROVIDER_META[prov].title}
                        </h4>
                        {list.map((m) => {
                          const visible = !draftHiddenIds.has(m.id);
                          return (
                            <label
                              key={m.id}
                              className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/70 cursor-pointer text-xs"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={visible}
                                  onChange={() => toggleHiddenModel(m.id)}
                                />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {prov === "openrouter" && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                                        {m.lab}
                                      </span>
                                    )}
                                    <span className="font-semibold text-gray-900 dark:text-white">
                                      {m.name}
                                    </span>
                                    {m.taskCompatibility.status === "incompatible" && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-600 text-white">
                                        Poor Fit
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[11px] text-gray-400 font-mono">
                                    {m.apiModelId}
                                  </span>
                                </div>
                              </div>
                              <span className="font-mono text-gray-600 dark:text-gray-300 shrink-0">
                                {formatPricePerM(m.inputPricePer1M)} / {formatPricePerM(m.outputPricePer1M)}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={catalogQuery}
                      onChange={(e) => setCatalogQuery(e.target.value)}
                      placeholder="Search any model (e.g. gemini 4, claude 5, fable, qwen, mistral, grok)..."
                      className="flex-1 text-sm"
                    />
                    <select
                      value={catalogProvider}
                      onChange={(e) => setCatalogProvider(e.target.value as AiProviderKey | "all")}
                      className="sm:w-44 text-sm"
                    >
                      <option value="all">All Providers</option>
                      <option value="gemini">Google Direct</option>
                      <option value="anthropic">Anthropic Direct</option>
                      <option value="openrouter">OpenRouter</option>
                    </select>
                  </div>

                  {searchingCatalog ? (
                    <p className="text-xs text-gray-500 py-8 text-center">
                      Querying live provider model catalogs...
                    </p>
                  ) : catalogResults.length === 0 ? (
                    <p className="text-xs text-gray-500 py-8 text-center">
                      No matching models found. Try another keyword or switch provider filter.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {catalogResults.map((item) => {
                        const isPinned =
                          (item.inCuratedList && !draftHiddenIds.has(item.id)) ||
                          draftCustomModels.some((c) => c.id === item.id);
                        return (
                          <div
                            key={item.id}
                            className="flex items-start justify-between gap-3 p-2.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/70 text-xs"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${PROVIDER_META[item.provider].badgeClass}`}>
                                  {item.provider === "openrouter" ? `OpenRouter · ${item.lab}` : PROVIDER_META[item.provider].title}
                                </span>
                                <span className="font-semibold text-gray-900 dark:text-white">
                                  {item.name}
                                </span>
                                <span className="text-[10px] text-gray-400">
                                  {item.contextWindow}
                                </span>
                              </div>
                              <div className="font-mono text-[11px] text-gray-500 dark:text-gray-400 break-all">
                                {item.apiModelId}
                              </div>
                              {item.description && (
                                <p className="text-[11px] text-gray-500 dark:text-gray-400 line-clamp-2">
                                  {item.description}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-col items-end gap-1.5 shrink-0">
                              <span className="font-mono text-gray-700 dark:text-gray-300">
                                {item.inputPricePer1M > 0 || item.outputPricePer1M > 0
                                  ? `${formatPricePerM(item.inputPricePer1M)} / ${formatPricePerM(item.outputPricePer1M)}`
                                  : "See provider"}
                              </span>
                              <button
                                type="button"
                                onClick={() => pinFromCatalog(item)}
                                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                                  isPinned
                                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                                    : "bg-blue-600 text-white hover:bg-blue-700"
                                }`}
                              >
                                {isPinned ? "In Dropdown ✓" : "+ Pin to Dropdown"}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={savingPrefs}
                onClick={() => {
                  setDraftHiddenIds(new Set());
                  setDraftCustomModels([]);
                }}
                className="text-xs text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 underline"
              >
                Reset to Defaults
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingPrefs}
                  onClick={() => setManageOpen(false)}
                  className="btn btn-secondary text-sm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingPrefs}
                  onClick={saveModelPreferences}
                  className="btn btn-primary text-sm"
                >
                  {savingPrefs ? "Saving..." : "Save Model List"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
