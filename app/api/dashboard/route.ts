import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    // Get product counts by niche
    const productCounts = await sql`
      SELECT n.id as niche_id, n.name as niche_name, n.display_name, COUNT(p.id)::int as count
      FROM niches n
      LEFT JOIN products p ON n.id = p.niche_id
      GROUP BY n.id, n.name, n.display_name
      ORDER BY n.name
    `;

    // Get total products
    const totalProducts = await sql`SELECT COUNT(*)::int as count FROM products`;

    // Get stale price alerts (listings not updated in 24+ hours)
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

    // Get recent products
    const recentProducts = await sql`
      SELECT p.id, p.name, n.name as niche_name, p.created_at
      FROM products p
      JOIN niches n ON p.niche_id = n.id
      ORDER BY p.created_at DESC
      LIMIT 5
    `;

    // Get blog post stats
    const blogStats = await sql`
      SELECT
        COUNT(*) FILTER (WHERE status = 'published')::int as published,
        COUNT(*) FILTER (WHERE status = 'draft')::int as drafts
      FROM blog_posts
    `;

    return NextResponse.json({
      productCounts,
      totalProducts: totalProducts[0].count,
      staleListings,
      recentProducts,
      blogStats: blogStats[0],
    });
  } catch (error) {
    console.error("Error fetching dashboard data:", error);
    return NextResponse.json({ error: "Failed to fetch dashboard data" }, { status: 500 });
  }
}
