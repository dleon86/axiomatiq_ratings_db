import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import { getAiSpendSummary, type AiSpendSummary } from "@/lib/ai-runs";

interface NicheHealth {
  niche_id: number;
  niche_name: string;
  display_name: string | null;
  total: number;
  published: number;
  drafts: number;
  missing_image: number;
  missing_link: number;
}

interface DashboardData {
  nicheHealth: NicheHealth[];
  totalProducts: number;
  totalDrafts: number;
  staleListingCount: number;
  staleListings: {
    id: number;
    product_id: number;
    product_name: string;
    network_name: string;
    price_updated_at: Date | null;
  }[];
  recentProducts: { id: number; name: string; status: string; niche_name: string; created_at: Date }[];
  blogStats: { published: number; drafts: number };
  aiSpend: AiSpendSummary;
}

async function getDashboardData(): Promise<DashboardData> {
  const [nicheHealth, totals, staleCountRow, staleListings, recentProducts, blogStats, aiSpend] =
    await Promise.all([
      sql`
        SELECT
          n.id as niche_id,
          n.name as niche_name,
          n.display_name,
          COUNT(p.id)::int as total,
          COUNT(p.id) FILTER (WHERE p.status = 'published')::int as published,
          COUNT(p.id) FILTER (WHERE p.status = 'draft')::int as drafts,
          COUNT(p.id) FILTER (
            WHERE (p.cloudinary_url IS NULL OR TRIM(p.cloudinary_url) = '')
              AND (p.images IS NULL OR jsonb_array_length(p.images) = 0)
          )::int as missing_image,
          COUNT(p.id) FILTER (
            WHERE NOT EXISTS (SELECT 1 FROM product_listings pl WHERE pl.product_id = p.id)
          )::int as missing_link
        FROM niches n
        LEFT JOIN products p ON n.id = p.niche_id
        GROUP BY n.id, n.name, n.display_name
        ORDER BY n.name
      `,
      sql`
        SELECT
          COUNT(*)::int as total,
          COUNT(*) FILTER (WHERE status = 'draft')::int as drafts
        FROM products
      `,
      sql`
        SELECT COUNT(*)::int as count
        FROM product_listings pl
        WHERE pl.price_updated_at < NOW() - INTERVAL '24 hours'
           OR pl.price_updated_at IS NULL
      `,
      sql`
        SELECT pl.id, pl.product_id, p.name as product_name, an.name as network_name, pl.price_updated_at
        FROM product_listings pl
        JOIN products p ON pl.product_id = p.id
        JOIN affiliate_networks an ON pl.network_id = an.id
        WHERE pl.price_updated_at < NOW() - INTERVAL '24 hours'
           OR pl.price_updated_at IS NULL
        ORDER BY pl.price_updated_at ASC NULLS FIRST
        LIMIT 10
      `,
      sql`
        SELECT p.id, p.name, p.status, n.name as niche_name, p.created_at
        FROM products p
        JOIN niches n ON p.niche_id = n.id
        ORDER BY p.created_at DESC
        LIMIT 6
      `,
      sql`
        SELECT
          COUNT(*) FILTER (WHERE status = 'published')::int as published,
          COUNT(*) FILTER (WHERE status = 'draft')::int as drafts
        FROM blog_posts
      `,
      getAiSpendSummary(6),
    ]);

  const totalRow = (totals[0] as { total: number; drafts: number }) || { total: 0, drafts: 0 };
  const staleCount = ((staleCountRow[0] as { count: number }) || { count: 0 }).count;

  return {
    nicheHealth: nicheHealth as NicheHealth[],
    totalProducts: totalRow.total,
    totalDrafts: totalRow.drafts,
    staleListingCount: staleCount,
    staleListings: staleListings as DashboardData["staleListings"],
    recentProducts: recentProducts as DashboardData["recentProducts"],
    blogStats: (blogStats[0] as DashboardData["blogStats"]) || { published: 0, drafts: 0 },
    aiSpend,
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
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Dashboard</h1>
        <div className="flex gap-3">
          <Link href="/products/discover" className="btn btn-secondary">
            Discover
          </Link>
          <Link href="/audit" className="btn btn-secondary">
            Content Audit
          </Link>
          <Link href="/products/new" className="btn btn-primary">
            + Add Product
          </Link>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <Link href="/products" className="card hover:shadow-md transition-shadow">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Total Products
          </h3>
          <p className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {data.totalProducts}
          </p>
        </Link>

        <Link href="/products?status=draft" className="card hover:shadow-md transition-shadow">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Drafts Pending
          </h3>
          <p className={`mt-2 text-3xl font-bold ${
            data.totalDrafts > 0
              ? "text-yellow-600 dark:text-yellow-400"
              : "text-green-600 dark:text-green-400"
          }`}>
            {data.totalDrafts}
          </p>
        </Link>

        <Link href="/blog" className="card hover:shadow-md transition-shadow">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Published Posts
          </h3>
          <p className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {data.blogStats.published}
            {data.blogStats.drafts > 0 && (
              <span className="text-sm font-normal text-gray-500 ml-2">
                ({data.blogStats.drafts} draft)
              </span>
            )}
          </p>
        </Link>

        <div className="card">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Stale Prices (&gt;24h)
          </h3>
          <p
            className={`mt-2 text-3xl font-bold ${
              data.staleListingCount > 0
                ? "text-amber-600 dark:text-amber-400"
                : "text-green-600 dark:text-green-400"
            }`}
          >
            {data.staleListingCount}
          </p>
        </div>
      </div>

      {/* Catalog Health by Niche */}
      <div className="card">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            Catalog Health by Vertical
          </h2>
          <Link href="/niches" className="text-sm text-blue-600 dark:text-blue-400 hover:underline">
            Manage niches
          </Link>
        </div>
        {data.nicheHealth.length === 0 ? (
          <p className="text-gray-500 dark:text-gray-400">No niches configured yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.nicheHealth.map((niche) => (
              <div
                key={niche.niche_id}
                className="p-4 bg-gray-50 dark:bg-gray-700/60 rounded-lg border border-gray-200 dark:border-gray-600 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <Link
                    href={`/products?niche=${niche.niche_id}`}
                    className="font-semibold text-gray-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    {niche.display_name || niche.niche_name}
                  </Link>
                  <span className="text-2xl font-bold text-blue-600 dark:text-blue-400">
                    {niche.total}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <Link
                    href={`/products?niche=${niche.niche_id}&status=published`}
                    className="p-2 rounded bg-white dark:bg-gray-800 text-center"
                  >
                    <div className="font-bold text-green-600 dark:text-green-400">
                      {niche.published}
                    </div>
                    <div className="text-gray-500">Published</div>
                  </Link>
                  <Link
                    href={`/products?niche=${niche.niche_id}&status=draft`}
                    className="p-2 rounded bg-white dark:bg-gray-800 text-center"
                  >
                    <div className="font-bold text-yellow-600 dark:text-yellow-400">
                      {niche.drafts}
                    </div>
                    <div className="text-gray-500">Drafts</div>
                  </Link>
                  <Link
                    href={`/products?niche=${niche.niche_id}`}
                    className="p-2 rounded bg-white dark:bg-gray-800 text-center"
                  >
                    <div className={`font-bold ${niche.missing_image > 0 ? "text-red-600 dark:text-red-400" : "text-gray-700 dark:text-gray-300"}`}>
                      {niche.missing_image}
                    </div>
                    <div className="text-gray-500">No Image</div>
                  </Link>
                  <Link
                    href={`/products?niche=${niche.niche_id}`}
                    className="p-2 rounded bg-white dark:bg-gray-800 text-center"
                  >
                    <div className={`font-bold ${niche.missing_link > 0 ? "text-amber-600 dark:text-amber-400" : "text-gray-700 dark:text-gray-300"}`}>
                      {niche.missing_link}
                    </div>
                    <div className="text-gray-500">No Link</div>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* AI Spend & Recent Runs */}
      <div className="card space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            AI Spend &amp; Recent Runs
          </h2>
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {data.aiSpend.totalRuns30d} runs (30d)
            {data.aiSpend.failedRuns30d > 0 ? ` · ${data.aiSpend.failedRuns30d} failed` : ""}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-700/60 border border-gray-200 dark:border-gray-600">
            <div className="text-xs text-gray-500 dark:text-gray-400">Today</div>
            <div className="mt-1 text-xl font-bold font-mono text-gray-900 dark:text-white">
              ${data.aiSpend.todayUsd.toFixed(4)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-700/60 border border-gray-200 dark:border-gray-600">
            <div className="text-xs text-gray-500 dark:text-gray-400">Last 7 Days</div>
            <div className="mt-1 text-xl font-bold font-mono text-gray-900 dark:text-white">
              ${data.aiSpend.last7dUsd.toFixed(4)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-700/60 border border-gray-200 dark:border-gray-600">
            <div className="text-xs text-gray-500 dark:text-gray-400">Last 30 Days</div>
            <div className="mt-1 text-xl font-bold font-mono text-gray-900 dark:text-white">
              ${data.aiSpend.last30dUsd.toFixed(4)}
            </div>
          </div>
        </div>
        {data.aiSpend.recentRuns.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
                <tr>
                  <th className="py-1.5 pr-3">Task</th>
                  <th className="py-1.5 pr-3">Target</th>
                  <th className="py-1.5 pr-3">Model</th>
                  <th className="py-1.5 pr-3 text-right">Est. Cost</th>
                  <th className="py-1.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {data.aiSpend.recentRuns.map((run) => (
                  <tr key={run.id}>
                    <td className="py-1.5 pr-3 font-medium capitalize text-gray-900 dark:text-white">
                      {run.task}
                    </td>
                    <td className="py-1.5 pr-3 text-gray-600 dark:text-gray-300 truncate max-w-[200px]">
                      {run.product_name || "—"}
                    </td>
                    <td className="py-1.5 pr-3 font-mono text-gray-500 dark:text-gray-400">
                      {run.model_id}
                    </td>
                    <td className="py-1.5 pr-3 text-right font-mono text-gray-700 dark:text-gray-200">
                      ${Number(run.estimated_cost_usd || 0).toFixed(4)}
                    </td>
                    <td className="py-1.5 text-right">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          run.status === "success"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                            : "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                        }`}
                      >
                        {run.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
                      <p className="font-medium text-gray-900 dark:text-white flex items-center gap-2">
                        {product.name}
                        {product.status === "draft" && (
                          <span className="text-xs px-1.5 py-0.5 rounded bg-yellow-100 dark:bg-yellow-900/40 text-yellow-700 dark:text-yellow-300">
                            Draft
                          </span>
                        )}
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

        {/* Stale Price Alerts (Clickable!) */}
        <div className="card">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
              Stale Price Alerts
            </h2>
            {data.staleListingCount > 10 && (
              <span className="text-xs text-gray-500 dark:text-gray-400">
                Showing oldest 10 of {data.staleListingCount}
              </span>
            )}
          </div>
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
                <li key={listing.id}>
                  <Link
                    href={`/products/${listing.product_id}`}
                    className="flex justify-between items-center p-3 bg-amber-50 dark:bg-amber-900/20 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/30 transition-colors"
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
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
