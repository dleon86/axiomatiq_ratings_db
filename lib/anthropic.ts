import type { ContentGenerationInput, ContentGenerationOutput } from "./ai-types";
import { normalizeProductTypes } from "./types";
import {
  AiCompletionUsage,
  formatProviderAiError,
  generateAiCompletion,
} from "./ai-provider";
import type { ListingEstimate } from "./listing-parser";

export const formatAiError = formatProviderAiError;

export function stripCodeFences(raw: string): string {
  return raw
    // Strip reasoning <think>...</think> blocks if user tests a reasoning model
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim()
    .replace(/^```(?:json)?\s*\n?/i, "")
    .replace(/\n?```\s*$/i, "")
    .trim();
}

export function parseJsonResponse<T>(raw: string): T {
  const cleaned = stripCodeFences(raw);
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error("Failed to parse AI model response as JSON");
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
  listing_estimate?: Partial<ListingEstimate>;
  modelId?: string;
  modelName?: string;
  usage?: AiCompletionUsage;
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
  steel_type?: string;
  origin?: string;
  summary: string;
}

const DEFAULT_DESCRIPTION_PROMPT =
  "2-4 sentences describing key characteristics, craftsmanship, and performance.";
const DEFAULT_PAIRING_PROMPT =
  "2-3 sentences covering ideal uses, pairings, or complementary items.";

const TYPE_EXAMPLES: Record<string, string> = {
  cheese:
    "Soft, Semi Soft, Semi Hard, Hard, Blue, Fresh, Bloomy Rind, Washed Rind, Triple Cream, Aged, Smoked, Goat, Sheep",
  knives:
    "Gyuto, Santoku, Nakiri, Petty, Bread, Cleaver, Slicer, Sujihiki, Utility, Kiritsuke, Bunka, Paring, Chef's Knife",
  "bladed-tools":
    "Gyuto, Santoku, Nakiri, Petty, Bread, Cleaver, Slicer, Sujihiki, Utility, Kiritsuke, Bunka, Chef's Knife, Pocket Knife",
};

function clampScore(value: unknown, min: number, max: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return Math.round((min + max) / 2);
  return Math.max(min, Math.min(max, Math.round(num)));
}

const STYLE_GUIDANCE =
  "Writing style rule: Write naturally like a human specialist. Seriously curtail em-dashes (—): avoid them whenever a comma, period, colon, or parentheses works, and use an em-dash only in the rare case where no other punctuation makes sense. For inch measurements inside JSON strings, always write '8-inch' or '8 in.' instead of raw double-quote inch marks so the JSON stays strictly valid.";

export async function analyzeProductResearch(
  productName: string,
  niche: string,
  rubrics: { metric_key: string; display_name: string; min_value: number; max_value: number }[],
  searchContent: string,
  prompts: PromptTemplates,
  modelId?: string
): Promise<ResearchAnalysis> {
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

  const unitHint =
    normalizedNiche.includes("knife") || normalizedNiche.includes("blade")
      ? 'blade length/size (e.g., weight: "210", unit: "mm" or weight: "8", unit: "in")'
      : normalizedNiche.includes("cheese")
      ? 'typical retail weight/package size (e.g., weight: "8", unit: "oz" or weight: "1", unit: "lb")'
      : 'typical retail size/volume/count (e.g., "oz", "lb", "g", "ml", "L", "mm", "in", "count")';

  const jsonSchema = `{
  "ratings": {
    "metric_key": { "score": 7, "confidence": "high" }
  },
  "summary": "2-3 sentence summary of what the research sources say about this product",
  "consensus": ["Key point reviewers agree on", "Another consensus point"],
  "differing_views": ["Any trade-off or point where reviewers disagree"],
  "types": ["Type1", "Type2"],
  "origin": "Country or region of origin (e.g., Japan, Germany, France, Italy, USA)",
  "listing_estimate": {
    "price": 14.99,
    "weight": "8",
    "unit": "oz",
    "pack_info": "8 oz retail block",
    "confidence": "medium",
    "source_note": "From Amazon listing / typical US retail"
  },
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
3. Retail listing_estimate: typical US USD price (number or null) and ${unitHint}. Prefer exact numbers found in the Amazon/research snippets above.

${STYLE_GUIDANCE}
Accuracy rule: Only use research excerpts that are genuinely about "${productName}" and its exact brand/producer. If an excerpt describes a different brand or a different product, ignore that excerpt completely and lower confidence to "low" instead of borrowing another brand's details.

Return ONLY valid JSON (no markdown, no code fences, no explanation):
${jsonSchema}`;

  const completion = await generateAiCompletion({
    task: "research",
    prompt,
    modelId,
    maxTokens: 1700,
    jsonMode: true,
  });

  const parsed = parseJsonResponse<ResearchAnalysis>(completion.text);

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
    pairing_suggestions:
      typeof parsed.pairing_suggestions === "string" ? parsed.pairing_suggestions : "",
    listing_estimate:
      parsed.listing_estimate && typeof parsed.listing_estimate === "object"
        ? parsed.listing_estimate
        : undefined,
    modelId: completion.modelId,
    modelName: completion.modelName,
    usage: completion.usage,
  };
}

