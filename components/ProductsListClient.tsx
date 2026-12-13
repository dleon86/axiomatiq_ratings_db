"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import Image from "next/image";

export interface ProductListItem {
  id: number;
  name: string;
  type: string[] | string | null;
  origin: string | null;
  status: "draft" | "published";
  niche_id: number;
  niche_name: string;
  image_url: string | null;
  overall_rating: number | null;
  listing_count: number;
  source_count?: number;
  has_notes: boolean;
  created_at: string;
}

interface ProductsListClientProps {
  initialProducts: ProductListItem[];
}

function isRemoteAllowedForNextImage(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === "res.cloudinary.com" ||
      parsed.hostname === "m.media-amazon.com" ||
      parsed.hostname === "images-na.ssl-images-amazon.com"
    );
  } catch {
    return false;
  }
}

export function ProductsListClient({ initialProducts }: ProductsListClientProps) {
  const [products, setProducts] = useState(initialProducts);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"name" | "rating_desc" | "newest">("name");
  const [completenessFilter, setCompletenessFilter] = useState<
    "all" | "missing_image" | "missing_link" | "missing_rating"
  >("all");
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (q) {
          const typesStr = Array.isArray(p.type) ? p.type.join(" ") : p.type || "";
          const hay = `${p.name} ${p.origin || ""} ${typesStr} ${p.niche_name}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (completenessFilter === "missing_image" && p.image_url) return false;
        if (completenessFilter === "missing_link" && p.listing_count > 0) return false;
        if (completenessFilter === "missing_rating" && p.overall_rating !== null) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "rating_desc") {
          return (b.overall_rating ?? -1) - (a.overall_rating ?? -1);
        }
        if (sortBy === "newest") {
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        }
        return a.name.localeCompare(b.name);
      });
  }, [products, search, sortBy, completenessFilter]);

  const toggleStatus = async (e: React.MouseEvent, product: ProductListItem) => {
    e.preventDefault();
    e.stopPropagation();
    const nextStatus = product.status === "published" ? "draft" : "published";
    setTogglingId(product.id);
    try {
      const res = await fetch(`/api/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        setProducts((prev) =>
          prev.map((p) => (p.id === product.id ? { ...p, status: nextStatus } : p))
        );
      }
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Search, Sort & Completeness Controls */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search products by name, origin, or type..."
          className="flex-1"
        />
        <select
          value={completenessFilter}
          onChange={(e) =>
            setCompletenessFilter(
              e.target.value as "all" | "missing_image" | "missing_link" | "missing_rating"
            )
          }
          className="sm:w-48"
        >
          <option value="all">All Completeness</option>
          <option value="missing_image">Missing Image</option>
          <option value="missing_link">Missing Affiliate Link</option>
          <option value="missing_rating">Missing Overall Rating</option>
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as "name" | "rating_desc" | "newest")}
          className="sm:w-44"
        >
          <option value="name">Sort: Name (A–Z)</option>
          <option value="rating_desc">Sort: Highest Rated</option>
          <option value="newest">Sort: Newest First</option>
        </select>
      </div>

      <p className="text-xs text-gray-500 dark:text-gray-400">
        Showing {filtered.length} of {products.length} products
      </p>

      {filtered.length === 0 ? (
        <div className="card text-center py-12">
          <h3 className="text-lg font-medium text-gray-900 dark:text-white">No products found</h3>
          <p className="mt-2 text-gray-500 dark:text-gray-400">
            Try adjusting your search/filters or add a new product.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((product) => {
            const typeList = Array.isArray(product.type)
              ? product.type
              : product.type
              ? [product.type]
              : [];

            return (
              <Link
                key={product.id}
                href={`/products/${product.id}`}
                className="card hover:shadow-lg transition-shadow flex flex-col"
              >
                <div className="relative w-full h-48 bg-gray-100 dark:bg-gray-700 rounded-lg overflow-hidden mb-4">
                  {product.image_url && isRemoteAllowedForNextImage(product.image_url) ? (
                    <Image
                      src={product.image_url}
                      alt={product.name}
                      fill
                      sizes="(max-width: 768px) 100vw, 33vw"
                      className="object-contain"
                    />
                  ) : product.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={product.image_url}
                      alt={product.name}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="flex items-center justify-center h-full text-gray-400 text-xs">
                      No Image
                    </div>
                  )}
                  {product.overall_rating !== null && (
                    <span className="absolute top-2 right-2 bg-gray-900/80 text-white text-xs font-bold px-2 py-1 rounded">
                      {product.overall_rating}/10
                    </span>
                  )}
                </div>

                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-gray-900 dark:text-white line-clamp-2">
                    {product.name}
                  </h3>
                  <button
                    type="button"
                    disabled={togglingId === product.id}
                    onClick={(e) => toggleStatus(e, product)}
                    title="Click to toggle Published / Draft"
                    className={`shrink-0 px-2 py-0.5 rounded text-xs font-medium transition-colors ${
                      product.status === "published"
                        ? "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 hover:bg-green-200"
                        : "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400 hover:bg-yellow-200"
                    }`}
                  >
                    {togglingId === product.id
                      ? "..."
                      : product.status === "published"
                      ? "Published"
                      : "Draft"}
                  </button>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                  <span className="px-2 py-0.5 bg-gray-100 dark:bg-gray-700 rounded">
                    {product.niche_name}
                  </span>
                  {typeList.length > 0 && (
                    <span className="truncate">{typeList.join(", ")}</span>
                  )}
                </div>

                {product.origin && (
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    {product.origin}
                  </p>
                )}

                {/* Completeness indicators */}
                <div className="mt-auto pt-3 flex flex-wrap gap-1.5">
                  {!product.image_url && (
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400">
                      No image
                    </span>
                  )}
                  {product.listing_count === 0 && (
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400">
                      No affiliate link
                    </span>
                  )}
                  {product.overall_rating === null && (
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-400">
                      Unrated
                    </span>
                  )}
                  {!product.has_notes && (
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                      No notes
                    </span>
                  )}
                  {(product.source_count ?? 0) > 0 && (
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300">
                      Sources ({product.source_count})
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
