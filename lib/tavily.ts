// lib/tavily.ts

export interface TavilySearchResult {
  title: string;
  url: string;
  content: string;
  score: number;
}

export interface TavilyResponse {
  results: TavilySearchResult[];
  query: string;
}

export async function searchProduct(
  productName: string,
  niche: string
): Promise<TavilyResponse> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    throw new Error("TAVILY_API_KEY environment variable is required");
  }

  const query = `"${productName}" ${niche} review OR rating OR taste`;

  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      search_depth: "basic",
      include_answer: false,
      include_raw_content: false,
      max_results: 6,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Tavily API error: ${error}`);
  }

  const data = await response.json();
  return {
    results: data.results || [],
    query,
  };
}

export async function searchAmazon(
  productName: string
): Promise<{ url: string; direct: boolean }> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    return { url: buildAmazonFallbackUrl(productName), direct: false };
  }

  try {
    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        query: `site:amazon.com "${productName}"`,
        search_depth: "basic",
        include_answer: false,
        include_raw_content: false,
        max_results: 3,
      }),
    });

    if (!response.ok) {
      return { url: buildAmazonFallbackUrl(productName), direct: false };
    }

    const data = await response.json();
    const productUrl = (data.results || []).find(
      (r: TavilySearchResult) =>
        r.url.includes("/dp/") || r.url.includes("/gp/product/")
    );

    if (productUrl) {
      return { url: productUrl.url, direct: true };
    }

    return { url: buildAmazonFallbackUrl(productName), direct: false };
  } catch {
    return { url: buildAmazonFallbackUrl(productName), direct: false };
  }
}

function buildAmazonFallbackUrl(productName: string): string {
  return `https://www.amazon.com/s?k=${encodeURIComponent(productName)}&tag=axiomatiq-20`;
}
