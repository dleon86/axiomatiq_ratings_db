import { sql, getRubricsForNiche, getTrustedSourcesForNiche } from "../db";
import {
  discoverProductsForNiche,
  type DiscoverySuggestion,
} from "../anthropic";
import { findCuratedModel, getDefaultModelForTask } from "../ai-models";
import type { AiCompletionUsage } from "../ai-provider";
import { logAiRun } from "../ai-runs";
import {
  searchAmazon,
  searchProduct,
  type TavilyImageCandidate,
} from "../tavily";
import { buildAmazonSearchUrl } from "../amazon";
import {
  mergeListingEstimates,
  parseListingFromText,
  type ListingEstimate,
} from "../listing-parser";
import {
  researchAndRateProduct,
  type ResearchOptions,
  type ResearchResult,
} from "../research";
import {
  slugifyProductName,
  validatePublishReadiness,
  type PublishReadinessResult,
} from "../validation";
import {
  createOrUpsertProduct,
  findProductByNicheAndSlug,
  type CreateProductInput,
  type ProductConflictStrategy,
} from "./products";

const GENERIC_CERT_TOKENS = new Set(["aoc", "aop", "dop", "igp", "pdo", "pgi"]);

export class NicheNotFoundError extends Error {
  public readonly nicheId: number;

  constructor(nicheId: number) {
    super(`Niche not found (id=${nicheId})`);
    this.name = "NicheNotFoundError";
    this.nicheId = nicheId;
  }
}

export interface DiscoverNicheSummary {
  id: number;
  name: string;
  slug: string;
  display_name: string | null;
}

export interface EnrichedDiscoverySuggestion extends DiscoverySuggestion {
  amazonUrl: string;
  amazonAsin: string | null;
  amazonUrlDirect: boolean;
  amazonTitle: string | null;
  amazonSnippet: string | null;
  amazonImages: TavilyImageCandidate[];
  listingPreview: ListingEstimate;
  alreadyInDb: boolean;
  matchedExistingName: string | null;
}

export interface DiscoverForNicheParams {
  nicheId: number;
  query: string;
  modelId?: string;
}

export interface DiscoverForNicheResult {
  niche: DiscoverNicheSummary;
  suggestions: EnrichedDiscoverySuggestion[];
  modelId: string;
  modelName: string;
  usage: AiCompletionUsage;
}

export interface ResearchAndCreateDraftParams {
  nicheId: number;
  productName: string;
  modelId?: string;
  autoFetchImages?: boolean;
  verifyImagesWithVision?: boolean;
  amazonTitle?: string;
  amazonSnippet?: string;
  amazonUrl?: string;
  amazonAsin?: string | null;
  amazonUrlDirect?: boolean;
  approximatePrice?: string;
  amazonImages?: TavilyImageCandidate[];
  origin?: string;
  onConflict?: ProductConflictStrategy;
  dryRun?: boolean;
}

export interface ResearchDraftSkippedResult {
  action: "skipped";
  productId: number;
  slug: string;
  skippedBeforeAi: true;
}

export interface ResearchDraftDryRunResult {
  action: "dry-run";
  productName: string;
  slug: string;
  readiness: PublishReadinessResult;
  imageCount: number;
  listingEstimate: ListingEstimate;
  sourceCount: number;
  usage?: AiCompletionUsage;
  research: ResearchResult;
}

export interface ResearchDraftSavedResult {
  action: "created" | "updated" | "skipped";
  productId: number;
  productName: string;
  slug: string;
  skippedBeforeAi: false;
  readiness: PublishReadinessResult;
  imageCount: number;
  listingEstimate: ListingEstimate;
  sourceCount: number;
  usage?: AiCompletionUsage;
  research: ResearchResult;
}

export type ResearchAndCreateDraftResult =
  | ResearchDraftSkippedResult
  | ResearchDraftDryRunResult
  | ResearchDraftSavedResult;

export interface BackfillListingParams {
  productName: string;
  nicheSlug?: string;
}

