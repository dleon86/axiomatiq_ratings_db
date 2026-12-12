import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import { normalizeProductTypes } from "@/lib/types";

function parsePrice(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const parsed = Number(val);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) / 100 : null;
}

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const nicheIdParam = searchParams.get("niche_id");

  try {
    if (nicheIdParam) {
      const nicheId = Number(nicheIdParam);
      if (!Number.isInteger(nicheId) || nicheId <= 0) {
        return NextResponse.json({ error: "Invalid niche_id" }, { status: 400 });
      }
      const products = await sql`
        SELECT p.*, n.name as niche_name
        FROM products p
        JOIN niches n ON p.niche_id = n.id
        WHERE p.niche_id = ${nicheId}
        ORDER BY p.name
      `;
      return NextResponse.json(products);
    }

    const products = await sql`
      SELECT p.*, n.name as niche_name
      FROM products p
      JOIN niches n ON p.niche_id = n.id
      ORDER BY p.name
    `;
    return NextResponse.json(products);
  } catch (error) {
    console.error("Error fetching products:", error);
    return NextResponse.json({ error: "Failed to fetch products" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const nicheId = Number(body.niche_id);
    const name = typeof body.name === "string" ? body.name.trim() : "";

    if (!Number.isInteger(nicheId) || nicheId <= 0 || !name) {
      return NextResponse.json({ error: "Valid niche_id and name are required" }, { status: 400 });
    }

    const type = normalizeProductTypes(body.type);
    const origin = typeof body.origin === "string" && body.origin.trim() ? body.origin.trim() : null;
    const ratings = body.ratings && typeof body.ratings === "object" ? body.ratings : {};
    const tastingNotes = typeof body.tasting_notes === "string" && body.tasting_notes.trim() ? body.tasting_notes : null;
    const pairingSuggestions =
      typeof body.pairing_suggestions === "string" && body.pairing_suggestions.trim()
        ? body.pairing_suggestions
        : null;
    const images = Array.isArray(body.images) ? body.images : [];
    const primaryUrl =
      (typeof body.cloudinary_url === "string" && body.cloudinary_url.trim()) ||
      images[0]?.url ||
      null;
    const status = body.status === "draft" ? "draft" : "published";
    const researchData = body.research_data && typeof body.research_data === "object" ? body.research_data : null;
    const listings = Array.isArray(body.listings) ? body.listings : [];

    const result = await sql`
      INSERT INTO products (
        niche_id, name, type, origin, ratings, tasting_notes, pairing_suggestions,
        cloudinary_url, images, status, research_data
      )
      VALUES (
        ${nicheId},
        ${name},
        ${JSON.stringify(type)}::jsonb,
        ${origin},
        ${JSON.stringify(ratings)}::jsonb,
        ${tastingNotes},
        ${pairingSuggestions},
        ${primaryUrl},
        ${JSON.stringify(images)}::jsonb,
        ${status},
        ${researchData ? JSON.stringify(researchData) : null}::jsonb
      )
      RETURNING id
    `;

    const productId = (result[0] as { id: number }).id;

    for (const listing of listings) {
      const networkId = Number(listing.network_id);
      const externalId = typeof listing.external_id === "string" && listing.external_id.trim() ? listing.external_id.trim() : null;
      const affiliateUrl = typeof listing.affiliate_url === "string" && listing.affiliate_url.trim() ? listing.affiliate_url.trim() : null;
      if (Number.isInteger(networkId) && networkId > 0 && (externalId || affiliateUrl)) {
        const price = parsePrice(listing.current_price);
        await sql`
          INSERT INTO product_listings (
            product_id, network_id, external_id, affiliate_url,
            current_price, weight, unit, price_updated_at
          )
          VALUES (
            ${productId},
            ${networkId},
            ${externalId},
            ${affiliateUrl},
            ${price},
            ${listing.weight || null},
            ${listing.unit || null},
            ${price !== null ? new Date().toISOString() : null}
          )
        `;
      }
    }

    return NextResponse.json({ id: productId, success: true });
  } catch (error) {
    console.error("Error creating product:", error);
    return NextResponse.json({ error: "Failed to create product" }, { status: 500 });
  }
}
