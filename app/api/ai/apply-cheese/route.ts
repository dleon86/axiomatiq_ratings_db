import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import type { ContentGenerationOutput } from "@/lib/ai-types";

interface ApplyRequest {
  id: number;
  content: ContentGenerationOutput;
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as ApplyRequest;
    const id = Number(body.id);
    const content = body.content;

    if (!Number.isInteger(id) || id <= 0 || !content || typeof content !== "object") {
      return NextResponse.json({ error: "Valid id and content are required" }, { status: 400 });
    }

    const tastingNotes = typeof content.tasting_notes === "string" ? content.tasting_notes : "";
    const pairingSuggestions =
      typeof content.pairing_suggestions === "string" ? content.pairing_suggestions : "";

    const sanitizedRatings: Record<string, number> = {};
    if (content.ratings && typeof content.ratings === "object") {
      for (const [key, value] of Object.entries(content.ratings)) {
        const num = Number(value);
        if (Number.isFinite(num)) {
          sanitizedRatings[key] = Math.max(0, Math.min(10, Math.round(num * 10) / 10));
        }
      }
    }

    const updated = await sql`
      UPDATE products
      SET
        tasting_notes = ${tastingNotes},
        pairing_suggestions = ${pairingSuggestions},
        ratings = ${JSON.stringify(sanitizedRatings)}::jsonb,
        updated_at = NOW()
      WHERE id = ${id}
      RETURNING id, tasting_notes, pairing_suggestions, ratings
    `;

    if (updated.length === 0) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, product: updated[0] });
  } catch (error) {
    console.error("Error applying AI content:", error);
    return NextResponse.json({ error: "Failed to apply content" }, { status: 500 });
  }
}
