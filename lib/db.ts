import { neon } from "@neondatabase/serverless";

const databaseUrl = process.env.POSTGRES_DATABASE_URL;

if (!databaseUrl) {
  throw new Error("POSTGRES_DATABASE_URL environment variable is required");
}

export const sql = neon(databaseUrl);

// Type definitions for database entities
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

export interface ResearchData {
  summary: string;
  consensus: string[];
  differing_views: string[];
  sources: { url: string; accessed: string }[];
  ratings: Record<string, { score: number; confidence: string }>;
  generated_at: string;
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

// Blog types (kept from existing schema)
export interface BlogPost {
  id: number;
  title: string;
  slug: string;
  content: string;
  excerpt: string | null;
  featured_image: string | null;
  status: "draft" | "published";
  published_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

// Helper functions
export async function getNiches(): Promise<Niche[]> {
  const result = await sql`SELECT * FROM niches ORDER BY name`;
  return result as Niche[];
}

export async function getNicheBySlug(slug: string): Promise<Niche | null> {
  const result = await sql`SELECT * FROM niches WHERE slug = ${slug} LIMIT 1`;
  return (result[0] as Niche) || null;
}

export async function getRubricsForNiche(nicheId: number): Promise<RatingRubric[]> {
  const result = await sql`SELECT * FROM rating_rubrics WHERE niche_id = ${nicheId} ORDER BY sort_order`;
  return result as RatingRubric[];
}

export async function getProducts(nicheId?: number): Promise<Product[]> {
  if (nicheId) {
    const result = await sql`SELECT * FROM products WHERE niche_id = ${nicheId} ORDER BY name`;
    return result as Product[];
  }
  const result = await sql`SELECT * FROM products ORDER BY name`;
  return result as Product[];
}

export async function getProductById(id: number): Promise<Product | null> {
  const result = await sql`SELECT * FROM products WHERE id = ${id} LIMIT 1`;
  return (result[0] as Product) || null;
}

export async function getProductWithListings(id: number): Promise<{
  product: Product;
  listings: ProductListing[];
} | null> {
  const productResult = await sql`SELECT * FROM products WHERE id = ${id} LIMIT 1`;
  if (!productResult[0]) return null;

  const listings = await sql`
    SELECT pl.*, an.name as network_name
    FROM product_listings pl
    JOIN affiliate_networks an ON pl.network_id = an.id
    WHERE pl.product_id = ${id}
  `;

  return {
    product: productResult[0] as Product,
    listings: listings as ProductListing[],
  };
}

export async function getAffiliateNetworks(): Promise<AffiliateNetwork[]> {
  const result = await sql`SELECT id, name, api_type, created_at FROM affiliate_networks ORDER BY name`;
  return result as AffiliateNetwork[];
}

export async function getStaleListings(hoursOld: number = 24): Promise<ProductListing[]> {
  const result = await sql`
    SELECT pl.*, p.name as product_name, an.name as network_name
    FROM product_listings pl
    JOIN products p ON pl.product_id = p.id
    JOIN affiliate_networks an ON pl.network_id = an.id
    WHERE pl.price_updated_at < NOW() - INTERVAL '${hoursOld} hours'
    OR pl.price_updated_at IS NULL
    ORDER BY pl.price_updated_at ASC NULLS FIRST
  `;
  return result as ProductListing[];
}

export async function getProductCounts(): Promise<{ niche_id: number; niche_name: string; count: number }[]> {
  const result = await sql`
    SELECT n.id as niche_id, n.name as niche_name, COUNT(p.id)::int as count
    FROM niches n
    LEFT JOIN products p ON n.id = p.niche_id
    GROUP BY n.id, n.name
    ORDER BY n.name
  `;
  return result as { niche_id: number; niche_name: string; count: number }[];
}
