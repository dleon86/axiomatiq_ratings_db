"use client";

import { useState } from "react";

interface Suggestion {
  name: string;
  brand: string;
  model: string;
  approximate_price: string;
  steel_type: string;
  summary: string;
  selected: boolean;
  amazonUrl?: string;
  amazonUrlDirect?: boolean;
}

interface ResearchProgress {
  current: number;
  total: number;
  currentName: string;
}

interface DiscoveryPanelProps {
  nicheId: number;
  onBatchComplete: (results: Array<{ name: string; researchResult: unknown }>) => void;
}

export function DiscoveryPanel({ nicheId, onBatchComplete }: DiscoveryPanelProps) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [researching, setResearching] = useState(false);
  const [progress, setProgress] = useState<ResearchProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDiscover = async () => {
    if (!query.trim()) return;
    setDiscovering(true);
    setError(null);
    setSuggestions([]);

    try {
      const response = await fetch("/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, nicheId }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Discovery failed");
      }

      const data = await response.json();
      setSuggestions(
        data.suggestions.map((s: Omit<Suggestion, "selected">) => ({ ...s, selected: true }))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Discovery failed");
    } finally {
      setDiscovering(false);
    }
  };

  const toggleSelection = (index: number) => {
    setSuggestions(prev =>
      prev.map((s, i) => i === index ? { ...s, selected: !s.selected } : s)
    );
  };

  const toggleAll = () => {
    const allSelected = suggestions.every(s => s.selected);
    setSuggestions(prev => prev.map(s => ({ ...s, selected: !allSelected })));
  };

  const handleResearchAll = async () => {
    const selected = suggestions.filter(s => s.selected);
    if (selected.length === 0) return;

    setResearching(true);
    setError(null);
    const results: Array<{ name: string; researchResult: unknown }> = [];

    for (let i = 0; i < selected.length; i++) {
      setProgress({ current: i + 1, total: selected.length, currentName: selected[i].name });

      try {
        const response = await fetch("/api/research", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productName: selected[i].name, nicheId }),
        });

        if (response.ok) {
          const researchResult = await response.json();
          results.push({ name: selected[i].name, researchResult });
        } else {
          results.push({ name: selected[i].name, researchResult: null });
        }
      } catch {
        results.push({ name: selected[i].name, researchResult: null });
      }
    }

    setResearching(false);
    setProgress(null);
    onBatchComplete(results);
  };

  const selectedCount = suggestions.filter(s => s.selected).length;

  return (
    <div className="space-y-6">
      {/* Search Input */}
      <div className="flex gap-3">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleDiscover()}
          placeholder='e.g., "best Japanese gyutos under $200"'
          className="flex-1"
          disabled={discovering || researching}
        />
        <button
          type="button"
          onClick={handleDiscover}
          disabled={discovering || researching || !query.trim()}
          className="btn btn-primary"
        >
          {discovering ? "Discovering..." : "Discover"}
        </button>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        </div>
      )}

      {/* Suggestions */}
      {suggestions.length > 0 && (
        <>
          <div className="flex justify-between items-center">
            <button type="button" onClick={toggleAll} className="text-sm text-blue-600 dark:text-blue-400 hover:underline">
              {suggestions.every(s => s.selected) ? "Deselect All" : "Select All"}
            </button>
            <span className="text-sm text-gray-500">{selectedCount} of {suggestions.length} selected</span>
          </div>

          <div className="space-y-3">
            {suggestions.map((suggestion, index) => (
              <label
                key={index}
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
                <div className="flex-1">
                  <div className="font-medium text-gray-900 dark:text-white">{suggestion.name}</div>
                  <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                    {suggestion.steel_type} &middot; {suggestion.approximate_price}
                  </div>
                  <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">{suggestion.summary}</p>
                  {suggestion.amazonUrl && (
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
                      {suggestion.amazonUrlDirect ? "Amazon ↗" : "Search Amazon ↗"}
                    </a>
                  )}
                </div>
              </label>
            ))}
          </div>

          {/* Batch Research Button */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={handleResearchAll}
              disabled={researching || selectedCount === 0}
              className="btn btn-primary"
            >
              {researching
                ? `Researching ${progress?.current} of ${progress?.total}...`
                : `Research & Rate ${selectedCount} Product${selectedCount !== 1 ? "s" : ""}`}
            </button>
            {progress && (
              <span className="text-sm text-gray-500">
                {progress.currentName}
              </span>
            )}
          </div>

          {/* Progress Bar */}
          {researching && progress && (
            <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
              <div
                className="bg-blue-600 h-2 rounded-full transition-all"
                style={{ width: `${(progress.current / progress.total) * 100}%` }}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
