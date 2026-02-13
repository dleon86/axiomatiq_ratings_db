"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DiscoveryPanel } from "@/components/DiscoveryPanel";

interface DiscoverPageClientProps {
  niches: { id: number; name: string; display_name: string | null }[];
}

export function DiscoverPageClient({ niches }: DiscoverPageClientProps) {
  const router = useRouter();
  const [nicheId, setNicheId] = useState(niches[0]?.id ?? 0);
  const [saving, setSaving] = useState(false);
  const [savedCount, setSavedCount] = useState(0);

  const handleBatchComplete = async (
    results: Array<{ name: string; researchResult: unknown }>
  ) => {
    setSaving(true);
    let count = 0;

    for (const { name, researchResult } of results) {
      if (!researchResult) continue;

      const research = researchResult as {
        ratings: Record<string, { score: number; confidence: string }>;
        types?: string[];
        tasting_notes?: string;
        pairing_suggestions?: string;
        summary?: string;
        sources?: { url: string; title: string }[];
      };

      // Extract scores from rated results
      const ratings: Record<string, number> = {};
      for (const [key, value] of Object.entries(research.ratings)) {
        ratings[key] = value.score;
      }

      try {
        const response = await fetch("/api/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            niche_id: nicheId,
            name,
            type: research.types || [],
            origin: "",
            ratings,
            tasting_notes: research.tasting_notes || "",
            pairing_suggestions: research.pairing_suggestions || "",
            cloudinary_url: "",
            images: [],
            status: "draft",
            research_data: {
              summary: research.summary || "",
              sources: research.sources || [],
              ratings: research.ratings,
              generated_at: new Date().toISOString(),
            },
          }),
        });

        if (response.ok) count++;
      } catch {
        // Continue with next product
      }
    }

    setSavedCount(count);
    setSaving(false);
  };

  if (savedCount > 0) {
    return (
      <div className="card text-center py-12">
        <h3 className="text-lg font-medium text-gray-900 dark:text-white">
          {savedCount} draft product{savedCount !== 1 ? "s" : ""} created
        </h3>
        <p className="mt-2 text-gray-500 dark:text-gray-400">
          Review and publish them from the products list.
        </p>
        <div className="flex justify-center gap-3 mt-4">
          <button
            onClick={() => router.push("/products?status=draft")}
            className="btn btn-primary"
          >
            View Drafts
          </button>
          <button
            onClick={() => { setSavedCount(0); }}
            className="btn btn-secondary"
          >
            Discover More
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Niche Selector */}
      <div className="card">
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
          Niche
        </label>
        <select value={nicheId} onChange={(e) => setNicheId(parseInt(e.target.value))}>
          {niches.map((niche) => (
            <option key={niche.id} value={niche.id}>
              {niche.display_name || niche.name}
            </option>
          ))}
        </select>
      </div>

      {/* Discovery Panel */}
      <div className="card">
        <h2 className="text-lg font-semibold mb-4">
          {saving ? "Saving draft products..." : "What are you looking for?"}
        </h2>
        <DiscoveryPanel nicheId={nicheId} onBatchComplete={handleBatchComplete} />
      </div>
    </div>
  );
}
