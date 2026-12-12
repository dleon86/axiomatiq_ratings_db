export const DEFAULT_PARTNER_TAG = "axiomatiq-20";

export function getPartnerTag(): string {
  return (
    process.env.AMAZON_PARTNER_TAG ||
    process.env.NEXT_PUBLIC_AMAZON_PARTNER_TAG ||
    DEFAULT_PARTNER_TAG
  );
}

export function extractAsin(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^[A-Z0-9]{10}$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  const patterns = [
    /\/dp\/([A-Z0-9]{10})(?:[/?#]|$)/i,
    /\/gp\/product\/([A-Z0-9]{10})(?:[/?#]|$)/i,
    /\/product\/([A-Z0-9]{10})(?:[/?#]|$)/i,
    /\/ASIN\/([A-Z0-9]{10})(?:[/?#]|$)/i,
    /[?&]asin=([A-Z0-9]{10})(?:&|$)/i,
  ];

  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (match?.[1]) {
      return match[1].toUpperCase();
    }
  }

  return null;
}

export function buildAmazonAffiliateUrl(asin: string, tag: string = getPartnerTag()): string {
  return `https://www.amazon.com/dp/${asin.toUpperCase()}?tag=${encodeURIComponent(tag)}`;
}

export function buildAmazonSearchUrl(query: string, tag: string = getPartnerTag()): string {
  return `https://www.amazon.com/s?k=${encodeURIComponent(query)}&tag=${encodeURIComponent(tag)}`;
}

export function ensureAmazonAffiliateTag(url: string, tag: string = getPartnerTag()): string {
  const asin = extractAsin(url);
  if (asin) {
    return buildAmazonAffiliateUrl(asin, tag);
  }
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes("amazon.")) {
      parsed.searchParams.set("tag", tag);
      return parsed.toString();
    }
  } catch {
    // Return original if unparseable
  }
  return url;
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
