import Anthropic from "@anthropic-ai/sdk";
import {
  AiProviderKey,
  AiTaskKey,
  CuratedAiModel,
  calculateCostUsd,
  findCuratedModel,
  getDefaultModelForTask,
} from "./ai-models";

export interface AiCompletionUsage {
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export interface AiCompletionResult {
  text: string;
  modelId: string;
  modelName: string;
  provider: AiProviderKey;
  usage: AiCompletionUsage;
}

let cachedAnthropic: Anthropic | null = null;

function getAnthropicClient(): Anthropic {
  if (cachedAnthropic) return cachedAnthropic;
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is not configured in the environment.");
  }
  cachedAnthropic = new Anthropic({ apiKey });
  return cachedAnthropic;
}

function resolveModel(modelId: string | undefined, task: AiTaskKey): CuratedAiModel {
  if (modelId) {
    const found = findCuratedModel(modelId);
    if (found) return found;

    // Support explicit custom OpenRouter/Gemini/Anthropic model IDs pinned from live catalog
    if (modelId.startsWith("openrouter:")) {
      const apiModelId = modelId.slice("openrouter:".length);
      return {
        ...getDefaultModelForTask(task),
        id: modelId,
        provider: "openrouter",
        apiModelId,
        name: apiModelId,
        supportsJsonMode: false, // Safer default across arbitrary OpenRouter models
      };
    }
    if (modelId.startsWith("gemini:")) {
      const apiModelId = modelId.slice("gemini:".length);
      return {
        ...getDefaultModelForTask(task),
        id: modelId,
        provider: "gemini",
        apiModelId,
        name: apiModelId,
        supportsJsonMode: true,
      };
    }
    if (modelId.startsWith("anthropic:")) {
      const apiModelId = modelId.slice("anthropic:".length);
      return {
        ...getDefaultModelForTask(task),
        id: modelId,
        provider: "anthropic",
        apiModelId,
        name: apiModelId,
        supportsJsonMode: false,
      };
    }
  }
  return getDefaultModelForTask(task);
}

async function callAnthropic(
  model: CuratedAiModel,
  prompt: string,
  maxTokens: number
): Promise<AiCompletionResult> {
  const client = getAnthropicClient();
  const message = await client.messages.create({
    model: model.apiModelId,
    max_tokens: maxTokens,
    messages: [{ role: "user", content: prompt }],
  });

  const textBlock = message.content.find((c) => c.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("No text content returned by Anthropic");
  }

  const inputTokens = message.usage?.input_tokens ?? 0;
  const outputTokens = message.usage?.output_tokens ?? 0;

  return {
    text: textBlock.text,
    modelId: model.id,
    modelName: model.name,
    provider: "anthropic",
    usage: {
      inputTokens,
      outputTokens,
      estimatedCostUsd: calculateCostUsd(
        inputTokens,
        outputTokens,
        model.inputPricePer1M,
        model.outputPricePer1M
      ),
    },
  };
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTransientRetry(
  url: string,
  init: RequestInit,
  retries: number = 2
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, init);
      if (
        response.ok ||
        (response.status >= 400 &&
          response.status < 500 &&
          response.status !== 408 &&
          response.status !== 429)
      ) {
        return response;
      }
      if (attempt === retries) return response;
      await sleep(1200 * (attempt + 1));
    } catch (err) {
      lastError = err;
      if (attempt === retries) throw err;
      await sleep(1200 * (attempt + 1));
    }
  }
  throw lastError;
}

async function callGemini(
  model: CuratedAiModel,
  prompt: string,
  maxTokens: number,
  jsonMode: boolean
): Promise<AiCompletionResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in the environment.");
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model.apiModelId
  )}:generateContent`;

  const generationConfig: Record<string, unknown> = {
    // Give Gemini 3.x models plenty of output headroom so internal thinking tokens never truncate JSON
    maxOutputTokens: Math.max(maxTokens, 4096),
    temperature: 0.4,
  };

  if (jsonMode && model.supportsJsonMode) {
    generationConfig.responseMimeType = "application/json";
  }

  const response = await fetchWithTransientRetry(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig,
    }),
    signal: AbortSignal.timeout(48_000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Gemini API error (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      finishReason?: string;
    }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      thoughtsTokenCount?: number;
    };
  };

  const parts = data.candidates?.[0]?.content?.parts || [];
  const text = parts
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .join("")
    .trim();

  if (!text) {
    throw new Error("No text content returned by Gemini");
  }

  const inputTokens = data.usageMetadata?.promptTokenCount ?? 0;
  const outputTokens =
    (data.usageMetadata?.candidatesTokenCount ?? 0) +
    (data.usageMetadata?.thoughtsTokenCount ?? 0);

  return {
    text,
    modelId: model.id,
    modelName: model.name,
    provider: "gemini",
    usage: {
      inputTokens,
      outputTokens,
      estimatedCostUsd: calculateCostUsd(
        inputTokens,
        outputTokens,
        model.inputPricePer1M,
        model.outputPricePer1M
      ),
    },
  };
}

async function callOpenRouter(
  model: CuratedAiModel,
  prompt: string,
  maxTokens: number,
  jsonMode: boolean
): Promise<AiCompletionResult> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY is not configured in the environment.");
  }

  const payload: Record<string, unknown> = {
    model: model.apiModelId,
    max_tokens: maxTokens,
    messages: [{ role: "user", content: prompt }],
  };

  if (jsonMode && model.supportsJsonMode) {
    payload.response_format = { type: "json_object" };
  }

  const siteUrl = process.env.NEXTAUTH_URL || "https://axiomatiq-ratings-db.vercel.app";

  const response = await fetchWithTransientRetry("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "HTTP-Referer": siteUrl,
      "X-Title": "Axiomatiq Ratings DB",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(48_000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`OpenRouter API error (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      cost?: number;
    };
  };

  const text = data.choices?.[0]?.message?.content?.trim() || "";
  if (!text) {
    throw new Error("No text content returned by OpenRouter");
  }

  const inputTokens = data.usage?.prompt_tokens ?? 0;
  const outputTokens = data.usage?.completion_tokens ?? 0;
  const reportedCost =
    typeof data.usage?.cost === "number" && Number.isFinite(data.usage.cost)
      ? Math.round(data.usage.cost * 1_000_000) / 1_000_000
      : calculateCostUsd(inputTokens, outputTokens, model.inputPricePer1M, model.outputPricePer1M);

  return {
    text,
    modelId: model.id,
    modelName: model.name,
    provider: "openrouter",
    usage: {
      inputTokens,
      outputTokens,
      estimatedCostUsd: reportedCost,
    },
  };
}

