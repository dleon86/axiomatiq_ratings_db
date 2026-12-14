import { searchProduct, TavilyImageCandidate, TavilySearchResult } from "./tavily";
import { analyzeProductResearch, ResearchAnalysis, PromptTemplates } from "./anthropic";
import { ListingEstimate, mergeListingEstimates } from "./listing-parser";
import { IngestedImage, ingestBestProductImages } from "./image-ingest";
import { slugify } from "./amazon";
import type { ResearchSource } from "./db";

export interface ResearchResult extends ResearchAnalysis {
  sources: ResearchSource[];
  searchQuery: string;
  listing_estimate: ListingEstimate;
  autoImages: Array<{ url: string; publicId: string; sort_order: number }>;
  imageAutoFetchNote?: string;
}

export interface ResearchOptions {
  modelId?: string;
  amazonTitle?: string;
  amazonSnippet?: string;
  approximatePrice?: string;
  amazonImages?: TavilyImageCandidate[];
  autoFetchImages?: boolean;
  verifyImagesWithVision?: boolean;
  imageFolder?: string;
}

export async function researchAndRateProduct(
  productName: string,
  niche: string,
  rubrics: { metric_key: string; display_name: string; min_value: number; max_value: number }[],
  prompts: PromptTemplates,
  trustedDomains: string[] = [],
  options: ResearchOptions = {}
): Promise<ResearchResult> {
  const searchResponse = await searchProduct(productName, niche, trustedDomains);

  const amazonContextBlock =
    options.amazonTitle || options.amazonSnippet
      ? `[Amazon Product Listing]\nTitle: ${options.amazonTitle || productName}\nDetails: ${
          options.amazonSnippet || ""
        }\n\n---\n`
      : "";

  const webContextBlock = searchResponse.results
    .map(
      (r: TavilySearchResult, i: number) =>
        `[Source ${i + 1}: ${r.title} (${r.url})]\n${r.content}\n`
    )
    .join("\n---\n");

  const searchContent = `${amazonContextBlock}${webContextBlock}`.trim();

  // Run LLM analysis and optional auto-image ingestion in parallel for speed
  const imageCandidates: TavilyImageCandidate[] = [
    ...(options.amazonImages || []),
    ...searchResponse.images,
  ];

  const [analysis, imageOutcome] = await Promise.all([
    analyzeProductResearch(
      productName,
      niche,
      rubrics,
      searchContent,
      prompts,
      options.modelId
    ),
    options.autoFetchImages && imageCandidates.length > 0
      ? ingestBestProductImages({
          candidates: imageCandidates,
          folder: options.imageFolder || niche || "axiomatiq-products",
          namePrefix: slugify(productName),
          productName,
          maxImages: 1,
          requireRelevant: true,
          verifyWithVision: Boolean(options.verifyImagesWithVision),
        }).catch(() => ({ uploaded: [] as IngestedImage[], attempted: 0 }))
      : Promise.resolve({ uploaded: [] as IngestedImage[], attempted: 0 }),
  ]);

  const listingEstimate = mergeListingEstimates({
    amazonTitle: options.amazonTitle,
    amazonSnippet: options.amazonSnippet,
    approximatePrice: options.approximatePrice,
    llmEstimate: analysis.listing_estimate,
    nicheSlug: niche,
  });

  const accessedAt = new Date().toISOString();
  const sources: ResearchSource[] = searchResponse.results.map((r: TavilySearchResult) => ({
    url: r.url,
    title: r.title,
    domain: r.domain,
    snippet: r.content ? r.content.slice(0, 360).trim() : undefined,
    isTrusted: r.isTrusted,
    accessed: accessedAt,
  }));

  const autoImages = imageOutcome.uploaded.map((img, i) => ({
    url: img.url,
    publicId: img.publicId,
    sort_order: i,
  }));

  let imageAutoFetchNote: string | undefined;
  if (options.autoFetchImages && autoImages.length === 0) {
    imageAutoFetchNote =
      imageCandidates.length === 0
        ? "No image candidates returned by search"
        : "Candidate images failed quality/host check";
  }

  return {
    ...analysis,
    listing_estimate: listingEstimate,
    sources,
    searchQuery: searchResponse.query,
    autoImages,
    imageAutoFetchNote,
  };
}
