export type AiProviderKey = "anthropic" | "gemini" | "openrouter";
export type AiTaskKey = "discover" | "research" | "audit";
export type ModelCompatibility = "recommended" | "compatible" | "caution" | "incompatible";

export interface TaskCompatibilityInfo {
  status: ModelCompatibility;
  rank: number; // Lower = better for this task
  note?: string;
}

export interface CuratedAiModel {
  /** Composite ID: `${provider}:${apiModelId}` */
  id: string;
  provider: AiProviderKey;
  /** Exact model identifier sent to the provider API */
  apiModelId: string;
  /** Model creator / lab */
  lab: "Anthropic" | "Google" | "OpenAI" | "DeepSeek" | "Meta";
  name: string;
  /** USD per 1M input tokens */
  inputPricePer1M: number;
  /** USD per 1M output tokens */
  outputPricePer1M: number;
  contextWindow: string;
  speed: "very-fast" | "fast" | "moderate" | "slow";
  /** Concise hover/tap tooltip describing capabilities & best workflow fit */
  tooltip: string;
  strengths: string[];
  tasks: Record<AiTaskKey, TaskCompatibilityInfo>;
  /** Whether the model supports JSON mode / structured JSON cleanly */
  supportsJsonMode: boolean;
}

export interface ResolvedAiModel extends CuratedAiModel {
  available: boolean;
  estimatedCostPerItem: number;
  pricingSource: "live" | "curated";
  taskCompatibility: TaskCompatibilityInfo;
}

/** Typical token budgets per workflow call (used for per-item cost estimates) */
const TYPICAL_TOKENS_PER_TASK: Record<AiTaskKey, { input: number; output: number }> = {
  discover: { input: 900, output: 1100 },
  research: { input: 3600, output: 950 },
  audit: { input: 750, output: 650 },
};