export async function generateAiCompletion(params: {
  task: AiTaskKey;
  prompt: string;
  modelId?: string;
  maxTokens?: number;
  jsonMode?: boolean;
}): Promise<AiCompletionResult> {
  const model = resolveModel(params.modelId, params.task);
  const maxTokens = params.maxTokens ?? 1536;
  const jsonMode = params.jsonMode ?? true;

  if (model.provider === "gemini") {
    return callGemini(model, params.prompt, maxTokens, jsonMode);
  }
  if (model.provider === "openrouter") {
    return callOpenRouter(model, params.prompt, maxTokens, jsonMode);
  }
  return callAnthropic(model, params.prompt, maxTokens);
}

export function formatProviderAiError(error: unknown, fallback: string): string {
  const msg = error instanceof Error ? error.message : String(error || "");
  const lower = msg.toLowerCase();

  // Anthropic
  if (lower.includes("credit balance is too low") || lower.includes("plans & billing")) {
    return "Anthropic API credit balance is too low. Add credits at console.anthropic.com → Plans & Billing, or switch to Gemini/OpenRouter.";
  }
  if (lower.includes("anthropic_api_key")) {
    return "ANTHROPIC_API_KEY is not configured in the environment.";
  }
  if (lower.includes("authentication_error") || lower.includes("invalid x-api-key")) {
    return "Anthropic API key is invalid or expired. Check ANTHROPIC_API_KEY.";
  }

  // Gemini
  if (lower.includes("gemini_api_key")) {
    return "GEMINI_API_KEY is not configured in the environment.";
  }
  if (lower.includes("gemini api error (400)") && lower.includes("api_key_invalid")) {
    return "Gemini API key is invalid. Check GEMINI_API_KEY in Google AI Studio.";
  }
  if (lower.includes("gemini api error (429)") || lower.includes("resource_exhausted")) {
    return "Gemini API rate limit or free-tier quota exceeded. Wait a moment or try another model.";
  }
  if (lower.includes("gemini api error (404)")) {
    return "Selected Gemini model is unavailable or retired on Google's API. Try Gemini 3.5 Flash-Lite or Gemini 3.5 Flash.";
  }

  // OpenRouter
  if (lower.includes("openrouter_api_key")) {
    return "OPENROUTER_API_KEY is not configured in the environment.";
  }
  if (lower.includes("openrouter api error (402)") || lower.includes("insufficient credits")) {
    return "OpenRouter credit balance is too low. Add credits at openrouter.ai/credits or switch to Gemini/Anthropic.";
  }
  if (lower.includes("openrouter api error (401)")) {
    return "OpenRouter API key is invalid or revoked. Check OPENROUTER_API_KEY.";
  }
  if (lower.includes("openrouter api error (404)")) {
    return "Selected OpenRouter model is unavailable right now. Try another model.";
  }
  if (lower.includes("openrouter api error (429)")) {
    return "OpenRouter rate limit reached for this model. Wait a moment or pick another model.";
  }

  // Generic / JSON / Tavily / Timeout
  if (lower.includes("parse") && lower.includes("json")) {
    return "The selected model returned malformed JSON for this workflow. Try switching to a recommended model (e.g., Gemini 2.5 Flash or Claude Sonnet).";
  }
  if (lower.includes("timeout") || lower.includes("aborted")) {
    return "Request timed out. If you selected a slow reasoning model, switch to a faster model like Gemini 2.5 Flash or Claude Haiku.";
  }
  if (lower.includes("rate_limit") || lower.includes("429")) {
    return "API rate limit reached. Wait a moment and try again.";
  }
  if (lower.includes("tavily")) {
    return "Tavily web search failed. Check TAVILY_API_KEY and your Tavily account quota.";
  }

  return fallback;
}
