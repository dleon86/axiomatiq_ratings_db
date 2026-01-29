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
  const nicheId = searchParams.get("nicheId");

  if (!nicheId) {
    return NextResponse.json({ error: "nicheId is required" }, { status: 400 });
  }

  try {
    const types = await sql`
      SELECT DISTINCT jsonb_array_elements_text(type) as type_name
      FROM products
      WHERE niche_id = ${parseInt(nicheId)}
        AND type IS NOT NULL
        AND jsonb_array_length(type) > 0
      ORDER BY type_name
    `;

    return NextResponse.json(types.map((t: { type_name: string }) => t.type_name));
  } catch (error) {
    console.error("Error fetching types:", error);
    return NextResponse.json({ error: "Failed to fetch types" }, { status: 500 });
  }
}
