import Anthropic from "@anthropic-ai/sdk";
import type { ContentGenerationInput, ContentGenerationOutput } from "./ai-types";
import { normalizeProductTypes } from "./types";

let cachedClient: Anthropic | null = null;

export function getAnthropicClient(): Anthropic {
  if (cachedClient) return cachedClient;
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY environment variable is required");
  }
  cachedClient = new Anthropic({ apiKey });
  return cachedClient;
}

export const AI_MODELS = {
  smart: process.env.ANTHROPIC_MODEL || "claude-sonnet-4-6",
  fast: process.env.ANTHROPIC_FAST_MODEL || "claude-sonnet-4-6",
};

export function formatAiError(error: unknown, fallback: string): string {
  const msg = error instanceof Error ? error.message : String(error || "");
  const lower = msg.toLowerCase();

  if (lower.includes("credit balance is too low") || lower.includes("plans & billing")) {
    return "Anthropic API credit balance is too low. Add credits at console.anthropic.com → Plans & Billing.";
  }
  if (lower.includes("authentication_error") || lower.includes("invalid x-api-key") || lower.includes("401")) {
    return "Anthropic API key is invalid or expired. Check ANTHROPIC_API_KEY in your environment.";
  }
  if (lower.includes("rate_limit") || lower.includes("429")) {
    return "API rate limit reached. Wait a moment and try again.";
  }
  if (lower.includes("tavily")) {
    return "Tavily web search failed. Check TAVILY_API_KEY and your Tavily account quota.";
  }
  if (lower.includes("anthropic_api_key")) {
    return "ANTHROPIC_API_KEY is not configured in the environment.";
  }
  if (lower.includes("tavily_api_key")) {
    return "TAVILY_API_KEY is not configured in the environment.";
  }
  return fallback;
}

export function stripCodeFences(raw: string): string {
  return raw
    .replace(/^```(?:json)?\s*\n?/i, "")
    .replace(/\n?```\s*$/i, "")
    .trim();
}

export function parseJsonResponse<T>(raw: string): T {
  const cleaned = stripCodeFences(raw);
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Fallback: extract first {...} block if model added brief preamble/postscript
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error("Failed to parse Claude response as JSON");
  }
}

export interface RatingWithConfidence {
  score: number;
  confidence: "high" | "medium" | "low";
}

export interface ResearchAnalysis {
  ratings: Record<string, RatingWithConfidence>;
  summary: string;
  consensus?: string[];
  differing_views?: string[];
  types: string[];
  origin?: string;
  tasting_notes?: string;
  pairing_suggestions?: string;
}

export interface PromptTemplates {
  descriptionPrompt: string | null;
  pairingPrompt: string | null;
}

export interface DiscoverySuggestion {
  name: string;
  brand: string;
  model: string;
  approximate_price: string;
  key_attribute: string;
  steel_type?: string; // legacy alias kept for backwards compatibility
  origin?: string;
  summary: string;
}

const DEFAULT_DESCRIPTION_PROMPT = "2-4 sentences describing key characteristics, craftsmanship, and performance.";
const DEFAULT_PAIRING_PROMPT = "2-3 sentences covering ideal uses, pairings, or complementary items.";

const TYPE_EXAMPLES: Record<string, string> = {
  cheese: "Soft, Semi Soft, Semi Hard, Hard, Blue, Fresh, Bloomy Rind, Washed Rind, Triple Cream, Aged, Smoked, Goat, Sheep",
  knives: "Gyuto, Santoku, Nakiri, Petty, Bread, Cleaver, Slicer, Sujihiki, Utility, Kiritsuke, Bunka, Paring, Chef's Knife",
  "bladed-tools": "Gyuto, Santoku, Nakiri, Petty, Bread, Cleaver, Slicer, Sujihiki, Utility, Kiritsuke, Bunka, Chef's Knife, Pocket Knife",
};

function clampScore(value: unknown, min: number, max: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return Math.round((min + max) / 2);
  return Math.max(min, Math.min(max, Math.round(num)));
}

