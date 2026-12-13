"use client";

import { useState } from "react";
import { isSafeHttpUrl } from "@/lib/amazon";
import { ModelSelector } from "./ModelSelector";
import type { ListingEstimate } from "@/lib/listing-parser";
import type { TavilyImageCandidate } from "@/lib/tavily";

export interface DiscoverySuggestionItem {
  name: string;
  brand: string;
  model: string;
  approximate_price: string;
  key_attribute: string;
  steel_type?: string;
  origin?: string;
  summary: string;
  selected: boolean;
  amazonUrl?: string;
  amazonAsin?: string | null;
  amazonUrlDirect?: boolean;
  amazonTitle?: string | null;
  amazonSnippet?: string | null;
  amazonImages?: TavilyImageCandidate[];
  listingPreview?: ListingEstimate;
  alreadyInDb?: boolean;
  matchedExistingName?: string | null;
}

export interface BatchResearchItem {
  name: string;
  origin?: string;
  approximatePrice?: string;
  amazonUrl?: string;
  amazonAsin?: string | null;
  amazonUrlDirect?: boolean;
  listingPreview?: ListingEstimate;
  researchResult: unknown;
  error?: string;
}

interface ResearchProgress {
  current: number;
  total: number;
  currentName: string;
}

interface DiscoveryPanelProps {
  nicheId: number;
  nicheSlug: string;
  onBatchComplete: (results: BatchResearchItem[]) => void;
}

