"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import type { ContentGenerationOutput } from "@/lib/ai-types";
import { ModelSelector } from "@/components/ModelSelector";

interface NicheSummary {
  id: number;
  name: string;
  slug: string;
  display_name: string | null;
}

interface RubricDef {
  metric_key: string;
  display_name: string;
  min_value: number;
  max_value: number;
}

interface AuditProduct {
  id: number;
  niche_id: number;
  name: string;
  type: string | string[];
  origin: string | null;
  status: string;
  tasting_notes: string | null;
  pairing_suggestions: string | null;
  ratings: Record<string, number> | null;
  affiliate_url: string | null;
}

type GenerationStatus = "idle" | "loading" | "done" | "error" | "applied";
type FilterMode = "all" | "missing_notes" | "missing_ratings" | "drafts";

interface AuditEntry {
  status: GenerationStatus;
  generated: ContentGenerationOutput | null;
  edited: ContentGenerationOutput | null;
  dirty: boolean;
  error?: string;
}

export default function ContentAuditClient({ niches }: { niches: NicheSummary[] }) {
  const [selectedNicheId, setSelectedNicheId] = useState<number>(niches[0]?.id ?? 0);
  const [nicheLabels, setNicheLabels] = useState({
    description: "Tasting Notes",
    pairing: "Pairing Suggestions",
  });
  const [rubrics, setRubrics] = useState<RubricDef[]>([]);
  const [products, setProducts] = useState<AuditProduct[]>([]);
  const [audit, setAudit] = useState<Record<number, AuditEntry>>({});
  const [loadingList, setLoadingList] = useState(true);
  const [loadingAll, setLoadingAll] = useState(false);
  const [applyingAll, setApplyingAll] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterMode>("all");
  const [modelId, setModelId] = useState<string>("");

  useEffect(() => {
    if (!selectedNicheId) return;
    let cancelled = false;
    setLoadingList(true);
    setFetchError(null);

    fetch(`/api/ai/cheeses?nicheId=${selectedNicheId}`)
      .then(async (r) => {
        if (!r.ok) {
          const err = await r.json().catch(() => ({}));
          throw new Error(err.error || "Failed to load products");
        }
        return r.json();
      })
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data.products) ? (data.products as AuditProduct[]) : [];
        const rubricList = Array.isArray(data.rubrics) ? (data.rubrics as RubricDef[]) : [];
        setProducts(list);
        setRubrics(rubricList);
        setNicheLabels({
          description: data.niche?.description_field_label || "Tasting Notes",
          pairing: data.niche?.pairing_field_label || "Pairing Suggestions",
        });

        const initial: Record<number, AuditEntry> = {};
        list.forEach((p) => {
          initial[p.id] = { status: "idle", generated: null, edited: null, dirty: false };
        });
        setAudit(initial);
      })
      .catch((err) => {
        if (!cancelled) {
          setFetchError(err instanceof Error ? err.message : "Failed to load products");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedNicheId]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (filter === "missing_notes") {
        return !p.tasting_notes?.trim() || !p.pairing_suggestions?.trim();
      }
      if (filter === "missing_ratings") {
        const ratings = p.ratings || {};
        return rubrics.some((r) => typeof ratings[r.metric_key] !== "number");
      }
      if (filter === "drafts") {
        return p.status === "draft";
      }
      return true;
    });
  }, [products, rubrics, filter]);

  const generateOne = async (product: AuditProduct) => {
    setAudit((prev) => ({
      ...prev,
      [product.id]: { ...prev[product.id], status: "loading", error: undefined },
    }));

    try {
      const typeArr = Array.isArray(product.type)
        ? product.type
        : [product.type].filter(Boolean);

      const res = await fetch("/api/ai/generate-cheese", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: product.name,
          type: typeArr,
          origin: product.origin,
          nicheId: selectedNicheId,
          modelId: modelId || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data || typeof data.ratings !== "object") {
        throw new Error(data?.error || "Generation failed");
      }

      setAudit((prev) => ({
        ...prev,
        [product.id]: {
          status: "done",
          generated: data as ContentGenerationOutput,
          edited: structuredClone(data as ContentGenerationOutput),
          dirty: true,
        },
      }));
    } catch (err) {
      setAudit((prev) => ({
        ...prev,
        [product.id]: {
          ...prev[product.id],
          status: "error",
          error: err instanceof Error ? err.message : "Generation failed",
        },
      }));
    }
  };

  const generateVisible = async () => {
    setLoadingAll(true);
    for (const product of filteredProducts) {
      await generateOne(product);
    }
    setLoadingAll(false);
  };

  const applyOne = async (product: AuditProduct) => {
    const entry = audit[product.id];
    if (!entry?.edited) return;

    try {
      const res = await fetch("/api/ai/apply-cheese", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: product.id, content: entry.edited }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to apply content");
      }

      // Keep local DB snapshot in sync so Original column reflects saved content
      setProducts((prev) =>
        prev.map((p) =>
          p.id === product.id
            ? {
                ...p,
                tasting_notes: entry.edited!.tasting_notes,
                pairing_suggestions: entry.edited!.pairing_suggestions,
                ratings: { ...entry.edited!.ratings },
              }
            : p
        )
      );

      setAudit((prev) => ({
        ...prev,
        [product.id]: { ...prev[product.id], status: "applied", dirty: false, error: undefined },
      }));
    } catch (err) {
      setAudit((prev) => ({
        ...prev,
        [product.id]: {
          ...prev[product.id],
          status: "error",
          error: err instanceof Error ? err.message : "Apply failed",
        },
      }));
    }
  };

  const applyAll = async () => {
    setApplyingAll(true);
    for (const product of filteredProducts) {
      const entry = audit[product.id];
      if (entry?.edited && entry.dirty && (entry.status === "done" || entry.status === "applied")) {
        await applyOne(product);
      }
    }
    setApplyingAll(false);
  };

  const updateEdited = (
    id: number,
    field: "tasting_notes" | "pairing_suggestions",
    value: string
  ) => {
    setAudit((prev) => {
      const entry = prev[id];
      if (!entry?.edited) return prev;
      return {
        ...prev,
        [id]: {
          ...entry,
          dirty: true,
          edited: { ...entry.edited, [field]: value },
        },
      };
    });
  };

  const updateRating = (id: number, metric: string, value: number) => {
    setAudit((prev) => {
      const entry = prev[id];
      if (!entry?.edited) return prev;
      return {
        ...prev,
        [id]: {
          ...entry,
          dirty: true,
          edited: {
            ...entry.edited,
            ratings: { ...entry.edited.ratings, [metric]: value },
          },
        },
      };
    });
  };

  const readyToApplyCount = filteredProducts.filter((p) => {
    const e = audit[p.id];
    return e?.edited && e.dirty && (e.status === "done" || e.status === "applied");
  }).length;
  const appliedCount = products.filter((p) => audit[p.id]?.status === "applied").length;

  return (
    <div className="space-y-6">
      {/* Niche tabs */}
      <div className="flex flex-wrap gap-2">
        {niches.map((niche) => (
          <button
            key={niche.id}
            type="button"
            onClick={() => setSelectedNicheId(niche.id)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              selectedNicheId === niche.id
                ? "bg-blue-600 text-white"
                : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700"
            }`}
          >
            {niche.display_name || niche.name}
          </button>
        ))}
      </div>

      {/* Model Selector for Content Audit */}
      <div className="bg-white dark:bg-gray-800 rounded-lg p-4 shadow-sm border border-gray-200 dark:border-gray-700">
        <ModelSelector
          task="audit"
          value={modelId}
          onChange={(id) => setModelId(id)}
          disabled={loadingAll}
          label="Content Audit Model"
        />
      </div>

      {/* Filter & Bulk Action Toolbar */}
      <div className="flex flex-wrap gap-3 items-center bg-white dark:bg-gray-800 rounded-lg p-4 shadow-sm border border-gray-200 dark:border-gray-700">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { key: "all", label: `All (${products.length})` },
              { key: "missing_notes", label: "Missing Notes" },
              { key: "missing_ratings", label: "Missing Ratings" },
              { key: "drafts", label: "Drafts" },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                filter === f.key
                  ? "bg-gray-900 dark:bg-white text-white dark:text-gray-900"
                  : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <button
            onClick={generateVisible}
            disabled={loadingAll || loadingList || filteredProducts.length === 0}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium"
          >
            {loadingAll ? "Generating…" : `Generate Visible (${filteredProducts.length})`}
          </button>
          <button
            onClick={applyAll}
            disabled={applyingAll || readyToApplyCount === 0}
            className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium"
          >
            {applyingAll ? "Applying…" : `Apply Ready (${readyToApplyCount})`}
          </button>
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {appliedCount}/{products.length} applied
          </span>
        </div>
      </div>

      {fetchError && <p className="text-red-500">{fetchError}</p>}

      {loadingList ? (
        <p className="text-gray-500 p-4">Loading products…</p>
      ) : filteredProducts.length === 0 ? (
        <div className="card text-center py-10 text-gray-500 dark:text-gray-400">
          No products match this filter.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredProducts.map((product) => {
            const entry = audit[product.id];
            const existingRatings = product.ratings ?? {};
            const typeText = Array.isArray(product.type)
              ? product.type.join(", ")
              : product.type || "Uncategorized";

            return (
              <div
                key={product.id}
                className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/40">
                  <div>
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/products/${product.id}`}
                        className="text-lg font-bold text-gray-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400"
                      >
                        {product.name}
                      </Link>
                      {product.status === "draft" && (
                        <span className="text-xs px-2 py-0.5 rounded bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300">
                          Draft
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {typeText} · {product.origin ?? "Unknown origin"}
                    </p>
                  </div>
                  <div className="flex gap-2 items-center">
                    {entry?.status === "applied" && !entry.dirty && (
                      <span className="text-xs font-semibold text-green-700 dark:text-green-400 bg-green-100 dark:bg-green-900/30 px-2 py-1 rounded">
                        ✓ Applied
                      </span>
                    )}
                    <button
                      onClick={() => generateOne(product)}
                      disabled={entry?.status === "loading"}
                      className="px-3 py-1.5 text-sm bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-lg hover:bg-blue-200 dark:hover:bg-blue-900/50 disabled:opacity-50"
                    >
                      {entry?.status === "loading"
                        ? "Generating…"
                        : entry?.edited
                        ? "Re-roll"
                        : "Generate"}
                    </button>
                    {entry?.edited && entry.dirty && (
                      <button
                        onClick={() => applyOne(product)}
                        className="px-3 py-1.5 text-sm bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 rounded-lg hover:bg-green-200 dark:hover:bg-green-900/50 font-medium"
                      >
                        ✓ Apply Changes
                      </button>
                    )}
                  </div>
                </div>

                {entry?.edited && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-0 divide-y lg:divide-y-0 lg:divide-x divide-gray-100 dark:divide-gray-700">
                    {/* Original */}
                    <div className="p-6 space-y-4">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                        Current DB
                      </h3>
                      <div>
                        <p className="text-xs font-medium text-gray-500 mb-1">
                          {nicheLabels.description}
                        </p>
                        <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
                          {product.tasting_notes || "(empty)"}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500 mb-1">
                          {nicheLabels.pairing}
                        </p>
                        <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
                          {product.pairing_suggestions || "(empty)"}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500 mb-2">Ratings</p>
                        <div className="grid grid-cols-2 gap-2">
                          {rubrics.map((r) => (
                            <div key={r.metric_key} className="text-sm">
                              <span className="text-gray-500">{r.display_name}: </span>
                              <span className="font-semibold text-gray-700 dark:text-gray-300">
                                {existingRatings[r.metric_key] ?? "—"}/{r.max_value}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Editable AI draft */}
                    <div className="p-6 space-y-4 bg-blue-50/40 dark:bg-blue-950/10">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                        AI Draft (Editable)
                      </h3>
                      <div>
                        <p className="text-xs font-medium text-gray-500 mb-1">
                          {nicheLabels.description}
                        </p>
                        <textarea
                          className="w-full text-sm p-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-200"
                          rows={4}
                          value={entry.edited.tasting_notes}
                          onChange={(e) =>
                            updateEdited(product.id, "tasting_notes", e.target.value)
                          }
                        />
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500 mb-1">
                          {nicheLabels.pairing}
                        </p>
                        <textarea
                          className="w-full text-sm p-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-200"
                          rows={4}
                          value={entry.edited.pairing_suggestions}
                          onChange={(e) =>
                            updateEdited(product.id, "pairing_suggestions", e.target.value)
                          }
                        />
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500 mb-2">Ratings</p>
                        <div className="grid grid-cols-2 gap-3">
                          {rubrics.map((r) => {
                            const val = entry.edited!.ratings[r.metric_key] ?? r.min_value;
                            return (
                              <div key={r.metric_key}>
                                <label className="text-xs text-gray-500 block mb-1">
                                  {r.display_name}
                                </label>
                                <div className="flex items-center gap-2">
                                  <input
                                    type="range"
                                    min={r.min_value}
                                    max={r.max_value}
                                    value={val}
                                    onChange={(e) =>
                                      updateRating(
                                        product.id,
                                        r.metric_key,
                                        parseInt(e.target.value, 10)
                                      )
                                    }
                                    className="flex-1 accent-blue-600"
                                  />
                                  <span className="text-sm font-semibold text-blue-700 dark:text-blue-300 w-10 text-right">
                                    {val}/{r.max_value}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {entry?.status === "error" && (
                  <div className="px-6 py-4 text-sm text-red-600 dark:text-red-400">
                    {entry.error ?? "Unknown error"} —{" "}
                    <button onClick={() => generateOne(product)} className="underline">
                      retry
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
