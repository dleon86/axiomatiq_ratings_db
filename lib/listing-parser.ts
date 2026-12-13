export interface ListingEstimate {
  price: number | null;
  weight: string | null;
  unit: string | null;
  pack_info?: string;
  confidence: "high" | "medium" | "low";
  source_note?: string;
}

const UNIT_ALIASES: Record<string, string> = {
  ounce: "oz",
  ounces: "oz",
  oz: "oz",
  "fl oz": "fl oz",
  "fluid ounce": "fl oz",
  "fluid ounces": "fl oz",
  pound: "lb",
  pounds: "lb",
  lb: "lb",
  lbs: "lb",
  gram: "g",
  grams: "g",
  g: "g",
  kilogram: "kg",
  kilograms: "kg",
  kg: "kg",
  milliliter: "ml",
  milliliters: "ml",
  ml: "ml",
  liter: "L",
  liters: "L",
  litre: "L",
  litres: "L",
  l: "L",
  millimeter: "mm",
  millimeters: "mm",
  mm: "mm",
  centimeter: "cm",
  centimeters: "cm",
  cm: "cm",
  inch: "in",
  inches: "in",
  in: "in",
  '"': "in",
  count: "count",
  ct: "count",
  pack: "pack",
  piece: "piece",
  pieces: "piece",
  pc: "piece",
  pcs: "piece",
  set: "set",
  wheel: "wheel",
  block: "block",
  bottle: "bottle",
};

export function normalizeUnit(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase().replace(/\.$/, "");
  if (!cleaned) return null;
  return UNIT_ALIASES[cleaned] || raw.trim().slice(0, 20);
}

export function normalizePrice(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number") {
    return Number.isFinite(val) && val > 0 && val < 50_000
      ? Math.round(val * 100) / 100
      : null;
  }
  if (typeof val === "string") {
    const match = val.replace(/,/g, "").match(/\$?\s*(\d+(?:\.\d{1,2})?)/);
    if (!match) return null;
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) && parsed > 0 && parsed < 50_000
      ? Math.round(parsed * 100) / 100
      : null;
  }
  return null;
}

export function normalizeWeightValue(val: unknown): string | null {
  if (val === null || val === undefined || val === "") return null;
  const str = String(val).trim();
  const match = str.match(/^(\d+(?:\.\d{1,2})?)/);
  return match ? match[1] : str.slice(0, 20) || null;
}

/**
 * Deterministic extractor for retail prices & physical amounts/dimensions from
 * Amazon product titles and web search snippets across any niche.
 */
export function parseListingFromText(
  text: string,
  nicheSlug?: string
): { price: number | null; weight: string | null; unit: string | null; pack_info?: string } {
  if (!text) return { price: null, weight: null, unit: null };

  // Extract USD price (e.g., "$12.99", "$109.95", "USD 18.50")
  let price: number | null = null;
  const priceMatch = text.match(/\$\s*(\d{1,4}(?:,\d{3})*(?:\.\d{1,2})?)/);
  if (priceMatch) {
    price = normalizePrice(priceMatch[1]);
  }

  const isKnife =
    nicheSlug === "knives" || nicheSlug === "bladed-tools" || /knife|gyuto|santoku|nakiri|blade/i.test(text);

  // Extract measurement / volume / weight / blade length
  let weight: string | null = null;
  let unit: string | null = null;
  let packInfo: string | undefined;

  if (isKnife) {
    // Prefer mm first for Japanese/chef knives, then inches
    const mmMatch = text.match(/\b(\d{2,3}(?:\.\d)?)\s*(mm|millimeters?|cm)\b/i);
    const inMatch = text.match(/\b(\d{1,2}(?:\.\d{1,2})?)\s*(?:-|\s)?(inch(?:es)?|in\b|")/i);
    if (mmMatch) {
      weight = mmMatch[1];
      unit = normalizeUnit(mmMatch[2]);
      packInfo = `${weight} ${unit} blade`;
    } else if (inMatch) {
      weight = inMatch[1];
      unit = "in";
      packInfo = `${weight} in blade`;
    }
  }

  if (!weight) {
    const qtyMatch = text.match(
      /\b(\d+(?:\.\d{1,2})?)\s*(fl\.?\s*oz|fluid\s*ounces?|ounces?|oz|pounds?|lbs?|lb|grams?|g\b|kilograms?|kg|milliliters?|ml|liters?|litres?|mm|cm|inch(?:es)?|count|ct|pack|pieces?|pcs?)\b/i
    );
    if (qtyMatch) {
      weight = qtyMatch[1];
      unit = normalizeUnit(qtyMatch[2]);
      packInfo = `${weight} ${unit}`;
    }
  }

  return { price, weight, unit, pack_info: packInfo };
}

/**
 * Combines deterministic Amazon title/snippet extraction with LLM-extracted
 * listing estimate, preferring explicit Amazon data when present.
 */
export function mergeListingEstimates(params: {
  amazonTitle?: string | null;
  amazonSnippet?: string | null;
  approximatePrice?: string | null;
  llmEstimate?: Partial<ListingEstimate> | null;
  nicheSlug?: string;
}): ListingEstimate {
  const fromTitle = parseListingFromText(params.amazonTitle || "", params.nicheSlug);
  const fromSnippet = parseListingFromText(params.amazonSnippet || "", params.nicheSlug);
  const llmPrice = normalizePrice(params.llmEstimate?.price);
  const llmWeight = normalizeWeightValue(params.llmEstimate?.weight);
  const llmUnit = normalizeUnit(params.llmEstimate?.unit);
  const approxPrice = normalizePrice(params.approximatePrice);

  const price = fromSnippet.price ?? fromTitle.price ?? llmPrice ?? approxPrice ?? null;
  const weight = fromTitle.weight ?? fromSnippet.weight ?? llmWeight ?? null;
  const unit = (fromTitle.weight ? fromTitle.unit : null) ??
    (fromSnippet.weight ? fromSnippet.unit : null) ??
    llmUnit ??
    null;

  const hasAmazonDirectData =
    fromTitle.price !== null ||
    fromSnippet.price !== null ||
    fromTitle.weight !== null ||
    fromSnippet.weight !== null;

  const confidence: "high" | "medium" | "low" = hasAmazonDirectData
    ? "high"
    : llmPrice !== null || llmWeight !== null
    ? params.llmEstimate?.confidence === "high" || params.llmEstimate?.confidence === "medium"
      ? params.llmEstimate.confidence
      : "medium"
    : "low";

  const sourceNote =
    params.llmEstimate?.source_note ||
    (hasAmazonDirectData
      ? "Extracted from Amazon listing title/snippet (verify live price)"
      : price !== null || weight !== null
      ? "Estimated from web research snippets (verify before publishing)"
      : undefined);

  const packInfo =
    params.llmEstimate?.pack_info ||
    fromTitle.pack_info ||
    fromSnippet.pack_info ||
    (weight && unit ? `${weight} ${unit}` : undefined);

  return {
    price,
    weight,
    unit,
    pack_info: packInfo,
    confidence,
    source_note: sourceNote,
  };
}