export function DiscoveryPanel({ nicheId, nicheSlug, onBatchComplete }: DiscoveryPanelProps) {
  const [query, setQuery] = useState("");
  const [discoverModelId, setDiscoverModelId] = useState<string>("");
  const [researchModelId, setResearchModelId] = useState<string>("");
  const [autoFetchImages, setAutoFetchImages] = useState(true);
  const [suggestions, setSuggestions] = useState<DiscoverySuggestionItem[]>([]);
  const [lastDiscoverUsage, setLastDiscoverUsage] = useState<{
    modelName: string;
    cost: number;
  } | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [researching, setResearching] = useState(false);
  const [progress, setProgress] = useState<ResearchProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const placeholder =
    nicheSlug === "cheese"
      ? 'e.g., "aged raw-milk alpine cheeses from France and Switzerland"'
      : nicheSlug === "knives" || nicheSlug === "bladed-tools"
      ? 'e.g., "best Japanese VG-10 gyutos under $200"'
      : 'e.g., "top-rated products under $200"';

  const handleDiscover = async () => {
    if (!query.trim()) return;
    setDiscovering(true);
    setError(null);
    setSuggestions([]);
    setLastDiscoverUsage(null);

    try {
      const response = await fetch("/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: query.trim(),
          nicheId,
          modelId: discoverModelId || undefined,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Discovery failed");
      }

      const list = Array.isArray(data.suggestions) ? data.suggestions : [];
      setSuggestions(
        list.map((s: Omit<DiscoverySuggestionItem, "selected">) => ({
          ...s,
          selected: !s.alreadyInDb,
        }))
      );

      if (data.modelName && data.usage) {
        setLastDiscoverUsage({
          modelName: data.modelName,
          cost: Number(data.usage.estimatedCostUsd || 0),
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Discovery failed");
    } finally {
      setDiscovering(false);
    }
  };

  const toggleSelection = (index: number) => {
    setSuggestions((prev) =>
      prev.map((s, i) => (i === index ? { ...s, selected: !s.selected } : s))
    );
  };

  const toggleAll = () => {
    const allSelected = suggestions.every((s) => s.selected);
    setSuggestions((prev) => prev.map((s) => ({ ...s, selected: !allSelected })));
  };

  const handleResearchAll = async () => {
    const selected = suggestions.filter((s) => s.selected);
    if (selected.length === 0) return;

    setResearching(true);
    setError(null);
    const results: BatchResearchItem[] = [];

    for (let i = 0; i < selected.length; i++) {
      const item = selected[i];
      setProgress({ current: i + 1, total: selected.length, currentName: item.name });

      try {
        const response = await fetch("/api/research", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            productName: item.name,
            nicheId,
            modelId: researchModelId || discoverModelId || undefined,
            autoFetchImages,
            amazonTitle: item.amazonTitle || undefined,
            amazonSnippet: item.amazonSnippet || undefined,
            approximatePrice: item.approximate_price || undefined,
            amazonImages: item.amazonImages || [],
          }),
        });

        const payload = await response.json().catch(() => null);
        results.push({
          name: item.name,
          origin: item.origin,
          approximatePrice: item.approximate_price,
          amazonUrl: item.amazonUrl,
          amazonAsin: item.amazonAsin,
          amazonUrlDirect: item.amazonUrlDirect,
          listingPreview: item.listingPreview,
          researchResult: response.ok ? payload : null,
          error: !response.ok ? (payload?.error || `HTTP ${response.status}`) : undefined,
        });
      } catch (err) {
        results.push({
          name: item.name,
          origin: item.origin,
          approximatePrice: item.approximate_price,
          amazonUrl: item.amazonUrl,
          amazonAsin: item.amazonAsin,
          amazonUrlDirect: item.amazonUrlDirect,
          listingPreview: item.listingPreview,
          researchResult: null,
          error: err instanceof Error ? err.message : "Network error",
        });
      }
    }

    setResearching(false);
    setProgress(null);
    onBatchComplete(results);
  };

  const selectedCount = suggestions.filter((s) => s.selected).length;

  return (
    <div className="space-y-6">
      <ModelSelector
        task="discover"
        value={discoverModelId}
        onChange={(id) => setDiscoverModelId(id)}
        disabled={discovering || researching}
        label="Discovery Model"
      />

      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleDiscover();
            }
          }}
          placeholder={placeholder}
          className="flex-1"
          disabled={discovering || researching}
        />
        <button
          type="button"
          onClick={handleDiscover}
          disabled={discovering || researching || !query.trim()}
          className="btn btn-primary shrink-0"
        >
          {discovering ? "Discovering..." : "Discover"}
        </button>
      </div>

      {lastDiscoverUsage && (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Generated with <strong>{lastDiscoverUsage.modelName}</strong> · Est. cost:{" "}
          <span className="font-mono">${lastDiscoverUsage.cost.toFixed(4)}</span>
        </p>
      )}

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        </div>
      )}

      {suggestions.length > 0 && (
        <>
          <div className="flex justify-between items-center">
            <button
              type="button"
              onClick={toggleAll}
              className="text-sm text-blue-600 dark:text-blue-400 hover:underline"
            >
              {suggestions.every((s) => s.selected) ? "Deselect All" : "Select All"}
            </button>
            <span className="text-sm text-gray-500">
              {selectedCount} of {suggestions.length} selected
            </span>
          </div>

          <div className="space-y-3">
            {suggestions.map((suggestion, index) => {
              const lp = suggestion.listingPreview;
              const estPriceStr = lp?.price != null ? `$${lp.price.toFixed(2)}` : null;
              const estSizeStr = lp?.weight && lp?.unit ? `${lp.weight} ${lp.unit}` : null;

              return (
                <label
                  key={`${suggestion.name}-${index}`}
                  className={`flex items-start gap-3 p-4 border rounded-lg cursor-pointer transition-colors ${
                    suggestion.selected
                      ? "border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-900/20"
                      : "border-gray-200 dark:border-gray-700"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={suggestion.selected}
                    onChange={() => toggleSelection(index)}
                    className="mt-1"
                    disabled={researching}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-gray-900 dark:text-white">
                        {suggestion.name}
                      </span>
                      {suggestion.alreadyInDb && (
                        <span
                          title={
                            suggestion.matchedExistingName
                              ? `Matches existing product: ${suggestion.matchedExistingName}`
                              : "Already in DB"
                          }
                          className="text-xs px-2 py-0.5 rounded bg-yellow-100 dark:bg-yellow-900/40 text-yellow-800 dark:text-yellow-300 font-medium"
                        >
                          Already in DB
                          {suggestion.matchedExistingName &&
                          suggestion.matchedExistingName.toLowerCase() !==
                            suggestion.name.toLowerCase()
                            ? ` (${suggestion.matchedExistingName})`
                            : ""}
                        </span>
                      )}
                      {suggestion.amazonAsin && (
                        <span className="text-xs px-2 py-0.5 rounded bg-green-100 dark:bg-green-900/40 text-green-800 dark:text-green-300 font-mono">
                          ASIN: {suggestion.amazonAsin}
                        </span>
                      )}
                      {(estPriceStr || estSizeStr) && (
                        <span className="text-xs px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-900/40 text-sky-800 dark:text-sky-300">
                          {[estPriceStr, estSizeStr].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </div>
                    <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                      {[
                        suggestion.key_attribute || suggestion.steel_type,
                        suggestion.origin,
                        suggestion.approximate_price,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                    <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                      {suggestion.summary}
                    </p>
                    {suggestion.amazonUrl && isSafeHttpUrl(suggestion.amazonUrl) && (
                      <a
                        href={suggestion.amazonUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className={`inline-flex items-center gap-1 text-xs mt-2 ${
                          suggestion.amazonUrlDirect
                            ? "text-orange-600 dark:text-orange-400 hover:underline font-medium"
                            : "text-gray-400 dark:text-gray-500 hover:underline italic"
                        }`}
                      >
                        {suggestion.amazonUrlDirect
                          ? "Tagged Amazon Product Link ↗ (auto-saved on draft)"
                          : "Search Amazon ↗"}
                      </a>
                    )}
                  </div>
                </label>
              );
            })}
          </div>

          {/* Research & Draft Automation Controls */}
          <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-800/40 p-4 space-y-4">
            <ModelSelector
              task="research"
              value={researchModelId}
              onChange={(id) => setResearchModelId(id)}
              disabled={researching}
              label="Draft Research & Rating Model"
            />

            <label className="flex items-center gap-2.5 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoFetchImages}
                onChange={(e) => setAutoFetchImages(e.target.checked)}
                disabled={researching}
              />
              <span>
                Auto-fetch best product image to Cloudinary{" "}
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  (1 verified photo per draft + price, weight/size &amp; sources)
                </span>
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={handleResearchAll}
                disabled={researching || selectedCount === 0}
                className="btn btn-primary"
              >
                {researching
                  ? `Researching ${progress?.current} of ${progress?.total}...`
                  : `Research & Save ${selectedCount} Draft${selectedCount !== 1 ? "s" : ""}`}
              </button>
              {progress && (
                <span className="text-sm text-gray-500">
                  {progress.currentName} (fetching sources, price &amp; image...)
                </span>
              )}
            </div>

            {researching && progress && (
              <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                <div
                  className="bg-blue-600 h-2 rounded-full transition-all"
                  style={{ width: `${(progress.current / progress.total) * 100}%` }}
                />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
