import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';

export async function GET() {
  const rows = await sql`
    SELECT
      p.id,
      p.name,
      p.type,
      p.origin,
      p.tasting_notes,
      p.pairing_suggestions,
      p.ratings,
      p.cloudinary_url,
      (
        SELECT pl.affiliate_url
        FROM product_listings pl
        WHERE pl.product_id = p.id
        LIMIT 1
      ) as affiliate_url
    FROM products p
    JOIN niches n ON p.niche_id = n.id
    WHERE n.slug = 'cheese'
    ORDER BY p.name
  `;
  return NextResponse.json(rows);
}
