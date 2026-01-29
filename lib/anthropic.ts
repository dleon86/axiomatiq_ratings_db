// lib/anthropic.ts

export interface RatingWithConfidence {
  score: number;
  confidence: "high" | "medium" | "low";
}

export interface ResearchAnalysis {
  ratings: Record<string, RatingWithConfidence>;
  summary: string;
  tasting_notes: string;
  pairing_suggestions: string;
}

export async function analyzeProductResearch(
  productName: string,
  niche: string,
  rubrics: { metric_key: string; display_name: string; min_value: number; max_value: number }[],
  searchContent: string
): Promise<ResearchAnalysis> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY environment variable is required");
  }

  const rubricDescriptions = rubrics
    .map((r) => `- ${r.metric_key} (${r.display_name}): ${r.min_value}-${r.max_value} scale`)
    .join("\n");

  const prompt = `You are rating ${niche} products for an affiliate website. Given this research about "${productName}":

<research>
${searchContent}
</research>

Rate the product on these metrics:
${rubricDescriptions}

Determine confidence based on source agreement:
- "high": 3+ sources agree or clear consensus
- "medium": 1-2 sources, or mixed opinions
- "low": No direct sources, you are extrapolating

Return ONLY valid JSON (no markdown, no explanation):
{
  "ratings": {
    "metric_key": { "score": 7, "confidence": "high" }
  },
  "summary": "2-3 sentence summary of research findings",
  "tasting_notes": "Descriptive tasting notes based on research",
  "pairing_suggestions": "Pairing recommendations based on research"
}`;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-3-5-haiku-latest",
      max_tokens: 1024,
      messages: [
        {
          role: "user",
          content: prompt,
        },
      ],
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

  try {
    return JSON.parse(content) as ResearchAnalysis;
  } catch {
    throw new Error(`Failed to parse Anthropic response as JSON: ${content}`);
  }
}
