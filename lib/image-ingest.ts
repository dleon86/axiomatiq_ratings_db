import dns from "node:dns/promises";
import net from "node:net";
import { uploadImage, deleteImage } from "./cloudinary";
import { verifyProductImageWithVision } from "./vision-verify";
import { extractBrandTokens } from "./amazon-validator";

const MAX_BYTES = 10 * 1024 * 1024; // 10MB
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 2;
const ALLOWED_MIME_PREFIXES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
];

const JUNK_IMAGE_PATTERNS = [
  /favicon/i,
  /sprite/i,
  /logo/i,
  /icon/i,
  /avatar/i,
  /badge/i,
  /banner/i,
  /placeholder/i,
  /pixel\./i,
  /1x1/i,
  /\.svg(\?|$)/i,
  /doubleclick|googlesyndication|facebook\.com\/tr/i,
  /gravatar\.com/i,
];

const IRRELEVANT_CONTEXT_PATTERNS = [
  /\b(map|chart|graph|diagram|flag|coat of arms|portrait|headshot|author|profile|youtube|podcast|infographic|pdf|newsletter)\b/i,
];

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "de",
  "du",
  "la",
  "le",
  "les",
  "des",
  "aoc",
  "aop",
  "dop",
  "igp",
  "cheese",
  "knife",
  "knives",
  "chef",
]);

export interface IngestedImage {
  url: string;
  publicId: string;
  width: number;
  height: number;
  sourceUrl: string;
}

export interface RankedImageCandidate {
  url: string;
  description?: string;
  source: "amazon" | "web";
  relevanceScore: number;
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return true;
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true;
    if (
      lower.startsWith("fe80") ||
      lower.startsWith("fe9") ||
      lower.startsWith("fea") ||
      lower.startsWith("feb")
    ) {
      return true;
    }
    if (lower.startsWith("::ffff:")) {
      return isPrivateIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

export async function assertSafeHttpsUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL format");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Only HTTPS URLs are allowed");
  }

  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Private or local hostnames are not allowed");
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error("Private IP addresses are not allowed");
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (records.length === 0) {
    throw new Error("Hostname could not be resolved");
  }
  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new Error("Hostname resolves to a private IP address");
    }
  }

  return parsed;
}

/** Upgrade tiny Amazon CDN thumbnails (e.g. ._AC_US40_.jpg) to crisp high-res product images */
export function normalizeCandidateImageUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (/^https:\/\/m\.media-amazon\.com\/images\/I\//i.test(trimmed)) {
    return trimmed.replace(/\._[A-Z0-9_,]+_\.(jpg|jpeg|png|webp)$/i, "._AC_SL1000_.$1");
  }
  return trimmed;
}

export function isLikelyProductImageUrl(rawUrl: string, description?: string): boolean {
  if (!rawUrl || !rawUrl.startsWith("https://")) return false;
  if (JUNK_IMAGE_PATTERNS.some((rx) => rx.test(rawUrl))) return false;
  if (description && /\b(logo|icon|avatar|author|banner ad|screenshot)\b/i.test(description)) {
    return false;
  }
  return true;
}

function tokenizeProductName(name?: string): string[] {
  if (!name) return [];
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
}

export function rankProductImageCandidates(params: {
  candidates: Array<{ url: string; description?: string; source?: "amazon" | "web" }>;
  productName?: string;
  niche?: string;
  limit?: number;
}): RankedImageCandidate[] {
  const brandTokens = params.productName ? extractBrandTokens(params.productName) : [];
  const tokens = tokenizeProductName(params.productName);
  const nicheTokens = tokenizeProductName(params.niche);
  const seen = new Set<string>();
  const ranked: RankedImageCandidate[] = [];

  for (const c of params.candidates) {
    if (!c?.url || !isLikelyProductImageUrl(c.url, c.description)) continue;
    const normUrl = normalizeCandidateImageUrl(c.url);
    if (seen.has(normUrl)) continue;
    seen.add(normUrl);

    const hay = `${normUrl} ${c.description || ""}`
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

    let score = 0;
    const isAmazonCdn = /^https:\/\/m\.media-amazon\.com\/images\/I\//i.test(normUrl);

    // Strong boost for verified Amazon product CDN image
    if (isAmazonCdn) {
      score += 5;
    } else if (c.source === "amazon") {
      score += 2;
    }

    // Prioritize distinctive brand/proper-noun tokens (prevents "Kindred Smoked Gouda" matching "Nordic Smoked Gouda")
    let brandHits = 0;
    for (const bt of brandTokens) {
      if (hay.includes(bt)) {
        brandHits++;
        score += 4;
      }
    }

    // Secondary token matches from product name
    let productHits = 0;
    for (const token of tokens) {
      if (brandTokens.includes(token)) continue;
      if (hay.includes(token)) {
        productHits++;
        score += 1;
      }
    }

    // Niche word matches in description/url
    for (const nt of nicheTokens) {
      if (hay.includes(nt)) score += 1;
    }

    // Penalize maps, charts, portraits, flags, or irrelevant editorial art
    if (IRRELEVANT_CONTEXT_PATTERNS.some((rx) => rx.test(hay))) {
      score -= 6;
    }

    // Penalize non-Amazon images that fail to match the product's brand/proper-noun identifier
    if (brandTokens.length > 0 && brandHits === 0 && !isAmazonCdn) {
      score -= 3;
    } else if (tokens.length > 0 && brandHits === 0 && productHits === 0 && !isAmazonCdn) {
      score -= 2;
    }

    ranked.push({
      url: normUrl,
      description: c.description,
      source: c.source === "amazon" ? "amazon" : "web",
      relevanceScore: score,
    });
  }

  return ranked
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, params.limit ?? 12);
}

