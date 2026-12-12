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
  prompts: PromptTemplates,
  trustedDomains: string[] = []
): Promise<ResearchResult> {
  const searchResponse = await searchProduct(productName, niche, trustedDomains);

  const searchContent = searchResponse.results
    .map(
      (r: TavilySearchResult, i: number) =>
        `[Source ${i + 1}: ${r.title} (${r.url})]\n${r.content}\n`
    )
    .join("\n---\n");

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
