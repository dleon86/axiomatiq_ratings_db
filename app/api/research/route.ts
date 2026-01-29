// app/api/research/route.ts

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getRubricsForNiche, getNiches } from "@/lib/db";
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

    // Get niche name
    const niches = await getNiches();
    const niche = niches.find((n) => n.id === nicheId);
    if (!niche) {
      return NextResponse.json({ error: "Niche not found" }, { status: 404 });
    }

    // Get rubrics for this niche
    const rubrics = await getRubricsForNiche(nicheId);

    // Run research pipeline
    const result = await researchAndRateProduct(
      productName,
      niche.name,
      rubrics.map((r) => ({
        metric_key: r.metric_key,
        display_name: r.display_name,
        min_value: r.min_value,
        max_value: r.max_value,
      }))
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
