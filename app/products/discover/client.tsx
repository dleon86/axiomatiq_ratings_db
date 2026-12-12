"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DiscoveryPanel, BatchResearchItem } from "@/components/DiscoveryPanel";

interface DiscoverPageClientProps {
  niches: { id: number; name: string; slug: string; display_name: string | null }[];
  amazonNetworkId: number | null;
}

export function DiscoverPageClient({ niches, amazonNetworkId }: DiscoverPageClientProps) {
  const router = useRouter();
  const [nicheId, setNicheId] = useState(niches[0]?.id ?? 0);
  const [saving, setSaving] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [failedNames, setFailedNames] = useState<string[]>([]);

  const selectedNiche = niches.find((n) => n.id === nicheId);

  const handleBatchComplete = async (results: BatchResearchItem[]) => {
    setSaving(true);
    setFailedNames([]);
    let count = 0;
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
        sources?: { url: string; title: string }[];
      };

      const ratings: Record<string, number> = {};
      if (research.ratings && typeof research.ratings === "object") {
        for (const [key, value] of Object.entries(research.ratings)) {
          if (value && typeof value.score === "number") {
            ratings[key] = value.score;
          }
        }
      }

      // Auto-attach discovered direct Amazon affiliate listing (PAAPI-free workaround!)
      const listings =
        amazonNetworkId && item.amazonUrlDirect && item.amazonUrl
          ? [
              {
                network_id: amazonNetworkId,
                external_id: item.amazonAsin || null,
                affiliate_url: item.amazonUrl,
                current_price: null,
                weight: null,
                unit: null,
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
            cloudinary_url: "",
            images: [],
            status: "draft",
            research_data: {
              summary: research.summary || "",
              consensus: research.consensus || [],
              differing_views: research.differing_views || [],
              sources: research.sources || [],
              ratings: research.ratings || {},
              generated_at: new Date().toISOString(),
            },
            listings,
          }),
        });

        if (response.ok) {
          count++;
        } else {
          failed.push(item.name);
        }
      } catch {
        failed.push(item.name);
      }
    }

    setSavedCount(count);
    setFailedNames(failed);
    setSaving(false);
  };

  if (savedCount > 0 || failedNames.length > 0) {
    return (
      <div className="card text-center py-12 space-y-4">
        <h3 className="text-lg font-medium text-gray-900 dark:text-white">
          {savedCount} draft product{savedCount !== 1 ? "s" : ""} created
        </h3>
        <p className="text-gray-500 dark:text-gray-400">
          Direct Amazon affiliate links &amp; ASINs found during discovery were attached automatically. Review, add images/prices, and publish from Drafts.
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
              setSavedCount(0);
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
