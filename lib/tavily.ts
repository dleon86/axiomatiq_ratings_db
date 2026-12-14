import {
  buildAmazonAffiliateUrl,
  buildAmazonSearchUrl,
  extractAsin,
  getPartnerTag,
} from "./amazon";
import { validateAmazonTitleMatch } from "./amazon-validator";

export interface TavilySearchResult {
  title: string;
  url: string;
  content: string;
  score: number;
  domain?: string;
  isTrusted?: boolean;
}

export interface TavilyImageCandidate {
  url: string;
  description?: string;
  source: "amazon" | "web";
}

export interface TavilyResponse {
  results: TavilySearchResult[];
  images: TavilyImageCandidate[];
  query: string;
}

export interface AmazonSearchMatch {
  url: string;
  asin: string | null;
  direct: boolean;
  title?: string;
  snippet?: string;
  images?: TavilyImageCandidate[];
}

function buildSearchQuery(productName: string, niche: string): string {
  const n = niche.toLowerCase();
  if (n.includes("knife") || n.includes("knives") || n.includes("blade")) {
    return `"${productName}" kitchen knife review OR steel OR HRC OR performance OR price`;
  }
  if (n.includes("cheese")) {
    return `"${productName}" cheese review OR tasting notes OR flavor OR pairing OR price`;
  }
  return `"${productName}" ${niche} review OR rating OR price OR size`;
}

export function extractDomainHost(domain: string): string | null {
  const cleaned = domain
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split("/")[0]
    ?.toLowerCase();
  if (!cleaned || !cleaned.includes(".")) return null;
  return cleaned;
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAmazonImageHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host.includes("media-amazon.com") ||
      host.includes("ssl-images-amazon.com") ||
      host.endsWith("amazon.com")
    );
  } catch {
    return false;
  }
}

function parseTavilyImages(
  rawImages: unknown,
  defaultSource: "amazon" | "web"
): TavilyImageCandidate[] {
  if (!Array.isArray(rawImages)) return [];
  const out: TavilyImageCandidate[] = [];
  for (const item of rawImages) {
    const url =
      typeof item === "string"
        ? item
        : item && typeof item === "object" && typeof (item as { url?: unknown }).url === "string"
        ? ((item as { url: string }).url)
        : "";
    if (!url.startsWith("https://")) continue;

    const description =
      item && typeof item === "object" && typeof (item as { description?: unknown }).description === "string"
        ? (item as { description: string }).description
        : undefined;

    // Only label an image "amazon" if it is actually hosted on Amazon's CDN
    const source: "amazon" | "web" =
      defaultSource === "amazon" && isAmazonImageHost(url) ? "amazon" : "web";

    out.push({ url, description, source });
  }
  return out;
}

