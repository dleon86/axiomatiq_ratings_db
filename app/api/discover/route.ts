import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import { discoverProductsForNiche, formatAiError } from "@/lib/anthropic";
import { searchAmazon } from "@/lib/tavily";
import { buildAmazonSearchUrl } from "@/lib/amazon";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const query = typeof body.query === "string" ? body.query.trim() : "";
    const nicheId = Number(body.nicheId);

    if (!query || !Number.isInteger(nicheId) || nicheId <= 0) {
      return NextResponse.json(
        { error: "Valid query and nicheId are required" },
        { status: 400 }
      );
    }

    const niches = (await sql`
      SELECT id, name, slug, display_name FROM niches WHERE id = ${nicheId} LIMIT 1
    `) as Array<{ id: number; name: string; slug: string; display_name: string | null }>;

    if (niches.length === 0) {
      return NextResponse.json({ error: "Niche not found" }, { status: 404 });
    }
    const niche = niches[0];

    const existingRows = (await sql`
      SELECT name FROM products WHERE niche_id = ${nicheId}
    `) as Array<{ name: string }>;
    const existingNames = existingRows.map((r) => r.name);
    const existingNormalized = new Set(existingNames.map((n) => n.trim().toLowerCase()));

    const rawSuggestions = await discoverProductsForNiche({
      query,
      nicheName: niche.name,
      nicheSlug: niche.slug,
      displayName: niche.display_name,
      existingProductNames: existingNames,
    });

    const amazonResults = await Promise.allSettled(
      rawSuggestions.map((s) => searchAmazon(s.name))
    );

    const suggestions = rawSuggestions.map((s, i) => {
      const result = amazonResults[i];
      const amazon =
        result.status === "fulfilled"
          ? result.value
          : {
              url: buildAmazonSearchUrl(s.name),
              asin: null,
              direct: false,
            };

      const normalized = s.name.trim().toLowerCase();
      const alreadyInDb =
        existingNormalized.has(normalized) ||
        existingNames.some((existing) => {
          const e = existing.trim().toLowerCase();
          return e.includes(normalized) || normalized.includes(e);
        });

      return {
        ...s,
        amazonUrl: amazon.url,
        amazonAsin: amazon.asin,
        amazonUrlDirect: amazon.direct,
        alreadyInDb,
      };
    });

    return NextResponse.json({ suggestions });
  } catch (error) {
    console.error("Discovery error:", error);
    return NextResponse.json(
      { error: formatAiError(error, "Product discovery failed") },
      { status: 500 }
    );
  }
}
