import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getRubricsForNiche, getTrustedSourcesForNiche, sql } from "@/lib/db";
import { researchAndRateProduct } from "@/lib/research";
import { formatAiError } from "@/lib/anthropic";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const productName = typeof body.productName === "string" ? body.productName.trim() : "";
    const nicheId = Number(body.nicheId);

    if (!productName || !Number.isInteger(nicheId) || nicheId <= 0) {
      return NextResponse.json(
        { error: "Valid productName and nicheId are required" },
        { status: 400 }
      );
    }

    const niches = (await sql`
      SELECT id, name, slug, description_prompt, pairing_prompt
      FROM niches WHERE id = ${nicheId} LIMIT 1
    `) as Array<{
      id: number;
      name: string;
      slug: string;
      description_prompt: string | null;
      pairing_prompt: string | null;
    }>;

    if (niches.length === 0) {
      return NextResponse.json({ error: "Niche not found" }, { status: 404 });
    }
    const niche = niches[0];

    const [rubrics, trustedSources] = await Promise.all([
      getRubricsForNiche(nicheId),
      getTrustedSourcesForNiche(nicheId),
    ]);

    const result = await researchAndRateProduct(
      productName,
      niche.slug || niche.name,
      rubrics.map((r) => ({
        metric_key: r.metric_key,
        display_name: r.display_name,
        min_value: r.min_value,
        max_value: r.max_value,
      })),
      {
        descriptionPrompt: niche.description_prompt,
        pairingPrompt: niche.pairing_prompt,
      },
      trustedSources.map((s) => s.domain)
    );

    return NextResponse.json(result);
  } catch (error) {
    console.error("Research error:", error);
    return NextResponse.json(
      { error: formatAiError(error, "Failed to complete product research") },
      { status: 500 }
    );
  }
}
