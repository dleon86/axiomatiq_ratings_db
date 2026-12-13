"use client";

import { useState } from "react";
import { ConfidenceLevel } from "./RatingInput";
import { isSafeHttpUrl } from "@/lib/amazon";
import { ModelSelector } from "./ModelSelector";
import type { ResearchData, ResearchSource } from "@/lib/db";
import type { ListingEstimate } from "@/lib/listing-parser";

export interface ResearchPanelResult {
  ratings: Record<string, { score: number; confidence: ConfidenceLevel }>;
  summary: string;
  consensus?: string[];
  differing_views?: string[];
  types?: string[];
  origin?: string;
  tasting_notes: string;
  pairing_suggestions: string;
  sources: ResearchSource[];
  searchQuery?: string;
  listing_estimate?: ListingEstimate;
  autoImages?: Array<{ url: string; publicId: string; sort_order: number }>;
  imageAutoFetchNote?: string;
  modelId?: string;
  modelName?: string;
  usage?: { inputTokens: number; outputTokens: number; estimatedCostUsd: number };
}

interface ResearchPanelProps {
  productName: string;
  nicheId: number;
  initialResearchData?: ResearchData | null;
  hasImages?: boolean;
  onResearchComplete: (result: ResearchPanelResult) => void;
  onSourcesChange?: (sources: ResearchSource[]) => void;
  disabled?: boolean;
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return url;
  }
}

