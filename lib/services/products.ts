import {
  sql,
  getRubricsForNiche,
  type ProductImage,
  type ResearchData,
} from "../db";
import { normalizeProductTypes } from "../types";
import {
  slugifyProductName,
  validatePublishReadiness,
  type PublishReadinessResult,
} from "../validation";

export interface CreateProductListingInput {
  network_id: number;
  external_id?: string | null;
  affiliate_url?: string | null;
  current_price?: number | string | null;
  weight?: string | null;
  unit?: string | null;
}

export interface CreateProductInput {
  niche_id: number;
  name: string;
  type?: string[] | string | null;
  origin?: string | null;
  ratings?: Record<string, number> | null;
  tasting_notes?: string | null;
  pairing_suggestions?: string | null;
  cloudinary_url?: string | null;
  images?: ProductImage[] | null;
  status?: "draft" | "published";
  research_data?: ResearchData | Record<string, unknown> | null;
  listings?: CreateProductListingInput[];
}

export type ProductConflictStrategy = "skip" | "update" | "error";

export interface UpsertProductResult {
  action: "created" | "updated" | "skipped";
  id: number;
  slug: string;
}

export interface ProductSlugMatch {
  id: number;
  name: string;
  slug: string;
}

export interface ProductReadinessCheck {
  productId: number;
  name: string;
  status: "draft" | "published";
  readiness: PublishReadinessResult;
}

export type PublishProductResult =
  | { ok: false; notFound: true }
  | { ok: false; notFound?: false; readiness: PublishReadinessResult; error: string }
  | { ok: true; productId: number; readiness: PublishReadinessResult };

export class DuplicateProductError extends Error {
  public readonly existingId: number;
  public readonly existingName: string;
  public readonly slug: string;

  constructor(existingId: number, existingName: string, slug: string) {
    super(`Product "${existingName}" already exists (id=${existingId}, slug=${slug})`);
    this.name = "DuplicateProductError";
    this.existingId = existingId;
    this.existingName = existingName;
    this.slug = slug;
  }
}

interface NormalizedListing {
  networkId: number;
  externalId: string | null;
  affiliateUrl: string | null;
  price: number | null;
  weight: string | null;
  unit: string | null;
}

function parsePrice(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const parsed = Number(val);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) / 100 : null;
}

function normalizeValidListings(listings: CreateProductListingInput[]): NormalizedListing[] {
  const valid: NormalizedListing[] = [];
  for (const listing of listings) {
    const networkId = Number(listing.network_id);
    const externalId =
      typeof listing.external_id === "string" && listing.external_id.trim()
        ? listing.external_id.trim()
        : null;
    const affiliateUrl =
      typeof listing.affiliate_url === "string" && listing.affiliate_url.trim()
        ? listing.affiliate_url.trim()
        : null;
    if (!Number.isInteger(networkId) || networkId <= 0 || (!externalId && !affiliateUrl)) {
      continue;
    }

    const weight =
      typeof listing.weight === "string" && listing.weight.trim() ? listing.weight.trim() : null;
    const unit =
      typeof listing.unit === "string" && listing.unit.trim() ? listing.unit.trim() : null;

    valid.push({
      networkId,
      externalId,
      affiliateUrl,
      price: parsePrice(listing.current_price),
      weight,
      unit,
    });
  }
  return valid;
}

async function insertProductListings(
  productId: number,
  listings: NormalizedListing[]
): Promise<void> {
  for (const listing of listings) {
    await sql`
      INSERT INTO product_listings (
        product_id, network_id, external_id, affiliate_url,
        current_price, weight, unit, price_updated_at
      )
      VALUES (
        ${productId},
        ${listing.networkId},
        ${listing.externalId},
        ${listing.affiliateUrl},
        ${listing.price},
        ${listing.weight},
        ${listing.unit},
        ${listing.price !== null ? new Date().toISOString() : null}
      )
    `;
  }
}