export interface BackfillListingResult {
  asin: string | null;
  affiliateUrl: string | null;
  searchUrl: string;
  direct: boolean;
  price: number | null;
  weight: string | null;
  unit: string | null;
  pack_info?: string;
  confidence: "high" | "medium" | "low";
  source_note?: string;
}

function normalizeProductNameForMatch(name: string): { full: string; tokens: string[] } {
  const cleaned = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  const tokens = cleaned
    .split(/\s+/)
    .filter((t) => t.length > 0 && !GENERIC_CERT_TOKENS.has(t));

  return { full: tokens.join(" "), tokens };
}

export function findExistingProductMatch(
  suggestionName: string,
  existingNames: string[]
): string | null {
  const cand = normalizeProductNameForMatch(suggestionName);
  if (!cand.full) return null;

  for (const existing of existingNames) {
    const ex = normalizeProductNameForMatch(existing);
    if (!ex.full) continue;

    // 1. Exact normalized name match (ignoring accents, punctuation, AOC/AOP/DOP)
    if (cand.full === ex.full) {
      return existing;
    }

    // 2. High symmetric token overlap ONLY when both names are multi-word
    //    (prevents single-word "Gouda" from matching "Beemster XO Smoked Gouda")
    if (cand.tokens.length >= 2 && ex.tokens.length >= 2) {
      const candSet = new Set(cand.tokens);
      const exSet = new Set(ex.tokens);
      let intersection = 0;
      for (const t of candSet) {
        if (exSet.has(t)) intersection++;
      }
      const union = new Set([...candSet, ...exSet]).size;
      const jaccard = union > 0 ? intersection / union : 0;
      if (jaccard >= 0.8) {
        return existing;
      }
    }
  }

  return null;
}

function inferModelAndProvider(
  modelId: string | undefined,
  task: "discover" | "research"
): { modelId: string; provider: string } {
  if (modelId && modelId.trim()) {
    const trimmed = modelId.trim();
    const curated = findCuratedModel(trimmed);
    if (curated) {
      return { modelId: curated.id, provider: curated.provider };
    }
    if (trimmed.startsWith("gemini:")) {
      return { modelId: trimmed, provider: "gemini" };
    }
    if (trimmed.startsWith("anthropic:")) {
      return { modelId: trimmed, provider: "anthropic" };
    }
    if (trimmed.startsWith("openrouter:")) {
      return { modelId: trimmed, provider: "openrouter" };
    }
    return { modelId: trimmed, provider: "unknown" };
  }

  const fallback = getDefaultModelForTask(task);
  return { modelId: fallback.id, provider: fallback.provider };
}

