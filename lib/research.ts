// lib/research.ts

import { searchProduct, TavilySearchResult } from "./tavily";
import { analyzeProductResearch, ResearchAnalysis, PromptTemplates } from "./anthropic";

export interface ResearchResult extends ResearchAnalysis {
  sources: { url: string; title: string }[];
  searchQuery: string;
}

export async function researchAndRateProduct(
  productName: string,
  niche: string,
  rubrics: { metric_key: string; display_name: string; min_value: number; max_value: number }[],
  prompts: PromptTemplates
): Promise<ResearchResult> {
  // Step 1: Search for product information
  const searchResponse = await searchProduct(productName, niche);

  // Step 2: Format search results for analysis
  const searchContent = searchResponse.results
    .map(
      (r: TavilySearchResult, i: number) =>
        `[Source ${i + 1}: ${r.title}]\n${r.content}\n`
    )
    .join("\n---\n");

  // Step 3: Analyze with Claude Haiku
  const analysis = await analyzeProductResearch(
    productName,
    niche,
    rubrics,
    searchContent,
    prompts
  );

  return {
    ...analysis,
    sources: searchResponse.results.map((r: TavilySearchResult) => ({
      url: r.url,
      title: r.title,
    })),
    searchQuery: searchResponse.query,
  };
}
