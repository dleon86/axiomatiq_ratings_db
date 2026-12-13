import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

const databaseUrl =
  process.env.POSTGRES_DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.DATABASE_URL;

const isBuildTime = process.env.NEXT_PHASE === "phase-production-build";

if (!databaseUrl && !isBuildTime) {
  throw new Error("POSTGRES_DATABASE_URL environment variable is required");
}

export const sql: NeonQueryFunction<false, false> = databaseUrl
  ? neon(databaseUrl)
  : ((() => Promise.resolve([])) as unknown as NeonQueryFunction<false, false>);

export interface Niche {
  id: number;
  name: string;
  slug: string;
  display_name: string | null;
  description_prompt: string | null;
  description_field_label: string | null;
  pairing_prompt: string | null;
  pairing_field_label: string | null;
  created_at: Date;
}

export interface RatingRubric {
  id: number;
  niche_id: number;
  metric_key: string;
  display_name: string;
  description: string | null;
  min_value: number;
  max_value: number;
  sort_order: number;
}

export interface TrustedSource {
  id: number;
  niche_id: number;
  domain: string;
  priority: number;
}

export interface ProductImage {
  url: string;
  publicId: string;
  sort_order: number;
}

export interface Product {
  id: number;
  niche_id: number;
  name: string;
  type: string[];
  origin: string | null;
  ratings: Record<string, number> | null;
  research_data: ResearchData | null;
  tasting_notes: string | null;
  pairing_suggestions: string | null;
  cloudinary_url: string | null;
  images: ProductImage[];
  status: "draft" | "published";
  created_at: Date;
  updated_at: Date;
}

export interface ResearchSource {
  url: string;
  title?: string;
  domain?: string;
  snippet?: string;
  isTrusted?: boolean;
  accessed?: string;
}

export interface ResearchData {
  summary: string;
  consensus?: string[];
  differing_views?: string[];
  sources: ResearchSource[];
  ratings: Record<string, { score: number; confidence: string }>;
  generated_at: string;
  search_query?: string;
  model_used?: string;
  model_name?: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
  };
  listing_estimate?: {
    price: number | null;
    weight: string | null;
    unit: string | null;
    pack_info?: string;
    confidence: "high" | "medium" | "low";
    source_note?: string;
  };
}

export interface AffiliateNetwork {
  id: number;
  name: string;
  api_type: string | null;
  credentials: Record<string, string> | null;
  created_at: Date;
}

export interface ProductListing {
  id: number;
  product_id: number;
  network_id: number;
  network_name?: string;
  external_id: string | null;
  affiliate_url: string | null;
  current_price: number | null;
  price_updated_at: Date | null;
  weight: string | null;
  unit: string | null;
  raw_api_data: Record<string, unknown> | null;
  created_at: Date;
  updated_at: Date;
}

export interface BlogPost {
  id: number;
  niche_id: number | null;
  title: string;
  slug: string;
  content: string;
  excerpt: string | null;
  featured_image: string | null;
  affiliate_link: string | null;
  status: "draft" | "published";
  published_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export async function getNiches(): Promise<Niche[]> {
  const result = await sql`SELECT * FROM niches ORDER BY name`;
  return result as Niche[];
}

export async function getNicheById(id: number): Promise<Niche | null> {
  const result = await sql`SELECT * FROM niches WHERE id = ${id} LIMIT 1`;
  return (result[0] as Niche) || null;
}

export async function getNicheBySlug(slug: string): Promise<Niche | null> {
  const result = await sql`SELECT * FROM niches WHERE slug = ${slug} LIMIT 1`;
  return (result[0] as Niche) || null;
}

export async function getRubricsForNiche(nicheId: number): Promise<RatingRubric[]> {
  const result = await sql`
    SELECT * FROM rating_rubrics WHERE niche_id = ${nicheId} ORDER BY sort_order
  `;
  return result as RatingRubric[];
}

export async function getTrustedSourcesForNiche(nicheId: number): Promise<TrustedSource[]> {
  const result = await sql`
    SELECT * FROM trusted_sources WHERE niche_id = ${nicheId} ORDER BY priority DESC, id ASC
  `;
  return result as TrustedSource[];
}

export async function getAffiliateNetworks(): Promise<AffiliateNetwork[]> {
  const result = await sql`
    SELECT id, name, api_type, created_at FROM affiliate_networks ORDER BY name
  `;
  return result as AffiliateNetwork[];
}

export async function getStaleListings(hoursOld: number = 24): Promise<ProductListing[]> {
  const safeHours = Number.isFinite(hoursOld) && hoursOld > 0 ? Math.floor(hoursOld) : 24;
  const result = await sql`
    SELECT pl.*, p.name as product_name, an.name as network_name
    FROM product_listings pl
    JOIN products p ON pl.product_id = p.id
    JOIN affiliate_networks an ON pl.network_id = an.id
    WHERE pl.price_updated_at < NOW() - (${safeHours} * INTERVAL '1 hour')
       OR pl.price_updated_at IS NULL
    ORDER BY pl.price_updated_at ASC NULLS FIRST
  `;
  return result as ProductListing[];
}
