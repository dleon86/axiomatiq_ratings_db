import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import { normalizeProductTypes } from "@/lib/types";
import { slugifyProductName } from "@/lib/validation";
import { publishProductWithGate } from "@/lib/services/products";

function parsePositiveInt(value: string): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function parsePrice(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const parsed = Number(val);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) / 100 : null;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const productId = parsePositiveInt(id);
  if (!productId) {
    return NextResponse.json({ error: "Invalid product ID" }, { status: 400 });
  }

  try {
    const products = await sql`
      SELECT p.*, n.name as niche_name
      FROM products p
      JOIN niches n ON p.niche_id = n.id
      WHERE p.id = ${productId}
      LIMIT 1
    `;

    if (products.length === 0) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    const listings = await sql`
      SELECT pl.*, an.name as network_name
      FROM product_listings pl
      JOIN affiliate_networks an ON pl.network_id = an.id
      WHERE pl.product_id = ${productId}
      ORDER BY pl.id
    `;

    return NextResponse.json({
      ...products[0],
      listings,
    });
  } catch (error) {
    console.error("Error fetching product:", error);
    return NextResponse.json({ error: "Failed to fetch product" }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const productId = parsePositiveInt(id);
  if (!productId) {
    return NextResponse.json({ error: "Invalid product ID" }, { status: 400 });
  }

  try {
    const body = await request.json();
    const nicheId = Number(body.niche_id);
    const name = typeof body.name === "string" ? body.name.trim() : "";

    if (!Number.isInteger(nicheId) || nicheId <= 0 || !name) {
      return NextResponse.json({ error: "Valid niche_id and name are required" }, { status: 400 });
    }

    const slug = slugifyProductName(name);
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
    const hasResearchData = body.research_data !== undefined;
    const researchDataJson =
      body.research_data && typeof body.research_data === "object"
        ? JSON.stringify(body.research_data)
        : null;

    // Fetch existing listings to preserve raw_api_data and unchanged price_updated_at
    const existingListings = (await sql`
      SELECT id, network_id, external_id, affiliate_url, current_price, price_updated_at, raw_api_data
      FROM product_listings
      WHERE product_id = ${productId}
    `) as Array<{
      id: number;
      network_id: number;
      external_id: string | null;
      affiliate_url: string | null;
      current_price: string | number | null;
      price_updated_at: Date | null;
      raw_api_data: Record<string, unknown> | null;
    }>;

    const existingById = new Map(existingListings.map((l) => [l.id, l]));
    const incomingListings = Array.isArray(body.listings) ? body.listings : [];
    const validListings = incomingListings.filter((l: Record<string, unknown>) => {
      const nid = Number(l.network_id);
      const ext = typeof l.external_id === "string" && l.external_id.trim();
      const url = typeof l.affiliate_url === "string" && l.affiliate_url.trim();
      return Number.isInteger(nid) && nid > 0 && (ext || url);
    });

    const queries = [
      hasResearchData
        ? sql`
            UPDATE products
            SET
              niche_id = ${nicheId},
              name = ${name},
              slug = ${slug},
              type = ${JSON.stringify(type)}::jsonb,
              origin = ${origin},
              ratings = ${JSON.stringify(ratings)}::jsonb,
              tasting_notes = ${tastingNotes},
              pairing_suggestions = ${pairingSuggestions},
              cloudinary_url = ${primaryUrl},
              images = ${JSON.stringify(images)}::jsonb,
              status = ${status},
              research_data = ${researchDataJson}::jsonb,
              updated_at = NOW()
            WHERE id = ${productId}
          `
        : sql`
            UPDATE products
            SET
              niche_id = ${nicheId},
              name = ${name},
              slug = ${slug},
              type = ${JSON.stringify(type)}::jsonb,
              origin = ${origin},
              ratings = ${JSON.stringify(ratings)}::jsonb,
              tasting_notes = ${tastingNotes},
              pairing_suggestions = ${pairingSuggestions},
              cloudinary_url = ${primaryUrl},
              images = ${JSON.stringify(images)}::jsonb,
              status = ${status},
              updated_at = NOW()
            WHERE id = ${productId}
          `,
      sql`DELETE FROM product_listings WHERE product_id = ${productId}`,
      ...validListings.map((listing: Record<string, unknown>) => {
        const prev = listing.id ? existingById.get(Number(listing.id)) : undefined;
        const nextPrice = parsePrice(listing.current_price);
        const prevPrice = prev?.current_price !== null && prev?.current_price !== undefined ? Number(prev.current_price) : null;
        const priceChanged = nextPrice !== prevPrice;
        const priceUpdatedAt = priceChanged
          ? nextPrice !== null
            ? new Date().toISOString()
            : null
          : prev?.price_updated_at
          ? new Date(prev.price_updated_at).toISOString()
          : nextPrice !== null
          ? new Date().toISOString()
          : null;

        return sql`
          INSERT INTO product_listings (
            product_id, network_id, external_id, affiliate_url,
            current_price, weight, unit, price_updated_at, raw_api_data
          )
          VALUES (
            ${productId},
            ${Number(listing.network_id)},
            ${typeof listing.external_id === "string" && listing.external_id.trim() ? listing.external_id.trim() : null},
            ${typeof listing.affiliate_url === "string" && listing.affiliate_url.trim() ? listing.affiliate_url.trim() : null},
            ${nextPrice},
            ${listing.weight || null},
            ${listing.unit || null},
            ${priceUpdatedAt},
            ${prev?.raw_api_data ? JSON.stringify(prev.raw_api_data) : null}::jsonb
          )
        `;
      }),
    ];

    await sql.transaction(queries);

    return NextResponse.json({ id: productId, success: true });
  } catch (error) {
    console.error("Error updating product:", error);
    return NextResponse.json({ error: "Failed to update product" }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const productId = parsePositiveInt(id);
  if (!productId) {
    return NextResponse.json({ error: "Invalid product ID" }, { status: 400 });
  }

  try {
    const body = await request.json();
    if (body.status !== "draft" && body.status !== "published") {
      return NextResponse.json({ error: "status must be 'draft' or 'published'" }, { status: 400 });
    }

    if (body.status === "published" && body.validate_ready === true) {
      const gate = await publishProductWithGate(productId, { force: false });
      if (!gate.ok) {
        if (gate.notFound) {
          return NextResponse.json({ error: "Product not found" }, { status: 404 });
        }
        return NextResponse.json(
          { error: gate.error || "Product is not ready to publish", readiness: gate.readiness },
          { status: 422 }
        );
      }
      return NextResponse.json({
        success: true,
        product: { id: productId, status: "published" },
        readiness: gate.readiness,
      });
    }

    const result = await sql`
      UPDATE products
      SET status = ${body.status}, updated_at = NOW()
      WHERE id = ${productId}
      RETURNING id, status
    `;

    if (result.length === 0) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, product: result[0] });
  } catch (error) {
    console.error("Error patching product status:", error);
    return NextResponse.json({ error: "Failed to update product status" }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const productId = parsePositiveInt(id);
  if (!productId) {
    return NextResponse.json({ error: "Invalid product ID" }, { status: 400 });
  }

  try {
    await sql.transaction([
      sql`DELETE FROM product_listings WHERE product_id = ${productId}`,
      sql`DELETE FROM products WHERE id = ${productId}`,
    ]);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting product:", error);
    return NextResponse.json({ error: "Failed to delete product" }, { status: 500 });
  }
}