export async function findProductByNicheAndSlug(
  nicheId: number,
  slug: string,
  name?: string
): Promise<ProductSlugMatch | null> {
  if (!Number.isInteger(nicheId) || nicheId <= 0) {
    return null;
  }

  const normalizedSlug = slug.trim().toLowerCase();
  const trimmedName = typeof name === "string" ? name.trim() : "";

  if (!normalizedSlug && !trimmedName) {
    return null;
  }

  const rows = trimmedName
    ? ((await sql`
        SELECT id, name, slug
        FROM products
        WHERE niche_id = ${nicheId}
          AND (slug = ${normalizedSlug} OR LOWER(TRIM(name)) = LOWER(TRIM(${trimmedName})))
        LIMIT 1
      `) as Array<{ id: number; name: string; slug: string | null }>)
    : ((await sql`
        SELECT id, name, slug
        FROM products
        WHERE niche_id = ${nicheId}
          AND (slug = ${normalizedSlug} OR LOWER(TRIM(name)) = LOWER(TRIM(${normalizedSlug})))
        LIMIT 1
      `) as Array<{ id: number; name: string; slug: string | null }>);

  if (rows.length === 0) {
    return null;
  }

  const row = rows[0];
  return {
    id: Number(row.id),
    name: row.name,
    slug: row.slug || slugifyProductName(row.name),
  };
}

interface ExistingProductRow {
  id: number;
  name: string;
  slug: string | null;
  type: unknown;
  origin: string | null;
  ratings: Record<string, number> | null;
  tasting_notes: string | null;
  pairing_suggestions: string | null;
  cloudinary_url: string | null;
  images: ProductImage[] | null;
  status: "draft" | "published" | null;
  research_data: ResearchData | null;
}

export async function createOrUpsertProduct(
  input: CreateProductInput,
  options?: { onConflict?: ProductConflictStrategy }
): Promise<UpsertProductResult> {
  const nicheId = Number(input.niche_id);
  const name = typeof input.name === "string" ? input.name.trim() : "";

  if (!Number.isInteger(nicheId) || nicheId <= 0 || !name) {
    throw new Error("Valid niche_id and name are required");
  }

  const onConflict: ProductConflictStrategy = options?.onConflict ?? "error";
  const slug = slugifyProductName(name);
  const type = normalizeProductTypes(input.type);
  const origin =
    typeof input.origin === "string" && input.origin.trim() ? input.origin.trim() : null;
  const ratings = input.ratings && typeof input.ratings === "object" ? input.ratings : {};
  const tastingNotes =
    typeof input.tasting_notes === "string" && input.tasting_notes.trim()
      ? input.tasting_notes.trim()
      : null;
  const pairingSuggestions =
    typeof input.pairing_suggestions === "string" && input.pairing_suggestions.trim()
      ? input.pairing_suggestions.trim()
      : null;
  const images = Array.isArray(input.images) ? input.images : [];
  const primaryUrl =
    (typeof input.cloudinary_url === "string" && input.cloudinary_url.trim()) ||
    images[0]?.url ||
    null;
  const status: "draft" | "published" = input.status === "draft" ? "draft" : "published";
  const researchData =
    input.research_data && typeof input.research_data === "object" ? input.research_data : null;
  const validListings = normalizeValidListings(Array.isArray(input.listings) ? input.listings : []);

  const existing = await findProductByNicheAndSlug(nicheId, slug, name);

  if (existing) {
    if (onConflict === "skip") {
      return { action: "skipped", id: existing.id, slug: existing.slug };
    }
    if (onConflict === "error") {
      throw new DuplicateProductError(existing.id, existing.name, existing.slug);
    }

    const existingRows = (await sql`
      SELECT
        id, name, slug, type, origin, ratings, tasting_notes, pairing_suggestions,
        cloudinary_url, images, status, research_data
      FROM products
      WHERE id = ${existing.id}
      LIMIT 1
    `) as ExistingProductRow[];

    const current = existingRows[0];
    const currentImages = Array.isArray(current?.images) ? current.images : [];
    const currentRatings =
      current?.ratings && typeof current.ratings === "object" ? current.ratings : {};

    const mergedSlug = current?.slug || slug;
    const mergedType = type.length > 0 ? type : normalizeProductTypes(current?.type);
    const mergedOrigin = origin || current?.origin || null;
    const mergedRatings = Object.keys(ratings).length > 0 ? ratings : currentRatings;
    const mergedTastingNotes = tastingNotes || current?.tasting_notes || null;
    const mergedPairingSuggestions = pairingSuggestions || current?.pairing_suggestions || null;
    const mergedImages = images.length > 0 ? images : currentImages;
    const mergedPrimaryUrl = primaryUrl || current?.cloudinary_url || mergedImages[0]?.url || null;
    const mergedResearchData = researchData ?? current?.research_data ?? null;
    const mergedStatus: "draft" | "published" =
      current?.status === "published" && input.status === "draft" ? "published" : status;

    await sql`
      UPDATE products
      SET
        name = ${name},
        slug = ${mergedSlug},
        type = ${JSON.stringify(mergedType)}::jsonb,
        origin = ${mergedOrigin},
        ratings = ${JSON.stringify(mergedRatings)}::jsonb,
        tasting_notes = ${mergedTastingNotes},
        pairing_suggestions = ${mergedPairingSuggestions},
        cloudinary_url = ${mergedPrimaryUrl},
        images = ${JSON.stringify(mergedImages)}::jsonb,
        status = ${mergedStatus},
        research_data = ${mergedResearchData ? JSON.stringify(mergedResearchData) : null}::jsonb,
        updated_at = NOW()
      WHERE id = ${existing.id}
    `;

    if (validListings.length > 0) {
      const existingListings = (await sql`
        SELECT id FROM product_listings WHERE product_id = ${existing.id} LIMIT 1
      `) as Array<{ id: number }>;

      if (existingListings.length === 0) {
        await insertProductListings(existing.id, validListings);
      }
    }

    return { action: "updated", id: existing.id, slug: mergedSlug };
  }

  const inserted = (await sql`
    INSERT INTO products (
      niche_id, name, slug, type, origin, ratings, tasting_notes, pairing_suggestions,
      cloudinary_url, images, status, research_data
    )
    VALUES (
      ${nicheId},
      ${name},
      ${slug},
      ${JSON.stringify(type)}::jsonb,
      ${origin},
      ${JSON.stringify(ratings)}::jsonb,
      ${tastingNotes},
      ${pairingSuggestions},
      ${primaryUrl},
      ${JSON.stringify(images)}::jsonb,
      ${status},
      ${researchData ? JSON.stringify(researchData) : null}::jsonb
    )
    RETURNING id
  `) as Array<{ id: number }>;

  const productId = Number(inserted[0].id);

  if (validListings.length > 0) {
    await insertProductListings(productId, validListings);
  }

  return { action: "created", id: productId, slug };
}

