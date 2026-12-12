const CANONICAL_SYNONYMS: Record<string, string> = {
  "blue cheese": "Blue",
  "hard cheese": "Hard",
  "soft cheese": "Soft",
  "fresh cheese": "Fresh",
  "goat cheese": "Goat",
  "sheep cheese": "Sheep",
  "chef knife": "Chef's Knife",
  "chefs knife": "Chef's Knife",
  "chef s knife": "Chef's Knife",
};

export function canonicalTypeKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[-_\s]+/g, " ")
    .trim();
}

export function formatCanonicalType(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^[\[\]"'\\]+/, "")
    .replace(/[\[\]"'\\]+$/, "")
    .replace(/[-_\s]+/g, " ")
    .trim();

  if (!cleaned) return "";

  const key = canonicalTypeKey(cleaned);
  if (CANONICAL_SYNONYMS[key]) {
    return CANONICAL_SYNONYMS[key];
  }

  // Title Case each word while preserving apostrophes (e.g., "Chef's Knife")
  return cleaned
    .split(" ")
    .map((word) => {
      if (!word) return "";
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

export function normalizeProductTypes(raw: unknown): string[] {
  const seen = new Map<string, string>();

  const addOne = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          parsed.forEach((v) => addOne(String(v)));
          return;
        }
      } catch {
        // Fall through to formatting
      }
    }
    const formatted = formatCanonicalType(trimmed);
    if (!formatted) return;
    const key = canonicalTypeKey(formatted);
    if (!seen.has(key)) {
      seen.set(key, formatted);
    }
  };

  if (Array.isArray(raw)) {
    const joined = raw.map(String).join(", ");
    if (joined.trim().startsWith("[") && joined.trim().endsWith("]")) {
      try {
        const parsed = JSON.parse(joined);
        if (Array.isArray(parsed)) {
          parsed.forEach((v) => addOne(String(v)));
          return [...seen.values()];
        }
      } catch {
        // Fall through
      }
    }
    raw.forEach((v) => addOne(String(v)));
  } else if (typeof raw === "string") {
    raw.split(",").forEach((part) => addOne(part));
  }

  return [...seen.values()];
}
