import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { lookupAsins } from "@/lib/paapi";

// Vercel Cron handler - runs daily
export async function GET(request: NextRequest) {
  // Verify cron secret in production
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    // Get all Amazon listings that need price refresh (older than 24 hours or never updated)
    const listings = await sql`
      SELECT pl.id, pl.product_id, pl.external_id, p.name as product_name
      FROM product_listings pl
      JOIN products p ON pl.product_id = p.id
      JOIN affiliate_networks an ON pl.network_id = an.id
      WHERE an.api_type = 'paapi'
        AND pl.external_id IS NOT NULL
        AND (pl.price_updated_at < NOW() - INTERVAL '24 hours' OR pl.price_updated_at IS NULL)
      ORDER BY pl.price_updated_at ASC NULLS FIRST
      LIMIT 100
    `;

    if (listings.length === 0) {
      return NextResponse.json({
        message: "No listings need updating",
        updated: 0,
      });
    }

    // Extract ASINs
    const asins = listings
      .map(l => l.external_id)
      .filter((asin): asin is string => asin !== null);

    if (asins.length === 0) {
      return NextResponse.json({
        message: "No valid ASINs found",
        updated: 0,
      });
    }

    // Lookup prices in batch
    const productData = await lookupAsins(asins);

    // Update each listing
    let updated = 0;
    const errors: string[] = [];

    for (const listing of listings) {
      if (!listing.external_id) continue;

      const data = productData.get(listing.external_id);
      if (data) {
        try {
          await sql`
            UPDATE product_listings
            SET
              current_price = ${data.price},
              affiliate_url = ${data.detailPageUrl},
              raw_api_data = ${JSON.stringify(data.rawResponse)},
              price_updated_at = NOW(),
              updated_at = NOW()
            WHERE id = ${listing.id}
          `;
          updated++;
        } catch (err) {
          errors.push(`Failed to update listing ${listing.id}: ${err}`);
        }
      } else {
        errors.push(`No data returned for ASIN ${listing.external_id}`);
      }
    }

    return NextResponse.json({
      message: `Price refresh complete`,
      total: listings.length,
      updated,
      errors: errors.length > 0 ? errors : undefined,
    });
  } catch (error) {
    console.error("Cron error:", error);
    return NextResponse.json(
      { error: "Failed to refresh prices" },
      { status: 500 }
    );
  }
}
