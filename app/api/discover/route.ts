import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import { searchAmazon } from "@/lib/tavily";

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { query, nicheId } = await request.json();

    if (!query || !nicheId) {
      return NextResponse.json(
        { error: "query and nicheId are required" },
        { status: 400 }
      );
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error("ANTHROPIC_API_KEY is required");
    }

    // Get niche info for context
    const niches = await sql`
      SELECT name, display_name FROM niches WHERE id = ${nicheId} LIMIT 1
    `;
    if (niches.length === 0) {
      return NextResponse.json({ error: "Niche not found" }, { status: 404 });
    }
    const niche = niches[0];

    const prompt = `You are a product research assistant for a ${niche.display_name || niche.name} review website. The user is looking for: "${query}"

Suggest 5-10 specific, real products that match this criteria. For each product, provide:
- name: Full product name (brand + model)
- brand: Brand/manufacturer name
- model: Model name
- approximate_price: Price range as a string (e.g., "$150-180")
- steel_type: Primary steel or material (for knives) or key material attribute
- summary: One sentence describing why this product is notable

Focus on well-reviewed, currently purchasable products. Include a mix of price points when the query allows it. Do not make up products — only suggest real ones you are confident exist.

Return ONLY valid JSON (no markdown, no explanation):
{
  "suggestions": [
    {
      "name": "Brand Model",
      "brand": "Brand",
      "model": "Model",
      "approximate_price": "$XX-XX",
      "steel_type": "Steel Type",
      "summary": "One sentence summary"
    }
  ]
}`;

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-5-20250929",
        max_tokens: 2048,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Anthropic API error: ${error}`);
    }

    const data = await response.json();
    const content = data.content[0]?.text;

    if (!content) {
      throw new Error("No content in Anthropic response");
    }

    // Strip markdown code fences if present
    const cleaned = content.replace(/^```(?:json)?\s*\n?/i, "").replace(/\n?```\s*$/i, "").trim();
    const parsed = JSON.parse(cleaned);

    // Parallel Amazon URL lookups for each suggestion
    const amazonResults = await Promise.allSettled(
      parsed.suggestions.map((s: { name: string }) => searchAmazon(s.name))
    );

    const suggestions = parsed.suggestions.map(
      (s: Record<string, unknown>, i: number) => {
        const result = amazonResults[i];
        const amazon =
          result.status === "fulfilled"
            ? result.value
            : {
                url: `https://www.amazon.com/s?k=${encodeURIComponent(String(s.name))}&tag=axiomatiq-20`,
                direct: false,
              };
        return { ...s, amazonUrl: amazon.url, amazonUrlDirect: amazon.direct };
      }
    );

    return NextResponse.json({ suggestions });
  } catch (error) {
    console.error("Discovery error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Discovery failed" },
      { status: 500 }
    );
  }
}