export function calculateCostUsd(
  inputTokens: number,
  outputTokens: number,
  inputPricePer1M: number,
  outputPricePer1M: number
): number {
  const cost =
    (Math.max(0, inputTokens) / 1_000_000) * inputPricePer1M +
    (Math.max(0, outputTokens) / 1_000_000) * outputPricePer1M;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export function estimateTaskCostUsd(model: CuratedAiModel, task: AiTaskKey): number {
  const typical = TYPICAL_TOKENS_PER_TASK[task];
  return calculateCostUsd(
    typical.input,
    typical.output,
    model.inputPricePer1M,
    model.outputPricePer1M
  );
}

export const CURATED_AI_MODELS: CuratedAiModel[] = [
  // =========================================================================
  // ANTHROPIC (DIRECT API)
  // =========================================================================
  {
    id: "anthropic:claude-sonnet-4-6",
    provider: "anthropic",
    apiModelId: "claude-sonnet-4-6",
    lab: "Anthropic",
    name: "Claude Sonnet 4.6",
    inputPricePer1M: 3.0,
    outputPricePer1M: 15.0,
    contextWindow: "200K",
    speed: "fast",
    tooltip:
      "Gold standard for editorial prose, nuanced rubric scoring, and faithful multi-source Tavily synthesis with reliable JSON output.",
    strengths: ["Best editorial voice", "Accurate source grounding", "Strict JSON reliability"],
    supportsJsonMode: false,
    tasks: {
      discover: { status: "compatible", rank: 4, note: "Great suggestions, though pricier than Flash/Haiku for simple lists." },
      research: { status: "recommended", rank: 1, note: "Top accuracy synthesizing Tavily reviews into calibrated scores." },
      audit: { status: "recommended", rank: 1, note: "Best culinary & craftsmanship prose quality." },
    },
  },
  {
    id: "anthropic:claude-haiku-4-5",
    provider: "anthropic",
    apiModelId: "claude-haiku-4-5-20251001",
    lab: "Anthropic",
    name: "Claude Haiku 4.5",
    inputPricePer1M: 1.0,
    outputPricePer1M: 5.0,
    contextWindow: "200K",
    speed: "very-fast",
    tooltip:
      "Fast, low-cost Claude model with strong instruction following. Great balance of speed, JSON discipline, and Anthropic style.",
    strengths: ["3x cheaper than Sonnet", "Very fast batch drafts", "Clean JSON formatting"],
    supportsJsonMode: false,
    tasks: {
      discover: { status: "recommended", rank: 2, note: "Fast, accurate catalog discovery at 1/3 the cost of Sonnet." },
      research: { status: "compatible", rank: 4, note: "Solid fast research for scaling drafts quickly." },
      audit: { status: "compatible", rank: 5, note: "Good quick rewrites; Sonnet/Pro have richer editorial flair." },
    },
  },
  {
    id: "anthropic:claude-opus-4-6",
    provider: "anthropic",
    apiModelId: "claude-opus-4-6",
    lab: "Anthropic",
    name: "Claude Opus 4.6",
    inputPricePer1M: 15.0,
    outputPricePer1M: 75.0,
    contextWindow: "200K",
    speed: "moderate",
    tooltip:
      "Flagship Anthropic model for flagship pillar reviews and nuanced comparisons. Overkill for bulk discovery.",
    strengths: ["Highest reasoning depth", "Rich editorial nuance"],
    supportsJsonMode: false,
    tasks: {
      discover: { status: "caution", rank: 9, note: "5x more expensive than Sonnet; unnecessary for discovery lists." },
      research: { status: "caution", rank: 7, note: "Very strong but costly (~$0.12/item) for routine drafts." },
      audit: { status: "compatible", rank: 3, note: "Premium prose for hero/flagship products." },
    },
  },

  // =========================================================================
  // GOOGLE GEMINI (DIRECT API)
  // =========================================================================
  {
    id: "gemini:gemini-2.5-flash",
    provider: "gemini",
    apiModelId: "gemini-2.5-flash",
    lab: "Google",
    name: "Gemini 2.5 Flash",
    inputPricePer1M: 0.3,
    outputPricePer1M: 2.5,
    contextWindow: "1M",
    speed: "very-fast",
    tooltip:
      "Best price-to-performance workhorse for scaling catalogs. Native JSON mode + 1M context handles huge Tavily research dumps cleanly at pennies per 100 items.",
    strengths: ["Native JSON mode", "~10x cheaper than Sonnet", "1M context for Tavily dumps", "Free tier in AI Studio"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "recommended", rank: 1, note: "Best value & speed for discovering real products at scale." },
      research: { status: "recommended", rank: 2, note: "Outstanding speed + native JSON for Tavily research & price extraction." },
      audit: { status: "compatible", rank: 4, note: "Fast and solid; upgrade to Pro/Sonnet for top-shelf prose." },
    },
  },
  {
    id: "gemini:gemini-2.5-pro",
    provider: "gemini",
    apiModelId: "gemini-2.5-pro",
    lab: "Google",
    name: "Gemini 2.5 Pro",
    inputPricePer1M: 1.25,
    outputPricePer1M: 10.0,
    contextWindow: "1M",
    speed: "moderate",
    tooltip:
      "Google's flagship analytical & writing model. Excellent at cross-checking conflicting Tavily reviews and writing authoritative tasting/blade notes.",
    strengths: ["Deep cross-source synthesis", "Native JSON mode", "Strong long-form prose"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "compatible", rank: 5, note: "Thorough suggestions; Flash is much faster for simple lists." },
      research: { status: "recommended", rank: 3, note: "Great for weighing conflicting expert reviews accurately." },
      audit: { status: "recommended", rank: 2, note: "Rich editorial writing at lower cost than Claude Sonnet." },
    },
  },
  {
    id: "gemini:gemini-2.5-flash-lite",
    provider: "gemini",
    apiModelId: "gemini-2.5-flash-lite",
    lab: "Google",
    name: "Gemini 2.5 Flash-Lite",
    inputPricePer1M: 0.1,
    outputPricePer1M: 0.4,
    contextWindow: "1M",
    speed: "very-fast",
    tooltip:
      "Ultra-low-cost Gemini model ideal for quick brainstorming and massive discovery runs. Less nuanced for detailed editorial reviews.",
    strengths: ["Ultra cheap (~$0.0005/item)", "Blazing fast", "Native JSON mode"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "compatible", rank: 3, note: "Great ultra-budget option for broad product ideation." },
      research: { status: "caution", rank: 8, note: "Fast & cheap, but occasionally flattens subtle rubric scores." },
      audit: { status: "caution", rank: 8, note: "Prose can feel generic compared to Sonnet or Gemini Pro." },
    },
  },

  // =========================================================================
  // OPENROUTER (MULTI-LAB UNIFIED GATEWAY)
  // =========================================================================
  {
    id: "openrouter:google/gemini-2.5-flash",
    provider: "openrouter",
    apiModelId: "google/gemini-2.5-flash",
    lab: "Google",
    name: "Gemini 2.5 Flash",
    inputPricePer1M: 0.3,
    outputPricePer1M: 2.5,
    contextWindow: "1M",
    speed: "very-fast",
    tooltip:
      "Gemini 2.5 Flash routed via OpenRouter. Ideal budget workhorse for Discovery and batch Tavily Research.",
    strengths: ["Huge 1M context", "Very low cost", "Great JSON output"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "recommended", rank: 1, note: "Top value on OpenRouter for high-volume discovery." },
      research: { status: "recommended", rank: 2, note: "Fast, accurate Tavily synthesis at a fraction of flagship cost." },
      audit: { status: "compatible", rank: 4, note: "Solid fast editorial drafts." },
    },
  },
  {
    id: "openrouter:google/gemini-2.5-pro",
    provider: "openrouter",
    apiModelId: "google/gemini-2.5-pro",
    lab: "Google",
    name: "Gemini 2.5 Pro",
    inputPricePer1M: 1.25,
    outputPricePer1M: 10.0,
    contextWindow: "1M",
    speed: "moderate",
    tooltip:
      "Google's flagship model via OpenRouter. Strong reasoning over messy web sources and detailed review copy.",
    strengths: ["Strong reasoning", "1M context", "Great editorial prose"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "compatible", rank: 5 },
      research: { status: "recommended", rank: 3, note: "Deep synthesis of conflicting reviewer opinions." },
      audit: { status: "recommended", rank: 2, note: "High-grade editorial writing." },
    },
  },
  {
    id: "openrouter:anthropic/claude-sonnet-4.6",
    provider: "openrouter",
    apiModelId: "anthropic/claude-sonnet-4.6",
    lab: "Anthropic",
    name: "Claude Sonnet 4.6",
    inputPricePer1M: 3.0,
    outputPricePer1M: 15.0,
    contextWindow: "200K",
    speed: "fast",
    tooltip:
      "Anthropic's flagship writing & synthesis model via OpenRouter—same quality under unified OpenRouter billing.",
    strengths: ["Top prose quality", "Calibrated scoring", "Reliable JSON"],
    supportsJsonMode: false,
    tasks: {
      discover: { status: "compatible", rank: 4 },
      research: { status: "recommended", rank: 1, note: "Best overall accuracy for Tavily research & scoring." },
      audit: { status: "recommended", rank: 1, note: "Best writing style for TasteMongers & EdgeMongers." },
    },
  },
  {
    id: "openrouter:anthropic/claude-haiku-4.5",
    provider: "openrouter",
    apiModelId: "anthropic/claude-haiku-4.5",
    lab: "Anthropic",
    name: "Claude Haiku 4.5",
    inputPricePer1M: 1.0,
    outputPricePer1M: 5.0,
    contextWindow: "200K",
    speed: "very-fast",
    tooltip:
      "Fast, crisp Claude model via OpenRouter—great when you want Anthropic quality on a tighter budget.",
    strengths: ["Fast responses", "Clean structured JSON", "Good product knowledge"],
    supportsJsonMode: false,
    tasks: {
      discover: { status: "recommended", rank: 2, note: "Quick, trustworthy product discovery." },
      research: { status: "compatible", rank: 4 },
      audit: { status: "compatible", rank: 5 },
    },
  },
  {
    id: "openrouter:openai/gpt-4o-mini",
    provider: "openrouter",
    apiModelId: "openai/gpt-4o-mini",
    lab: "OpenAI",
    name: "GPT-4o Mini",
    inputPricePer1M: 0.15,
    outputPricePer1M: 0.6,
    contextWindow: "128K",
    speed: "very-fast",
    tooltip:
      "Dependable, ultra-affordable OpenAI workhorse with strict JSON mode. Great for high-volume Discovery & structured extraction.",
    strengths: ["Rock-solid JSON mode", "Very cheap ($0.15/$0.60)", "Fast"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "recommended", rank: 3, note: "Cheap, reliable JSON discovery with broad consumer catalog knowledge." },
      research: { status: "compatible", rank: 5, note: "Reliable extraction; slightly less nuanced ratings than Sonnet/Pro." },
      audit: { status: "caution", rank: 7, note: "Tends toward formulaic 'AI-sounding' review prose." },
    },
  },
  {
    id: "openrouter:openai/gpt-4o",
    provider: "openrouter",
    apiModelId: "openai/gpt-4o",
    lab: "OpenAI",
    name: "GPT-4o",
    inputPricePer1M: 2.5,
    outputPricePer1M: 10.0,
    contextWindow: "128K",
    speed: "fast",
    tooltip:
      "Well-rounded OpenAI generalist with strong retail/product knowledge and strict JSON adherence.",
    strengths: ["Broad product catalog knowledge", "Strict JSON mode", "Consistent"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "compatible", rank: 6 },
      research: { status: "compatible", rank: 4, note: "Consistent Tavily synthesis & price/unit extraction." },
      audit: { status: "compatible", rank: 3, note: "Strong, crisp product descriptions." },
    },
  },
  {
    id: "openrouter:deepseek/deepseek-chat",
    provider: "openrouter",
    apiModelId: "deepseek/deepseek-chat",
    lab: "DeepSeek",
    name: "DeepSeek V3",
    inputPricePer1M: 0.25,
    outputPricePer1M: 0.38,
    contextWindow: "128K",
    speed: "fast",
    tooltip:
      "Remarkably capable open-weights model at rock-bottom token pricing. Great budget alternative for Research & Discovery.",
    strengths: ["Lowest cost for quality", "Strong comprehension", "JSON compatible"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "compatible", rank: 4, note: "Very cheap; occasionally less current on niche US retail SKUs." },
      research: { status: "compatible", rank: 5, note: "Excellent budget Tavily synthesizer." },
      audit: { status: "compatible", rank: 6, note: "Good value for bulk drafts." },
    },
  },
  {
    id: "openrouter:meta-llama/llama-3.3-70b-instruct",
    provider: "openrouter",
    apiModelId: "meta-llama/llama-3.3-70b-instruct",
    lab: "Meta",
    name: "Llama 3.3 70B Instruct",
    inputPricePer1M: 0.12,
    outputPricePer1M: 0.3,
    contextWindow: "131K",
    speed: "fast",
    tooltip:
      "Fast open-source 70B model on OpenRouter. Very cheap for simple extraction, though less consistent on nuanced culinary/blade reviews.",
    strengths: ["Ultra low cost", "Open weights", "Fast inference"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "compatible", rank: 7, note: "Good budget option; verify suggested SKUs exist." },
      research: { status: "caution", rank: 8, note: "Occasionally drifts from strict rubric scales on noisy Tavily results." },
      audit: { status: "caution", rank: 8, note: "Simpler prose compared to Claude/Gemini." },
    },
  },
  // =========================================================================
  // WORKFLOW-INCOMPATIBLE EXAMPLES (Flagged RED with explanation)
  // =========================================================================
  {
    id: "openrouter:deepseek/deepseek-r1",
    provider: "openrouter",
    apiModelId: "deepseek/deepseek-r1",
    lab: "DeepSeek",
    name: "DeepSeek R1 (Reasoning)",
    inputPricePer1M: 0.55,
    outputPricePer1M: 2.19,
    contextWindow: "128K",
    speed: "slow",
    tooltip:
      "Deep chain-of-thought reasoning model. Emits verbose <think> blocks and takes 20–50s per item, which conflicts with Tavily batch pipelines and strict JSON parsing.",
    strengths: ["Math & code logic (not ideal for Tavily catalog pipelines)"],
    supportsJsonMode: false,
    tasks: {
      discover: {
        status: "incompatible",
        rank: 90,
        note: "Not suited for Discovery: slow reasoning chains risk 60s Vercel timeouts and often wrap output in <think> tags that break JSON.",
      },
      research: {
        status: "incompatible",
        rank: 90,
        note: "Not suited for Tavily Research: high latency in batch mode + verbose thinking tokens frequently break strict JSON schema extraction.",
      },
      audit: {
        status: "incompatible",
        rank: 90,
        note: "Over-thinks short editorial copy, slows batch audits, and risks malformed JSON.",
      },
    },
  },
  {
    id: "openrouter:openai/o1",
    provider: "openrouter",
    apiModelId: "openai/o1",
    lab: "OpenAI",
    name: "OpenAI o1 (Reasoning)",
    inputPricePer1M: 15.0,
    outputPricePer1M: 60.0,
    contextWindow: "200K",
    speed: "slow",
    tooltip:
      "Heavy STEM reasoning model. Very expensive, slow, and poorly matched to fast Tavily web-extraction and catalog workflows.",
    strengths: ["Complex algorithmic reasoning (poor fit for product cataloging)"],
    supportsJsonMode: false,
    tasks: {
      discover: {
        status: "incompatible",
        rank: 95,
        note: "Not suited for Discovery: $15/$60 pricing and slow reasoning latency risk Vercel function timeouts.",
      },
      research: {
        status: "incompatible",
        rank: 95,
        note: "Not suited for Tavily Research: slow hidden reasoning burns budget and risks 60s timeout during batch runs.",
      },
      audit: {
        status: "incompatible",
        rank: 95,
        note: "Too slow and costly for editorial content audits; use Claude Sonnet or Gemini Pro instead.",
      },
    },
  },
  {
    id: "openrouter:meta-llama/llama-3.2-3b-instruct",
    provider: "openrouter",
    apiModelId: "meta-llama/llama-3.2-3b-instruct",
    lab: "Meta",
    name: "Llama 3.2 3B Instruct",
    inputPricePer1M: 0.02,
    outputPricePer1M: 0.02,
    contextWindow: "128K",
    speed: "very-fast",
    tooltip:
      "Tiny 3B parameter model. Frequently drops JSON keys, invents nonexistent products, and misreads multi-source Tavily snippets.",
    strengths: ["Tiny toy classification only (unreliable for structured research)"],
    supportsJsonMode: false,
    tasks: {
      discover: {
        status: "incompatible",
        rank: 99,
        note: "Not suited for Discovery: small 3B model frequently hallucinates fake products and breaks JSON output.",
      },
      research: {
        status: "incompatible",
        rank: 99,
        note: "Not suited for Tavily Research: fails to ground ratings/prices accurately across multi-source web excerpts.",
      },
      audit: {
        status: "incompatible",
        rank: 99,
        note: "Not suited for Content Audit: low editorial quality and unreliable rubric JSON schema adherence.",
      },
    },
  },
];

