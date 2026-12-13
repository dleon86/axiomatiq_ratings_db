import { sql } from "./db";
import type { AiProviderKey } from "./ai-models";

export interface CustomPinnedModel {
  id: string; // `${provider}:${apiModelId}`
  provider: AiProviderKey;
  apiModelId: string;
  lab: string;
  name: string;
  inputPricePer1M: number;
  outputPricePer1M: number;
  contextWindow: string;
  tooltip?: string;
}

export interface AiModelPreferences {
  hiddenModelIds: string[];
  customModels: CustomPinnedModel[];
}

const DEFAULT_PREFS: AiModelPreferences = {
  hiddenModelIds: [],
  customModels: [],
};

let ensuredTable = false;

async function ensureAppSettingsTable() {
  if (ensuredTable) return;
  await sql`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  ensuredTable = true;
}

export async function getAiModelPreferences(): Promise<AiModelPreferences> {
  try {
    await ensureAppSettingsTable();
    const rows = (await sql`
      SELECT value FROM app_settings WHERE key = 'ai_model_preferences' LIMIT 1
    `) as Array<{ value?: unknown }>;

    const raw = rows[0]?.value as Partial<AiModelPreferences> | undefined;
    if (!raw || typeof raw !== "object") return DEFAULT_PREFS;

    return {
      hiddenModelIds: Array.isArray(raw.hiddenModelIds)
        ? raw.hiddenModelIds.filter((x): x is string => typeof x === "string")
        : [],
      customModels: Array.isArray(raw.customModels)
        ? raw.customModels.filter(
            (m): m is CustomPinnedModel =>
              Boolean(
                m &&
                  typeof m === "object" &&
                  typeof m.id === "string" &&
                  typeof m.apiModelId === "string" &&
                  (m.provider === "anthropic" ||
                    m.provider === "gemini" ||
                    m.provider === "openrouter")
              )
          )
        : [],
    };
  } catch (err) {
    console.warn("Could not read ai_model_preferences; using defaults:", err);
    return DEFAULT_PREFS;
  }
}

export async function saveAiModelPreferences(
  prefs: AiModelPreferences
): Promise<AiModelPreferences> {
  await ensureAppSettingsTable();
  const sanitized: AiModelPreferences = {
    hiddenModelIds: [...new Set(prefs.hiddenModelIds.map(String).filter(Boolean))],
    customModels: prefs.customModels
      .filter((m) => m && m.id && m.apiModelId && m.provider)
      .slice(0, 50)
      .map((m) => ({
        id: String(m.id).trim(),
        provider: m.provider,
        apiModelId: String(m.apiModelId).trim(),
        lab: String(m.lab || m.provider).trim().slice(0, 40),
        name: String(m.name || m.apiModelId).trim().slice(0, 80),
        inputPricePer1M: Number.isFinite(Number(m.inputPricePer1M))
          ? Math.max(0, Number(m.inputPricePer1M))
          : 0,
        outputPricePer1M: Number.isFinite(Number(m.outputPricePer1M))
          ? Math.max(0, Number(m.outputPricePer1M))
          : 0,
        contextWindow: String(m.contextWindow || "128K").trim().slice(0, 20),
        tooltip: m.tooltip ? String(m.tooltip).slice(0, 300) : undefined,
      })),
  };

  await sql`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES ('ai_model_preferences', ${JSON.stringify(sanitized)}::jsonb, NOW())
    ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value, updated_at = NOW()
  `;

  return sanitized;
}
