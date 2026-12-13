import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getRubricsForNiche, getTrustedSourcesForNiche, sql } from "@/lib/db";
import { researchAndRateProduct } from "@/lib/research";
import { formatAiError } from "@/lib/anthropic";
import type { TavilyImageCandidate } from "@/lib/tavily";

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
    const modelId =
      typeof body.modelId === "string" && body.modelId.trim() ? body.modelId.trim() : undefined;
    const autoFetchImages = Boolean(body.autoFetchImages);
    const amazonTitle =
      typeof body.amazonTitle === "string" && body.amazonTitle.trim()
        ? body.amazonTitle.trim()
        : undefined;
    const amazonSnippet =
      typeof body.amazonSnippet === "string" && body.amazonSnippet.trim()
        ? body.amazonSnippet.trim()
        : undefined;
    const approximatePrice =
      typeof body.approximatePrice === "string" && body.approximatePrice.trim()
        ? body.approximatePrice.trim()
        : undefined;
    const amazonImages: TavilyImageCandidate[] = Array.isArray(body.amazonImages)
      ? body.amazonImages
          .filter((img: unknown): img is { url: string; description?: string } =>
            Boolean(img && typeof img === "object" && typeof (img as { url?: unknown }).url === "string")
          )
          .map((img: { url: string; description?: string }) => ({
            url: img.url,
            description: img.description,
            source: "amazon" as const,
          }))
      : [];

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
      trustedSources.map((s) => s.domain),
      {
        modelId,
        amazonTitle,
        amazonSnippet,
        approximatePrice,
        amazonImages,
        autoFetchImages,
        imageFolder: niche.slug || "axiomatiq-products",
      }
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
