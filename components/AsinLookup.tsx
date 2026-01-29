"use client";

import { useState } from "react";

interface ProductInfo {
  asin: string;
  title: string;
  price: number | null;
  currency: string | null;
  imageUrl: string | null;
  detailPageUrl: string;
  features: string[];
  weight: string | null;
  unit: string | null;
}

interface AsinLookupProps {
  onProductFound: (product: ProductInfo) => void;
  disabled?: boolean;
}

export function AsinLookup({ onProductFound, disabled }: AsinLookupProps) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLookup = async () => {
    if (!input.trim()) return;

    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/paapi/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: input.trim() }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to look up product");
      }

      const product = await response.json();
      onProductFound(product);
      setInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
        ASIN or Amazon URL
      </label>
      <div className="flex space-x-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Enter ASIN (e.g., B08N5WRWNW) or Amazon product URL"
          disabled={disabled || loading}
          className="flex-1"
          onKeyDown={(e) => e.key === "Enter" && handleLookup()}
        />
        <button
          type="button"
          onClick={handleLookup}
          disabled={disabled || loading || !input.trim()}
          className="btn btn-secondary whitespace-nowrap"
        >
          {loading ? (
            <span className="flex items-center">
              <svg className="animate-spin -ml-1 mr-2 h-4 w-4" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              Looking up...
            </span>
          ) : (
            "Look Up"
          )}
        </button>
      </div>
      {error && (
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
      )}
    </div>
  );
}
