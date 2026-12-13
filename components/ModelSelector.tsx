"use client";

import { useEffect, useMemo, useState } from "react";
import type { AiProviderKey, AiTaskKey, ResolvedAiModel } from "@/lib/ai-models";

interface ModelsApiResponse {
  task: AiTaskKey;
  providers: Record<AiProviderKey, boolean>;
  defaultModelId: string;
  models: ResolvedAiModel[];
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

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/ai/models?task=${task}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: ModelsApiResponse | null) => {
        if (cancelled || !payload) return;
        setData(payload);

        // Hydrate saved preference from localStorage if available & configured (v2 clears retired 2.5 IDs)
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
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task]);

  const selectedModel = useMemo(() => {
    if (!data) return null;
    return data.models.find((m) => m.id === value) || data.models.find((m) => m.id === data.defaultModelId) || null;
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
        <span className="text-[11px] text-gray-400 dark:text-gray-500">
          Ordered best-for-task · Prices per 1M tokens (in / out)
        </span>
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
            "This model is not conducive to Tavily web synthesis & strict JSON extraction. You can still test it, or switch to a recommended model above."}
        </div>
      )}

      {/* Expanded Provider-Grouped Picker */}
      {open && (
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/80 p-3 space-y-3 shadow-lg">
          {/* Provider Filter Tabs */}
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

          {/* Provider Sections */}
          <div className="space-y-4 max-h-[420px] overflow-y-auto pr-1">
            {groupedByProvider.map(({ provider, meta, configured, models }) => (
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
                        title={`${model.tooltip}${compat.note ? ` — ${compat.note}` : ""}`}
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

                        {/* Expandable Hover/Tap Capabilities Panel (great for Pixel mobile!) */}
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
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
