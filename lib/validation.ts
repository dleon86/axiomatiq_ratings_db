const GENERIC_CERT_TOKENS = new Set(["aoc", "aop", "dop", "igp", "pdo", "pgi"]);

function normalizeProductNameForMatch(name: string): { full: string; tokens: string[] } {
  const cleaned = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  const tokens = cleaned
    .split(/\s+/)
    .filter((t) => t.length > 0 && !GENERIC_CERT_TOKENS.has(t));

  return { full: tokens.join(" "), tokens };
}

export function findExistingProductMatch(
  suggestionName: string,
  existingNames: string[]
): string | null {
  const cand = normalizeProductNameForMatch(suggestionName);
  if (!cand.full) return null;

  for (const existing of existingNames) {
    const ex = normalizeProductNameForMatch(existing);
    if (!ex.full) continue;

    if (cand.full === ex.full) {
      return existing;
    }

    if (cand.tokens.length >= 2 && ex.tokens.length >= 2) {
      const candSet = new Set(cand.tokens);
      const exSet = new Set(ex.tokens);
      let intersection = 0;
      for (const t of candSet) {
        if (exSet.has(t)) intersection++;
      }
      const union = new Set([...candSet, ...exSet]).size;
      const jaccard = union > 0 ? intersection / union : 0;
      if (jaccard >= 0.8) {
        return existing;
      }
    }
  }

  return null;
}

export function slugifyProductName(name: string): string {
  const normalized = (name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized || "product";
}

export interface PublishReadinessResult {
  ready: boolean;
  score: number;
  missing: string[];
  warnings: string[];
}

export interface PublishReadinessInput {
  name?: string | null;
  type?: string[] | string | null;
  origin?: string | null;
  tasting_notes?: string | null;
  images?: Array<{ url?: string }> | null;
  cloudinary_url?: string | null;
  ratings?: Record<string, number> | null;
  rubrics?: Array<{
    metric_key: string;
    display_name: string;
    min_value: number;
    max_value: number;
  }>;
  listings?: Array<{
    affiliate_url?: string | null;
    external_id?: string | null;
    current_price?: number | string | null;
    weight?: string | null;
    unit?: string | null;
  }>;
}

function hasValidPrice(price: number | string | null | undefined): boolean {
  if (typeof price === "number") {
    return Number.isFinite(price) && price > 0;
  }
  if (typeof price === "string") {
    const trimmed = price.trim();
    if (!trimmed) return false;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed > 0;
  }
  return false;
}

function hasValidWeightAndUnit(listing: {
  weight?: string | null;
  unit?: string | null;
}): boolean {
  const hasWeight =
    typeof listing.weight === "string" && listing.weight.trim().length > 0;
  const hasUnit =
    typeof listing.unit === "string" && listing.unit.trim().length > 0;
  return hasWeight && hasUnit;
}

export function validatePublishReadiness(
  input: PublishReadinessInput
): PublishReadinessResult {
  const missing: string[] = [];
  const warnings: string[] = [];

  let earnedWeight = 0;
  let totalWeight = 0;

  // Hard blocker: Product name (15 pts)
  totalWeight += 15;
  const hasName = typeof input.name === "string" && input.name.trim().length > 0;
  if (hasName) {
    earnedWeight += 15;
  } else {
    missing.push("Product name");
  }

  // Hard blocker: Product image (15 pts)
  totalWeight += 15;
  const hasCloudinaryUrl =
    typeof input.cloudinary_url === "string" &&
    input.cloudinary_url.trim().length > 0;
  const hasArrayImage =
    Array.isArray(input.images) &&
    input.images.some(
      (img) => typeof img?.url === "string" && img.url.trim().length > 0
    );
  if (hasCloudinaryUrl || hasArrayImage) {
    earnedWeight += 15;
  } else {
    missing.push("Product image");
  }

  // Hard blocker: Tasting/performance notes (15 pts)
  totalWeight += 15;
  const hasNotes =
    typeof input.tasting_notes === "string" &&
    input.tasting_notes.trim().length > 0;
  if (hasNotes) {
    earnedWeight += 15;
  } else {
    missing.push("Tasting or performance notes");
  }

  // Hard blocker: Product type (10 pts)
  totalWeight += 10;
  let hasType = false;
  if (Array.isArray(input.type)) {
    hasType = input.type.some(
      (item) => typeof item === "string" && item.trim().length > 0
    );
  } else if (typeof input.type === "string") {
    hasType = input.type.split(",").some((part) => part.trim().length > 0);
  }
  if (hasType) {
    earnedWeight += 10;
  } else {
    missing.push("Product type");
  }

  // Hard blocker: Rubric scores when rubrics are provided (15 pts)
  const rubrics = Array.isArray(input.rubrics) ? input.rubrics : [];
  if (rubrics.length > 0) {
    totalWeight += 15;
    const ratings = input.ratings ?? {};
    const missingRubrics: string[] = [];
    const outOfRangeRubrics: string[] = [];
    let validRubrics = 0;

    for (const rubric of rubrics) {
      const value = ratings[rubric.metric_key];
      if (typeof value !== "number" || !Number.isFinite(value)) {
        missingRubrics.push(rubric.display_name);
      } else if (value < rubric.min_value || value > rubric.max_value) {
        outOfRangeRubrics.push(
          `${rubric.display_name} (${value}, expected ${rubric.min_value}-${rubric.max_value})`
        );
      } else {
        validRubrics++;
      }
    }

    earnedWeight += (validRubrics / rubrics.length) * 15;

    if (missingRubrics.length > 0) {
      missing.push(`Missing scores: ${missingRubrics.join(", ")}`);
    }
    if (outOfRangeRubrics.length > 0) {
      missing.push(`Out-of-range score: ${outOfRangeRubrics.join(", ")}`);
    }
  }

  // Soft check: Origin (10 pts)
  totalWeight += 10;
  const hasOrigin =
    typeof input.origin === "string" && input.origin.trim().length > 0;
  if (hasOrigin) {
    earnedWeight += 10;
  } else {
    warnings.push("Missing origin");
  }

  // Soft checks: Affiliate listings, price, and weight/unit (10 + 5 + 5 = 20 pts)
  const listings = Array.isArray(input.listings) ? input.listings : [];
  totalWeight += 20;
  if (listings.length === 0) {
    warnings.push("No affiliate listing attached");
  } else {
    earnedWeight += 10;

    const missingPrice = listings.some((l) => !hasValidPrice(l.current_price));
    if (missingPrice) {
      warnings.push("Listing missing price");
    } else {
      earnedWeight += 5;
    }

    const missingWeightOrUnit = listings.some(
      (l) => !hasValidWeightAndUnit(l)
    );
    if (missingWeightOrUnit) {
      warnings.push("Listing missing weight/size or unit");
    } else {
      earnedWeight += 5;
    }
  }

  const score =
    totalWeight > 0
      ? Math.max(0, Math.min(100, Math.round((earnedWeight / totalWeight) * 100)))
      : 0;

  return {
    ready: missing.length === 0,
    score,
    missing,
    warnings,
  };
}
