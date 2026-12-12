import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import { normalizeProductTypes } from "@/lib/types";

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const nicheIdParam = searchParams.get("nicheId");
  const nicheId = Number(nicheIdParam);

  if (!nicheIdParam || !Number.isInteger(nicheId) || nicheId <= 0) {
    return NextResponse.json({ error: "Valid nicheId is required" }, { status: 400 });
  }

  try {
    const types = (await sql`
      SELECT DISTINCT jsonb_array_elements_text(type) as type_name
      FROM products
      WHERE niche_id = ${nicheId}
        AND type IS NOT NULL
        AND jsonb_typeof(type) = 'array'
        AND jsonb_array_length(type) > 0
      ORDER BY type_name
    `) as Array<{ type_name: string }>;

    const canonical = normalizeProductTypes(types.map((t) => t.type_name)).sort((a, b) =>
      a.localeCompare(b)
    );
    return NextResponse.json(canonical);
  } catch (error) {
    console.error("Error fetching types:", error);
    return NextResponse.json({ error: "Failed to fetch types" }, { status: 500 });
  }
}
