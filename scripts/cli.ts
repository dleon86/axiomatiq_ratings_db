import { config as dotenvConfig } from "dotenv";
import { parseArgs } from "node:util";
import type { AiTaskKey } from "../lib/ai-models";
import type { Niche } from "../lib/db";

// Load .env.local then .env quietly so dotenv v17 never pollutes stdout (especially --json mode).
dotenvConfig({ path: ".env.local", quiet: true });
dotenvConfig({ path: ".env", quiet: true });

type CommandName =
  | "models"
  | "discover"
  | "draft"
  | "research"
  | "check-ready"
  | "publish"
  | "backfill-listings"
  | "spend";

type OnConflictMode = "skip" | "update";
type ProductStatusFilter = "draft" | "published" | "all";

interface CliError extends Error {
  exitCode?: number;
  details?: Record<string, unknown>;
}

const VALID_TASKS: readonly AiTaskKey[] = ["discover", "research", "audit"];
const VALID_CONFLICTS: readonly OnConflictMode[] = ["skip", "update"];
const VALID_STATUSES: readonly ProductStatusFilter[] = ["draft", "published", "all"];

const MAX_DRAFT_ITEMS_CAP = 25;
const DEFAULT_DRAFT_ITEMS = 5;
const DEFAULT_MAX_COST_USD = 0.25;
const DEFAULT_BACKFILL_LIMIT = 10;
const MAX_BACKFILL_LIMIT = 50;
const DEFAULT_SPEND_LIMIT = 15;
const MAX_SPEND_LIMIT = 100;

function createCliError(
  message: string,
  details?: Record<string, unknown>,
  exitCode = 1
): CliError {
  const err = new Error(message) as CliError;
  err.exitCode = exitCode;
  err.details = details;
  return err;
}

function formatUsd(amount: number): string {
  if (!Number.isFinite(amount)) return "$0.0000";
  if (amount > 0 && amount < 0.0001) return "<$0.0001";
  return `$${amount.toFixed(4)}`;
}

function formatPrice(price: number | null | undefined): string {
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) {
    return "-";
  }
  return `$${price.toFixed(2)}`;
}