export function ResearchPanel({
  productName,
  nicheId,
  initialResearchData,
  hasImages,
  onResearchComplete,
  onSourcesChange,
  disabled,
}: ResearchPanelProps) {
  const [modelId, setModelId] = useState<string>("");
  const [autoFetchImage, setAutoFetchImage] = useState(!hasImages);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [freshNote, setFreshNote] = useState<string | null>(null);
  const [expandedSnippets, setExpandedSnippets] = useState<Record<number, boolean>>({});
  const [addingSource, setAddingSource] = useState(false);
  const [newSourceTitle, setNewSourceTitle] = useState("");
  const [newSourceUrl, setNewSourceUrl] = useState("");

  const runResearch = async () => {
    if (!productName.trim()) {
      setError("Enter a product name first");
      return;
    }

    setLoading(true);
    setError(null);
    setFreshNote(null);

    try {
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productName: productName.trim(),
          nicheId,
          modelId: modelId || undefined,
          autoFetchImages: autoFetchImage && !hasImages,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Research failed");
      }

      const typed = data as ResearchPanelResult;
      if (typed.autoImages && typed.autoImages.length > 0) {
        setFreshNote(`Auto-uploaded ${typed.autoImages.length} product image to Cloudinary.`);
      } else if (typed.imageAutoFetchNote) {
        setFreshNote(typed.imageAutoFetchNote);
      }

      onResearchComplete(typed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  const sources = (initialResearchData?.sources || []).filter(
    (s) => s && typeof s.url === "string" && isSafeHttpUrl(s.url)
  );

  const handleAddSource = () => {
    const trimmedUrl = newSourceUrl.trim();
    if (!isSafeHttpUrl(trimmedUrl)) {
      setError("Enter a valid http:// or https:// URL");
      return;
    }
    setError(null);
    const next: ResearchSource[] = [
      ...sources,
      {
        url: trimmedUrl,
        title: newSourceTitle.trim() || getHostname(trimmedUrl),
        domain: getHostname(trimmedUrl),
        accessed: new Date().toISOString(),
      },
    ];
    onSourcesChange?.(next);
    setNewSourceTitle("");
    setNewSourceUrl("");
    setAddingSource(false);
  };

  const handleRemoveSource = (idx: number) => {
    const next = sources.filter((_, i) => i !== idx);
    onSourcesChange?.(next);
  };

  const toggleSnippet = (idx: number) => {
    setExpandedSnippets((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const estimate = initialResearchData?.listing_estimate;

  return (
    <div className="space-y-4">
      <ModelSelector
        task="research"
        value={modelId}
        onChange={(id) => setModelId(id)}
        disabled={disabled || loading}
        label="Research & Rating Model"
      />

      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={runResearch}
          disabled={disabled || loading || !productName.trim()}
          className="btn btn-secondary flex items-center gap-2"
        >
          {loading ? (
            <>
              <svg
                className="animate-spin h-4 w-4"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
              Researching...
            </>
          ) : (
            <>
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
              {initialResearchData ? "Re-run Research & Rate" : "Research & Rate"}
            </>
          )}
        </button>

        {!hasImages && (
          <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoFetchImage}
              onChange={(e) => setAutoFetchImage(e.target.checked)}
              disabled={disabled || loading}
            />
            Auto-fetch product image
          </label>
        )}

        {!productName.trim() && (
          <span className="text-sm text-gray-500">Enter product name first</span>
        )}
      </div>

      {freshNote && (
        <p className="text-xs text-emerald-700 dark:text-emerald-400">{freshNote}</p>
      )}

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        </div>
      )}

      {/* Persisted Research & Verification Sources Dossier */}
      {initialResearchData && (
        <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-blue-800 dark:text-blue-300">
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
              <span className="font-semibold text-sm">Saved Research &amp; Verification Dossier</span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500 dark:text-gray-400">
              {initialResearchData.model_name && (
                <span className="px-2 py-0.5 rounded bg-white/80 dark:bg-gray-800 border border-blue-200 dark:border-blue-800">
                  {initialResearchData.model_name}
                </span>
              )}
              {initialResearchData.usage && (
                <span className="font-mono">
                  ${initialResearchData.usage.estimatedCostUsd.toFixed(4)}
                </span>
              )}
              {initialResearchData.generated_at && (
                <span>
                  {new Date(initialResearchData.generated_at).toLocaleDateString()}
                </span>
              )}
            </div>
          </div>

          {initialResearchData.summary && (
            <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">
              {initialResearchData.summary}
            </p>
          )}

          {/* Extracted Price & Volume/Size Callout */}
          {estimate && (estimate.price != null || estimate.weight) && (
            <div className="rounded-md bg-white/80 dark:bg-gray-900/50 border border-sky-200 dark:border-sky-800 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-gray-800 dark:text-gray-200">
                <span className="font-semibold text-sky-700 dark:text-sky-300">
                  AI Listing Estimate:
                </span>
                {estimate.price != null && (
                  <span className="font-mono font-semibold">${estimate.price.toFixed(2)}</span>
                )}
                {estimate.weight && estimate.unit && (
                  <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900/40 text-sky-800 dark:text-sky-300">
                    {estimate.weight} {estimate.unit}
                  </span>
                )}
                {estimate.pack_info && (
                  <span className="text-gray-500 dark:text-gray-400">({estimate.pack_info})</span>
                )}
              </div>
              {estimate.source_note && (
                <span className="text-[11px] text-gray-500 dark:text-gray-400">
                  {estimate.source_note}
                </span>
              )}
            </div>
          )}

          {initialResearchData.consensus && initialResearchData.consensus.length > 0 && (
            <div className="text-xs text-gray-700 dark:text-gray-300 space-y-1">
              <span className="font-semibold text-gray-900 dark:text-white">Reviewer Consensus:</span>
              <ul className="list-disc pl-5 space-y-0.5">
                {initialResearchData.consensus.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          )}

          {initialResearchData.differing_views && initialResearchData.differing_views.length > 0 && (
            <div className="text-xs text-gray-700 dark:text-gray-300 space-y-1">
              <span className="font-semibold text-gray-900 dark:text-white">Differing Views / Trade-offs:</span>
              <ul className="list-disc pl-5 space-y-0.5">
                {initialResearchData.differing_views.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Verification Sources Section */}
          <div className="space-y-2 pt-2 border-t border-blue-200/70 dark:border-blue-800/70">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-blue-900 dark:text-blue-200">
                Verification Sources ({sources.length})
              </h3>
              {onSourcesChange && (
                <button
                  type="button"
                  onClick={() => setAddingSource((s) => !s)}
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {addingSource ? "Cancel" : "+ Add Source URL"}
                </button>
              )}
            </div>

            {addingSource && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-white dark:bg-gray-800 p-2.5 rounded-lg border border-gray-200 dark:border-gray-700">
                <input
                  type="text"
                  value={newSourceTitle}
                  onChange={(e) => setNewSourceTitle(e.target.value)}
                  placeholder="Source title (optional)"
                  className="text-xs"
                />
                <input
                  type="url"
                  value={newSourceUrl}
                  onChange={(e) => setNewSourceUrl(e.target.value)}
                  placeholder="https://..."
                  className="text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddSource}
                  className="btn btn-primary text-xs"
                >
                  Save Source
                </button>
              </div>
            )}

            {sources.length === 0 ? (
              <p className="text-xs text-gray-500 dark:text-gray-400 italic">
                No web sources recorded yet. Run Research &amp; Rate or add a reference URL manually.
              </p>
            ) : (
              <div className="space-y-2">
                {sources.map((src, idx) => {
                  const host = src.domain || getHostname(src.url);
                  const expanded = Boolean(expandedSnippets[idx]);

                  return (
                    <div
                      key={`${src.url}-${idx}`}
                      className="rounded-lg bg-white dark:bg-gray-900/70 border border-gray-200 dark:border-gray-700 p-2.5 text-xs space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 font-mono text-[10px]">
                              {host}
                            </span>
                            {src.isTrusted && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 font-semibold text-[10px]">
                                Trusted Source
                              </span>
                            )}
                          </div>
                          <a
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block font-medium text-blue-600 dark:text-blue-400 hover:underline break-words"
                          >
                            {src.title || src.url} ↗
                          </a>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {src.snippet && (
                            <button
                              type="button"
                              onClick={() => toggleSnippet(idx)}
                              className="text-[11px] text-gray-500 hover:text-gray-800 dark:hover:text-gray-200"
                            >
                              {expanded ? "Hide excerpt" : "Excerpt"}
                            </button>
                          )}
                          {onSourcesChange && (
                            <button
                              type="button"
                              onClick={() => handleRemoveSource(idx)}
                              aria-label="Remove source"
                              className="text-gray-400 hover:text-red-500"
                            >
                              &times;
                            </button>
                          )}
                        </div>
                      </div>

                      {src.snippet && expanded && (
                        <p className="text-gray-600 dark:text-gray-400 bg-gray-50 dark:bg-gray-800/70 rounded p-2 leading-relaxed">
                          &ldquo;{src.snippet}&rdquo;
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