export async function discoverForNicheService(
  params: DiscoverForNicheParams
): Promise<DiscoverForNicheResult> {
  const query = typeof params.query === "string" ? params.query.trim() : "";
  const nicheId = Number(params.nicheId);
  const modelId =
    typeof params.modelId === "string" && params.modelId.trim() ? params.modelId.trim() : undefined;

  if (!query || !Number.isInteger(nicheId) || nicheId <= 0) {
    throw new Error("Valid query and nicheId are required");
  }

  const niches = (await sql`
    SELECT id, name, slug, display_name FROM niches WHERE id = ${nicheId} LIMIT 1
  `) as DiscoverNicheSummary[];

  if (niches.length === 0) {
    throw new NicheNotFoundError(nicheId);
  }
  const niche = niches[0];

  const existingRows = (await sql`
    SELECT name FROM products WHERE niche_id = ${nicheId}
  `) as Array<{ name: string }>;
  const existingNames = existingRows.map((r) => r.name);

  const intendedModel = inferModelAndProvider(modelId, "discover");
  let discovery: Awaited<ReturnType<typeof discoverProductsForNiche>>;

  try {
    discovery = await discoverProductsForNiche({
      query,
      nicheName: niche.name,
      nicheSlug: niche.slug,
      displayName: niche.display_name,
      existingProductNames: existingNames,
      modelId,
    });

    const loggedModel = inferModelAndProvider(discovery.modelId, "discover");
    await logAiRun({
      task: "discover",
      nicheId: niche.id,
      productName: query,
      modelId: loggedModel.modelId,
      provider: loggedModel.provider,
      inputTokens: discovery.usage.inputTokens,
      outputTokens: discovery.usage.outputTokens,
      estimatedCostUsd: discovery.usage.estimatedCostUsd,
      status: "success",
    });
  } catch (error) {
    await logAiRun({
      task: "discover",
      nicheId: niche.id,
      productName: query,
      modelId: intendedModel.modelId,
      provider: intendedModel.provider,
      status: "error",
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }

  const amazonResults = await Promise.allSettled(
    discovery.suggestions.map((s) => searchAmazon(s.name, niche.slug))
  );

  const suggestions: EnrichedDiscoverySuggestion[] = discovery.suggestions.map((s, i) => {
    const result = amazonResults[i];
    const amazon =
      result.status === "fulfilled"
        ? result.value
        : {
            url: buildAmazonSearchUrl(s.name),
            asin: null,
            direct: false,
            title: undefined,
            snippet: undefined,
            images: [],
          };

    const matchedExistingName = findExistingProductMatch(s.name, existingNames);
    const alreadyInDb = Boolean(matchedExistingName);

    const listingPreview = mergeListingEstimates({
      amazonTitle: amazon.title,
      amazonSnippet: amazon.snippet,
      approximatePrice: s.approximate_price,
      nicheSlug: niche.slug,
    });

    return {
      ...s,
      amazonUrl: amazon.url,
      amazonAsin: amazon.asin,
      amazonUrlDirect: amazon.direct,
      amazonTitle: amazon.title || null,
      amazonSnippet: amazon.snippet || null,
      amazonImages: amazon.images || [],
      listingPreview,
      alreadyInDb,
      matchedExistingName,
    };
  });

  return {
    niche,
    suggestions,
    modelId: discovery.modelId,
    modelName: discovery.modelName,
    usage: discovery.usage,
  };
}

interface ResearchNicheRow {
  id: number;
  name: string;
  slug: string;
  display_name: string | null;
  description_prompt: string | null;
  pairing_prompt: string | null;
}

export async function researchAndCreateDraftService(
  params: ResearchAndCreateDraftParams
): Promise<ResearchAndCreateDraftResult> {
  const productName = typeof params.productName === "string" ? params.productName.trim() : "";
  const nicheId = Number(params.nicheId);
  const modelId =
    typeof params.modelId === "string" && params.modelId.trim() ? params.modelId.trim() : undefined;
  const onConflict: ProductConflictStrategy = params.onConflict ?? "skip";

  if (!productName || !Number.isInteger(nicheId) || nicheId <= 0) {
    throw new Error("Valid productName and nicheId are required");
  }

  const slug = slugifyProductName(productName);

  // Check existing product before spending AI/Tavily tokens when skipping conflicts
  if (onConflict === "skip") {
    const existing = await findProductByNicheAndSlug(nicheId, slug, productName);
    if (existing) {
      return {
        action: "skipped",
        productId: existing.id,
        slug: existing.slug,
        skippedBeforeAi: true,
      };
    }
  }

  const [rawNicheRows, rubrics, trustedSources, rawNetworks] = await Promise.all([
    sql`
      SELECT id, name, slug, display_name, description_prompt, pairing_prompt
      FROM niches
      WHERE id = ${nicheId}
      LIMIT 1
    `,
    getRubricsForNiche(nicheId),
    getTrustedSourcesForNiche(nicheId),
    sql`SELECT id, name FROM affiliate_networks ORDER BY name`,
  ]);

  const nicheRows = rawNicheRows as ResearchNicheRow[];
  const networks = rawNetworks as Array<{ id: number; name: string }>;

  if (nicheRows.length === 0) {
    throw new NicheNotFoundError(nicheId);
  }
  const niche = nicheRows[0];

  const amazonNetwork = networks.find((n) => n.name.toLowerCase().includes("amazon"));
  const amazonNetworkId = amazonNetwork?.id ?? networks[0]?.id ?? null;

  let amazonTitle = params.amazonTitle;
  let amazonSnippet = params.amazonSnippet;
  let amazonUrl = params.amazonUrl;
  let amazonAsin = params.amazonAsin ?? null;
  let amazonUrlDirect = Boolean(params.amazonUrlDirect);
  let amazonImages: TavilyImageCandidate[] = Array.isArray(params.amazonImages)
    ? params.amazonImages
    : [];

  // If caller did not pass Amazon context (for example standalone CLI invocation), look it up
  if (!amazonUrl && !amazonTitle && !amazonAsin) {
    try {
      const amazonMatch = await searchAmazon(productName, niche.slug);
      amazonUrl = amazonMatch.url;
      amazonAsin = amazonMatch.asin;
      amazonUrlDirect = amazonMatch.direct;
      amazonTitle = amazonMatch.title;
      amazonSnippet = amazonMatch.snippet;
      if (amazonImages.length === 0 && amazonMatch.images?.length) {
        amazonImages = amazonMatch.images;
      }
    } catch {
      // Continue research even if Amazon lookup fails
    }
  }

  const intendedModel = inferModelAndProvider(modelId, "research");
  let research: ResearchResult;

  const researchOptions: ResearchOptions & { verifyImagesWithVision?: boolean } = {
    modelId,
    amazonTitle,
    amazonSnippet,
    approximatePrice: params.approximatePrice,
    amazonImages,
    // Never upload orphaned images to Cloudinary during --dry-run
    autoFetchImages: params.dryRun ? false : params.autoFetchImages,
    imageFolder: niche.slug || "axiomatiq-products",
    verifyImagesWithVision: params.verifyImagesWithVision,
  };

  try {
    research = await researchAndRateProduct(
      productName,
      niche.slug || niche.name,
      rubrics.map((r) => ({
        metric_key: r.metric_key,
        display_name: r.display_name,
        min_value: r.min_value,
        max_value: r.max_value,
      })),
      {
        descriptionPrompt: niche.description_prompt,
        pairingPrompt: niche.pairing_prompt,
      },
      trustedSources.map((s) => s.domain),
      researchOptions
    );

    const loggedModel = inferModelAndProvider(research.modelId || modelId, "research");
    await logAiRun({
      task: "research",
      nicheId: niche.id,
      productName,
      modelId: loggedModel.modelId,
      provider: loggedModel.provider,
      inputTokens: research.usage?.inputTokens,
      outputTokens: research.usage?.outputTokens,
      estimatedCostUsd: research.usage?.estimatedCostUsd,
      status: "success",
    });
  } catch (error) {
    await logAiRun({
      task: "research",
      nicheId: niche.id,
      productName,
      modelId: intendedModel.modelId,
      provider: intendedModel.provider,
      status: "error",
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }

  const ratings: Record<string, number> = {};
  if (research.ratings && typeof research.ratings === "object") {
    for (const [key, value] of Object.entries(research.ratings)) {
      if (value && typeof value.score === "number" && Number.isFinite(value.score)) {
        ratings[key] = value.score;
      }
    }
  }

  const autoImages = Array.isArray(research.autoImages) ? research.autoImages : [];
  const sources = Array.isArray(research.sources) ? research.sources : [];
  const listingEstimate = research.listing_estimate;

  const listings =
    amazonNetworkId && amazonUrlDirect && amazonUrl
      ? [
          {
            network_id: amazonNetworkId,
            external_id: amazonAsin || null,
            affiliate_url: amazonUrl,
            current_price: listingEstimate?.price ?? null,
            weight: listingEstimate?.weight ?? null,
            unit: listingEstimate?.unit ?? null,
          },
        ]
      : [];

  const draftInput: CreateProductInput = {
    niche_id: nicheId,
    name: productName,
    type: research.types || [],
    origin: research.origin || params.origin || null,
    ratings,
    tasting_notes: research.tasting_notes || null,
    pairing_suggestions: research.pairing_suggestions || null,
    cloudinary_url: autoImages[0]?.url || null,
    images: autoImages,
    status: "draft",
    research_data: {
      summary: research.summary || "",
      consensus: research.consensus || [],
      differing_views: research.differing_views || [],
      sources,
      ratings: research.ratings || {},
      search_query: research.searchQuery,
      model_used: research.modelId,
      model_name: research.modelName,
      usage: research.usage,
      listing_estimate: listingEstimate,
      generated_at: new Date().toISOString(),
    },
    listings,
  };

  const readiness = validatePublishReadiness({
    name: draftInput.name,
    type: draftInput.type,
    origin: draftInput.origin,
    tasting_notes: draftInput.tasting_notes,
    images: draftInput.images,
    cloudinary_url: draftInput.cloudinary_url,
    ratings: draftInput.ratings,
    rubrics: rubrics.map((r) => ({
      metric_key: r.metric_key,
      display_name: r.display_name,
      min_value: r.min_value,
      max_value: r.max_value,
    })),
    listings: draftInput.listings,
  });

  if (params.dryRun) {
    return {
      action: "dry-run",
      productName,
      slug,
      readiness,
      imageCount: autoImages.length,
      listingEstimate,
      sourceCount: sources.length,
      usage: research.usage,
      research,
    };
  }

  const upserted = await createOrUpsertProduct(draftInput, { onConflict });

  return {
    action: upserted.action,
    productId: upserted.id,
    productName,
    slug: upserted.slug,
    skippedBeforeAi: false,
    readiness,
    imageCount: autoImages.length,
    listingEstimate,
    sourceCount: sources.length,
    usage: research.usage,
    research,
  };
}

export async function backfillListingService(
  params: BackfillListingParams
): Promise<BackfillListingResult> {
  const productName = typeof params.productName === "string" ? params.productName.trim() : "";
  const nicheSlug =
    typeof params.nicheSlug === "string" && params.nicheSlug.trim() ? params.nicheSlug.trim() : "";

  if (!productName) {
    throw new Error("productName is required");
  }

  const amazon = await searchAmazon(productName, nicheSlug || undefined);

  let estimate = mergeListingEstimates({
    amazonTitle: amazon.title,
    amazonSnippet: amazon.snippet,
    nicheSlug,
  });

  if (estimate.price === null || !estimate.weight) {
    const web = await searchProduct(productName, nicheSlug || "product", []);
    const combinedWebText = web.results.map((r) => `${r.title} ${r.content}`).join(" | ");
    const fromWeb = parseListingFromText(combinedWebText, nicheSlug);

    estimate = {
      price: estimate.price ?? fromWeb.price,
      weight: estimate.weight ?? fromWeb.weight,
      unit: estimate.weight ? estimate.unit : fromWeb.unit ?? estimate.unit,
      pack_info: estimate.pack_info ?? fromWeb.pack_info,
      confidence:
        estimate.confidence === "high"
          ? "high"
          : fromWeb.price !== null || fromWeb.weight !== null
          ? "medium"
          : "low",
      source_note:
        estimate.source_note ||
        (fromWeb.price !== null || fromWeb.weight !== null
          ? "Extracted from web retail snippets (verify live price)"
          : "No retail price or size found in search snippets"),
    };
  }

  return {
    asin: amazon.asin,
    affiliateUrl: amazon.direct ? amazon.url : null,
    searchUrl: amazon.url,
    direct: amazon.direct,
    price: estimate.price,
    weight: estimate.weight,
    unit: estimate.unit,
    pack_info: estimate.pack_info,
    confidence: estimate.confidence,
    source_note: estimate.source_note,
  };
}