function truncate(text: string | null | undefined, maxLen: number): string {
  if (!text) return "";
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(0, maxLen - 3))}...`;
}

function padRight(text: string, width: number): string {
  if (text.length >= width) return text;
  return text + " ".repeat(width - text.length);
}

function padLeft(text: string, width: number): string {
  if (text.length >= width) return text;
  return " ".repeat(width - text.length) + text;
}

function writeJson(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

function parsePositiveInt(
  raw: string | undefined,
  flagName: string,
  defaultValue: number,
  maxCap?: number
): { value: number; capped: boolean } {
  if (raw === undefined) {
    return { value: defaultValue, capped: false };
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw createCliError(`Invalid ${flagName} value "${raw}". Expected a positive integer.`);
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw createCliError(`Invalid ${flagName} value "${raw}". Must be greater than 0.`);
  }
  if (maxCap !== undefined && parsed > maxCap) {
    return { value: maxCap, capped: true };
  }
  return { value: parsed, capped: false };
}

function parseNonNegativeFloat(
  raw: string | undefined,
  flagName: string,
  defaultValue: number
): number {
  if (raw === undefined) return defaultValue;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw createCliError(`Invalid ${flagName} value "${raw}". Expected a non-negative number.`);
  }
  return parsed;
}

function requireStringFlag(raw: string | undefined, flagName: string): string {
  const value = raw?.trim();
  if (!value) {
    throw createCliError(`Missing required flag ${flagName}.`);
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function extractCostUsd(result: unknown): number {
  if (!isRecord(result)) return 0;

  if (isRecord(result.usage) && typeof result.usage.estimatedCostUsd === "number") {
    return Number.isFinite(result.usage.estimatedCostUsd) ? result.usage.estimatedCostUsd : 0;
  }
  if (
    isRecord(result.research) &&
    isRecord(result.research.usage) &&
    typeof result.research.usage.estimatedCostUsd === "number"
  ) {
    return Number.isFinite(result.research.usage.estimatedCostUsd)
      ? result.research.usage.estimatedCostUsd
      : 0;
  }
  if (typeof result.estimatedCostUsd === "number" && Number.isFinite(result.estimatedCostUsd)) {
    return result.estimatedCostUsd;
  }
  if (typeof result.costUsd === "number" && Number.isFinite(result.costUsd)) {
    return result.costUsd;
  }
  return 0;
}

function extractDraftAction(
  result: unknown,
  dryRun: boolean
): "created" | "updated" | "skipped" | "dry-run" {
  if (isRecord(result)) {
    if (result.action === "created") return "created";
    if (result.action === "updated") return "updated";
    if (result.action === "skipped") return "skipped";
    if (result.action === "dry-run" || result.action === "dry_run") return "dry-run";
    if (result.skipped === true) return "skipped";
    if (result.updated === true) return "updated";
    if (result.created === true) return "created";
    if (result.dryRun === true) return "dry-run";
  }
  return dryRun ? "dry-run" : "created";
}

function extractProductId(result: unknown): number | null {
  if (!isRecord(result)) return null;
  if (typeof result.productId === "number" && Number.isFinite(result.productId)) {
    return result.productId;
  }
  if (isRecord(result.product) && typeof result.product.id === "number") {
    return result.product.id;
  }
  if (typeof result.id === "number" && Number.isFinite(result.id)) {
    return result.id;
  }
  return null;
}

function printGlobalHelp(): void {
  const lines = [
    "TasteMongers / EdgeMongers Ratings DB CLI",
    "",
    "Usage:",
    "  npm run cli -- <command> [flags]",
    "",
    "Commands:",
    "  models              List configured AI models, pricing, and task compatibility",
    "  discover            Discover candidate products for a niche and preview Amazon listings",
    "  draft               Discover, research, and draft multiple products with budget caps",
    "  research            Research a single named product and create/update a draft",
    "  check-ready         Audit products against the publish readiness gate",
    "  publish             Publish a product through the readiness gate",
    "  backfill-listings   Fill missing price, weight/unit, or Amazon ASIN on listings",
    "  spend               Show AI spend totals (Today / 7d / 30d) and recent runs",
    "",
    "Global Flags:",
    "  --json              Output machine-readable JSON to stdout (no decorative text)",
    "  --help, -h          Show help (global or for a specific command)",
    "",
    "Examples:",
    '  npm run cli -- models --task research',
    '  npm run cli -- discover --niche cheese --query "aged alpine cheeses" --json',
    '  npm run cli -- draft --niche knives --query "Japanese gyuto under $150" --max-items 3 --max-cost 0.15 --dry-run',
    '  npm run cli -- check-ready --niche cheese --status draft',
    "  npm run cli -- publish --id 42",
    "  npm run cli -- spend --limit 15",
    "",
    "Run `npm run cli -- <command> --help` for flags on a specific command.",
  ];
  process.stdout.write(`${lines.join("\n")}\n`);
}

function printCommandHelp(command: CommandName): void {
  const helpMap: Record<CommandName, string[]> = {
    models: [
      "Usage: npm run cli -- models [--task discover|research|audit] [--json]",
      "",
      "List configured AI providers, model IDs, token pricing, and task compatibility.",
      "",
      "Flags:",
      "  --task <name>   Task key: discover, research, or audit (default: research)",
      "  --json          Output machine-readable JSON",
      "  --help, -h      Show this help message",
    ],
    discover: [
      'Usage: npm run cli -- discover --niche <slug|id> --query "<text>" [--model <id>] [--json]',
      "",
      "Discover candidate products for a niche with Amazon listing previews and DB duplicate checks.",
      "",
      "Flags:",
      "  --niche <slug|id>   Required. Niche ID, slug (e.g. cheese, knives), or name",
      '  --query "<text>"    Required. Discovery search prompt',
      "  --model <id>        Optional composite model ID (e.g. gemini:gemini-3.5-flash-lite)",
      "  --json              Output machine-readable JSON",
      "  --help, -h          Show this help message",
    ],
    draft: [
      'Usage: npm run cli -- draft --niche <slug|id> --query "<text>" [flags]',
      "",
      "Discover products and sequentially research/create drafts with item and USD spend caps.",
      "",
      "Flags:",
      "  --niche <slug|id>         Required. Niche ID, slug, or name",
      '  --query "<text>"          Required. Discovery search prompt',
      "  --model <id>              Optional model ID for discovery (also default for research)",
      "  --research-model <id>     Optional model ID override for per-product research",
      `  --max-items <n>           Max products to draft (default: ${DEFAULT_DRAFT_ITEMS}, hard cap: ${MAX_DRAFT_ITEMS_CAP})`,
      `  --max-cost <usd>          Stop before next item when spend >= cap (default: ${DEFAULT_MAX_COST_USD})`,
      "  --on-conflict <mode>      skip or update existing DB products (default: skip)",
      "  --no-images               Disable automatic image fetching and upload",
      "  --no-vision               Disable AI vision verification of candidate images",
      "  --dry-run                 Run research preview without writing to the database",
      "  --json                    Output machine-readable JSON",
      "  --help, -h                Show this help message",
    ],
    research: [
      'Usage: npm run cli -- research --niche <slug|id> --name "<product>" [flags]',
      "",
      "Research a single named product and create or update its draft.",
      "",
      "Flags:",
      "  --niche <slug|id>     Required. Niche ID, slug, or name",
      '  --name "<product>"    Required. Exact product name to research',
      "  --model <id>          Optional composite model ID",
      "  --on-conflict <mode>  skip or update existing product (default: skip)",
      "  --no-images           Disable automatic image fetching and upload",
      "  --no-vision           Disable AI vision verification of candidate images",
      "  --dry-run             Preview research result without writing to the database",
      "  --json                Output machine-readable JSON",
      "  --help, -h            Show this help message",
    ],
    "check-ready": [
      "Usage: npm run cli -- check-ready [--niche <slug|id>] [--status draft|published|all] [--json]",
      "",
      "Evaluate products against the publish readiness gate and list blockers/warnings.",
      "",
      "Flags:",
      "  --niche <slug|id>     Optional. Filter to a single niche",
      "  --status <filter>     draft, published, or all (default: draft)",
      "  --json                Output machine-readable JSON",
      "  --help, -h            Show this help message",
    ],
    publish: [
      "Usage: npm run cli -- publish --id <productId> [--force] [--json]",
      "",
      "Publish a product after checking the publish readiness gate. Exits 1 if blocked.",
      "",
      "Flags:",
      "  --id <productId>   Required. Numeric product ID",
      "  --force            Bypass readiness blockers and publish anyway",
      "  --json             Output machine-readable JSON",
      "  --help, -h         Show this help message",
    ],
    "backfill-listings": [
      "Usage: npm run cli -- backfill-listings --niche <slug|id> [--limit 10] [--dry-run] [--json]",
      "",
      "Find products missing price, weight/unit, or Amazon ASIN and fill blank listing fields.",
      "",
      "Flags:",
      "  --niche <slug|id>   Required. Niche ID, slug, or name",
      `  --limit <n>         Max products to inspect (default: ${DEFAULT_BACKFILL_LIMIT}, max: ${MAX_BACKFILL_LIMIT})`,
      "  --dry-run           Preview updates without writing to the database",
      "  --json              Output machine-readable JSON",
      "  --help, -h          Show this help message",
    ],
    spend: [
      "Usage: npm run cli -- spend [--limit 15] [--json]",
      "",
      "Display Today / 7d / 30d AI USD spend, run counts, and recent runs.",
      "",
      "Flags:",
      `  --limit <n>   Number of recent runs to show (default: ${DEFAULT_SPEND_LIMIT}, max: ${MAX_SPEND_LIMIT})`,
      "  --json        Output machine-readable JSON",
      "  --help, -h    Show this help message",
    ],
  };

  process.stdout.write(`${helpMap[command].join("\n")}\n`);
}

async function resolveNiche(nicheArg: string): Promise<Niche> {
  const { getNiches, getNicheById, getNicheBySlug } = await import("../lib/db");
  const trimmed = nicheArg.trim();
  if (!trimmed) {
    throw createCliError("Niche argument cannot be empty.");
  }

  if (/^\d+$/.test(trimmed)) {
    const id = Number.parseInt(trimmed, 10);
    const byId = await getNicheById(id);
    if (byId) return byId;
  }

  const normalizedSlug = trimmed.toLowerCase();
  const bySlug = await getNicheBySlug(normalizedSlug);
  if (bySlug) return bySlug;

  const allNiches = await getNiches();
  const lower = trimmed.toLowerCase();
  const matched = allNiches.find(
    (n) =>
      n.slug.toLowerCase() === lower ||
      n.name.toLowerCase() === lower ||
      (n.display_name && n.display_name.toLowerCase() === lower)
  );
  if (matched) return matched;

  const available =
    allNiches.length > 0
      ? allNiches
          .map((n) => `${n.id}:${n.slug}${n.display_name ? ` (${n.display_name})` : ""}`)
          .join(", ")
      : "(none found in database)";

  throw createCliError(`Niche "${trimmed}" not found. Available niches: ${available}`, {
    nicheArg: trimmed,
    availableNiches: allNiches.map((n) => ({
      id: n.id,
      slug: n.slug,
      name: n.name,
      displayName: n.display_name,
    })),
  });
}

async function handleModels(args: string[], globalJson: boolean): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      task: { type: "string" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    printCommandHelp("models");
    return 0;
  }

  const jsonMode = globalJson || Boolean(values.json);
  const taskArg = (values.task || "research").trim().toLowerCase() as AiTaskKey;
  if (!VALID_TASKS.includes(taskArg)) {
    throw createCliError(
      `Invalid --task "${values.task}". Must be one of: ${VALID_TASKS.join(", ")}.`
    );
  }

  const [{ getAiModelPreferences }, { getResolvedModelsForTask }] = await Promise.all([
    import("../lib/ai-preferences"),
    import("../lib/ai-models"),
  ]);

  const preferences = await getAiModelPreferences();
  const resolved = await getResolvedModelsForTask(taskArg, { preferences });

  if (jsonMode) {
    writeJson({
      ok: true,
      task: resolved.task,
      defaultModelId: resolved.defaultModelId,
      providers: resolved.providers,
      models: resolved.models.map((m) => ({
        id: m.id,
        provider: m.provider,
        name: m.name,
        lab: m.lab,
        available: m.available,
        compatibility: m.taskCompatibility.status,
        rank: m.taskCompatibility.rank,
        note: m.taskCompatibility.note ?? null,
        inputPricePer1M: m.inputPricePer1M,
        outputPricePer1M: m.outputPricePer1M,
        estimatedCostPerItem: m.estimatedCostPerItem,
        pricingSource: m.pricingSource,
        contextWindow: m.contextWindow,
        isCustom: Boolean(m.isCustom),
      })),
    });
    return 0;
  }

  const providerSummary = Object.entries(resolved.providers)
    .map(([k, v]) => `${k}=${v ? "configured" : "missing"}`)
    .join(", ");

  process.stdout.write(`Task:      ${resolved.task}\n`);
  process.stdout.write(`Default:   ${resolved.defaultModelId}\n`);
  process.stdout.write(`Providers: ${providerSummary}\n\n`);

  const header = [
    padRight("MODEL ID", 42),
    padRight("AVAIL", 6),
    padRight("COMPAT", 13),
    padRight("IN/OUT ($/1M)", 16),
    padLeft("EST/ITEM", 10),
    padRight("  CTX", 8),
  ].join(" ");
  process.stdout.write(`${header}\n`);
  process.stdout.write(`${"-".repeat(header.length)}\n`);

  for (const m of resolved.models) {
    const pricing = `$${m.inputPricePer1M.toFixed(2)}/$${m.outputPricePer1M.toFixed(2)}`;
    const row = [
      padRight(truncate(m.id, 42), 42),
      padRight(m.available ? "yes" : "no", 6),
      padRight(m.taskCompatibility.status, 13),
      padRight(pricing, 16),
      padLeft(formatUsd(m.estimatedCostPerItem), 10),
      padRight(`  ${m.contextWindow}`, 8),
    ].join(" ");
    process.stdout.write(`${row}\n`);
  }

  return 0;
}

async function handleDiscover(args: string[], globalJson: boolean): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      niche: { type: "string" },
      query: { type: "string" },
      model: { type: "string" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    printCommandHelp("discover");
    return 0;
  }

  const jsonMode = globalJson || Boolean(values.json);
  const nicheArg = requireStringFlag(values.niche, "--niche");
  const query = requireStringFlag(values.query, "--query");
  const modelId = values.model?.trim() || undefined;

  const niche = await resolveNiche(nicheArg);
  const { discoverForNicheService } = await import("../lib/services/discover");
  const result = await discoverForNicheService({
    nicheId: niche.id,
    query,
    modelId,
  });

  if (jsonMode) {
    writeJson({
      ok: true,
      query,
      ...result,
    });
    return 0;
  }

  const costUsd = extractCostUsd(result);
  process.stdout.write(
    `Discovery for "${niche.slug}" (${niche.display_name || niche.name})\n`
  );
  process.stdout.write(`Query: ${query}\n`);
  process.stdout.write(
    `Model: ${result.modelName || result.modelId} (${result.modelId}) | Est cost: ${formatUsd(costUsd)}\n\n`
  );

  if (!result.suggestions || result.suggestions.length === 0) {
    process.stdout.write("No product suggestions returned.\n");
    return 0;
  }

  const header = [
    padLeft("#", 2),
    padRight("PRODUCT", 38),
    padRight("ASIN", 12),
    padRight("PRICE / SIZE", 22),
    padRight("DB STATUS", 20),
  ].join(" ");
  process.stdout.write(`${header}\n`);
  process.stdout.write(`${"-".repeat(header.length)}\n`);

  result.suggestions.forEach((s, idx) => {
    const asinLabel = s.amazonAsin
      ? s.amazonUrlDirect
        ? s.amazonAsin
        : `${s.amazonAsin}*`
      : "search-only";
    const previewPrice =
      s.listingPreview?.price != null
        ? formatPrice(s.listingPreview.price)
        : s.approximate_price || "-";
    const previewSize =
      s.listingPreview?.weight && s.listingPreview?.unit
        ? `${s.listingPreview.weight} ${s.listingPreview.unit}`
        : s.listingPreview?.weight || "";
    const priceSize = previewSize ? `${previewPrice} / ${previewSize}` : previewPrice;
    const dbStatus = s.alreadyInDb
      ? `IN DB${s.matchedExistingName ? ` (${truncate(s.matchedExistingName, 14)})` : ""}`
      : "NEW";

    const row = [
      padLeft(String(idx + 1), 2),
      padRight(truncate(s.name, 38), 38),
      padRight(truncate(asinLabel, 12), 12),
      padRight(truncate(priceSize, 22), 22),
      padRight(truncate(dbStatus, 20), 20),
    ].join(" ");
    process.stdout.write(`${row}\n`);
  });

  const newCount = result.suggestions.filter((s) => !s.alreadyInDb).length;
  const existingCount = result.suggestions.length - newCount;
  process.stdout.write(
    `\nTotal: ${result.suggestions.length} suggestions (${newCount} new, ${existingCount} already in DB)\n`
  );

  return 0;
}

async function handleDraft(args: string[], globalJson: boolean): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      niche: { type: "string" },
      query: { type: "string" },
      model: { type: "string" },
      "research-model": { type: "string" },
      "max-items": { type: "string" },
      "max-cost": { type: "string" },
      "on-conflict": { type: "string" },
      "no-images": { type: "boolean", default: false },
      "no-vision": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    printCommandHelp("draft");
    return 0;
  }

  const jsonMode = globalJson || Boolean(values.json);
  const nicheArg = requireStringFlag(values.niche, "--niche");
  const query = requireStringFlag(values.query, "--query");

  const { value: maxItems, capped: maxItemsCapped } = parsePositiveInt(
    values["max-items"],
    "--max-items",
    DEFAULT_DRAFT_ITEMS,
    MAX_DRAFT_ITEMS_CAP
  );
  const maxCostUsd = parseNonNegativeFloat(
    values["max-cost"],
    "--max-cost",
    DEFAULT_MAX_COST_USD
  );

  const onConflictRaw = (values["on-conflict"] || "skip").trim().toLowerCase() as OnConflictMode;
  if (!VALID_CONFLICTS.includes(onConflictRaw)) {
    throw createCliError(
      `Invalid --on-conflict "${values["on-conflict"]}". Must be one of: ${VALID_CONFLICTS.join(", ")}.`
    );
  }

  const discoverModelId = values.model?.trim() || undefined;
  const researchModelId = values["research-model"]?.trim() || discoverModelId;
  const autoFetchImages = !values["no-images"];
  const verifyImagesWithVision = !values["no-vision"];
  const dryRun = Boolean(values["dry-run"]);

  const niche = await resolveNiche(nicheArg);
  const { discoverForNicheService, researchAndCreateDraftService } = await import(
    "../lib/services/discover"
  );

  if (!jsonMode) {
    process.stdout.write(
      `Starting draft pipeline for "${niche.slug}" | query: "${query}"${dryRun ? " [DRY RUN]" : ""}\n`
    );
    if (maxItemsCapped) {
      process.stdout.write(
        `Note: --max-items capped at hard limit of ${MAX_DRAFT_ITEMS_CAP}.\n`
      );
    }
    process.stdout.write(
      `Caps: maxItems=${maxItems}, maxCost=${formatUsd(maxCostUsd)}, onConflict=${onConflictRaw}, images=${autoFetchImages}, vision=${verifyImagesWithVision}\n\n`
    );
  }

  const discovery = await discoverForNicheService({
    nicheId: niche.id,
    query,
    modelId: discoverModelId,
  });

  const discoveryCostUsd = extractCostUsd(discovery);
  let spentUsd = discoveryCostUsd;

  const skippedExisting =
    onConflictRaw === "skip"
      ? discovery.suggestions.filter((s) => s.alreadyInDb)
      : [];
  const eligible =
    onConflictRaw === "skip"
      ? discovery.suggestions.filter((s) => !s.alreadyInDb)
      : discovery.suggestions;

  const selected = eligible.slice(0, maxItems);
  const trimmedByMaxItems = Math.max(0, eligible.length - selected.length);

  interface DraftItemReport {
    productName: string;
    action: "created" | "updated" | "skipped" | "dry-run" | "failed";
    productId: number | null;
    costUsd: number;
    reason?: string;
    error?: string;
  }

  const items: DraftItemReport[] = [];
  for (const s of skippedExisting) {
    items.push({
      productName: s.name,
      action: "skipped",
      productId: null,
      costUsd: 0,
      reason: s.matchedExistingName
        ? `already in DB (matched "${s.matchedExistingName}")`
        : "already in DB",
    });
  }

  let created = 0;
  let updated = 0;
  let skipped = skippedExisting.length;
  let failed = 0;
  let attempted = 0;
  let stoppedByBudget = false;
  let stoppedCount = 0;

  for (let i = 0; i < selected.length; i++) {
    const suggestion = selected[i];

    if (spentUsd >= maxCostUsd) {
      stoppedByBudget = true;
      stoppedCount = selected.length - i;
      for (let j = i; j < selected.length; j++) {
        items.push({
          productName: selected[j].name,
          action: "skipped",
          productId: null,
          costUsd: 0,
          reason: `budget cap reached (${formatUsd(spentUsd)} >= ${formatUsd(maxCostUsd)})`,
        });
        skipped++;
      }
      if (!jsonMode) {
        process.stdout.write(
          `[BUDGET STOP] Spend ${formatUsd(spentUsd)} reached cap ${formatUsd(maxCostUsd)}. Skipping remaining ${stoppedCount} item(s).\n`
        );
      }
      break;
    }

    attempted++;
    if (!jsonMode) {
      process.stdout.write(
        `[${i + 1}/${selected.length}] Researching "${suggestion.name}"...\n`
      );
    }

    try {
      const res = await researchAndCreateDraftService({
        nicheId: niche.id,
        productName: suggestion.name,
        modelId: researchModelId,
        autoFetchImages,
        verifyImagesWithVision,
        amazonTitle: suggestion.amazonTitle ?? undefined,
        amazonSnippet: suggestion.amazonSnippet ?? undefined,
        amazonUrl: suggestion.amazonUrl ?? undefined,
        amazonAsin: suggestion.amazonAsin ?? undefined,
        amazonUrlDirect: suggestion.amazonUrlDirect ?? undefined,
        approximatePrice: suggestion.approximate_price ?? undefined,
        amazonImages: suggestion.amazonImages ?? undefined,
        origin: suggestion.origin ?? undefined,
        onConflict: onConflictRaw,
        dryRun,
      });

      const itemCostUsd = extractCostUsd(res);
      spentUsd += itemCostUsd;
      const action = extractDraftAction(res, dryRun);
      const productId = extractProductId(res);

      if (action === "created") created++;
      else if (action === "updated") updated++;
      else if (action === "skipped") skipped++;

      items.push({
        productName: suggestion.name,
        action,
        productId,
        costUsd: itemCostUsd,
      });

      if (!jsonMode) {
        const idTag = productId ? ` (id=${productId})` : "";
        process.stdout.write(
          `    -> ${action.toUpperCase()}${idTag} | cost ${formatUsd(itemCostUsd)} | cumulative ${formatUsd(spentUsd)}\n`
        );
      }
    } catch (err) {
      failed++;
      const message = err instanceof Error ? err.message : String(err);
      items.push({
        productName: suggestion.name,
        action: "failed",
        productId: null,
        costUsd: 0,
        error: message,
      });
      if (!jsonMode) {
        process.stdout.write(`    -> FAILED: ${message}\n`);
      }
    }
  }

  const budgetRemainingUsd = Math.max(0, Math.round((maxCostUsd - spentUsd) * 1_000_000) / 1_000_000);
  const totalCostUsd = Math.round(spentUsd * 1_000_000) / 1_000_000;
  const allAttemptedFailed = attempted > 0 && failed === attempted;

  const summaryPayload = {
    ok: !allAttemptedFailed,
    dryRun,
    niche: { id: niche.id, slug: niche.slug, name: niche.name },
    query,
    discoveryModelId: discovery.modelId,
    researchModelId: researchModelId ?? null,
    caps: {
      maxItems,
      maxCostUsd,
      onConflict: onConflictRaw,
      autoFetchImages,
      verifyImagesWithVision,
    },
    counts: {
      discovered: discovery.suggestions.length,
      selected: selected.length,
      trimmedByMaxItems,
      created,
      updated,
      skipped,
      failed,
      stoppedByBudgetCount: stoppedCount,
    },
    stoppedByBudget,
    discoveryCostUsd,
    totalCostUsd,
    budgetRemainingUsd,
    items,
  };

  if (jsonMode) {
    writeJson(summaryPayload);
    return allAttemptedFailed ? 1 : 0;
  }

  process.stdout.write("\nSummary:\n");
  process.stdout.write(
    `  Discovered: ${discovery.suggestions.length} | Selected: ${selected.length}${
      trimmedByMaxItems > 0 ? ` (${trimmedByMaxItems} trimmed by --max-items)` : ""
    }\n`
  );
  process.stdout.write(
    `  Created: ${created} | Updated: ${updated} | Skipped: ${skipped} | Failed: ${failed}\n`
  );
  process.stdout.write(
    `  Total Cost: ${formatUsd(totalCostUsd)} (discovery ${formatUsd(discoveryCostUsd)}) | Budget Remaining: ${formatUsd(budgetRemainingUsd)}${
      stoppedByBudget ? " [STOPPED AT CAP]" : ""
    }\n`
  );

  return allAttemptedFailed ? 1 : 0;
}

async function handleResearch(args: string[], globalJson: boolean): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      niche: { type: "string" },
      name: { type: "string" },
      model: { type: "string" },
      "on-conflict": { type: "string" },
      "no-images": { type: "boolean", default: false },
      "no-vision": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    printCommandHelp("research");
    return 0;
  }

  const jsonMode = globalJson || Boolean(values.json);
  const nicheArg = requireStringFlag(values.niche, "--niche");
  const productName = requireStringFlag(values.name, "--name");
  const modelId = values.model?.trim() || undefined;
  const onConflictRaw = (values["on-conflict"] || "skip").trim().toLowerCase() as OnConflictMode;
  if (!VALID_CONFLICTS.includes(onConflictRaw)) {
    throw createCliError(
      `Invalid --on-conflict "${values["on-conflict"]}". Must be one of: ${VALID_CONFLICTS.join(", ")}.`
    );
  }

  const autoFetchImages = !values["no-images"];
  const verifyImagesWithVision = !values["no-vision"];
  const dryRun = Boolean(values["dry-run"]);

  const niche = await resolveNiche(nicheArg);
  const { researchAndCreateDraftService } = await import("../lib/services/discover");

  const result = await researchAndCreateDraftService({
    nicheId: niche.id,
    productName,
    modelId,
    autoFetchImages,
    verifyImagesWithVision,
    onConflict: onConflictRaw,
    dryRun,
  });

  const action = extractDraftAction(result, dryRun);
  const productId = extractProductId(result);
  const costUsd = extractCostUsd(result);

  if (jsonMode) {
    writeJson({
      ok: true,
      dryRun,
      action,
      productId,
      costUsd,
      niche: { id: niche.id, slug: niche.slug, name: niche.name },
      result,
    });
    return 0;
  }

  process.stdout.write(
    `Product: ${productName} (niche: ${niche.slug})${dryRun ? " [DRY RUN]" : ""}\n`
  );
  process.stdout.write(
    `Action:  ${action.toUpperCase()}${productId ? ` (id=${productId})` : ""}\n`
  );
  process.stdout.write(`Cost:    ${formatUsd(costUsd)}\n`);

  if (isRecord(result) && isRecord(result.readiness)) {
    const ready = Boolean(result.readiness.ready);
    const score = typeof result.readiness.score === "number" ? result.readiness.score : null;
    process.stdout.write(
      `Ready:   ${ready ? "YES" : "NO"}${score !== null ? ` (${score}/100)` : ""}\n`
    );
  }

  return 0;
}

async function handleCheckReady(args: string[], globalJson: boolean): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      niche: { type: "string" },
      status: { type: "string" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    printCommandHelp("check-ready");
    return 0;
  }

  const jsonMode = globalJson || Boolean(values.json);
  const statusFilter = (values.status || "draft").trim().toLowerCase() as ProductStatusFilter;
  if (!VALID_STATUSES.includes(statusFilter)) {
    throw createCliError(
      `Invalid --status "${values.status}". Must be one of: ${VALID_STATUSES.join(", ")}.`
    );
  }

  const niche = values.niche ? await resolveNiche(values.niche) : null;
  const [{ sql }, { checkProductPublishReadiness }] = await Promise.all([
    import("../lib/db"),
    import("../lib/services/products"),
  ]);

  interface ProductRow {
    id: number;
    niche_slug: string;
  }

  let rows: ProductRow[];
  if (niche && statusFilter !== "all") {
    rows = (await sql`
      SELECT p.id, n.slug AS niche_slug
      FROM products p
      JOIN niches n ON n.id = p.niche_id
      WHERE p.niche_id = ${niche.id} AND p.status = ${statusFilter}
      ORDER BY p.id ASC
    `) as ProductRow[];
  } else if (niche) {
    rows = (await sql`
      SELECT p.id, n.slug AS niche_slug
      FROM products p
      JOIN niches n ON n.id = p.niche_id
      WHERE p.niche_id = ${niche.id}
      ORDER BY p.id ASC
    `) as ProductRow[];
  } else if (statusFilter !== "all") {
    rows = (await sql`
      SELECT p.id, n.slug AS niche_slug
      FROM products p
      JOIN niches n ON n.id = p.niche_id
      WHERE p.status = ${statusFilter}
      ORDER BY p.id ASC
    `) as ProductRow[];
  } else {
    rows = (await sql`
      SELECT p.id, n.slug AS niche_slug
      FROM products p
      JOIN niches n ON n.id = p.niche_id
      ORDER BY p.id ASC
    `) as ProductRow[];
  }

  interface CheckedProduct {
    productId: number;
    nicheSlug: string;
    name: string;
    status: string;
    ready: boolean;
    score: number;
    missing: string[];
    warnings: string[];
  }

  const checked: CheckedProduct[] = [];
  const batchSize = 5;
  for (let i = 0; i < rows.length; i += batchSize) {
    const chunk = rows.slice(i, i + batchSize);
    const results = await Promise.all(
      chunk.map(async (row) => {
        const res = await checkProductPublishReadiness(row.id);
        if (!res) return null;
        return {
          productId: res.productId,
          nicheSlug: row.niche_slug,
          name: res.name,
          status: res.status,
          ready: res.readiness.ready,
          score: res.readiness.score,
          missing: res.readiness.missing,
          warnings: res.readiness.warnings,
        };
      })
    );
    for (const item of results) {
      if (item) checked.push(item);
    }
  }

  const readyCount = checked.filter((p) => p.ready).length;
  const blockedCount = checked.length - readyCount;

  if (jsonMode) {
    writeJson({
      ok: true,
      filter: {
        niche: niche ? { id: niche.id, slug: niche.slug } : null,
        status: statusFilter,
      },
      summary: {
        total: checked.length,
        ready: readyCount,
        blocked: blockedCount,
      },
      products: checked,
    });
    return 0;
  }

  process.stdout.write(
    `Publish Readiness Audit | niche: ${niche ? niche.slug : "all"} | status: ${statusFilter}\n`
  );
  process.stdout.write(
    `Summary: ${checked.length} checked | ${readyCount} READY | ${blockedCount} BLOCKED\n\n`
  );

  if (checked.length === 0) {
    process.stdout.write("No products matched the filter.\n");
    return 0;
  }

  for (const p of checked) {
    const badge = p.ready ? "[READY]  " : "[BLOCKED]";
    process.stdout.write(
      `${badge} #${p.productId} (${p.nicheSlug}, ${p.status}, ${p.score}/100) ${p.name}\n`
    );
    if (p.missing.length > 0) {
      process.stdout.write(`    Missing:  ${p.missing.join("; ")}\n`);
    }
    if (p.warnings.length > 0) {
      process.stdout.write(`    Warnings: ${p.warnings.join("; ")}\n`);
    }
  }

  return 0;
}

