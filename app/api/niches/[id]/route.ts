import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

function parsePositiveInt(value: string): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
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
  const nicheId = parsePositiveInt(id);
  if (!nicheId) {
    return NextResponse.json({ error: "Invalid niche ID" }, { status: 400 });
  }

  try {
    const niches = await sql`SELECT * FROM niches WHERE id = ${nicheId} LIMIT 1`;
    if (niches.length === 0) {
      return NextResponse.json({ error: "Niche not found" }, { status: 404 });
    }

    const [rubrics, sources] = await Promise.all([
      sql`SELECT * FROM rating_rubrics WHERE niche_id = ${nicheId} ORDER BY sort_order`,
      sql`SELECT * FROM trusted_sources WHERE niche_id = ${nicheId} ORDER BY priority DESC`,
    ]);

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
  const nicheId = parsePositiveInt(id);
  if (!nicheId) {
    return NextResponse.json({ error: "Invalid niche ID" }, { status: 400 });
  }

  try {
    const body = await request.json();
    const {
      name,
      slug,
      display_name,
      description_prompt,
      description_field_label,
      pairing_prompt,
      pairing_field_label,
      rubrics,
      trusted_sources,
    } = body;

    if (!name || !slug) {
      return NextResponse.json({ error: "Name and slug are required" }, { status: 400 });
    }

    const queries = [
      sql`
        UPDATE niches
        SET
          name = ${String(name).trim()},
          slug = ${String(slug).trim().toLowerCase()},
          display_name = ${display_name ? String(display_name).trim() : null},
          description_prompt = ${description_prompt ?? null},
          description_field_label = ${description_field_label || "Tasting Notes"},
          pairing_prompt = ${pairing_prompt ?? null},
          pairing_field_label = ${pairing_field_label || "Pairing Suggestions"}
        WHERE id = ${nicheId}
      `,
    ];

    if (Array.isArray(rubrics)) {
      queries.push(sql`DELETE FROM rating_rubrics WHERE niche_id = ${nicheId}`);
      for (let i = 0; i < rubrics.length; i++) {
        const rubric = rubrics[i];
        const minVal = Number.isFinite(Number(rubric.min_value)) ? Number(rubric.min_value) : 1;
        const maxVal = Number.isFinite(Number(rubric.max_value)) ? Number(rubric.max_value) : 10;
        queries.push(sql`
          INSERT INTO rating_rubrics (niche_id, metric_key, display_name, description, min_value, max_value, sort_order)
          VALUES (
            ${nicheId},
            ${String(rubric.metric_key).trim()},
            ${String(rubric.display_name).trim()},
            ${rubric.description || null},
            ${minVal},
            ${maxVal},
            ${i}
          )
        `);
      }
    }

    if (Array.isArray(trusted_sources)) {
      queries.push(sql`DELETE FROM trusted_sources WHERE niche_id = ${nicheId}`);
      for (let i = 0; i < trusted_sources.length; i++) {
        const source = trusted_sources[i];
        const priority = Number.isFinite(Number(source.priority)) ? Number(source.priority) : i;
        queries.push(sql`
          INSERT INTO trusted_sources (niche_id, domain, priority)
          VALUES (${nicheId}, ${String(source.domain).trim()}, ${priority})
        `);
      }
    }

    await sql.transaction(queries);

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
  const nicheId = parsePositiveInt(id);
  if (!nicheId) {
    return NextResponse.json({ error: "Invalid niche ID" }, { status: 400 });
  }

  try {
    const products = (await sql`
      SELECT COUNT(*)::int as count FROM products WHERE niche_id = ${nicheId}
    `) as Array<{ count: number }>;

    if (products[0].count > 0) {
      return NextResponse.json(
        { error: "Cannot delete niche with existing products" },
        { status: 400 }
      );
    }

    await sql.transaction([
      sql`DELETE FROM trusted_sources WHERE niche_id = ${nicheId}`,
      sql`DELETE FROM rating_rubrics WHERE niche_id = ${nicheId}`,
      sql`DELETE FROM niches WHERE id = ${nicheId}`,
    ]);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting niche:", error);
    return NextResponse.json({ error: "Failed to delete niche" }, { status: 500 });
  }
}
