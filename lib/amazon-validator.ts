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

/**
 * Generic style, category, origin, or producer suffixes that appear across many
 * unrelated brands (e.g. "Kindred Creamery Smoked Gouda" vs "Nordic Creamery Smoked Gouda").
 * Excluding these lets us lock onto the actual brand/proper-noun identifier.
 */
const GENERIC_DESCRIPTOR_WORDS = new Set([
  "smoked",
  "aged",
  "sharp",
  "extra",
  "medium",
  "mild",
  "vintage",
  "white",
  "yellow",
  "raw",
  "organic",
  "classic",
  "pro",
  "professional",
  "premium",
  "reserve",
  "special",
  "original",
  "artisan",
  "artisanal",
  "natural",
  "traditional",
  "grand",
  "cru",
  "creamery",
  "farms",
  "farm",
  "dairy",
  "valley",
  "company",
  "co",
  "gouda",
  "cheddar",
  "brie",
  "blue",
  "swiss",
  "pecorino",
  "parmesan",
  "mozzarella",
  "camembert",
  "jack",
  "pepper",
  "gyuto",
  "gyutou",
  "santoku",
  "nakiri",
  "petty",
  "kiritsuke",
  "sujihiki",
  "slicer",
  "bread",
  "paring",
  "utility",
  "cleaver",
  "damascus",
  "stainless",
  "carbon",
  "steel",
  "forged",
  "japanese",
  "german",
  "french",
  "italian",
  "dutch",
  "american",
  "blade",
  "cutlery",
  "hollow",
  "edge",
  "hand",
  "made",
  "handmade",
  "series",
  "western",
  "style",
  "flagship",
  "model",
  "core",
  "layer",
  "ergonomic",
  "handle",
  "wood",
  "box",
  "gift",
]);

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function tokenizeDistinctive(value: string): string[] {
  const normalized = normalizeText(value);
  const rawTokens = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];

  for (const token of rawTokens) {
    if (token.length < 2) continue;
    if (STOP_WORDS.has(token)) continue;
    if (/^\d+$/.test(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }

  return out;
}

/**
 * Extracts brand / proper-noun tokens that uniquely identify a product beyond
 * generic style descriptors (e.g., "Nordic" from "Nordic Creamery Smoked Gouda",
 * "Wusthof" from "Wusthof Classic 8-Inch Chef's Knife").
 */
export function extractBrandTokens(productName: string): string[] {
  return tokenizeDistinctive(productName).filter(
    (t) => t.length >= 3 && !GENERIC_DESCRIPTOR_WORDS.has(t)
  );
}

/**
 * Extracts blade length in millimeters when present (supports mm, cm, inch/in/").
 * Returns null if no blade length dimension is found.
 */
export function extractBladeLengthMm(text: string): number | null {
  if (!text) return null;
  const normalized = normalizeText(text);

  // Match millimeters (e.g. 210mm, 240 mm)
  const mmMatch = normalized.match(/\b(\d{2,3}(?:\.\d)?)\s*(?:mm|millimeters?)\b/i);
  if (mmMatch) {
    const val = Number(mmMatch[1]);
    if (Number.isFinite(val) && val >= 70 && val <= 400) return val;
  }

  // Match centimeters (e.g. 21cm, 27 cm)
  const cmMatch = normalized.match(/\b(\d{1,2}(?:\.\d)?)\s*(?:cm|centimeters?)\b/i);
  if (cmMatch) {
    const val = Number(cmMatch[1]) * 10;
    if (Number.isFinite(val) && val >= 70 && val <= 400) return val;
  }

  // Match inches (e.g. 8-inch, 8.2 inch, 8.2", 10-1/4")
  const fracInMatch = normalized.match(/\b(\d{1,2})[-\s]+(\d)\/(\d)\s*(?:inch(?:es)?|in\b|")/i);
  if (fracInMatch) {
    const whole = Number(fracInMatch[1]);
    const num = Number(fracInMatch[2]);
    const den = Number(fracInMatch[3]);
    if (den > 0) {
      const mm = (whole + num / den) * 25.4;
      if (mm >= 70 && mm <= 400) return Math.round(mm * 10) / 10;
    }
  }

  const inMatch = normalized.match(/\b(\d{1,2}(?:\.\d{1,2})?)\s*(?:-|\s)?(?:inch(?:es)?|in\b|")/i);
  if (inMatch) {
    const val = Number(inMatch[1]) * 25.4;
    if (Number.isFinite(val) && val >= 70 && val <= 400) return Math.round(val * 10) / 10;
  }

  return null;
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

function tokenMatchesTitle(
  token: string,
  titleTokenSet: Set<string>,
  titleTokens: string[]
): boolean {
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

    // Check blade-length parity when both product name and Amazon title specify a blade length
    const requestedMm = extractBladeLengthMm(productName);
    const titleMm = extractBladeLengthMm(trimmedTitle);
    if (requestedMm !== null && titleMm !== null) {
      const diffRatio = Math.abs(requestedMm - titleMm) / Math.max(requestedMm, titleMm);
      if (diffRatio > 0.12) {
        return {
          valid: false,
          score: 0,
          reason: `Amazon blade length (${Math.round(titleMm)}mm) does not match requested length (${Math.round(requestedMm)}mm)`,
        };
      }
    }
  }

  const productTokens = tokenizeDistinctive(productName);
  if (productTokens.length === 0) {
    return { valid: true, score: 0.5, reason: "No distinctive product tokens to verify" };
  }

  const titleTokens = tokenizeDistinctive(trimmedTitle);
  const titleTokenSet = new Set(titleTokens);

  // Brand / proper-noun lock: prevent "Nordic Creamery Smoked Gouda" matching "Kindred Creamery Smoked Gouda"
  const brandTokens = extractBrandTokens(productName);
  if (brandTokens.length > 0) {
    const primaryBrand = brandTokens[0];
    const primaryBrandMatched = tokenMatchesTitle(primaryBrand, titleTokenSet, titleTokens);
    const anyBrandMatched = brandTokens.some((bt) =>
      tokenMatchesTitle(bt, titleTokenSet, titleTokens)
    );

    if (!primaryBrandMatched && !anyBrandMatched) {
      return {
        valid: false,
        score: 0,
        reason: `Amazon listing is missing required brand/product identifier ("${primaryBrand}")`,
      };
    }

    // If product has a clear brand (first distinctive token is a brand token) and multiple words,
    // require the primary brand token itself to appear (so "Nordic Smoked Gouda" cannot match "Kindred Smoked Gouda").
    if (brandTokens[0] === productTokens[0] && !primaryBrandMatched) {
      return {
        valid: false,
        score: 0,
        reason: `Amazon listing does not match primary brand ("${primaryBrand}")`,
      };
    }
  }

  let matchedCount = 0;
  for (const token of productTokens) {
    if (tokenMatchesTitle(token, titleTokenSet, titleTokens)) {
      matchedCount++;
    }
  }

  const score = Number((matchedCount / productTokens.length).toFixed(3));
  const firstTokenMatched = tokenMatchesTitle(productTokens[0], titleTokenSet, titleTokens);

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
