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
    const { name, slug, display_name } = body;

    if (!name || !slug) {
      return NextResponse.json({ error: "Name and slug are required" }, { status: 400 });
    }

    const result = await sql`
      INSERT INTO niches (name, slug, display_name)
      VALUES (${name}, ${slug}, ${display_name || null})
      RETURNING id
    `;

    return NextResponse.json({ id: result[0].id, success: true });
  } catch (error) {
    console.error("Error creating niche:", error);
    return NextResponse.json({ error: "Failed to create niche" }, { status: 500 });
  }
}
