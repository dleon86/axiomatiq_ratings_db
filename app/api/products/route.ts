import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const nicheId = searchParams.get("niche_id");

  try {
    let products;
    if (nicheId) {
      products = await sql`
        SELECT p.*, n.name as niche_name
        FROM products p
        JOIN niches n ON p.niche_id = n.id
        WHERE p.niche_id = ${parseInt(nicheId)}
        ORDER BY p.name
      `;
    } else {
      products = await sql`
        SELECT p.*, n.name as niche_name
        FROM products p
        JOIN niches n ON p.niche_id = n.id
        ORDER BY p.name
      `;
    }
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
      research_data,
      listings,
    } = body;

    if (!niche_id || !name) {
      return NextResponse.json({ error: "Niche and name are required" }, { status: 400 });
    }

    // Insert product
    const result = await sql`
      INSERT INTO products (niche_id, name, type, origin, ratings, tasting_notes, pairing_suggestions, cloudinary_url, images, status, research_data)
      VALUES (
        ${niche_id},
        ${name},
        ${JSON.stringify(type || [])},
        ${origin || null},
        ${JSON.stringify(ratings || {})},
        ${tasting_notes || null},
        ${pairing_suggestions || null},
        ${cloudinary_url || null},
        ${JSON.stringify(images || [])},
        ${status || 'published'},
        ${research_data ? JSON.stringify(research_data) : null}
      )
      RETURNING id
    `;

    const productId = result[0].id;

    // Insert listings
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
    console.error("Error creating product:", error);
    return NextResponse.json({ error: "Failed to create product" }, { status: 500 });
  }
}
