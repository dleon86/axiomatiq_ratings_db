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
  const nicheId = Number(id);
  if (!Number.isInteger(nicheId) || nicheId <= 0) {
    return NextResponse.json({ error: "Invalid niche ID" }, { status: 400 });
  }

  try {
    const rubrics = await sql`
      SELECT * FROM rating_rubrics WHERE niche_id = ${nicheId} ORDER BY sort_order
    `;
    return NextResponse.json(rubrics);
  } catch (error) {
    console.error("Error fetching rubrics:", error);
    return NextResponse.json({ error: "Failed to fetch rubrics" }, { status: 500 });
  }
}