async function runTavilySearch(
  apiKey: string,
  payload: Record<string, unknown>,
  retries: number = 2
): Promise<{ results: TavilySearchResult[]; rawImages: unknown[] }> {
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
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          throw new Error(`Tavily API error (${response.status}): ${errorText}`);
        }
        throw new Error(`Tavily transient error (${response.status}): ${errorText}`);
      }

      const data = await response.json();
      return {
        results: Array.isArray(data.results) ? (data.results as TavilySearchResult[]) : [],
        rawImages: Array.isArray(data.images) ? data.images : [],
      };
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
    return { results: [], images: [], query };
  }

  const hostDomains = [
    ...new Set(trustedDomains.map(extractDomainHost).filter((d): d is string => Boolean(d))),
  ];
  const trustedSet = new Set(hostDomains);

  // Run sequentially to avoid concurrent TLS socket resets against api.tavily.com,
  // and degrade gracefully if Tavily has a transient outage so research still succeeds.
  let trustedResults: TavilySearchResult[] = [];
  let trustedImages: TavilyImageCandidate[] = [];
  if (hostDomains.length > 0) {
    try {
      const res = await runTavilySearch(apiKey, {
        query,
        search_depth: "basic",
        include_answer: false,
        include_raw_content: false,
        include_images: true,
        include_image_descriptions: true,
        include_domains: hostDomains,
        max_results: 4,
      });
      trustedResults = res.results;
      trustedImages = parseTavilyImages(res.rawImages, "web");
    } catch (err) {
      console.warn("Tavily trusted-domain search failed, continuing:", err);
    }
  }

  let generalResults: TavilySearchResult[] = [];
  let generalImages: TavilyImageCandidate[] = [];
  try {
    const res = await runTavilySearch(apiKey, {
      query,
      search_depth: "basic",
      include_answer: false,
      include_raw_content: false,
      include_images: true,
      include_image_descriptions: true,
      max_results: 6,
    });
    generalResults = res.results;
    generalImages = parseTavilyImages(res.rawImages, "web");
  } catch (err) {
    console.warn("Tavily general search failed, continuing with available results:", err);
  }

  const seenUrls = new Set<string>();
  const combined: TavilySearchResult[] = [];
  for (const r of [...trustedResults, ...generalResults]) {
    if (!r?.url || seenUrls.has(r.url)) continue;
    seenUrls.add(r.url);
    const domain = extractDomainHost(r.url) || undefined;
    const isTrusted = Boolean(
      domain &&
        (trustedSet.has(domain) ||
          [...trustedSet].some((td) => domain === td || domain.endsWith(`.${td}`)))
    );
    combined.push({ ...r, domain, isTrusted });
    if (combined.length >= 6) break;
  }

  const seenImg = new Set<string>();
  const images: TavilyImageCandidate[] = [];
  for (const img of [...trustedImages, ...generalImages]) {
    if (!img.url || seenImg.has(img.url)) continue;
    seenImg.add(img.url);
    images.push(img);
  }

  return {
    results: combined,
    images,
    query,
  };
}

export async function searchAmazon(
  productName: string,
  nicheSlug?: string
): Promise<AmazonSearchMatch> {
  const partnerTag = getPartnerTag();
  const apiKey = process.env.TAVILY_API_KEY;

  if (!apiKey) {
    return { url: buildAmazonSearchUrl(productName, partnerTag), asin: null, direct: false };
  }

  try {
    const { results, rawImages } = await runTavilySearch(
      apiKey,
      {
        query: `site:amazon.com "${productName}"`,
        search_depth: "basic",
        include_answer: false,
        include_raw_content: false,
        include_images: true,
        include_image_descriptions: false,
        max_results: 4,
      },
      1
    );

    const images = parseTavilyImages(rawImages, "amazon");

    for (const r of results) {
      const asin = extractAsin(r.url);
      if (!asin) continue;
      const check = validateAmazonTitleMatch(productName, r.title, nicheSlug);
      if (!check.valid) continue;
      return {
        url: buildAmazonAffiliateUrl(asin, partnerTag),
        asin,
        direct: true,
        title: r.title,
        snippet: r.content,
        images,
      };
    }

    return {
      url: buildAmazonSearchUrl(productName, partnerTag),
      asin: null,
      direct: false,
      title: results[0]?.title,
      snippet: results[0]?.content,
      images,
    };
  } catch {
    return { url: buildAmazonSearchUrl(productName, partnerTag), asin: null, direct: false };
  }
}

export async function searchProductImagesOnly(
  productName: string,
  niche: string
): Promise<TavilyImageCandidate[]> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) return [];

  const images: TavilyImageCandidate[] = [];
  try {
    const amazon = await searchAmazon(productName, niche);
    if (amazon.images?.length) {
      images.push(...amazon.images);
    }
  } catch {
    // ignore
  }

  try {
    const res = await runTavilySearch(
      apiKey,
      {
        query: `"${productName}" ${niche} product photo`,
        search_depth: "basic",
        include_answer: false,
        include_raw_content: false,
        include_images: true,
        include_image_descriptions: true,
        max_results: 4,
      },
      1
    );
    images.push(...parseTavilyImages(res.rawImages, "web"));
  } catch {
    // ignore
  }

  const seen = new Set<string>();
  return images.filter((img) => {
    if (!img.url || seen.has(img.url)) return false;
    seen.add(img.url);
    return true;
  });
}