export function getConfiguredProviders(): Record<AiProviderKey, boolean> {
  return {
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
    openrouter: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
  };
}

export function findCuratedModel(modelId?: string | null): CuratedAiModel | null {
  if (!modelId) return null;
  const trimmed = modelId.trim();
  const exact = CURATED_AI_MODELS.find((m) => m.id === trimmed || m.apiModelId === trimmed);
  return exact || null;
}

export function getDefaultModelForTask(task: AiTaskKey): CuratedAiModel {
  const configured = getConfiguredProviders();

  // Sort curated models by rank for this task, skipping incompatible models
  const ranked = [...CURATED_AI_MODELS]
    .filter((m) => m.tasks[task].status !== "incompatible")
    .sort((a, b) => a.tasks[task].rank - b.tasks[task].rank);

  const firstAvailable = ranked.find((m) => configured[m.provider]);
  return firstAvailable || ranked[0] || CURATED_AI_MODELS[0];
}

// =========================================================================
// Live OpenRouter Pricing Cache (6h TTL, graceful fallback to curated rates)
// =========================================================================
interface LivePriceEntry {
  inputPricePer1M: number;
  outputPricePer1M: number;
}

let openRouterPriceCache: {
  fetchedAt: number;
  prices: Map<string, LivePriceEntry>;
} | null = null;

