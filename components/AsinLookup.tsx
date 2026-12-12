"use client";

import { useState } from "react";

interface ParsedAmazonLink {
  asin: string;
  affiliateUrl: string;
  partnerTag: string;
}

interface AsinLookupProps {
  onLinkBuilt: (info: ParsedAmazonLink) => void;
  disabled?: boolean;
}

export function AsinLookup({ onLinkBuilt, disabled }: AsinLookupProps) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleBuildLink = async () => {
    if (!input.trim()) return;

    setLoading(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const response = await fetch("/api/amazon/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: input.trim() }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not extract ASIN from link");
      }

      onLinkBuilt(data as ParsedAmazonLink);
      setSuccessMsg(`Extracted ASIN ${data.asin} and tagged affiliate URL (${data.partnerTag}).`);
      setInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to parse Amazon link");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
          Paste Amazon URL, amzn.to link, or ASIN
        </label>
        <span className="text-xs px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300">
          PAAPI-free mode
        </span>
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="https://www.amazon.com/dp/B08N5WRWNW or https://amzn.to/... or B08N5WRWNW"
          disabled={disabled || loading}
          className="flex-1"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleBuildLink();
            }
          }}
        />
        <button
          type="button"
          onClick={handleBuildLink}
          disabled={disabled || loading || !input.trim()}
          className="btn btn-secondary whitespace-nowrap"
        >
          {loading ? "Extracting..." : "Build Affiliate Link"}
        </button>
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        Extracts the 10-character ASIN, resolves amzn.to short links, and populates a clean tagged Amazon US listing below. Enter price/weight manually until PAAPI unlocks.
      </p>
      {successMsg && (
        <p className="text-sm text-green-600 dark:text-green-400">{successMsg}</p>
      )}
      {error && (
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
      )}
    </div>
  );
}