async function handlePublish(args: string[], globalJson: boolean): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      id: { type: "string" },
      force: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    printCommandHelp("publish");
    return 0;
  }

  const jsonMode = globalJson || Boolean(values.json);
  const idRaw = requireStringFlag(values.id, "--id");
  const { value: productId } = parsePositiveInt(idRaw, "--id", 0);
  const force = Boolean(values.force);

  const { publishProductWithGate } = await import("../lib/services/products");
  const result = await publishProductWithGate(productId, { force });

  if (!result.ok) {
    if (result.notFound) {
      if (jsonMode) {
        writeJson({
          ok: false,
          productId,
          forced: force,
          notFound: true,
          error: "Product not found",
          readiness: null,
        });
        return 1;
      }
      process.stderr.write(`Error: Product #${productId} was not found.\n`);
      return 1;
    }

    if (jsonMode) {
      writeJson({
        ok: false,
        productId,
        forced: force,
        notFound: false,
        error: result.error || "Publish blocked",
        readiness: result.readiness ?? null,
      });
      return 1;
    }

    process.stderr.write(
      `Publish blocked for product #${productId}: ${result.error || "Readiness gate failed"}\n`
    );
    if (result.readiness) {
      process.stderr.write(`  Score:    ${result.readiness.score}/100\n`);
      if (result.readiness.missing.length > 0) {
        process.stderr.write(`  Missing:  ${result.readiness.missing.join("; ")}\n`);
      }
      if (result.readiness.warnings.length > 0) {
        process.stderr.write(`  Warnings: ${result.readiness.warnings.join("; ")}\n`);
      }
    }
    process.stderr.write("  Hint: Fix the missing items above or re-run with --force.\n");
    return 1;
  }

  if (jsonMode) {
    writeJson({
      ok: true,
      productId: result.productId ?? productId,
      forced: force,
      readiness: result.readiness ?? null,
    });
    return 0;
  }

  process.stdout.write(
    `Published product #${result.productId ?? productId}${force ? " (forced)" : ""}.\n`
  );
  if (result.readiness) {
    process.stdout.write(`  Score: ${result.readiness.score}/100\n`);
    if (result.readiness.warnings.length > 0) {
      process.stdout.write(`  Warnings: ${result.readiness.warnings.join("; ")}\n`);
    }
  }

  return 0;
}

