import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import {
  createOrUpsertProduct,
  DuplicateProductError,
  type ProductConflictStrategy,
} from "@/lib/services/products";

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
      return NextResponse.json(
        { error: "Valid niche_id and name are required" },
        { status: 400 }
      );
    }

    const onConflict: ProductConflictStrategy =
      body.on_conflict === "skip" || body.on_conflict === "update" || body.on_conflict === "error"
        ? body.on_conflict
        : "error";

    const result = await createOrUpsertProduct(
      {
        niche_id: nicheId,
        name,
        type: body.type,
        origin: body.origin,
        ratings: body.ratings,
        tasting_notes: body.tasting_notes,
        pairing_suggestions: body.pairing_suggestions,
        cloudinary_url: body.cloudinary_url,
        images: body.images,
        status: body.status === "draft" ? "draft" : "published",
        research_data: body.research_data,
        listings: body.listings,
      },
      { onConflict }
    );

    return NextResponse.json({
      id: result.id,
      slug: result.slug,
      action: result.action,
      success: true,
    });
  } catch (error) {
    if (error instanceof DuplicateProductError) {
      return NextResponse.json(
        {
          error: `Product "${error.existingName}" already exists in this niche (ID #${error.existingId}).`,
          existingId: error.existingId,
          slug: error.slug,
        },
        { status: 409 }
      );
    }
    console.error("Error creating product:", error);
    return NextResponse.json({ error: "Failed to create product" }, { status: 500 });
  }
}
