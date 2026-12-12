import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql, getRubricsForNiche } from "@/lib/db";

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const nicheIdParam = searchParams.get("nicheId");
    const nicheSlugParam = searchParams.get("niche") || "cheese";

    interface AuditNicheRow {
      id: number;
      name: string;
      slug: string;
      display_name: string | null;
      description_field_label: string | null;
      pairing_field_label: string | null;
    }

    let nicheRow: AuditNicheRow | null = null;

    if (nicheIdParam) {
      const id = Number(nicheIdParam);
      if (!Number.isInteger(id) || id <= 0) {
        return NextResponse.json({ error: "Invalid nicheId" }, { status: 400 });
      }
      const rows = (await sql`
        SELECT id, name, slug, display_name, description_field_label, pairing_field_label
        FROM niches WHERE id = ${id} LIMIT 1
      `) as AuditNicheRow[];
      nicheRow = rows[0] ?? null;
    } else {
      const rows = (await sql`
        SELECT id, name, slug, display_name, description_field_label, pairing_field_label
        FROM niches WHERE slug = ${nicheSlugParam} LIMIT 1
      `) as AuditNicheRow[];
      nicheRow = rows[0] ?? null;
    }

    if (!nicheRow) {
      return NextResponse.json({ error: "Niche not found" }, { status: 404 });
    }

    const [products, rubrics] = await Promise.all([
      sql`
        SELECT
          p.id,
          p.niche_id,
          p.name,
          p.type,
          p.origin,
          p.status,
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
        WHERE p.niche_id = ${nicheRow.id}
        ORDER BY p.name
      `,
      getRubricsForNiche(nicheRow.id),
    ]);

    return NextResponse.json({
      niche: nicheRow,
      rubrics,
      products,
    });
  } catch (error) {
    console.error("Error fetching audit products:", error);
    return NextResponse.json({ error: "Failed to load products" }, { status: 500 });
  }
}
