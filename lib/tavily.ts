import {
  buildAmazonAffiliateUrl,
  buildAmazonSearchUrl,
  extractAsin,
  getPartnerTag,
} from "./amazon";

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

function buildSearchQuery(productName: string, niche: string): string {
  const n = niche.toLowerCase();
  if (n.includes("knife") || n.includes("knives") || n.includes("blade")) {
    return `"${productName}" kitchen knife review OR steel OR HRC OR performance`;
  }
  if (n.includes("cheese")) {
    return `"${productName}" cheese review OR tasting notes OR flavor OR pairing`;
  }
  return `"${productName}" ${niche} review OR rating`;
}

function extractDomainHost(domain: string): string | null {
  const cleaned = domain.trim().replace(/^https?:\/\//i, "").split("/")[0]?.toLowerCase();
  if (!cleaned || !cleaned.includes(".")) return null;
  return cleaned;
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runTavilySearch(
  apiKey: string,
  payload: Record<string, unknown>,
  retries: number = 2
): Promise<TavilySearchResult[]> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ api_key: apiKey, ...payload }),
        signal: AbortSignal.timeout(15_000),
      });

      if (!response.ok) {
        const errorText = await response.text();
        // Don't retry 4xx auth/quota errors
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          throw new Error(`Tavily API error (${response.status}): ${errorText}`);
        }
        throw new Error(`Tavily transient error (${response.status}): ${errorText}`);
      }

      const data = await response.json();
      return Array.isArray(data.results) ? (data.results as TavilySearchResult[]) : [];
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : "";
      if (msg.startsWith("Tavily API error (4")) {
        throw err;
      }
      if (attempt < retries) {
        await sleep(500 * (attempt + 1));
      }
    }
  }

  throw lastError;
}

export async function searchProduct(
  productName: string,
  niche: string,
  trustedDomains: string[] = []
): Promise<TavilyResponse> {
  const apiKey = process.env.TAVILY_API_KEY;
  const query = buildSearchQuery(productName, niche);

  if (!apiKey) {
    console.warn("TAVILY_API_KEY not configured; falling back to LLM knowledge only.");
    return { results: [], query };
  }

  const hostDomains = [
    ...new Set(trustedDomains.map(extractDomainHost).filter((d): d is string => Boolean(d))),
  ];

  // Run sequentially to avoid concurrent TLS socket resets against api.tavily.com,
  // and degrade gracefully if Tavily has a transient outage so research still succeeds.
  let trustedResults: TavilySearchResult[] = [];
  if (hostDomains.length > 0) {
    try {
      trustedResults = await runTavilySearch(apiKey, {
        query,
        search_depth: "basic",
        include_answer: false,
        include_raw_content: false,
        include_domains: hostDomains,
        max_results: 4,
      });
    } catch (err) {
      console.warn("Tavily trusted-domain search failed, continuing:", err);
    }
  }

  let generalResults: TavilySearchResult[] = [];
  try {
    generalResults = await runTavilySearch(apiKey, {
      query,
      search_depth: "basic",
      include_answer: false,
      include_raw_content: false,
      max_results: 6,
    });
  } catch (err) {
    console.warn("Tavily general search failed, continuing with available results:", err);
  }

  const seen = new Set<string>();
  const combined: TavilySearchResult[] = [];
  for (const r of [...trustedResults, ...generalResults]) {
    if (!r?.url || seen.has(r.url)) continue;
    seen.add(r.url);
    combined.push(r);
    if (combined.length >= 6) break;
  }

  return {
    results: combined,
    query,
  };
}

export async function searchAmazon(
  productName: string
): Promise<{ url: string; asin: string | null; direct: boolean }> {
  const partnerTag = getPartnerTag();
  const apiKey = process.env.TAVILY_API_KEY;

  if (!apiKey) {
    return { url: buildAmazonSearchUrl(productName, partnerTag), asin: null, direct: false };
  }

  try {
    const results = await runTavilySearch(
      apiKey,
      {
        query: `site:amazon.com "${productName}"`,
        search_depth: "basic",
        include_answer: false,
        include_raw_content: false,
        max_results: 4,
      },
      1
    );

    for (const r of results) {
      const asin = extractAsin(r.url);
      if (asin) {
        return {
          url: buildAmazonAffiliateUrl(asin, partnerTag),
          asin,
          direct: true,
        };
      }
    }

    return { url: buildAmazonSearchUrl(productName, partnerTag), asin: null, direct: false };
  } catch {
    return { url: buildAmazonSearchUrl(productName, partnerTag), asin: null, direct: false };
  }
}
