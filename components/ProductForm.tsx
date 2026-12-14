"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Product, RatingRubric, Niche, AffiliateNetwork, ResearchData, ResearchSource } from "@/lib/db";
import { getPartnerTag, slugify } from "@/lib/amazon";
import { validatePublishReadiness } from "@/lib/validation";
import { RatingInput, ConfidenceLevel } from "./RatingInput";
import { AsinLookup } from "./AsinLookup";
import { ResearchPanel, ResearchPanelResult } from "./ResearchPanel";
import { ImageGallery, ProductImage } from "./ImageGallery";
import { TypeComboBox } from "./TypeComboBox";

interface ProductFormProps {
  product?: Product & {
    listings?: Array<{
      id: number;
      network_id: number;
      network_name: string;
      external_id: string | null;
      affiliate_url: string | null;
      current_price: number | null;
      weight: string | null;
      unit: string | null;
    }>;
  };
  niches: Niche[];
  networks: AffiliateNetwork[];
  initialNicheId?: number;
}

interface ListingFormData {
  id?: number;
  network_id: number;
  external_id: string;
  affiliate_url: string;
  current_price: string;
  weight: string;
  unit: string;
}

function getInitialImages(product?: Product): ProductImage[] {
  if (Array.isArray(product?.images) && product.images.length > 0) {
    return product.images;
  }
  if (product?.cloudinary_url) {
    return [{ url: product.cloudinary_url, publicId: "", sort_order: 0 }];
  }
  return [];
}

