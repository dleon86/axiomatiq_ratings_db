import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const posts = await sql`
      SELECT bp.*, n.name as niche_name
      FROM blog_posts bp
      LEFT JOIN niches n ON bp.niche_id = n.id
      ORDER BY bp.created_at DESC
    `;
    return NextResponse.json(posts);
  } catch (error) {
    console.error("Error fetching blog posts:", error);
    return NextResponse.json({ error: "Failed to fetch blog posts" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const slug = typeof body.slug === "string" ? body.slug.trim() : "";
    const content = typeof body.content === "string" ? body.content : "";
    const excerpt = typeof body.excerpt === "string" && body.excerpt.trim() ? body.excerpt.trim() : null;
    const featuredImage =
      typeof body.featured_image === "string" && body.featured_image.trim()
        ? body.featured_image.trim()
        : null;
    const affiliateLink =
      typeof body.affiliate_link === "string" && body.affiliate_link.trim()
        ? body.affiliate_link.trim()
        : null;
    const status = body.status === "published" ? "published" : "draft";
    const nicheId = body.niche_id ? Number(body.niche_id) : null;
    const publishedAt = status === "published" ? new Date().toISOString() : null;

    if (!title || !slug || !content) {
      return NextResponse.json(
        { error: "Title, slug, and content are required" },
        { status: 400 }
      );
    }

    const result = await sql`
      INSERT INTO blog_posts (
        niche_id, title, slug, content, excerpt, featured_image, affiliate_link, status, published_at
      )
      VALUES (
        ${nicheId && Number.isInteger(nicheId) ? nicheId : null},
        ${title},
        ${slug},
        ${content},
        ${excerpt},
        ${featuredImage},
        ${affiliateLink},
        ${status},
        ${publishedAt}
      )
      RETURNING id
    `;

    return NextResponse.json({ id: (result[0] as { id: number }).id, success: true });
  } catch (error) {
    console.error("Error creating blog post:", error);
    return NextResponse.json({ error: "Failed to create blog post" }, { status: 500 });
  }
}
