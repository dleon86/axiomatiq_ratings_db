import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import { ProductsListClient, ProductListItem } from "@/components/ProductsListClient";

interface NicheOption {
  id: number;
  name: string;
  display_name: string | null;
}

async function getProducts(nicheId?: number, status?: string): Promise<ProductListItem[]> {
  const statusFilter = status === "draft" || status === "published" ? status : null;

  const baseSelect = (rows: Record<string, unknown>[]): ProductListItem[] =>
    rows.map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      type: (r.type as string[] | string | null) ?? null,
      origin: (r.origin as string | null) ?? null,
      status: r.status === "draft" ? "draft" : "published",
      niche_id: Number(r.niche_id),
      niche_name: String(r.niche_name),
      image_url: (r.image_url as string | null) || null,
      overall_rating:
        r.overall_rating !== null && r.overall_rating !== undefined
          ? Number(r.overall_rating)
          : null,
      listing_count: Number(r.listing_count || 0),
      source_count: Number(r.source_count || 0),
      has_notes: Boolean(r.has_notes),
      created_at: r.created_at ? new Date(String(r.created_at)).toISOString() : new Date().toISOString(),
    }));

  if (nicheId && statusFilter) {
    const result = await sql`
      SELECT
        p.id, p.name, p.type, p.origin, p.status, p.niche_id, n.name as niche_name,
        COALESCE(NULLIF(p.cloudinary_url, ''), p.images->0->>'url') as image_url,
        (p.ratings->>'overall_rating')::numeric as overall_rating,
        COUNT(pl.id)::int as listing_count,
        CASE WHEN jsonb_typeof(p.research_data->'sources') = 'array' THEN jsonb_array_length(p.research_data->'sources') ELSE 0 END::int as source_count,
        (p.tasting_notes IS NOT NULL AND TRIM(p.tasting_notes) != '') as has_notes,
        p.created_at
      FROM products p
      JOIN niches n ON p.niche_id = n.id
      LEFT JOIN product_listings pl ON pl.product_id = p.id
      WHERE p.niche_id = ${nicheId} AND p.status = ${statusFilter}
      GROUP BY p.id, n.name
      ORDER BY p.name
    `;
    return baseSelect(result);
  }
  if (nicheId) {
    const result = await sql`
      SELECT
        p.id, p.name, p.type, p.origin, p.status, p.niche_id, n.name as niche_name,
        COALESCE(NULLIF(p.cloudinary_url, ''), p.images->0->>'url') as image_url,
        (p.ratings->>'overall_rating')::numeric as overall_rating,
        COUNT(pl.id)::int as listing_count,
        CASE WHEN jsonb_typeof(p.research_data->'sources') = 'array' THEN jsonb_array_length(p.research_data->'sources') ELSE 0 END::int as source_count,
        (p.tasting_notes IS NOT NULL AND TRIM(p.tasting_notes) != '') as has_notes,
        p.created_at
      FROM products p
      JOIN niches n ON p.niche_id = n.id
      LEFT JOIN product_listings pl ON pl.product_id = p.id
      WHERE p.niche_id = ${nicheId}
      GROUP BY p.id, n.name
      ORDER BY p.name
    `;
    return baseSelect(result);
  }
  if (statusFilter) {
    const result = await sql`
      SELECT
        p.id, p.name, p.type, p.origin, p.status, p.niche_id, n.name as niche_name,
        COALESCE(NULLIF(p.cloudinary_url, ''), p.images->0->>'url') as image_url,
        (p.ratings->>'overall_rating')::numeric as overall_rating,
        COUNT(pl.id)::int as listing_count,
        CASE WHEN jsonb_typeof(p.research_data->'sources') = 'array' THEN jsonb_array_length(p.research_data->'sources') ELSE 0 END::int as source_count,
        (p.tasting_notes IS NOT NULL AND TRIM(p.tasting_notes) != '') as has_notes,
        p.created_at
      FROM products p
      JOIN niches n ON p.niche_id = n.id
      LEFT JOIN product_listings pl ON pl.product_id = p.id
      WHERE p.status = ${statusFilter}
      GROUP BY p.id, n.name
      ORDER BY p.name
    `;
    return baseSelect(result);
  }

  const result = await sql`
    SELECT
      p.id, p.name, p.type, p.origin, p.status, p.niche_id, n.name as niche_name,
      COALESCE(NULLIF(p.cloudinary_url, ''), p.images->0->>'url') as image_url,
      (p.ratings->>'overall_rating')::numeric as overall_rating,
      COUNT(pl.id)::int as listing_count,
      (p.tasting_notes IS NOT NULL AND TRIM(p.tasting_notes) != '') as has_notes,
      p.created_at
    FROM products p
    JOIN niches n ON p.niche_id = n.id
    LEFT JOIN product_listings pl ON pl.product_id = p.id
    GROUP BY p.id, n.name
    ORDER BY p.name
  `;
  return baseSelect(result);
}

