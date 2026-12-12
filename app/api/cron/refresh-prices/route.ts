import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { lookupAsins } from "@/lib/paapi";

// Vercel Cron handler - runs daily
export async function GET(request: NextRequest) {
  // Fail-closed cron auth
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    console.error("CRON_SECRET is not configured");
    return NextResponse.json({ error: "Cron not configured" }, { status: 503 });
  }

  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // PAAPI is currently blocked until Associate eligibility is granted
  if (process.env.AMAZON_PAAPI_ENABLED !== "true") {
    return NextResponse.json({
      message: "Skipped: Amazon PAAPI is disabled (set AMAZON_PAAPI_ENABLED=true when eligible)",
      updated: 0,
    });
  }

  try {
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

    const asins = listings
      .map((l) => l.external_id as string | null)
      .filter((asin): asin is string => Boolean(asin));

    if (asins.length === 0) {
      return NextResponse.json({
        message: "No valid ASINs found",
        updated: 0,
      });
    }

    const productData = await lookupAsins(asins);

    let updated = 0;
    const errors: string[] = [];

    for (const listing of listings) {
      const asin = listing.external_id as string | null;
      if (!asin) continue;

      const data = productData.get(asin);
      if (data) {
        try {
          await sql`
            UPDATE product_listings
            SET
              current_price = ${data.price},
              affiliate_url = ${data.detailPageUrl},
              raw_api_data = ${JSON.stringify(data.rawResponse)}::jsonb,
              price_updated_at = NOW(),
              updated_at = NOW()
            WHERE id = ${listing.id}
          `;
          updated++;
        } catch (err) {
          errors.push(`Failed to update listing ${listing.id}: ${err instanceof Error ? err.message : "unknown"}`);
        }
      } else {
        errors.push(`No data returned for ASIN ${asin}`);
      }
    }

    return NextResponse.json({
      message: "Price refresh complete",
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