async function handleBackfillListings(args: string[], globalJson: boolean): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      niche: { type: "string" },
      limit: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    printCommandHelp("backfill-listings");
    return 0;
  }

  const jsonMode = globalJson || Boolean(values.json);
  const nicheArg = requireStringFlag(values.niche, "--niche");
  const { value: limit } = parsePositiveInt(
    values.limit,
    "--limit",
    DEFAULT_BACKFILL_LIMIT,
    MAX_BACKFILL_LIMIT
  );
  const dryRun = Boolean(values["dry-run"]);

  const niche = await resolveNiche(nicheArg);
  const [{ sql, getAffiliateNetworks }, { backfillListingService }, { buildAmazonAffiliateUrl }] =
    await Promise.all([
      import("../lib/db"),
      import("../lib/services/discover"),
      import("../lib/amazon"),
    ]);

  const networks = await getAffiliateNetworks();
  const amazonNetwork =
    networks.find((n) => (n.api_type || "").toLowerCase() === "paapi") ||
    networks.find((n) => n.name.toLowerCase().includes("amazon")) ||
    null;

  interface CandidateRow {
    product_id: number;
    product_name: string;
    listing_id: number | null;
    network_id: number | null;
    external_id: string | null;
    affiliate_url: string | null;
    current_price: string | number | null;
    weight: string | null;
    unit: string | null;
  }

  // Pick up to `limit` distinct products missing a listing or missing price, weight/unit, or ASIN.
  const candidates = (await sql`
    SELECT DISTINCT ON (p.id)
      p.id AS product_id,
      p.name AS product_name,
      pl.id AS listing_id,
      pl.network_id,
      pl.external_id,
      pl.affiliate_url,
      pl.current_price,
      pl.weight,
      pl.unit
    FROM products p
    LEFT JOIN product_listings pl ON pl.product_id = p.id
    WHERE p.niche_id = ${niche.id}
      AND (
        pl.id IS NULL
        OR pl.current_price IS NULL
        OR pl.current_price <= 0
        OR pl.weight IS NULL
        OR TRIM(pl.weight) = ''
        OR pl.unit IS NULL
        OR TRIM(pl.unit) = ''
        OR pl.external_id IS NULL
        OR TRIM(pl.external_id) = ''
      )
    ORDER BY p.id ASC, (CASE WHEN pl.network_id = ${amazonNetwork?.id ?? -1} THEN 0 ELSE 1 END), pl.id ASC
    LIMIT ${limit}
  `) as CandidateRow[];

  interface BackfillItemReport {
    productId: number;
    productName: string;
    listingId: number | null;
    action: "updated" | "inserted" | "would-update" | "would-insert" | "unchanged" | "skipped" | "failed";
    filledFields: string[];
    confidence?: string;
    sourceNote?: string | null;
    error?: string;
  }

  const items: BackfillItemReport[] = [];
  let updatedCount = 0;
  let insertedCount = 0;
  let unchangedCount = 0;
  let failedCount = 0;

  if (!jsonMode) {
    process.stdout.write(
      `Backfilling listings for "${niche.slug}" | candidates: ${candidates.length}${dryRun ? " [DRY RUN]" : ""}\n\n`
    );
  }

  for (const row of candidates) {
    try {
      const lookup = await backfillListingService({
        productName: row.product_name,
        nicheSlug: niche.slug,
      });

      const foundPrice =
        typeof lookup.price === "number" && Number.isFinite(lookup.price) && lookup.price > 0
          ? lookup.price
          : null;
      const foundWeight = lookup.weight?.trim() || null;
      const foundUnit = lookup.unit?.trim() || null;
      const foundAsin = lookup.asin?.trim() || null;
      const foundAffiliateUrl =
        lookup.affiliateUrl?.trim() ||
        (lookup.direct && foundAsin ? buildAmazonAffiliateUrl(foundAsin) : null);

      if (row.listing_id !== null) {
        const existingPrice =
          row.current_price !== null && Number(row.current_price) > 0
            ? Number(row.current_price)
            : null;
        const existingWeight = row.weight?.trim() || null;
        const existingUnit = row.unit?.trim() || null;
        const existingAsin = row.external_id?.trim() || null;
        const existingUrl = row.affiliate_url?.trim() || null;

        const nextPrice = existingPrice ?? foundPrice;
        const nextWeight = existingWeight ?? foundWeight;
        const nextUnit = existingUnit ?? foundUnit;
        const nextAsin = existingAsin ?? foundAsin;
        const nextUrl = existingUrl ?? foundAffiliateUrl;

        const filledFields: string[] = [];
        if (existingPrice === null && nextPrice !== null) filledFields.push(`price=${formatPrice(nextPrice)}`);
        if (!existingWeight && nextWeight) filledFields.push(`weight=${nextWeight}`);
        if (!existingUnit && nextUnit) filledFields.push(`unit=${nextUnit}`);
        if (!existingAsin && nextAsin) filledFields.push(`asin=${nextAsin}`);
        if (!existingUrl && nextUrl) filledFields.push("affiliate_url");

        if (filledFields.length === 0) {
          unchangedCount++;
          items.push({
            productId: row.product_id,
            productName: row.product_name,
            listingId: row.listing_id,
            action: "unchanged",
            filledFields: [],
            confidence: lookup.confidence,
            sourceNote: lookup.source_note ?? null,
          });
          if (!jsonMode) {
            process.stdout.write(`  [UNCHANGED] #${row.product_id} ${row.product_name}\n`);
          }
          continue;
        }

        const priceChanged = existingPrice === null && nextPrice !== null;
        if (!dryRun) {
          await sql`
            UPDATE product_listings
            SET
              external_id = ${nextAsin},
              affiliate_url = ${nextUrl},
              current_price = ${nextPrice},
              price_updated_at = CASE WHEN ${priceChanged} THEN NOW() ELSE price_updated_at END,
              weight = ${nextWeight},
              unit = ${nextUnit},
              updated_at = NOW()
            WHERE id = ${row.listing_id}
          `;
        }

        updatedCount++;
        const action = dryRun ? "would-update" : "updated";
        items.push({
          productId: row.product_id,
          productName: row.product_name,
          listingId: row.listing_id,
          action,
          filledFields,
          confidence: lookup.confidence,
          sourceNote: lookup.source_note ?? null,
        });
        if (!jsonMode) {
          process.stdout.write(
            `  [${action.toUpperCase()}] #${row.product_id} ${row.product_name}: ${filledFields.join(", ")}\n`
          );
        }
      } else if (lookup.direct && foundAsin) {
        if (!amazonNetwork) {
          unchangedCount++;
          items.push({
            productId: row.product_id,
            productName: row.product_name,
            listingId: null,
            action: "skipped",
            filledFields: [],
            error: "No Amazon affiliate network configured in affiliate_networks",
          });
          if (!jsonMode) {
            process.stdout.write(
              `  [SKIPPED]   #${row.product_id} ${row.product_name}: no Amazon network in DB\n`
            );
          }
          continue;
        }

        const affiliateUrl = foundAffiliateUrl || buildAmazonAffiliateUrl(foundAsin);
        const filledFields = [`asin=${foundAsin}`];
        if (foundPrice !== null) filledFields.push(`price=${formatPrice(foundPrice)}`);
        if (foundWeight) filledFields.push(`weight=${foundWeight}`);
        if (foundUnit) filledFields.push(`unit=${foundUnit}`);

        let newListingId: number | null = null;
        if (!dryRun) {
          const inserted = (await sql`
            INSERT INTO product_listings (
              product_id,
              network_id,
              external_id,
              affiliate_url,
              current_price,
              price_updated_at,
              weight,
              unit
            )
            VALUES (
              ${row.product_id},
              ${amazonNetwork.id},
              ${foundAsin},
              ${affiliateUrl},
              ${foundPrice},
              ${foundPrice !== null ? new Date() : null},
              ${foundWeight},
              ${foundUnit}
            )
            RETURNING id
          `) as Array<{ id: number }>;
          newListingId = inserted[0]?.id ?? null;
        }

        insertedCount++;
        const action = dryRun ? "would-insert" : "inserted";
        items.push({
          productId: row.product_id,
          productName: row.product_name,
          listingId: newListingId,
          action,
          filledFields,
          confidence: lookup.confidence,
          sourceNote: lookup.source_note ?? null,
        });
        if (!jsonMode) {
          process.stdout.write(
            `  [${action.toUpperCase()}] #${row.product_id} ${row.product_name}: ${filledFields.join(", ")}\n`
          );
        }
      } else {
        unchangedCount++;
        items.push({
          productId: row.product_id,
          productName: row.product_name,
          listingId: null,
          action: "skipped",
          filledFields: [],
          confidence: lookup.confidence,
          sourceNote: lookup.source_note ?? "No existing listing and no direct Amazon ASIN found",
        });
        if (!jsonMode) {
          process.stdout.write(
            `  [SKIPPED]   #${row.product_id} ${row.product_name}: no direct Amazon ASIN found\n`
          );
        }
      }
    } catch (err) {
      failedCount++;
      const message = err instanceof Error ? err.message : String(err);
      items.push({
        productId: row.product_id,
        productName: row.product_name,
        listingId: row.listing_id,
        action: "failed",
        filledFields: [],
        error: message,
      });
      if (!jsonMode) {
        process.stdout.write(`  [FAILED]    #${row.product_id} ${row.product_name}: ${message}\n`);
      }
    }
  }

  if (jsonMode) {
    writeJson({
      ok: failedCount === 0 || failedCount < candidates.length,
      dryRun,
      niche: { id: niche.id, slug: niche.slug },
      counts: {
        checked: candidates.length,
        updated: updatedCount,
        inserted: insertedCount,
        unchanged: unchangedCount,
        failed: failedCount,
      },
      items,
    });
    return candidates.length > 0 && failedCount === candidates.length ? 1 : 0;
  }

  process.stdout.write(
    `\nSummary: checked=${candidates.length}, updated=${updatedCount}, inserted=${insertedCount}, unchanged/skipped=${unchangedCount}, failed=${failedCount}\n`
  );
  return candidates.length > 0 && failedCount === candidates.length ? 1 : 0;
}

