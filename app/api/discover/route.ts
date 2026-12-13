import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import { discoverProductsForNiche, formatAiError } from "@/lib/anthropic";
import { searchAmazon } from "@/lib/tavily";
import { buildAmazonSearchUrl } from "@/lib/amazon";
import { mergeListingEstimates } from "@/lib/listing-parser";

export const maxDuration = 60;

const GENERIC_CERT_TOKENS = new Set(["aoc", "aop", "dop", "igp", "pdo", "pgi"]);

function normalizeProductNameForMatch(name: string): { full: string; tokens: string[] } {
  const cleaned = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  const tokens = cleaned
    .split(/\s+/)
    .filter((t) => t.length > 0 && !GENERIC_CERT_TOKENS.has(t));

  return { full: tokens.join(" "), tokens };
}

function findExistingProductMatch(suggestionName: string, existingNames: string[]): string | null {
  const cand = normalizeProductNameForMatch(suggestionName);
  if (!cand.full) return null;

  for (const existing of existingNames) {
    const ex = normalizeProductNameForMatch(existing);
    if (!ex.full) continue;

    // 1. Exact normalized name match (ignoring accents, punctuation, AOC/AOP/DOP)
    if (cand.full === ex.full) {
      return existing;
    }

    // 2. High symmetric token overlap ONLY when both names are multi-word
    //    (prevents single-word "Gouda" from matching "Beemster XO Smoked Gouda")
    if (cand.tokens.length >= 2 && ex.tokens.length >= 2) {
      const candSet = new Set(cand.tokens);
      const exSet = new Set(ex.tokens);
      let intersection = 0;
      for (const t of candSet) {
        if (exSet.has(t)) intersection++;
      }
      const union = new Set([...candSet, ...exSet]).size;
      const jaccard = union > 0 ? intersection / union : 0;
      if (jaccard >= 0.8) {
        return existing;
      }
    }
  }

  return null;
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const query = typeof body.query === "string" ? body.query.trim() : "";
    const nicheId = Number(body.nicheId);
    const modelId = typeof body.modelId === "string" && body.modelId.trim() ? body.modelId.trim() : undefined;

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

    const discovery = await discoverProductsForNiche({
      query,
      nicheName: niche.name,
      nicheSlug: niche.slug,
      displayName: niche.display_name,
      existingProductNames: existingNames,
      modelId,
    });

    const amazonResults = await Promise.allSettled(
      discovery.suggestions.map((s) => searchAmazon(s.name))
    );

    const suggestions = discovery.suggestions.map((s, i) => {
      const result = amazonResults[i];
      const amazon =
        result.status === "fulfilled"
          ? result.value
          : {
              url: buildAmazonSearchUrl(s.name),
              asin: null,
              direct: false,
              title: undefined,
              snippet: undefined,
              images: [],
            };

      const matchedExistingName = findExistingProductMatch(s.name, existingNames);
      const alreadyInDb = Boolean(matchedExistingName);

      const listingPreview = mergeListingEstimates({
        amazonTitle: amazon.title,
        amazonSnippet: amazon.snippet,
        approximatePrice: s.approximate_price,
        nicheSlug: niche.slug,
      });

      return {
        ...s,
        amazonUrl: amazon.url,
        amazonAsin: amazon.asin,
        amazonUrlDirect: amazon.direct,
        amazonTitle: amazon.title || null,
        amazonSnippet: amazon.snippet || null,
        amazonImages: amazon.images || [],
        listingPreview,
        alreadyInDb,
        matchedExistingName,
      };
    });

    return NextResponse.json({
      suggestions,
      modelId: discovery.modelId,
      modelName: discovery.modelName,
      usage: discovery.usage,
    });
  } catch (error) {
    console.error("Discovery error:", error);
    return NextResponse.json(
      { error: formatAiError(error, "Product discovery failed") },
      { status: 500 }
    );
  }
}
