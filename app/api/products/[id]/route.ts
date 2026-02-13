import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const productId = parseInt(id);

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
  const productId = parseInt(id);

  try {
    const body = await request.json();
    const {
      niche_id,
      name,
      type,
      origin,
      ratings,
      tasting_notes,
      pairing_suggestions,
      cloudinary_url,
      images,
      status,
      listings,
    } = body;

    // Update product
    await sql`
      UPDATE products
      SET
        niche_id = ${niche_id},
        name = ${name},
        type = ${JSON.stringify(type || [])},
        origin = ${origin || null},
        ratings = ${JSON.stringify(ratings || {})},
        tasting_notes = ${tasting_notes || null},
        pairing_suggestions = ${pairing_suggestions || null},
        cloudinary_url = ${cloudinary_url || null},
        images = ${JSON.stringify(images || [])},
        status = ${status || 'published'},
        updated_at = NOW()
      WHERE id = ${productId}
    `;

    // Delete existing listings and re-insert
    await sql`DELETE FROM product_listings WHERE product_id = ${productId}`;

    if (listings && Array.isArray(listings)) {
      for (const listing of listings) {
        if (listing.network_id && (listing.external_id || listing.affiliate_url)) {
          await sql`
            INSERT INTO product_listings (product_id, network_id, external_id, affiliate_url, current_price, weight, unit, price_updated_at)
            VALUES (
              ${productId},
              ${listing.network_id},
              ${listing.external_id || null},
              ${listing.affiliate_url || null},
              ${listing.current_price ? parseFloat(listing.current_price) : null},
              ${listing.weight || null},
              ${listing.unit || null},
              NOW()
            )
          `;
        }
      }
    }

    return NextResponse.json({ id: productId, success: true });
  } catch (error) {
    console.error("Error updating product:", error);
    return NextResponse.json({ error: "Failed to update product" }, { status: 500 });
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
  const productId = parseInt(id);

  try {
    // Delete listings first (foreign key constraint)
    await sql`DELETE FROM product_listings WHERE product_id = ${productId}`;
    await sql`DELETE FROM products WHERE id = ${productId}`;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting product:", error);
    return NextResponse.json({ error: "Failed to delete product" }, { status: 500 });
  }
}
