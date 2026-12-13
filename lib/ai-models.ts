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

/**
 * Curated, live-verified model catalog (Dec 2026).
 * Only surfaces a handful of top models per lab so the selector stays clean.
 */
export const CURATED_AI_MODELS: CuratedAiModel[] = [
  // =========================================================================
  // GOOGLE GEMINI (DIRECT API — GEMINI_API_KEY)
  // =========================================================================
  {
    id: "gemini:gemini-3.5-flash-lite",
    provider: "gemini",
    apiModelId: "gemini-3.5-flash-lite",
    lab: "Google",
    name: "Gemini 3.5 Flash-Lite",
    inputPricePer1M: 0.3,
    outputPricePer1M: 2.5,
    contextWindow: "1M",
    speed: "very-fast",
    tooltip:
      "Google's fast, low-cost workhorse replacing Gemini 2.5 Flash. Native JSON mode + 1M context handles Tavily research dumps cleanly at pennies per 100 drafts.",
    strengths: ["Native JSON mode", "1M context for Tavily dumps", "Fast batch drafts", "AI Studio free tier"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "recommended", rank: 1, note: "Best value & speed on Google Direct for catalog discovery." },
      research: { status: "recommended", rank: 2, note: "Fast, accurate Tavily synthesis & price/unit extraction." },
      audit: { status: "compatible", rank: 4, note: "Fast and solid; use Gemini 3.5 Flash or Claude Sonnet for richer prose." },
    },
  },
  {
    id: "gemini:gemini-3.8-flash",
    provider: "gemini",
    apiModelId: "gemini-3.8-flash",
    lab: "Google",
    name: "Gemini 3.8 Flash",
    inputPricePer1M: 0.83,
    outputPricePer1M: 4.13,
    contextWindow: "1M",
    speed: "fast",
    tooltip:
      "Google's newest flagship Flash tier (Google's recommended successor to Gemini 2.5 Pro). Strong reasoning, nuanced ratings, and crisp writing at half the cost of 3.5 Flash.",
    strengths: ["Successor to Gemini 2.5 Pro", "Native JSON mode", "1M context", "Great research & prose"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "recommended", rank: 2, note: "Great balance of speed, accuracy, and cost." },
      research: { status: "recommended", rank: 1, note: "Top Google Direct value for multi-source Tavily research." },
      audit: { status: "recommended", rank: 2, note: "Rich, authoritative product descriptions." },
    },
  },
  {
    id: "gemini:gemini-3.5-flash",
    provider: "gemini",
    apiModelId: "gemini-3.5-flash",
    lab: "Google",
    name: "Gemini 3.5 Flash",
    inputPricePer1M: 1.5,
    outputPricePer1M: 9.0,
    contextWindow: "1M",
    speed: "fast",
    tooltip:
      "Higher-intelligence Gemini 3.5 model with strong cross-source synthesis and rich editorial writing. Great step-up when weighing conflicting reviews.",
    strengths: ["Deep cross-source synthesis", "Native JSON mode", "Strong editorial voice"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "compatible", rank: 4, note: "Thorough suggestions; Flash-Lite is faster & 4x cheaper for simple lists." },
      research: { status: "recommended", rank: 1, note: "Top Google Direct accuracy for calibrated rubric scoring." },
      audit: { status: "recommended", rank: 2, note: "Authoritative culinary & blade prose." },
    },
  },
  {
    id: "gemini:gemini-flash-latest",
    provider: "gemini",
    apiModelId: "gemini-flash-latest",
    lab: "Google",
    name: "Gemini Flash (Latest Alias)",
    inputPricePer1M: 0.3,
    outputPricePer1M: 2.5,
    contextWindow: "1M",
    speed: "very-fast",
    tooltip:
      "Evergreen Google alias that automatically tracks Google's latest stable Flash release without needing model ID updates.",
    strengths: ["Auto-updates to latest Flash", "Native JSON mode", "Low cost"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "recommended", rank: 2, note: "Reliable, future-proof discovery alias." },
      research: { status: "compatible", rank: 3, note: "Fast Tavily synthesis on Google's latest Flash." },
      audit: { status: "compatible", rank: 5 },
    },
  },
  {
    id: "gemini:gemini-3.1-flash-lite",
    provider: "gemini",
    apiModelId: "gemini-3.1-flash-lite",
    lab: "Google",
    name: "Gemini 3.1 Flash-Lite",
    inputPricePer1M: 0.25,
    outputPricePer1M: 1.5,
    contextWindow: "1M",
    speed: "very-fast",
    tooltip:
      "Ultra-budget Gemini tier ideal for quick brainstorming and massive discovery batches.",
    strengths: ["Lowest Google Direct cost", "Blazing fast", "Native JSON mode"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "compatible", rank: 3, note: "Great ultra-budget option for broad product lists." },
      research: { status: "caution", rank: 7, note: "Very cheap, though 3.5 Flash-Lite scores nuanced reviews better." },
      audit: { status: "caution", rank: 8, note: "Prose can feel simpler compared to 3.5 Flash or Claude Sonnet." },
    },
  },

  // =========================================================================
  // ANTHROPIC (DIRECT API — ANTHROPIC_API_KEY)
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
      discover: { status: "compatible", rank: 4, note: "Great suggestions, though pricier than Haiku/Flash for simple lists." },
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
      "Fast, affordable Claude model with sharp instruction following. Great balance of speed, JSON discipline, and Anthropic style.",
    strengths: ["3x cheaper than Sonnet", "Very fast batch drafts", "Clean JSON formatting"],
    supportsJsonMode: false,
    tasks: {
      discover: { status: "recommended", rank: 2, note: "Fast, accurate catalog discovery at 1/3 the cost of Sonnet." },
      research: { status: "compatible", rank: 4, note: "Solid fast research for scaling drafts quickly." },
      audit: { status: "compatible", rank: 5, note: "Good quick rewrites; Sonnet has richer editorial flair." },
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
      "Flagship Anthropic model for hero/pillar reviews and nuanced comparisons. Overkill for bulk discovery.",
    strengths: ["Highest reasoning depth", "Rich editorial nuance"],
    supportsJsonMode: false,
    tasks: {
      discover: { status: "caution", rank: 9, note: "5x more expensive than Sonnet; unnecessary for discovery lists." },
      research: { status: "caution", rank: 8, note: "Very strong but costly (~$0.12/item) for routine drafts." },
      audit: { status: "compatible", rank: 3, note: "Premium prose for flagship products." },
    },
  },

  // =========================================================================
  // OPENROUTER (MULTI-LAB UNIFIED GATEWAY — OPENROUTER_API_KEY)
  // =========================================================================
  {
    id: "openrouter:anthropic/claude-haiku-5.5",
    provider: "openrouter",
    apiModelId: "anthropic/claude-haiku-5.5",
    lab: "Anthropic",
    name: "Claude Haiku 5.5",
    inputPricePer1M: 0.1,
    outputPricePer1M: 0.5,
    contextWindow: "1M",
    speed: "very-fast",
    tooltip:
      "Standout value on OpenRouter: next-gen Claude Haiku with a 1M context window at $0.10/$0.50 per 1M tokens. Ideal for scaling Discovery & Research.",
    strengths: ["Insane value ($0.10/$0.50)", "1M context window", "Very fast", "Clean JSON"],
    supportsJsonMode: false,
    tasks: {
      discover: { status: "recommended", rank: 1, note: "Top value on OpenRouter—pennies per 100 discovery searches." },
      research: { status: "recommended", rank: 2, note: "Fast, sharp Tavily synthesis at ultra-low cost." },
      audit: { status: "compatible", rank: 4, note: "Great budget editorial rewrites." },
    },
  },
  {
    id: "openrouter:anthropic/claude-sonnet-5.5",
    provider: "openrouter",
    apiModelId: "anthropic/claude-sonnet-5.5",
    lab: "Anthropic",
    name: "Claude Sonnet 5.5",
    inputPricePer1M: 2.0,
    outputPricePer1M: 10.0,
    contextWindow: "1M",
    speed: "fast",
    tooltip:
      "Latest Claude Sonnet on OpenRouter (cheaper than 4.6 with a 1M context window). Top tier for calibrated ratings and evocative product copy.",
    strengths: ["Best editorial prose", "1M context", "Cheaper than Sonnet 4.6"],
    supportsJsonMode: false,
    tasks: {
      discover: { status: "compatible", rank: 4 },
      research: { status: "recommended", rank: 1, note: "Best overall OpenRouter accuracy for Tavily synthesis & scoring." },
      audit: { status: "recommended", rank: 1, note: "Flagship writing quality for TasteMongers & EdgeMongers." },
    },
  },
  {
    id: "openrouter:google/gemini-3.5-flash-lite",
    provider: "openrouter",
    apiModelId: "google/gemini-3.5-flash-lite",
    lab: "Google",
    name: "Gemini 3.5 Flash-Lite",
    inputPricePer1M: 0.3,
    outputPricePer1M: 2.5,
    contextWindow: "1M",
    speed: "very-fast",
    tooltip:
      "Google's fast Gemini 3.5 Flash-Lite routed through OpenRouter. Handles big Tavily dumps cleanly with native JSON mode.",
    strengths: ["1M context", "Low cost", "Strict JSON mode"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "recommended", rank: 2, note: "Fast, reliable Google discovery via OpenRouter." },
      research: { status: "recommended", rank: 3, note: "Strong speed & structured price/unit extraction." },
      audit: { status: "compatible", rank: 5 },
    },
  },
  {
    id: "openrouter:google/gemini-3.8-flash",
    provider: "openrouter",
    apiModelId: "google/gemini-3.8-flash",
    lab: "Google",
    name: "Gemini 3.8 Flash",
    inputPricePer1M: 0.83,
    outputPricePer1M: 4.13,
    contextWindow: "1M",
    speed: "fast",
    tooltip:
      "Google's newest high-capability Flash model on OpenRouter (recommended by Google as the successor to Gemini 2.5 Pro).",
    strengths: ["Successor to Gemini 2.5 Pro", "1M context", "Strong reasoning & prose"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "compatible", rank: 3 },
      research: { status: "recommended", rank: 2, note: "Excellent cross-source synthesis at under half Sonnet's cost." },
      audit: { status: "recommended", rank: 2, note: "Strong editorial copy with great detail." },
    },
  },
  {
    id: "openrouter:openai/gpt-5.6-luna",
    provider: "openrouter",
    apiModelId: "openai/gpt-5.6-luna",
    lab: "OpenAI",
    name: "GPT-5.6 Luna",
    inputPricePer1M: 0.2,
    outputPricePer1M: 1.2,
    contextWindow: "1M",
    speed: "very-fast",
    tooltip:
      "Fast, low-cost OpenAI 5.6 model with 1M context and rock-solid JSON mode. Excellent budget workhorse for Discovery and batch research.",
    strengths: ["Strict JSON mode", "1M context", "Very affordable ($0.20/$1.20)"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "recommended", rank: 2, note: "Great retail catalog knowledge + cheap strict JSON." },
      research: { status: "compatible", rank: 4, note: "Reliable Tavily extraction and price/size parsing." },
      audit: { status: "compatible", rank: 5 },
    },
  },
  {
    id: "openrouter:openai/gpt-5.6-terra",
    provider: "openrouter",
    apiModelId: "openai/gpt-5.6-terra",
    lab: "OpenAI",
    name: "GPT-5.6 Terra",
    inputPricePer1M: 2.0,
    outputPricePer1M: 12.0,
    contextWindow: "1M",
    speed: "fast",
    tooltip:
      "OpenAI's balanced flagship tier via OpenRouter. Strong product knowledge, consistent ratings, and polished copy.",
    strengths: ["Flagship OpenAI quality", "Strict JSON mode", "1M context"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "compatible", rank: 5 },
      research: { status: "compatible", rank: 3, note: "Strong consensus synthesis across mixed reviews." },
      audit: { status: "recommended", rank: 3, note: "Clean, authoritative product descriptions." },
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
      "Proven, ultra-affordable OpenAI workhorse with strict JSON mode. Reliable fallback for high-volume Discovery.",
    strengths: ["Rock-solid JSON mode", "Very cheap ($0.15/$0.60)", "Fast"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "compatible", rank: 3 },
      research: { status: "compatible", rank: 6 },
      audit: { status: "caution", rank: 7, note: "Tends toward generic 'AI-sounding' review copy." },
    },
  },
  {
    id: "openrouter:deepseek/deepseek-chat",
    provider: "openrouter",
    apiModelId: "deepseek/deepseek-chat",
    lab: "DeepSeek",
    name: "DeepSeek V3",
    inputPricePer1M: 0.32,
    outputPricePer1M: 0.89,
    contextWindow: "163K",
    speed: "fast",
    tooltip:
      "Capable open-weights model at low token pricing. Strong budget option for Research & Discovery.",
    strengths: ["Low cost", "Strong comprehension", "JSON compatible"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "compatible", rank: 5, note: "Cheap; occasionally less current on niche US retail SKUs." },
      research: { status: "compatible", rank: 5, note: "Good budget Tavily synthesizer." },
      audit: { status: "compatible", rank: 6 },
    },
  },
  {
    id: "openrouter:meta-llama/llama-3.3-70b-instruct",
    provider: "openrouter",
    apiModelId: "meta-llama/llama-3.3-70b-instruct",
    lab: "Meta",
    name: "Llama 3.3 70B Instruct",
    inputPricePer1M: 0.59,
    outputPricePer1M: 0.79,
    contextWindow: "131K",
    speed: "fast",
    tooltip:
      "Open-weights 70B model on OpenRouter. Decent budget extraction, though Haiku 5.5 and Flash-Lite outperform it for less money.",
    strengths: ["Open weights", "Fast inference"],
    supportsJsonMode: true,
    tasks: {
      discover: { status: "compatible", rank: 7 },
      research: { status: "caution", rank: 8, note: "Occasionally drifts from strict rubric scales on noisy Tavily results." },
      audit: { status: "caution", rank: 8, note: "Simpler prose compared to Claude/Gemini." },
    },
  },

  // =========================================================================
  // WORKFLOW-INCOMPATIBLE MODELS (Live on OpenRouter, flagged RED with reasons)
  // =========================================================================
  {
    id: "openrouter:openai/gpt-5.5-pro",
    provider: "openrouter",
    apiModelId: "openai/gpt-5.5-pro",
    lab: "OpenAI",
    name: "GPT-5.5 Pro (Heavy Reasoning)",
    inputPricePer1M: 30.0,
    outputPricePer1M: 180.0,
    contextWindow: "200K",
    speed: "slow",
    tooltip:
      "Heavy deep-reasoning tier at $30/$180 per 1M tokens. Very slow thinking latency risks 60s Vercel serverless timeouts during batch Tavily pipelines.",
    strengths: ["Extreme STEM research only (poor fit for product cataloging)"],
    supportsJsonMode: false,
    tasks: {
      discover: {
        status: "incompatible",
        rank: 92,
        note: "Not suited for Discovery: $30/$180 pricing (~$0.25/search) and long reasoning latency risk Vercel 60s timeouts.",
      },
      research: {
        status: "incompatible",
        rank: 92,
        note: "Not suited for Tavily batch Research: high latency risks timeouts and costs ~50x more than Sonnet/Flash.",
      },
      audit: {
        status: "incompatible",
        rank: 92,
        note: "Massive cost/latency overkill for short editorial copy; use Claude Sonnet 5.5 or Gemini 3.8 Flash.",
      },
    },
  },
  {
    id: "openrouter:openai/gpt-5.6-cyber",
    provider: "openrouter",
    apiModelId: "openai/gpt-5.6-cyber",
    lab: "OpenAI",
    name: "GPT-5.6 Cyber (Domain-Specialized)",
    inputPricePer1M: 12.5,
    outputPricePer1M: 75.0,
    contextWindow: "200K",
    speed: "slow",
    tooltip:
      "Cybersecurity-specialized reasoning model. Expensive and tuned for vulnerability analysis rather than consumer product research or culinary/gear reviews.",
    strengths: ["Security auditing only (not suited for consumer catalog workflows)"],
    supportsJsonMode: false,
    tasks: {
      discover: {
        status: "incompatible",
        rank: 95,
        note: "Not suited for Discovery: cybersecurity-specialized model at $12.50/$75 with poor retail ROI.",
      },
      research: {
        status: "incompatible",
        rank: 95,
        note: "Not suited for Tavily product research: slow, expensive, and domain-mismatched.",
      },
      audit: {
        status: "incompatible",
        rank: 95,
        note: "Not suited for editorial prose; pick Claude Sonnet or Gemini Flash instead.",
      },
    },
  },
  {
    id: "openrouter:meta-llama/llama-3.2-3b-instruct",
    provider: "openrouter",
    apiModelId: "meta-llama/llama-3.2-3b-instruct",
    lab: "Meta",
    name: "Llama 3.2 3B Instruct",
    inputPricePer1M: 0.05,
    outputPricePer1M: 0.33,
    contextWindow: "131K",
    speed: "very-fast",
    tooltip:
      "Tiny 3B parameter model. Frequently drops JSON keys, invents nonexistent products, and misreads multi-source Tavily snippets.",
    strengths: ["Tiny classification only (unreliable for structured research)"],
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
