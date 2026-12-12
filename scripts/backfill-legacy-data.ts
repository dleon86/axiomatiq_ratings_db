import { config } from 'dotenv';
import { neon } from '@neondatabase/serverless';

config();

const sql = neon(process.env.POSTGRES_DATABASE_URL!);

async function backfill() {
  // 1. Backfill image URLs
  const imageResult = await sql`
    UPDATE products p
    SET cloudinary_url = r.image_url,
        updated_at = NOW()
    FROM expert_food_ratings r
    WHERE LOWER(TRIM(p.name)) = LOWER(TRIM(r.cheese_name))
      AND r.image_url IS NOT NULL
      AND r.image_url != ''
      AND (p.cloudinary_url IS NULL OR p.cloudinary_url = '')
    RETURNING p.name, p.cloudinary_url
  `;
  console.log(`Backfilled ${imageResult.length} product images`);
  (imageResult as Array<{ name: string; cloudinary_url: string }>).forEach((r) =>
    console.log(`  ${r.name} → ${r.cloudinary_url}`)
  );

  // 2. Backfill affiliate links
  const amazonNetwork = await sql`SELECT id FROM affiliate_networks WHERE name = 'Amazon US' LIMIT 1`;
  if (!amazonNetwork[0]) {
    console.error('Amazon US network not found — run npm run migrate first');
    process.exit(1);
  }
  const networkId = amazonNetwork[0].id;

  const affiliateResult = await sql`
    INSERT INTO product_listings (product_id, network_id, affiliate_url, current_price, weight, unit, created_at, updated_at)
    SELECT
      p.id,
      ${networkId},
      a.affiliate_url,
      a.price,
      a.weight::text,
      a.unit,
      NOW(),
      NOW()
    FROM affiliate_links a
    JOIN expert_food_ratings r ON a.cheese_rating_id = r.id
    JOIN products p ON LOWER(TRIM(p.name)) = LOWER(TRIM(r.cheese_name))
    WHERE NOT EXISTS (
      SELECT 1 FROM product_listings pl
      WHERE pl.product_id = p.id
        AND pl.affiliate_url = a.affiliate_url
    )
    RETURNING product_id
  `;
  console.log(`Backfilled ${affiliateResult.length} affiliate listings`);

  // 3. Publish all cheese products
  const publishResult = await sql`
    UPDATE products p
    SET status = 'published', updated_at = NOW()
    FROM niches n
    WHERE p.niche_id = n.id
      AND n.slug = 'cheese'
      AND (p.status IS NULL OR p.status = 'draft')
    RETURNING p.name
  `;
  console.log(`Published ${publishResult.length} cheese products`);
}

backfill().catch(console.error);