export async function analyzeProductResearch(
  productName: string,
  niche: string,
  rubrics: { metric_key: string; display_name: string; min_value: number; max_value: number }[],
  searchContent: string,
  prompts: PromptTemplates
): Promise<ResearchAnalysis> {
  const client = getAnthropicClient();

  const rubricDescriptions = rubrics
    .map((r) => `- ${r.metric_key} (${r.display_name}): integer ${r.min_value}-${r.max_value} scale`)
    .join("\n");

  const descriptionPrompt = prompts.descriptionPrompt || DEFAULT_DESCRIPTION_PROMPT;
  const includePairings = prompts.pairingPrompt !== null;
  const pairingPrompt = prompts.pairingPrompt || DEFAULT_PAIRING_PROMPT;

  const normalizedNiche = niche.toLowerCase();
  const typeHint = TYPE_EXAMPLES[normalizedNiche]
    ? `For ${niche}, common types include: ${TYPE_EXAMPLES[normalizedNiche]}.`
    : `Identify appropriate product types for this ${niche} product.`;

  const jsonSchema = `{
  "ratings": {
    "metric_key": { "score": 7, "confidence": "high" }
  },
  "summary": "2-3 sentence summary of what the research sources say about this product",
  "consensus": ["Key point reviewers agree on", "Another consensus point"],
  "differing_views": ["Any trade-off or point where reviewers disagree"],
  "types": ["Type1", "Type2"],
  "origin": "Country or region of origin (e.g., Japan, Germany, France, Italy, USA)",
  "tasting_notes": "${descriptionPrompt.replace(/"/g, '\\"')}"${
    includePairings
      ? `,\n  "pairing_suggestions": "${pairingPrompt.replace(/"/g, '\\"')}"`
      : ""
  }
}`;

  const prompt = `You are an expert reviewer rating ${niche} products for an authoritative review & affiliate website. Given this web research about "${productName}":

<research>
${searchContent || "(No web search excerpts available; use your domain knowledge and mark confidence as low.)"}
</research>

Rate the product on EVERY ONE of these metrics:
${rubricDescriptions}

Determine confidence based on source agreement:
- "high": 3+ sources agree or clear consensus
- "medium": 1-2 sources, or mixed opinions
- "low": No direct sources, extrapolating from domain knowledge

Also identify:
1. Product type(s): ${typeHint} Return 1-3 types.
2. Origin: country or region of origin.

Return ONLY valid JSON (no markdown, no code fences, no explanation):
${jsonSchema}`;

  const message = await client.messages.create({
    model: AI_MODELS.fast,
    max_tokens: 1536,
    messages: [{ role: "user", content: prompt }],
  });

  const textBlock = message.content.find((c) => c.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("No text content in Anthropic response");
  }

  const parsed = parseJsonResponse<ResearchAnalysis>(textBlock.text);

  // Normalize and clamp ratings to rubric bounds
  const normalizedRatings: Record<string, RatingWithConfidence> = {};
  for (const rubric of rubrics) {
    const raw = parsed.ratings?.[rubric.metric_key];
    const confidence =
      raw?.confidence === "high" || raw?.confidence === "medium" || raw?.confidence === "low"
        ? raw.confidence
        : "low";
    normalizedRatings[rubric.metric_key] = {
      score: clampScore(raw?.score, rubric.min_value, rubric.max_value),
      confidence,
    };
  }

  return {
    ratings: normalizedRatings,
    summary: typeof parsed.summary === "string" ? parsed.summary : "",
    consensus: Array.isArray(parsed.consensus) ? parsed.consensus.map(String) : [],
    differing_views: Array.isArray(parsed.differing_views) ? parsed.differing_views.map(String) : [],
    types: normalizeProductTypes(parsed.types),
    origin: typeof parsed.origin === "string" ? parsed.origin.trim() : "",
    tasting_notes: typeof parsed.tasting_notes === "string" ? parsed.tasting_notes : "",
    pairing_suggestions: typeof parsed.pairing_suggestions === "string" ? parsed.pairing_suggestions : "",
  };
}

export async function discoverProductsForNiche(params: {
  query: string;
  nicheName: string;
  nicheSlug: string;
  displayName: string | null;
  existingProductNames?: string[];
}): Promise<DiscoverySuggestion[]> {
  const client = getAnthropicClient();
  const isKnife = params.nicheSlug === "knives" || params.nicheSlug === "bladed-tools";
  const isCheese = params.nicheSlug === "cheese";

  const attributeGuidance = isKnife
    ? `- key_attribute: Primary blade steel & length (e.g., "VG-10 · 210mm", "Aogami Super · 240mm")`
    : isCheese
    ? `- key_attribute: Milk type, rind & aging (e.g., "Raw Cow's Milk · 24 mo aged", "Sheep's Milk · Blue")`
    : `- key_attribute: Key defining material or specification`;

  const avoidList =
    params.existingProductNames && params.existingProductNames.length > 0
      ? `\nNote: The catalog already includes these products (prefer fresh suggestions unless directly asked): ${params.existingProductNames
          .slice(0, 60)
          .join(", ")}.`
      : "";

  const prompt = `You are a product research assistant for a ${params.displayName || params.nicheName} review website. The user is looking for: "${params.query}"${avoidList}

