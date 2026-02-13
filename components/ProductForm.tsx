"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Product, RatingRubric, Niche, AffiliateNetwork } from "@/lib/db";
import { RatingInput, ConfidenceLevel } from "./RatingInput";
import { AsinLookup } from "./AsinLookup";
import { ResearchPanel } from "./ResearchPanel";
import { ImageGallery } from "./ImageGallery";
import { TypeComboBox } from "./TypeComboBox";

interface ProductFormProps {
  product?: Product & { listings?: Array<{
    id: number;
    network_id: number;
    network_name: string;
    external_id: string | null;
    affiliate_url: string | null;
    current_price: number | null;
    weight: string | null;
    unit: string | null;
  }> };
  niches: Niche[];
  networks: AffiliateNetwork[];
  initialNicheId?: number;
}

interface ListingFormData {
  network_id: number;
  external_id: string;
  affiliate_url: string;
  current_price: string;
  weight: string;
  unit: string;
}

export function ProductForm({ product, niches, networks, initialNicheId }: ProductFormProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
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
    images: product?.images || [],
    status: product?.status || "published",
    ratings: (product?.ratings || {}) as Record<string, number>,
  });

  const [listings, setListings] = useState<ListingFormData[]>(
    product?.listings?.map(l => ({
      network_id: l.network_id,
      external_id: l.external_id || "",
      affiliate_url: l.affiliate_url || "",
      current_price: l.current_price?.toString() || "",
      weight: l.weight || "",
      unit: l.unit || "",
    })) || []
  );

  const [ratingConfidence, setRatingConfidence] = useState<Record<string, ConfidenceLevel>>({});

  // Fetch rubrics when niche changes
  useEffect(() => {
    if (formData.niche_id) {
      fetch(`/api/niches/${formData.niche_id}/rubrics`)
        .then(res => res.json())
        .then(data => setRubrics(data))
        .catch(console.error);
    }
  }, [formData.niche_id]);

  const handleProductFound = (productInfo: {
    asin: string;
    title: string;
    price: number | null;
    imageUrl: string | null;
    detailPageUrl: string;
    weight: string | null;
    unit: string | null;
  }) => {
    setFormData(prev => ({
      ...prev,
      name: prev.name || productInfo.title,
      cloudinary_url: prev.cloudinary_url || productInfo.imageUrl || "",
    }));

    // Add or update Amazon listing
    const amazonNetwork = networks.find(n => n.name.toLowerCase().includes("amazon"));
    if (amazonNetwork) {
      const existingIndex = listings.findIndex(l => l.network_id === amazonNetwork.id);
      const newListing: ListingFormData = {
        network_id: amazonNetwork.id,
        external_id: productInfo.asin,
        affiliate_url: productInfo.detailPageUrl,
        current_price: productInfo.price?.toString() || "",
        weight: productInfo.weight || "",
        unit: productInfo.unit || "",
      };

      if (existingIndex >= 0) {
        const updated = [...listings];
        updated[existingIndex] = newListing;
        setListings(updated);
      } else {
        setListings(prev => [...prev, newListing]);
      }
    }
  };

  const handleResearchComplete = (result: {
    ratings: Record<string, { score: number; confidence: ConfidenceLevel }>;
    types?: string[];
    tasting_notes: string;
    pairing_suggestions: string;
  }) => {
    // Extract scores and confidence separately
    const scores: Record<string, number> = {};
    const confidence: Record<string, ConfidenceLevel> = {};

    for (const [key, value] of Object.entries(result.ratings)) {
      scores[key] = value.score;
      confidence[key] = value.confidence;
    }

    setFormData(prev => ({
      ...prev,
      ratings: { ...prev.ratings, ...scores },
      type: result.types || prev.type,
      tasting_notes: prev.tasting_notes || result.tasting_notes,
      pairing_suggestions: prev.pairing_suggestions || result.pairing_suggestions,
    }));
    setRatingConfidence(confidence);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const url = product ? `/api/products/${product.id}` : "/api/products";
      const method = product ? "PUT" : "POST";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          listings: listings.filter(l => l.external_id || l.affiliate_url),
        }),
      });

      if (!response.ok) {
        const data = await response.json();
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

  const addListing = () => {
    const amazonNetwork = networks.find(n => n.name.toLowerCase().includes("amazon"));
    setListings(prev => [...prev, {
      network_id: amazonNetwork?.id ?? networks[0]?.id ?? 0,
      external_id: "",
      affiliate_url: "",
      current_price: "",
      weight: "",
      unit: "",
    }]);
  };

  const removeListing = (index: number) => {
    setListings(prev => prev.filter((_, i) => i !== index));
  };

  const updateListing = (index: number, field: keyof ListingFormData, value: string | number) => {
    setListings(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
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
              onChange={(e) => setFormData(prev => ({ ...prev, niche_id: parseInt(e.target.value) }))}
              disabled={loading}
            >
              {niches.map(niche => (
                <option key={niche.id} value={niche.id}>{niche.display_name || niche.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label>Product Name</label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
              required
              disabled={loading}
            />
          </div>
          <div>
            <label>Type</label>
            <TypeComboBox
              selectedTypes={formData.type}
              onTypesChange={(types) => setFormData(prev => ({ ...prev, type: types }))}
              nicheId={formData.niche_id}
              disabled={loading}
            />
          </div>
          <div>
            <label>Origin</label>
            <input
              type="text"
              value={formData.origin}
              onChange={(e) => setFormData(prev => ({ ...prev, origin: e.target.value }))}
              placeholder="e.g., France, USA, Germany"
              disabled={loading}
            />
          </div>
        </div>
      </div>

      {/* AI Research */}
      <div className="card">
        <h2 className="text-lg font-semibold mb-4">AI Research & Rating</h2>
        <ResearchPanel
          productName={formData.name}
          nicheId={formData.niche_id}
          onResearchComplete={handleResearchComplete}
          disabled={loading}
        />
      </div>

      {/* ASIN Lookup */}
      <div className="card">
        <h2 className="text-lg font-semibold mb-4">Amazon Product Lookup</h2>
        <AsinLookup onProductFound={handleProductFound} disabled={loading} />
      </div>

      {/* Image */}
      <div className="card">
        <h2 className="text-lg font-semibold mb-4">Product Images</h2>
        <ImageGallery
          images={formData.images}
          onImagesChange={(images) => setFormData(prev => ({
            ...prev,
            images,
            cloudinary_url: images[0]?.url || "",
          }))}
          disabled={loading}
        />
      </div>

      {/* Ratings */}
      {rubrics.length > 0 && (
        <div className="card">
          <h2 className="text-lg font-semibold mb-4">Ratings</h2>
          <RatingInput
            rubrics={rubrics}
            values={formData.ratings}
            onChange={(ratings) => setFormData(prev => ({ ...prev, ratings }))}
            disabled={loading}
            confidence={ratingConfidence}
          />
        </div>
      )}

      {/* Notes */}
      <div className="card">
        <h2 className="text-lg font-semibold mb-4">Notes & Descriptions</h2>
        <div className="space-y-4">
          <div>
            <label>Tasting Notes</label>
            <textarea
              value={formData.tasting_notes}
              onChange={(e) => setFormData(prev => ({ ...prev, tasting_notes: e.target.value }))}
              rows={4}
              placeholder="Describe the product's characteristics..."
              disabled={loading}
            />
          </div>
          <div>
            <label>Pairing Suggestions</label>
            <textarea
              value={formData.pairing_suggestions}
              onChange={(e) => setFormData(prev => ({ ...prev, pairing_suggestions: e.target.value }))}
              rows={4}
              placeholder="Recommended pairings..."
              disabled={loading}
            />
          </div>
        </div>
      </div>

      {/* Affiliate Listings */}
      <div className="card">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-semibold">Affiliate Listings</h2>
          <button type="button" onClick={addListing} className="btn btn-secondary text-sm">
            + Add Listing
          </button>
        </div>
        {listings.length === 0 ? (
          <p className="text-gray-500 dark:text-gray-400 text-sm">No affiliate listings yet. Use ASIN lookup or add manually.</p>
        ) : (
          <div className="space-y-4">
            {listings.map((listing, index) => (
              <div key={index} className="border dark:border-gray-700 rounded-lg p-4 relative">
                <button
                  type="button"
                  onClick={() => removeListing(index)}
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
                      onChange={(e) => updateListing(index, "network_id", parseInt(e.target.value))}
                      disabled={loading}
                    >
                      {networks.map(network => (
                        <option key={network.id} value={network.id}>{network.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label>External ID (ASIN/SKU)</label>
                    <input
                      type="text"
                      value={listing.external_id}
                      onChange={(e) => updateListing(index, "external_id", e.target.value)}
                      disabled={loading}
                    />
                  </div>
                  <div>
                    <label>Current Price ($)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={listing.current_price}
                      onChange={(e) => updateListing(index, "current_price", e.target.value)}
                      disabled={loading}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label>Affiliate URL</label>
                    <input
                      type="url"
                      value={listing.affiliate_url}
                      onChange={(e) => updateListing(index, "affiliate_url", e.target.value)}
                      disabled={loading}
                    />
                    {listing.affiliate_url && !listing.affiliate_url.includes("axiomatiq-20") && !listing.affiliate_url.includes("amzn.to/") && (
                      <p className="text-xs text-yellow-600 dark:text-yellow-400 mt-1">
                        Missing affiliate tag &quot;axiomatiq-20&quot; (not needed for amzn.to short links)
                      </p>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label>Weight</label>
                      <input
                        type="text"
                        value={listing.weight}
                        onChange={(e) => updateListing(index, "weight", e.target.value)}
                        placeholder="e.g., 8"
                        disabled={loading}
                      />
                    </div>
                    <div>
                      <label>Unit</label>
                      <input
                        type="text"
                        value={listing.unit}
                        onChange={(e) => updateListing(index, "unit", e.target.value)}
                        placeholder="e.g., oz"
                        disabled={loading}
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Submit */}
      <div className="flex justify-end space-x-4">
        <button
          type="button"
          onClick={() => router.back()}
          disabled={loading}
          className="btn btn-secondary"
        >
          Cancel
        </button>
        <button type="submit" disabled={loading} className="btn btn-primary">
          {loading ? "Saving..." : product ? "Update Product" : "Create Product"}
        </button>
      </div>
    </form>
  );
}
