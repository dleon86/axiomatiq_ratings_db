"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DiscoveryPanel, BatchResearchItem } from "@/components/DiscoveryPanel";
import type { ResearchSource } from "@/lib/db";
import type { ListingEstimate } from "@/lib/listing-parser";

interface DiscoverPageClientProps {
  niches: { id: number; name: string; slug: string; display_name: string | null }[];
  amazonNetworkId: number | null;
}

interface BatchSummaryStats {
  savedCount: number;
  withImages: number;
  withPrices: number;
  withSources: number;
  totalCostUsd: number;
}

export function DiscoverPageClient({ niches, amazonNetworkId }: DiscoverPageClientProps) {
  const router = useRouter();
  const [nicheId, setNicheId] = useState(niches[0]?.id ?? 0);
  const [saving, setSaving] = useState(false);
  const [stats, setStats] = useState<BatchSummaryStats | null>(null);
  const [failedNames, setFailedNames] = useState<string[]>([]);

  const selectedNiche = niches.find((n) => n.id === nicheId);

  const handleBatchComplete = async (results: BatchResearchItem[]) => {
    setSaving(true);
    setFailedNames([]);

    let savedCount = 0;
    let withImages = 0;
    let withPrices = 0;
    let withSources = 0;
    let totalCostUsd = 0;
    const failed: string[] = [];

    for (const item of results) {
      if (!item.researchResult) {
        failed.push(item.error ? `${item.name} (${item.error})` : item.name);
        continue;
      }

      const research = item.researchResult as {
        ratings?: Record<string, { score: number; confidence: string }>;
        types?: string[];
        origin?: string;
        tasting_notes?: string;
        pairing_suggestions?: string;
        summary?: string;
        consensus?: string[];
        differing_views?: string[];
        sources?: ResearchSource[];
        searchQuery?: string;
        listing_estimate?: ListingEstimate;
        autoImages?: Array<{ url: string; publicId: string; sort_order: number }>;
        modelId?: string;
        modelName?: string;
        usage?: { inputTokens: number; outputTokens: number; estimatedCostUsd: number };
      };

      const ratings: Record<string, number> = {};
      if (research.ratings && typeof research.ratings === "object") {
        for (const [key, value] of Object.entries(research.ratings)) {
          if (value && typeof value.score === "number") {
            ratings[key] = value.score;
          }
        }
      }

      const estimate = research.listing_estimate || item.listingPreview;
      const autoImages = Array.isArray(research.autoImages) ? research.autoImages : [];
      const sources = Array.isArray(research.sources) ? research.sources : [];

      // Auto-attach discovered Amazon affiliate listing with extracted price & weight/unit
      const listings =
        amazonNetworkId && item.amazonUrlDirect && item.amazonUrl
          ? [
              {
                network_id: amazonNetworkId,
                external_id: item.amazonAsin || null,
                affiliate_url: item.amazonUrl,
                current_price: estimate?.price ?? null,
                weight: estimate?.weight ?? null,
                unit: estimate?.unit ?? null,
              },
            ]
          : [];

      try {
        const response = await fetch("/api/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            niche_id: nicheId,
            name: item.name,
            type: research.types || [],
            origin: research.origin || item.origin || "",
            ratings,
            tasting_notes: research.tasting_notes || "",
            pairing_suggestions: research.pairing_suggestions || "",
            cloudinary_url: autoImages[0]?.url || "",
            images: autoImages,
            status: "draft",
            on_conflict: "skip",
            research_data: {
              summary: research.summary || "",
              consensus: research.consensus || [],
              differing_views: research.differing_views || [],
              sources,
              ratings: research.ratings || {},
              search_query: research.searchQuery,
              model_used: research.modelId,
              model_name: research.modelName,
              usage: research.usage,
              listing_estimate: estimate,
              generated_at: new Date().toISOString(),
            },
            listings,
          }),
        });

        if (response.ok) {
          savedCount++;
          if (autoImages.length > 0) withImages++;
          if (estimate?.price != null || estimate?.weight) withPrices++;
          if (sources.length > 0) withSources++;
          if (research.usage?.estimatedCostUsd) {
            totalCostUsd += research.usage.estimatedCostUsd;
          }
        } else {
          failed.push(item.name);
        }
      } catch {
        failed.push(item.name);
      }
    }

    setStats({ savedCount, withImages, withPrices, withSources, totalCostUsd });
    setFailedNames(failed);
    setSaving(false);
  };

  if ((stats && stats.savedCount > 0) || failedNames.length > 0) {
    return (
      <div className="card text-center py-10 space-y-4">
        <h3 className="text-lg font-medium text-gray-900 dark:text-white">
          {stats?.savedCount ?? 0} draft product{(stats?.savedCount ?? 0) !== 1 ? "s" : ""} created
        </h3>
        {stats && stats.savedCount > 0 && (
          <div className="flex flex-wrap justify-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300">
              Images auto-fetched: {stats.withImages}/{stats.savedCount}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-sky-100 dark:bg-sky-900/40 text-sky-800 dark:text-sky-300">
              Price / size populated: {stats.withPrices}/{stats.savedCount}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-indigo-100 dark:bg-indigo-900/40 text-indigo-800 dark:text-indigo-300">
              Verified sources saved: {stats.withSources}/{stats.savedCount}
            </span>
            {stats.totalCostUsd > 0 && (
              <span className="px-2.5 py-1 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 font-mono">
                Est. AI cost: ${stats.totalCostUsd.toFixed(4)}
              </span>
            )}
          </div>
        )}
        <p className="text-sm text-gray-500 dark:text-gray-400 max-w-xl mx-auto">
          Open each draft to verify its saved sources, price/size estimate, and image before publishing.
        </p>
        {failedNames.length > 0 && (
          <p className="text-sm text-red-600 dark:text-red-400">
            Could not research/save: {failedNames.join(", ")}
          </p>
        )}
        <div className="flex justify-center gap-3 pt-2">
          <button
            onClick={() => router.push(`/products?niche=${nicheId}&status=draft`)}
            className="btn btn-primary"
          >
            Review Drafts
          </button>
          <button
            onClick={() => {
              setStats(null);
              setFailedNames([]);
            }}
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
      <div className="card">
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
          Niche
        </label>
        <select
          value={nicheId}
          onChange={(e) => setNicheId(parseInt(e.target.value, 10))}
        >
          {niches.map((niche) => (
            <option key={niche.id} value={niche.id}>
              {niche.display_name || niche.name}
            </option>
          ))}
        </select>
      </div>

      <div className="card">
        <h2 className="text-lg font-semibold mb-4">
          {saving ? "Saving draft products..." : "What are you looking for?"}
        </h2>
        <DiscoveryPanel
          nicheId={nicheId}
          nicheSlug={selectedNiche?.slug || ""}
          onBatchComplete={handleBatchComplete}
        />
      </div>
    </div>
  );
}
