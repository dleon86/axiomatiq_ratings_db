"use client";

import { useState } from "react";
import { ConfidenceLevel } from "./RatingInput";
import { isSafeHttpUrl } from "@/lib/amazon";

export interface ResearchPanelResult {
  ratings: Record<string, { score: number; confidence: ConfidenceLevel }>;
  summary: string;
  consensus?: string[];
  differing_views?: string[];
  types?: string[];
  origin?: string;
  tasting_notes: string;
  pairing_suggestions: string;
  sources: { url: string; title: string }[];
}

interface ResearchPanelProps {
  productName: string;
  nicheId: number;
  onResearchComplete: (result: ResearchPanelResult) => void;
  disabled?: boolean;
}

export function ResearchPanel({
  productName,
  nicheId,
  onResearchComplete,
  disabled,
}: ResearchPanelProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ResearchPanelResult | null>(null);

  const runResearch = async () => {
    if (!productName.trim()) {
      setError("Enter a product name first");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productName: productName.trim(), nicheId }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Research failed");
      }

      setResult(data as ResearchPanelResult);
      onResearchComplete(data as ResearchPanelResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  const safeSources = (result?.sources || []).filter((s) => isSafeHttpUrl(s.url));

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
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
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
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
              Research &amp; Rate
            </>
          )}
        </button>
        {!productName.trim() && (
          <span className="text-sm text-gray-500">Enter product name first</span>
        )}
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        </div>
      )}

      {result && (
        <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4 space-y-3">
          <div className="flex items-center gap-2 text-blue-800 dark:text-blue-300">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <span className="font-medium">AI Research Complete</span>
          </div>
          {result.summary && (
            <p className="text-sm text-gray-700 dark:text-gray-300">{result.summary}</p>
          )}
          {result.consensus && result.consensus.length > 0 && (
            <div className="text-xs text-gray-600 dark:text-gray-300">
              <span className="font-semibold">Consensus:</span> {result.consensus.join(" · ")}
            </div>
          )}
          {safeSources.length > 0 && (
            <div className="text-xs text-gray-500 dark:text-gray-400">
              <span className="font-medium">Sources:</span>{" "}
              {safeSources.map((s, i) => (
                <span key={`${s.url}-${i}`}>
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {s.title || s.url}
                  </a>
                  {i < safeSources.length - 1 && ", "}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