export async function discoverProductsForNiche(params: {
  query: string;
  nicheName: string;
  nicheSlug: string;
  displayName: string | null;
  existingProductNames?: string[];
  modelId?: string;
}): Promise<{
  suggestions: DiscoverySuggestion[];
  modelId: string;
  modelName: string;
  usage: AiCompletionUsage;
}> {
  const isKnife = params.nicheSlug === "knives" || params.nicheSlug === "bladed-tools";
  const isCheese = params.nicheSlug === "cheese";

  const attributeGuidance = isKnife
    ? `- key_attribute: Primary blade steel & length (e.g., "VG-10 · 210mm", "Aogami Super · 240mm")`
    : isCheese
    ? `- key_attribute: Milk type, rind & aging (e.g., "Raw Cow's Milk · 24 mo aged", "Sheep's Milk · Blue")`
    : `- key_attribute: Key defining material or specification`;

  const avoidList =
    params.existingProductNames && params.existingProductNames.length > 0
      ? `\nEXCLUSION LIST (ALREADY IN CATALOG): Do NOT suggest, repeat, or reword any of the following existing products unless the user's query explicitly names that exact product:\n- ${params.existingProductNames
          .slice(0, 60)
          .join("\n- ")}`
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

Do not invent products. Only suggest real products you are confident exist.
${STYLE_GUIDANCE}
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

  const completion = await generateAiCompletion({
    task: "discover",
    prompt,
    modelId: params.modelId,
    maxTokens: 2048,
    jsonMode: true,
  });

  const parsed = parseJsonResponse<{ suggestions?: DiscoverySuggestion[] }>(completion.text);
  if (!Array.isArray(parsed.suggestions)) {
    throw new Error("AI response did not include a suggestions array");
  }

  const suggestions = parsed.suggestions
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

  return {
    suggestions,
    modelId: completion.modelId,
    modelName: completion.modelName,
    usage: completion.usage,
  };
}

export async function generateNicheContent(
  input: ContentGenerationInput & { modelId?: string }
): Promise<
  ContentGenerationOutput & {
    modelId: string;
    modelName: string;
    usage: AiCompletionUsage;
  }
> {
  const typeStr =
    Array.isArray(input.type) && input.type.length > 0 ? input.type.join(", ") : "Unknown";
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
    .map(
      (r) =>
        `- ${r.metric_key} (${r.display_name}): ${r.description || `${r.min_value}-${r.max_value} scale`}`
    )
    .join("\n");

  const prompt = `You are an ${persona}. Generate authoritative, evocative, accurate review content for the following ${input.nicheName} product.

Product: ${input.name}
Type: ${typeStr}
Origin: ${originStr}

Rating Rubrics:
${rubricNotes}

${STYLE_GUIDANCE}

Respond with ONLY a valid JSON object matching this exact schema (no markdown, no code fences, no explanation):
{
  "tasting_notes": "${descriptionGuidance.replace(/"/g, '\\"')}",
  "pairing_suggestions": "${pairingGuidance.replace(/"/g, '\\"')}",
  "ratings": {
${ratingsSchemaLines}
  }
}`;

  const completion = await generateAiCompletion({
    task: "audit",
    prompt,
    modelId: input.modelId,
    maxTokens: 1200,
    jsonMode: true,
  });

  const parsed = parseJsonResponse<ContentGenerationOutput>(completion.text);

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
    pairing_suggestions:
      typeof parsed.pairing_suggestions === "string" ? parsed.pairing_suggestions.trim() : "",
    ratings,
    modelId: completion.modelId,
    modelName: completion.modelName,
    usage: completion.usage,
  };
}
