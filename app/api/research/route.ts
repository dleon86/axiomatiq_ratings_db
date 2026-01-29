// app/api/research/route.ts

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getRubricsForNiche, sql } from "@/lib/db";
import { researchAndRateProduct } from "@/lib/research";

export async function POST(request: NextRequest) {
  // Auth check
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { productName, nicheId } = body;

    if (!productName || !nicheId) {
      return NextResponse.json(
        { error: "productName and nicheId are required" },
        { status: 400 }
      );
    }

    // Get niche with prompt templates
    const niches = await sql`
      SELECT id, name, description_prompt, pairing_prompt
      FROM niches WHERE id = ${nicheId} LIMIT 1
    `;
    if (niches.length === 0) {
      return NextResponse.json({ error: "Niche not found" }, { status: 404 });
    }
    const niche = niches[0];

    // Get rubrics for this niche
    const rubrics = await getRubricsForNiche(nicheId);

    // Run research pipeline with niche-specific prompts
    const result = await researchAndRateProduct(
      productName,
      niche.name as string,
      rubrics.map((r) => ({
        metric_key: r.metric_key,
        display_name: r.display_name,
        min_value: r.min_value,
        max_value: r.max_value,
      })),
      {
        descriptionPrompt: niche.description_prompt as string | null,
        pairingPrompt: niche.pairing_prompt as string | null,
      }
    );

    return NextResponse.json(result);
  } catch (error) {
    console.error("Research error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Research failed" },
      { status: 500 }
    );
  }
}