async function handleSpend(args: string[], globalJson: boolean): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      limit: { type: "string" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    printCommandHelp("spend");
    return 0;
  }

  const jsonMode = globalJson || Boolean(values.json);
  const { value: limit } = parsePositiveInt(
    values.limit,
    "--limit",
    DEFAULT_SPEND_LIMIT,
    MAX_SPEND_LIMIT
  );

  const { getAiSpendSummary } = await import("../lib/ai-runs");
  const summary = await getAiSpendSummary(limit);

  if (jsonMode) {
    writeJson({
      ok: true,
      ...summary,
    });
    return 0;
  }

  process.stdout.write("AI Spend Summary\n");
  process.stdout.write(`  Today:        ${formatUsd(summary.todayUsd)}\n`);
  process.stdout.write(`  Last 7 days:  ${formatUsd(summary.last7dUsd)}\n`);
  process.stdout.write(`  Last 30 days: ${formatUsd(summary.last30dUsd)}\n`);
  process.stdout.write(
    `  Runs (30d):   ${summary.totalRuns30d} total (${summary.failedRuns30d} failed)\n\n`
  );

  if (summary.recentRuns.length === 0) {
    process.stdout.write("No recent AI runs recorded.\n");
    return 0;
  }

  const header = [
    padRight("TIMESTAMP (UTC)", 20),
    padRight("TASK", 10),
    padRight("MODEL", 32),
    padRight("PRODUCT", 24),
    padLeft("TOKENS", 13),
    padLeft("COST", 10),
    padRight("  STATUS", 9),
  ].join(" ");
  process.stdout.write(`${header}\n`);
  process.stdout.write(`${"-".repeat(header.length)}\n`);

  for (const run of summary.recentRuns) {
    const ts = run.created_at.replace("T", " ").slice(0, 19);
    const tokens = `${run.input_tokens}/${run.output_tokens}`;
    const row = [
      padRight(ts, 20),
      padRight(truncate(run.task, 10), 10),
      padRight(truncate(run.model_id, 32), 32),
      padRight(truncate(run.product_name || "-", 24), 24),
      padLeft(tokens, 13),
      padLeft(formatUsd(run.estimated_cost_usd), 10),
      padRight(`  ${run.status}`, 9),
    ].join(" ");
    process.stdout.write(`${row}\n`);
  }

  return 0;
}