interface ProductReadinessRow {
  id: number;
  niche_id: number;
  name: string;
  type: string[] | string | null;
  origin: string | null;
  ratings: Record<string, number> | null;
  tasting_notes: string | null;
  cloudinary_url: string | null;
  images: Array<{ url?: string }> | null;
  status: "draft" | "published" | null;
}

interface ProductListingReadinessRow {
  affiliate_url: string | null;
  external_id: string | null;
  current_price: number | string | null;
  weight: string | null;
  unit: string | null;
}

export async function checkProductPublishReadiness(
  productId: number
): Promise<ProductReadinessCheck | null> {
  if (!Number.isInteger(productId) || productId <= 0) {
    return null;
  }

  const productRows = (await sql`
    SELECT
      id, niche_id, name, type, origin, ratings, tasting_notes,
      cloudinary_url, images, status
    FROM products
    WHERE id = ${productId}
    LIMIT 1
  `) as ProductReadinessRow[];

  if (productRows.length === 0) {
    return null;
  }

  const product = productRows[0];

  const [rubrics, rawListings] = await Promise.all([
    getRubricsForNiche(product.niche_id),
    sql`
      SELECT affiliate_url, external_id, current_price, weight, unit
      FROM product_listings
      WHERE product_id = ${productId}
      ORDER BY id
    `,
  ]);
  const listings = rawListings as ProductListingReadinessRow[];

  const readiness = validatePublishReadiness({
    name: product.name,
    type: product.type,
    origin: product.origin,
    tasting_notes: product.tasting_notes,
    images: product.images,
    cloudinary_url: product.cloudinary_url,
    ratings: product.ratings,
    rubrics: rubrics.map((r) => ({
      metric_key: r.metric_key,
      display_name: r.display_name,
      min_value: r.min_value,
      max_value: r.max_value,
    })),
    listings,
  });

  return {
    productId: Number(product.id),
    name: product.name,
    status: product.status === "draft" ? "draft" : "published",
    readiness,
  };
}

export async function publishProductWithGate(
  productId: number,
  options?: { force?: boolean }
): Promise<PublishProductResult> {
  const check = await checkProductPublishReadiness(productId);
  if (!check) {
    return { ok: false, notFound: true };
  }

  if (!check.readiness.ready && !options?.force) {
    return {
      ok: false,
      readiness: check.readiness,
      error: "Product is not ready to publish",
    };
  }

  await sql`
    UPDATE products
    SET status = 'published', updated_at = NOW()
    WHERE id = ${productId}
  `;

  return {
    ok: true,
    productId: check.productId,
    readiness: check.readiness,
  };
}