async function getNiches(): Promise<NicheOption[]> {
  const result = await sql`SELECT id, name, display_name FROM niches ORDER BY name`;
  return result as NicheOption[];
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ niche?: string; status?: string }>;
}) {
  const session = await getServerSession(authOptions);
  if (!session) {
    redirect("/auth/signin");
  }

  const params = await searchParams;
  const parsedNiche = params.niche ? Number(params.niche) : undefined;
  const validNicheId =
    parsedNiche !== undefined && Number.isInteger(parsedNiche) && parsedNiche > 0
      ? parsedNiche
      : undefined;

  const [products, niches] = await Promise.all([
    getProducts(validNicheId, params.status),
    getNiches(),
  ]);

  const buildHref = (nextNiche?: number, nextStatus?: string) => {
    const q = new URLSearchParams();
    if (nextNiche) q.set("niche", String(nextNiche));
    if (nextStatus) q.set("status", nextStatus);
    const s = q.toString();
    return s ? `/products?${s}` : "/products";
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Products</h1>
        <div className="flex gap-3">
          <Link href="/products/discover" className="btn btn-secondary">
            Discover
          </Link>
          <Link
            href={validNicheId ? `/products/new?niche=${validNicheId}` : "/products/new"}
            className="btn btn-primary"
          >
            + Add Product
          </Link>
        </div>
      </div>

      {/* Niche Filter (preserves active status filter!) */}
      <div className="flex flex-wrap gap-2">
        <Link
          href={buildHref(undefined, params.status)}
          className={`px-3 py-1 rounded-full text-sm font-medium transition-colors ${
            !validNicheId
              ? "bg-blue-600 text-white"
              : "bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600"
          }`}
        >
          All Niches
        </Link>
        {niches.map((niche) => (
          <Link
            key={niche.id}
            href={buildHref(niche.id, params.status)}
            className={`px-3 py-1 rounded-full text-sm font-medium transition-colors ${
              validNicheId === niche.id
                ? "bg-blue-600 text-white"
                : "bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600"
            }`}
          >
            {niche.display_name || niche.name}
          </Link>
        ))}
      </div>

      {/* Status Filter */}
      <div className="flex gap-2">
        {[
          { label: "All", value: undefined },
          { label: "Published", value: "published" },
          { label: "Drafts", value: "draft" },
        ].map((tab) => {
          const isActive = params.status === tab.value || (!params.status && !tab.value);
          return (
            <Link
              key={tab.label}
              href={buildHref(validNicheId, tab.value)}
              className={`px-3 py-1 rounded text-sm font-medium transition-colors ${
                isActive
                  ? "bg-gray-900 dark:bg-white text-white dark:text-gray-900"
                  : "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>

      <ProductsListClient key={`${validNicheId ?? "all"}-${params.status ?? "all"}`} initialProducts={products} />
    </div>
  );
}