const COMMANDS: Record<CommandName, (args: string[], globalJson: boolean) => Promise<number>> = {
  models: handleModels,
  discover: handleDiscover,
  draft: handleDraft,
  research: handleResearch,
  "check-ready": handleCheckReady,
  publish: handlePublish,
  "backfill-listings": handleBackfillListings,
  spend: handleSpend,
};

function isCommandName(value: string): value is CommandName {
  return value in COMMANDS;
}

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);
  let globalJson = false;
  const remaining: string[] = [];

  // Allow global --json before the subcommand as well as after it.
  let foundCommand = false;
  for (const arg of rawArgs) {
    if (!foundCommand && arg === "--json") {
      globalJson = true;
      continue;
    }
    if (!foundCommand && !arg.startsWith("-")) {
      foundCommand = true;
    }
    remaining.push(arg);
  }

  const effectiveJson = globalJson || rawArgs.includes("--json");

  if (
    remaining.length === 0 ||
    remaining[0] === "--help" ||
    remaining[0] === "-h"
  ) {
    printGlobalHelp();
    process.exit(0);
  }

  if (remaining[0] === "help") {
    const target = remaining[1];
    if (target && isCommandName(target)) {
      printCommandHelp(target);
      process.exit(0);
    }
    printGlobalHelp();
    process.exit(0);
  }

  const command = remaining[0];
  const subArgs = remaining.slice(1);

  if (!isCommandName(command)) {
    const message = `Unknown command "${command}". Available commands: ${Object.keys(COMMANDS).join(", ")}.`;
    if (effectiveJson) {
      writeJson({ ok: false, error: message });
    } else {
      process.stderr.write(`Error: ${message}\n\n`);
      printGlobalHelp();
    }
    process.exit(1);
  }

  // In --json mode, redirect any stray console.log from libraries to stderr so stdout stays pure JSON.
  const originalConsoleLog = console.log;
  if (effectiveJson) {
    console.log = (...logArgs: unknown[]) => {
      console.error(...logArgs);
    };
  }

  try {
    const exitCode = await COMMANDS[command](subArgs, globalJson);
    console.log = originalConsoleLog;
    process.exit(exitCode);
  } catch (err) {
    console.log = originalConsoleLog;
    const cliErr = err as CliError;
    const message = cliErr instanceof Error ? cliErr.message : String(err);
    const exitCode = typeof cliErr?.exitCode === "number" ? cliErr.exitCode : 1;

    if (effectiveJson) {
      writeJson({
        ok: false,
        error: message,
        ...(cliErr?.details ? { details: cliErr.details } : {}),
      });
    } else {
      process.stderr.write(`Error: ${message}\n`);
    }
    process.exit(exitCode);
  }
}

main();