Suggest 5-10 specific, real, currently purchasable products that match this criteria. For each product, provide:
- name: Full specific product name (brand + model or recognized artisanal name)
- brand: Brand, producer, or creamery name
- model: Specific model or variety name
- approximate_price: Typical US retail price range (e.g., "$150-180" or "$18-24/lb")
${attributeGuidance}
- origin: Country or region of origin
- summary: One crisp sentence explaining why this product is notable

Do not invent products — only suggest real products you are confident exist.
Return ONLY valid JSON (no markdown, no code fences, no explanation):
{
  "suggestions": [
    {
      "name": "Brand Model",
      "brand": "Brand",
      "model": "Model",
      "approximate_price": "$XX-XX",
      "key_attribute": "...",
      "origin": "Country",
      "summary": "One sentence summary"
    }
  ]
}`;

  const message = await client.messages.create({
    model: AI_MODELS.smart,
    max_tokens: 2048,
    messages: [{ role: "user", content: prompt }],
  });

  const textBlock = message.content.find((c) => c.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("No text content in Anthropic response");
  }

  const parsed = parseJsonResponse<{ suggestions?: DiscoverySuggestion[] }>(textBlock.text);
  if (!Array.isArray(parsed.suggestions)) {
    throw new Error("Anthropic response did not include a suggestions array");
  }

  return parsed.suggestions
    .filter((s) => s && typeof s.name === "string" && s.name.trim().length > 0)
    .map((s) => ({
      name: s.name.trim(),
      brand: String(s.brand || "").trim(),
      model: String(s.model || "").trim(),
      approximate_price: String(s.approximate_price || "").trim(),
      key_attribute: String(s.key_attribute || s.steel_type || "").trim(),
      steel_type: String(s.key_attribute || s.steel_type || "").trim(),
      origin: String(s.origin || "").trim(),
      summary: String(s.summary || "").trim(),
    }));
}

export async function generateNicheContent(
  input: ContentGenerationInput
): Promise<ContentGenerationOutput> {
  const client = getAnthropicClient();
  const typeStr = Array.isArray(input.type) && input.type.length > 0 ? input.type.join(", ") : "Unknown";
  const originStr = input.origin || "Unknown";

  const persona =
    input.nicheSlug === "cheese"
      ? "expert cheesemonger and culinary writer"
      : input.nicheSlug === "knives" || input.nicheSlug === "bladed-tools"
      ? "expert bladesmith, culinary knife reviewer, and metallurgist"
      : `expert ${input.nicheName} reviewer`;

  const descriptionGuidance = input.descriptionPrompt || DEFAULT_DESCRIPTION_PROMPT;
  const pairingGuidance = input.pairingPrompt || DEFAULT_PAIRING_PROMPT;

  const ratingsSchemaLines = input.rubrics
    .map((r) => `    "${r.metric_key}": <integer ${r.min_value}-${r.max_value}>`)
    .join(",\n");

  const rubricNotes = input.rubrics
    .map((r) => `- ${r.metric_key} (${r.display_name}): ${r.description || `${r.min_value}-${r.max_value} scale`}`)
    .join("\n");

  const prompt = `You are an ${persona}. Generate authoritative, evocative, accurate review content for the following ${input.nicheName} product.

Product: ${input.name}
Type: ${typeStr}
Origin: ${originStr}

Rating Rubrics:
${rubricNotes}

Respond with ONLY a valid JSON object matching this exact schema (no markdown, no code fences, no explanation):
{
  "tasting_notes": "${descriptionGuidance.replace(/"/g, '\\"')}",
  "pairing_suggestions": "${pairingGuidance.replace(/"/g, '\\"')}",
  "ratings": {
${ratingsSchemaLines}
  }
}`;

  const message = await client.messages.create({
    model: AI_MODELS.smart,
    max_tokens: 1200,
    messages: [{ role: "user", content: prompt }],
  });

  const textBlock = message.content.find((c) => c.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("No text content in Anthropic response");
  }

  const parsed = parseJsonResponse<ContentGenerationOutput>(textBlock.text);

  const ratings: Record<string, number> = {};
  for (const rubric of input.rubrics) {
    ratings[rubric.metric_key] = clampScore(
      parsed.ratings?.[rubric.metric_key],
      rubric.min_value,
      rubric.max_value
    );
  }

  return {
    tasting_notes: typeof parsed.tasting_notes === "string" ? parsed.tasting_notes.trim() : "",
    pairing_suggestions: typeof parsed.pairing_suggestions === "string" ? parsed.pairing_suggestions.trim() : "",
    ratings,
  };
}
