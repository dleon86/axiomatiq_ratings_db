import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractBladeLengthMm,
  extractBrandTokens,
  validateAmazonTitleMatch,
} from "../lib/amazon-validator";
import { parseListingFromText, mergeListingEstimates } from "../lib/listing-parser";
import {
  findExistingProductMatch,
  slugifyProductName,
  validatePublishReadiness,
} from "../lib/validation";
import {
  normalizeCandidateImageUrl,
  rankProductImageCandidates,
} from "../lib/image-ingest";
import { parseJsonResponse, stripCodeFences } from "../lib/anthropic";
import { CURATED_AI_MODELS, calculateCostUsd } from "../lib/ai-models";

describe("Amazon Title & Brand Validator", () => {
  it("accepts genuine product matches with accents and equivalent units", () => {
    const wusthof = validateAmazonTitleMatch(
      "Wusthof Classic 8-Inch Chef's Knife",
      "WÜSTHOF Classic 8\" Chef's Knife, Forged High Carbon Stainless Steel",
      "knives"
    );
    assert.equal(wusthof.valid, true);

    // 8.2 inches (~208mm) matches 210mm within 12% tolerance
    const misono = validateAmazonTitleMatch(
      "Misono UX10 Gyuto 8.2-Inch",
      "Misono UX10 Gyutou 210mm (8.2\") Japanese Chef Knife",
      "knives"
    );
    assert.equal(misono.valid, true);
  });

  it("rejects different brand with matching generic cheese style (Nordic vs Kindred, Applegate vs Old Amsterdam)", () => {
    const nordicVsKindred = validateAmazonTitleMatch(
      "Nordic Creamery Smoked Gouda",
      "Kindred Creamery Smoked Gouda Cheese, 7 oz",
      "cheese"
    );
    assert.equal(nordicVsKindred.valid, false);
    assert.match(nordicVsKindred.reason || "", /nordic/i);

    const applegateVsOldAmsterdam = validateAmazonTitleMatch(
      "Applegate Valley Smoked Gouda",
      "Old Amsterdam Aged Smoked Gouda Wedge, 8 oz",
      "cheese"
    );
    assert.equal(applegateVsOldAmsterdam.valid, false);
    assert.match(applegateVsOldAmsterdam.reason || "", /applegate/i);
  });

  it("rejects mismatched blade length on Amazon listings (8-inch vs 6-inch Shun)", () => {
    const res = validateAmazonTitleMatch(
      "Shun Classic 8-Inch Chef's Knife",
      "Shun Classic 6-Inch Chef's Knife, Handcrafted in Japan",
      "knives"
    );
    assert.equal(res.valid, false);
    assert.match(res.reason || "", /blade length/i);
  });

  it("rejects books, merch, and knife accessories unless requested", () => {
    assert.equal(
      validateAmazonTitleMatch("Comte", "The Cheese Lover's Guidebook (Paperback)", "cheese").valid,
      false
    );
    assert.equal(
      validateAmazonTitleMatch("Wusthof Classic 8-Inch", "Wusthof Classic Knife Block Set", "knives")
        .valid,
      false
    );
    assert.equal(
      validateAmazonTitleMatch("Shun Classic", "Shun Classic Whetstone Sharpener", "knives").valid,
      false
    );
    assert.equal(
      validateAmazonTitleMatch("Tillamook Cheddar", "Tillamook Cheddar Coffee Mug", "cheese").valid,
      false
    );
  });

  it("extracts brand tokens and blade lengths accurately", () => {
    assert.deepEqual(extractBrandTokens("Nordic Creamery Smoked Gouda"), ["nordic"]);
    assert.deepEqual(extractBrandTokens("Miyabi Birchwood SG2 8-Inch Chef's Knife"), [
      "miyabi",
      "birchwood",
      "sg2",
    ]);
    assert.equal(extractBladeLengthMm("Tojiro DP Gyuto 210mm"), 210);
    assert.equal(extractBladeLengthMm("Misono 21cm Gyuto"), 210);
    assert.equal(extractBladeLengthMm("Wusthof Classic 8-Inch"), 203.2);
  });
});

describe("Listing Price & Volume/Size Parser", () => {
  it("parses prices and units across food, knives, and general niches", () => {
    const cheese = parseListingFromText(
      "Tillamook Medium Cheddar Cheese, 8 oz Block - $4.99",
      "cheese"
    );
    assert.equal(cheese.price, 4.99);
    assert.equal(cheese.weight, "8");
    assert.equal(cheese.unit, "oz");

    const knife = parseListingFromText(
      "Tojiro DP Gyuto Chef Knife 210mm (8.2 inch) - $109.95",
      "knives"
    );
    assert.equal(knife.price, 109.95);
    assert.equal(knife.weight, "210");
    assert.equal(knife.unit, "mm");

    const bottle = parseListingFromText("Cold-Pressed Olive Oil 750 ml Bottle $24.50", "oil");
    assert.equal(bottle.price, 24.5);
    assert.equal(bottle.weight, "750");
    assert.equal(bottle.unit, "ml");
  });

  it("prefers explicit Amazon snippet values over rough LLM estimates", () => {
    const merged = mergeListingEstimates({
      amazonTitle: "Kerrygold Aged Cheddar, 7 oz",
      amazonSnippet: "Current price $6.49 in stock",
      llmEstimate: { price: 9.99, weight: "8", unit: "oz", confidence: "low" },
      nicheSlug: "cheese",
    });
    assert.equal(merged.price, 6.49);
    assert.equal(merged.weight, "7");
    assert.equal(merged.unit, "oz");
    assert.equal(merged.confidence, "high");
  });
});

