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
  const nicheId = parseInt(id);

  try {
    const niches = await sql`SELECT * FROM niches WHERE id = ${nicheId} LIMIT 1`;
    if (niches.length === 0) {
      return NextResponse.json({ error: "Niche not found" }, { status: 404 });
    }

    const rubrics = await sql`
      SELECT * FROM rating_rubrics WHERE niche_id = ${nicheId} ORDER BY sort_order
    `;

    const sources = await sql`
      SELECT * FROM trusted_sources WHERE niche_id = ${nicheId} ORDER BY priority DESC
    `;

    return NextResponse.json({
      ...niches[0],
      rubrics,
      trusted_sources: sources,
    });
  } catch (error) {
    console.error("Error fetching niche:", error);
    return NextResponse.json({ error: "Failed to fetch niche" }, { status: 500 });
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
  const nicheId = parseInt(id);

  try {
    const body = await request.json();
    const { name, slug, display_name, rubrics, trusted_sources } = body;

    // Update niche
    await sql`
      UPDATE niches
      SET name = ${name}, slug = ${slug}, display_name = ${display_name || null}
      WHERE id = ${nicheId}
    `;

    // Update rubrics
    if (rubrics && Array.isArray(rubrics)) {
      await sql`DELETE FROM rating_rubrics WHERE niche_id = ${nicheId}`;
      for (let i = 0; i < rubrics.length; i++) {
        const rubric = rubrics[i];
        await sql`
          INSERT INTO rating_rubrics (niche_id, metric_key, display_name, description, min_value, max_value, sort_order)
          VALUES (
            ${nicheId},
            ${rubric.metric_key},
            ${rubric.display_name},
            ${rubric.description || null},
            ${rubric.min_value || 1},
            ${rubric.max_value || 10},
            ${i}
          )
        `;
      }
    }

    // Update trusted sources
    if (trusted_sources && Array.isArray(trusted_sources)) {
      await sql`DELETE FROM trusted_sources WHERE niche_id = ${nicheId}`;
      for (let i = 0; i < trusted_sources.length; i++) {
        const source = trusted_sources[i];
        await sql`
          INSERT INTO trusted_sources (niche_id, domain, priority)
          VALUES (${nicheId}, ${source.domain}, ${source.priority || i})
        `;
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error updating niche:", error);
    return NextResponse.json({ error: "Failed to update niche" }, { status: 500 });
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
  const nicheId = parseInt(id);

  try {
    // Check if niche has products
    const products = await sql`SELECT COUNT(*)::int as count FROM products WHERE niche_id = ${nicheId}`;
    if (products[0].count > 0) {
      return NextResponse.json(
        { error: "Cannot delete niche with existing products" },
        { status: 400 }
      );
    }

    await sql`DELETE FROM trusted_sources WHERE niche_id = ${nicheId}`;
    await sql`DELETE FROM rating_rubrics WHERE niche_id = ${nicheId}`;
    await sql`DELETE FROM niches WHERE id = ${nicheId}`;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting niche:", error);
    return NextResponse.json({ error: "Failed to delete niche" }, { status: 500 });
  }
}
