import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

interface ProductWithNiche {
  id: number;
  name: string;
  type: string | null;
  origin: string | null;
  status: string;
  niche_name: string;
  cloudinary_url: string | null;
  created_at: Date;
}

interface NicheOption {
  id: number;
  name: string;
  display_name: string | null;
}

async function getProducts(nicheId?: string, status?: string): Promise<ProductWithNiche[]> {
  const statusFilter = status === "draft" || status === "published" ? status : null;

  if (nicheId && statusFilter) {
    const result = await sql`
      SELECT p.id, p.name, p.type, p.origin, p.status, n.name as niche_name, p.cloudinary_url, p.created_at
      FROM products p
      JOIN niches n ON p.niche_id = n.id
      WHERE p.niche_id = ${parseInt(nicheId)} AND p.status = ${statusFilter}
      ORDER BY p.name
    `;
    return result as ProductWithNiche[];
  }
  if (nicheId) {
    const result = await sql`
      SELECT p.id, p.name, p.type, p.origin, p.status, n.name as niche_name, p.cloudinary_url, p.created_at
      FROM products p
      JOIN niches n ON p.niche_id = n.id
      WHERE p.niche_id = ${parseInt(nicheId)}
      ORDER BY p.name
    `;
    return result as ProductWithNiche[];
  }
  if (statusFilter) {
    const result = await sql`
      SELECT p.id, p.name, p.type, p.origin, p.status, n.name as niche_name, p.cloudinary_url, p.created_at
      FROM products p
      JOIN niches n ON p.niche_id = n.id
      WHERE p.status = ${statusFilter}
      ORDER BY p.name
    `;
    return result as ProductWithNiche[];
  }
  const result = await sql`
    SELECT p.id, p.name, p.type, p.origin, p.status, n.name as niche_name, p.cloudinary_url, p.created_at
    FROM products p
    JOIN niches n ON p.niche_id = n.id
    ORDER BY p.name
  `;
  return result as ProductWithNiche[];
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
  const [products, niches] = await Promise.all([
    getProducts(params.niche, params.status),
    getNiches(),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Products</h1>
        <div className="flex gap-3">
          <Link href="/products/discover" className="btn btn-secondary">
            Discover
          </Link>
          <Link href="/products/new" className="btn btn-primary">
            + Add Product
          </Link>
        </div>
      </div>

      {/* Niche Filter */}
      <div className="flex flex-wrap gap-2">
        <Link
          href="/products"
          className={`px-3 py-1 rounded-full text-sm font-medium transition-colors ${
            !params.niche
              ? "bg-blue-600 text-white"
              : "bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600"
          }`}
        >
          All
        </Link>
        {niches.map((niche) => (
          <Link
            key={niche.id}
            href={`/products?niche=${niche.id}`}
            className={`px-3 py-1 rounded-full text-sm font-medium transition-colors ${
              params.niche === String(niche.id)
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
          const href = new URLSearchParams();
          if (params.niche) href.set("niche", params.niche);
          if (tab.value) href.set("status", tab.value);
          const hrefStr = href.toString() ? `/products?${href.toString()}` : "/products";
          const isActive = params.status === tab.value || (!params.status && !tab.value);

          return (
            <Link
              key={tab.label}
              href={hrefStr}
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

      {/* Products List */}
      {products.length === 0 ? (
        <div className="card text-center py-12">
          <svg
            className="w-16 h-16 mx-auto text-gray-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"
            />
          </svg>
          <h3 className="mt-4 text-lg font-medium text-gray-900 dark:text-white">
            No products found
          </h3>
          <p className="mt-2 text-gray-500 dark:text-gray-400">
            Get started by adding your first product.
          </p>
          <Link href="/products/new" className="btn btn-primary mt-4 inline-block">
            Add Product
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {products.map((product) => (
            <Link
              key={product.id}
              href={`/products/${product.id}`}
              className="card hover:shadow-lg transition-shadow"
            >
              <div className="relative w-full h-48 bg-gray-100 dark:bg-gray-700 rounded-lg overflow-hidden mb-4">
                {product.cloudinary_url ? (
                  <Image
                    src={product.cloudinary_url}
                    alt={product.name}
                    fill
                    className="object-cover"
                  />
                ) : (
                  <div className="flex items-center justify-center h-full text-gray-400">
                    <svg className="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                      />
                    </svg>
                  </div>
                )}
              </div>
              <h3 className="font-semibold text-gray-900 dark:text-white truncate">
                {product.name}
              </h3>
              <div className="mt-1 flex items-center text-sm text-gray-500 dark:text-gray-400">
                <span className="px-2 py-0.5 bg-gray-100 dark:bg-gray-700 rounded text-xs">
                  {product.niche_name}
                </span>
                {product.status === "draft" && (
                  <span className="ml-2 px-2 py-0.5 bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400 rounded text-xs">
                    Draft
                  </span>
                )}
                {product.type && (
                  <span className="ml-2">{product.type}</span>
                )}
              </div>
              {product.origin && (
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  {product.origin}
                </p>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
