export interface VisionVerifyResult {
  valid: boolean;
  confidence: "high" | "medium" | "low";
  reason: string;
  skipped?: boolean;
  modelUsed?: string;
  estimatedCostUsd?: number;
}

const GEMINI_VISION_MODEL = "gemini-3.5-flash-lite";
const OPENROUTER_VISION_MODEL = "google/gemini-3.5-flash-lite";
const VISION_TIMEOUT_MS = 12_000;
const ESTIMATED_VISION_COST_USD = 0.0003;

interface RawVisionVerdict {
  is_valid_product_photo?: unknown;
  confidence?: unknown;
  reason?: unknown;
}

function buildVisionPrompt(productName: string, niche: string): string {
  return (
    `Is this image a clean, relevant photo of the product "${productName}" (category: ${niche})? ` +
    `Reject screenshots of web pages, Wikipedia articles, maps, charts, portraits, logos, watermarks, or completely unrelated items. ` +
    `Return ONLY JSON: {"is_valid_product_photo": true|false, "confidence": "high"|"medium"|"low", "reason": "short 1-sentence reason"}`
  );
}

function parseVisionJson(
  rawText: string,
  modelUsed: string
): VisionVerifyResult {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const jsonStart = cleaned.indexOf("{");
  const jsonEnd = cleaned.lastIndexOf("}");
  const slice =
    jsonStart >= 0 && jsonEnd > jsonStart ? cleaned.slice(jsonStart, jsonEnd + 1) : cleaned;

  const parsed = JSON.parse(slice) as RawVisionVerdict;
  if (typeof parsed.is_valid_product_photo !== "boolean") {
    throw new Error("Vision response missing boolean is_valid_product_photo");
  }

  const rawConf = typeof parsed.confidence === "string" ? parsed.confidence.toLowerCase() : "";
  const confidence: "high" | "medium" | "low" =
    rawConf === "high" || rawConf === "medium" || rawConf === "low" ? rawConf : "medium";

  const reason =
    typeof parsed.reason === "string" && parsed.reason.trim().length > 0
      ? parsed.reason.trim()
      : parsed.is_valid_product_photo
      ? "Image verified as a relevant product photo"
      : "Image rejected by vision check";

  return {
    valid: parsed.is_valid_product_photo,
    confidence,
    reason,
    modelUsed,
    estimatedCostUsd: ESTIMATED_VISION_COST_USD,
  };
}

async function verifyWithGemini(
  apiKey: string,
  base64: string,
  mimeType: string,
  prompt: string
): Promise<VisionVerifyResult> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_VISION_MODEL}:generateContent`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType,
                data: base64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        maxOutputTokens: 256,
        temperature: 0.1,
      },
    }),
    signal: AbortSignal.timeout(VISION_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Gemini vision error (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  const text = (data.candidates?.[0]?.content?.parts || [])
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .join("")
    .trim();

  if (!text) {
    throw new Error("Empty response from Gemini vision API");
  }

  return parseVisionJson(text, `gemini:${GEMINI_VISION_MODEL}`);
}

async function verifyWithOpenRouter(
  apiKey: string,
  base64: string,
  mimeType: string,
  prompt: string
): Promise<VisionVerifyResult> {
  const siteUrl = process.env.NEXTAUTH_URL || "https://axiomatiq-ratings-db.vercel.app";

  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "HTTP-Referer": siteUrl,
      "X-Title": "Axiomatiq Ratings DB",
    },
    body: JSON.stringify({
      model: OPENROUTER_VISION_MODEL,
      max_tokens: 256,
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            {
              type: "image_url",
              image_url: {
                url: `data:${mimeType};base64,${base64}`,
              },
            },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(VISION_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`OpenRouter vision error (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };

  const text = data.choices?.[0]?.message?.content?.trim() || "";
  if (!text) {
    throw new Error("Empty response from OpenRouter vision API");
  }

  return parseVisionJson(text, `openrouter:${OPENROUTER_VISION_MODEL}`);
}

export async function verifyProductImageWithVision(params: {
  buffer: Buffer;
  mimeType: string;
  productName: string;
  niche: string;
}): Promise<VisionVerifyResult> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();

  if (!geminiKey && !openRouterKey) {
    return {
      valid: true,
      confidence: "low",
      reason: "Vision check skipped",
      skipped: true,
    };
  }

  const base64 = params.buffer.toString("base64");
  const prompt = buildVisionPrompt(params.productName, params.niche);

  if (geminiKey) {
    try {
      return await verifyWithGemini(geminiKey, base64, params.mimeType, prompt);
    } catch (err) {
      console.warn("Gemini vision verification failed:", err);
    }
  }

  if (openRouterKey) {
    try {
      return await verifyWithOpenRouter(openRouterKey, base64, params.mimeType, prompt);
    } catch (err) {
      console.warn("OpenRouter vision verification failed:", err);
    }
  }

  return {
    valid: true,
    confidence: "low",
    reason: "Vision check skipped",
    skipped: true,
  };
}
