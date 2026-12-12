import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const niches = await sql`SELECT * FROM niches ORDER BY name`;
    return NextResponse.json(niches);
  } catch (error) {
    console.error("Error fetching niches:", error);
    return NextResponse.json({ error: "Failed to fetch niches" }, { status: 500 });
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
      name,
      slug,
      display_name,
      description_prompt,
      description_field_label,
      pairing_prompt,
      pairing_field_label,
    } = body;

    if (!name || !slug) {
      return NextResponse.json({ error: "Name and slug are required" }, { status: 400 });
    }

    const result = await sql`
      INSERT INTO niches (
        name, slug, display_name,
        description_prompt, description_field_label,
        pairing_prompt, pairing_field_label
      )
      VALUES (
        ${String(name).trim()},
        ${String(slug).trim().toLowerCase()},
        ${display_name ? String(display_name).trim() : null},
        ${description_prompt || null},
        ${description_field_label || "Tasting Notes"},
        ${pairing_prompt || null},
        ${pairing_field_label || "Pairing Suggestions"}
      )
      RETURNING id
    `;

    return NextResponse.json({ id: (result[0] as { id: number }).id, success: true });
  } catch (error) {
    console.error("Error creating niche:", error);
    return NextResponse.json({ error: "Failed to create niche" }, { status: 500 });
  }
}
