import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql, getRubricsForNiche } from "@/lib/db";
import { generateNicheContent, formatAiError } from "@/lib/anthropic";
import { logAiRun } from "@/lib/ai-runs";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const type = Array.isArray(body.type)
      ? body.type.map(String).filter(Boolean)
      : typeof body.type === "string" && body.type.trim()
      ? [body.type.trim()]
      : [];
    const origin = typeof body.origin === "string" && body.origin.trim() ? body.origin.trim() : null;
    const nicheId = body.nicheId ? Number(body.nicheId) : null;
    const modelId =
      typeof body.modelId === "string" && body.modelId.trim() ? body.modelId.trim() : undefined;

    if (!name) {
      return NextResponse.json({ error: "name is required" }, { status: 400 });
    }

    const nicheRows = nicheId && Number.isInteger(nicheId) && nicheId > 0
      ? await sql`
          SELECT id, name, slug, description_prompt, pairing_prompt
          FROM niches WHERE id = ${nicheId} LIMIT 1
        `
      : await sql`
          SELECT id, name, slug, description_prompt, pairing_prompt
          FROM niches WHERE slug = 'cheese' LIMIT 1
        `;

    if (nicheRows.length === 0) {
      return NextResponse.json({ error: "Niche not found" }, { status: 404 });
    }

    const niche = nicheRows[0] as {
      id: number;
      name: string;
      slug: string;
      description_prompt: string | null;
      pairing_prompt: string | null;
    };

    const rubrics = await getRubricsForNiche(niche.id);
    if (rubrics.length === 0) {
      return NextResponse.json({ error: "No rating rubrics configured for this niche" }, { status: 400 });
    }

    const generated = await generateNicheContent({
      name,
      type,
      origin,
      nicheName: niche.name,
      nicheSlug: niche.slug,
      descriptionPrompt: niche.description_prompt,
      pairingPrompt: niche.pairing_prompt,
      modelId,
      rubrics: rubrics.map((r) => ({
        metric_key: r.metric_key,
        display_name: r.display_name,
        description: r.description,
        min_value: r.min_value,
        max_value: r.max_value,
      })),
    });

    await logAiRun({
      task: "audit",
      nicheId: niche.id,
      productName: name,
      modelId: generated.modelId,
      provider: generated.modelId.split(":")[0] || "anthropic",
      inputTokens: generated.usage.inputTokens,
      outputTokens: generated.usage.outputTokens,
      estimatedCostUsd: generated.usage.estimatedCostUsd,
      status: "success",
    });

    return NextResponse.json(generated);
  } catch (error) {
    console.error("AI content generation error:", error);
    return NextResponse.json(
      { error: formatAiError(error, "Failed to generate content") },
      { status: 500 }
    );
  }
}