export function ProductForm({ product, niches, networks, initialNicheId }: ProductFormProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [fetchingListing, setFetchingListing] = useState(false);
  const [listingNotice, setListingNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rubrics, setRubrics] = useState<RatingRubric[]>([]);

  const [formData, setFormData] = useState({
    niche_id: product?.niche_id || initialNicheId || (niches[0]?.id ?? 0),
    name: product?.name || "",
    type: Array.isArray(product?.type) ? product.type : [],
    origin: product?.origin || "",
    tasting_notes: product?.tasting_notes || "",
    pairing_suggestions: product?.pairing_suggestions || "",
    cloudinary_url: product?.cloudinary_url || "",
    images: getInitialImages(product),
    status: (product?.status || "draft") as "draft" | "published",
    ratings: (product?.ratings || {}) as Record<string, number>,
    research_data: (product?.research_data || null) as ResearchData | null,
  });

  const [listings, setListings] = useState<ListingFormData[]>(
    product?.listings?.map((l) => ({
      id: l.id,
      network_id: l.network_id,
      external_id: l.external_id || "",
      affiliate_url: l.affiliate_url || "",
      current_price: l.current_price != null ? String(l.current_price) : "",
      weight: l.weight || "",
      unit: l.unit || "",
    })) || []
  );

  const [ratingConfidence, setRatingConfidence] = useState<Record<string, ConfidenceLevel>>({});

  const selectedNiche = niches.find((n) => n.id === formData.niche_id);
  const descriptionLabel = selectedNiche?.description_field_label || "Tasting Notes";
  const pairingLabel = selectedNiche?.pairing_field_label || "Pairing Suggestions";
  const partnerTag = getPartnerTag();

  const readiness = validatePublishReadiness({
    name: formData.name,
    type: formData.type,
    origin: formData.origin,
    tasting_notes: formData.tasting_notes,
    images: formData.images,
    cloudinary_url: formData.cloudinary_url,
    ratings: formData.ratings,
    rubrics,
    listings,
  });

  useEffect(() => {
    if (formData.niche_id) {
      fetch(`/api/niches/${formData.niche_id}/rubrics`)
        .then((res) => (res.ok ? res.json() : []))
        .then((data) => setRubrics(Array.isArray(data) ? data : []))
        .catch(console.error);
    }
  }, [formData.niche_id]);

  const handleAmazonLinkBuilt = (info: { asin: string; affiliateUrl: string }) => {
    const amazonNetwork = networks.find((n) => n.name.toLowerCase().includes("amazon"));
    const targetNetworkId = amazonNetwork?.id ?? networks[0]?.id ?? 0;

    setListings((prev) => {
      const existingIdx = prev.findIndex((l) => l.network_id === targetNetworkId);
      if (existingIdx >= 0) {
        const updated = [...prev];
        updated[existingIdx] = {
          ...updated[existingIdx],
          external_id: info.asin,
          affiliate_url: info.affiliateUrl,
        };
        return updated;
      }
      return [
        ...prev,
        {
          network_id: targetNetworkId,
          external_id: info.asin,
          affiliate_url: info.affiliateUrl,
          current_price: "",
          weight: "",
          unit: "",
        },
      ];
    });
  };

  const handleResearchComplete = (result: ResearchPanelResult) => {
    const scores: Record<string, number> = {};
    const confidence: Record<string, ConfidenceLevel> = {};

    for (const [key, value] of Object.entries(result.ratings || {})) {
      scores[key] = value.score;
      confidence[key] = value.confidence;
    }

    setFormData((prev) => {
      const nextImages =
        prev.images.length === 0 && result.autoImages && result.autoImages.length > 0
          ? result.autoImages
          : prev.images;

      return {
        ...prev,
        ratings: { ...prev.ratings, ...scores },
        type: result.types && result.types.length > 0 ? result.types : prev.type,
        origin: prev.origin || result.origin || "",
        tasting_notes: prev.tasting_notes || result.tasting_notes || "",
        pairing_suggestions: prev.pairing_suggestions || result.pairing_suggestions || "",
        images: nextImages,
        cloudinary_url: prev.cloudinary_url || nextImages[0]?.url || "",
        research_data: {
          summary: result.summary || "",
          consensus: result.consensus || [],
          differing_views: result.differing_views || [],
          sources: result.sources || [],
          ratings: result.ratings || {},
          search_query: result.searchQuery,
          model_used: result.modelId,
          model_name: result.modelName,
          usage: result.usage,
          listing_estimate: result.listing_estimate,
          generated_at: new Date().toISOString(),
        },
      };
    });

    // Auto-fill blank price/weight/unit fields on existing listing without overwriting user values
    if (result.listing_estimate) {
      const est = result.listing_estimate;
      if (est.price != null || est.weight || est.unit) {
        setListings((prev) => {
          if (prev.length === 0) return prev;
          const amazonNetwork = networks.find((n) => n.name.toLowerCase().includes("amazon"));
          const idx = amazonNetwork
            ? prev.findIndex((l) => l.network_id === amazonNetwork.id)
            : 0;
          const targetIdx = idx >= 0 ? idx : 0;
          const target = prev[targetIdx];
          const updated = [...prev];
          updated[targetIdx] = {
            ...target,
            current_price:
              target.current_price || (est.price != null ? String(est.price) : ""),
            weight: target.weight || est.weight || "",
            unit: target.unit || est.unit || "",
          };
          return updated;
        });
      }
    }

    setRatingConfidence(confidence);
  };

  const handleSourcesChange = (sources: ResearchSource[]) => {
    setFormData((prev) => ({
      ...prev,
      research_data: prev.research_data
        ? { ...prev.research_data, sources }
        : {
            summary: "",
            sources,
            ratings: {},
            generated_at: new Date().toISOString(),
          },
    }));
  };

  const submitProduct = async (overrideStatus?: "draft" | "published") => {
    if (!formData.name.trim()) {
      setError("Product name is required");
      return;
    }

    setLoading(true);
    setError(null);

    const finalStatus = overrideStatus ?? formData.status;

    try {
      const url = product ? `/api/products/${product.id}` : "/api/products";
      const method = product ? "PUT" : "POST";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          status: finalStatus,
          cloudinary_url: formData.images[0]?.url || formData.cloudinary_url || "",
          listings: listings.filter((l) => l.external_id.trim() || l.affiliate_url.trim()),
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Failed to save product");
      }

      router.push("/products");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitProduct();
  };

  const handleDelete = async () => {
    if (!product) return;
    if (!confirm(`Delete "${product.name}"? This will remove the product and all its affiliate listings permanently.`)) {
      return;
    }

    setDeleting(true);
    setError(null);
    try {
      const response = await fetch(`/api/products/${product.id}`, { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Failed to delete product");
      }
      router.push("/products");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete product");
      setDeleting(false);
    }
  };

  const addListing = () => {
    const amazonNetwork = networks.find((n) => n.name.toLowerCase().includes("amazon"));
    setListings((prev) => [
      ...prev,
      {
        network_id: amazonNetwork?.id ?? networks[0]?.id ?? 0,
        external_id: "",
        affiliate_url: "",
        current_price: "",
        weight: "",
        unit: "",
      },
    ]);
  };

  const handleAutoFetchListingInfo = async () => {
    if (!formData.name.trim()) {
      setError("Enter a product name first to fetch price and size.");
      return;
    }
    setFetchingListing(true);
    setListingNotice(null);
    setError(null);

    try {
      const response = await fetch("/api/listings/auto-find", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productName: formData.name.trim(),
          nicheSlug: selectedNiche?.slug || "",
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch listing info");
      }

      const foundPrice = data.price != null ? String(data.price) : "";
      const foundWeight = data.weight || "";
      const foundUnit = data.unit || "";
      const foundAsin = data.asin || "";
      const foundUrl = data.affiliateUrl || "";

      if (!foundPrice && !foundWeight && !foundAsin) {
        setListingNotice("No price, size, or direct Amazon listing was found in search snippets.");
        return;
      }

      const amazonNetwork = networks.find((n) => n.name.toLowerCase().includes("amazon"));
      const targetNetworkId = amazonNetwork?.id ?? networks[0]?.id ?? 0;

      setListings((prev) => {
        const existingIdx = prev.findIndex((l) => l.network_id === targetNetworkId);
        if (existingIdx >= 0) {
          const updated = [...prev];
          const cur = updated[existingIdx];
          updated[existingIdx] = {
            ...cur,
            external_id: cur.external_id || foundAsin,
            affiliate_url: cur.affiliate_url || foundUrl,
            current_price: cur.current_price || foundPrice,
            weight: cur.weight || foundWeight,
            unit: cur.unit || foundUnit,
          };
          return updated;
        }
        return [
          ...prev,
          {
            network_id: targetNetworkId,
            external_id: foundAsin,
            affiliate_url: foundUrl,
            current_price: foundPrice,
            weight: foundWeight,
            unit: foundUnit,
          },
        ];
      });

      const parts = [
        foundPrice ? `$${Number(foundPrice).toFixed(2)}` : null,
        foundWeight && foundUnit ? `${foundWeight} ${foundUnit}` : foundWeight || null,
        foundAsin ? `ASIN ${foundAsin}` : null,
      ].filter(Boolean);
      setListingNotice(`Fetched: ${parts.join(" · ")} — verify values and save when ready.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch listing info");
    } finally {
      setFetchingListing(false);
    }
  };

  const removeListing = (index: number) => {
    setListings((prev) => prev.filter((_, i) => i !== index));
  };

  const updateListing = (index: number, field: keyof ListingFormData, value: string | number) => {
    setListings((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const isAmazonNetwork = (networkId: number) => {
    const net = networks.find((n) => n.id === networkId);
    return net ? net.name.toLowerCase().includes("amazon") : false;
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      {product && formData.status === "draft" && (
        <div
          className={`rounded-lg p-3.5 border space-y-2 ${
            readiness.ready
              ? "bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800"
              : "bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-block px-2 py-0.5 text-xs font-semibold bg-yellow-100 dark:bg-yellow-800 text-yellow-700 dark:text-yellow-300 rounded">
                Draft
              </span>
              <span className="text-sm font-medium text-gray-800 dark:text-gray-200">
                {readiness.ready
                  ? "Ready to publish! All required fields are complete."
                  : "Hidden from public site. Complete required fields before publishing."}
              </span>
            </div>
            <span
              className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                readiness.ready
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300"
                  : "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300"
              }`}
            >
              Readiness: {readiness.score}%
            </span>
          </div>
          {readiness.missing.length > 0 && (
            <div className="flex flex-wrap gap-1.5 text-xs">
              {readiness.missing.map((item) => (
                <span
                  key={item}
                  className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 font-medium"
                >
                  Required: {item}
                </span>
              ))}
            </div>
          )}
          {readiness.warnings.length > 0 && (
            <div className="flex flex-wrap gap-1.5 text-xs">
              {readiness.warnings.map((item) => (
                <span
                  key={item}
                  className="px-2 py-0.5 rounded bg-amber-100/80 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300"
                >
                  Tip: {item}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        </div>
      )}

      {/* Basic Info */}
      <div className="card">
        <h2 className="text-lg font-semibold mb-4">Basic Information</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label>Niche</label>
            <select
              value={formData.niche_id}
              onChange={(e) => setFormData((prev) => ({ ...prev, niche_id: parseInt(e.target.value, 10) }))}
              disabled={loading || deleting}
            >
              {niches.map((niche) => (
                <option key={niche.id} value={niche.id}>
                  {niche.display_name || niche.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label>Product Name</label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
              required
              disabled={loading || deleting}
            />
          </div>
          <div>
            <label>Type</label>
            <TypeComboBox
              selectedTypes={formData.type}
              onTypesChange={(types) => setFormData((prev) => ({ ...prev, type: types }))}
              nicheId={formData.niche_id}
              disabled={loading || deleting}
            />
          </div>
          <div>
            <label>Origin</label>
            <input
              type="text"
              value={formData.origin}
              onChange={(e) => setFormData((prev) => ({ ...prev, origin: e.target.value }))}
              placeholder="e.g., France, Japan, Germany, USA"
              disabled={loading || deleting}
            />
          </div>
        </div>
      </div>

      {/* AI Research & Verification Sources */}
      <div className="card">
        <h2 className="text-lg font-semibold mb-4">AI Research, Rating &amp; Sources</h2>
        <ResearchPanel
          productName={formData.name}
          nicheId={formData.niche_id}
          initialResearchData={formData.research_data}
          hasImages={formData.images.length > 0}
          onResearchComplete={handleResearchComplete}
          onSourcesChange={handleSourcesChange}
          disabled={loading || deleting}
        />
      </div>

      {/* Amazon Link Helper (PAAPI-Free Workaround) */}
      <div className="card">
        <h2 className="text-lg font-semibold mb-4">Amazon Affiliate Link Helper</h2>
        <AsinLookup onLinkBuilt={handleAmazonLinkBuilt} disabled={loading || deleting} />
      </div>

      {/* Images */}
      <div className="card">
        <h2 className="text-lg font-semibold mb-4">Product Images</h2>
        <ImageGallery
          images={formData.images}
          folder={selectedNiche?.slug || "axiomatiq-products"}
          namePrefix={formData.name ? slugify(formData.name) : undefined}
          productName={formData.name}
          onImagesChange={(images) =>
            setFormData((prev) => ({
              ...prev,
              images,
              cloudinary_url: images[0]?.url || "",
            }))
          }
          disabled={loading || deleting}
        />
      </div>

      {/* Ratings */}
      {rubrics.length > 0 && (
        <div className="card">
          <h2 className="text-lg font-semibold mb-4">Ratings</h2>
          <RatingInput
            rubrics={rubrics}
            values={formData.ratings}
            onChange={(ratings) => setFormData((prev) => ({ ...prev, ratings }))}
            disabled={loading || deleting}
            confidence={ratingConfidence}
          />
        </div>
      )}

      {/* Notes (dynamic niche labels!) */}
      <div className="card">
        <h2 className="text-lg font-semibold mb-4">Notes &amp; Descriptions</h2>
        <div className="space-y-4">
          <div>
            <label>{descriptionLabel}</label>
            <textarea
              value={formData.tasting_notes}
              onChange={(e) => setFormData((prev) => ({ ...prev, tasting_notes: e.target.value }))}
              rows={4}
              placeholder={`Enter ${descriptionLabel.toLowerCase()}...`}
              disabled={loading || deleting}
            />
          </div>
          <div>
            <label>{pairingLabel}</label>
            <textarea
              value={formData.pairing_suggestions}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, pairing_suggestions: e.target.value }))
              }
              rows={4}
              placeholder={`Enter ${pairingLabel.toLowerCase()}...`}
              disabled={loading || deleting}
            />
          </div>
        </div>
      </div>

      {/* Affiliate Listings */}
      <div className="card">
        <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
          <h2 className="text-lg font-semibold">Affiliate Listings</h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleAutoFetchListingInfo}
              disabled={loading || deleting || fetchingListing || !formData.name.trim()}
              className="btn btn-primary text-sm"
            >
              {fetchingListing ? "Fetching Price & Size..." : "Auto-Fetch Price & Size"}
            </button>
            <button type="button" onClick={addListing} className="btn btn-secondary text-sm">
              + Add Listing
            </button>
          </div>
        </div>
        {listingNotice && (
          <div className="mb-4 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 px-3 py-2 text-xs text-sky-800 dark:text-sky-300">
            {listingNotice}
          </div>
        )}
        {listings.length === 0 ? (
          <p className="text-gray-500 dark:text-gray-400 text-sm">
            No affiliate listings yet. Paste an Amazon URL above or click &quot;+ Add Listing&quot;.
          </p>
        ) : (
          <div className="space-y-4">
            {listings.map((listing, index) => (
              <div key={listing.id ?? index} className="border dark:border-gray-700 rounded-lg p-4 relative">
                <button
                  type="button"
                  onClick={() => removeListing(index)}
                  aria-label="Remove listing"
                  className="absolute top-2 right-2 text-gray-400 hover:text-red-500"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label>Network</label>
                    <select
                      value={listing.network_id}
                      onChange={(e) => updateListing(index, "network_id", parseInt(e.target.value, 10))}
                      disabled={loading || deleting}
                    >
                      {networks.map((network) => (
                        <option key={network.id} value={network.id}>
                          {network.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label>External ID (ASIN/SKU)</label>
                    <input
                      type="text"
                      value={listing.external_id}
                      onChange={(e) => updateListing(index, "external_id", e.target.value)}
                      disabled={loading || deleting}
                    />
                  </div>
                  <div>
                    <label>Current Price ($)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={listing.current_price}
                      onChange={(e) => updateListing(index, "current_price", e.target.value)}
                      disabled={loading || deleting}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label>Affiliate URL</label>
                    <input
                      type="url"
                      value={listing.affiliate_url}
                      onChange={(e) => updateListing(index, "affiliate_url", e.target.value)}
                      disabled={loading || deleting}
                    />
                    {isAmazonNetwork(listing.network_id) &&
                      listing.affiliate_url &&
                      !listing.affiliate_url.includes(partnerTag) &&
                      !listing.affiliate_url.includes("amzn.to/") && (
                        <p className="text-xs text-yellow-600 dark:text-yellow-400 mt-1">
                          Missing affiliate tag &quot;{partnerTag}&quot; (not needed for amzn.to short links)
                        </p>
                      )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label>Weight / Size</label>
                      <input
                        type="text"
                        value={listing.weight}
                        onChange={(e) => updateListing(index, "weight", e.target.value)}
                        placeholder="e.g., 8 or 210"
                        disabled={loading || deleting}
                      />
                    </div>
                    <div>
                      <label>Unit</label>
                      <input
                        type="text"
                        value={listing.unit}
                        onChange={(e) => updateListing(index, "unit", e.target.value)}
                        placeholder="e.g., oz or mm"
                        disabled={loading || deleting}
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap justify-between items-center gap-3 pt-2 border-t border-gray-200 dark:border-gray-700">
        <div>
          {product && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={loading || deleting}
              className="btn btn-danger text-sm"
            >
              {deleting ? "Deleting..." : "Delete Product"}
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          {product && formData.status === "published" && (
            <button
              type="button"
              disabled={loading || deleting}
              onClick={() => submitProduct("draft")}
              className="text-sm text-gray-500 hover:text-yellow-600 dark:hover:text-yellow-400 underline"
            >
              Revert to Draft
            </button>
          )}
          <button
            type="button"
            onClick={() => router.back()}
            disabled={loading || deleting}
            className="btn btn-secondary"
          >
            Cancel
          </button>
          {!product || formData.status === "draft" ? (
            <>
              <button
                type="button"
                disabled={loading || deleting}
                onClick={() => submitProduct("draft")}
                className="btn btn-secondary"
              >
                {loading ? "Saving..." : "Save as Draft"}
              </button>
              <button
                type="button"
                disabled={loading || deleting}
                onClick={() => submitProduct("published")}
                className="btn btn-primary bg-green-600 hover:bg-green-700"
              >
                {loading ? "Publishing..." : "Publish"}
              </button>
            </>
          ) : (
            <button type="submit" disabled={loading || deleting} className="btn btn-primary">
              {loading ? "Saving..." : "Update Product"}
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