async function fetchWithSafeRedirects(initialUrl: string): Promise<Response> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const safeUrl = await assertSafeHttpsUrl(currentUrl);
    const response = await fetch(safeUrl.toString(), {
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; AxiomatiqImageFetcher/1.0; +https://axiomatiq-ratings-db.vercel.app)",
        Accept: "image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8",
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || hop === MAX_REDIRECTS) {
        throw new Error(`Too many redirects (HTTP ${response.status})`);
      }
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    return response;
  }

  throw new Error("Redirect limit exceeded");
}

export async function ingestSingleImageToCloudinary(params: {
  rawUrl: string;
  folder: string;
  publicId?: string;
  enforceQuality?: boolean;
  productName?: string;
  verifyWithVision?: boolean;
}): Promise<IngestedImage> {
  const normalizedUrl = normalizeCandidateImageUrl(params.rawUrl);
  const response = await fetchWithSafeRedirects(normalizedUrl);

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const contentType = (response.headers.get("content-type") || "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (!ALLOWED_MIME_PREFIXES.includes(contentType)) {
    throw new Error(`Unsupported content type: ${contentType || "unknown"}`);
  }

  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader && parseInt(contentLengthHeader, 10) > MAX_BYTES) {
    throw new Error("Image exceeds 10MB limit");
  }

  const arrayBuffer = await response.arrayBuffer();
  if (arrayBuffer.byteLength < 2_500 && params.enforceQuality) {
    throw new Error("Image too small (likely icon/placeholder)");
  }
  if (arrayBuffer.byteLength > MAX_BYTES) {
    throw new Error("Image exceeds 10MB limit");
  }

  const buffer = Buffer.from(arrayBuffer);
  if (params.verifyWithVision && params.productName) {
    const vision = await verifyProductImageWithVision({
      buffer,
      mimeType: contentType,
      productName: params.productName,
      niche: params.folder,
    });
    if (!vision.valid) {
      throw new Error(`Vision check rejected image: ${vision.reason}`);
    }
  }

  const uploaded = await uploadImage(buffer, {
    folder: params.folder,
    publicId: params.publicId,
    mimeType: contentType,
  });

  if (params.enforceQuality) {
    const { width, height } = uploaded;
    const aspect = width > 0 && height > 0 ? Math.max(width / height, height / width) : 99;
    if (width < 220 || height < 180 || aspect > 3.8) {
      if (uploaded.publicId) {
        await deleteImage(uploaded.publicId).catch(() => {});
      }
      throw new Error(`Rejected low-quality dimensions (${width}x${height})`);
    }
  }

  return {
    url: uploaded.url,
    publicId: uploaded.publicId,
    width: uploaded.width,
    height: uploaded.height,
    sourceUrl: normalizedUrl,
  };
}

export async function ingestBestProductImages(params: {
  candidates: Array<{ url: string; description?: string; source?: "amazon" | "web" }>;
  folder: string;
  namePrefix?: string;
  productName?: string;
  maxImages?: number;
  requireRelevant?: boolean;
  verifyWithVision?: boolean;
}): Promise<{ uploaded: IngestedImage[]; attempted: number }> {
  const maxImages = params.maxImages ?? 1;
  const safeFolder =
    typeof params.folder === "string" && /^[a-z0-9/_-]+$/i.test(params.folder)
      ? params.folder
      : "axiomatiq-products";
  const safePrefix = params.namePrefix
    ? params.namePrefix
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 60)
    : undefined;

  const ranked = rankProductImageCandidates({
    candidates: params.candidates,
    productName: params.productName,
    niche: params.folder,
    limit: 6,
  }).filter((c) => (!params.requireRelevant ? true : c.relevanceScore >= 2));

  const uploaded: IngestedImage[] = [];
  let attempted = 0;

  for (let i = 0; i < ranked.length && uploaded.length < maxImages; i++) {
    attempted++;
    try {
      const publicId = safePrefix
        ? `${safePrefix}-${Date.now()}-${uploaded.length + 1}`
        : undefined;
      const result = await ingestSingleImageToCloudinary({
        rawUrl: ranked[i].url,
        folder: safeFolder,
        publicId,
        enforceQuality: true,
        productName: params.productName,
        verifyWithVision: params.verifyWithVision ?? false,
      });
      uploaded.push(result);
    } catch {
      // Try next candidate
    }
  }

  return { uploaded, attempted };
}