const PRICE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

async function getOpenRouterLivePrices(): Promise<Map<string, LivePriceEntry>> {
  if (openRouterPriceCache && Date.now() - openRouterPriceCache.fetchedAt < PRICE_CACHE_TTL_MS) {
    return openRouterPriceCache.prices;
  }

  const prices = new Map<string, LivePriceEntry>();
  try {
    const res = await fetch("https://openrouter.ai/api/v1/models", {
      signal: AbortSignal.timeout(5_000),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return prices;
    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        pricing?: { prompt?: string; completion?: string };
      }>;
    };

    for (const item of json.data || []) {
      if (!item?.id || !item.pricing) continue;
      const promptPerToken = Number(item.pricing.prompt);
      const completionPerToken = Number(item.pricing.completion);
      if (Number.isFinite(promptPerToken) && Number.isFinite(completionPerToken)) {
        prices.set(item.id, {
          inputPricePer1M: Math.round(promptPerToken * 1_000_000 * 1000) / 1000,
          outputPricePer1M: Math.round(completionPerToken * 1_000_000 * 1000) / 1000,
        });
      }
    }

    openRouterPriceCache = { fetchedAt: Date.now(), prices };
  } catch {
    // Graceful fallback to curated static prices
  }
  return prices;
}

export async function getResolvedModelsForTask(task: AiTaskKey): Promise<{
  task: AiTaskKey;
  providers: Record<AiProviderKey, boolean>;
  defaultModelId: string;
  models: ResolvedAiModel[];
}> {
  const providers = getConfiguredProviders();
  const livePrices = await getOpenRouterLivePrices();

  const resolved: ResolvedAiModel[] = CURATED_AI_MODELS.map((m) => {
    const live = m.provider === "openrouter" ? livePrices.get(m.apiModelId) : undefined;
    const inputPricePer1M = live ? live.inputPricePer1M : m.inputPricePer1M;
    const outputPricePer1M = live ? live.outputPricePer1M : m.outputPricePer1M;
    const merged: CuratedAiModel = {
      ...m,
      inputPricePer1M,
      outputPricePer1M,
    };

    return {
      ...merged,
      available: providers[m.provider],
      estimatedCostPerItem: estimateTaskCostUsd(merged, task),
      pricingSource: (live ? "live" : "curated") as "live" | "curated",
      taskCompatibility: m.tasks[task],
    };
  }).sort((a, b) => a.taskCompatibility.rank - b.taskCompatibility.rank);

  const defaultModel = getDefaultModelForTask(task);

  return {
    task,
    providers,
    defaultModelId: defaultModel.id,
    models: resolved,
  };
}
