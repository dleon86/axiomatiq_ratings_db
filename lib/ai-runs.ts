import { sql } from "./db";

export interface AiRunLogEntry {
  task: "discover" | "research" | "audit" | "vision" | "backfill";
  nicheId?: number | null;
  productName?: string | null;
  modelId: string;
  provider: string;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostUsd?: number;
  status?: "success" | "error";
  errorMessage?: string | null;
}

export interface AiSpendSummary {
  todayUsd: number;
  last7dUsd: number;
  last30dUsd: number;
  totalRuns30d: number;
  failedRuns30d: number;
  recentRuns: Array<{
    id: number;
    task: string;
    product_name: string | null;
    model_id: string;
    provider: string;
    input_tokens: number;
    output_tokens: number;
    estimated_cost_usd: number;
    status: string;
    created_at: string;
  }>;
}

let aiRunsTableEnsured = false;

async function ensureAiRunsTable(): Promise<void> {
  if (aiRunsTableEnsured) return;

  await sql`
    CREATE TABLE IF NOT EXISTS ai_runs (
      id SERIAL PRIMARY KEY,
      task TEXT NOT NULL,
      niche_id INT REFERENCES niches(id) ON DELETE SET NULL,
      product_name TEXT,
      model_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      input_tokens INT DEFAULT 0,
      output_tokens INT DEFAULT 0,
      estimated_cost_usd NUMERIC(10,6) DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'success',
      error_message TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS idx_ai_runs_created_at ON ai_runs (created_at DESC)
  `;

  aiRunsTableEnsured = true;
}

function toNonNegativeInt(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.round(value);
}

function toNonNegativeNumber(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
}

export async function logAiRun(entry: AiRunLogEntry): Promise<void> {
  try {
    await ensureAiRunsTable();

    const nicheId =
      typeof entry.nicheId === "number" && Number.isFinite(entry.nicheId)
        ? entry.nicheId
        : null;
    const productName = entry.productName ? entry.productName.trim() : null;
    const inputTokens = toNonNegativeInt(entry.inputTokens);
    const outputTokens = toNonNegativeInt(entry.outputTokens);
    const estimatedCostUsd = toNonNegativeNumber(entry.estimatedCostUsd);
    const status = entry.status === "error" ? "error" : "success";
    const errorMessage = entry.errorMessage
      ? entry.errorMessage.slice(0, 1000)
      : null;

    await sql`
      INSERT INTO ai_runs (
        task,
        niche_id,
        product_name,
        model_id,
        provider,
        input_tokens,
        output_tokens,
        estimated_cost_usd,
        status,
        error_message
      )
      VALUES (
        ${entry.task},
        ${nicheId},
        ${productName},
        ${entry.modelId},
        ${entry.provider},
        ${inputTokens},
        ${outputTokens},
        ${estimatedCostUsd},
        ${status},
        ${errorMessage}
      )
    `;
  } catch (error) {
    console.error("Failed to log AI run:", error);
  }
}

interface SpendAggregateRow {
  today_usd: string | number | null;
  last_7d_usd: string | number | null;
  last_30d_usd: string | number | null;
  total_runs_30d: string | number | null;
  failed_runs_30d: string | number | null;
}

interface RecentRunRow {
  id: number;
  task: string;
  product_name: string | null;
  model_id: string;
  provider: string;
  input_tokens: number | string | null;
  output_tokens: number | string | null;
  estimated_cost_usd: number | string | null;
  status: string;
  created_at: Date | string;
}

export async function getAiSpendSummary(limit = 10): Promise<AiSpendSummary> {
  const emptySummary: AiSpendSummary = {
    todayUsd: 0,
    last7dUsd: 0,
    last30dUsd: 0,
    totalRuns30d: 0,
    failedRuns30d: 0,
    recentRuns: [],
  };

  try {
    await ensureAiRunsTable();

    const safeLimit =
      Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 100) : 10;

    const [aggregateResult, recentResult] = await Promise.all([
      sql`
        SELECT
          COALESCE(SUM(CASE WHEN created_at >= date_trunc('day', NOW()) THEN estimated_cost_usd ELSE 0 END), 0) AS today_usd,
          COALESCE(SUM(CASE WHEN created_at >= NOW() - INTERVAL '7 days' THEN estimated_cost_usd ELSE 0 END), 0) AS last_7d_usd,
          COALESCE(SUM(estimated_cost_usd), 0) AS last_30d_usd,
          COUNT(*)::int AS total_runs_30d,
          COUNT(*) FILTER (WHERE status = 'error')::int AS failed_runs_30d
        FROM ai_runs
        WHERE created_at >= NOW() - INTERVAL '30 days'
      `,
      sql`
        SELECT
          id,
          task,
          product_name,
          model_id,
          provider,
          COALESCE(input_tokens, 0)::int AS input_tokens,
          COALESCE(output_tokens, 0)::int AS output_tokens,
          COALESCE(estimated_cost_usd, 0)::float8 AS estimated_cost_usd,
          status,
          created_at
        FROM ai_runs
        ORDER BY created_at DESC, id DESC
        LIMIT ${safeLimit}
      `,
    ]);

    const aggregateRows = aggregateResult as SpendAggregateRow[];
    const recentRows = recentResult as RecentRunRow[];
    const agg = aggregateRows[0];

    return {
      todayUsd: Number(agg?.today_usd ?? 0) || 0,
      last7dUsd: Number(agg?.last_7d_usd ?? 0) || 0,
      last30dUsd: Number(agg?.last_30d_usd ?? 0) || 0,
      totalRuns30d: Number(agg?.total_runs_30d ?? 0) || 0,
      failedRuns30d: Number(agg?.failed_runs_30d ?? 0) || 0,
      recentRuns: recentRows.map((row) => ({
        id: Number(row.id),
        task: row.task,
        product_name: row.product_name,
        model_id: row.model_id,
        provider: row.provider,
        input_tokens: Number(row.input_tokens ?? 0) || 0,
        output_tokens: Number(row.output_tokens ?? 0) || 0,
        estimated_cost_usd: Number(row.estimated_cost_usd ?? 0) || 0,
        status: row.status,
        created_at:
          row.created_at instanceof Date
            ? row.created_at.toISOString()
            : String(row.created_at),
      })),
    };
  } catch (error) {
    console.error("Failed to fetch AI spend summary:", error);
    return emptySummary;
  }
}
