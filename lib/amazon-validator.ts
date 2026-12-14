export interface AmazonTitleCheckResult {
  valid: boolean;
  score: number;
  reason?: string;
}

const FALSE_MEDIA_MERCH_REGEX =
  /\b(paperback|hardcover|kindle edition|audiobook|cookbook|recipe book|guidebook|ebook|dvd|blu-ray|poster|wall art|t-shirt|hoodie|mug|magnet|sticker|keychain|socks|calendar)\b/gi;

const KNIFE_ACCESSORY_REGEX =
  /\b(sheath only|guard only|sharpener|whetstone|cutting board|knife block|magnetic strip)\b/gi;

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "of",
  "in",
  "on",
  "by",
  "to",
  "de",
  "du",
  "la",
  "le",
  "les",
  "des",
  "di",
  "da",
  "del",
  "aoc",
  "aop",
  "dop",
  "igp",
  "oz",
  "lb",
  "lbs",
  "mm",
  "cm",
  "inch",
  "inches",
  "pack",
  "set",
  "cheese",
  "knife",
  "knives",
  "chef",
]);

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function tokenizeDistinctive(value: string): string[] {
  const normalized = normalizeText(value);
  const rawTokens = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];

  for (const token of rawTokens) {
    if (token.length < 2) continue;
    if (STOP_WORDS.has(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }

  return out;
}

function isKnifeNiche(nicheSlug?: string): boolean {
  if (!nicheSlug) return false;
  const lower = nicheSlug.toLowerCase();
  return lower.includes("knife") || lower.includes("knives") || lower.includes("blade");
}

function findUnrequestedTerm(
  regex: RegExp,
  normalizedProduct: string,
  normalizedTitle: string
): string | null {
  regex.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(normalizedTitle)) !== null) {
    const term = match[0].toLowerCase();
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const productTermRegex = new RegExp(`\\b${escaped}\\b`, "i");
    if (!productTermRegex.test(normalizedProduct)) {
      return term;
    }
  }
  return null;
}

function tokenMatchesTitle(token: string, titleTokenSet: Set<string>, titleTokens: string[]): boolean {
  if (titleTokenSet.has(token)) return true;
  if (token.length >= 4) {
    return titleTokens.some(
      (tt) =>
        (tt.startsWith(token) && tt.length <= token.length + 2) ||
        (tt.length >= 4 && token.startsWith(tt) && token.length <= tt.length + 2)
    );
  }
  return false;
}

export function validateAmazonTitleMatch(
  productName: string,
  amazonTitle?: string | null,
  nicheSlug?: string
): AmazonTitleCheckResult {
  const trimmedTitle = amazonTitle?.trim() || "";
  if (!trimmedTitle) {
    return { valid: true, score: 0.5, reason: "No title to verify" };
  }

  const normalizedProduct = normalizeText(productName);
  const normalizedTitle = normalizeText(trimmedTitle);

  const falseMediaTerm = findUnrequestedTerm(
    FALSE_MEDIA_MERCH_REGEX,
    normalizedProduct,
    normalizedTitle
  );
  if (falseMediaTerm) {
    return {
      valid: false,
      score: 0,
      reason: `Amazon listing appears to be non-product media or merchandise (${falseMediaTerm})`,
    };
  }

  if (isKnifeNiche(nicheSlug)) {
    const accessoryTerm = findUnrequestedTerm(
      KNIFE_ACCESSORY_REGEX,
      normalizedProduct,
      normalizedTitle
    );
    if (accessoryTerm) {
      return {
        valid: false,
        score: 0,
        reason: `Amazon listing appears to be a knife accessory (${accessoryTerm})`,
      };
    }
  }

  const productTokens = tokenizeDistinctive(productName);
  if (productTokens.length === 0) {
    return { valid: true, score: 0.5, reason: "No distinctive product tokens to verify" };
  }

  const titleTokens = tokenizeDistinctive(trimmedTitle);
  const titleTokenSet = new Set(titleTokens);

  let matchedCount = 0;
  for (const token of productTokens) {
    if (tokenMatchesTitle(token, titleTokenSet, titleTokens)) {
      matchedCount++;
    }
  }

  const score = Number((matchedCount / productTokens.length).toFixed(3));
  const firstTokenMatched = titleTokenSet.has(productTokens[0]);

  if (matchedCount < 1) {
    return {
      valid: false,
      score,
      reason: "Amazon listing title does not match product name",
    };
  }

  if (productTokens.length >= 2 && score < 0.45 && !firstTokenMatched) {
    return {
      valid: false,
      score,
      reason: "Amazon listing title does not match product name",
    };
  }

  return { valid: true, score };
}