describe("Duplicate Matcher & Slug Validation", () => {
  it("does not let single-word 'Gouda' match specific branded Gouda products", () => {
    const existing = ["Gouda", "Aged Cheddar", "Beaufort d'Alpage"];
    assert.equal(findExistingProductMatch("Beemster XO Smoked Gouda", existing), null);
    assert.equal(findExistingProductMatch("Marieke Smoked Gouda", existing), null);
    assert.equal(findExistingProductMatch("Gouda", existing), "Gouda");
    assert.equal(findExistingProductMatch("Beaufort d'Alpage AOC", existing), "Beaufort d'Alpage");
  });

  it("slugifies accented names consistently", () => {
    assert.equal(slugifyProductName("Époisses de Bourgogne"), "epoisses-de-bourgogne");
    assert.equal(slugifyProductName("Tête de Moine AOC"), "tete-de-moine-aoc");
    assert.equal(slugifyProductName("Wüsthof Classic 8\""), "wusthof-classic-8");
  });

  it("enforces hard blockers vs soft warnings in Publish Readiness Gate", () => {
    const rubrics = [
      { metric_key: "overall_rating", display_name: "Overall", min_value: 1, max_value: 10 },
      { metric_key: "sharpness", display_name: "Sharpness", min_value: 1, max_value: 10 },
    ];

    const blocked = validatePublishReadiness({
      name: "Test Knife",
      type: ["Gyuto"],
      origin: "",
      tasting_notes: "Crisp edge.",
      images: [],
      cloudinary_url: "",
      ratings: { overall_rating: 9 },
      rubrics,
      listings: [],
    });
    assert.equal(blocked.ready, false);
    assert.ok(blocked.missing.some((m) => /image/i.test(m)));
    assert.ok(blocked.missing.some((m) => /Sharpness/i.test(m)));
    assert.ok(blocked.warnings.some((w) => /origin/i.test(w)));

    const ready = validatePublishReadiness({
      name: "Test Knife",
      type: ["Gyuto"],
      origin: "Japan",
      tasting_notes: "Crisp edge and great balance.",
      images: [{ url: "https://res.cloudinary.com/demo/image/upload/knife.jpg" }],
      ratings: { overall_rating: 9, sharpness: 9 },
      rubrics,
      listings: [
        {
          affiliate_url: "https://www.amazon.com/dp/B00004RFKK?tag=axiomatiq-20",
          current_price: 149,
          weight: "8",
          unit: "in",
        },
      ],
    });
    assert.equal(ready.ready, true);
    assert.equal(ready.score, 100);
    assert.equal(ready.missing.length, 0);
    assert.equal(ready.warnings.length, 0);
  });
});

describe("Image Candidate Ranking & AI Utilities", () => {
  it("penalizes wrong-brand cheese photos and maps, while upgrading Amazon thumbnails", () => {
    assert.equal(
      normalizeCandidateImageUrl("https://m.media-amazon.com/images/I/71abc._AC_US40_.jpg"),
      "https://m.media-amazon.com/images/I/71abc._AC_SL1000_.jpg"
    );

    const ranked = rankProductImageCandidates({
      productName: "Nordic Creamery Smoked Gouda",
      niche: "cheese",
      candidates: [
        {
          url: "https://example.com/kindred-smoked-gouda.jpg",
          description: "Kindred Creamery Smoked Gouda cheese block",
          source: "web",
        },
        {
          url: "https://example.com/wisconsin-map.jpg",
          description: "Map of Wisconsin dairy farms",
          source: "web",
        },
        {
          url: "https://example.com/nordic-creamery-gouda.jpg",
          description: "Wedge of Nordic Creamery Smoked Gouda cheese",
          source: "web",
        },
      ],
    });

    assert.equal(ranked[0].url, "https://example.com/nordic-creamery-gouda.jpg");
    assert.ok(ranked[0].relevanceScore >= 4);
    const kindred = ranked.find((r) => r.url.includes("kindred"));
    assert.ok(kindred && kindred.relevanceScore < 2);
  });

  it("strips reasoning <think> blocks and markdown code fences before JSON parse", () => {
    const raw = `<think>Let me analyze this carefully...</think>\n\`\`\`json\n{"ok": true, "score": 9}\n\`\`\``;
    assert.equal(stripCodeFences(raw), '{"ok": true, "score": 9}');
    const parsed = parseJsonResponse<{ ok: boolean; score: number }>(raw);
    assert.deepEqual(parsed, { ok: true, score: 9 });
  });

  it("curated catalog includes Gemini 4, Claude 5.5, and red incompatible models with accurate cost math", () => {
    assert.ok(CURATED_AI_MODELS.some((m) => m.id === "gemini:gemini-4-hydrogen"));
    assert.ok(CURATED_AI_MODELS.some((m) => m.id === "anthropic:claude-haiku-5-5"));
    assert.ok(CURATED_AI_MODELS.some((m) => m.id === "openrouter:anthropic/claude-haiku-5.5"));
    assert.ok(CURATED_AI_MODELS.some((m) => m.tasks.research.status === "incompatible"));

    // 1M input @ $0.30 + 1M output @ $2.50 = $2.80
    assert.equal(calculateCostUsd(1_000_000, 1_000_000, 0.3, 2.5), 2.8);
  });
});
