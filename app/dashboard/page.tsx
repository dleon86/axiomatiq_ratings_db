import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

interface DashboardData {
  productCounts: { niche_id: number; niche_name: string; display_name: string | null; count: number }[];
  totalProducts: number;
  staleListings: { id: number; product_name: string; network_name: string; price_updated_at: Date | null }[];
  recentProducts: { id: number; name: string; niche_name: string; created_at: Date }[];
  blogStats: { published: number; drafts: number };
}

async function getDashboardData(): Promise<DashboardData> {
  const productCounts = await sql`
    SELECT n.id as niche_id, n.name as niche_name, n.display_name, COUNT(p.id)::int as count
    FROM niches n
    LEFT JOIN products p ON n.id = p.niche_id
    GROUP BY n.id, n.name, n.display_name
    ORDER BY n.name
  `;

  const totalProducts = await sql`SELECT COUNT(*)::int as count FROM products`;

  const staleListings = await sql`
    SELECT pl.id, p.name as product_name, an.name as network_name, pl.price_updated_at
    FROM product_listings pl
    JOIN products p ON pl.product_id = p.id
    JOIN affiliate_networks an ON pl.network_id = an.id
    WHERE pl.price_updated_at < NOW() - INTERVAL '24 hours'
       OR pl.price_updated_at IS NULL
    ORDER BY pl.price_updated_at ASC NULLS FIRST
    LIMIT 10
  `;

  const recentProducts = await sql`
    SELECT p.id, p.name, n.name as niche_name, p.created_at
    FROM products p
    JOIN niches n ON p.niche_id = n.id
    ORDER BY p.created_at DESC
    LIMIT 5
  `;

  const blogStats = await sql`
    SELECT
      COUNT(*) FILTER (WHERE status = 'published')::int as published,
      COUNT(*) FILTER (WHERE status = 'draft')::int as drafts
    FROM blog_posts
  `;

  return {
    productCounts: productCounts as DashboardData["productCounts"],
    totalProducts: (totalProducts[0] as { count: number }).count,
    staleListings: staleListings as DashboardData["staleListings"],
    recentProducts: recentProducts as DashboardData["recentProducts"],
    blogStats: (blogStats[0] as DashboardData["blogStats"]) || { published: 0, drafts: 0 },
  };
}

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  if (!session) {
    redirect("/auth/signin");
  }

  const data = await getDashboardData();

  return (
    <div className="space-y-8">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Dashboard</h1>
        <Link href="/products/new" className="btn btn-primary">
          + Add Product
        </Link>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <div className="card">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Total Products
          </h3>
          <p className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {data.totalProducts}
          </p>
        </div>

        <div className="card">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Niches
          </h3>
          <p className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {data.productCounts.length}
          </p>
        </div>

        <div className="card">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Published Posts
          </h3>
          <p className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {data.blogStats.published}
          </p>
        </div>

        <div className="card">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Stale Prices
          </h3>
          <p className={`mt-2 text-3xl font-bold ${
            data.staleListings.length > 0
              ? "text-amber-600 dark:text-amber-400"
              : "text-green-600 dark:text-green-400"
          }`}>
            {data.staleListings.length}
          </p>
        </div>
      </div>

      {/* Products by Niche */}
      <div className="card">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          Products by Niche
        </h2>
        {data.productCounts.length === 0 ? (
          <p className="text-gray-500 dark:text-gray-400">No niches configured yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.productCounts.map((niche) => (
              <Link
                key={niche.niche_id}
                href={`/products?niche=${niche.niche_id}`}
                className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-700 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors"
              >
                <span className="font-medium text-gray-900 dark:text-white">
                  {niche.display_name || niche.niche_name}
                </span>
                <span className="text-2xl font-bold text-blue-600 dark:text-blue-400">
                  {niche.count}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Recent Products */}
        <div className="card">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
              Recent Products
            </h2>
            <Link href="/products" className="text-sm text-blue-600 dark:text-blue-400 hover:underline">
              View all
            </Link>
          </div>
          {data.recentProducts.length === 0 ? (
            <p className="text-gray-500 dark:text-gray-400">No products yet.</p>
          ) : (
            <ul className="space-y-3">
              {data.recentProducts.map((product) => (
                <li key={product.id}>
                  <Link
                    href={`/products/${product.id}`}
                    className="flex justify-between items-center p-3 bg-gray-50 dark:bg-gray-700 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors"
                  >
                    <div>
                      <p className="font-medium text-gray-900 dark:text-white">
                        {product.name}
                      </p>
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        {product.niche_name}
                      </p>
                    </div>
                    <span className="text-xs text-gray-400">
                      {new Date(product.created_at).toLocaleDateString()}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Stale Price Alerts */}
        <div className="card">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            Stale Price Alerts
          </h2>
          {data.staleListings.length === 0 ? (
            <div className="flex items-center text-green-600 dark:text-green-400">
              <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              All prices are up to date!
            </div>
          ) : (
            <ul className="space-y-3">
              {data.staleListings.map((listing) => (
                <li
                  key={listing.id}
                  className="flex justify-between items-center p-3 bg-amber-50 dark:bg-amber-900/20 rounded-lg"
                >
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">
                      {listing.product_name}
                    </p>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {listing.network_name}
                    </p>
                  </div>
                  <span className="text-xs text-amber-600 dark:text-amber-400">
                    {listing.price_updated_at
                      ? new Date(listing.price_updated_at).toLocaleDateString()
                      : "Never updated"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
